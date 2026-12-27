// Court geometry. Court units are metres: x is left/right from the middle of the hoop,
// y is the distance from the baseline. The picture is mapped with 4 taps on the paint.
import { t } from './lang.js';

export const HOOP = { x: 0, y: 1.575 };
export const PAINT = [{ x: -2.45, y: 0 }, { x: 2.45, y: 0 }, { x: 2.45, y: 5.8 }, { x: -2.45, y: 5.8 }];
export const THREE = { radius: 6.75, side: 6.6 };

// Perspective transform that takes the 4 points in `from` to the 4 points in `to`.
export function homography(from, to) {
  const m = [];
  from.forEach((p, i) => {
    const q = to[i];
    m.push([p.x, p.y, 1, 0, 0, 0, -q.x * p.x, -q.x * p.y, q.x]);
    m.push([0, 0, 0, p.x, p.y, 1, -q.y * p.x, -q.y * p.y, q.y]);
  });
  for (let c = 0; c < 8; c++) { // Gauss-Jordan elimination
    let best = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (Math.abs(m[best][c]) < 1e-9) return null; // points on one line
    [m[c], m[best]] = [m[best], m[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k];
    }
  }
  return [...m.map((row, i) => row[8] / row[i]), 1];
}

export function project(h, p) {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

export const distance = (spot) => Math.hypot(spot.x - HOOP.x, spot.y - HOOP.y);

export function isThree(spot) {
  return Math.abs(spot.x) > THREE.side || distance(spot) > THREE.radius;
}

export const ZONES = {
  rim: t('تحت السلة'), paint: t('جوّا المنطقة'), midL: t('ميد رينج شمال'), midC: t('ميد رينج نص'),
  midR: t('ميد رينج يمين'), cornerL: t('كورنر شمال'), cornerR: t('كورنر يمين'),
  threeL: t('تلاتة شمال'), threeC: t('تلاتة نص'), threeR: t('تلاتة يمين'),
};

export function zoneOf(spot) {
  if (!spot) return null;
  const side = Math.atan2(spot.x - HOOP.x, spot.y - HOOP.y) * 180 / Math.PI;
  const lane = side < -25 ? 'L' : side > 25 ? 'R' : 'C';
  if (isThree(spot)) return spot.y < 3 ? (spot.x < 0 ? 'cornerL' : 'cornerR') : `three${lane}`;
  if (distance(spot) < 2) return 'rim';
  if (Math.abs(spot.x) < 2.45 && spot.y < 5.8) return 'paint';
  return `mid${lane}`;
}
