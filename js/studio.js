// Highlight Studio: joins shot clips into one video with the ball's arc, a colour look and
// a tag, and draws the share picture. All on the phone.
import { drawCourt, COURT_RATIO } from './court.js';
import { lang, t } from './lang.js';
import { app, saveToGallery, shareFromGallery } from './native.js';
import { videoFormat } from './recorder.js';

export const ARCS = { line: t('خط'), dots: t('نقط'), fire: t('نار'), none: t('بلا') };
export const LOOKS = { none: t('طبيعي'), warm: t('دافي'), cool: t('بارد'), bw: t('أبيض وأسود') };
export const SHAPES = { wide: t('بالعرض'), tall: t('ستوري') };

function drawLook(ctx, look, w, h) {
  if (look === 'none') return;
  ctx.save();
  // Blend modes instead of ctx.filter, which older iPhones do not have.
  ctx.globalCompositeOperation = look === 'bw' ? 'saturation' : 'soft-light';
  ctx.fillStyle = { warm: 'rgb(255 140 40 / 55%)', cool: 'rgb(40 110 255 / 55%)', bw: '#808080' }[look];
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawArc(ctx, trail, now, style, toX, toY, unit) {
  const pts = trail.filter((p) => p.t <= now).map((p) => [toX(p.x), toY(p.y)]);
  if (style === 'none' || pts.length < 2) return;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  if (style === 'dots') {
    ctx.fillStyle = '#fff';
    for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 5 * unit, 0, 7); ctx.fill(); }
  } else {
    const passes = style === 'fire' ? [[16, 'rgb(255 60 20 / 45%)'], [9, '#ff8a1f'], [3, '#ffe9a8']] : [[6, '#ff8a1f']];
    for (const [width, colour] of passes) {
      ctx.lineWidth = width * unit;
      ctx.strokeStyle = colour;
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        if (!i || i === pts.length - 1) return ctx[i ? 'lineTo' : 'moveTo'](x, y);
        return ctx.quadraticCurveTo(x, y, (x + pts[i + 1][0]) / 2, (y + pts[i + 1][1]) / 2);
      });
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Plays one clip on a canvas with the effects. Resolves at the end of the shot.
export function playClip(canvas, video, event, options, signal) {
  const ctx = canvas.getContext('2d');
  const { clip } = event;
  const from = Math.max(0, (event.t - clip.start) / 1000 - 3.2);
  const until = (event.t - clip.start) / 1000 + 1.2;
  return new Promise((done) => {
    const url = URL.createObjectURL(clip.blob);
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      clearTimeout(guard);
      video.pause();
      URL.revokeObjectURL(url);
      done();
    };
    const guard = setTimeout(end, 14000);
    let centre = null;
    const draw = () => {
      if (over) return;
      if (signal?.aborted || video.ended || video.currentTime >= until) { end(); return; }
      const vw = video.videoWidth, vh = video.videoHeight, { width: w, height: h } = canvas;
      if (vw && video.currentTime >= from - 0.05) {
        const scale = Math.max(w / vw, h / vh);
        const now = clip.start + video.currentTime * 1000;
        const seen = event.trail.filter((p) => p.t <= now + 150).at(-1) ?? event.trail[0];
        const target = seen ? seen.x : vw / 2; // the tall picture follows the ball
        centre = centre === null ? target : centre + (target - centre) * 0.08;
        const half = w / scale / 2;
        const left = Math.min(Math.max(centre, half), vw - half) - half;
        const top = (vh - h / scale) / 2;
        ctx.drawImage(video, left, top, w / scale, h / scale, 0, 0, w, h);
        drawLook(ctx, options.look, w, h);
        const unit = Math.min(w, h) / 720;
        drawArc(ctx, event.trail, now, options.arc, (x) => (x - left) * scale, (y) => (y - top) * scale, unit);
        ctx.font = `800 ${40 * unit}px system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        if (now > event.t) {
          ctx.fillStyle = event.made ? '#43d17c' : '#ff5a4f';
          const text = event.made ? `\u200e+${event.pts}` : t('ضاعت'); // keeps the plus on the left
          ctx.fillText(text, w / 2, h * 0.14);
        }
        if (options.tag) {
          const tw = ctx.measureText(options.tag).width + 36 * unit;
          ctx.fillStyle = 'rgb(20 23 28 / 75%)';
          ctx.fillRect((w - tw) / 2, h * 0.88 - 32 * unit, tw, 64 * unit);
          ctx.fillStyle = '#fff';
          ctx.fillText(options.tag, w / 2, h * 0.88);
        }
      }
      requestAnimationFrame(draw);
    };
    video.onerror = end;
    video.onloadedmetadata = () => {
      if (from > 0) video.currentTime = from;
      video.play().then(draw, end);
    };
    video.src = url;
    video.load();
  });
}

export const sizeOf = (shape) => (shape === 'tall' ? [1080, 1920] : [1920, 1080]);

export async function exportReel(canvas, video, events, options, onProgress, signal) {
  [canvas.width, canvas.height] = sizeOf(options.shape);
  const type = videoFormat();
  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 8_000_000 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  rec.start(1000);
  for (const [i, e] of events.entries()) {
    if (signal?.aborted) break;
    onProgress(i + 1, events.length);
    await playClip(canvas, video, e, options, signal);
  }
  await new Promise((r) => { rec.onstop = r; rec.stop(); });
  if (signal?.aborted) return null;
  const blob = new Blob(parts, { type });
  if (blob.size < 2000) throw new Error('The phone made an empty video');
  return blob;
}

// Share picture. photo: image, or null for a plain background.
export function drawShareCard(canvas, { title, lines, shots, colours, photo }) {
  canvas.width = 1080; canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#14171c';
  ctx.fillRect(0, 0, 1080, 1920);
  if (photo) {
    const k = Math.max(1080 / photo.width, 1920 / photo.height);
    ctx.drawImage(photo, (1080 - photo.width * k) / 2, (1920 - photo.height * k) / 2, photo.width * k, photo.height * k);
    const shade = ctx.createLinearGradient(0, 0, 0, 1920);
    shade.addColorStop(0, 'rgb(20 23 28 / 85%)');
    shade.addColorStop(0.62, 'rgb(20 23 28 / 55%)');
    shade.addColorStop(1, 'rgb(20 23 28 / 0%)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 1080, 1920);
  }
  ctx.direction = lang === 'en' ? 'ltr' : 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = '800 76px system-ui, sans-serif';
  ctx.fillText(title, 540, 150, 980);
  drawCourt(ctx, 90, 220, 900, { shots, colours, plain: Boolean(photo) });
  const y = 220 + 900 * COURT_RATIO + 150;
  lines.forEach(([value, label], i) => {
    const at = 1080 * (i % 3 + 0.5) / 3, x = lang === 'en' ? at : 1080 - at, row = y + Math.floor(i / 3) * 190;
    ctx.fillStyle = '#fff';
    ctx.font = '800 88px system-ui, sans-serif';
    ctx.fillText(value, x, row, 330);
    ctx.fillStyle = '#c9cdd4';
    ctx.font = '36px system-ui, sans-serif';
    ctx.fillText(label, x, row + 56, 330);
  });
  ctx.fillStyle = '#ff8a1f';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.fillText('HoopCam 1v1', 540, 1840);
}

export async function shareFile(blob, name) {
  if (app) {
    try { await shareFromGallery(blob, name); } catch (err) { console.error(err); alert(t('ما انحفظ. تأكد إنو في مساحة.')); }
    return;
  }
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  download(blob, name);
}

export async function download(blob, name) {
  if (app) { await saveToGallery(blob, name); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
