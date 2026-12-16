// Tiny homegrown i18n helper: one JSON string file per language, no library.
// Adding a language: add src/locales/xx.json (same keys as en.json) and list it below.
// English is built in (it is also the fallback); the other languages load on demand, so each visitor
// downloads only English plus the language they use.
import en from './locales/en.json';

const LOADERS = {
  it: () => import('./locales/it.json'),
  fr: () => import('./locales/fr.json'),
  es: () => import('./locales/es.json'),
};
const DICTS = { en };
export const LANGS = ['en', 'it', 'fr', 'es'];
export const LANG_NAMES = { en: 'English', it: 'Italiano', fr: 'Français', es: 'Español' };
// Locale passed to toLocaleDateString / Intl so months and weekdays render natively.
export const INTL_LOCALE = { en: 'en-US', it: 'it-IT', fr: 'fr-FR', es: 'es-ES' };
export const LS_LANG_KEY = 'ks_lang';

function normalize(tag) {
  const base = String(tag || '').toLowerCase().split(/[-_]/)[0];
  return LANGS.includes(base) ? base : null;
}

// A saved choice wins; otherwise the browser's preferred languages; otherwise English.
export function detectLang() {
  try {
    const saved = normalize(localStorage.getItem(LS_LANG_KEY));
    if (saved) return saved;
  } catch (e) { /* no storage */ }
  if (typeof navigator !== 'undefined') {
    const prefs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language];
    for (const p of prefs) { const l = normalize(p); if (l) return l; }
  }
  return 'en';
}

// Loads a language's strings (once). Resolves to the language actually available ('en' if loading failed).
export async function loadLang(lang) {
  if (!DICTS[lang] && LOADERS[lang]) {
    try { DICTS[lang] = (await LOADERS[lang]()).default; } catch (e) { /* offline: stay on English */ }
  }
  return DICTS[lang] ? lang : 'en';
}

export function saveLang(lang) {
  try { localStorage.setItem(LS_LANG_KEY, lang); } catch (e) { /* no storage */ }
}

function lookup(dict, key) {
  let v = dict;
  for (const part of key.split('.')) {
    if (v == null || typeof v !== 'object') return undefined;
    v = v[part];
  }
  return v;
}

// makeT('it') returns t(key, vars). Missing keys fall back to English, then to the key itself.
// "{name}" placeholders are filled from vars. Arrays (e.g. kosmo.tips) are returned as they are.
export function makeT(lang) {
  const dict = DICTS[lang] || en;
  const t = (key, vars) => {
    let s = lookup(dict, key);
    if (s === undefined) s = lookup(en, key);
    if (s === undefined) return key;
    if (typeof s !== 'string' || !vars) return s;
    return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
  };
  // Translate a fixed English data string (calendar activities, notes, moon phases), keeping unknown text as is.
  t.data = (group, text) => {
    if (!text) return text;
    const table = dict[group] || {};
    return text.split(/;\s*/).map(seg => table[seg] || seg).join('; ');
  };
  t.lang = lang;
  return t;
}
