// Plays the whole app with a fake camera. Used from the browser console on localhost.
import * as S from './scene.js';
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function begin({ mode = 'solo', clips = true, model = 'lite0' } = {}) {
  const sc = await S.scene();
  const plan = [];
  let cur = null;
  setInterval(() => {
    const n = performance.now();
    if (!cur && plan.length) { const [from, kind] = plan.shift(); cur = { at: S.path(from, kind), t: n + 900 }; }
    const s = cur ? (n - cur.t) / 1000 : 0;
    sc.draw(cur ? cur.at(s) : { x: 822, y: 305 });
    if (s > 3) cur = null;
  }, 33);
  navigator.mediaDevices.getUserMedia = async () => sc.canvas.captureStream(30);
  document.querySelector(`[data-mode=${mode}]`).click();
  await wait(50);
  const set = (key, value) => { const e = document.querySelector(`[data-set=${key}]`); if (e) { e.checked = value; e.dispatchEvent(new Event('change')); } };
  set('clips', clips);
  $('go').click();
  for (let i = 0; i < 100 && (!hoopcam.vision.detector || $('live').hidden || !$('video').videoWidth); i++) await wait(100);
  $('c-next').click(); await wait(100);
  $('c-next').click(); await wait(300);
  const v = hoopcam.vision, count = { frames: 0, ai: 0, fast: 0, looks: 0 };
  const frame = v.frame.bind(v);
  v.frame = (t) => { count.frames++; const had = v.pending; frame(t); if (!had && v.pending) count.looks++; };
  const add = v.tracker.add.bind(v.tracker);
  v.tracker.add = (p) => { count[p.w ? 'ai' : 'fast']++; add(p); };
  return { plan, count, throw: async (kinds) => {
    for (const [i, k] of kinds.entries()) plan.push([i % 2 ? { x: 330, y: 330 } : { x: 822, y: 305 }, k]);
    const t = performance.now();
    await wait(kinds.length * 3950 + 1200);
    const s = (performance.now() - t) / 1000;
    return { board: $('board').innerText, perSecond: Object.fromEntries(Object.entries(count).map(([k, n]) => [k, +(n / s).toFixed(1)])) };
  } };
}
