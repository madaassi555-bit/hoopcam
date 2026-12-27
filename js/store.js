// Settings and finished sessions, saved on this phone only.
import { lang, t } from './lang.js';

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
};

export const settings = {
  model: 'auto', picked: null, delegate: 'GPU', coach: 'rami', level: 'balanced', muted: false,
  clips: true, ask: false, autoSave: true, reel: { arc: 'fire', look: 'none', shape: 'tall', tag: '' }, voice: false, saver: false, debug: false, dim: false,
  mode: 'solo', lang, names: ['لاعب 1', 'لاعب 2'], colours: ['#ff8a1f', '#4fa3ff'],
  scoring: 'normal', target: 11, winBy2: true, seconds: 60, clock: 8, calibration: null,
  ...read('hoopcam.v3', {}),
};
// Names the player never changed follow the language.
settings.names = settings.names.map((n, i) => (/^(لاعب|Player) \d$/.test(n) ? [t('لاعب 1'), t('لاعب 2')][i] : n));
// An older version could switch to the slow mode by mistake when a game ended.
if (!settings.healed) Object.assign(settings, { healed: true, delegate: 'GPU', picked: null });
export const saveSettings = () => write('hoopcam.v3', settings);

export const sessions = () => read('hoopcam.sessions', []);
export function saveSession(session) {
  // Videos and ball paths live in clips.js, they are too big for here.
  const plain = { ...session, events: session.events.map(({ clip, trail, ...e }) => e) };
  const list = [plain, ...sessions().filter((s) => s.id !== session.id)].slice(0, 150);
  while (!write('hoopcam.sessions', list) && list.length > 1) list.pop(); // storage full: drop the oldest
}
export const deleteSession = (id) => write('hoopcam.sessions', sessions().filter((s) => s.id !== id));
