<script>
  import { onMount, afterUpdate } from 'svelte';
  import bd2026raw from '../../bd_calendar_2026.json';
  import bd2027raw from '../../bd_calendar_2027.json';
  import VCard from './VCard.svelte';
  import { LANGS, LANG_NAMES, INTL_LOCALE, detectLang, loadLang, saveLang, makeT } from './i18n.js';
  import './cards.css';
  import './card-accent.css';

  // ── Constants ───────────────────────────────────────────────────────────────
  const OWM_KEY = import.meta.env.VITE_OWM_API_KEY || '';
  const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
  const DEFAULT_ZIP = '10001';
  const LS_ZIP_KEY   = 'kosmostream_zip';
  const LS_LOC_KEY   = 'kosmostream_location';
  const LS_PREFS_KEY = 'ks_prefs';
  const LS_UNITS_MANUAL_KEY = 'ks_units_manual';
  const LS_SCREENS_KEY = 'ks_screens';

  const TRACKS = [
    'music/Daybreak Doppler.mp3',
    'music/Doppler Drizzle.mp3',
    'music/Ice Waltz for Seeds.mp3',
    'music/Kosmophytotrophia-Stroke.mp3',
    'music/Winter Forecast Wonderland.mp3',
  ];

  const KOSMO_TIP_COUNT = 4;   // tips live in src/locales/*.json (kosmo.tips)

  const US_STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
  const US_STATE_NAMES = Object.fromEntries('alabama:AL,alaska:AK,arizona:AZ,arkansas:AR,california:CA,colorado:CO,connecticut:CT,delaware:DE,florida:FL,georgia:GA,hawaii:HI,idaho:ID,illinois:IL,indiana:IN,iowa:IA,kansas:KS,kentucky:KY,louisiana:LA,maine:ME,maryland:MD,massachusetts:MA,michigan:MI,minnesota:MN,mississippi:MS,missouri:MO,montana:MT,nebraska:NE,nevada:NV,new hampshire:NH,new jersey:NJ,new mexico:NM,new york:NY,north carolina:NC,north dakota:ND,ohio:OH,oklahoma:OK,oregon:OR,pennsylvania:PA,rhode island:RI,south carolina:SC,south dakota:SD,tennessee:TN,texas:TX,utah:UT,vermont:VT,virginia:VA,washington:WA,west virginia:WV,wisconsin:WI,wyoming:WY'.split(',').map(x => x.split(':')));
  const COUNTRY_ALIASES = { 'USA': 'US', 'UNITED STATES': 'US', 'UNITED STATES OF AMERICA': 'US', 'UK': 'GB', 'UNITED KINGDOM': 'GB', 'ENGLAND': 'GB', 'FRANCE': 'FR', 'GERMANY': 'DE', 'CANADA': 'CA', 'MEXICO': 'MX', 'SPAIN': 'ES', 'ITALY': 'IT', 'AUSTRALIA': 'AU', 'NEW ZEALAND': 'NZ', 'IRELAND': 'IE', 'NETHERLANDS': 'NL', 'PORTUGAL': 'PT', 'BRAZIL': 'BR', 'INDIA': 'IN', 'JAPAN': 'JP', 'SWITZERLAND': 'CH', 'BELGIUM': 'BE', 'AUSTRIA': 'AT', 'SWEDEN': 'SE', 'NORWAY': 'NO' };

  // Day types shown in the legend, in order. Their titles and text live in src/locales/*.json (legend.items).
  const LEGEND = ['fruit', 'root', 'leaf', 'flower', 'rest'];

  // Slide ids in order. Their names ("label", and "short" shown with the slide dots) live in src/locales/*.json (slides).
  const SLIDE_META = ['current', 'outlook-3', 'outlook-7', 'almanac', 'bd-outlook', 'vinter', 'kosmogrow'].map(id => ({ id }));

  // One colour per day type (used for the card stripe, the type label, the icons and the legend).
  const TYPE_COLOR = { fruit: '#ff7b7b', root: '#cf9461', leaf: '#62d394', flower: '#c4a4ff', rest: '#9fb2c8' };

  // Merge all available years so dates in either year resolve.
  const bdCalendar = { ...(bd2026raw['2026'] || {}), ...(bd2027raw['2027'] || {}) };

  // ── State ──────────────────────────────────────────────────────────────────
  const hasLS = typeof localStorage !== 'undefined';
  // Language: saved choice, else the browser language, else English. t(key, vars) reads src/locales/<lang>.json.
  let lang = detectLang();   // main.js has already loaded its strings
  let t = makeT(lang);
  function intl() { return INTL_LOCALE[lang] || 'en-US'; }
  // Last good location: { query, name, country, lat, lon }. A failed lookup never replaces it.
  // Countries that use °F: the US and its territories, plus Liberia, Myanmar and the Bahamas.
  const FAHRENHEIT_COUNTRIES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'LR', 'MM', 'BS']);
  let loc = readSavedLocation();
  let zip = (loc && loc.query) || (hasLS && localStorage.getItem(LS_ZIP_KEY)) || DEFAULT_ZIP;
  let zipInput = zip;
  let zipNeedsSetup = hasLS && loc === null && localStorage.getItem(LS_ZIP_KEY) === null;
  let locationName = (loc && loc.name) || '';
  let locError = '';
  let locating = false;
  let weatherNote = '';
  let hasData = false;
  let lastRows = [];
  let lastRowsKey = '';
  let unitsManual = false;   // true only after the user picked units in Settings (ks_units_manual)
  let showLegend = false;

  let forecast = [];   // [{date, display_label, wx, bd, suggestion}]
  let space = null;
  let bdRanges = [];
  let moonPhases = [];
  let loading = true;
  let error = '';
  let lastUpdated = '';

  // Slide management
  let slideIndex = 0;
  let visibleSlideIds = SLIDE_META.map(s => s.id);
  let slideTimer = null;
  let bdPageTimer = null;
  let bdPageIndex = 0;
  let kosmoTipIndex = 0;
  let slidesStarted = false;

  // Settings
  let units = defaultUnits(loc && loc.country);
  let scrollSeconds = 12;
  let muted = false;
  let kioskMode = false;

  // UI panels
  let showSettings = false;
  // Card style: 'clean' (default: thin top line plus a subtle tint) or 'glow' (the earlier left stripe).
  const LS_CARD_STYLE_KEY = 'ks_card_style';
  function loadCardStyle() {
    try { return localStorage.getItem(LS_CARD_STYLE_KEY) === 'glow' ? 'glow' : 'clean'; } catch (e) { return 'clean'; }
  }
  let cardStyle = loadCardStyle();
  function setCardStyle(v) {
    cardStyle = v === 'glow' ? 'glow' : 'clean';
    try { localStorage.setItem(LS_CARD_STYLE_KEY, cardStyle); } catch (e) {}
  }
  let expanded = {};   // cards opened to their full tip, keyed by slide and day
  let screenPickerSelected = new Set(SLIDE_META.map(s => s.id));

  // Window width for responsive BD pager
  let windowWidth = typeof window !== 'undefined' ? window.innerWidth : 800;

  // Music
  let audioEl = null;
  let audioReady = false;
  let musicStarted = false;
  let playlist = [];
  let trackIndex = 0;

  // Swipe tracking
  let swipeStartX = 0, swipeStartY = 0;

  // ── Reactive declarations ──────────────────────────────────────────────────
  $: visibleSlides = SLIDE_META.filter(s => visibleSlideIds.includes(s.id));
  $: scrollIntervalMs = scrollSeconds * 1000;
  $: bdPageSize = windowWidth >= 768 ? 6 : 3;
  $: bdTotalPages = Math.max(1, Math.ceil(bdRanges.length / bdPageSize));
  $: bdPageRanges = bdRanges.slice(bdPageIndex * bdPageSize, (bdPageIndex + 1) * bdPageSize);
  $: bd = forecast[0]?.bd || null;
  $: wx = forecast[0]?.wx || null;
  // "lang" is passed so these rebuild when the language changes.
  $: alerts = buildAlerts(bd, wx, space, lang);
  $: currentSuggestion = buildSuggestion(bd, wx, space, lang);
  $: cards = buildCards(forecast, space, units, alerts, lang);
  $: geo = geoInfo(space, lang);
  // Tooltip and screen-reader label for the music button: "Mute" only while music is playing, otherwise "Unmute" (a tap starts or unmutes it).
  $: musicLabel = musicStarted && !muted && !playBlocked ? t('header.mute') : t('header.unmute');

  // ── Helpers ────────────────────────────────────────────────────────────────
  // Local calendar date as YYYY-MM-DD (not UTC, which rolls over in the evening in the Americas).
  function localISODate(d) {
    const pad = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function todayISO() { return localISODate(new Date()); }
  function addDaysISO(iso, n) {
    const d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return localISODate(d);
  }

  function readSavedLocation() {
    if (typeof localStorage === 'undefined') return null;
    try {
      const v = JSON.parse(localStorage.getItem(LS_LOC_KEY) || 'null');
      if (v && Number.isFinite(v.lat) && Number.isFinite(v.lon)) return v;
    } catch { /* ignore bad data */ }
    return null;
  }

  // Imperial for those countries (or by browser language before a location is known); metric everywhere else.
  function defaultUnits(country) {
    if (country) return FAHRENHEIT_COUNTRIES.has(String(country).toUpperCase()) ? 'imperial' : 'metric';
    const lang = typeof navigator !== 'undefined' ? (navigator.language || '') : '';
    return /^en-US$/i.test(lang) ? 'imperial' : 'metric';
  }

  // A day's type can change partway through ("Fruit to Root"). One rule everywhere:
  // the day is shown as its LATER type (icon, colour, cellar note); both types are named in the text.
  function bdParts(type) {
    return String(type || '').toLowerCase().split(/\s+to\s+/).map(x => x.trim()).filter(Boolean);
  }
  function bdMain(type) {
    const p = bdParts(type);
    return p.length ? p[p.length - 1] : '';
  }
  function bdIsRest(t) { return t === 'rest' || t === 'barren'; }
  function bdHasRest(type) { return bdParts(type).some(bdIsRest); }
  function cap(w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : ''; }

  function formatDate(v) {
    if (!v) return '';
    try { return new Date(v).toLocaleString(intl()); } catch { return ''; }
  }

  function formatTemp(min, max, u) {
    u = u || units;
    if (min == null || max == null) return '—';
    if (u === 'imperial') return `${Math.round(min * 9/5 + 32)}–${Math.round(max * 9/5 + 32)}°F`;
    return `${Math.round(min)}–${Math.round(max)}°C`;
  }

  function formatPop(pop) { return `${Math.round((Number(pop) || 0) * 100)}%`; }

  function suffix(n) {
    if (n >= 10 && n <= 20) return 'th';
    return { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
  }

  function dayLabel(dateStr, todayStr) {
    const today = new Date(todayStr + 'T00:00:00');
    const target = new Date(dateStr + 'T00:00:00');
    const delta = Math.round((target - today) / 86400000);
    const day = target.getDate();
    const en = lang === 'en';
    // English keeps its ordinals ("December 16th"); the other languages use the native form ("16 dicembre").
    const prettyDate = en
      ? `${target.toLocaleDateString('en-US', { month: 'long' })} ${day}${suffix(day)}`
      : target.toLocaleDateString(intl(), { day: 'numeric', month: 'long' });
    if (delta === 0) return t('day.todayWith', { date: prettyDate });
    if (delta === 1) return t('day.tomorrowWith', { date: prettyDate });
    const weekday = cap(target.toLocaleDateString(intl(), { weekday: 'long' }));
    return en ? `${weekday} ${day}${suffix(day)}` : `${weekday} ${day}`;
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ── BD calendar helpers ────────────────────────────────────────────────────
  // The free app never shows clock times, so any time written into the calendar text is removed.
  function cleanNote(text) {
    if (!text || text === '-') return null;
    const out = String(text)
      .replace(/\s*\b(?:at|around|from|until|by)\s+\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?/gi, '')
      .replace(/\b\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?/gi, '')
      .replace(/\s{2,}/g, ' ').replace(/\s+([;,.])/g, '$1').replace(/^[\s;,]+|[\s;,]+$/g, '');
    return out || null;
  }
  function lookupBD(isoDate) {
    const e = bdCalendar[isoDate];
    if (!e) return null;
    return {
      type: e.type || '',
      phase: e.phase || '',
      activities: cleanNote(e.activities) || '',
      notes: cleanNote(e.notes),
    };
  }

  function buildBdRanges(todayStr, daysAhead = 30) {
    const rows = [];
    const start = new Date(todayStr + 'T00:00:00');
    for (let i = 0; i < daysAhead; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const e = bdCalendar[localISODate(d)];
      if (e) rows.push(e);
    }
    if (!rows.length) return [];
    const items = [];
    let current = null;
    for (const r of rows) {
      const bdType = (r.type || '').trim();
      if (!bdType) continue;
      const dateD = new Date(r.date + 'T00:00:00');
      if (current && bdType.toLowerCase() === current.type.toLowerCase()) {
        const diff = Math.round((dateD - new Date(current.end + 'T00:00:00')) / 86400000);
        if (diff === 1) { current.end = r.date; continue; }
      }
      if (current) items.push(current);
      current = { type: bdType, phase: r.phase || '', start: r.date, end: r.date, activities: r.activities || '' };
    }
    if (current) items.push(current);
    const todayD = new Date(todayStr + 'T00:00:00');
    const fmt = shortDate;
    return items.map(it => {
      const s = new Date(it.start + 'T00:00:00'), e = new Date(it.end + 'T00:00:00');
      const deltaS = Math.round((s - todayD) / 86400000);
      const deltaE = Math.round((e - todayD) / 86400000);
      const sl = deltaS === 0 ? t('day.today') : deltaS === 1 ? t('day.tomorrow') : fmt(s);
      const el = deltaE === 0 ? t('day.today') : deltaE === 1 ? t('day.tomorrow') : fmt(e);
      return { type: it.type, phase: it.phase, activities: it.activities,
        display_range: it.start === it.end ? sl : `${sl} – ${el}` };
    });
  }

  // Short month and day in the chosen language: "Jan 3", "3 gen", "3 janv.", "3 ene".
  function shortDate(d) {
    if (typeof d === 'string') d = new Date(d + 'T00:00:00');
    return d.toLocaleDateString(intl(), { month: 'short', day: 'numeric' });
  }
  // Day type as text in the chosen language, e.g. "Fruit to Root" -> "da Frutto a Radice".
  function typeText(type) {
    const p = bdParts(type).map(typeKey);
    if (!p.length) return type || '';
    const name = k => (TYPE_COLOR[k] || k === 'barren') ? t('type.' + k) : cap(k);
    return p.length > 1 ? t('type.transition', { a: name(p[0]), b: name(p[1]) }) : name(p[0]);
  }
  function phaseText(phase) { return t.data('phase', phase || ''); }
  function calText(text) { return t.data('cal', text || ''); }

  function buildMoonPhases(todayStr, limit = 12, daysAhead = 90) {
    const wanted = { 'new': 'New Moon', 'first quarter': 'First Quarter', 'full': 'Full Moon', 'last quarter': 'Last Quarter', 'third quarter': 'Last Quarter' };
    const phases = [], seen = new Set();
    const start = new Date(todayStr + 'T00:00:00');
    for (let i = 0; i < daysAhead; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const e = bdCalendar[localISODate(d)];
      if (!e) continue;
      const pl = (e.phase || '').toLowerCase();
      for (const [key, name] of Object.entries(wanted)) {
        if (pl.includes(key) && !seen.has(name)) {
          seen.add(name);
          phases.push({ date: e.date, phase: name });
          if (phases.length >= limit) return phases;
          break;
        }
      }
    }
    return phases;
  }

  // ── OWM ───────────────────────────────────────────────────────────────────
  const friendly = msg => Object.assign(new Error(msg), { friendly: true });

  async function owmGet(url, notFoundMsg) {
    let res;
    try { res = await fetch(url); }
    catch { throw friendly(t('errors.unreachable')); }
    if (res.status === 404) throw friendly(notFoundMsg);
    if (res.status === 401 || res.status === 403) throw friendly(t('errors.lookupUnavailable'));
    if (res.status === 429) throw friendly(t('errors.busy'));
    if (!res.ok) throw friendly(t('errors.hiccup'));
    return res.json();
  }

  function placeQueries(input) {
    const parts = input.split(',').map(x => x.trim()).filter(Boolean);
    const city = parts[0];
    const asCountry = x => COUNTRY_ALIASES[x.toUpperCase()] || x.toUpperCase();
    const asState = x => US_STATE_NAMES[x.toLowerCase()] || (US_STATES.has(x.toUpperCase()) ? x.toUpperCase() : null);
    if (parts.length === 1) return [city];
    if (parts.length === 2) {
      const out = [];
      const st = asState(parts[1]);
      if (st) out.push(city + ',' + st + ',US');
      const cc = asCountry(parts[1]);
      if (/^[A-Z]{2}$/.test(cc)) out.push(city + ',' + cc);
      if (!out.length) out.push(city + ',' + parts[1]);
      return out;
    }
    const country = asCountry(parts[parts.length - 1]);
    const state = asState(parts[1]) || parts[1];
    return [city + ',' + state + ',' + country, city + ',' + country];
  }

  function makeLoc(query, name, state, country, lat, lon) {
    const bits = [name || query];
    if (country === 'US') { if (state) bits.push(state); }
    else if (country) bits.push(country);
    return { query, name: bits.join(', '), country: country || '', lat: Number(lat), lon: Number(lon) };
  }

  // Accepts a ZIP/postal code or "City, State, Country". Throws a friendly Error if it can't be found.
  async function resolveLocation(raw) {
    const q = (raw || '').trim().replace(/\s+/g, ' ');
    const notFound = t('errors.notFound');
    if (!q) throw friendly(t('errors.empty'));
    if (q.length > 80 || !/^[\p{L}\p{N}\s,.'’-]+$/u.test(q))
      throw friendly(t('errors.badChars'));
    if (!OWM_KEY) throw friendly(t('errors.lookupUnavailable'));
    const usZip = q.match(/^(\d{5})(?:-\d{4})?$/);
    const postal = q.match(/^([A-Za-z0-9][A-Za-z0-9 -]{1,9}),\s*([A-Za-z]{2})$/);
    if (usZip || (postal && /\d/.test(postal[1]))) {
      const code = usZip ? usZip[1] + ',US' : postal[1].trim() + ',' + postal[2].toUpperCase();
      const z = await owmGet('https://api.openweathermap.org/geo/1.0/zip?zip=' + encodeURIComponent(code) + '&appid=' + OWM_KEY, notFound);
      if (!z || !Number.isFinite(z.lat) || !Number.isFinite(z.lon)) throw friendly(notFound);
      return makeLoc(q, z.name, null, z.country, z.lat, z.lon);
    }
    if (/^\d+$/.test(q)) throw friendly(t('errors.zipDigits'));
    if (!/\p{L}/u.test(q)) throw friendly(notFound);
    for (const query of placeQueries(q)) {
      const arr = await owmGet('https://api.openweathermap.org/geo/1.0/direct?q=' + encodeURIComponent(query) + '&limit=1&appid=' + OWM_KEY, notFound);
      if (Array.isArray(arr) && arr.length && Number.isFinite(arr[0].lat) && Number.isFinite(arr[0].lon)) {
        const pl = arr[0];
        return makeLoc(q, pl.name, pl.state, pl.country, pl.lat, pl.lon);
      }
    }
    throw friendly(notFound);
  }

  async function fetchForecast(lat, lon) {
    const data = await owmGet('https://api.openweathermap.org/data/2.5/forecast?lat=' + lat + '&lon=' + lon + '&appid=' + OWM_KEY + '&units=metric&lang=' + lang,
      t('errors.spotUnavailable'));
    const tz = Number.isFinite(data?.city?.timezone) ? data.city.timezone : -new Date().getTimezoneOffset() * 60;
    return aggregateAllDays(data.list || [], tz);
  }

  // Group the 3-hour slots into days at the forecast location (tzOffset seconds from UTC).
  function aggregateAllDays(list, tzOffset) {
    const buckets = {};
    for (const item of list) {
      const d = new Date((item.dt + tzOffset) * 1000).toISOString().slice(0, 10);
      if (!buckets[d]) buckets[d] = [];
      buckets[d].push(item);
    }
    const rows = [];
    for (const [day, items] of Object.entries(buckets).sort()) {
      const temps = items.map(i => i.main?.temp).filter(t => t != null);
      const pops  = items.map(i => i.pop).filter(p => p != null);
      let precip = 0;
      for (const i of items) precip += (i.rain?.['3h'] || 0) + (i.snow?.['3h'] || 0);
      const descCount = {}; let icon = '';
      for (const i of items) {
        const wx = (i.weather || [{}])[0];
        const d = wx.description || '';
        descCount[d] = (descCount[d] || 0) + 1;
        if (!icon) icon = wx.icon || '';
      }
      const description = Object.entries(descCount).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      rows.push({ date: day, wx: {
        temp_min: temps.length ? Math.min(...temps) : null,
        temp_max: temps.length ? Math.max(...temps) : null,
        pop: pops.length ? Math.max(...pops) : 0, precipitation: precip, description, icon,
      }});
    }
    return rows.slice(0, 7);
  }

  // ── NOAA Kp ────────────────────────────────────────────────────────────────
  async function fetchKp() {
    const res = await fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json');
    if (!res.ok) throw new Error(`Kp failed: HTTP ${res.status}`);
    const payload = await res.json();
    let rows = [];
    if (Array.isArray(payload)) {
      const first = payload[0];
      rows = (Array.isArray(first) && String(first[0]).toLowerCase() === 'time_tag') ? payload.slice(1) : payload;
    }
    const vals = rows.slice(-8).map(row => {
      const c = Array.isArray(row) ? row[1] : (row?.kp ?? row?.kp_index ?? row?.Kp ?? null);
      const n = parseFloat(c); return isNaN(n) ? null : n;
    }).filter(v => v != null);
    const kp_now = vals.length ? vals[vals.length - 1] : null;
    const kp_max = vals.length ? Math.max(...vals) : null;
    return { kp_now, kp_max, summary: kp_now != null ? `Kp now ${kp_now}, 24h max ${kp_max}` : 'Kp data unavailable' };
  }

  // ── Business logic ─────────────────────────────────────────────────────────
  function buildSuggestion(bdEntry, wxEntry, spaceEntry) {
    if (!bdEntry) return t('advice.noData');
    const parts = bdParts(bdEntry.type);
    const bdType = parts[parts.length - 1] || '';
    const pop = wxEntry?.pop ?? 0, tempMax = wxEntry?.temp_max ?? null, kp = spaceEntry?.kp_now ?? null;
    const baseKey = typeKey(bdType);
    let tip = ['fruit', 'root', 'leaf', 'flower', 'rest'].includes(baseKey) ? t('advice.base.' + baseKey) : t('advice.fallback');
    if (parts.length > 1) {
      if (parts.some(bdIsRest)) {
        tip = t('advice.restPart');
      } else {
        const a = parts[0], b = parts[1];
        const phrase = k => ['fruit', 'root', 'leaf', 'flower'].includes(k) ? t('advice.typePhrase.' + k) : k;
        tip = t('advice.moves', { a: typeText(a), b: typeText(b), pa: phrase(a), pb: phrase(b) });
      }
    }
    const ov = [];
    if (pop >= 0.5) ov.push(t('advice.rain'));
    if (tempMax != null && tempMax >= 30) ov.push(t('advice.heat'));
    if (kp != null && kp >= 5) ov.push(t('advice.space'));
    if (ov.length) tip += ' ' + ov.join(' ');
    return tip;
  }

  function buildAlerts(bdEntry, wxEntry, spaceEntry) {
    const result = [];
    const bdType = (bdEntry?.type || '').toLowerCase();
    if (bdType === 'rest' || bdType === 'barren')
      result.push({ kind: 'rest', level: 'danger', text: t('alerts.rest') });
    else if (bdHasRest(bdType))
      result.push({ kind: 'rest', level: 'danger', text: t('alerts.includesRest') });
    if (wxEntry) {
      const pop = (wxEntry.pop || 0) * 100;
      if (pop >= 60) result.push({ kind: 'rain', level: 'warning', text: t('alerts.rain', { n: Math.round(pop) }) });
    }
    if (spaceEntry?.kp_now != null && spaceEntry.kp_now >= 5)
      result.push({ kind: 'space', level: 'warning', text: t('alerts.space', { kp: spaceEntry.kp_now }) });
    return result;
  }

  function kpSegColor(seg) {
    return ['#2ecc71','#2ecc71','#27ae60','#f1c40f','#f39c12','#e67e22','#e74c3c','#c0392b','#8e0e00'][seg - 1];
  }

  function bdDotColor(type) {
    const t = bdMain(type);
    if (t.includes('fruit'))  return '#ff7b7b';
    if (t.includes('root'))   return '#cf9461';
    if (t.includes('leaf'))   return '#62d394';
    if (t.includes('flower')) return '#c4a4ff';
    return '#9fb2c8';
  }

  // ── Inline SVG icons ───────────────────────────────────────────────────────
  function bdIconSvg(type) {
    const t = bdMain(type);
    if (t.includes('fruit'))
      return `<svg class="bd-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="64" r="28" fill="none" stroke="#ff7b7b" stroke-width="7"/><path d="M50 22 C36 8 22 22 32 34" fill="none" stroke="#62d394" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M50 22 C64 8 78 22 68 34" fill="none" stroke="#62d394" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><line x1="50" y1="20" x2="50" y2="40" stroke="#62d394" stroke-width="7" stroke-linecap="round"/></svg>`;
    if (t.includes('root'))
      return `<svg class="bd-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><polygon points="50,78 32,36 68,36" fill="none" stroke="#cf9461" stroke-width="7" stroke-linejoin="round"/><path d="M50 20 C38 10 26 18 34 30" fill="none" stroke="#62d394" stroke-width="7" stroke-linecap="round"/><path d="M50 20 C62 10 74 18 66 30" fill="none" stroke="#62d394" stroke-width="7" stroke-linecap="round"/><line x1="50" y1="20" x2="50" y2="40" stroke="#62d394" stroke-width="7" stroke-linecap="round"/></svg>`;
    if (t.includes('leaf'))
      return `<svg class="bd-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><path d="M50 12 Q14 54 44 88 Q86 54 50 12" fill="#1f6f4a" stroke="#62d394" stroke-width="6" stroke-linejoin="round"/><path d="M50 21 Q48.5 48 46.5 78" fill="none" stroke="#b8f2c8" stroke-width="5" stroke-linecap="round"/><path d="M46 79 Q44.5 88 42.5 96" fill="none" stroke="#62d394" stroke-width="5" stroke-linecap="round"/><path d="M49 42 C42 46 37 54 35 62" fill="none" stroke="#b8f2c8" stroke-width="4" stroke-linecap="round"/><path d="M48 47 C55 50 60 57 62 64" fill="none" stroke="#b8f2c8" stroke-width="4" stroke-linecap="round"/></svg>`;
    if (t.includes('flower'))
      return `<svg class="bd-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="13" fill="#c4a4ff" stroke="#c4a4ff" stroke-width="3"/><ellipse cx="50" cy="26" rx="10" ry="18" fill="none" stroke="#c4a4ff" stroke-width="5" transform="rotate(0 50 50)"/><ellipse cx="50" cy="26" rx="10" ry="18" fill="none" stroke="#c4a4ff" stroke-width="5" transform="rotate(60 50 50)"/><ellipse cx="50" cy="26" rx="10" ry="18" fill="none" stroke="#c4a4ff" stroke-width="5" transform="rotate(120 50 50)"/><ellipse cx="50" cy="26" rx="10" ry="18" fill="none" stroke="#c4a4ff" stroke-width="5" transform="rotate(180 50 50)"/><ellipse cx="50" cy="26" rx="10" ry="18" fill="none" stroke="#c4a4ff" stroke-width="5" transform="rotate(240 50 50)"/><ellipse cx="50" cy="26" rx="10" ry="18" fill="none" stroke="#c4a4ff" stroke-width="5" transform="rotate(300 50 50)"/></svg>`;
    if (t.includes('rest') || t.includes('barren'))
      return `<svg class="bd-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="36" fill="none" stroke="#9fb2c8" stroke-width="7"/><line x1="30" y1="50" x2="70" y2="50" stroke="#9fb2c8" stroke-width="7" stroke-linecap="round"/></svg>`;
    return `<svg class="bd-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="36" fill="none" stroke="#9fb3c8" stroke-width="7"/></svg>`;
  }

  function moonIconSvg(phase) {
    const p = (phase || '').toLowerCase(), s = '#c7d3e3';
    if (p.includes('new'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/></svg>`;
    if (p.includes('full'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="${s}" stroke="${s}" stroke-width="6"/></svg>`;
    if (p.includes('first quarter'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/><path d="M50 10 A40 40 0 0 1 50 90 L50 10 Z" fill="${s}"/></svg>`;
    if (p.includes('last quarter') || p.includes('third quarter'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/><path d="M50 10 A40 40 0 0 0 50 90 L50 10 Z" fill="${s}"/></svg>`;
    if (p.includes('waxing gibbous'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/><path d="M50 12 A38 38 0 0 1 50 88 A24 38 0 0 1 50 12 Z" fill="${s}"/></svg>`;
    if (p.includes('waning gibbous'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/><path d="M50 12 A38 38 0 0 0 50 88 A24 38 0 0 0 50 12 Z" fill="${s}"/></svg>`;
    if (p.includes('waxing'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/><path d="M50 12 A38 38 0 0 1 50 88 A24 38 0 0 0 50 12 Z" fill="${s}"/></svg>`;
    if (p.includes('waning'))
      return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/><path d="M50 12 A38 38 0 0 0 50 88 A24 38 0 0 1 50 12 Z" fill="${s}"/></svg>`;
    return `<svg class="moon-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="none" stroke="${s}" stroke-width="6"/></svg>`;
  }

  // ── Vinter helpers ─────────────────────────────────────────────────────────
  // Cellar labels and text live in src/locales/*.json (cellar.label, cellar.text).
  const CELLAR_COLOR = { fruit: '#ff7b7b', flower: '#c4a4ff', root: '#cf9461', leaf: '#62d394', rest: '#9fb2c8', barren: '#e74c3c' };

  function vinterCellar(bdEntry) {
    const k = bdMain(bdEntry?.type);
    if (!CELLAR_COLOR[k]) return { label: t('cellar.label.unclassified'), color: '#9fb3c8', text: t('cellar.text.unclassified') };
    return { label: t('cellar.label.' + k), color: CELLAR_COLOR[k], text: t('cellar.text.' + k) };
  }

  function vinterMoon(bdEntry) {
    const p = (bdEntry?.phase || '').toLowerCase();
    if (p.includes('waxing') || p.includes('crescent')) return t('cellar.moon.waxing');
    if (p.includes('waning'))          return t('cellar.moon.waning');
    if (p.includes('full'))            return t('cellar.moon.full');
    if (p.includes('new'))             return t('cellar.moon.new');
    if (p.includes('first quarter'))   return t('cellar.moon.firstQuarter');
    if (p.includes('last quarter') || p.includes('third quarter')) return t('cellar.moon.lastQuarter');
    return bdEntry?.phase ? t('cellar.moon.phase', { phase: phaseText(bdEntry.phase) }) : t('cellar.moon.unavailable');
  }

  function vinterKp(spaceEntry) {
    const kp = spaceEntry?.kp_now;
    if (kp == null) return t('cellar.kp.unavailable');
    if (kp >= 5) return t('cellar.kp.high', { kp });
    if (kp >= 3) return t('cellar.kp.mid', { kp });
    return t('cellar.kp.low', { kp });
  }

  function vinterTemp(wxEntry) {
    const tmax = wxEntry?.temp_max;
    if (tmax == null) return t('cellar.temp.ok');
    if (tmax >= 28) return t('cellar.temp.hot', { t: Math.round(tmax) });
    if (tmax <= 5)  return t('cellar.temp.cold', { t: Math.round(tmax) });
    return t('cellar.temp.ok');
  }

  function vinterNextHint(bdEntry, ranges) {
    const k = bdMain(bdEntry?.type);
    const better = ['fruit', 'flower'];
    if (!better.includes(k) && ranges?.length) {
      const next = ranges.find(r => better.includes(bdMain(r.type)));
      if (next) {
        const main = bdMain(next.type);
        // English keeps "{type} day" with the full type ("Root to Flower day"); other languages name the day type.
        return t('cellar.nextHint', { type: next.type, dayType: t('dayType.' + main).toLocaleLowerCase(intl()), range: next.display_range });
      }
    }
    return '';
  }

  // ── Day cards (shared by Today, Planting Outlook and Extended Outlook) ────────
  const NEUTRAL_COLOR = '#9fb3c8';
  // The short phrases for each day type (plan.short, plan.action, plan.doText, ...) live in src/locales/*.json.
  const P = (group, k) => t('plan.' + group + '.' + k);

  function typeKey(t) { t = String(t || '').toLowerCase().trim(); return t === 'barren' ? 'rest' : t; }
  function typeParts(type) {
    return bdParts(type).map(typeKey).filter(k => TYPE_COLOR[k]).map(k => ({ key: k, label: t('type.' + k), color: TYPE_COLOR[k] }));
  }
  function condIcon(icon, desc) {
    const map = { '01': '☀️', '02': '🌤️', '03': '⛅', '04': '☁️', '09': '🌧️', '10': '🌦️', '11': '⛈️', '13': '🌨️', '50': '🌫️' };
    const c = String(icon || '').slice(0, 2);
    if (map[c]) return map[c];
    const d = String(desc || '').toLowerCase();
    if (d.includes('thunder')) return '⛈️';
    if (d.includes('rain') || d.includes('drizzle') || d.includes('shower')) return '🌧️';
    if (d.includes('snow')) return '🌨️';
    if (d.includes('cloud')) return '☁️';
    if (d.includes('clear') || d.includes('sun')) return '☀️';
    return '🌡️';
  }
  function shortDayName(date, idx) {
    if (idx === 0) return t('day.today');
    if (idx === 1) return t('day.tomorrow');
    const d = new Date(date + 'T00:00:00');
    return cap(d.toLocaleDateString(intl(), { weekday: 'short' })) + ' ' + d.getDate();
  }

  function buildCards(list, spaceEntry, u, alertList) {
    return (list || []).map((item, idx) => {
      const parts = typeParts(item.bd && item.bd.type);
      const hasRest = parts.some(p => p.key === 'rest');
      const w = item.wx;
      const pop = w ? (Number(w.pop) || 0) : 0;
      const hot = !!(w && w.temp_max != null && w.temp_max >= 30);

      let action, doList, avoidList;
      if (!parts.length) {
        action = t('plan.noGuidance'); doList = [t('plan.checkBack')]; avoidList = [t('plan.planningAround')];
      } else if (parts.length === 1) {
        const k = parts[0].key;
        action = P('action', k); doList = [P('doText', k)]; avoidList = [P('avoidText', k)];
      } else {
        const a = parts[0].key, b = parts[1].key;
        action = hasRest ? t('plan.lightUpkeep') : cap(t('plan.then', { a: P('short', a), b: P('short', b) }));
        doList = [t('plan.then', { a: P('doShort', a), b: P('doShort', b) })];
        avoidList = Array.from(new Set([P('avoidShort', a), P('avoidShort', b)]));
      }
      if (pop >= 0.5) { doList = [...doList, t('plan.coverSeedlings')]; avoidList = [...avoidList, t('plan.overwatering')]; }
      if (hot) avoidList = [...avoidList, t('plan.heatTransplant')];

      const tags = [];
      if (idx === 0) {
        for (const a of (alertList || [])) {
          if (a.kind === 'rest') tags.push({ kind: 'rest', icon: '⏸️', text: parts.length > 1 ? t('tags.includesRest') : t('tags.noSowing'), title: a.text });
          else if (a.kind === 'rain') tags.push({ kind: 'rain', icon: '🌧️', text: t('tags.rainLikely'), title: a.text });
          else if (a.kind === 'space') tags.push({ kind: 'space', icon: '⚡', text: (spaceEntry && spaceEntry.kp_now >= 5) ? t('tags.spaceStorm') : t('tags.spaceUnsettled'), title: a.text });
        }
      }

      const phase = item.bd ? item.bd.phase : '';
      return {
        key: item.date,
        dayName: shortDayName(item.date, idx),
        parts,
        typeLabel: parts.length === 1 ? t('dayType.' + parts[0].key) : '',
        c1: parts.length ? parts[0].color : NEUTRAL_COLOR,
        c2: parts.length ? parts[parts.length - 1].color : NEUTRAL_COLOR,
        iconSvg: bdIconSvg(item.bd ? item.bd.type : ''),
        moonSvg: phase ? moonIconSvg(phase) : '',
        phase: phaseText(phase),
        action,
        doText: doList.join(', '),
        avoidText: avoidList.join(', '),
        tags,
        wx: w ? { icon: condIcon(w.icon, w.description), temp: formatTemp(w.temp_min, w.temp_max, u), desc: w.description || '', rain: Math.round(pop * 100) } : null,
        full: buildSuggestion(item.bd, item.wx, spaceEntry),
        activities: item.bd ? calText(item.bd.activities) : '',
        notes: item.bd && item.bd.notes ? calText(item.bd.notes) : null,
      };
    });
  }

  // Space weather as a plain word: below Kp 4 is Calm, 4 is Unsettled, 5 and up is Stormy.
  function geoInfo(sp) {
    const kp = sp && sp.kp_now != null ? sp.kp_now : null;
    if (kp == null) return { word: t('geo.noData'), color: '#b6c3d5', action: t('geo.actionNoData'), kp: null, max: null };
    const max = sp.kp_max != null ? sp.kp_max : kp;
    if (kp >= 5) return { word: t('geo.stormy'), color: '#ff8cba', action: t('geo.actionStormy'), kp, max };
    if (kp >= 4) return { word: t('geo.unsettled'), color: '#f2c94c', action: t('geo.actionUnsettled'), kp, max };
    return { word: t('geo.calm'), color: '#5ed0d0', action: t('geo.actionCalm'), kp, max };
  }

  function toggleCard(key) {
    const opening = !expanded[key];
    const next = { ...expanded };
    if (opening) next[key] = true; else delete next[key];
    expanded = next;
    // keep the slide on screen while someone is reading
    scheduleNext(opening ? Math.max(scrollIntervalMs, 45000) : scrollIntervalMs);
  }

  // ── Main refresh ───────────────────────────────────────────────────────────
  // Days always start at TODAY (by the device's local date). Weather is filled in where the
  // forecast has it; otherwise the day still shows its calendar guidance.
  async function refresh() {
    if (!hasData) loading = true;
    error = '';
    try {
      const today = todayISO();
      const kpPromise = fetchKp().catch(() => null);
      let rows = [], note = '';
      try {
        if (!OWM_KEY) throw friendly(t('errors.wxUnavailable'));
        if (!loc) {
          const resolved = await resolveLocation(zip);
          loc = resolved; locationName = resolved.name;
          if (!unitsManual) units = defaultUnits(resolved.country);
          if (hasLS && !zipNeedsSetup) localStorage.setItem(LS_LOC_KEY, JSON.stringify(resolved));
        }
        rows = await fetchForecast(loc.lat, loc.lon);
        lastRows = rows; lastRowsKey = loc.lat + ',' + loc.lon;
      } catch (err) {
        note = (err && err.friendly) ? err.message : t('errors.wxUnavailable');
        if (loc && lastRowsKey === loc.lat + ',' + loc.lon && lastRows.length) {
          rows = lastRows; note = t('errors.stale');
        }
      }
      space = (await kpPromise) || space;
      const byDate = {};
      for (const r of rows) byDate[r.date] = r.wx;
      forecast = Array.from({ length: 6 }, (_, i) => {
        const date = addDaysISO(today, i);
        const w = byDate[date] || null;
        const b = lookupBD(date);
        return { date, wx: w, display_label: dayLabel(date, today), bd: b, suggestion: buildSuggestion(b, w, space) };
      });
      weatherNote = note;
      bdRanges   = buildBdRanges(today, 30);
      moonPhases = buildMoonPhases(today, 12, 90);
      lastUpdated = new Date().toISOString();
      hasData = true;
    } catch (err) {
      error = t('app.unableToLoad', { msg: err?.message || t('app.unknownError') });
    } finally {
      loading = false;
    }
  }

  // Only a location that resolves is kept. A failed lookup shows a message and leaves the last good one alone.
  async function applyZip() {
    if (locating) return;
    locError = '';
    locating = true;
    try {
      const resolved = await resolveLocation(zipInput);
      loc = resolved; zip = resolved.query; locationName = resolved.name; zipNeedsSetup = false;
      if (!unitsManual) units = defaultUnits(resolved.country);
      if (hasLS) {
        localStorage.setItem(LS_LOC_KEY, JSON.stringify(resolved));
        localStorage.setItem(LS_ZIP_KEY, resolved.query);
      }
      await refresh();
    } catch (err) {
      locError = (err && err.friendly) ? err.message : t('errors.lookupFailed');
    } finally {
      locating = false;
    }
  }

  // ── Slide management ───────────────────────────────────────────────────────
  function scheduleNext(delayMs) {
    clearTimeout(slideTimer);
    slideTimer = setTimeout(advanceSlide, delayMs);
  }

  function goToSlide(newIdx) {
    expanded = {};
    clearTimeout(slideTimer); clearTimeout(bdPageTimer);
    const count = visibleSlides.length;
    if (!count) return;
    slideIndex = ((newIdx % count) + count) % count;
    const slide = visibleSlides[slideIndex];
    if (slide?.id === 'bd-outlook') { bdPageIndex = 0; bdPagerStart(); }
    else if (slide?.id === 'kosmogrow') { kosmoTipIndex = (kosmoTipIndex + 1) % KOSMO_TIP_COUNT; scheduleNext(scrollIntervalMs); }
    else { scheduleNext(scrollIntervalMs); }
  }

  function advanceSlide() { goToSlide(slideIndex + 1); }
  function prevSlideNav()  { goToSlide(slideIndex - 1); }

  function advanceBdPage() {
    clearTimeout(bdPageTimer);
    if (bdPageIndex + 1 < bdTotalPages) { bdPageIndex++; bdPagerStart(); }
    else advanceSlide();
  }

  function bdPagerStart() {
    if (bdTotalPages <= 1) { scheduleNext(scrollIntervalMs); return; }
    bdPageTimer = setTimeout(() => {
      if (bdPageIndex + 1 < bdTotalPages) { bdPageIndex++; bdPagerStart(); }
      else advanceSlide();
    }, Math.max(scrollIntervalMs, 7000));
  }

  function startSlides() {
    clearTimeout(slideTimer); clearTimeout(bdPageTimer);
    goToSlide(slideIndex);
  }

  // ── Settings ───────────────────────────────────────────────────────────────
  // The language applies at once and is remembered (like the card style). Page translation stays off (translate="no").
  async function setLang(v) {
    if (!LANGS.includes(v) || v === lang) return;
    v = await loadLang(v);
    lang = v; t = makeT(v); saveLang(v);
    if (typeof document !== 'undefined') document.documentElement.lang = v;
    locError = '';
    if (hasData) refresh();   // rebuilds the day texts and fetches weather descriptions in the new language
  }

  function loadPrefs() {
    if (typeof localStorage === 'undefined') return;
    const p = JSON.parse(localStorage.getItem(LS_PREFS_KEY) || '{}');
    // Only a choice the user made in Settings counts. Older versions saved a units value even when the
    // user never picked one, so a saved value without the manual flag is ignored and the location decides.
    let manual = null;
    try { manual = localStorage.getItem(LS_UNITS_MANUAL_KEY); } catch (e) {}
    if (manual && (manual === 'metric' || manual === 'imperial')) { units = manual; unitsManual = true; }
    else if (p.units && !manual) { /* stale value from an older version: ignore */ }
    if (p.scrollSeconds) scrollSeconds = p.scrollSeconds;
    if (p.muted != null) muted = p.muted;
    if (p.kiosk)         kioskMode = p.kiosk;
  }

  // The user picked units in Settings: remember that choice and keep it when the location changes.
  function chooseUnits(v) {
    units = v === 'metric' ? 'metric' : 'imperial';
    unitsManual = true;
    try { localStorage.setItem(LS_UNITS_MANUAL_KEY, units); } catch (e) {}
  }

  function savePrefs() {
    const chosen = Array.from(screenPickerSelected);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_PREFS_KEY, JSON.stringify({ ...(unitsManual ? { units } : {}), scrollSeconds, muted, kiosk: kioskMode }));
      localStorage.setItem(LS_SCREENS_KEY, JSON.stringify(chosen));
    }
    visibleSlideIds = chosen.length ? chosen : SLIDE_META.map(s => s.id);
    slideIndex = 0;
    if (kioskMode) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
    showSettings = false;
    startSlides();
  }

  // ── Screen picker ──────────────────────────────────────────────────────────
  function loadScreens() {
    if (typeof localStorage === 'undefined') return SLIDE_META.map(s => s.id);
    const stored = JSON.parse(localStorage.getItem(LS_SCREENS_KEY) || '[]');
    if (!Array.isArray(stored) || !stored.length) return SLIDE_META.map(s => s.id);
    return stored.filter(id => SLIDE_META.some(s => s.id === id));
  }

  function toggleScreen(id) {
    const s = new Set(screenPickerSelected);
    if (s.has(id)) s.delete(id); else s.add(id);
    screenPickerSelected = s;
  }

  // ── Music ──────────────────────────────────────────────────────────────────
  // Two ways to play the playlist through one <audio> element that the speaker tap unlocks:
  // 1. Streaming (Media Source Extensions, where MP3 is supported): the element gets one MediaSource
  //    and play() is called once, inside the tap. Later tracks are appended to the same stream, so the
  //    source never changes and play() is never called again. Mobile browsers that block autoplay
  //    (for example Brave on Android) can refuse play() outside a tap, which stops a playlist that
  //    swaps the src and calls play() again when a track ends.
  // 2. Classic (fallback): swap the src and call play() when a track ends, as before.
  let mse = null;
  let sourceBuffer = null;
  let mseActive = false;
  let mseGen = 0;            // bumps when streaming stops, so stale async steps do nothing
  let mseAppending = false;
  let mseQueue = [];         // fetched tracks waiting to be appended, in order
  let mseFetchIndex = 0;     // next playlist index to fetch
  let mseAppended = [];      // { start, end, name } timeline ranges of appended tracks
  let mseLastAppended = '';
  let mseObjectUrl = '';
  let playBlocked = false;   // the browser refused to start the next track; the next speaker tap resumes
  let nextPreload = null;    // classic mode: warms the browser cache with the next track

  function mseSupported() {
    try { return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg'); }
    catch (e) { return false; }
  }

  function shuffleAfter(prev) {
    // A new random order that does not start with the track that just played.
    const p = shuffle(TRACKS);
    if (p.length > 1 && p[0] === prev) {
      const j = 1 + Math.floor(Math.random() * (p.length - 1));
      [p[0], p[j]] = [p[j], p[0]];
    }
    return p;
  }

  function initMusic() {
    if (!audioEl || audioReady) return;
    playlist = shuffle(TRACKS); trackIndex = 0;
    audioEl.muted = muted; audioReady = true;
    audioEl.preload = 'none';
    audioEl.src = playlist[trackIndex];
    audioEl.addEventListener('ended', onClassicEnded);
    audioEl.addEventListener('timeupdate', onMseTimeUpdate);
    audioEl.addEventListener('playing', () => { playBlocked = false; });
  }

  function onClassicEnded() {
    if (mseActive || !audioEl) return;
    const finished = playlist[trackIndex];
    trackIndex = (trackIndex + 1) % playlist.length;
    if (trackIndex === 0) playlist = shuffleAfter(finished);
    audioEl.src = playlist[trackIndex];
    if (!muted) playClassic();
    preloadNextClassic();
  }

  function playClassic() {
    if (!audioEl) return;
    const el = audioEl;
    const retry = () => {
      el.removeEventListener('canplay', retry);
      if (!muted && !mseActive && el.paused) el.play().then(() => { playBlocked = false; }, () => { playBlocked = true; });
    };
    el.play().then(() => { playBlocked = false; }, () => {
      // Not ready yet, or the browser refused: try again when the track can play.
      el.addEventListener('canplay', retry, { once: true });
      setTimeout(() => { if (!muted && !mseActive && el.paused) playBlocked = true; }, 1500);
    });
  }

  function preloadNextClassic() {
    if (mseActive || typeof Audio === 'undefined') return;
    const next = playlist[(trackIndex + 1) % playlist.length];
    try {
      if (!nextPreload) { nextPreload = new Audio(); nextPreload.preload = 'auto'; nextPreload.muted = true; }
      nextPreload.src = next;
      nextPreload.load();
    } catch (e) { /* preload is best effort */ }
  }

  // ── Streaming mode ──
  function startMse() {
    const el = audioEl;
    const gen = ++mseGen;
    mse = new MediaSource();
    mseActive = true;
    mseQueue = []; mseAppended = []; mseLastAppended = '';
    mseFetchIndex = trackIndex;
    mseObjectUrl = URL.createObjectURL(mse);
    el.src = mseObjectUrl;
    el.play().then(() => { playBlocked = false; }, () => { playBlocked = true; });
    const onOpen = async () => {
      if (gen !== mseGen) return;
      try {
        sourceBuffer = mse.addSourceBuffer('audio/mpeg');
        sourceBuffer.mode = 'sequence';
        await pumpMse(gen, true);   // first track, appended piece by piece as it downloads
        pumpMse(mseGen, false);    // next track, if less than 120 seconds remain ahead
      } catch (e) { fallbackToClassic(gen); }
    };
    if (mse.readyState === 'open') onOpen(); else mse.addEventListener('sourceopen', onOpen, { once: true });
  }

  function waitUpdate(sb) {
    return new Promise((resolve, reject) => {
      const ok = () => { sb.removeEventListener('error', bad); resolve(); };
      const bad = () => { sb.removeEventListener('updateend', ok); reject(new Error('sourcebuffer error')); };
      sb.addEventListener('updateend', ok, { once: true });
      sb.addEventListener('error', bad, { once: true });
    });
  }

  // Reads one track from the network and appends it to the stream piece by piece, so playback can
  // start before the whole track has downloaded. Resolves true when the whole track is appended.
  async function streamMseTrack(gen) {
    const el = audioEl;
    const sb = sourceBuffer;
    if (mseFetchIndex >= playlist.length) {
      playlist = shuffleAfter(playlist[playlist.length - 1]);
      mseFetchIndex = 0;
    }
    const name = playlist[mseFetchIndex];
    const res = await fetch(name);
    if (!res.ok) throw new Error('track fetch failed');
    if (gen !== mseGen) return false;
    // Free space before a new track: drop data that has already played, keeping 10 seconds behind.
    if (sb.buffered.length && el.currentTime > 15) {
      sb.remove(0, el.currentTime - 10);
      await waitUpdate(sb);
      if (gen !== mseGen) return false;
    }
    const start = sb.timestampOffset;
    let pending = null;   // a piece that did not fit yet
    const appendPiece = async (piece) => {
      for (;;) {
        if (gen !== mseGen) return false;
        try {
          sb.appendBuffer(piece);
          await waitUpdate(sb);
          return true;
        } catch (e) {
          if (!(e && e.name === 'QuotaExceededError')) throw e;
          // Buffer full: wait until playback frees space, then try the same piece again.
          await new Promise(r => setTimeout(r, 2000));
          if (gen !== mseGen) return false;
          if (sb.buffered.length && el.currentTime > 15 && !sb.updating) {
            sb.remove(0, el.currentTime - 10);
            await waitUpdate(sb);
          }
        }
      }
    };
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!(await appendPiece(value))) return false;
      }
    } else {
      const data = await res.arrayBuffer();
      if (!(await appendPiece(data))) return false;
    }
    if (gen !== mseGen) return false;
    mseFetchIndex++;
    const end = sb.buffered.length ? sb.buffered.end(sb.buffered.length - 1) : start;
    mseAppended.push({ start, end, name });
    while (mseAppended.length > 3) mseAppended.shift();
    mseLastAppended = name;
    return true;
  }

  async function pumpMse(gen, force) {
    if (gen !== mseGen || !mseActive || mseAppending || !sourceBuffer || !audioEl) return;
    const el = audioEl;
    const last = mseAppended[mseAppended.length - 1];
    // Start the next track once less than 120 seconds of appended audio remain ahead of playback.
    if (!force && last && last.end - el.currentTime >= 120) return;
    mseAppending = true;
    try {
      await streamMseTrack(gen);
    } catch (e) {
      fallbackToClassic(gen);
    } finally {
      mseAppending = false;
    }
  }

  function onMseTimeUpdate() {
    if (!mseActive || !audioEl) return;
    const t = audioEl.currentTime;
    const cur = mseAppended.find(r => t >= r.start && t < r.end);
    if (cur) {
      const i = playlist.indexOf(cur.name);
      if (i >= 0) trackIndex = i;
    }
    pumpMse(mseGen, false);
  }

  function stopMse() {
    mseGen++;
    mseActive = false;
    mse = null; sourceBuffer = null; mseQueue = []; mseAppended = [];
    if (mseObjectUrl) { try { URL.revokeObjectURL(mseObjectUrl); } catch (e) {} mseObjectUrl = ''; }
  }

  function fallbackToClassic(gen) {
    if (gen !== mseGen || !audioEl) return;
    const el = audioEl;
    const current = mseAppended.find(r => el.currentTime >= r.start && el.currentTime < r.end);
    stopMse();
    const i = current ? playlist.indexOf(current.name) : -1;
    if (i >= 0) trackIndex = i;
    el.src = playlist[trackIndex];
    if (!muted && musicStarted) playClassic();
  }

  function toggleMute() {
    muted = !muted;
    if (typeof localStorage !== 'undefined') {
      const p = JSON.parse(localStorage.getItem(LS_PREFS_KEY) || '{}');
      p.muted = muted; localStorage.setItem(LS_PREFS_KEY, JSON.stringify(p));
    }
    if (!audioEl) return;
    initMusic(); audioEl.muted = muted;
    if (!muted && audioEl.paused) {
      if (mseActive) audioEl.play().then(() => { playBlocked = false; }, () => { playBlocked = true; });
      else playClassic();
    }
  }

  function startMusic() {
    musicStarted = true;
    muted = false;
    if (audioEl) {
      initMusic();
      audioEl.muted = false;
      if (mseSupported()) {
        try { startMse(); } catch (e) { audioEl.src = playlist[trackIndex]; playClassic(); }
      } else {
        audioEl.preload = 'auto';
        playClassic();
        preloadNextClassic();
      }
    }
    if (typeof localStorage !== 'undefined') {
      const p = JSON.parse(localStorage.getItem(LS_PREFS_KEY) || '{}');
      p.muted = false; localStorage.setItem(LS_PREFS_KEY, JSON.stringify(p));
    }
  }

  function handleMusicButton() {
    if (!musicStarted) { startMusic(); return; }
    // The browser stopped the playlist between tracks: this tap resumes it instead of muting.
    if (!muted && playBlocked && audioEl && audioEl.paused) {
      audioEl.play().then(() => { playBlocked = false; }, () => {});
      return;
    }
    toggleMute();
  }

  // ── Touch/keyboard ─────────────────────────────────────────────────────────
  function onTouchStart(e) { swipeStartX = e.changedTouches[0].clientX; swipeStartY = e.changedTouches[0].clientY; }
  function onTouchEnd(e) {
    const dx = e.changedTouches[0].clientX - swipeStartX;
    const dy = e.changedTouches[0].clientY - swipeStartY;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 40) { if (dx < 0) advanceSlide(); else prevSlideNav(); }
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && showLegend) { showLegend = false; return; }
    if (showSettings || showLegend) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); advanceSlide(); }
    if (e.key === 'ArrowLeft'  || e.key === 'ArrowUp')   { e.preventDefault(); prevSlideNav(); }
  }

  // ── Adaptive phone density ─────────────────────────────────────────────────
  // On phones the three main slides scale their type and spacing with the screen (see the "Adaptive phone layout" CSS).
  // If a slide would still not fit, the whole app steps to a denser level (0 roomy down to 4 compact).
  // This runs before the browser paints, so there is no flicker, and it always starts again from the roomiest level.
  const FLUID_SLIDES = ['current', 'outlook-3', 'outlook-7'];
  const MAX_DENSITY = 4;
  function measureDensity() {
    if (typeof document === 'undefined') return;
    const root = document.getElementById('app-root');
    const wrap = document.getElementById('slides-wrapper');
    if (!root) return;
    if (!window.matchMedia('(max-width: 576px)').matches || !wrap) { root.removeAttribute('data-density'); return; }
    const slides = [...wrap.querySelectorAll('.view-slide.fluid')];
    if (!slides.length) { root.removeAttribute('data-density'); return; }
    wrap.classList.add('measuring');
    let chosen = MAX_DENSITY;
    for (let level = 0; level <= MAX_DENSITY; level++) {
      root.setAttribute('data-density', String(level));
      if (slides.every(el => el.scrollHeight <= el.clientHeight + 1)) { chosen = level; break; }
    }
    root.setAttribute('data-density', String(chosen));
    wrap.classList.remove('measuring');
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────
  onMount(() => {
    document.documentElement.lang = lang;
    loadPrefs();
    const saved = loadScreens();
    visibleSlideIds = saved; screenPickerSelected = new Set(saved);
    const onResize = () => { windowWidth = window.innerWidth; measureDensity(); };
    window.addEventListener('resize', onResize);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureDensity);
    // Prepare the playlist. Music starts only when the user taps or clicks a speaker button.
    initMusic();
    refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => {
      clearInterval(timer); clearTimeout(slideTimer); clearTimeout(bdPageTimer);
      window.removeEventListener('resize', onResize);
    };
  });

  afterUpdate(() => {
    measureDensity();
    if (!loading && !error && !slidesStarted && visibleSlides.length > 0) {
      slidesStarted = true; startSlides();
    }
  });
</script>

<svelte:window on:keydown={onKeydown} />
<audio bind:this={audioEl} preload="none" style="display:none"></audio>

{#key lang}
<div class="container-fluid py-2" id="app-root" class:card-style-clean={cardStyle === 'clean'} class:card-style-glow={cardStyle === 'glow'}>
  <!-- Header -->
  <div class="d-flex align-items-center justify-content-between mb-2 flex-shrink-0 flex-wrap gap-2 app-header">
    <div class="header-text">
      <h1 class="hero-title fw-bold mb-0">KosmoStream</h1>
      <div class="small text-secondary header-sub"><span>{t('app.tagline')}</span></div>
      {#if locationName}<div class="header-loc d-sm-none" title={locationName}><span aria-hidden="true">📍</span> {locationName}</div>{/if}
    </div>
    <div class="d-flex gap-2 align-items-center flex-wrap">
      {#if locationName}<span class="badge-soft d-none d-sm-inline notranslate">{locationName} · {todayISO()}</span>{/if}
      <!-- ZIP input (desktop only — mobile gets it in the bottom bar) -->
      <div class="d-none d-sm-flex gap-1 align-items-center" style="position:relative;">
        {#if zipNeedsSetup}
          <span class="zip-hint">📍 {t('loc.setLocation')}</span>
        {/if}
        <span class="zip-label" aria-hidden="true">📍</span>
        <input class="zip-input" class:zip-needs-setup={zipNeedsSetup} type="text" inputmode="text" maxlength="80" placeholder={t('loc.placeholder')} bind:value={zipInput}
          on:keydown={e => e.key === 'Enter' && applyZip()}
          on:input={() => locError = ''}
          on:focus={() => zipNeedsSetup = false}
          autocomplete="postal-code"
          aria-label={t('loc.aria')} />
        <button class="btn btn-sm btn-outline-light pill-btn" on:click={applyZip} disabled={locating}>{locating ? '…' : t('loc.go')}</button>
        {#if locError}<div class="loc-error loc-error--desktop" role="alert">{locError}</div>{/if}
      </div>
      <div class="d-none d-sm-flex gap-2 align-items-center">
        <button class="btn btn-sm btn-outline-light pill-btn" on:click={() => showSettings = true}>{t('header.settings')}</button>
        <button class="btn btn-sm btn-outline-light pill-btn" id="muteToggle" on:click={handleMusicButton}
          title={musicLabel} aria-label={musicLabel} aria-pressed={musicStarted && !muted && !playBlocked}>
          {muted || playBlocked ? '🔇' : '🔊'}
        </button>
      </div>
      <button class="btn btn-sm btn-outline-light pill-btn legend-btn" on:click={() => showLegend = true}
        aria-label={t('header.legendButton')} title={t('header.legendButton')}>?</button>
      <a class="btn btn-sm btn-outline-light pill-btn"
         href="https://kosmogrow.com/kosmostream-guide.html"
         target="_blank"
         rel="noopener noreferrer"
         title={t('header.guideTitle')}
         aria-label={t('header.guideLabel')}
         style="display:inline-flex;align-items:center;justify-content:center;">📚</a>
    </div>
  </div>

  {#if weatherNote && !loading}<div class="weather-note small flex-shrink-0 mb-1" role="status">☁ {weatherNote}</div>{/if}

  <!-- Slides area -->
  {#if loading}
    <div class="d-flex align-items-center justify-content-center" style="flex:1;">
      <div class="glass p-4 text-center">
        <div class="spinner-border text-light mb-2" role="status"></div>
        <div>{t('app.loading')}</div>
      </div>
    </div>
  {:else if error}
    <div class="d-flex align-items-center justify-content-center" style="flex:1;">
      <div class="glass p-4 text-center" style="max-width:480px; border-color:#e74c3c;">
        <div style="color:#e74c3c; font-weight:600; margin-bottom:.5rem;">{t('app.errorTitle')}</div>
        <div class="text-secondary">{error}</div>
      </div>
    </div>
  {:else}
    <div id="slides-wrapper" on:touchstart={onTouchStart} on:touchend={onTouchEnd}>
      <button class="slide-nav slide-nav-prev" on:click={prevSlideNav} aria-label={t('nav.prev')}>&#8249;</button>
      <button class="slide-nav slide-nav-next" on:click={advanceSlide} aria-label={t('nav.next')}>&#8250;</button>

      {#each visibleSlides as slide, i}
        <section class="view-slide" class:active={i === slideIndex} class:fluid={FLUID_SLIDES.includes(slide.id)} data-slide={slide.id}>

          {#if slide.id === 'current'}
          <!-- ── Slide 1: Today ─────────────────────────────────────────────── -->
          <div class="section-row">
            <div class="section-title">{t('slides.current.short')}</div>
          </div>
          <div class="glass p-3">
            <div class="cards cards--today">
              {#if cards[0]}
                <VCard {t} card={cards[0]} open={!!expanded['current']} uid="vc-current" on:toggle={() => toggleCard('current')} />
              {:else}
                <div class="vcard vcard--static"><div class="vc-action">{t('today.noData')}</div></div>
              {/if}
              <div class="vcard vcard--geo" role="group" aria-label={t('geo.label')}>
                <div class="vc-head">
                  <span class="vc-icon geo-ic" aria-hidden="true">🌌</span>
                  <span class="vc-day">{t('geo.label')}</span><span class="vc-sep" aria-hidden="true">·</span>
                  <span class="vc-type geo-word" style="color:{geo.color}">{geo.word}</span>
                </div>
                <div class="vc-action">{geo.action}</div>
                <div class="geo-kp">
                  {#if space && space.kp_now != null}
                    <div class="kp-bar" role="img" aria-label={t('geo.kpAria', { kp: space.kp_now })}>
                      {#each Array.from({length:9},(_,i)=>i+1) as seg}
                        <div class="kp-cell" style={seg <= Math.floor(space.kp_now) ? 'background:' + kpSegColor(seg) : ''}></div>
                      {/each}
                    </div>
                    <span class="geo-print">Kp {space.kp_now}</span>
                  {/if}
                </div>
              </div>
            </div>
          </div>

          {:else if slide.id === 'outlook-3'}
          <!-- ── Slide 2: Next 3 days ──────────────────────────────────────── -->
          <div class="section-row"><div class="section-title">{t('slides.outlook-3.short')}</div></div>
          <div class="glass p-3">
            <div class="cards cards--3">
              {#each cards.slice(0,3) as c (c.key)}
                <VCard {t} card={c} open={!!expanded['o3-' + c.key]} uid={'vc-o3-' + c.key} on:toggle={() => toggleCard('o3-' + c.key)} />
              {/each}
            </div>
          </div>

          {:else if slide.id === 'outlook-7'}
          <!-- ── Slide 3: Week ahead ───────────────────────────────────────── -->
          <div class="section-row"><div class="section-title">{t('slides.outlook-7.short')}</div></div>
          <div class="glass p-3">
            <div class="cards cards--3">
              {#each cards.slice(3,6) as c (c.key)}
                <VCard {t} card={c} open={!!expanded['o7-' + c.key]} uid={'vc-o7-' + c.key} on:toggle={() => toggleCard('o7-' + c.key)} />
              {:else}
                <div class="muted">{t('week.none')}</div>
              {/each}
            </div>
          </div>

          {:else if slide.id === 'almanac'}
          <!-- ── Slide 4: Enhanced Almanac ────────────────────────────────── -->
          <div class="section-title">{t('slides.almanac.label')}</div>
          <div class="glass p-3">
            <div class="row g-3">
              <div class="col-12">
                <div class="card-dark p-3">
                  {#if moonPhases.length}
                    <div class="fw-bold mb-2">{t('almanac.moonPhases')}</div>
                    <div class="d-flex flex-wrap gap-2 mb-3">
                      {#each moonPhases as m}
                        <div class="d-flex align-items-center gap-2 px-2 py-1 rounded" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08);">
                          {@html moonIconSvg(m.phase)}
                          <span class="small">{phaseText(m.phase)}</span>
                          <span class="text-secondary small notranslate moon-date" data-date={m.date}>{shortDate(m.date)}</span>
                        </div>
                      {/each}
                    </div>
                  {:else}
                    <div class="text-secondary">{t('almanac.pending')}</div>
                  {/if}
                </div>
              </div>
            </div>
          </div>

          {:else if slide.id === 'bd-outlook'}
          <!-- ── Slide 5: Biodynamic Outlook ──────────────────────────────── -->
          <div class="d-flex justify-content-between align-items-center mb-1">
            <div class="section-title mb-0">{t('slides.bd-outlook.label')}</div>
            {#if bdTotalPages > 1}<button class="badge-soft bd-page-btn" on:click={advanceBdPage} title={t('bd.pageTitle')}>{bdPageIndex+1} / {bdTotalPages}</button>{/if}
          </div>
          <div class="glass p-3">
            {#if bdPageRanges.length}
              <div class="row g-2">
                {#each bdPageRanges as r}
                  <div class="col-12 col-md-4">
                    <div class="p-2 rounded" style="background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.06); min-height:80px;">
                      <div class="d-flex align-items-center mb-1 gap-1">
                        {@html bdIconSvg(r.type)}
                        {#if r.phase}{@html moonIconSvg(r.phase)}{/if}
                        <div class="fw-semibold small notranslate bd-range">{r.display_range}</div>
                      </div>
                      <div class="small text-uppercase">{typeText(r.type)}</div>
                      <div class="text-secondary" style="font-size:.8rem;">{phaseText(r.phase)}</div>
                      {#if r.activities}<div class="text-secondary" style="font-size:.8rem;">{calText(r.activities)}</div>{/if}
                    </div>
                  </div>
                {/each}
              </div>
            {:else}
              <div class="text-secondary">{t('bd.none')}</div>
            {/if}
            <div class="text-secondary mt-2" style="font-size:.75rem;">{t('bd.changeNote')}</div>
          </div>

          {:else if slide.id === 'vinter'}
          <!-- ── Slide 6: Vinter's Outlook ────────────────────────────────── -->
          {#if bd}
          {@const cellar = vinterCellar(bd)}
          <div class="section-title">{t('slides.vinter.label')}</div>
          <div class="glass p-3">
            <div class="row g-3">
              <div class="col-12 col-lg-6">
                <div class="card-dark p-3 h-100">
                  <div class="fw-bold mb-2">{t('cellar.guidance')}</div>
                  <div class="mb-2" style="line-height:1.5;">
                    <span class="fw-bold" style="color:{cellar.color}">{cellar.label}</span><br>
                    <span class="text-secondary" style="line-height:1.5;">{cellar.text}</span>
                  </div>
                  <div class="text-secondary small mt-2" style="line-height:1.4;">{vinterMoon(bd)}</div>
                </div>
              </div>
              <div class="col-12 col-lg-6">
                <div class="card-dark p-3 h-100">
                  <div class="fw-bold mb-2">{t('cellar.energy')}</div>
                  <div class="d-flex justify-content-between align-items-center mb-2">
                    <span class="metric-label">{t('cellar.moonPhase')}</span>
                    <span class="fw-semibold text-end small">{bd.phase ? phaseText(bd.phase) : '—'}</span>
                  </div>
                  <div class="text-secondary small mb-2">{vinterKp(space)}</div>
                  <div class="text-secondary small">{vinterTemp(wx)}</div>
                  {#if vinterNextHint(bd, bdRanges)}
                    <div class="text-secondary small mt-2" style="font-style:italic;">{vinterNextHint(bd, bdRanges)}</div>
                  {/if}
                </div>
              </div>
            </div>
          </div>
          {:else}
          <div class="section-title">{t('slides.vinter.label')}</div>
          <div class="glass p-4"><div class="muted">{t('app.loading')}</div></div>
          {/if}

          {:else if slide.id === 'kosmogrow'}
          <!-- ── Slide 7: KosmoGrow Advantage ─────────────────────────────── -->
          <div class="section-title">{t('slides.kosmogrow.label')}</div>
          <div class="glass p-3">
            <div class="card-dark p-3 mb-3">
              <div class="fw-bold">{t('kosmo.nugget')}</div>
              <div class="text-secondary mt-1" style="line-height:1.5;">{t('kosmo.tips')[kosmoTipIndex]}</div>
            </div>
            <div class="text-secondary small">{t('kosmo.premium')}</div>
          </div>
          {/if}

        </section>
      {/each}
    </div>
  {/if}

  <!-- Slide dots (mobile only) -->
  {#if !loading && !error && visibleSlides.length > 0}
    <div class="dots-caption d-sm-none" aria-live="polite"><b>{visibleSlides[slideIndex] ? t('slides.' + visibleSlides[slideIndex].id + '.short') : ''}</b>&nbsp;<span>·&nbsp;{t('nav.dotsCount', { n: slideIndex + 1, total: visibleSlides.length })}</span></div>
    <div class="slide-dots d-flex d-sm-none">
      {#each visibleSlides as sl, i}
        <button class="slide-dot" class:active={i === slideIndex} on:click={() => goToSlide(i)} aria-label={t('nav.dotAria', { n: i + 1, total: visibleSlides.length, name: t('slides.' + sl.id + '.short') })} title={t('slides.' + sl.id + '.short')} aria-current={i === slideIndex ? 'true' : undefined}></button>
      {/each}
    </div>
  {/if}

  <!-- Last updated -->
  {#if lastUpdated && !loading}
    <div class="text-secondary updated-line notranslate" data-updated={lastUpdated} style="font-size:.7rem; text-align:right; flex-shrink:0; padding:.25rem .5rem;">{t('app.updated', { time: formatDate(lastUpdated) })}</div>
  {/if}
</div>
{/key}

<!-- ── Mobile bottom bar (portrait only) ────────────────────────────────── -->
<div class="bottom-bar d-flex d-sm-none align-items-center gap-2 px-3">
  <button class="btn btn-sm btn-outline-light pill-btn flex-shrink-0" on:click={() => showSettings = true}>{t('header.settings')}</button>
  <div class="d-flex gap-1 align-items-center flex-grow-1" style="min-width:0; position:relative;">
    {#if zipNeedsSetup}
      <span class="zip-hint zip-hint--mobile">📍 {t('loc.setLocation')}</span>
    {/if}
    <span class="zip-label" aria-hidden="true">📍</span>
    <input class="zip-input" class:zip-needs-setup={zipNeedsSetup} style="min-width:0; flex:1;" type="text" inputmode="text" maxlength="80" placeholder={t('loc.placeholder')}
      bind:value={zipInput}
      on:keydown={e => e.key === 'Enter' && applyZip()}
      on:input={() => locError = ''}
      on:focus={() => zipNeedsSetup = false}
      autocomplete="postal-code"
      aria-label={t('loc.aria')} />
    <button class="btn btn-sm btn-outline-light pill-btn flex-shrink-0" on:click={applyZip} disabled={locating}>{locating ? '…' : t('loc.go')}</button>
  </div>
  <button class="btn btn-sm btn-outline-light pill-btn flex-shrink-0" on:click={handleMusicButton}
    title={musicLabel} aria-label={musicLabel} aria-pressed={musicStarted && !muted && !playBlocked}>
    {muted || playBlocked ? '🔇' : '🔊'}
  </button>
  {#if locError}<div class="loc-error loc-error--mobile" role="alert">{locError}</div>{/if}
</div>

<!-- ── Legend overlay ─────────────────────────────────────────────────────── -->
{#if showLegend}
  <div class="screen-overlay" role="presentation" on:click={() => showLegend = false}>
    <div class="screen-picker legend-dialog" role="dialog" aria-modal="true" aria-labelledby="legend-title" tabindex="-1" on:click|stopPropagation on:keydown|stopPropagation>
      <h5 class="fw-bold mb-1" id="legend-title">{t('legend.title')}</h5>
      <p class="small text-secondary mb-2">{t('legend.intro')}</p>
      {#each LEGEND as key}
        <div class="legend-row">
          {@html bdIconSvg(key)}
          <div>
            <div class="fw-semibold" style="color:{TYPE_COLOR[key]}">{t('legend.items.' + key + '.title')}</div>
            <div class="small text-secondary">{t('legend.items.' + key + '.text')}</div>
          </div>
        </div>
      {/each}
      <p class="small text-secondary mt-2 mb-1"><strong>{t('legend.changeTitle')}</strong> {t('legend.changeText')}</p>
      <p class="small text-secondary mt-2 mb-1"><strong>{t('legend.readTitle')}</strong> {t('legend.readText')}</p>
      <p class="small text-secondary mb-2">{t('legend.finalNote')}</p>
      <button class="btn btn-primary w-100" on:click={() => showLegend = false}>{t('legend.gotIt')}</button>
    </div>
  </div>
{/if}

<!-- ── Settings overlay ───────────────────────────────────────────────────── -->
{#if showSettings}
  <div class="screen-overlay">
    <div class="screen-picker">
      <h5 class="fw-bold">{t('settings.title')}</h5>
      <!-- Language (applies at once and is remembered) -->
      <div class="mb-3">
        <label class="form-label small" for="cfg-lang">{t('settings.language')}</label>
        <select id="cfg-lang" class="form-select form-select-sm" value={lang} on:change={e => setLang(e.currentTarget.value)}>
          {#each LANGS as l}<option value={l} lang={l}>{LANG_NAMES[l]}</option>{/each}
        </select>
      </div>
      <!-- Screens -->
      <div class="mb-3">
        <div class="d-flex justify-content-between align-items-center mb-1">
          <span class="form-label small fw-semibold mb-0" id="cfg-screens-label">{t('settings.screens')}</span>
          <button class="btn btn-link btn-sm p-0 text-secondary" style="font-size:.75rem;"
            on:click={() => { screenPickerSelected = new Set(SLIDE_META.map(s=>s.id)); }}>{t('settings.selectAll')}</button>
        </div>
        <div style="max-height:160px; overflow-y:auto;" role="group" aria-labelledby="cfg-screens-label">
          {#each SLIDE_META as s}
            <div class="form-check mb-1">
              <input class="form-check-input" type="checkbox" id="cfg-{s.id}" checked={screenPickerSelected.has(s.id)}
                on:change={() => toggleScreen(s.id)} />
              <label class="form-check-label" for="cfg-{s.id}">{t('slides.' + s.id + '.label')}</label>
            </div>
          {/each}
        </div>
      </div>
      <!-- Units -->
      <div class="mb-2">
        <label class="form-label small" for="cfg-units">{t('settings.units')}</label>
        <select id="cfg-units" class="form-select form-select-sm" bind:value={units} on:change={() => chooseUnits(units)}>
          <option value="metric">{t('settings.metric')}</option>
          <option value="imperial">{t('settings.imperial')}</option>
        </select>
      </div>
      <!-- Card style -->
      <fieldset class="card-style-field mb-3">
        <legend class="form-label small mb-1">{t('settings.cardStyle')}</legend>
        <div class="card-style-seg">
          <label class="card-style-opt" class:active={cardStyle === 'clean'}>
            <input type="radio" name="cardStyle" value="clean" checked={cardStyle === 'clean'} on:change={() => setCardStyle('clean')} />
            <span>{t('settings.clean')}</span>
          </label>
          <label class="card-style-opt" class:active={cardStyle === 'glow'}>
            <input type="radio" name="cardStyle" value="glow" checked={cardStyle === 'glow'} on:change={() => setCardStyle('glow')} />
            <span>{t('settings.glow')}</span>
          </label>
        </div>
      </fieldset>
      <div class="form-check form-switch mb-2">
        <input class="form-check-input" type="checkbox" id="toggleKiosk" bind:checked={kioskMode} />
        <label class="form-check-label" for="toggleKiosk">{t('settings.kiosk')}</label>
      </div>
      <div class="mb-3">
        <label class="form-label small" for="cfg-scroll">{t('settings.scrollSpeed')}</label>
        <input id="cfg-scroll" type="number" min="5" max="60" step="1" class="form-control form-control-sm" bind:value={scrollSeconds} />
      </div>
      <div class="d-flex gap-2">
        <button class="btn btn-primary w-100" on:click={savePrefs}>{t('settings.save')}</button>
        <button class="btn btn-outline-light" on:click={() => showSettings = false}>{t('settings.cancel')}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  :global(html) { height: 100%; }
  :global(body) {
    background: radial-gradient(circle at 20% 20%, #16213e 0%, #0a0f1f 35%, #050910 100%);
    color: #e9edf5;
    height: 100dvh;
    overflow: hidden;
    overscroll-behavior: none;
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0);
  }
  :global(#app) { flex: 1; display: flex; flex-direction: column; overflow: hidden; }

  #app-root { flex: 1; display: flex; flex-direction: column; overflow: hidden; min-height: 0; }

  #slides-wrapper {
    flex: 1; position: relative; overflow: hidden; min-height: 0;
    max-height: 100dvh; /* never taller than the dynamic viewport */
  }

  .view-slide {
    position: absolute; inset: 0; overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    padding: 1rem 3.5rem;
    display: none; box-sizing: border-box;
  }
  .view-slide.active { display: block; }

  @media (max-width: 576px) {
    .view-slide { padding: .75rem .5rem; }
    .slide-nav  { display: none; }
    /* !important: Bootstrap's py-2 would otherwise win, leaving the dots and footer hidden under the bottom bar */
    #app-root   { padding-bottom: 64px !important; }
  }

  .slide-nav {
    position: absolute; top: 50%; transform: translateY(-50%); z-index: 100;
    background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.15);
    color: #e9edf5; border-radius: 50%; width: 44px; height: 44px;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; font-size: 1.6rem; opacity: .2; transition: opacity .25s; padding: 0;
  }
  .slide-nav:hover, .slide-nav:focus { opacity: 1; outline: none; }
  .slide-nav-prev { left: 6px; }
  .slide-nav-next { right: 6px; }

  .glass {
    background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.1);
    box-shadow: 0 10px 30px rgba(0,0,0,.35); backdrop-filter: blur(6px); border-radius: 18px;
  }
  .card-dark {
    background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.08);
    color: #e9edf5; border-radius: 12px;
  }
  .hero-title  { letter-spacing: .04em; }
  .section-title { letter-spacing: .05em; text-transform: uppercase; font-size: .9rem; color: #9fb3c8; margin-bottom: .4rem; }
  .metric-label  { text-transform: uppercase; letter-spacing: .06em; font-size: .75rem; color: #9fb3c8; }
  .badge-soft    { background: rgba(255,255,255,.12); color: #c7d3e3; border-radius: 10px; padding: 4px 8px; font-size: .8rem; }
  .muted         { color: #a8b6c8; }
  .pill-btn      { border-radius: 999px; min-height: 44px; }

  .kp-bar  { display: grid; grid-template-columns: repeat(9,1fr); gap: 4px; margin-top: 6px; }
  .kp-cell { height: 10px; border-radius: 4px; background: rgba(255,255,255,.1); }

  .zip-input {
    width: 11rem; padding: .3rem .6rem; border-radius: 8px;
    border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.07);
    color: #e9edf5; font-size: .9rem; min-height: 44px;
  }
  .zip-input:focus { outline: none; border-color: rgba(255,255,255,.5); }

  @keyframes zip-glow {
    0%, 100% { border-color: rgba(255,255,255,.2); box-shadow: none; }
    50% { border-color: rgba(99,179,237,.85); box-shadow: 0 0 0 3px rgba(99,179,237,.2), 0 0 16px rgba(99,179,237,.18); }
  }
  @keyframes hint-pop {
    from { opacity: 0; transform: translateY(5px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  .zip-input.zip-needs-setup { animation: zip-glow 2s ease-in-out infinite; }
  .zip-label {
    font-size: .8rem; opacity: .55; flex-shrink: 0; pointer-events: none; user-select: none; line-height: 1;
  }
  .zip-hint {
    position: absolute; bottom: calc(100% + 8px); left: 0;
    background: rgba(18,38,64,.97); color: #7ec8e3;
    border: 1px solid rgba(99,179,237,.45); border-radius: 999px;
    font-size: .7rem; font-weight: 600; white-space: nowrap;
    padding: 4px 10px; letter-spacing: .02em;
    box-shadow: 0 4px 14px rgba(0,0,0,.45);
    animation: hint-pop .2s ease-out;
    pointer-events: none; z-index: 10;
  }
  .zip-hint::after {
    content: ''; position: absolute; top: 100%; left: 16px;
    border: 5px solid transparent;
    border-top-color: rgba(99,179,237,.45);
  }
  .zip-hint--mobile {
    bottom: auto; top: auto;
    /* floats above the bottom bar — relies on overflow being visible */
    bottom: calc(100% + 8px);
  }

  /* Icons from {@html} — must be global */
  :global(.bd-icon)   { width: 28px; height: 28px; display: inline-block; vertical-align: middle; flex-shrink: 0; }
  :global(.moon-icon) { width: 24px; height: 24px; display: inline-block; vertical-align: middle; flex-shrink: 0; }

  /* Overlays */
  .screen-overlay {
    position: fixed; inset: 0; background: rgba(5,9,16,.9); z-index: 2000;
    display: flex; align-items: center; justify-content: center; padding: 1rem;
  }
  .card-style-field { border: 0; padding: 0; margin: 0; min-width: 0; }
  .card-style-seg { display: flex; gap: 4px; padding: 4px; border-radius: 12px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.14); }
  .card-style-opt {
    flex: 1 1 0; position: relative; display: flex; align-items: center; justify-content: center;
    min-height: 44px; border-radius: 9px; cursor: pointer; font-weight: 600; color: #c3cfde; margin: 0;
  }
  .card-style-opt input { position: absolute; opacity: 0; width: 1px; height: 1px; margin: 0; }
  .card-style-opt.active { background: rgba(255,255,255,.16); color: #fff; box-shadow: inset 0 0 0 1px rgba(255,255,255,.28); }
  .card-style-opt:hover { color: #fff; }
  .card-style-opt:has(input:focus-visible) { outline: 2px solid rgba(255,255,255,.8); outline-offset: 2px; }

  .screen-picker {
    max-width: 420px; width: 100%; background: rgba(255,255,255,.06);
    border: 1px solid rgba(255,255,255,.12); border-radius: 16px; padding: 1rem;
    box-shadow: 0 10px 40px rgba(0,0,0,.4); color: #e9edf5;
  }

  :global(.form-control), :global(.form-select) {
    background-color: #0f1625 !important; color: #e9edf5 !important;
    border: 1px solid rgba(255,255,255,.15) !important;
  }
  :global(.form-control:focus), :global(.form-select:focus) {
    background-color: #0f1625 !important; color: #e9edf5 !important;
    box-shadow: 0 0 0 .15rem rgba(255,255,255,.15) !important;
  }
  :global(.form-check-label) { color: #e9edf5; }

  .bottom-bar {
    position: fixed; bottom: 0; left: 0; right: 0; height: 60px;
    background: rgba(5,9,16,.95); border-top: 1px solid rgba(255,255,255,.1);
    z-index: 500;
    padding-bottom: env(safe-area-inset-bottom, 0);
    padding-left: env(safe-area-inset-left, 0);
    padding-right: env(safe-area-inset-right, 0);
  }

  /* Dots look small (8px) but each button is a 44px tap target. Negative margins keep the row's footprint compact. */
  .slide-dots { justify-content: center; gap: 0; padding: 0; margin: -10px 0; flex-shrink: 0; flex-wrap: wrap; position: relative; z-index: 3; }
  .slide-dot {
    position: relative; width: 44px; height: 44px; border: none; padding: 0; margin: 0; cursor: pointer;
    background: transparent; flex-shrink: 0; -webkit-tap-highlight-color: transparent;
  }
  .slide-dot::before {
    content: ''; position: absolute; top: 50%; left: 50%; width: 8px; height: 8px; margin: -4px 0 0 -4px;
    border-radius: 50%; background: rgba(255,255,255,.3); transition: background .2s, transform .2s;
  }
  .slide-dot.active::before { background: #e9edf5; transform: scale(1.3); }
  .dots-caption { text-align: center; flex-shrink: 0; font-size: .8rem; line-height: 1.2; color: #c3cfde; padding-top: .15rem; }
  .dots-caption b { color: #fff; font-weight: 700; }
  .section-row { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
  .section-row .section-title { margin: 0; }
  .slide-dot:focus-visible { outline: 2px solid rgba(255,255,255,.6); outline-offset: -6px; border-radius: 10px; }

  .legend-btn { min-width: 44px; font-weight: 700; }
  .legend-dialog { max-height: calc(100dvh - 2rem); overflow-y: auto; background: rgba(18,26,44,.98); }
  .legend-row { display: flex; gap: .6rem; align-items: flex-start; padding: .35rem 0; }
  .legend-row :global(.bd-icon) { margin-top: 2px; }
  .weather-note { color: #f1c27d; padding: 0 .25rem; }
  .loc-error {
    background: rgba(60,18,24,.98); color: #ffd4d9; border: 1px solid rgba(231,76,60,.7); border-radius: 12px;
    font-size: .8rem; line-height: 1.35; padding: 8px 12px; box-shadow: 0 4px 14px rgba(0,0,0,.45);
    animation: hint-pop .2s ease-out; z-index: 600;
  }
  .loc-error--mobile { position: absolute; bottom: calc(100% + 8px); left: 8px; right: 8px; }
  .loc-error--desktop { position: absolute; top: calc(100% + 8px); right: 0; width: 320px; max-width: 80vw; }

  .bd-page-btn {
    background: rgba(255,255,255,.12); color: #c7d3e3;
    border: none; border-radius: 10px; padding: 4px 8px;
    font-size: .75rem; cursor: pointer; transition: background .2s;
  }
  .bd-page-btn:hover, .bd-page-btn:focus { background: rgba(255,255,255,.22); outline: none; }
  /* ── Phones: compact layout so more of each slide fits on screen ─────────── */
  @media (max-width: 576px) {
    #app-root { padding-top: .35rem !important; padding-left: .5rem !important; padding-right: .5rem !important; }
    .app-header { margin-bottom: .25rem !important; gap: .35rem !important; flex-wrap: nowrap !important; }
    /* Text column takes only the space left of the buttons; the buttons stay side by side. */
    .header-text { min-width: 0; flex: 1 1 0; }
    .app-header > :not(.header-text) { flex: 0 0 auto; flex-wrap: nowrap !important; }
    .header-loc { font-size: .74rem; line-height: 1.25; color: #c7d3e3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hero-title { font-size: 1.45rem; line-height: 1.15; }
    .header-sub { font-size: .74rem; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .app-header .legend-btn, .app-header a.pill-btn { min-height: 36px; min-width: 36px; width: 36px; height: 36px; padding: 0; font-size: .95rem; display: inline-flex; align-items: center; justify-content: center; }
    .view-slide { padding: .35rem .35rem .6rem; }
    .section-title { font-size: .78rem; margin-bottom: .25rem; }
    .glass { border-radius: 14px; }
    .glass.p-4, .glass.p-3 { padding: .75rem !important; }
    .card-dark.p-3 { padding: .6rem .7rem !important; }
    .row.g-3 { --bs-gutter-y: .5rem; --bs-gutter-x: .5rem; }
    .row.g-2 { --bs-gutter-y: .4rem; }
    .mb-3 { margin-bottom: .6rem !important; }
    .slide-dots { margin: -12px 0; }
  }
  @media (max-width: 420px) and (max-height: 800px) {
    .view-slide .card-dark { line-height: 1.3; }
    .view-slide .card-dark .mt-1 { margin-top: .15rem !important; }
    .view-slide .badge-soft { padding: 2px 8px; }
    .glass.p-3 { padding: .6rem !important; }
    .card-dark.p-3 { padding: .5rem .65rem !important; }
  }
  @media (max-width: 420px) {
    .metric-label { font-size: .75rem; }
    .view-slide { font-size: .92rem; }
    :global(.bd-icon) { width: 24px; height: 24px; }
    :global(.moon-icon) { width: 20px; height: 20px; }
  }
  /* ── Phone pass 2 (kept): arrows, alert banner and location hint ─────────── */
  /* The arrows are hidden on phones. This rule comes after the base .slide-nav rule, which used to win. */
  @media (max-width: 576px) {
    .slide-nav { display: none; }

    /* New-visitor hint: a small pill just above the bottom bar, at the left, clear of the slide dots and the "Updated" line. */
    .zip-hint--mobile {
      position: fixed; top: auto; bottom: calc(60px + env(safe-area-inset-bottom, 0px)); left: 8px; transform: none;
      padding: 0 10px; font-size: .7rem; line-height: 20px; z-index: 600;
    }
    .zip-hint--mobile::after { display: none; }
  }

  /* Desktop: the "Set your location" hint opens below the box so it is never cut off at the top of the screen. */
  @media (min-width: 576px) {
    .zip-hint:not(.zip-hint--mobile) { bottom: auto; top: calc(100% + 8px); }
    .zip-hint:not(.zip-hint--mobile)::after {
      top: auto; bottom: 100%; border-top-color: transparent; border-bottom-color: rgba(99,179,237,.45);
    }
  }

  /* The other slides (almanac, outlooks, tips) keep the compact phone sizing from the previous update. */
  @media (max-width: 576px) {
    .view-slide:not(.fluid) { padding: .35rem .35rem 0; font-size: .875rem; }
    .view-slide:not(.fluid) .glass.p-4, .view-slide:not(.fluid) .glass.p-3 { padding: .5rem !important; }
    .view-slide:not(.fluid) .card-dark.p-3 { padding: .3rem .5rem !important; line-height: 1.3; }
    .view-slide:not(.fluid) .row.g-3 { --bs-gutter-y: .3rem; --bs-gutter-x: .3rem; }
    .view-slide:not(.fluid) .small { font-size: .8125rem; }
    .view-slide:not(.fluid) .badge-soft { font-size: .75rem; padding: 1px 8px; }
  }

  /* ── Adaptive phone layout ──────────────────────────────────────────────────
     Type, padding and gaps on the three main slides scale with the screen width and height.
     Tall phones stay roomy and fill the space; short ones tighten up to a floor that is still easy to read.
     --k and --kf are the space and type factors (1 = roomy, 0 = compact). The app steps them down only
     when a slide would not otherwise fit (see measureDensity in the script). */
  @media (max-width: 576px) {
    #app-root {
      --vh: 1svh;
      --k: 1; --kf: 1;
      --fs-hero:    clamp(23.2px, calc(23.2px + (min(6.2vw, 3vh) - 23.2px) * var(--kf)), 27px);
      --fs-section: clamp(12.5px, calc(12.5px + (min(3.5vw, 1.65 * var(--vh)) - 12.5px) * var(--kf)), 14.5px);
      --fs-ban:     clamp(12.8px, calc(12.8px + (min(3.4vw, 1.7 * var(--vh)) - 12.8px) * var(--kf)), 14.5px);
      --fs-head:    clamp(24px, calc(24px + (min(8vw, 3.6 * var(--vh)) - 24px) * var(--kf)), 32px);
      --fs-val:     clamp(20.8px, calc(20.8px + (min(6vw, 2.6 * var(--vh)) - 20.8px) * var(--kf)), 25.6px);
      --fs-temp:    clamp(16.8px, calc(16.8px + (min(5vw, 2.3 * var(--vh)) - 16.8px) * var(--kf)), 21px);
      --fs-act:     clamp(15px, calc(15px + (min(4.3vw, 2.2 * var(--vh)) - 15px) * var(--kf)), 17.5px);
      --fs-body:    clamp(14px, calc(14px + (min(3.9vw, 2.05 * var(--vh)) - 14px) * var(--kf)), 16px);
      --fs-small:   clamp(13px, calc(13px + (min(3.5vw, 1.85 * var(--vh)) - 13px) * var(--kf)), 15px);
      --fs-label:   clamp(12px, calc(12px + (min(3.2vw, 1.6 * var(--vh)) - 12px) * var(--kf)), 13.5px);
      --g1: clamp(.3rem,  calc(.3rem  + (1.7 * var(--vh) - .3rem)   * var(--k)), 1rem);   /* gap between cards */
      --g2: clamp(.3rem,  calc(.3rem  + (2 * var(--vh) - .3rem)     * var(--k)), 1.2rem);  /* card padding, top and bottom */
      --g3: clamp(.5rem,  calc(.5rem  + (4vw - .5rem)               * var(--k)), 1.1rem);  /* card padding, sides */
      --g4: clamp(.5rem,  calc(.5rem  + (min(3.6vw, 2 * var(--vh)) - .5rem) * var(--k)), 1.1rem); /* panel padding */
      --g5: clamp(.25rem, calc(.25rem + (1.5 * var(--vh) - .25rem)  * var(--k)), 1rem);   /* space around titles */
      --g6: clamp(.1rem,  calc(.1rem  + (1.2 * var(--vh) - .1rem)    * var(--k)), .6rem);  /* space between lines in a card */
      --lh: calc(1.28 + .17 * var(--k));
      --tip: #b6c3d5;
      --label: #b0c1d5;
    }
    @supports not (height: 1svh) { #app-root { --vh: 1vh; } }
    :global(#app-root[data-density="1"]) { --k: .6; --kf: .85; }
    :global(#app-root[data-density="2"]) { --k: .3; --kf: .6; }
    :global(#app-root[data-density="3"]) { --k: 0;  --kf: .3; }
    :global(#app-root[data-density="4"]) { --k: 0;  --kf: 0; }

    /* header and footer line */
    .hero-title { font-size: var(--fs-hero); }
    .updated-line { font-size: var(--fs-label) !important; }
    .dots-caption { font-size: var(--fs-label); padding-bottom: 2px; }

    /* slide frame: the slide is a column, and the panel fills whatever height is left */
    .view-slide.fluid { padding: var(--g5) clamp(.35rem, 1.6vw, .6rem) 0; font-size: var(--fs-body); line-height: var(--lh); }
    .view-slide.fluid.active { display: flex; flex-direction: column; }
    :global(#slides-wrapper.measuring) .view-slide.fluid { display: flex !important; flex-direction: column; visibility: hidden; }
    .view-slide.fluid .section-row { flex: none; margin-bottom: var(--g5); }
    .view-slide.fluid .section-title { font-size: var(--fs-section); margin-bottom: 0; }
    .view-slide.fluid .glass { flex: 1 0 auto; display: flex; flex-direction: column; padding: var(--g4) !important; border-radius: 16px; }
    .view-slide.fluid .geo-ic { font-size: clamp(22px, 6vw, 26px); line-height: 1; }
    .view-slide.fluid .geo-print { font-size: var(--fs-label); }
  }
</style>
