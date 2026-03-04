/**
 * IndexedDB wrapper for tracking conversations.
 * Record shape: { id, title, discoveredAt (ms), exportedAt (ms|null), apiUpdatedAt (unix sec) }
 *
 * discoveredAt is set when we first see the conversation in a scan.
 * exportedAt is set (and updated) each time we successfully export it.
 */
(function () {
  const DB_NAME = "gpt-export";
  const DB_VERSION = 2;
  const STORE = "conversations";
  let _db = null;

  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise((resolve, reject) => {
      // 10 s safety net — if the open is blocked by another tab it would hang forever
      const timeout = setTimeout(() => {
        reject(new Error("IndexedDB open timed out — close other ChatGPT tabs and try again"));
      }, 10_000);

      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id" });
        }
      };

      req.onsuccess = (e) => {
        clearTimeout(timeout);
        _db = e.target.result;
        // If another tab has the DB open at an older version it will get a versionchange
        // event and should close; make sure we don't block future upgrades ourselves.
        _db.onversionchange = () => { _db.close(); _db = null; };
        resolve(_db);
      };

      req.onerror = (e) => { clearTimeout(timeout); reject(e.target.error); };

      // Fires when another tab is blocking our version upgrade — tell the user clearly.
      req.onblocked = () => {
        clearTimeout(timeout);
        reject(new Error("Database upgrade blocked — please close all other ChatGPT tabs and try again"));
      };
    });
  }

  async function get(id) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function put(record) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readwrite").objectStore(STORE).put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function getAll() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function clear() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE, "readwrite").objectStore(STORE).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function loadMap() {
    const all = await getAll();
    const map = new Map();
    for (const rec of all) map.set(rec.id, rec);
    return map;
  }

  /**
   * Save a batch of discovered conversations without overwriting exportedAt.
   * Performs a read-then-write per record to preserve existing export state.
   */
  async function saveDiscovered(items) {
    const db = await open();
    const now = Date.now();
    // Batch in a single transaction for performance
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      let pending = items.length;
      if (pending === 0) { resolve(); return; }

      for (const item of items) {
        const getReq = store.get(item.id);
        getReq.onsuccess = () => {
          const existing = getReq.result;
          store.put({
            id: item.id,
            title: item.title,
            apiUpdatedAt: item.apiUpdatedAt,
            discoveredAt: existing?.discoveredAt || now,
            // Preserve exportedAt — don't clear it if already exported
            exportedAt: existing?.exportedAt || null,
          });
          if (--pending === 0) resolve();
        };
        getReq.onerror = () => reject(getReq.error);
      }

      tx.onerror = () => reject(tx.error);
    });
  }

  async function markExported(id, title, apiUpdatedAt) {
    const existing = await get(id);
    await put({
      id,
      title,
      apiUpdatedAt,
      discoveredAt: existing?.discoveredAt || Date.now(),
      exportedAt: Date.now(),
    });
  }

  async function getUnexported() {
    const all = await getAll();
    return all.filter(r => !r.exportedAt);
  }

  async function getStats() {
    const all = await getAll();
    if (all.length === 0) return { total: 0, exported: 0, pending: 0, lastExportAt: null };
    const exported = all.filter(r => r.exportedAt);
    const lastExportAt = exported.length
      ? Math.max(...exported.map(r => r.exportedAt))
      : null;
    return {
      total: all.length,
      exported: exported.length,
      pending: all.length - exported.length,
      lastExportAt,
    };
  }

  window.__gptExportDB = {
    get, put, getAll, clear,
    loadMap, saveDiscovered, markExported,
    getUnexported, getStats,
  };
  console.log("[GPT-Export DB] IndexedDB module loaded");
})();
