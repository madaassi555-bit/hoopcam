"""Starts the app on a connected phone and plays a short game with a fake court camera.
Talks to the page through the web view's debugging port, so only the test copy works."""
import base64, json, os, subprocess, sys, time, urllib.request
import websocket

APP = 'app.hoopcam.test'
OUT = os.path.join(os.path.dirname(__file__), 'out')
os.makedirs(OUT, exist_ok=True)
report = {}


def adb(*args, check=True):
    return subprocess.run(['adb', *args], check=check, capture_output=True, text=True, timeout=180).stdout.strip()


def shot(name):
    with open(f'{OUT}/{name}.png', 'wb') as f:
        f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True, timeout=60).stdout)


class Page:
    def __init__(self):
        for _ in range(60):
            pid = adb('shell', 'pidof', APP, check=False)
            if pid:
                adb('forward', 'tcp:9222', f'localabstract:webview_devtools_remote_{pid.split()[0]}', check=False)
                try:
                    tabs = json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5))
                    page = [t for t in tabs if 'appassets' in t['url']][0]
                    self.ws = websocket.create_connection(page['webSocketDebuggerUrl'], timeout=400, suppress_origin=True)
                    self.n = 0
                    return
                except Exception as err:
                    last = err
            time.sleep(2)
        raise SystemExit('the app did not open')

    def run(self, code):
        self.n += 1
        self.ws.send(json.dumps({'id': self.n, 'method': 'Runtime.evaluate', 'params': {
            'expression': f'(async()=>{{{code}}})()', 'awaitPromise': True, 'returnByValue': True, 'userGesture': True}}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == self.n:
                r = m['result']
                if 'exceptionDetails' in r:
                    raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description', str(r)))
                return r['result'].get('value')


def save():
    with open(f'{OUT}/report.json', 'w') as f:
        json.dump(report, f, indent=1, ensure_ascii=False)


def step(name, work, ok=lambda v: True):
    try:
        value = work()
        good = bool(ok(value))
    except Exception as err:
        value, good = str(err)[:600], False
    report[name] = {'ok': good, 'value': value}
    save()
    print(('ok   ' if good else 'FAIL ') + name, value, flush=True)
    print(f"::{'notice' if good else 'error'} title={name}::{json.dumps(value)[:900]}", flush=True)


adb('uninstall', APP, check=False)
adb('install', '-r', 'android/app/build/outputs/apk/debug/app-debug.apk')
adb('shell', 'pm', 'grant', APP, 'android.permission.CAMERA')
adb('shell', 'am', 'start', '-W', '-n', f'{APP}/app.hoopcam.MainActivity')
page = Page()
time.sleep(4)
step('webview', lambda: page.run("return navigator.userAgent.match(/Chrome\\/\\S+/)[0]"))
step('home', lambda: page.run("return document.querySelectorAll('[data-mode]').length"), lambda v: v == 4)
shot('1-home-arabic')
step('no internet', lambda: page.run("return fetch('https://example.com').then(r=>r.status,()=>0)"), lambda v: v in (0, 404))
step('voice', lambda: page.run("return [HoopApp.hasVoice('en'), HoopApp.hasVoice('ar')]"))


def switch():
    page.run("setTimeout(()=>document.getElementById('lang').click(),50)")
    time.sleep(4)
    return page.run("return [document.documentElement.dir, document.querySelector('[data-mode]').innerText]")


step('english', switch, lambda v: v[0] == 'ltr' and 'Free' in v[1])
shot('2-home-english')
step('phone camera', lambda: page.run("""
  const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
  const v = document.createElement('video'); v.muted = true; v.srcObject = s; await v.play();
  const size = [v.videoWidth, v.videoHeight]; s.getTracks().forEach(t => t.stop()); return size;"""), lambda v: v[0] > 0)
# On the processor only: the virtual phone's pretend graphics chip crashes the whole emulator.
for model in ('lite0', 'yolo26n'):
    step(f'AI {model}', lambda: page.run(f"""
      const S = await import('/tests/scene.js'), D = await import('/js/detector.js');
      const sc = await S.scene(); sc.draw({{ x: 822, y: 305 }});
      const d = await D.createDetector('{model}', 'CPU'); let t = 0, found;
      for (let i = 0; i < 3; i++) {{ t = performance.now(); found = await d.detect(sc.canvas, {{ x: 0, y: -280, size: 1280 }}); t = performance.now() - t; }}
      const r = {{ people: found.filter(f => f.type === 'person' && f.score > 0.3).length, ms: Math.round(t), delegate: d.delegate, background: d.background }};
      d.close(); return r;"""), lambda v: v['people'] >= 3)
step('game', lambda: page.run("""
  window.errs = []; addEventListener('error', e => errs.push(e.message)); addEventListener('unhandledrejection', e => errs.push(String(e.reason)));
  const s = (await import('/js/store.js')).settings; s.model = 'lite0'; s.delegate = 'CPU';
  const L = await import('/tests/live.js'); window.G = await L.begin({ clips: true });
  const r = await G.throw(['make', 'rimout', 'make']); return { ...r, errs };"""), lambda v: not v['errs'])
shot('3-game')
step('buttons', lambda: page.run("""
  const wait = ms => new Promise(r => setTimeout(r, ms));
  document.querySelector('[data-made="2"]').click(); await wait(6000); document.querySelector('[data-made="3"]').click(); await wait(3000);
  return document.getElementById('board').innerText;"""))
# The virtual phone can be too slow to see a shot. Then one is filmed on request, so that the
# video, the highlight and the gallery are always really tested.
step('highlight', lambda: page.run("""
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const g = hoopcam.game, seen = g.events.filter(e => e.clip).length;
  hoopcam.vision.detector = null; // leave the slow processor to the video
  if (!seen) {
    const { ClipRecorder } = await import('/js/recorder.js'), { saveClip } = await import('/js/clips.js');
    const rec = new ClipRecorder(document.getElementById('video').srcObject);
    await wait(6000);
    const e = g.addShot({ made: true, trail: [], t: performance.now() });
    e.clip = await rec.grab(); rec.close();
    await saveClip(g.startedAt, e);
    g.clipWork = Promise.resolve();
  }
  const clips = g.events.filter(e => e.clip).length;
  hoopcam.back();
  for (let i = 0; i < 900 && ['wait', 'work'].includes(hoopcam.shown.reel.state); i++) await wait(100);
  await wait(500);
  return { seen, clips, state: hoopcam.shown.reel.state, size: hoopcam.shown.reel.blob?.size, saved: hoopcam.shown.reel.sent, errs };"""),
     lambda v: v['clips'] > 0 and v['state'] == 'ready' and v['saved'] and not v['errs'])
shot('4-summary')
step('in the gallery', lambda: adb('shell', 'ls', '-l', '/sdcard/Movies/HoopCam'), lambda v: 'hoopcam-' in v)
def crash():
    page.run("localStorage.setItem('hoopcam.gpu', '1')")
    try:
        page.ws.settimeout(5)
        page.ws.send(json.dumps({'id': 9999, 'method': 'Page.navigate', 'params': {'url': 'chrome://crash'}}))
        time.sleep(6)
    except Exception:
        pass
    globals()['page'] = Page()
    time.sleep(2)
    return page.run("return [document.querySelectorAll('[data-mode]').length, (await import('/js/store.js')).settings.delegate]")


step('back button', lambda: (adb('shell', 'input', 'keyevent', '4'), time.sleep(2), page.run("return document.querySelectorAll('[data-mode]').length"))[2], lambda v: v == 4)

step('survives a crash', crash, lambda v: v == [4, 'CPU'])


def reopen():
    adb('shell', 'am', 'force-stop', APP)
    adb('shell', 'am', 'start', '-W', '-n', f'{APP}/app.hoopcam.MainActivity')
    time.sleep(4)
    p = Page()
    return p.run("""document.querySelector('[data-session]').click(); await new Promise(r => setTimeout(r, 2500));
      return [document.documentElement.lang, hoopcam.shown.events.filter(e => e.clip).length, hoopcam.shown.reel.state];""")


step('kept after closing', reopen, lambda v: v[0] == 'en' and v[1] > 0 and v[2] == 'ready')
shot('5-reopened')
with open(f'{OUT}/log.txt', 'w') as f:
    f.write('\n'.join(l for l in adb('logcat', '-d', check=False).splitlines() if 'chromium' in l or 'AndroidRuntime' in l or 'hoopcam' in l)[-60000:])
sys.exit(0 if all(r['ok'] for r in report.values()) else 1)
