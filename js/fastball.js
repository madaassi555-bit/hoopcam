// Cheap ball finder for the area around the hoop, run on every video frame between two AI
// looks. It searches for a moving patch with the ball's colour and size. The colour is
// learned from the balls the AI finds.
const N = 128;

export class FastBall {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = N;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.colour = [0.58, 0.27]; // share of red and green in an orange ball
    this.learned = 0;
    this.sum = new Uint16Array((N + 1) * (N + 1));
    this.back = null;
  }

  reset() { this.back = null; }

  learn(source, ball) {
    const { ctx } = this;
    const s = Math.max(ball.w * 0.5, 2);
    ctx.drawImage(source, ball.x + ball.w / 2 - s / 2, ball.y + ball.h / 2 - s / 2, s, s, 0, 0, 8, 8);
    const d = ctx.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const total = r + g + b;
    if (total < 64 * 90) return; // too dark to say anything
    const k = this.learned < 5 ? 0.4 : 0.1;
    this.colour[0] += (r / total - this.colour[0]) * k;
    this.colour[1] += (g / total - this.colour[1]) * k;
    this.learned++;
  }

  // area: square in source pixels. size: expected ball width in source pixels.
  find(source, area, size) {
    this.ctx.drawImage(source, area.x, area.y, area.size, area.size, 0, 0, N, N);
    const d = this.ctx.getImageData(0, 0, N, N).data;
    const first = !this.back;
    const back = this.back ??= Float32Array.from(d);
    const { sum } = this;
    const [cr, cg] = this.colour;
    const near = this.learned < 4 ? 0.16 : 0.1; // strict only once this ball is known
    for (let y = 0, i = 0; y < N; y++) {
      let row = 0;
      for (let x = 0; x < N; x++, i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const moved = Math.abs(r - back[i]) + Math.abs(g - back[i + 1]) + Math.abs(b - back[i + 2]);
        const total = r + g + b + 1;
        const off = Math.abs(r / total - cr) + Math.abs(g / total - cg);
        if (moved > 60 && total > 90 && off < near) row++;
        sum[(y + 1) * (N + 1) + x + 1] = sum[y * (N + 1) + x + 1] + row;
        // The background follows slow changes such as clouds and shadows.
        back[i] += (r - back[i]) * 0.04;
        back[i + 1] += (g - back[i + 1]) * 0.04;
        back[i + 2] += (b - back[i + 2]) * 0.04;
      }
    }
    if (first) return null;
    const k = N / area.size;
    const s = Math.max(4, Math.round(size * k));
    const box = (x, y, n) => {
      const x2 = Math.min(N, x + n), y2 = Math.min(N, y + n), x1 = Math.max(0, x), y1 = Math.max(0, y);
      return sum[y2 * (N + 1) + x2] - sum[y1 * (N + 1) + x2] - sum[y2 * (N + 1) + x1] + sum[y1 * (N + 1) + x1];
    };
    let best = 0, bx = 0, by = 0, ties = 0;
    for (let y = 0; y <= N - s; y++) {
      for (let x = 0; x <= N - s; x++) {
        const c = box(x, y, s);
        if (c > best) { best = c; bx = x; by = y; ties = 1; }
        else if (c === best && c) { bx += (x - bx) / ++ties; by += (y - by) / ties; }
      }
    }
    bx = Math.round(bx); by = Math.round(by);
    if (best < s * s * 0.35) return null;
    // A person or a shirt fills the surroundings too; a ball does not.
    if (box(bx - s, by - s, s * 3) > best * 2.4) return null;
    return { x: area.x + (bx + s / 2) / k, y: area.y + (by + s / 2) / k };
  }
}
