// A real court photo with its real ball cut out and thrown at the hoop, seen by the real AI.
// Time is simulated, so it works on slow computers too.
//   (await import('/tests/scene.js')).run('lite0')
import { Vision } from '../js/vision.js';
import { createDetector } from '../js/detector.js';
import { homography, PAINT } from '../js/geometry.js';

// The Android self-test has the picture packed inside.
const PHOTO = location.hostname === 'appassets.androidplatform.net' ? '/tests/court.jpg' : 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2e/Flying_Shot_%285895790369%29.jpg/1280px-Flying_Shot_%285895790369%29.jpg';
export const RIM = { x: 599, y: 207, w: 48, h: 15 };
const K = 720 / 853, OFF = (1280 - 1280 * K) / 2;

export async function scene() {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = PHOTO;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.videoWidth = 1280; c.height = c.videoHeight = 720;
  const g = c.getContext('2d');
  const back = document.createElement('canvas');
  back.width = 1280; back.height = 720;
  const b = back.getContext('2d');
  b.drawImage(img, OFF, 0, 1280 * K, 720);
  b.drawImage(img, 845, 40, 50, 50, OFF + 787 * K, 40 * K, 50 * K, 50 * K); // hide the original ball
  const draw = (p) => {
    g.drawImage(back, 0, 0);
    if (!p) return;
    g.save(); g.beginPath(); g.arc(p.x, p.y, 14.5, 0, 7); g.clip();
    g.drawImage(img, 794, 48, 35, 35, p.x - 15, p.y - 15, 30, 30);
    g.restore();
  };
  return { canvas: c, draw };
}

// Ball path in picture pixels. from: hands of the shooter. end: where it passes the rim line.
export function path(from, kind) {
  const cx = RIM.x + RIM.w / 2, cy = RIM.y + RIM.h / 2;
  const end = cx + { make: 2, short: -34, long: 40, rimout: 20 }[kind];
  const T = 1.05, grav = 640;
  const vx = (end - from.x) / T, vy = (cy - from.y - grav * T * T / 2) / T;
  return (t) => {
    if (t < 0) return from;
    if (t < T) return { x: from.x + vx * t, y: from.y + vy * t + grav * t * t / 2 };
    const s = t - T;
    if (kind === 'make') return { x: end - 2 * Math.min(1, s * 3), y: Math.min(560, cy + 130 * s + grav * s * s / 2) };
    if (kind === 'rimout') return { x: end + 75 * s, y: Math.min(560, cy - 8 - 130 * s + grav * s * s / 2) };
    return { x: end + vx * s * 0.8, y: Math.min(560, cy + (vy + grav * T) * s + grav * s * s / 2) };
  };
}

export async function run(model = 'lite0', delay = 130, kinds = ['make', 'short', 'make', 'rimout', 'long', 'make'], fps = 30) {
  const { canvas, draw } = await scene();
  const got = [], times = [];
  const vision = new Vision(canvas, { shot: (r) => got.push(r), perf: (t) => { times.push(t.at(-1)); }, error: (e) => { throw e; } });
  vision.detector = await createDetector(model, 'GPU', () => {});
  const court = [{ x: 560, y: 480 }, { x: 690, y: 480 }, { x: 760, y: 600 }, { x: 470, y: 600 }];
  vision.configure({ rim: RIM, court: homography(court, PAINT), shirts: null });
  const hands = [{ x: 822, y: 305 }, { x: 330, y: 330 }];
  const out = [];
  let t = 1000, done = 0;
  for (const [i, kind] of kinds.entries()) {
    const at = path(hands[i % 2], kind);
    const before = got.length;
    for (let s = -0.7; s < 3; s += 1 / fps, t += 1000 / fps) {
      draw(at(s));
      if (vision.pending && t >= done) await vision.pending;
      const idle = !vision.pending;
      vision.frame(t);
      if (idle && vision.pending) done = t + delay;
    }
    await vision.pending;
    const mine = got.slice(before);
    out.push(`${kind}: ${mine.map((r) => `${r.made ? 'MAKE' : 'miss'}${r.unsure ? '?' : ''} spot ${r.spot ? `${r.spot.x.toFixed(1)},${r.spot.y.toFixed(1)}` : '-'} pts ${r.trail.length}`).join(' + ') || 'NOTHING'}`);
  }
  const mid = times.sort((a, b) => a - b)[times.length >> 1];
  vision.detector.close();
  return [`${model} ${Math.round(mid)}ms, simulated delay ${delay}ms, camera ${fps} fps`, ...out];
}
