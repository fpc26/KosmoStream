// KosmoStream UAT checks (see UAT.md for the manual checklist these automate).
import { test, expect, type Page } from '@playwright/test';

const LOCALES = [
  { tag: 'en-US', lang: 'en', today: 'Today', tomorrow: 'Tomorrow', settings: 'Settings', months: /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b/, sky: 'clear sky' },
  { tag: 'it-IT', lang: 'it', today: 'Oggi', tomorrow: 'Domani', settings: 'Impostazioni', months: /\b\d{1,2} (gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)\b/, sky: 'cielo sereno' },
  { tag: 'fr-FR', lang: 'fr', today: 'Aujourd’hui', tomorrow: 'Demain', settings: 'Réglages', months: /\b\d{1,2} (janv\.|févr\.|mars|avr\.|mai|juin|juil\.|août|sept\.|oct\.|nov\.|déc\.)/, sky: 'ciel dégagé' },
  { tag: 'es-ES', lang: 'es', today: 'Hoy', tomorrow: 'Mañana', settings: 'Ajustes', months: /\b\d{1,2} (ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)\b/, sky: 'cielo claro' },
];
const SKY: Record<string, string> = Object.fromEntries(LOCALES.map(l => [l.lang, l.sky]));

// ── Mocks: OpenWeatherMap (geocoding + 5-day forecast), NOAA Kp, analytics beacon ──
async function mockApis(page: Page) {
  await page.route('**/static.cloudflareinsights.com/**', r => r.abort());
  await page.route('**/api.openweathermap.org/geo/1.0/zip**', r => {
    const zip = new URL(r.request().url()).searchParams.get('zip') || '';
    const places: Record<string, object> = {
      '19344,US': { zip: '19344', name: 'Honey Brook', lat: 40.0943, lon: -75.9094, country: 'US' },
      '10001,US': { zip: '10001', name: 'New York', lat: 40.7484, lon: -73.9967, country: 'US' },
    };
    return places[zip] ? r.fulfill({ json: places[zip] }) : r.fulfill({ status: 404, json: { cod: '404', message: 'not found' } });
  });
  await page.route('**/api.openweathermap.org/geo/1.0/direct**', r => r.fulfill({ json: [] }));
  await page.route('**/api.openweathermap.org/data/2.5/forecast**', r => {
    const lang = new URL(r.request().url()).searchParams.get('lang') || 'en';
    const start = Math.floor(Date.now() / 1000 / 10800) * 10800;
    const list = Array.from({ length: 48 }, (_, i) => ({
      dt: start + i * 10800,
      main: { temp: 4 + 6 * Math.sin(i / 2) },
      pop: 0.2,
      weather: [{ description: SKY[lang] || 'clear sky', icon: '01d' }],
    }));
    return r.fulfill({ json: { list, city: { timezone: -18000 } } });
  });
  await page.route('**/services.swpc.noaa.gov/**', r => r.fulfill({ json: [
    ['time_tag', 'Kp', 'a_running', 'station_count'],
    ...Array.from({ length: 8 }, (_, i) => ['2026-12-16 0' + i + ':00:00.000', '2.33', '9', '8']),
  ] }));
}

async function open(page: Page) {
  await mockApis(page);
  await page.goto('./');
  await expect(page.locator('section.view-slide').first()).toBeAttached({ timeout: 20_000 });
  await expect(page.locator('[data-slide="current"] .vcard .vc-day').first()).not.toBeEmpty();
}

// Expected labels for the first three day cards, computed in the page with the same locale and clock.
async function expectedDayNames(page: Page, intl: string, today: string, tomorrow: string) {
  return page.evaluate(([intl, today, tomorrow]) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 2);
    const wd = d.toLocaleDateString(intl, { weekday: 'short' });
    return [today, tomorrow, wd.charAt(0).toUpperCase() + wd.slice(1) + ' ' + d.getDate()];
  }, [intl, today, tomorrow]);
}

async function noHorizontalOverflow(page: Page) {
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
  expect(m.sw, 'page scroll width ' + JSON.stringify(m)).toBeLessThanOrEqual(m.cw);
  expect(m.bw, 'body scroll width ' + JSON.stringify(m)).toBeLessThanOrEqual(m.cw);
}

test.describe('KosmoStream UAT (English)', () => {
  test('browser translation is switched off', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('translate', 'no');
    await expect(page.locator('meta[name="google"]')).toHaveAttribute('content', 'notranslate');
    expect(await page.locator('.vc-day.notranslate').count()).toBeGreaterThan(0);
    expect(await page.locator('.bd-range.notranslate').count()).toBeGreaterThan(0);
  });

  test('all 7 carousel slides and all 8 outlook cards render', async ({ page }) => {
    await open(page);
    await expect(page.locator('section.view-slide')).toHaveCount(7);
    const ids = await page.locator('section.view-slide').evaluateAll(els => els.map(e => e.getAttribute('data-slide')));
    expect(ids).toEqual(['current', 'outlook-3', 'outlook-7', 'almanac', 'bd-outlook', 'vinter', 'kosmogrow']);
    await expect(page.locator('.slide-dot')).toHaveCount(7);
    // Today (day card + space weather) + Next 3 days + Week ahead = 8 cards
    await expect(page.locator('#slides-wrapper .vcard')).toHaveCount(8);
    for (const action of await page.locator('#slides-wrapper .vcard .vc-action').allTextContents()) expect(action.trim().length).toBeGreaterThan(3);
    for (const id of ['almanac', 'bd-outlook', 'vinter', 'kosmogrow'])
      expect((await page.locator('[data-slide="' + id + '"]').textContent() || '').trim().length, id).toBeGreaterThan(20);
  });

  test('date labels show real month abbreviations, never "John"', async ({ page }) => {
    await open(page);
    expect(await page.evaluate(() => document.documentElement.textContent || '')).not.toMatch(/John/);
    const ranges = await page.locator('.bd-range').allTextContents();
    expect(ranges.length).toBeGreaterThan(1);
    expect(ranges[0]).toMatch(/^Today/);
    for (const r of ranges) for (const part of r.split(' – ')) expect(part.trim()).toMatch(/^(Today|Tomorrow|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2})$/);
    for (const md of await page.locator('.moon-date').allTextContents()) expect(md).toMatch(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}$/);
  });

  test('Today and Tomorrow labels are correct', async ({ page }) => {
    await open(page);
    await expect(page.locator('[data-slide="current"] .vcard').first().locator('.vc-day')).toHaveText('Today');
    const names = await page.locator('[data-slide="outlook-3"] .vc-day').allTextContents();
    expect(names).toEqual(await expectedDayNames(page, 'en-US', 'Today', 'Tomorrow'));
  });

  test('entering ZIP 19344 updates the location', async ({ page }) => {
    await open(page);
    const bar = page.locator('.bottom-bar');
    await bar.locator('input.zip-input').fill('19344');
    await bar.getByRole('button', { name: 'Go' }).click();
    await expect(page.locator('.header-loc')).toContainText('Honey Brook');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kosmostream_location') || '{}').query)).toBe('19344');
    await page.reload();
    await expect(page.locator('.header-loc')).toContainText('Honey Brook');
  });

  test('the Updated timestamp is fresh', async ({ page }) => {
    await open(page);
    const line = page.locator('.updated-line');
    await expect(line).toContainText('Updated');
    const iso = await line.getAttribute('data-updated');
    const ageMs = Date.now() - Date.parse(iso || '');
    expect(ageMs).toBeGreaterThanOrEqual(-5_000);
    expect(ageMs).toBeLessThan(120_000);
  });

  test('language switch in Settings persists across a reload', async ({ page }) => {
    await open(page);
    await page.locator('.bottom-bar').getByRole('button', { name: 'Settings' }).click();
    await page.locator('#cfg-lang').selectOption('it');
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    await expect(page.locator('.screen-picker h5')).toHaveText('Impostazioni');
    await page.getByRole('button', { name: 'Annulla' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    await expect(page.locator('html')).toHaveAttribute('translate', 'no');
    await expect(page.locator('[data-slide="current"] .vcard').first().locator('.vc-day')).toHaveText('Oggi');
    expect(await page.evaluate(() => localStorage.getItem('ks_lang'))).toBe('it');
  });
});

for (const L of LOCALES) {
  test.describe('Locale ' + L.tag, () => {
    test.use({ locale: L.tag });

    test('renders in ' + L.lang + ' with localized dates and no overflow', async ({ page }) => {
      await open(page);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('translate', 'no');
      await expect(page.locator('section.view-slide')).toHaveCount(7);
      await expect(page.locator('#slides-wrapper .vcard')).toHaveCount(8);
      const names = await page.locator('[data-slide="outlook-3"] .vc-day').allTextContents();
      expect(names).toEqual(await expectedDayNames(page, ({ en: 'en-US', it: 'it-IT', fr: 'fr-FR', es: 'es-ES' } as Record<string, string>)[L.lang], L.today, L.tomorrow));
      const ranges = await page.locator('.bd-range').allTextContents();
      expect(ranges[0].startsWith(L.today)).toBeTruthy();
      const dated = ranges.flatMap(r => r.split(' – ')).map(s => s.trim()).filter(s => s !== L.today && s !== L.tomorrow);
      expect(dated.length).toBeGreaterThan(0);
      for (const d of dated) expect(d).toMatch(L.months);
      expect(await page.evaluate(() => document.documentElement.textContent || '')).not.toMatch(/John/);
      await expect(page.locator('.bottom-bar').getByRole('button', { name: L.settings })).toBeVisible();
      await expect(page.locator('[data-slide="current"] .vc-desc').first()).toHaveText(L.sky);   // weather text asked for in this language
      await noHorizontalOverflow(page);
      // the legend and Settings panels must fit too
      await page.locator('.legend-btn').click();
      await expect(page.locator('.legend-dialog')).toBeVisible();
      await noHorizontalOverflow(page);
      await page.locator('.legend-dialog .btn-primary').click();
      await page.locator('.bottom-bar').getByRole('button', { name: L.settings }).click();
      await expect(page.locator('#cfg-lang')).toHaveValue(L.lang);
      await noHorizontalOverflow(page);
    });
  });
}
