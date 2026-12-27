// Phase 1: open the camera (or a video file), detect the ball and people, show fps.
import { createDetector } from './detector.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const ctx = overlay.getContext('2d');

const PERSON_SCORE = 0.4;
const STATS_WINDOW_MS = 5000;
const ZOOM_SIZE = 0.6;        // side of the zoom square, compared to the picture height
const FULL_VIEW_EVERY = 4;    // when zoomed, look at the whole picture once every N frames
const COLORS = { ball: '#ff8a1f', person: '#4fd1e0' };

// ---------- Settings (saved on the phone) ----------
// zoom: { x, y } from 0 to 1, the point the user tapped, or null for the whole picture.
const settings = { model: 'yolo26n', delegate: 'GPU', ball: 15, zoom: null };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem('hoopcam.v2')));
} catch { /* storage blocked or corrupt: keep defaults */ }

function saveSettings() {
  try { localStorage.setItem('hoopcam.v2', JSON.stringify(settings)); } catch { /* ignore */ }
}

// ---------- State ----------
let session = 0;        // changes on every start/stop, so old async work can tell it is stale
let running = false;
let detector = null;
let pending = null;     // the analysis in progress, so a model is never closed while working
let loadId = 0;
let stream = null;
let fileUrl = null;
let wakeLock = null;
let lastFrameTime = -1;
let busy = false;       // a frame is being analysed
let frameCount = 0;
let people = [];        // from the last look at the whole picture
let ball = null;
let lastStatsDraw = 0;
let history = [];       // { t, ms, ball } for each analysed frame; ball is null when not counted

// ---------- Camera / video file ----------
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure');
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    },
  });
}

function errorText(err) {
  if (err.message === 'insecure') return 'الكاميرا بدها رابط آمن بيبلّش بـ https. افتح الموقع من الرابط الصحيح.';
  switch (err.name) {
    case 'NotAllowedError': return 'ما في إذن للكاميرا. اسمح للموقع يستعمل الكاميرا من إعدادات المتصفح وجرّب مرة تانية.';
    case 'NotFoundError': return 'ما لقينا كاميرا عهالجهاز.';
    case 'NotReadableError': return 'الكاميرا مستعملة بتطبيق تاني. سكّره وجرّب مرة تانية.';
    default: return `ما قدرنا نشغّل الصورة. جرّب مرة تانية. (${err.name})`;
  }
}

async function start(file) {
  const mySession = ++session;
  $('error').hidden = true;
  $('btn-camera').disabled = $('btn-video').disabled = true;
  try {
    if (file) {
      fileUrl = URL.createObjectURL(file);
      video.srcObject = null;
      video.src = fileUrl;
      video.loop = true;
    } else {
      stream = await openCamera();
      video.srcObject = stream;
      // The phone can take the camera away (a call, another app).
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (mySession === session) stop('الكاميرا وقفت. شغّلها مرة تانية.');
      });
    }
    await video.play();
  } catch (err) {
    console.error(err);
    stop(errorText(err));
    return;
  } finally {
    $('btn-camera').disabled = $('btn-video').disabled = false;
  }

  $('start').hidden = true;
  $('live').hidden = false;
  running = true;
  resetResults();
  lastFrameTime = -1;
  keepAwake();
  requestAnimationFrame(() => loop(mySession));
  if (!detector) loadDetector();
}

function stop(message) {
  session++;
  running = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.pause();
  video.srcObject = null;
  video.removeAttribute('src');
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  fileUrl = null;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  $('live').hidden = true;
  $('start').hidden = false;
  $('error').hidden = !message;
  $('error').textContent = message ?? '';
}

// ---------- Keep the screen on ----------
async function keepAwake() {
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (running) wakeLock = lock;
    else lock?.release();
  } catch (err) {
    console.warn('Wake lock not available', err);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !running) return;
  keepAwake(); // the browser drops the lock whenever the page is hidden
  video.play().catch(() => {});
});

// ---------- Detector ----------
async function loadDetector() {
  const id = ++loadId;
  const old = detector;
  detector = null;
  if (old) (pending ?? Promise.resolve()).finally(() => old.close());
  resetResults();
  $('info').textContent = '';
  $('status').textContent = 'عم نحمّل الذكاء الاصطناعي... أول مرة بتاخد شوي.';
  try {
    const next = await createDetector(settings.model, settings.delegate, (part) => {
      if (id === loadId) $('status').textContent = `عم نحمّل الذكاء الاصطناعي: ${Math.round(part * 100)}٪`;
    });
    if (id !== loadId) { next.close(); return; } // settings changed while loading
    detector = next;
    $('status').textContent = '';
  } catch (err) {
    if (id !== loadId) return;
    console.error(err);
    $('status').textContent = 'ما تحمّل الذكاء الاصطناعي. تأكد من الإنترنت، كبّس إيقاف وشغّل من جديد.';
  }
}

// ---------- Main loop ----------
function loop(mySession) {
  if (mySession !== session) return;
  // Only analyse new video frames, so fps is the real detection rate.
  if (detector && !busy && video.readyState >= 2 && video.currentTime !== lastFrameTime) {
    lastFrameTime = video.currentTime;
    busy = true;
    const used = detector;
    pending = analyseFrame(used, mySession).catch((err) => {
      console.error(err);
      if (used === detector) detectorFailed();
    }).finally(() => { busy = false; });
  }
  requestAnimationFrame(() => loop(mySession));
}

function detectorFailed() {
  if (settings.delegate === 'GPU') {
    // Some phones create the GPU detector fine but fail on the first frame.
    settings.delegate = 'CPU';
    $('opt-delegate').value = 'CPU';
    saveSettings();
    loadDetector();
  } else {
    loadId++;
    detector = null;
    $('status').textContent = 'صار خطأ بالتحليل. كبّس إيقاف وشغّل من جديد.';
  }
}

function resetResults() {
  history = [];
  people = [];
  ball = null;
  frameCount = 0;
}

// Square areas the detector looks at, in video pixels.
function fullArea() {
  const { videoWidth: w, videoHeight: h } = video;
  const size = Math.max(w, h);
  return { x: (w - size) / 2, y: (h - size) / 2, size };
}

function zoomArea() {
  const { videoWidth: w, videoHeight: h } = video;
  const size = Math.min(w, h) * ZOOM_SIZE;
  const inside = (centre, length) => Math.min(Math.max(centre * length - size / 2, 0), length - size);
  return { x: inside(settings.zoom.x, w), y: inside(settings.zoom.y, h), size };
}

async function analyseFrame(used, mySession) {
  const t0 = performance.now();
  const zoomed = settings.zoom && frameCount++ % FULL_VIEW_EVERY !== 0;
  const found = await used.detect(video, zoomed ? zoomArea() : fullArea());
  if (used !== detector || mySession !== session) return; // stopped or changed meanwhile
  const now = performance.now();

  // There is one ball in the game: keep only the most certain one.
  const seen = found
    .filter((d) => d.type === 'ball' && d.score >= settings.ball / 100)
    .sort((a, b) => b.score - a.score)[0] ?? null;
  if (!zoomed) people = found.filter((d) => d.type === 'person' && d.score >= PERSON_SCORE);
  // With zoom on, the whole-picture look is for the players, so it does not lower the ball rate.
  const counted = !settings.zoom || zoomed;
  if (counted || seen) ball = seen;

  history.push({ t: now, ms: now - t0, ball: counted ? Boolean(seen) : null });
  while (now - history[0].t > STATS_WINDOW_MS) history.shift();

  drawBoxes(ball ? [...people, ball] : people);
  if (now - lastStatsDraw > 300) {
    lastStatsDraw = now;
    drawStats();
  }
}

function drawBoxes(found) {
  if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
  }
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  // Scale lines and text with the video so they look the same at any resolution.
  const unit = Math.max(overlay.width, overlay.height) / 1280;
  ctx.font = `bold ${22 * unit}px system-ui, sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  if (settings.zoom) {
    const area = zoomArea();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2 * unit;
    ctx.setLineDash([12 * unit, 8 * unit]);
    ctx.strokeRect(area.x, area.y, area.size, area.size);
    ctx.setLineDash([]);
  }
  for (const d of found) {
    ctx.strokeStyle = ctx.fillStyle = COLORS[d.type];
    ctx.lineWidth = (d.type === 'ball' ? 5 : 3) * unit;
    ctx.strokeRect(d.x, d.y, d.w, d.h);
    const label = `${d.type === 'ball' ? 'طابة' : 'لاعب'} ${Math.round(d.score * 100)}%`;
    const y = Math.max(d.y, 30 * unit);
    ctx.fillRect(d.x, y - 28 * unit, ctx.measureText(label).width + 10 * unit, 28 * unit);
    ctx.fillStyle = '#111';
    ctx.fillText(label, d.x + 5 * unit, y - 2 * unit);
  }
}

function drawStats() {
  const n = history.length;
  const span = history[n - 1].t - history[0].t;
  $('s-fps').textContent = n > 1 ? ((n - 1) * 1000 / span).toFixed(1) : '–';
  $('s-ms').textContent = Math.round(history.reduce((sum, h) => sum + h.ms, 0) / n);
  const counted = history.filter((h) => h.ball !== null);
  $('s-ball').textContent = counted.length
    ? `${Math.round(counted.filter((h) => h.ball).length * 100 / counted.length)}%` : '–';
  $('s-people').textContent = people.length;
  $('info').textContent = `${settings.model} · ${detector.delegate} · ${video.videoWidth}×${video.videoHeight}`;
}

// ---------- Zoom on the hoop ----------
function setZoom(point) {
  settings.zoom = point;
  saveSettings();
  resetResults();
  $('btn-unzoom').hidden = !point;
  $('zoom-hint').hidden = Boolean(point);
}

$('overlay').onclick = (e) => {
  if (!video.videoWidth) return;
  // The video is centred in the screen with black bars: convert the tap to a video position.
  const box = overlay.getBoundingClientRect();
  const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight);
  const x = (e.clientX - box.left - box.width / 2) / (video.videoWidth * scale) + 0.5;
  const y = (e.clientY - box.top - box.height / 2) / (video.videoHeight * scale) + 0.5;
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) setZoom({ x, y });
};
$('btn-unzoom').onclick = () => setZoom(null);

// ---------- Buttons and settings ----------
$('btn-camera').onclick = () => start();
$('btn-video').onclick = () => $('file').click();
$('file').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // so the same file can be picked again
  if (file) start(file);
};
$('btn-stop').onclick = () => stop();
$('btn-settings').onclick = () => {
  const open = $('settings').hidden;
  $('settings').hidden = !open;
  $('btn-settings').setAttribute('aria-expanded', open);
};

setZoom(settings.zoom);
$('opt-model').value = settings.model;
$('opt-delegate').value = settings.delegate;
$('opt-ball').value = settings.ball;
$('out-ball').textContent = `${settings.ball}%`;

$('opt-model').onchange = (e) => { settings.model = e.target.value; saveSettings(); loadDetector(); };
$('opt-delegate').onchange = (e) => { settings.delegate = e.target.value; saveSettings(); loadDetector(); };
$('opt-ball').oninput = (e) => {
  settings.ball = Number(e.target.value);
  $('out-ball').textContent = `${settings.ball}%`;
  saveSettings();
};
