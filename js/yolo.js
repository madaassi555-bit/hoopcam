// YOLO26n on ONNX Runtime Web: the most reliable of the models tested on the ball.
import { loadModel } from './model-store.js';

const ORT = 'https://unpkg.com/onnxruntime-web@1.31.1/dist';
const MODEL = 'https://huggingface.co/onnx-community/yolo26n-ONNX/resolve/main/onnx/model_fp16.onnx';

const SIZE = 640;
const PERSON = 0; // COCO class numbers
const BALL = 32;
const FRISBEE = 29; // a basketball is often mistaken for one
const MIN_SCORE = 0.05;

let library;
function loadLibrary() {
  library ??= import(`${ORT}/ort.webgpu.min.mjs`).then((ort) => {
    ort.env.wasm.wasmPaths = `${ORT}/`;
    ort.env.logLevel = 'error';
    return ort;
  }).catch((err) => {
    library = undefined; // allow a retry after a network error
    throw err;
  });
  return library;
}

// These models use half-precision numbers, which not every GPU supports.
async function gpuWorks() {
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  return Boolean(adapter?.features.has('shader-f16'));
}

export async function createYolo(wantedDelegate, onProgress) {
  const [bytes, ort] = await Promise.all([loadModel(MODEL, onProgress), loadLibrary()]);
  let delegate = wantedDelegate === 'GPU' && await gpuWorks() ? 'GPU' : 'CPU';
  const open = (d) => ort.InferenceSession.create(bytes, {
    executionProviders: [d === 'GPU' ? 'webgpu' : 'wasm'],
  });
  let session;
  try {
    session = await open(delegate);
  } catch (err) {
    if (delegate !== 'GPU') throw err;
    console.warn('GPU failed, using CPU', err);
    delegate = 'CPU';
    session = await open(delegate);
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const input = new Float32Array(3 * SIZE * SIZE);

  return {
    delegate,
    async detect(source, area) {
      ctx.fillStyle = 'rgb(114,114,114)';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.drawImage(source, area.x, area.y, area.size, area.size, 0, 0, SIZE, SIZE);
      const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
      const n = SIZE * SIZE;
      for (let i = 0, p = 0; i < n; i++, p += 4) {
        input[i] = data[p] / 255;
        input[i + n] = data[p + 1] / 255;
        input[i + 2 * n] = data[p + 2] / 255;
      }
      const tensor = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]);
      const out = await session.run({ pixel_values: tensor });
      return decode(out, area);
    },
    close: () => session.release(),
  };
}

function decode(out, area) {
  const found = [];
  const logits = out.logits.data;
  const boxes = out.pred_boxes.data; // centre x, centre y, width, height, from 0 to 1
  const [, count, classes] = out.logits.dims;
  for (let i = 0; i < count; i++) {
    const at = (cls) => 1 / (1 + Math.exp(-logits[i * classes + cls]));
    const person = at(PERSON);
    const ball = Math.max(at(BALL), at(FRISBEE));
    const score = Math.max(person, ball);
    if (score < MIN_SCORE) continue;
    const [cx, cy, w, h] = boxes.subarray(i * 4, i * 4 + 4);
    found.push({
      type: person >= ball ? 'person' : 'ball',
      score,
      x: area.x + (cx - w / 2) * area.size,
      y: area.y + (cy - h / 2) * area.size,
      w: w * area.size,
      h: h * area.size,
    });
  }
  return found;
}
