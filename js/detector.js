// Picks the AI model. Every detector has the same interface:
//   { delegate, detect(source, area) -> Promise<[{ type, score, x, y, w, h }]>, close() }
// area is a square { x, y, size } in source pixels, so the app can look at the whole
// picture or zoom in on one part. Boxes come back in source pixels.
export async function createDetector(model, delegate, onProgress) {
  if (model === 'yolo26n') {
    return (await import('./yolo.js')).createYolo(delegate, onProgress);
  }
  return (await import('./mediapipe.js')).createMediaPipe(delegate, onProgress);
}
