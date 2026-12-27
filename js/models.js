// The AI models. createModel() gives { delegate, detect(picture), close() } where picture
// is 640x640 and boxes are in its pixels. Works on the page and in a worker.
export async function createModel(model, delegate, onProgress) {
  if (model === 'yolo26n') return (await import('./yolo.js')).createYolo(delegate, onProgress);
  return (await import('./mediapipe.js')).createMediaPipe(delegate, onProgress);
}
