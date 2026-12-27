// Runs the AI model in the background (a worker), so the camera and the fast ball finder
// never have to wait for it. If the phone cannot do that, it runs on the page itself.
//   detect(source, area) -> Promise<[{ type, score, x, y, w, h }]>
// area is a square { x, y, size } in source pixels; boxes come back in source pixels.
const SIZE = 640;

export async function createDetector(model, delegate, onProgress = () => {}) {
  let engine;
  try {
    engine = await inWorker(model, delegate, onProgress);
  } catch (err) {
    console.warn('No background AI, using the page', err);
    const { createModel } = await import('./models.js');
    engine = await createModel(model, delegate, onProgress);
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  return {
    delegate: engine.delegate,
    background: Boolean(engine.background),
    async detect(source, area) {
      ctx.fillStyle = 'rgb(114,114,114)';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.drawImage(source, area.x, area.y, area.size, area.size, 0, 0, SIZE, SIZE);
      const k = area.size / SIZE;
      const found = await engine.detect(engine.background ? await createImageBitmap(canvas) : canvas);
      return found.map((d) => ({ ...d, x: area.x + d.x * k, y: area.y + d.y * k, w: d.w * k, h: d.h * k }));
    },
    close: () => engine.close(),
  };
}

function inWorker(model, delegate, onProgress) {
  if (!globalThis.Worker || !globalThis.OffscreenCanvas) return Promise.reject(new Error('not supported'));
  return new Promise((ready, failed) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url));
    const waiting = new Map();
    let next = 1;
    const stop = (err) => {
      worker.terminate();
      failed(err);
      for (const { reject } of waiting.values()) reject(err);
      waiting.clear();
    };
    worker.onerror = (e) => stop(new Error(e.message || 'worker failed'));
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) onProgress(data.progress);
      else if (data.fatal) stop(new Error(data.fatal));
      else if (data.ready) {
        ready({
          delegate: data.ready,
          background: true,
          detect: (bitmap) => new Promise((resolve, reject) => {
            const id = next++;
            waiting.set(id, { resolve, reject });
            worker.postMessage({ id, bitmap }, [bitmap]);
          }),
          close: () => stop(new Error('closed')),
        });
      } else {
        const job = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.error) job?.reject(new Error(data.error)); else job?.resolve(data.found);
      }
    };
    worker.postMessage({ model, delegate });
  });
}
