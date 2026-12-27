// Where the AI libraries and models come from. The Android app has them packed inside
// (android/vendor.sh puts them there), the website downloads them once.
export const packed = globalThis.location?.hostname === 'appassets.androidplatform.net';
const here = `${globalThis.location?.origin}/vendor`;

// Pinned on purpose: MediaPipe 1.0+ sends usage metrics to Google, this one does not.
export const MEDIAPIPE = packed ? `${here}/mediapipe` : 'https://unpkg.com/@mediapipe/tasks-vision@0.10.35';
export const LITE0 = packed ? `${here}/efficientdet_lite0.tflite`
  : 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
export const ORT = packed ? `${here}/ort` : 'https://unpkg.com/onnxruntime-web@1.31.1/dist';
export const YOLO = packed ? `${here}/yolo26n.onnx`
  : 'https://huggingface.co/onnx-community/yolo26n-ONNX/resolve/main/onnx/model_fp16.onnx';
