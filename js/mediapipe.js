// MediaPipe EfficientDet-Lite0: faster than YOLO, but sees the ball and players less reliably.
import { loadModel } from './model-store.js';

// Pinned on purpose: versions 1.0+ send usage metrics to Google, this one does not.
const LIB = 'https://unpkg.com/@mediapipe/tasks-vision@0.10.35';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
const SIZE = 640;

let library; // loaded once, shared by every detector
function loadLibrary() {
  library ??= (async () => {
    const mp = await import(`${LIB}/vision_bundle.mjs`);
    const files = await mp.FilesetResolver.forVisionTasks(`${LIB}/wasm`);
    return { mp, files };
  })().catch((err) => {
    library = undefined; // allow a retry after a network error
    throw err;
  });
  return library;
}

export async function createMediaPipe(wantedDelegate, onProgress) {
  const [bytes, { mp, files }] = await Promise.all([loadModel(MODEL, onProgress), loadLibrary()]);
  const build = (delegate) => mp.ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: bytes.slice(), delegate },
    runningMode: 'IMAGE',
    // A basketball is often mistaken for a frisbee, and nobody brings a frisbee to the court.
    categoryAllowlist: ['person', 'sports ball', 'frisbee'],
    scoreThreshold: 0.05,
    maxResults: 20,
  });

  let delegate = wantedDelegate;
  let task;
  try {
    task = await build(delegate);
  } catch (err) {
    if (delegate !== 'GPU') throw err;
    console.warn('GPU failed, using CPU', err);
    delegate = 'CPU';
    task = await build(delegate);
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');

  return {
    delegate,
    async detect(source, area) {
      ctx.fillStyle = 'rgb(114,114,114)';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.drawImage(source, area.x, area.y, area.size, area.size, 0, 0, SIZE, SIZE);
      const k = area.size / SIZE;
      return task.detect(canvas).detections.map((d) => ({
        type: d.categories[0].categoryName === 'person' ? 'person' : 'ball',
        score: d.categories[0].score,
        x: area.x + d.boundingBox.originX * k,
        y: area.y + d.boundingBox.originY * k,
        w: d.boundingBox.width * k,
        h: d.boundingBox.height * k,
      }));
    },
    close: () => task.close(),
  };
}
