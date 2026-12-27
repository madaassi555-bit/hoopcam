// Screens and buttons. The thinking happens in vision.js (camera) and game.js (score).
import { createDetector } from './detector.js';
import { Vision, rgbToLab, labDistance } from './vision.js';
import { Game, MODES, statsOf, debrief, percent } from './game.js';
import { homography, PAINT, ZONES, zoneOf } from './geometry.js';
import { courtCanvas, spotAt } from './court.js';
import { Coach, COACHES, LEVELS } from './coach.js';
import { ClipRecorder, extension } from './recorder.js';
import { ARCS, LOOKS, SHAPES, sizeOf, playClip, exportReel, drawShareCard, shareFile, download } from './studio.js';
import { Voice, voiceSupported } from './voice.js';
import { saveClip, saveReel, dropReel, dropClip, dropGame, loadClips, tidy } from './clips.js';
import { lang, t } from './lang.js';
import { app } from './native.js';
import { settings, saveSettings, sessions, saveSession, deleteSession } from './store.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = $('page'), video = $('video'), overlay = $('overlay'), dialog = $('dialog');
const ctx = overlay.getContext('2d');
const MAX_CLIPS = 80, MAX_AUTO = 12;
// iPhones ask before every download, so there the highlight waits for a tap.
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const coach = new Coach();
const voice = new Voice(onVoice);
let game = null;
let stream = null, fileUrl = null, recorder = null, wakeLock = null;
let session = 0, phase = 'off'; // off, calibrate, count, play, paused
let calib = null;
let clock = { left: 0, last: 0 };
let loadId = 0;

const vision = new Vision(video, {
  start: () => {},
  cancel: () => {},
  shot: onShot,
  rebound: ({ team }) => {
    if (phase !== 'play') return;
    if (game.two && team) { game.addRebound(team.id, { unsure: team.unsure }); drawBoard(); }
  },
  perf: onPerf,
  view: () => {},
  error: onDetectorError,
});

// The fixed texts of index.html.
document.documentElement.lang = lang;
document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);

function setLang(value) {
  settings.lang = value;
  saveSettings();
  location.reload(); // texts are chosen once, when the page loads
}
const LATEST = 'https://github.com/madaassi555-bit/hoopcam/releases/latest';
const isAndroid = /Android/.test(navigator.userAgent);

function applySettings() {
  coach.id = settings.coach;
  coach.level = settings.level;
  coach.muted = settings.muted;
  vision.minGap = settings.saver ? 250 : 0;
  video.classList.toggle('dim', settings.dim);
  $('debug').hidden = !settings.debug;
  saveSettings();
}
coach.onLine = (text) => {
  $('say').textContent = text;
  $('say').classList.add('on');
  clearTimeout(coach.hide);
  coach.hide = setTimeout(() => $('say').classList.remove('on'), 3500);
};

// ---------- Small helpers ----------
const options = (map, value) => Object.entries(map)
  .map(([k, label]) => `<option value="${k}"${k === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('');
const minutes = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const nameOf = (i, g = game) => g.opts.names[i];

function show(html) {
  $('live').hidden = true;
  page.hidden = false;
  page.innerHTML = html;
  scrollTo(0, 0);
}

function openDialog(html) {
  dialog.innerHTML = `${html}<button class="wide" data-close>${t('سكّر')}</button>`;
  dialog.onclick = (e) => { if (e.target === dialog || e.target.closest('[data-close]')) dialog.close(); };
  if (!dialog.open) dialog.showModal();
}

// Connects inputs marked data-set="name" to the saved settings.
function bindSettings(root, after = () => {}) {
  for (const el of root.querySelectorAll('[data-set]')) {
    el.onchange = () => {
      const key = el.dataset.set;
      const value = el.type === 'checkbox' ? el.checked : el.dataset.number !== undefined ? Number(el.value) : el.value;
      if (el.dataset.index !== undefined) settings[key][el.dataset.index] = value || settings[key][el.dataset.index];
      else settings[key] = value;
      applySettings();
      after(key);
    };
  }
}
const check = (key, label) => `<label class="check"><input type="checkbox" data-set="${key}"${settings[key] ? ' checked' : ''}><span>${label}</span></label>`;

// ---------- Home ----------
function home(message = '') {
  const all = sessions();
  const shots = all.flatMap((s) => s.events.filter((e) => e.type === 'shot' && (s.opts.mode !== 'duel' || e.player === 0)));
  const about = { solo: t('شوت على راحتك'), duel: t('نتيجة، شوتات، وريباوند'), countdown: t('كم وحدة بتفوّت قبل ما يخلص الوقت؟'), pressure: t('كل شوت إله وقت') };
  show(`<header class="top"><h1><bdi dir="ltr">HoopCam 1v1</bdi></h1><span class="top-buttons"><button id="lang" lang="${lang === 'en' ? 'ar' : 'en'}">${lang === 'en' ? 'عربي' : 'English'}</button><button id="help">${t('كيف بيشتغل؟')}</button></span></header>
    ${message ? `<p class="error" role="alert">${esc(message)}</p>` : ''}
    <div class="modes">${Object.entries(MODES).map(([k, v]) => `<button data-mode="${k}"><b>${v}</b><span>${about[k]}</span></button>`).join('')}</div>
    ${all.length ? `<h2>${t('أرقامك')}</h2><div class="numbers"><div><b>${all.length}</b><span>${t('حصص')}</span></div>
      <div><b>${shots.length}</b><span>${t('شوتات')}</span></div><div><b>${percent(shots.filter((e) => e.made).length, shots.length)}%</b><span>${t('نسبة')}</span></div></div>
      <h2>${t('الحصص')}</h2><div class="list">${all.slice(0, 40).map((s) => `<button data-session="${s.id}"><span>${MODES[s.opts.mode]}<small>${new Date(s.id).toLocaleDateString(lang === 'en' ? 'en-GB' : 'ar-LB', { day: 'numeric', month: 'long' })}</small></span><b dir="ltr">${resultText(s)}</b></button>`).join('')}</div>`
    : `<p class="muted">${t('بعد أول حصة، بتلاقي هون أرقامك وخريطة شوتاتك.')}</p>`}${app ? `<a class="apk" href="${LATEST}">${t('شوف إذا في نسخة أجدد')}</a>` : isAndroid ? `<a class="apk" href="${LATEST}/download/HoopCam.apk">${t('نزّل تطبيق الأندرويد')}</a>` : ''}`);
  $('help').onclick = help;
  $('lang').onclick = () => setLang(lang === 'en' ? 'ar' : 'en');
  for (const b of page.querySelectorAll('[data-mode]')) b.onclick = () => { settings.mode = b.dataset.mode; setup(); };
  for (const b of page.querySelectorAll('[data-session]')) b.onclick = () => openSaved(all.find((s) => s.id === Number(b.dataset.session)));
}

function resultText(s) {
  if (s.opts.mode === 'duel') return `${statsOf(s.events, 0).points} - ${statsOf(s.events, 1).points}`;
  const t = statsOf(s.events);
  return `${t.made}/${t.all}`;
}

function help() {
  openDialog(`<h2>${t('كيف بيشتغل؟')}</h2><ol>
    <li>${t('سند التلفون بالعرض على شنطة، قنينة، أو ترايبود. لازم تبيّن السلة والأرض قدّامها.')}</li>
    <li>${t('حط المربع عالطارة. مرة وحدة، وما بقى تحرّك التلفون.')}</li>
    <li>${t('حط 4 نقط على زوايا المنطقة المدهونة. هيك بيعرف من وين شتت.')}</li>
    <li>${t('العب وما تكبّس شي. هو بيعدّ وبيحكي وبيصوّر. الشوتات يلي مش أكيد منها، بتراجعها بعد اللعب.')}</li>
    <li>${t('كبّس «خلص»، واترك الصفحة مفتوحة ليعمل الهايلايت.')}</li></ol>
    <h3>${t('لتطلع النتيجة أحسن')}</h3><ul>
    <li>${t('ما توجّه الكاميرا عالشمس.')}</li><li>${t('بـ 1 ضد 1، البسوا لونين مختلفين كتير.')}</li>
    <li>${t('أحسن مطرح: قدّام السلة أو بزاوية، مش من تحتها.')}</li><li>${t('جيب باور بنك.')}</li></ul>
    <p class="muted">${app ? t('الصورة ما بتطلع من تلفونك. التطبيق ما بدو إنترنت أبداً.') : t('الصورة ما بتطلع من تلفونك. أول مرة بدها إنترنت لتحميل الذكاء الاصطناعي.')}</p>`);
}

// ---------- Setup ----------
function setup() {
  const s = settings, duel = s.mode === 'duel';
  const player = (i) => `<div class="player"><input data-set="names" data-index="${i}" value="${esc(s.names[i])}" maxlength="14" aria-label="${t('اسم اللاعب {n}', { n: i + 1 })}">
    <input type="color" data-set="colours" data-index="${i}" value="${s.colours[i]}" aria-label="${t('لون اللاعب {n}', { n: i + 1 })}"></div>`;
  show(`<header class="top"><h1>${MODES[s.mode]}</h1><button id="back">${t('رجوع')}</button></header>
    ${duel ? `<h2>${t('اللاعبين')}</h2>${player(0)}${player(1)}
      <label>${t('لعب لـ')}<select data-set="target" data-number>${options({ 7: '7', 11: '11', 15: '15', 21: '21', '00': t('بلا حد') }, s.target || '00')}</select></label>
      ${check('winBy2', t('لازم فرق نقطتين للفوز'))}
      <label>${t('الحساب')}<select data-set="scoring">${options({ normal: t('عادي: 2 و 3'), street: t('ستريت بول: 1 و 2') }, s.scoring)}</select></label>` : ''}
    ${s.mode === 'countdown' ? `<label>${t('المدة')}<select data-set="seconds" data-number>${options({ 30: t('30 ثانية'), 60: t('دقيقة'), 120: t('دقيقتين'), 300: t('5 دقايق') }, s.seconds)}</select></label>` : ''}
    ${s.mode === 'pressure' ? `<label>${t('وقت كل شوت')}<select data-set="clock" data-number>${options({ 5: t('5 ثواني'), 8: t('8 ثواني'), 14: t('14 ثانية'), 24: t('24 ثانية') }, s.clock)}</select></label>` : ''}
    <h2>${t('الكوتش')}</h2>
    <label>${t('مين بيحكي؟')}<select data-set="coach">${options(Object.fromEntries(Object.entries(COACHES).map(([k, c]) => [k, c.name])), s.coach)}</select></label>
    <label>${t('قديش بيحكي؟')}<select data-set="level">${options(LEVELS, s.level)}</select></label>
    ${check('clips', t('سجّل كليب لكل شوت، واعمل هايلايت بالآخر'))}
    ${isApple ? '' : check('autoSave', t('نزّل الهايلايت لحاله بس يخلص'))}
    ${check('ask', t('اسألني وقت اللعب إذا مش متأكد'))}
    ${voiceSupported ? `${check('voice', t('تحكّم بالصوت'))}<p class="muted">${t('قول: «يلا»، «وقّف»، «رجّع»، «النتيجة»، «خلص». هالميزة ممكن تبعت صوتك لـ Google أو Apple ليفهموه.')}</p>` : ''}
    <button id="go" class="primary wide">${t('افتح الكاميرا')}</button>
    <button id="use-file" class="wide">${t('جرّب على فيديو من التلفون')}</button>`);
  bindSettings(page);
  $('back').onclick = () => home();
  $('go').onclick = () => open();
  $('use-file').onclick = () => $('file').click();
}
$('file').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) open(file);
};

// ---------- Camera ----------
function errorText(err) {
  return {
    insecure: t('الكاميرا بدها رابط آمن بيبلّش بـ https.'),
    NotAllowedError: app ? t('ما في إذن للكاميرا. اسمح للتطبيق يستعملها من إعدادات التلفون وجرّب مرة تانية.') : t('ما في إذن للكاميرا. اسمح للموقع يستعملها من إعدادات المتصفح وجرّب مرة تانية.'),
    NotFoundError: t('ما لقينا كاميرا عهالجهاز.'),
    NotReadableError: t('الكاميرا مستعملة بتطبيق تاني. سكّره وجرّب مرة تانية.'),
  }[err.message === 'insecure' ? 'insecure' : err.name] ?? t('ما قدرنا نشغّل الصورة. جرّب مرة تانية. ({why})', { why: err.name });
}

async function open(file) {
  stopMaker();
  coach.unlock(); // needs the tap that brought us here
  const mine = ++session;
  page.hidden = true; // some phones do not start a video that is not on the screen
  $('live').hidden = false;
  try {
    if (file) {
      fileUrl = URL.createObjectURL(file);
      video.src = fileUrl;
    } else {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure');
      const got = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      });
      if (mine !== session) { got.getTracks().forEach((t) => t.stop()); return; }
      stream = got;
      video.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (mine !== session) return;
        if (game) finish(); else { closeCamera(); home(t('الكاميرا وقفت. شغّلها مرة تانية.')); }
      });
    }
    await video.play();
  } catch (err) {
    console.error(err);
    closeCamera();
    home(errorText(err));
    return;
  }
  if (file) video.pause(); // wait on the first picture until the hoop is marked
  keepAwake();
  if (!vision.detector) loadDetector();
  startCalibration();
  watchFrames(mine);
}

function closeCamera() {
  session++;
  phase = 'off';
  voice.stop();
  recorder?.close();
  recorder = null;
  const old = stream;
  setTimeout(() => old?.getTracks().forEach((t) => t.stop()), 1500); // let the last clip finish
  stream = null;
  video.pause();
  video.srcObject = null;
  video.removeAttribute('src');
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  fileUrl = null;
  vision.reset();
  app?.keepAwake(false);
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  for (const id of ['calib', 'hud', 'count', 'ask']) $(id).hidden = true;
  $('live').hidden = true;
  if (dialog.open) dialog.close();
}

async function keepAwake() {
  app?.keepAwake(true);
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (phase === 'off') lock?.release(); else wakeLock = lock;
  } catch (err) { console.warn('Wake lock not available', err); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || phase === 'off') return;
  keepAwake();
  if (!fileUrl || phase === 'play') video.play().catch(() => {});
});
video.onended = () => { if (fileUrl && game) setTimeout(() => { if (game) finish(); }, 1500); };

function watchFrames(mine) {
  let lastTime = -1;
  const frame = () => {
    if (mine !== session) return;
    const fresh = video.currentTime !== lastTime;
    lastTime = video.currentTime;
    const t = performance.now();
    if (fresh && phase === 'play') vision.frame(t);
    draw();
    runClock(t);
    if (video.requestVideoFrameCallback && !video.paused) {
      // Also a timer, because the clock must go on if the camera stops giving pictures.
      let called = false;
      const next = () => { if (!called) { called = true; frame(); } };
      video.requestVideoFrameCallback(next);
      setTimeout(next, 200);
    } else requestAnimationFrame(frame);
  };
  frame();
}

// ---------- AI model ----------
const wantedModel = () => (settings.model === 'auto' ? settings.picked ?? 'yolo26n' : settings.model);

// If the graphics chip takes the whole page down, the mark below is still there on the next
// start, and the slower but safe mode is used from then on.
const markGpu = (on) => { try { if (on) localStorage.setItem('hoopcam.gpu', '1'); else localStorage.removeItem('hoopcam.gpu'); } catch { /* private mode */ } };
if (localStorage.getItem('hoopcam.gpu')) { settings.delegate = 'CPU'; markGpu(false); }
addEventListener('pagehide', () => markGpu(false));
document.addEventListener('visibilitychange', () => { if (document.hidden) markGpu(false); });

async function loadDetector(quiet = false) {
  const id = ++loadId;
  const text = (t) => { if (id === loadId && !quiet) $('status').textContent = t; };
  text(t('عم نحمّل الذكاء الاصطناعي...'));
  if (settings.delegate === 'GPU') markGpu(true);
  try {
    const next = await createDetector(wantedModel(), settings.delegate, (part) => text(t('عم نحمّل الذكاء الاصطناعي: {n}٪', { n: Math.round(part * 100) })));
    if (id !== loadId) { next.close(); return; }
    const old = vision.detector;
    vision.detector = next;
    vision.times = [];
    if (old) (vision.pending ?? Promise.resolve()).finally(() => old.close());
    $('status').textContent = '';
  } catch (err) {
    console.error(err);
    markGpu(false);
    text(t('ما تحمّل الذكاء الاصطناعي. تأكد من الإنترنت. فيك تكمّل وتعدّ بالأزرار.'));
    if (!quiet && id === loadId) setTimeout(() => { if (id === loadId) $('status').textContent = ''; }, 6000);
  }
}

function onPerf(times) {
  if (times.length === 5) markGpu(false); // it works
  if (settings.debug) {
    const mid = [...times].sort((a, b) => a - b)[times.length >> 1];
    $('debug').textContent = `${wantedModel()} ${vision.detector?.delegate} | ${Math.round(mid)} ms | ${(1000 / mid).toFixed(1)} fps | ${video.videoWidth}x${video.videoHeight}`;
  }
  // The phone chooses for itself: the accurate model if it is fast enough, else the light one.
  if (settings.model !== 'auto' || settings.picked || times.length < 12) return;
  const mid = [...times.slice(3)].sort((a, b) => a - b)[(times.length - 3) >> 1];
  settings.picked = mid > 170 ? 'lite0' : 'yolo26n';
  saveSettings();
  if (settings.picked === 'lite0') loadDetector(true);
}

function onDetectorError(err) {
  console.error(err);
  if (settings.delegate === 'GPU') { settings.delegate = 'CPU'; saveSettings(); loadDetector(true); }
  else { vision.detector = null; $('status').textContent = t('صار خطأ بالتحليل. كمّل بالأزرار.'); }
}

// ---------- Marking the hoop, the court and the shirts ----------
function startCalibration() {
  phase = 'calibrate';
  const { videoWidth: w, videoHeight: h } = video;
  const saved = settings.calibration;
  const at = (p) => ({ x: p.x * w, y: p.y * h });
  calib = {
    step: 0,
    rim: saved ? { ...at(saved.rim), w: saved.rim.w * w, h: saved.rim.h * h } : { x: w * 0.46, y: h * 0.3, w: w * 0.08, h: w * 0.022 },
    court: (saved?.court ?? [{ x: 0.36, y: 0.62 }, { x: 0.64, y: 0.62 }, { x: 0.74, y: 0.85 }, { x: 0.26, y: 0.85 }]).map(at),
    useCourt: true, shirts: [], focus: null,
  };
  $('hud').hidden = true;
  $('calib').hidden = false;
  calibText();
}

function calibText() {
  const duel = settings.mode === 'duel';
  const steps = [
    [t('حط المربع عالطارة'), t('جرّه لمطرحه، وكبّره أو صغّره من الزاويتين. لازم يكون على قد الحديدة، بلا الشبكة.'), t('هيدي الطارة')],
    [t('حدّد المنطقة المدهونة'), t('1 و2 على خط آخر الملعب تحت السلة، و3 و4 على خط الفاول.'), duel ? t('التالي') : t('يلا نلعب')],
    [t('كبّس على {name}', { name: settings.names[Math.min(calib.shirts.length, 1)] }), t('وقفوا التنين قدّام الكاميرا.'), null],
  ];
  const [title, text, next] = steps[calib.step];
  $('c-title').textContent = title;
  $('c-text').textContent = text;
  $('c-next').hidden = !next;
  $('c-next').textContent = next ?? '';
  $('c-skip').hidden = calib.step === 0;
}

$('c-back').onclick = () => {
  if (calib.step === 0) { closeCamera(); setup(); return; }
  calib.step--;
  calib.shirts = [];
  calib.boxes = [];
  calib.useCourt = true;
  calibText();
};
$('c-next').onclick = () => nextStep();
$('c-skip').onclick = () => {
  if (calib.step === 1) calib.useCourt = false;
  if (calib.step === 2) calib.shirts = settings.colours.map(labOfHex);
  nextStep();
};
const labOfHex = (hex) => rgbToLab([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));

function nextStep() {
  const last = settings.mode === 'duel' ? 2 : 1;
  if (calib.step < last) { calib.step++; calibText(); return; }
  const { videoWidth: w, videoHeight: h } = video;
  const part = (p) => ({ x: p.x / w, y: p.y / h });
  settings.calibration = {
    rim: { ...part(calib.rim), w: calib.rim.w / w, h: calib.rim.h / h },
    court: calib.useCourt ? calib.court.map(part) : settings.calibration?.court,
  };
  saveSettings();
  vision.configure({
    rim: calib.rim,
    court: calib.useCourt ? homography(calib.court, PAINT) : null,
    shirts: settings.mode === 'duel' ? calib.shirts : null,
  });
  $('calib').hidden = true;
  startGame();
}

function toVideo(e) {
  const box = overlay.getBoundingClientRect();
  const k = Math.min(box.width / video.videoWidth, box.height / video.videoHeight);
  return { x: (e.clientX - box.left - box.width / 2) / k + video.videoWidth / 2, y: (e.clientY - box.top - box.height / 2) / k + video.videoHeight / 2, k };
}

// The two handles sit away from the hoop, so a finger does not cover it.
function rimHandles(k) {
  const { x, y, w, h } = calib.rim;
  return [['left', x - 34 / k, y + h + 34 / k], ['right', x + w + 34 / k, y + h + 34 / k]];
}

overlay.onpointerdown = (e) => {
  if (phase !== 'calibrate') return;
  const p = toVideo(e);
  const { rim } = calib;
  const reach = 26 / p.k;
  if (calib.step === 0) {
    const spots = rimHandles(p.k)
      .map(([what, x, y]) => ({ what, d: Math.hypot(p.x - x, p.y - y) })).sort((a, b) => a.d - b.d);
    calib.drag = { what: spots[0].d < reach ? spots[0].what : 'move', p, rim: { ...rim } };
  } else if (calib.step === 1) {
    const near = calib.court.map((q, i) => ({ i, d: Math.hypot(p.x - q.x, p.y - q.y) })).sort((a, b) => a.d - b.d)[0];
    calib.drag = { what: near.i, p, from: { ...calib.court[near.i] } };
  } else {
    pickShirt(p);
    return;
  }
  overlay.setPointerCapture(e.pointerId);
};
async function pickShirt(p) {
  const mine = calib;
  if (mine.busy) { mine.nextTap = p; return; } // tapped the second player already: do it right after
  if (mine.shirts.length > 1) return;
  mine.busy = true;
  $('c-text').textContent = t('لحظة، عم شوف اللاعب...');
  const people = await vision.players().catch((err) => { console.error(err); return []; });
  mine.busy = false;
  const next = mine.nextTap;
  mine.nextTap = null;
  if (mine !== calib || phase !== 'calibrate' || calib.step !== 2) return;
  if (next) setTimeout(() => { if (mine === calib && phase === 'calibrate' && calib.step === 2) pickShirt(next); });
  const size = (q) => q.w * q.h;
  const hit = people.filter((q) => p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h).sort((a, b) => size(a) - size(b))[0];
  if (!hit) {
    $('c-text').textContent = vision.detector ? t('ما لقطت لاعب هون. كبّس عليه مرة تانية.') : t('الذكاء الاصطناعي بعده عم يتحمّل. نطور شوي.');
    return;
  }
  if (calib.shirts.length && labDistance(calib.shirts[0], hit.lab) < 14) {
    $('c-text').textContent = t('اللونين قراب كتير من بعض. كبّس على اللاعب التاني، أو غيّروا بلوزة.');
    return;
  }
  calib.shirts.push(hit.lab);
  calib.boxes = [...(calib.boxes ?? []), hit];
  if (calib.shirts.length === 2) setTimeout(() => { if (mine === calib && phase === 'calibrate') nextStep(); }, 700);
  else calibText();
}

overlay.onpointermove = (e) => {
  const drag = calib?.drag;
  if (phase !== 'calibrate' || !drag) return;
  const p = toVideo(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y;
  if (calib.step === 1) { calib.court[drag.what] = calib.focus = { x: drag.from.x + dx, y: drag.from.y + dy }; return; }
  const r = drag.rim, min = video.videoWidth * 0.012;
  if (drag.what === 'move') Object.assign(calib.rim, { x: r.x + dx, y: r.y + dy });
  if (drag.what === 'right') Object.assign(calib.rim, { w: Math.max(min, r.w + dx), h: Math.max(min * 0.3, r.h + dy) });
  if (drag.what === 'left') {
    const w = Math.max(min, r.w - dx);
    Object.assign(calib.rim, { x: r.x + r.w - w, w, h: Math.max(min * 0.3, r.h + dy) });
  }
  calib.focus = { x: calib.rim.x + calib.rim.w / 2, y: calib.rim.y + calib.rim.h / 2 };
};
overlay.onpointerup = overlay.onpointercancel = () => { if (calib) calib.drag = calib.focus = null; };

// ---------- Drawing over the camera ----------
function draw() {
  const { videoWidth: w, videoHeight: h } = video;
  if (!w) return;
  if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  ctx.clearRect(0, 0, w, h);
  const unit = Math.max(w, h) / 1280;
  ctx.lineWidth = 3 * unit;
  const rimBox = (r) => { ctx.strokeStyle = '#ff8a1f'; ctx.strokeRect(r.x, r.y, r.w, r.h); };

  if (phase === 'calibrate') {
    rimBox(calib.rim);
    if (calib.step === 0) {
      const k = Math.min(overlay.clientWidth / w, overlay.clientHeight / h), { rim } = calib;
      ctx.fillStyle = '#ff8a1f';
      for (const [what, x, y] of rimHandles(k)) {
        ctx.beginPath(); ctx.moveTo(what === 'left' ? rim.x : rim.x + rim.w, rim.y + rim.h); ctx.lineTo(x, y); ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y, 11 / k, 0, 7); ctx.fill();
      }
    } else if (calib.step === 1) {
      ctx.strokeStyle = '#4fd1e0';
      ctx.fillStyle = 'rgb(79 209 224 / 20%)';
      ctx.beginPath();
      calib.court.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p.x, p.y));
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.font = `bold ${20 * unit}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      calib.court.forEach((p, i) => {
        ctx.fillStyle = '#4fd1e0'; ctx.beginPath(); ctx.arc(p.x, p.y, 15 * unit, 0, 7); ctx.fill();
        ctx.fillStyle = '#10222a'; ctx.fillText(i + 1, p.x, p.y);
      });
    }
    if (calib.step === 2) {
      (calib.boxes ?? []).forEach((b, i) => { ctx.strokeStyle = settings.colours[i]; ctx.lineWidth = 5 * unit; ctx.strokeRect(b.x, b.y, b.w, b.h); });
    }
    $('lens').hidden = !calib.focus;
    if (calib.focus) { // magnifier, because the finger covers the picture
      const g = $('lens').getContext('2d'), size = Math.max(calib.step === 0 ? calib.rim.w * 1.8 : 0, w * 0.09);
      for (const src of [video, overlay]) g.drawImage(src, calib.focus.x - size / 2, calib.focus.y - size / 2, size, size, 0, 0, 240, 240);
    }
    return;
  }
  if (!vision.rim) return;
  rimBox(vision.rim);
  const trail = vision.tracker.shot ? vision.tracker.trail.filter((p) => p.t > vision.tracker.shot.start - 400) : [];
  if (trail.length > 1) {
    ctx.strokeStyle = '#ff8a1f'; ctx.lineWidth = 5 * unit; ctx.lineJoin = 'round';
    ctx.beginPath(); trail.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p.x, p.y)); ctx.stroke();
  }
  if (game?.two) {
    ctx.font = `bold ${22 * unit}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of vision.people) {
      if (!p.team || p.team.unsure) continue;
      const x = p.x + p.w / 2, y = Math.max(p.y - 20 * unit, 20 * unit), tw = ctx.measureText(nameOf(p.team.id)).width + 20 * unit;
      ctx.fillStyle = settings.colours[p.team.id]; ctx.fillRect(x - tw / 2, y - 16 * unit, tw, 32 * unit);
      ctx.fillStyle = '#111'; ctx.fillText(nameOf(p.team.id), x, y);
    }
  }
  if (settings.debug) {
    ctx.lineWidth = 2 * unit;
    for (const d of [...vision.people, vision.ball].filter(Boolean)) {
      ctx.strokeStyle = d.type === 'ball' ? '#ff8a1f' : '#4fd1e0';
      ctx.strokeRect(d.x, d.y, d.w, d.h);
    }
    const a = vision.zoomArea();
    ctx.strokeStyle = '#fff'; ctx.setLineDash([10, 8]); ctx.strokeRect(a.x, a.y, a.size, a.size); ctx.setLineDash([]);
  }
}

// ---------- The game ----------
function startGame() {
  const s = settings;
  game = new Game({ mode: s.mode, names: [...s.names], colours: [...s.colours], scoring: s.mode === 'duel' ? s.scoring : 'normal', target: s.target, winBy2: s.winBy2, seconds: s.seconds, clock: s.clock });
  clock = { left: s.mode === 'countdown' ? s.seconds : s.clock, last: 0, shown: null };
  $('hud').hidden = false;
  $('clock').hidden = !['countdown', 'pressure'].includes(s.mode);
  drawFix();
  drawBoard();
  if (s.clips) {
    try { recorder = new ClipRecorder(stream ?? video.captureStream()); } catch (err) { console.warn('No clips', err); recorder = null; }
  }
  if (s.voice) voice.start();
  if ($('clock').hidden) begin(); else countIn(5);
}

function countIn(n) {
  phase = 'count';
  const mine = session;
  const box = $('count');
  box.hidden = false;
  const step = () => {
    if (mine !== session) return;
    if (n === 0) { box.hidden = true; coach.sound('buzzer'); begin(); return; }
    box.textContent = n--;
    coach.sound('tick');
    setTimeout(step, 1000);
  };
  step();
}

function begin() {
  phase = 'play';
  vision.paused = false;
  clock.last = performance.now();
  if (fileUrl) video.play().catch(() => {});
  if (settings.level !== 'quiet' && !game.events.length) coach.say(coach.line('start'), { english: "Let's go" });
}

function pause(on = phase === 'play') {
  if (phase !== 'play' && phase !== 'paused') return;
  phase = on ? 'paused' : 'play';
  vision.reset();
  vision.paused = on;
  if (vision.rim) vision.configure(vision);
  vision.paused = on;
  clock.last = performance.now();
  $('t-pause').textContent = on ? t('كمّل') : t('وقفة');
  if (fileUrl) { if (on) video.pause(); else video.play(); }
}

function runClock(t) {
  if (phase !== 'play' || !game) return;
  const dt = Math.min(t - clock.last, 2000);
  clock.last = t;
  game.length += dt;
  if ($('clock').hidden) return;
  clock.left -= dt / 1000;
  const shown = Math.max(0, Math.ceil(clock.left));
  if (shown !== clock.shown) {
    clock.shown = shown;
    $('clock').textContent = shown >= 60 ? minutes(shown * 1000) : shown;
    $('clock').classList.toggle('low', shown <= 5);
    if (shown <= 5 && shown > 0) coach.sound('beat');
    if (shown === 3 && settings.mode === 'pressure' && settings.level !== 'quiet') coach.say(coach.line('hurry'), { english: 'Hurry!' });
  }
  if (clock.left > 0) return;
  if (vision.tracker?.shot && clock.left > -2.5) return; // the ball left the hand in time
  coach.sound('buzzer');
  if (game.opts.mode === 'countdown') { finish(); return; }
  game.addShot({ made: false, late: true, manual: true });
  clock.left = game.opts.clock;
  drawBoard();
}

function onShot(r) {
  if (phase !== 'play') return;
  const guess = game.events.findLast?.((e) => e.type === 'shot')?.player ?? 0;
  const event = game.addShot({
    player: r.team ?? guess, made: r.made, spot: r.spot, trail: r.trail, t: r.t,
    unsure: r.unsure || (game.two && r.team === null),
  });
  attachClip(game, event);
  afterEvent(event);
}

// Saves the clip on the phone right away, so a dead battery does not lose the game.
function attachClip(g, event) {
  if (!recorder) return;
  const work = (async () => {
    const clip = await recorder.grab();
    if (!clip || !g.events.includes(event)) return;
    event.clip = clip;
    const full = g.events.filter((e) => e.clip);
    if (full.length > MAX_CLIPS) {
      const out = full.find((e) => !e.made) ?? full[0];
      out.clip = null;
      dropClip(g.startedAt, out.id).catch(() => {});
      if (out === event) return;
    }
    try { await saveClip(g.startedAt, event); } catch (err) { console.warn('Clip not saved', err); g.unsaved = true; }
    if (g === game) saveSession(g.save());
  })().catch((err) => console.warn('No clip', err));
  g.clipWork = Promise.all([g.clipWork, work]);
}

function manual(player, made, pts) {
  if (phase === 'count') return;
  afterEvent(game.addShot({ player, made, pts, manual: true }));
}

function afterEvent(e) {
  if (game.opts.mode === 'pressure') clock.left = game.opts.clock;
  drawBoard();
  $('flash').className = '';
  void $('flash').offsetWidth; // restarts the animation
  $('flash').className = e.made ? 'made' : 'missed';
  coach.sound(e.unsure && settings.ask ? 'unsure' : e.made ? 'make' : 'miss');
  ask(e);
  const winner = game.winner();
  if (winner !== null) {
    coach.say(t('خلصت! {name} ربح. {a}، {b}.', { name: nameOf(winner), a: game.score(0), b: game.score(1) }), { urgent: true, english: `Game over. ${nameOf(winner)} wins. ${game.score(0)}, ${game.score(1)}` });
    finish(winner);
    return;
  }
  talk(e);
}

function talk(e) {
  const level = settings.level;
  if (game.two) {
    if (!e.made) { if (level === 'hype') coach.say(coach.line('miss'), { english: 'Miss' }); return; }
    const a = game.score(0), b = game.score(1), name = nameOf(e.player);
    let extra = '';
    if (level !== 'quiet') {
      const mine = game.score(e.player), other = game.score(1 - e.player);
      if (a === b) extra = coach.line('tie');
      else if (game.opts.target && mine > other && mine >= game.opts.target - game.values[0]) extra = coach.line('point', { name });
      else if (mine > other && mine - e.pts <= other) extra = coach.line('lead', { name });
    }
    coach.say(t('{name}، {pts}. النتيجة {a}، {b}. {extra}', { name, pts: e.pts, a, b, extra }), { urgent: true, english: `${name}, ${e.pts}. ${a}, ${b}` });
    return;
  }
  const s = game.stats();
  const shots = game.shots();
  let cold = 0;
  for (let i = shots.length - 1; i >= 0 && !shots[i].made; i--) cold++;
  const count = t('{a} من {b}', { a: s.made, b: s.all }), english = `${s.made} of ${s.all}`;
  if (level === 'quiet') { if (e.made) coach.say(count, { english }); return; }
  if (s.streak >= 3 && (level === 'hype' || s.streak % 2)) coach.say(coach.line('streak', { n: s.streak }), { english: `${s.streak} in a row` });
  else if (cold >= 3 && cold % 3 === 0) coach.say(coach.line('cold', { n: cold }), { english: 'Take a breath' });
  else if (e.made && e.pts === 3) coach.say(coach.line('three'), { english: 'Three!' });
  else if (shots.length % 10 === 0) coach.say(t('{count}. {n} بالمية.', { count, n: s.pct }), { english });
  else if (level === 'hype' || e.made) coach.say(coach.line(e.made ? 'make' : 'miss'), { english: e.made ? english : 'Miss' });
}

// When the camera is not sure, the shot counts, and one tap turns it around.
function ask(e) {
  const box = $('ask');
  clearTimeout(ask.timer);
  box.hidden = !e.unsure || !settings.ask; // off: checked after the game instead
  if (box.hidden) return;
  const who = game.two ? `${esc(nameOf(e.player))}: ` : '';
  box.innerHTML = `<span>${who}${e.made ? t('فاتت') : t('ما فاتت')}${t('؟')}</span><button data-yes>${t('صح')}</button><button data-flip>${e.made ? t('ما فاتت') : t('فاتت')}</button>${game.two ? `<button data-who>${esc(nameOf(1 - e.player))}</button>` : ''}`;
  const close = () => { box.hidden = true; drawBoard(); const w = game?.winner(); if (w !== null && w !== undefined) finish(w); };
  box.querySelector('[data-yes]').onclick = () => { e.unsure = false; close(); };
  box.querySelector('[data-flip]').onclick = () => { e.made = !e.made; e.unsure = false; close(); };
  const who2 = box.querySelector('[data-who]');
  if (who2) who2.onclick = () => { e.player = 1 - e.player; e.unsure = false; close(); };
  ask.timer = setTimeout(() => { box.hidden = true; }, 9000);
}

function drawBoard() {
  if (!game) return;
  const line = (i) => {
    const s = game.stats(game.two ? i : undefined);
    return game.two
      ? `<div class="score" style="--c:${game.opts.colours[i]}"><span>${esc(nameOf(i))}</span><b>${s.points}</b><small dir="ltr">${s.made}/${s.all} · ${s.pct}%</small></div>`
      : `<div class="score" style="--c:#ff8a1f"><b dir="ltr">${s.made}/${s.all}</b><small>${s.pct}% ${s.streak > 1 ? `· ${t('{n} ورا بعض', { n: s.streak })}` : ''}</small></div>`;
  };
  $('board').innerHTML = `<div class="scores">${line(0)}${game.two ? line(1) : ''}</div>${vision.court ? '<canvas></canvas>' : ''}`;
  const c = $('board').querySelector('canvas');
  if (c) courtCanvas(c, { shots: game.shots(), colours: game.two ? game.opts.colours : null });
}

function drawFix() {
  const row = (i) => `<div class="fix" style="--c:${game.two ? game.opts.colours[i] : '#ff8a1f'}">
    ${(game.two ? (game.opts.scoring === 'street' ? [1, 2] : [1, 2, 3]) : [2, 3]).map((p) => `<button data-p="${i}" data-made="${p}">+${p}</button>`).join('')}
    <button data-p="${i}" data-miss>${t('ضاعت')}</button>${game.two ? `<button data-p="${i}" data-reb>${t('ريباوند')}</button>` : ''}</div>`;
  $('fix').innerHTML = row(0) + (game.two ? row(1) : '');
  $('fix').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || !game) return;
    const p = Number(b.dataset.p);
    if (b.dataset.made) manual(p, true, Number(b.dataset.made));
    else if (b.dataset.miss !== undefined) manual(p, false);
    else { game.addRebound(p); drawBoard(); }
  };
}

function undo() {
  const gone = game?.undo();
  if (!gone) return;
  if (gone.clip) dropClip(game.startedAt, gone.id).catch(() => {});
  $('ask').hidden = true;
  drawBoard();
  coach.say(t('رجّعناها.'), { english: 'Undone' });
}

$('t-stop').onclick = () => finish();
$('t-pause').onclick = () => pause();
$('t-undo').onclick = undo;
$('t-log').onclick = () => log(game, () => drawBoard());
$('t-more').onclick = () => {
  openDialog(`<h2>${t('خيارات')}</h2>${check('muted', t('بلا صوت'))}${check('ask', t('اسألني إذا مش متأكد'))}${check('dim', t('عتّم الصورة لتوفير البطارية'))}
    ${check('saver', t('توفير بطارية: تحليل أبطأ'))}${check('debug', t('فرجيني شو عم تشوف الكاميرا'))}
    <label>${t('الكوتش')}<select data-set="level">${options(LEVELS, settings.level)}</select></label>
    <label>${t('الذكاء الاصطناعي')}<select data-set="model">${options({ auto: t('التلفون بيختار'), yolo26n: t('الأدق'), lite0: t('الأسرع') }, settings.model)}</select></label>`);
  bindSettings(dialog, (key) => { if (key === 'model') { settings.picked = null; settings.delegate = 'GPU'; saveSettings(); loadDetector(); } });
};

function onVoice(command) {
  if (!game) return;
  if (command === 'undo') undo();
  if (command === 'stop') finish();
  if (command === 'pause') pause(true);
  if (command === 'resume' && phase === 'paused') pause(false);
  if (command === 'score') {
    const s = game.stats();
    coach.say(game.two ? t('{a} {x}، {b} {y}', { a: nameOf(0), x: game.score(0), b: nameOf(1), y: game.score(1) }) : t('{a} من {b}', { a: s.made, b: s.all }), { urgent: true });
  }
}

// ---------- Event log and corrections ----------
function eventText(e, g) {
  const who = g.opts.mode === 'duel' ? `${esc(nameOf(e.player, g))}: ` : '';
  if (e.type === 'reb') return `${who}${t('ريباوند')}`;
  const what = e.late ? t('خلص الوقت') : e.made ? t('فاتت +{n}', { n: e.pts }) : t('ما فاتت');
  return `${who}${what}${e.zone ? ` · ${ZONES[e.zone]}` : ''}`;
}

function log(g, after) {
  const list = [...g.events].reverse();
  openDialog(`<h2>${t('السجل')}</h2><div class="list">${list.length ? list.map((e) => `<button data-id="${e.id}"><span>${eventText(e, g)}${e.unsure ? ` <mark>${t('؟')}</mark>` : ''}</span><small dir="ltr">${minutes(e.at)}</small></button>`).join('') : `<p class="muted">${t('بعد ما في شي.')}</p>`}</div>`);
  for (const b of dialog.querySelectorAll('[data-id]')) b.onclick = () => edit(g, g.events.find((e) => e.id === Number(b.dataset.id)), after);
}

function edit(g, e, after) {
  const shot = e.type === 'shot', duel = g.opts.mode === 'duel';
  const street = g.opts.scoring === 'street';
  openDialog(`<h2>${t('صلّح')}</h2>
    ${duel ? `<label>${t('مين؟')}<select id="e-player">${options({ 0: g.opts.names[0], 1: g.opts.names[1] }, e.player)}</select></label>` : ''}
    ${shot ? `<label>${t('شو صار؟')}<select id="e-made">${options({ 1: t('فاتت'), 0: t('ما فاتت') }, e.made ? 1 : 0)}</select></label>
      <label>${t('النقاط')}<select id="e-pts">${options(street ? { 1: '1', 2: '2' } : { 1: '1', 2: '2', 3: '3' }, e.pts)}</select></label>
      <p>${t('من وين؟ كبّس عالملعب.')}</p><canvas id="e-court"></canvas>` : ''}
    <button class="wide danger" id="e-delete">${t('امحي')}</button>`);
  const done = () => { e.unsure = false; after(); };
  const redraw = () => { if (shot) courtCanvas($('e-court'), { shots: [e], active: e.id }); };
  redraw();
  if (duel) $('e-player').onchange = (x) => { e.player = Number(x.target.value); done(); };
  if (shot) {
    $('e-made').onchange = (x) => { e.made = x.target.value === '1'; done(); redraw(); };
    $('e-pts').onchange = (x) => { e.pts = Number(x.target.value); done(); };
    $('e-court').onclick = (x) => {
      const box = x.target.getBoundingClientRect();
      e.spot = spotAt((x.clientX - box.left) / box.width, (x.clientY - box.top) / box.height);
      e.zone = zoneOf(e.spot);
      e.pts = Game.prototype.pointsFor.call({ values: street ? [1, 2] : [2, 3] }, e.spot);
      $('e-pts').value = e.pts;
      done(); redraw();
    };
  }
  $('e-delete').onclick = () => { g.events = g.events.filter((x) => x !== e); after(); dialog.close(); };
}

// ---------- After the game ----------
function finish(winner = null) {
  if (!game) return;
  const g = game;
  game = null;
  if (g.events.length) saveSession(g.save());
  closeCamera();
  if (!g.events.length) { deleteSession(g.startedAt); dropGame(g.startedAt).catch(() => {}); home(); return; }
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clean our clips away
  g.reel = { state: g.clipWork ? 'wait' : 'none' };
  summary(g, winner ?? g.winner());
  // The clip of the last shot is ready a moment after the game ends.
  g.clipWork?.then(() => { tidy(g.startedAt).catch(() => {}); g.reel.state = 'none'; refresh(g); makeReel(g); });
  if (winner === null && g.opts.mode !== 'duel') {
    const s = g.stats();
    coach.say(t('خلصنا. {a} من {b}. {focus}', { a: s.made, b: s.all, focus: debrief(g.events).focus ?? '' }), { urgent: true, english: `Done. ${s.made} of ${s.all}` });
  }
}

async function openSaved(s) {
  s.reel = { state: 'none' };
  try {
    const blob = await loadClips(s);
    if (blob) s.reel = { state: 'ready', blob };
  } catch (err) { console.warn('Clips not available', err); }
  summary(s, s.opts.mode === 'duel' ? Game.prototype.winner.call(asGame(s)) : null);
}
const asGame = (s) => Object.assign(Object.create(Game.prototype), s);

// ---------- Automatic highlight ----------
let onScreen = null; // { g, draw } of the summary being shown
let maker = null; // { g, stop } while a highlight is being made
const gameId = (g) => g.startedAt ?? g.id;
const refresh = (g) => { if (onScreen?.g === g && !page.hidden) onScreen.draw(); };

function stopMaker() {
  maker?.stop.abort();
  maker = null;
}

// The best made shots: threes and sure ones first, then back in the order they happened.
function bestShots(g) {
  const worth = (e) => e.pts * 2 - (e.unsure ? 3 : 0);
  return g.events.filter((e) => e.type === 'shot' && e.made && e.clip)
    .sort((a, b) => worth(b) - worth(a) || b.id - a.id).slice(0, MAX_AUTO).sort((a, b) => a.id - b.id);
}

async function makeReel(g) {
  const shots = bestShots(g);
  if (!shots.length || onScreen?.g !== g || g.reel?.state === 'ready' || maker?.g === g) return;
  stopMaker();
  const stop = new AbortController();
  const mine = maker = { g, stop };
  g.reel = { state: 'work', text: '' };
  refresh(g);
  let lock = null, blob = null, failed = false;
  try {
    app?.keepAwake(true);
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    blob = await exportReel($('maker-reel'), $('maker-video'), shots, { ...settings.reel }, (i, n) => {
      g.reel.text = t('{a} من {b}', { a: i, b: n });
      if (onScreen?.g === g && $('auto-text')) $('auto-text').textContent = workText(g);
    }, stop.signal);
  } catch (err) { console.error(err); failed = true; }
  lock?.release().catch(() => {});
  if (phase === 'off') app?.keepAwake(false);
  if (maker === mine) maker = null;
  if (!blob) { g.reel = { state: failed ? 'failed' : 'none' }; refresh(g); return; }
  g.reel = { state: 'ready', blob };
  try { await saveReel(gameId(g), blob); } catch (err) { console.warn('Highlight not saved', err); g.unsaved = true; }
  if (settings.autoSave && !isApple) {
    try { await download(blob, reelName(g, blob)); g.reel.sent = true; } catch (err) { console.error(err); }
  }
  refresh(g);
}
const reelName = (g, blob) => `hoopcam-${new Date(gameId(g)).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.${extension(blob.type)}`;
const workText = (g) => t('عم نعمل الهايلايت {n}. خلّي الصفحة مفتوحة.', { n: g.reel.text });

// A page in the background cannot draw video, so start again when it is back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (maker) { maker.g.reelAgain = true; stopMaker(); } } else if (onScreen?.g.reelAgain) {
    const { g } = onScreen;
    g.reelAgain = false;
    setTimeout(() => makeReel(g), 500);
  }
});

function reelHtml(g) {
  const r = g.reel ?? { state: 'none' };
  if (r.state === 'ready') {
    return `<h2>${t('الهايلايت')}</h2><video id="auto-player" playsinline controls></video>
      ${r.sent ? `<p class="muted">${app ? t('انحفظ بالاستوديو تبع تلفونك، بألبوم HoopCam.') : t('نزل على تلفونك، بتلاقيه بالتنزيلات.')}</p>` : ''}
      <button id="auto-save" class="primary wide">${t('احفظه أو شاركه')}</button>`;
  }
  if (r.state === 'work') return `<h2>${t('الهايلايت')}</h2><p id="auto-text" class="focus" role="status">${workText(g)}</p>`;
  if (r.state === 'wait') return `<p class="muted">${t('عم نحفظ آخر كليب...')}</p>`;
  if (!bestShots(g).length) return '';
  return `<h2>${t('الهايلايت')}</h2>${r.state === 'failed' ? `<p class="error">${t('ما زبط الفيديو. جرّب مرة تانية.')}</p>` : ''}<button id="auto-make" class="primary wide">${t('اعمل الهايلايت')}</button>`;
}

function summary(g, winner = null, player = 0) {
  const duel = g.opts.mode === 'duel';
  const who = duel ? player : undefined;
  const s = statsOf(g.events, who);
  const shots = g.events.filter((e) => e.type === 'shot' && (who === undefined || e.player === who));
  const report = debrief(g.events, who);
  const clips = g.events.filter((e) => e.clip);
  const live = g instanceof Game;
  const doubts = g.events.filter((e) => e.type === 'shot' && e.unsure);
  const spots = shots.filter((e) => e.spot);
  const title = duel ? `${statsOf(g.events, 0).points} - ${statsOf(g.events, 1).points}` : `${s.made}/${s.all}`;
  show(`<header class="top"><h1><bdi dir="ltr">${title}</bdi></h1><button id="home">${t('الرئيسية')}</button></header>
    ${duel ? `<p class="lead">${winner !== null ? esc(t('ربح {name}!', { name: g.opts.names[winner] })) : esc(t('{a} ضد {b}', { a: g.opts.names[0], b: g.opts.names[1] }))}</p>
      <div class="tabs">${[0, 1].map((i) => `<button data-player="${i}" aria-pressed="${i === player}" style="--c:${g.opts.colours[i]}">${esc(g.opts.names[i])}</button>`).join('')}</div>` : ''}
    <div class="numbers"><div><b>${s.pct}%</b><span>${t('نسبة')}</span></div><div><b dir="ltr">${s.made}/${s.all}</b><span>${t('شوتات')}</span></div>
      <div><b>${s.best}</b><span>${t('أحسن سلسلة')}</span></div>${s.threeAll ? `<div><b dir="ltr">${s.threeMade}/${s.threeAll}</b><span>${t('تلاتات')}</span></div>` : ''}
      ${duel ? `<div><b>${s.reb}</b><span>${t('ريباوند')}</span></div>` : ''}<div><b dir="ltr">${minutes(g.length)}</b><span>${t('الوقت')}</span></div></div>
    ${reelHtml(g)}
    ${doubts.length ? `<h2>${t('شوتات مش أكيدة')}</h2><p class="muted">${t('محسوبين بالنتيجة. إذا في غلط، صلّحه من هون.')}</p><div class="list">${doubts.map((e) => `<div class="check-shot" data-doubt="${e.id}"><span>${eventText(e, g)}</span>${e.clip ? `<button data-see>${t('شوفها')}</button>` : ''}<button data-ok>${t('صح')}</button><button data-turn>${e.made ? t('ما فاتت') : t('فاتت')}</button>${duel ? `<button data-other>${esc(g.opts.names[1 - e.player])}</button>` : ''}</div>`).join('')}</div>` : ''}
    <h2>${t('خريطة الشوتات')}</h2>
    ${spots.length ? '<canvas id="map"></canvas>' : `<p class="muted">${t('ما في مطارح مسجّلة. حدّد المنطقة المدهونة بالبداية لتطلع الخريطة.')}</p>`}
    ${Object.keys(s.zones).length ? `<div class="zones">${Object.entries(s.zones).sort((a, b) => b[1].all - a[1].all).map(([k, z]) => `<div><span>${ZONES[k]}</span><i style="--p:${percent(z.made, z.all)}%"></i><b dir="ltr">${z.made}/${z.all}</b></div>`).join('')}</div>` : ''}
    ${clips.length ? `<h2>${t('الكليبات')}</h2><video id="player" playsinline controls></video><div class="strip">${clips.map((e) => `<button data-clip="${e.id}" class="${e.made ? 'made' : 'missed'}">${shots.indexOf(e) + 1 || '·'}</button>`).join('')}</div>
      <p class="muted">${g.unsaved ? t('التلفون مليان وما انحفظوا كلّن. نزّل يلي بدك ياه هلّق.') : t('محفوظين هون عالتلفون. لمّا يكتروا، القدام بينمحوا.')}</p>
      <div class="row"><button id="studio">${t('هايلايت على ذوقك')}</button><button id="save-clip">${t('نزّل الكليب')}</button></div>` : ''}
    <h2>${t('رأي الكوتش')}</h2><ul>${report.notes.map((n) => `<li>${n}</li>`).join('')}</ul>${report.focus ? `<p class="focus"><b>${t('ركّز على:')}</b> ${report.focus}</p>` : ''}
    <div class="row"><button id="share" class="primary">${t('شارك النتيجة')}</button><button id="fix-log">${t('صلّح السجل')}</button>
      ${live ? `<button id="again">${t('كمان مرة')}</button>` : `<button id="delete" class="danger">${t('امحي الحصة')}</button>`}</div>`);
  const again = () => {
    const y = scrollY;
    summary(g, duel ? Game.prototype.winner.call(asGame(g)) : null, player);
    scrollTo(0, y);
  };
  onScreen = { g, draw: again };
  $('home').onclick = () => { stopMaker(); onScreen = null; home(); };
  // A corrected shot can change the highlight, so it is made again.
  const changed = () => {
    saveSession(live ? g.save() : g);
    if (g.reel?.state === 'wait') { again(); return; }
    const sent = g.reel?.sent;
    if (maker?.g === g) stopMaker();
    g.reel = { state: 'none' };
    dropReel(gameId(g)).catch(() => {});
    again();
    if (!sent) makeReel(g);
  };
  const reel = $('auto-player');
  if (reel) {
    const url = URL.createObjectURL(g.reel.blob);
    reel.src = url;
    $('auto-save').onclick = () => shareFile(g.reel.blob, reelName(g, g.reel.blob));
  }
  if ($('auto-make')) $('auto-make').onclick = () => makeReel(g);
  for (const row of page.querySelectorAll('[data-doubt]')) {
    const e = g.events.find((x) => x.id === Number(row.dataset.doubt));
    row.onclick = (x) => {
      const b = x.target.closest('button');
      if (!b) return;
      if ('see' in b.dataset) { play(e); $('player').scrollIntoView({ block: 'center' }); return; }
      if ('turn' in b.dataset) e.made = !e.made;
      if ('other' in b.dataset) e.player = 1 - e.player;
      e.unsure = false;
      if ('ok' in b.dataset) { saveSession(live ? g.save() : g); again(); } else changed();
    };
  }
  for (const b of page.querySelectorAll('[data-player]')) b.onclick = () => summary(g, winner, Number(b.dataset.player));
  const map = $('map');
  const paint = (active = null) => { if (map) courtCanvas(map, { shots: spots, active }); };
  paint();
  let chosen = null;
  const play = (e) => {
    chosen = e;
    paint(e.id);
    for (const b of page.querySelectorAll('[data-clip]')) b.setAttribute('aria-pressed', Number(b.dataset.clip) === e.id);
    const v = $('player');
    if (v.src) URL.revokeObjectURL(v.src);
    v.src = URL.createObjectURL(e.clip.blob);
    v.play().catch(() => {});
  };
  for (const b of page.querySelectorAll('[data-clip]')) b.onclick = () => play(clips.find((e) => e.id === Number(b.dataset.clip)));
  if (map) map.onclick = (x) => { // tap a dot to watch that shot
    const box = map.getBoundingClientRect();
    const p = spotAt((x.clientX - box.left) / box.width, (x.clientY - box.top) / box.height);
    const near = spots.filter((e) => e.clip).map((e) => ({ e, d: Math.hypot(e.spot.x - p.x, e.spot.y - p.y) })).sort((a, b) => a.d - b.d)[0];
    if (near?.d < 1.2) play(near.e);
  };
  if (clips.length) {
    $('save-clip').onclick = () => { const e = chosen ?? clips[0]; shareFile(e.clip.blob, `hoopcam-${e.id}.${extension(e.clip.blob.type)}`); };
    $('studio').onclick = () => studio(g, clips);
  }
  let waiting = false;
  $('fix-log').onclick = () => log(g, () => {
    saveSession(live ? g.save() : g);
    if (!waiting) { waiting = true; dialog.addEventListener('close', changed, { once: true }); }
  });
  $('share').onclick = () => share(g, s, spots, title, duel, player);
  if (live) $('again').onclick = () => { stopMaker(); onScreen = null; settings.mode = g.opts.mode; setup(); };
  else $('delete').onclick = () => {
    openDialog(`<h2>${t('تمحي هالحصة؟')}</h2><p>${t('ما فيك ترجّعها.')}</p><button class="wide danger" id="yes">${t('إيه، امحيها')}</button>`);
    $('yes').onclick = () => { stopMaker(); onScreen = null; deleteSession(g.id); dropGame(g.id).catch(() => {}); dialog.close(); home(); };
  };
}

function share(g, s, shots, title, duel, player) {
  openDialog(`<h2>${t('شارك النتيجة')}</h2><canvas id="card"></canvas><div class="row"><button id="add-photo">${t('حط صورة')}</button><button id="send" class="primary">${t('شارك')}</button></div>`);
  const lines = [[`${s.pct}%`, t('نسبة')], [`${s.made}/${s.all}`, t('شوتات')], [minutes(g.length), t('الوقت')], [String(s.best), t('أحسن سلسلة')], ...(s.threeAll ? [[`${s.threeMade}/${s.threeAll}`, t('تلاتات')]] : []), ...(duel ? [[String(s.reb), t('ريباوند')]] : [])];
  const name = duel ? `${g.opts.names[player]} | ${title}` : MODES[g.opts.mode];
  const render = (photo = null) => drawShareCard($('card'), { title: name, lines, shots, colours: null, photo });
  render();
  $('add-photo').onclick = () => $('photo').click();
  $('photo').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const img = new Image();
    img.src = URL.createObjectURL(file);
    try { await img.decode(); render(img); } catch { /* not a picture */ }
  };
  $('send').onclick = () => $('card').toBlob((b) => shareFile(b, 'hoopcam.png'), 'image/png');
}

function studio(g, clips) {
  if (maker) stopMaker(); // one video at a time
  const o = { ...settings.reel, which: 'made' };
  let stop = new AbortController();
  openDialog(`<h2>${t('هايلايت')}</h2><canvas id="reel"></canvas><video id="reel-video" playsinline muted hidden></video>
    <div class="grid"><label>${t('القوس')}<select data-o="arc">${options(ARCS, o.arc)}</select></label>
    <label>${t('الألوان')}<select data-o="look">${options(LOOKS, o.look)}</select></label>
    <label>${t('الشكل')}<select data-o="shape">${options(SHAPES, o.shape)}</select></label>
    <label>${t('الشوتات')}<select data-o="which">${options({ made: t('يلي فاتوا'), all: t('كلّن') }, o.which)}</select></label></div>
    <label>${t('كتابة')}<input data-o="tag" maxlength="24" placeholder="${t('اسمك أو تاغ')}" value="${esc(o.tag)}"></label>
    <p id="reel-text" class="muted" role="status"></p>
    <div class="row"><button id="preview">${t('معاينة')}</button><button id="export" class="primary">${t('اعمل الفيديو')}</button></div>`);
  const canvas = $('reel'), v = $('reel-video'), text = $('reel-text');
  const list = () => { const made = clips.filter((e) => e.made); return o.which === 'made' && made.length ? made : clips; };
  const size = () => { [canvas.width, canvas.height] = sizeOf(o.shape); };
  size();
  const restart = () => { stop.abort(); stop = new AbortController(); return stop.signal; };
  for (const el of dialog.querySelectorAll('[data-o]')) el.oninput = () => { o[el.dataset.o] = el.value; const { which, ...look } = o; settings.reel = look; saveSettings(); restart(); size(); };
  dialog.addEventListener('close', () => stop.abort(), { once: true });
  $('preview').onclick = () => { const signal = restart(); size(); playClip(canvas, v, list()[0], o, signal); };
  $('export').onclick = async () => {
    const signal = restart();
    $('export').disabled = $('preview').disabled = true;
    try {
      const blob = await exportReel(canvas, v, list(), { ...o }, (i, n) => { text.textContent = t('عم نعمل الفيديو: {a} من {b}. خلّي الصفحة مفتوحة.', { a: i, b: n }); }, signal);
      if (!blob) { text.textContent = t('وقف.'); return; }
      text.textContent = t('جاهز.');
      const save = document.createElement('button'); // sharing needs a fresh tap
      save.className = 'primary wide';
      save.textContent = t('نزّل أو شارك الفيديو');
      save.onclick = () => shareFile(blob, `hoopcam-highlight.${extension(blob.type)}`);
      text.after(save);
    } catch (err) {
      console.error(err);
      text.textContent = t('ما زبط الفيديو عهالتلفون.');
    } finally { $('export').disabled = $('preview').disabled = false; }
  };
}

// The Android back button. Returns false when there is nothing left to go back to.
function back() {
  if (dialog.open) dialog.close();
  else if (phase === 'calibrate') $('c-back').click();
  else if (game) finish();
  else if (phase !== 'off') { closeCamera(); setup(); } else if ($('home')) $('home').click();
  else if ($('back')) $('back').click();
  else return false;
  return true;
}

globalThis.hoopcam = { vision, back, get game() { return game; }, get shown() { return onScreen?.g; } }; // for looking inside from the browser console
applySettings();
home();
if (!app && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((err) => console.warn(err));
