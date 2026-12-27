# HoopCam 1v1: AI basketball scorekeeper in the phone browser

<!--
كيف تستعملو:
1. اعمل فولدر جديد عالكمبيوتر اسمو hoopcam وحطّ هالملف جوّاتو.
2. افتح Claude Code بهالفولدر.
3. اكتبلو: "اقرا CLAUDE.md وابدا بالمرحلة 1".
4. بعد كل مرحلة، Claude Code بيقلّك كيف تجرّبها عالتلفون. جرّبها بالملعب،
   وبعدين قلّو شو زبط وشو ما زبط، وقلّو "كمّل عالمرحلة اللي بعدها".
-->

## Goal

A website that I open on my phone at the court. I put the phone on a tripod (or lean it on
something) at the side of the court, point the camera at the hoop, and the AI keeps the score
of a 1v1 game **live**: who scored, how many points, misses, rebounds, and the running score
("2-0", "2-1"...), shown big on the screen and spoken out loud.

## Hard rules

- **100% free, forever.** No paid APIs, no cloud AI, no subscriptions, no accounts, no ads.
  All AI runs inside the phone's browser. Hosting must be free (GitHub Pages).
- **Phone only at the court.** No laptop needed while playing.
- Must work in **Chrome on Android and Safari on iPhone**.
- Camera needs HTTPS, so test with a local HTTPS dev server or a free tunnel, and deploy to GitHub Pages.
- I am not an expert programmer. After each phase, tell me in simple Arabic exactly what to
  click/run and how to open it on my phone. Give me one command to start things.
- UI text in Arabic (Lebanese dialect is fine), right-to-left. Code and comments in English.
- Keep it simple: plain HTML/CSS/JavaScript (or Vite if really needed). No backend server.

## Tech

- Camera: `getUserMedia` with the back camera (`facingMode: "environment"`), landscape.
- AI in the browser: pick the lightest option that runs at least ~10–15 fps on a mid-range phone:
  - MediaPipe Tasks Object Detector (EfficientDet-Lite, knows "person" and "sports ball"), or
  - a small YOLO model (e.g. yolov8n / yolo11n) exported to ONNX or TF.js and run with
    ONNX Runtime Web (WebGPU/WASM) or TensorFlow.js.
  Test both quickly and keep the faster one that still sees the ball reliably.
- If the stock model misses the ball too often, fine-tune a tiny model on a free, openly
  licensed basketball dataset (e.g. Roboflow Universe) using a free Google Colab notebook.
  Give me the notebook and step-by-step instructions.
- The hoop is **not** detected by AI: I tap/drag a box around the rim once at the start (calibration).
  Save it in localStorage so I don't redo it if the phone doesn't move.
- Keep the screen on with the Screen Wake Lock API.
- Make it a PWA (manifest + service worker) so I can "Add to Home Screen" and it opens like an app.

## Scoring logic

1. **Setup screen:** player names, shirt color for each player (pick from a few colors),
   play to 7/11/15/21, win-by-2 on/off, scoring mode: normal (2/3) or streetball (1/2).
2. **Calibration:** tap the rim box. Optional: tap 2–3 points on the 3-point line
   (or the "outside" line in streetball mode).
3. **Shot attempt:** the ball goes up into the zone above the rim.
4. **Make:** the ball moves from above the rim box to below it, through the box, within a
   short time window. Otherwise, a **miss**.
5. **Shooter:** the player who was closest to the ball just before it went up.
   Tell the two players apart by shirt color (average color of the person's upper body box).
6. **Points:** 2 or 3 (or 1 or 2 in streetball) based on where the shooter's feet were
   compared to the calibrated line. If there is no line calibration, default to 2 and let me fix it.
7. **Rebound:** after a miss, the first player who gets close to the ball.
8. **Game end:** reach the target score (win by 2 if on). Show the winner big and say it out loud.

## Must-have: manual fix buttons

The AI **will** make mistakes, so the live screen always has:
- Big +1 / +2 / +3 buttons for each player, and a "rebound" button for each player.
- An **Undo** button for the last event.
- Tapping an event in the log lets me change the player or the points, or delete it.
- When the AI isn't sure, show the event with a "?" and a short sound, so I can confirm it.

## Live screen

- Camera preview (can be dimmed to save battery) with the rim box drawn on it.
- Huge score for both players, in each player's color.
- Event log ("Ali scored 2, 4-2").
- Speak the score after every make using the free built-in `speechSynthesis` (Arabic voice
  if available, else English).
- Option to record the game video locally with MediaRecorder and save it to the phone.
- Battery saver mode: run the AI on fewer frames per second.
- A debug toggle that shows the detection boxes and fps, so I can see what the AI sees.

## Phases (stop after each one so I can test at the court)

1. **Camera + detection test:** open the camera on the phone, draw the boxes for the ball and
   people, show fps. Deploy to GitHub Pages and explain how to open it on my phone.
2. **Calibration + make/miss:** tap the rim, then count makes and misses for one person shooting alone.
3. **1v1 scoring:** two players by shirt color, shooter detection, points, rebounds, score,
   game rules, manual fix buttons, voice.
4. **Polish:** PWA install, game history saved on the phone, stats per player (makes, misses,
   FG%, rebounds), video recording, battery saver.

## Recording tips (show them in the app's help screen, in Arabic)

- Put the phone at the side of the court, a bit high, so the hoop and the half-court are visible.
- Landscape. Don't move the phone after calibration.
- The two players wear clearly different shirt colors.
- Don't point the camera into the sun. Bring a power bank.
