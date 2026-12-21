// Your own HDRIs for the render studio, kept in the app's IndexedDB (they're often too big for localStorage).
const DB = 'aetheris-hdri', STORE = 'hdris';
export const HDRI_TYPES = ['hdr', 'exr', 'jpg', 'jpeg', 'png', 'webp'];
export const HDRI_MAX = 300 * 1024 * 1024;

function open() {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((ok, bad) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => ok(req?.result);
      t.onerror = () => bad(t.error);
      t.onabort = () => bad(t.error || new Error('Storage was full or blocked.'));
    });
  } finally { db.close(); }
}

/** List saved HDRIs without their data: [{ id, name, size, added }]. */
export async function hdriList() {
  const all = (await tx('readonly', (s) => s.getAll())) || [];
  return all.map(({ id, name, size, added }) => ({ id, name, size, added })).sort((a, b) => a.added - b.added);
}
export async function hdriGet(id) { return tx('readonly', (s) => s.get(id)); }
export async function hdriDelete(id) { await tx('readwrite', (s) => s.delete(id)); }
/** Save a File. Checks the type and size first. */
export async function hdriAdd(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!HDRI_TYPES.includes(ext)) throw new Error('Choose a .hdr, .exr, .jpg, .png or .webp panorama.');
  if (file.size > HDRI_MAX) throw new Error('That file is over 300 MB. Try a smaller (2K or 4K) version.');
  const item = { id: 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: file.name, size: file.size, added: Date.now(), blob: file };
  await tx('readwrite', (s) => s.put(item));
  return item;
}
