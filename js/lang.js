// Interface language. The Arabic text itself is the key, English lives in en.js.
import { EN } from './en.js';

const saved = () => { try { return JSON.parse(localStorage.getItem('hoopcam.v3'))?.lang; } catch { return null; } };
export const lang = globalThis.localStorage && saved() === 'en' ? 'en' : 'ar';

// t('من {n}', { n: 5 })
export function t(text, data) {
  const out = lang === 'en' ? EN[text] ?? text : text;
  return data ? out.replace(/\{(\w+)\}/g, (all, key) => data[key] ?? all) : out;
}
