// Simulated shots with real physics and a virtual camera, to measure the make/miss logic.
// Run in the browser console: (await import('/tests/tracker.js')).run()
import { ShotTracker } from '../js/shots.js';

const G = 9.81, RIM = { x: 0, y: 1.575, z: 3.05 }, R = 0.225;
const CAMERAS = {
  front: { x: 1, y: 11, z: 1.5 }, corner: { x: 7, y: 7, z: 1.5 }, side: { x: 8.5, y: 1.6, z: 1.5 }, low: { x: -2, y: 9, z: 0.4 },
};

function camera(c) {
  const to = { x: RIM.x - c.x, y: RIM.y - c.y, z: 2.4 - c.z };
  const n = Math.hypot(to.x, to.y, to.z);
  const f = { x: to.x / n, y: to.y / n, z: to.z / n };
  const m = Math.hypot(f.x, f.y);
  const r = { x: f.y / m, y: -f.x / m, z: 0 };
  const u = { x: -r.y * -f.z * -1, y: r.x * -f.z, z: m };
  u.x = r.y * f.z - 0; u.y = -r.x * f.z; // up = right x forward
  return (p) => {
    const d = { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z };
    const depth = d.x * f.x + d.y * f.y + d.z * f.z;
    return { x: 640 + 900 * (d.x * r.x + d.y * r.y) / depth, y: 360 - 900 * (d.x * u.x + d.y * u.y + d.z * u.z) / depth, k: 900 / depth };
  };
}

// Path of the ball: swish, rim-in, off the rim, or airball.
function flight(kind, rnd) {
  const a = (rnd() - 0.5) * 2.6, dist = 1.5 + rnd() * 5.8;
  const s = { x: Math.sin(a) * dist, y: RIM.y + Math.cos(a) * dist, z: 2.1 };
  const aim = { x: 0, y: 0 };
  const angle = rnd() * 6.283;
  const off = { swish: rnd() * 0.08, rimin: 0.2, rim: R + (rnd() - 0.3) * 0.08, air: 0.45 + rnd() * 0.7 }[kind];
  aim.x = RIM.x + Math.cos(angle) * off; aim.y = RIM.y + Math.sin(angle) * off;
  const T = 0.75 + dist * 0.07 + rnd() * 0.15;
  let v = { x: (aim.x - s.x) / T, y: (aim.y - s.y) / T, z: (RIM.z - s.z + G * T * T / 2) / T };
  let p = { ...s }, bounced = false, inNet = false;
  const path = [];
  const dt = 1 / 240;
  for (let t = -0.4; t < 3; t += dt) {
    if (t < 0) { path.push({ t, x: s.x, y: s.y, z: 1.3 + 0.8 * (t + 0.4) / 0.4 }); continue; }
    v.z -= G * dt;
    p = { x: p.x + v.x * dt, y: p.y + v.y * dt, z: p.z + v.z * dt };
    if (!bounced && !inNet && v.z < 0 && p.z <= RIM.z + 0.06 && kind !== 'air') {
      if (kind === 'swish') { inNet = true; v = { x: v.x * 0.15, y: v.y * 0.15, z: -2.2 }; }
      if (kind === 'rimin') { bounced = true; const q = 0.9 + rnd(); v.z = q; const tt = 2 * q / G; v.x = (RIM.x - p.x) / tt; v.y = (RIM.y - p.y) / tt; }
      if (kind === 'rim') { bounced = true; v = { x: Math.cos(angle) * (0.7 + rnd() * 2), y: Math.sin(angle) * (0.7 + rnd() * 2), z: 1 + rnd() * 2 }; }
    } else if (kind === 'rimin' && bounced && v.z < 0 && p.z <= RIM.z + 0.05 && !inNet) { inNet = true; v = { x: 0, y: 0, z: -2 }; }
    if (p.z < 0.12) { p.z = 0.12; v.z = -v.z * 0.7; }
    path.push({ t, ...p });
  }
  return { path, made: kind === 'swish' || kind === 'rimin' };
}

function random(seed) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }

export function run(count = 400) {
  const table = {};
  for (const [name, c] of Object.entries(CAMERAS)) {
    const see = camera(c);
    const a = see({ ...RIM, x: -R }), b = see({ ...RIM, x: R }), e = see({ ...RIM, y: RIM.y - R }), f = see({ ...RIM, y: RIM.y + R });
    const xs = [a, b, e, f].map((q) => q.x), ys = [a, b, e, f].map((q) => q.y);
    const rim = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    for (const fps of [6, 10, 30]) {
      const rnd = random(fps * 77 + name.length);
      const out = { right: 0, wrong: 0, none: 0, extra: 0, unsureWrong: 0, unsure: 0, by: {} };
      for (let i = 0; i < count; i++) {
        const kind = ['swish', 'swish', 'rimin', 'rim', 'rim', 'air'][Math.floor(rnd() * 6)];
        const { path, made } = flight(kind, rnd);
        const got = [];
        const tracker = new ShotTracker(rim, { onResult: (r) => got.push(r) });
        let next = -0.4 + rnd() / fps;
        for (const p of path) {
          if (p.t < next) continue;
          next += 1 / fps;
          const t = 10000 + p.t * 1000;
          const q = see(p);
          if (rnd() > 0.15) tracker.add({ t, x: q.x + (rnd() - 0.5) * 0.06 * q.k, y: q.y + (rnd() - 0.5) * 0.06 * q.k, w: 0.24 * q.k });
          tracker.tick(t);
        }
        tracker.tick(16000);
        const by = out.by[kind] ??= [0, 0];
        by[1]++;
        if (!got.length) out.none++;
        else {
          if (got.length > 1) out.extra++;
          if (got[0].unsure) out.unsure++;
          if (got[0].made === made) { out.right++; by[0]++; } else { out.wrong++; if (got[0].unsure) out.unsureWrong++; }
        }
      }
      table[`${name}@${fps}`] = `right ${percent(out.right, count)}% none ${out.none} extra ${out.extra} wrong ${out.wrong} (flagged ${out.unsureWrong}) flagged ${out.unsure} | ` +
        Object.entries(out.by).map(([k, v]) => `${k} ${percent(v[0], v[1])}`).join(' ');
    }
  }
  return table;
}
const percent = (a, b) => Math.round(a * 100 / b);
