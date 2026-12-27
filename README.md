<div dir="rtl">

# HoopCam 1v1

التلفون بيعدّ شوتات الباسكت وبيحسب نتيجة 1 ضد 1. ببلاش، وكله بيشتغل جوّا التلفون.

**الموقع:** https://hoopcam.vercel.app

## كيف تستعمله

1. افتح الموقع بـ Chrome (أندرويد) أو Safari (آيفون).
2. اختار: تمرين حر، 1 ضد 1، عدّ تنازلي، أو تحت الضغط.
3. سند التلفون بالعرض، وحط المربع عالطارة.
4. حط 4 نقط على زوايا المنطقة المدهونة، ليعرف من وين شتت.
5. بـ 1 ضد 1: كبّس على كل لاعب، ليحفظ لون بلوزته.
6. العب وما تكبّس شي. الشوتات يلي مش أكيدة بتراجعها بعد اللعب.
7. بالآخر بيعمل هايلايت لحاله، وبيضل محفوظ مع الكليبات عالتلفون.

## تطبيق الأندرويد

نفس الموقع بس تطبيق لحاله: بلا Chrome وبلا إنترنت، والهايلايت بينحفظ بالاستوديو. بدو أندرويد 10 أو أجدد.
آخر نسخة: https://github.com/madaassi555-bit/hoopcam/releases/latest

اللغة (عربي أو English) بتتغيّر من الزر فوق بالصفحة الرئيسية.

## كيف بيتحدّث

الكود على GitHub، وVercel مربوط عليه. كل تعديل بينرفع بيوصل عالموقع لحاله بعد شوي.

</div>

## For developers

Plain HTML/CSS/JS, no build step. Start with `python -m http.server 8000`.

- `js/vision.js` turns frames into shots; `js/shots.js` decides make or miss; `js/fastball.js` tracks the ball between AI looks; `js/game.js` keeps the score.
- The AI runs in `js/worker.js`. Models: YOLO26n (AGPL-3.0) or MediaPipe EfficientDet-Lite0 (Apache-2.0). "auto" picks by speed.
- Texts: Arabic is written in the code, English is in `js/en.js`.
- `android/` is a small shell that packs these same files and the AI. `.github/workflows/android.yml` builds it, tries it on a virtual phone and publishes it. It is signed with the secret `ANDROID_KEY`.
- Tests, from the browser console on localhost: `tests/tracker.js` (simulated physics), `tests/scene.js` (real AI on a real photo), `tests/live.js` (whole app with a fake camera).
