// Decides shot / make / miss from ball positions only. No camera or page code here, so it
// can be tested with made-up paths. Everything is measured in rim widths.
//   rim: { x, y, w, h } box around the rim, in video pixels
//   points: { t (ms), x, y, w? } in time order
const ATTEMPT_MAX = 5000;
const LOST_AFTER = 1300;

// How far between points a and b (0 to 1) the ball crossed height y, for a falling ball.
// Gravity is known because the rim is 45 cm wide.
function fallShare(a, b, y, W) {
  const dt = (b.t - a.t) / 1000, g = 9.81 * W / 0.45;
  const v = (b.y - a.y) / dt - g * dt / 2;
  const root = v * v + 2 * g * (y - a.y);
  const s = root < 0 ? NaN : (-v + Math.sqrt(root)) / g / dt;
  return s >= 0 && s <= 1 ? s : (y - a.y) / (b.y - a.y);
}

export class ShotTracker {
  constructor(rim, { onStart = () => {}, onResult = () => {}, onCancel = () => {} } = {}) {
    Object.assign(this, { rim, onStart, onResult, onCancel });
    this.cx = rim.x + rim.w / 2;
    this.cy = rim.y + rim.h / 2;
    this.last = null;
    this.shot = null;
    this.trail = [];
    this.armed = true; // the ball must come down again before the next shot counts
    this.quietUntil = 0;
  }

  add(p) {
    const { rim, cx, cy, last } = this;
    const W = rim.w;
    // Out of sight for a moment, or long after the last shot: ready again.
    if (last && !this.shot && (p.t - last.t > 500 || p.t > this.quietUntil + 2000)) this.armed = p.t > this.quietUntil;
    if (last) {
      const dt = p.t - last.t;
      if (dt <= 0) return;
      // One wild jump is a wrong detection, two in a row are believed.
      if (dt < 300 && Math.hypot(p.x - last.x, p.y - last.y) / W > 0.06 * dt + 0.5 && !this.jumped) {
        this.jumped = true;
        return;
      }
    }
    this.jumped = false;
    this.last = p;
    this.trail.push(p);
    while (p.t - this.trail[0].t > ATTEMPT_MAX) this.trail.shift();

    const dx = Math.abs(p.x - cx) / W;
    if (!this.armed && p.t > this.quietUntil && p.y > cy + W * 0.6) this.armed = true;
    if (!this.shot) {
      if (this.armed && p.y < rim.y - 0.3 * W && dx < 9) {
        this.shot = { start: p.t, near: dx, peak: p.y, cross: null };
        this.onStart(p.t);
      }
      return;
    }

    const s = this.shot;
    s.near = Math.min(s.near, Math.hypot(p.x - cx, p.y - cy) / W);
    s.peak = Math.min(s.peak, p.y);

    if (s.cross && p.y < rim.y - 0.15 * W) s.cross = null; // bounced up off the rim: still in play
    if (!s.cross && last.y < cy && p.y >= cy) {
      const k = fallShare(last, p, cy, W);
      const x = last.x + (p.x - last.x) * k;
      s.cross = {
        t: last.t + (p.t - last.t) * k,
        off: Math.abs(x - cx) / W,
        gap: p.t - last.t,
        size: p.w ?? last.w ?? null,
      };
    }
    if (s.cross) this.judge(p, dx);
    else if (p.t - s.start > ATTEMPT_MAX) this.finish(null);
  }

  judge(p, dx) {
    const { cross } = this.shot;
    const W = this.rim.w;
    // A ball at the rim is about half a rim wide. A much bigger one is close to the camera.
    if (cross.size && cross.size > W * 1.1) return this.finish(null);
    if (cross.off > 3.5) return this.finish(null); // a pass or a lob, not a shot
    const below = (p.y - this.cy) / W;
    const inside = cross.off <= 0.52;
    if (cross.gap > 350 && below > 0.35) { // the camera missed the moment itself
      return this.finish(inside || (dx < 0.4 && below < 6), true);
    }
    if (inside && below > 0.35) {
      // After the net a made ball drops straight down. One that only hit the rim drifts away.
      const drift = Math.max(0, dx - cross.off * 0.5);
      if (dx > 0.55 + below * 0.1) return this.finish(false, dx < 0.8);
      if (below > 1.3) return this.finish(true, cross.gap > 450 || drift > 0.4);
      this.shot.under = true;
      return undefined;
    }
    if (!inside && below > 0.6) return this.finish(false, cross.off < 0.65);
    return undefined;
  }

  // Call often, also when the ball is not visible.
  tick(t) {
    const s = this.shot;
    if (!s || !this.last) return;
    if (s.cross && t - s.cross.t > 700) this.finish(s.cross.off <= 0.52, !s.under);
    else if (t - this.last.t > LOST_AFTER) {
      const off = this.aimedAt();
      if (off !== null && off <= 0.52) this.finish(true, true);
      else this.finish(s.near < 1.6 || (off !== null && off < 2.5) ? false : null, true);
    }
  }

  // The ball disappeared above the rim: how far from the middle would it have come down?
  aimedAt() {
    const { last: b, rim, cx, cy } = this;
    const a = this.trail.findLast?.((p) => b.t - p.t > 60 && b.t - p.t < 450);
    if (!a || this.shot.cross || b.y >= cy) return null;
    const dt = (b.t - a.t) / 1000, g = 9.81 * rim.w / 0.45;
    const v = (b.y - a.y) / dt + g * dt / 2; // speed at b
    const fall = (-v + Math.sqrt(v * v + 2 * g * (cy - b.y))) / g;
    return fall < 0.8 ? Math.abs(b.x + (b.x - a.x) / dt * fall - cx) / rim.w : null;
  }

  finish(made, unsure = false) {
    const { start, cross } = this.shot;
    const t = cross?.t ?? this.last.t;
    this.shot = null;
    this.armed = false;
    this.quietUntil = this.last.t + 500;
    if (made === null) this.onCancel();
    else this.onResult({ made, unsure, start, t, trail: this.trail.filter((p) => p.t > start - 900) });
  }
}
