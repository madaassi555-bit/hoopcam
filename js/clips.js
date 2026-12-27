// Shot clips and finished highlights, kept on this phone (IndexedDB) after the page closes.
const LIMIT = 1.2e9; // bytes; the oldest shot clips go first, then the oldest highlights
let opening = null;

function db() {
  opening ??= new Promise((ok, no) => {
    const req = indexedDB.open('hoopcam-clips', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('clips', { keyPath: 'key' }).createIndex('game', 'game');
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  }).catch((err) => { opening = null; throw err; });
  return opening;
}

async function run(mode, work) {
  const tx = (await db()).transaction('clips', mode);
  const req = work(tx.objectStore('clips'));
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => no(tx.error ?? new Error('storage'));
  });
}

// Everything we have, oldest first, without loading the videos themselves.
async function sizes() {
  const list = [];
  await run('readonly', (store) => {
    store.openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      const { key, game, reel, size } = c.value;
      list.push({ key, game, reel: Boolean(reel), size });
      c.continue();
    };
  });
  return list.sort((a, b) => a.reel - b.reel || a.game - b.game);
}

async function makeRoom(limit, keepGame) {
  const list = await sizes();
  let total = list.reduce((n, c) => n + c.size, 0);
  const old = [];
  for (const c of list) {
    if (total <= limit) break;
    if (c.game === keepGame) continue;
    old.push(c.key);
    total -= c.size;
  }
  if (old.length) await run('readwrite', (store) => { old.forEach((key) => store.delete(key)); });
  return old.length;
}

async function put(record) {
  try { await run('readwrite', (store) => store.put(record)); } catch (err) {
    // Phone storage is full: drop about half of the old clips and try once more.
    const total = (await sizes()).reduce((n, c) => n + c.size, 0);
    if (!await makeRoom(total / 2, record.game)) throw err;
    await run('readwrite', (store) => store.put(record));
  }
}

export const saveClip = (game, event) => put({
  key: `${game}-${event.id}`, game, id: event.id, trail: event.trail, start: event.clip.start,
  blob: event.clip.blob, size: event.clip.blob.size,
});
export const saveReel = (game, blob) => put({ key: `${game}-reel`, game, reel: true, blob, size: blob.size });
export const dropReel = (game) => run('readwrite', (store) => store.delete(`${game}-reel`));
export const dropClip = (game, id) => run('readwrite', (store) => store.delete(`${game}-${id}`));
export const tidy = (keepGame) => makeRoom(LIMIT, keepGame);

// Puts the saved clips back on the events of a saved session. Returns its highlight or null.
export async function loadClips(session) {
  const found = await run('readonly', (store) => store.index('game').getAll(session.id));
  let reel = null;
  for (const c of found) {
    if (c.reel) { reel = c.blob; continue; }
    const event = session.events.find((e) => e.id === c.id);
    if (event) { event.clip = { blob: c.blob, start: c.start }; event.trail = c.trail ?? []; }
  }
  return reel;
}

export async function dropGame(game) {
  const keys = await run('readonly', (store) => store.index('game').getAllKeys(game));
  await run('readwrite', (store) => { keys.forEach((key) => store.delete(key)); });
}
