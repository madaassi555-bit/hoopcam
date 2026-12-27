// The session: list of events, and everything calculated from it. No page code here.
import { t } from './lang.js';
import { isThree, zoneOf, ZONES } from './geometry.js';

export const MODES = {
  solo: t('تمرين حر'), duel: t('1 ضد 1'), countdown: t('عدّ تنازلي'), pressure: t('تحت الضغط'),
};

export class Game {
  // opts: { mode, names, colours, scoring: 'normal'|'street', target, winBy2, seconds }
  constructor(opts) {
    this.opts = opts;
    this.events = [];
    this.nextId = 1;
    this.startedAt = Date.now();
    this.length = 0;
  }

  get two() { return this.opts.mode === 'duel'; }
  get values() { return this.opts.scoring === 'street' ? [1, 2] : [2, 3]; }
  pointsFor(spot) { return this.values[spot && isThree(spot) ? 1 : 0]; }

  addShot({ player = 0, made, spot = null, pts, unsure = false, manual = false, trail = null, t = null, late = false }) {
    return this.push({
      type: 'shot', player: this.two ? player : 0, made, spot, trail, t, manual, late,
      pts: pts ?? this.pointsFor(spot), zone: zoneOf(spot), unsure, clip: null,
    });
  }

  addRebound(player, extra = {}) { return this.push({ type: 'reb', player: this.two ? player : 0, ...extra }); }

  push(event) {
    const full = { id: this.nextId++, at: Date.now() - this.startedAt, ...event };
    this.events.push(full);
    return full;
  }

  undo() { return this.events.pop() ?? null; }
  remove(id) { this.events = this.events.filter((e) => e.id !== id); }
  shots(player) {
    return this.events.filter((e) => e.type === 'shot' && (player === undefined || e.player === player));
  }

  score(player, upTo = Infinity) {
    return this.shots(player).filter((e) => e.made && e.id <= upTo).reduce((n, e) => n + e.pts, 0);
  }

  winner() {
    if (!this.two || !this.opts.target) return null;
    const s = [this.score(0), this.score(1)];
    const lead = s[0] >= s[1] ? 0 : 1;
    const gap = Math.abs(s[0] - s[1]);
    return s[lead] >= this.opts.target && gap >= (this.opts.winBy2 ? 2 : 1) ? lead : null;
  }

  stats(player) { return statsOf(this.events, player); }

  save() {
    return {
      id: this.startedAt, opts: this.opts, length: this.length,
      events: this.events.map(({ trail, clip, ...e }) => e),
    };
  }
}

export function statsOf(events, player) {
  const mine = events.filter((e) => player === undefined || e.player === player);
  const shots = mine.filter((e) => e.type === 'shot');
  const made = shots.filter((e) => e.made);
  let run = 0, best = 0;
  for (const s of shots) { run = s.made ? run + 1 : 0; best = Math.max(best, run); }
  const zones = {};
  for (const s of shots) {
    if (!s.zone) continue;
    const z = zones[s.zone] ??= { made: 0, all: 0 };
    z.all++;
    if (s.made) z.made++;
  }
  const threes = shots.filter((s) => s.spot && isThree(s.spot));
  return {
    made: made.length, all: shots.length, pct: percent(made.length, shots.length),
    points: made.reduce((n, e) => n + e.pts, 0),
    threeMade: threes.filter((s) => s.made).length, threeAll: threes.length,
    reb: mine.filter((e) => e.type === 'reb').length, streak: run, best, zones,
  };
}

export const percent = (a, b) => (b ? Math.round(a * 100 / b) : 0);

// Written report after the session: what stood out, and one thing to work on next.
export function debrief(events, player) {
  const s = statsOf(events, player);
  const shots = events.filter((e) => e.type === 'shot' && (player === undefined || e.player === player));
  if (s.all < 5) return { notes: [t('الشوتات قليلة لنعمل تقرير. شوت 5 أو أكتر المرة الجاية.')], focus: null };
  const notes = [t('فوّتت {a} من {b}، يعني {n}٪.', { a: s.made, b: s.all, n: s.pct })];
  if (s.best >= 3) notes.push(t('أحسن سلسلة: {n} ورا بعض.', { n: s.best }));
  const zones = Object.entries(s.zones).filter(([, z]) => z.all >= 3)
    .map(([k, z]) => ({ k, ...z, pct: percent(z.made, z.all) })).sort((a, b) => b.pct - a.pct);
  const top = zones[0], low = zones.at(-1);
  if (top) notes.push(t('أقوى مطرح: {zone}، {a} من {b}.', { zone: ZONES[top.k], a: top.made, b: top.all }));
  let focus = null;
  if (zones.length > 1 && low.pct < top.pct) {
    notes.push(t('أضعف مطرح: {zone}، {a} من {b}.', { zone: ZONES[low.k], a: low.made, b: low.all }));
    focus = t('المرة الجاية بلّش بـ 20 شوت من {zone}.', { zone: ZONES[low.k] });
  }
  if (s.all >= 10) {
    const half = shots.length >> 1;
    const p = [shots.slice(0, half), shots.slice(half)].map((l) => percent(l.filter((e) => e.made).length, l.length));
    if (p[1] <= p[0] - 15) {
      notes.push(t('تعبت بالآخر: من {a}٪ بالنص الأول لـ {b}٪ بالتاني.', { a: p[0], b: p[1] }));
      focus ??= t('خود نفس كل 10 شوتات، وكمّل بنفس الحركة.');
    } else if (p[1] >= p[0] + 15) notes.push(t('سخنت مع الوقت: من {a}٪ لـ {b}٪.', { a: p[0], b: p[1] }));
    const gaps = shots.slice(1).map((e, i) => [e.at - shots[i].at, shots[i].made, e.made]);
    const rush = gaps.filter(([g, was]) => !was && g < 6000);
    if (rush.length >= 4 && percent(rush.filter((g) => g[2]).length, rush.length) < s.pct - 10) {
      notes.push(t('بعد ما تضيّع شوت، عم تستعجل بالشوت يلي بعده.'));
      focus ??= t('بعد كل شوت ضايع، وقاف ثانيتين قبل ما تشوت.');
    }
  }
  return { notes, focus: focus ?? (s.pct >= 60 ? t('وقاف أبعد بخطوة المرة الجاية.') : t('بلّش من قريب، وابعد خطوة كل 5 شوتات بتفوت.')) };
}
