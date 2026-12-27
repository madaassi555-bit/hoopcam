// Draws the half court with makes and misses.
import { HOOP, PAINT, THREE, isThree } from './geometry.js';

const W = 15, H = 11; // metres shown

export function drawCourt(ctx, x0, y0, width, { shots = [], colours = null, active = null, plain = false } = {}) {
  const k = width / W;
  const X = (m) => x0 + (m + W / 2) * k, Y = (m) => y0 + m * k;
  ctx.save();
  if (!plain) { ctx.fillStyle = '#1d222b'; ctx.fillRect(x0, y0, width, H * k); }
  ctx.fillStyle = 'rgb(255 138 31 / 22%)';
  ctx.fillRect(X(PAINT[0].x), Y(0), 4.9 * k, 5.8 * k);
  ctx.strokeStyle = 'rgb(255 255 255 / 55%)';
  ctx.lineWidth = Math.max(1, k * 0.06);
  ctx.strokeRect(X(PAINT[0].x), Y(0), 4.9 * k, 5.8 * k);
  ctx.strokeRect(x0, y0, width, H * k);
  ctx.beginPath(); ctx.arc(X(0), Y(5.8), 1.8 * k, 0, Math.PI); ctx.stroke();
  const edge = Math.asin(THREE.side / THREE.radius);
  const yEdge = HOOP.y + Math.cos(edge) * THREE.radius;
  ctx.beginPath();
  ctx.moveTo(X(-THREE.side), Y(0));
  ctx.lineTo(X(-THREE.side), Y(yEdge));
  ctx.arc(X(0), Y(HOOP.y), THREE.radius * k, Math.PI / 2 + edge, Math.PI / 2 - edge, true);
  ctx.lineTo(X(THREE.side), Y(0));
  ctx.stroke();
  ctx.strokeStyle = '#ff8a1f';
  ctx.beginPath(); ctx.arc(X(0), Y(HOOP.y), 0.3 * k, 0, 7); ctx.stroke();
  for (const s of shots) {
    if (!s.spot) continue;
    const px = X(Math.max(-7.3, Math.min(7.3, s.spot.x))), py = Y(Math.max(0.2, Math.min(H - 0.2, s.spot.y)));
    const r = Math.max(3, k * 0.2);
    ctx.lineWidth = Math.max(1.5, k * 0.08);
    ctx.fillStyle = ctx.strokeStyle = colours ? colours[s.player] : s.made ? '#43d17c' : '#ff5a4f';
    ctx.beginPath();
    if (s.made) { ctx.arc(px, py, r, 0, 7); ctx.fill(); } else {
      ctx.moveTo(px - r, py - r); ctx.lineTo(px + r, py + r); ctx.moveTo(px + r, py - r); ctx.lineTo(px - r, py + r); ctx.stroke();
    }
    if (active === s.id) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(px, py, r * 2, 0, 7); ctx.stroke(); }
  }
  ctx.restore();
}

export const COURT_RATIO = H / W;

// Position on the court (metres) for a tap at (fx, fy), both from 0 to 1 across the drawing.
export const spotAt = (fx, fy) => ({ x: (fx - 0.5) * W, y: fy * H });

export function courtCanvas(canvas, options) {
  const w = canvas.clientWidth || 300;
  const dpr = Math.min(devicePixelRatio || 1, 3);
  canvas.width = w * dpr;
  canvas.height = w * COURT_RATIO * dpr;
  drawCourt(canvas.getContext('2d'), 0, 0, canvas.width, options);
}
export { isThree };
