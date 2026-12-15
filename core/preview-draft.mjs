/** Local-only storage scoped to the preview URL and the exact source fingerprint. */
export function openDraftStore(fingerprint) {
  const key = 'ppt-gen:v1:' + location.pathname + ':' + fingerprint;
  const storage = window.localStorage;
  let database;
  async function open() {
    if (!database) database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('ppt-gen-preview', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => reject(new Error('浏览器无法打开草稿库'));
    });
  }
  function transaction(mode, operation) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction('drafts', mode);
      const request = operation(tx.objectStore('drafts'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  }
  // Open IndexedDB only for large image drafts. The ordinary path remains
  // synchronous, including the first open of previews in offline renderers.
  return {
    read: async () => {
      const saved = storage.getItem(key);
      if (saved !== 'idb') return saved ? JSON.parse(saved) : null;
      await open();
      return transaction('readonly', store => store.get(key));
    },
    write: async draft => {
      const large = storage.getItem(key) === 'idb';
      if (!large) {
        try { storage.setItem(key, JSON.stringify(draft)); return; }
        catch (error) { if (error.name !== 'QuotaExceededError') throw error; }
      }
      await open();
      await transaction('readwrite', store => store.put(draft, key));
      if (!large) storage.setItem(key, 'idb');
    },
    remove: async () => {
      if (storage.getItem(key) === 'idb') {
        await open();
        await transaction('readwrite', store => store.delete(key));
      }
      storage.removeItem(key);
    },
  };
}
