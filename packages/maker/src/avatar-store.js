// Saved avatars, kept in this browser (IndexedDB). Shared by the playground's demo page and maker.
// record = { id, name, created, pack, sources?: { front: Blob, nofront: Blob, recolor?: Blob } }
// Over file:// some browsers give every page its own storage (or none) — serve the folder
// over http (or GitHub Pages) to share avatars between the pages.
window.AvatarStore = (() => {
  'use strict';
  const DB = 'bot-avatar';
  const STORE = 'avatars';
  let dbp = null;
  const open = () =>
    (dbp ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };
  return {
    async list() {
      try {
        const all = await run('readonly', (s) => s.getAll());
        return (all || []).sort((a, b) => (a.created < b.created ? 1 : -1));
      } catch (err) {
        console.warn('bot-avatar: saved avatars unavailable', err);
        return [];
      }
    },
    get: (id) => run('readonly', (s) => s.get(id)),
    put: (rec) => run('readwrite', (s) => s.put(rec)),
    remove: (id) => run('readwrite', (s) => s.delete(id)),
  };
})();
