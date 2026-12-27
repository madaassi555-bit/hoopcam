// Connection to the Android app (android/). In a normal browser `app` is null.
// The built-in Android web view has no speech, no downloads and no sharing, so the app does those.
export const app = globalThis.HoopApp ?? null;

const saved = new WeakMap(); // blob -> address in the phone's gallery
const PART = 3 * 256 * 1024; // divisible by 3, so the base64 pieces can be joined

const base64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});

// Puts a video or picture in the phone's gallery. Resolves with its address.
export async function saveToGallery(blob, name) {
  if (saved.has(blob)) return saved.get(blob);
  const type = blob.type.split(';')[0];
  const address = app.saveStart(name, type);
  if (!address) throw new Error('Could not save');
  for (let i = 0; i < blob.size; i += PART) {
    if (!app.savePart(address, await base64(blob.slice(i, i + PART)))) throw new Error('Could not save');
  }
  if (!app.saveEnd(address)) throw new Error('Could not save');
  saved.set(blob, address);
  return address;
}

export async function shareFromGallery(blob, name) {
  app.share(await saveToGallery(blob, name), blob.type.split(';')[0]);
}
