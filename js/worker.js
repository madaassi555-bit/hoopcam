// Background thread for the AI. A classic worker on purpose: MediaPipe loads its engine
// with importScripts, which module workers do not have.
let engine;
self.onmessage = async ({ data }) => {
  if (data.model) {
    try {
      const { createModel } = await import('./models.js');
      engine = await createModel(data.model, data.delegate, (progress) => self.postMessage({ progress }));
      self.postMessage({ ready: engine.delegate });
    } catch (err) { self.postMessage({ fatal: String(err?.message ?? err) }); }
    return;
  }
  try {
    const found = await engine.detect(data.bitmap);
    self.postMessage({ id: data.id, found });
  } catch (err) {
    self.postMessage({ id: data.id, error: String(err?.message ?? err) });
  } finally { data.bitmap.close(); }
};
