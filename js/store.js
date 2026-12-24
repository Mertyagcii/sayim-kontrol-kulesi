/* Kalıcı depolama: IndexedDB (satır satır anında yazılır). */
window.Store = (function () {
  const DB = 'sayim-kontrol-kulesi';
  let db = null;
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(DB) : null;

  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('lines', { keyPath: 'id' });
        r.result.createObjectStore('log', { keyPath: 'seq' });
        r.result.createObjectStore('kv');
      };
      r.onsuccess = () => { db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  }
  function tx(stores, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(stores, 'readwrite');
      t.oncomplete = () => { if (channel) channel.postMessage('changed'); res(); };
      t.onerror = t.onabort = () => rej(t.error);
      fn(name => t.objectStore(name));
    });
  }
  function read(store, key) {
    return new Promise((res, rej) => {
      const s = db.transaction(store).objectStore(store);
      const r = key === undefined ? s.getAll() : s.get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return {
    open,
    async load() { return { lines: await read('lines'), log: await read('log'), kv: await read('kv', 'state') }; },
    lastLog() {
      return new Promise((res, rej) => {
        const r = db.transaction('log').objectStore('log').openCursor(null, 'prev');
        r.onsuccess = () => res(r.result ? r.result.value : null);
        r.onerror = () => rej(r.error);
      });
    },
    save({ lines = [], logs = [], kv = null }) {
      return tx(['lines', 'log', 'kv'], s => {
        lines.forEach(l => s('lines').put(l));
        logs.forEach(e => s('log').add(e));
        if (kv) s('kv').put(kv, 'state');
      });
    },
    replaceAll({ lines, log, kv }) {
      return tx(['lines', 'log', 'kv'], s => {
        ['lines', 'log', 'kv'].forEach(n => s(n).clear());
        lines.forEach(l => s('lines').put(l));
        log.forEach(e => s('log').put(e));
        s('kv').put(kv, 'state');
      });
    },
    onExternalChange(fn) { if (channel) channel.onmessage = fn; }
  };
})();
