// Keeps the last seconds of video so every shot can be cut into a clip after it happened.
// Two recorders restart in turns, so one of them always has the run-up to the shot.
const LONG = 10000;
const HALF = 4800;
const AFTER = 1300;
const FORMATS = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

export const videoFormat = () => globalThis.MediaRecorder && FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
export const extension = (type) => (type.includes('mp4') ? 'mp4' : 'webm');

export class ClipRecorder {
  constructor(stream) {
    this.stream = stream;
    this.format = videoFormat();
    this.slots = [];
    if (!this.format) return;
    this.open();
    this.later = setTimeout(() => this.open(), HALF);
    this.timer = setInterval(() => this.turnOver(), 400);
  }

  get working() { return Boolean(this.format); }

  open() {
    const rec = new MediaRecorder(this.stream, { mimeType: this.format, videoBitsPerSecond: 3_000_000 });
    const slot = { rec, start: performance.now(), parts: [], held: null };
    rec.onstart = () => { slot.start = performance.now(); };
    rec.ondataavailable = (e) => { if (e.data.size) slot.parts.push(e.data); };
    rec.start();
    this.slots.push(slot);
  }

  drop(slot) {
    this.slots = this.slots.filter((s) => s !== slot);
    if (slot.rec.state !== 'inactive') slot.rec.stop();
  }

  turnOver() {
    const now = performance.now();
    const free = this.slots.filter((s) => !s.held);
    if (free.length < 2) return;
    const [old, fresh] = free.sort((a, b) => a.start - b.start);
    if (now - old.start > LONG && now - fresh.start > HALF - 300) { this.drop(old); this.open(); }
  }

  // Resolves with { blob, start } where start is on the performance.now() clock.
  async grab() {
    const slot = [...this.slots].sort((a, b) => a.start - b.start)[0];
    if (!slot) return null;
    slot.held ??= new Promise((done) => {
      setTimeout(() => {
        slot.rec.onstop = () => done({ blob: new Blob(slot.parts, { type: this.format }), start: slot.start });
        this.drop(slot);
        if (!this.closed) this.open();
      }, AFTER);
    });
    return slot.held;
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.later);
    for (const s of this.slots) if (!s.held) this.drop(s);
  }
}
