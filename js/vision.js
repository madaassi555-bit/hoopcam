// Turns video frames into basketball events: who shot, from where, make or miss, rebound.
import { ShotTracker } from './shots.js';
import { FastBall } from './fastball.js';
import { project } from './geometry.js';

const PERSON_SCORE = 0.4;
const BALL_SCORE = 0.15;
const HOLD_MEMORY = 3500;
const REBOUND_TIME = 5000;

export class Vision {
  constructor(video, handlers) {
    this.video = video;
    this.on = handlers; // { shot, start, cancel, rebound, view, perf, error }
    this.fast = new FastBall();
    this.detector = null;
    this.pending = null;
    this.snap = document.createElement('canvas');
    this.snapCtx = this.snap.getContext('2d', { willReadFrequently: true });
    this.reset();
  }

  reset() {
    this.round = (this.round ?? 0) + 1;
    this.people = [];
    this.ball = null;
    this.holders = [];
    this.queue = [];
    this.spots = [];
    this.waitRebound = null;
    this.times = [];
    this.turn = 0;
    this.paused = false;
    this.fast.reset();
  }

  // rim: box in video pixels. court: homography picture -> court, or null.
  // shirts: [lab, lab] for 1v1, or null when one person shoots alone.
  configure({ rim, court, shirts }) {
    Object.assign(this, { rim, court, shirts });
    this.reset();
    this.tracker = rim && new ShotTracker(rim, {
      onStart: (t) => this.on.start?.(t),
      onCancel: () => this.on.cancel?.(),
      onResult: (r) => this.result(r),
    });
  }

  fullArea() {
    const { videoWidth: w, videoHeight: h } = this.video;
    const size = Math.max(w, h);
    return { x: (w - size) / 2, y: (h - size) / 2, size };
  }

  zoomArea() {
    const { videoWidth: vw, videoHeight: vh } = this.video;
    const { x, y, w } = this.rim;
    const size = Math.min(Math.max(w * 7, vh * 0.3), vh);
    const inside = (v, max) => Math.min(Math.max(v, 0), max - size);
    return { x: inside(x + w / 2 - size / 2, vw), y: inside(y - w * 0.4 - size / 2, vh), size };
  }

  // Square around the players, or null when it would be almost the whole picture.
  playersArea() {
    if (!this.people.length) return null;
    const { videoWidth: vw, videoHeight: vh } = this.video;
    const x1 = Math.min(...this.people.map((p) => p.x)), x2 = Math.max(...this.people.map((p) => p.x + p.w));
    const y1 = Math.min(...this.people.map((p) => p.y - p.h * 0.35)), y2 = Math.max(...this.people.map((p) => p.y + p.h));
    const size = Math.max(x2 - x1, y2 - y1) * 1.15;
    if (size > vw * 0.75) return null;
    const fit = (v, max) => (size >= max ? (max - size) / 2 : Math.min(Math.max(v, 0), max - size));
    return { x: fit((x1 + x2 - size) / 2, vw), y: fit((y1 + y2 - size) / 2, vh), size };
  }

  // Call once per new video frame. t in ms.
  frame(t) {
    if (this.paused || !this.video.videoWidth) return;
    if (this.tracker && (this.lastFast === undefined || t - this.lastFast > 25)) {
      this.lastFast = t;
      const hit = this.fast.find(this.video, this.zoomArea(), this.rim.w * 0.53);
      if (hit) this.queue.push({ t, ...hit });
    }
    if (this.detector && !this.pending && t - (this.lastLook ?? 0) >= (this.minGap ?? 0)) {
      this.lastLook = t;
      const used = this.detector;
      this.pending = this.look(used, t)
        .catch((err) => { if (used === this.detector) this.on.error?.(err); })
        .finally(() => { this.pending = null; });
    }
  }

  async look(used, t) {
    const started = performance.now(), round = this.round;
    // Around the hoop while a shot is in the air, otherwise the hoop and the court in turns.
    // One of the court looks goes closer to the players, to see the ball in their hands.
    const zoomed = this.rim && (this.tracker.shot ? this.turn % 5 !== 4 : this.turn % 2 === 1);
    const close = !zoomed && this.rim && this.turn % 4 === 2 ? this.playersArea() : null;
    this.turn++;
    const { video, snap } = this;
    this.takeSnap();
    const found = await used.detect(video, zoomed ? this.zoomArea() : close ?? this.fullArea());
    if (used !== this.detector || round !== this.round || !video.videoWidth) return; // stopped meanwhile

    const balls = found.filter((d) => d.type === 'ball' && d.score >= BALL_SCORE && !this.isFixed(d, t))
      .sort((a, b) => b.score - a.score);
    const ball = balls[0] ?? null;
    if (!zoomed) {
      const people = found.filter((d) => d.type === 'person' && d.score >= PERSON_SCORE);
      for (const p of people) p.team = this.teamOf(p);
      if (!close || people.length >= this.people.length) this.people = people;
    }
    if (ball) {
      this.ball = { ...ball, t };
      if (ball.score > 0.25) {
        const k = snap.width / video.videoWidth;
        this.fast.learn(snap, { x: ball.x * k, y: ball.y * k, w: ball.w * k, h: ball.h * k });
      }
      if (!zoomed) this.noteHolder(ball, t);
      this.queue.push({ t, x: ball.x + ball.w / 2, y: ball.y + ball.h / 2, w: ball.w });
    } else if (this.ball && t - this.ball.t > 500) this.ball = null;

    this.flush(t);
    this.times.push(performance.now() - started);
    if (this.times.length > 30) this.times.shift();
    this.on.perf?.(this.times);
    this.on.view?.(this);
  }

  takeSnap() {
    const { video, snap } = this;
    const h = Math.round(640 * video.videoHeight / video.videoWidth);
    if (snap.width !== 640 || snap.height !== h) { snap.width = 640; snap.height = h; }
    this.snapCtx.drawImage(video, 0, 0, snap.width, snap.height);
  }

  // Before the game: the players in the picture with their shirt colours.
  async players() {
    if (!this.detector) return [];
    this.takeSnap();
    const found = await this.detector.detect(this.video, this.fullArea());
    return found.filter((d) => d.type === 'person' && d.score >= PERSON_SCORE)
      .map((p) => ({ ...p, lab: this.shirtColour(p) })).filter((p) => p.lab);
  }

  // The fast finder is ahead of the AI: feed both to the tracker in time order.
  flush(t) {
    if (!this.tracker) { this.queue = []; return; }
    const ready = this.queue.filter((p) => p.t <= t).sort((a, b) => a.t - b.t || (b.w ?? 0) - (a.w ?? 0));
    this.queue = this.queue.filter((p) => p.t > t);
    for (const p of ready) this.tracker.add(p);
    this.tracker.tick(t);
    if (this.waitRebound && t > this.waitRebound + REBOUND_TIME) this.waitRebound = null;
  }

  // Something round that never moves (a light, a sign) is not the ball.
  isFixed(d, t) {
    const x = d.x + d.w / 2, y = d.y + d.h / 2;
    this.spots = this.spots.filter((s) => t - s.last < 6000);
    const spot = this.spots.find((s) => Math.hypot(s.x - x, s.y - y) < d.w * 0.25);
    if (!spot) { this.spots.push({ x, y, first: t, last: t, n: 1 }); return false; }
    spot.last = t;
    spot.n++;
    return spot.n > 12 && t - spot.first > 5000;
  }

  noteHolder(ball, t) {
    const x = ball.x + ball.w / 2, y = ball.y + ball.h / 2;
    let best = null;
    for (const p of this.people) {
      const dx = Math.max(p.x - x, 0, x - p.x - p.w), dy = Math.max(p.y - y, 0, y - p.y - p.h);
      const far = Math.hypot(dx, dy) / p.h;
      // Someone far behind the ball looks too small to be holding it.
      if (far < 0.18 && ball.w < p.h * 0.35 && (!best || far < best.far)) best = { far, p };
    }
    if (!best) return;
    const { p } = best;
    this.holders.push({ t, team: p.team, foot: { x: p.x + p.w / 2, y: p.y + p.h } });
    this.holders = this.holders.filter((h) => t - h.t < HOLD_MEMORY * 2);
    if (this.waitRebound && t > this.waitRebound + 150 && y > this.rim.y) {
      this.waitRebound = null;
      this.on.rebound?.({ team: p.team, t });
    }
  }

  result({ made, unsure, start, t, trail }) {
    const seen = this.holders.filter((h) => h.t <= start + 150 && start - h.t < HOLD_MEMORY).pop();
    const holder = seen ?? this.traceBack(trail);
    const spot = holder && this.court ? project(this.court, holder.foot) : null;
    const onCourt = spot && Math.abs(spot.x) < 9 && spot.y > -1 && spot.y < 15;
    this.waitRebound = made ? null : t;
    this.on.shot?.({
      made, t, start, trail,
      team: holder?.team?.id ?? null,
      spot: onCourt ? spot : null,
      unsure: unsure || Boolean(this.shirts && (!holder?.team || holder.team.unsure)),
    });
  }

  // The ball was never seen in anybody's hands: follow its path backwards to a player.
  traceBack(trail) {
    const flying = trail.filter((p) => p.t < trail[0].t + 450);
    if (flying.length < 3) return null;
    const a = flying[0], b = flying.at(-1), dt = (b.t - a.t) / 1000;
    if (dt < 0.1) return null;
    const g = 9.81 * this.rim.w / 0.45; // pixels per second squared, near the hoop
    const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt - g * dt / 2;
    let best = null;
    for (let s = 0; s < 1.2; s += 0.04) {
      const x = a.x - vx * s, y = a.y - vy * s + g * s * s / 2;
      for (const p of this.people) {
        const far = Math.hypot(x - p.x - p.w / 2, y - p.y) / p.h;
        if (far < 0.6 && (!best || far < best.far)) best = { far, p };
      }
    }
    if (!best) return null;
    const { p } = best;
    return { team: p.team, foot: { x: p.x + p.w / 2, y: p.y + p.h } };
  }

  teamOf(p) {
    if (!this.shirts) return null;
    const lab = this.shirtColour(p);
    if (!lab) return null;
    const [a, b] = this.shirts.map((s) => labDistance(s, lab));
    return { id: a <= b ? 0 : 1, unsure: Math.min(a, b) / Math.max(a, b, 1) > 0.75 };
  }

  shirtColour(p) {
    const k = this.snap.width / this.video.videoWidth;
    const x = Math.round((p.x + p.w * 0.32) * k), y = Math.round((p.y + p.h * 0.2) * k);
    const w = Math.max(2, Math.round(p.w * 0.36 * k)), h = Math.max(2, Math.round(p.h * 0.25 * k));
    const d = this.snapCtx.getImageData(x, y, w, h).data;
    const mid = [0, 1, 2].map((c) => {
      const v = [];
      for (let i = c; i < d.length; i += 4) if (d[i - c + 3]) v.push(d[i]);
      return v.sort((a, b) => a - b)[v.length >> 1];
    });
    return mid[0] === undefined ? null : rgbToLab(mid);
  }
}

export function rgbToLab(rgb) {
  const [r, g, b] = rgb.map((v) => {
    v /= 255;
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
  });
  const f = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// Brightness changes with sun and shade, so it counts less than the colour itself.
export const labDistance = (p, q) => Math.hypot((p[0] - q[0]) * 0.6, p[1] - q[1], p[2] - q[2]);
