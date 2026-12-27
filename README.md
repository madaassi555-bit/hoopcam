# HoopCam 1v1

Your phone counts your basketball shots and keeps the score of a 1 on 1 game. Free, and the AI runs entirely on the phone.

- **Website:** https://hoopcam.vercel.app
- **Android app:** [download HoopCam.apk](https://github.com/madaassi555-bit/hoopcam/releases/latest/download/HoopCam.apk)

## How to use it

1. Open the website in Chrome (Android) or Safari (iPhone), or open the Android app. For English, press **English** at the top of the home page.
2. Choose Free practice, 1 on 1, Countdown or Pressure.
3. Lean the phone sideways so the hoop is in view, and put the box on the rim.
4. Put 4 dots on the corners of the painted area, so it knows where you shot from.
5. In 1 on 1, tap each player so it remembers their shirt colour.
6. Play and press nothing. Shots it is not sure about can be checked after the game.
7. At the end it makes a highlight by itself, and keeps it on the phone with the clips.

## Android app

The same as the website, but as its own app: no Chrome and no internet needed, and highlights are saved in the gallery. Needs Android 10 or newer.

To install it, download the file above, open it, and allow installing from this source if Android asks. All versions are on the [releases page](https://github.com/madaassi555-bit/hoopcam/releases).

## Updates

The website updates by itself from this repository through Vercel. The Android app is built and published by GitHub Actions. Install a new version over the old one to keep your games and clips.

## For developers

Plain HTML/CSS/JS, no build step. Start with `python -m http.server 8000`.

- `js/vision.js` turns frames into shots; `js/shots.js` decides make or miss; `js/fastball.js` tracks the ball between AI looks; `js/game.js` keeps the score.
- The AI runs in `js/worker.js`. Models: YOLO26n (AGPL-3.0) or MediaPipe EfficientDet-Lite0 (Apache-2.0). "auto" picks by speed.
- Texts: Arabic is written in the code, English is in `js/en.js`.
- `android/` is a small shell that packs these same files and the AI. `.github/workflows/android.yml` builds it, tries it on a virtual phone and publishes it. It is signed with the secret `ANDROID_KEY`.
- Tests, from the browser console on localhost: `tests/tracker.js` (simulated physics), `tests/scene.js` (real AI on a real photo), `tests/live.js` (whole app with a fake camera).
