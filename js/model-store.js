import { packed } from './sources.js';

// Download the model once and keep it on the phone. Reports progress from 0 to 1.
export async function loadModel(url, onProgress = () => {}) {
  const cache = packed ? null : await globalThis.caches?.open('hoopcam-models').catch(() => null);
  const saved = await cache?.match(url);
  if (saved) return new Uint8Array(await saved.arrayBuffer());

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Model download failed: HTTP ${res.status}`);
  const total = Number(res.headers.get('Content-Length'));
  const chunks = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (total) onProgress(Math.min(size / total, 1));
  }
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
  // A full phone storage must not stop the app from working.
  await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}
