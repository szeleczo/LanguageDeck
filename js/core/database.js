import { retiredDecks } from "../config.js";
export { DB };

function isPracticeRow(r) {
  return !retiredDecks.has(r.set_name) && !/^(?:Course ·|Grammar (?:Core|Lab|4) ·|Internal ·)/.test(r.set_name);
}
const DB = (() => {
  const DB_NAME = "languagedeck";
  const DB_VERSION = 3;
  let dbPromise = null;
  const rowCache = new Map();
  function cacheKey(table, deck, setName) {
    return `${table}|${deck || ""}|${setName || ""}`;
  }
  function invalidate(table, deck, setName) {
    const prefix = `${table}|${deck || ""}|`;
    for (const key of Array.from(rowCache.keys())) {
      if (setName === undefined || setName === "__all__") {
        if (key.startsWith(prefix)) rowCache.delete(key);
      } else if (key === cacheKey(table, deck, setName) || key === cacheKey(table, deck, "__all__")) {
        rowCache.delete(key);
      }
    }
  }
  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("word_pairs")) {
          const store = db.createObjectStore("word_pairs", {
            keyPath: "id",
            autoIncrement: true
          });
          store.createIndex("by_deck", "deck", {
            unique: false
          });
          store.createIndex("by_deck_set", ["deck", "set_name"], {
            unique: false
          });
        }
        if (!db.objectStoreNames.contains("sentence_pairs")) {
          const store = db.createObjectStore("sentence_pairs", {
            keyPath: "id",
            autoIncrement: true
          });
          store.createIndex("by_deck", "deck", {
            unique: false
          });
          store.createIndex("by_deck_set", ["deck", "set_name"], {
            unique: false
          });
        }
        if (!db.objectStoreNames.contains("reading_items")) {
          db.createObjectStore("reading_items", {
            keyPath: "key"
          });
        }
        if (!db.objectStoreNames.contains("reading_units")) {
          db.createObjectStore("reading_units", {
            keyPath: "key"
          });
        }
        if (!db.objectStoreNames.contains("reading_patterns")) {
          db.createObjectStore("reading_patterns", {
            keyPath: "key"
          });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  function tx(stores, mode = "readonly") {
    return open().then(db => db.transaction(stores, mode));
  }
  function readAllFromRequest(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }
  function getAll(table, deck, setName) {
    const key = cacheKey(table, deck, setName);
    if (rowCache.has(key)) return Promise.resolve(rowCache.get(key));
    return tx([table]).then(t => {
      const store = t.objectStore(table);
      let req;
      if (setName !== "__all__" && store.indexNames.contains("by_deck_set")) {
        req = store.index("by_deck_set").getAll([deck, setName]);
      } else if (store.indexNames.contains("by_deck")) {
        req = store.index("by_deck").getAll(deck);
      } else {
        req = store.getAll();
      }
      return readAllFromRequest(req).then(rows => {
        let out = rows.filter(isPracticeRow);
        if (!store.indexNames.contains("by_deck")) {
          out = out.filter(row => row.deck === deck);
        }
        if (setName !== "__all__" && !store.indexNames.contains("by_deck_set")) {
          out = out.filter(row => row.set_name === setName);
        }
        out.sort((a, b) => a.id - b.id);
        rowCache.set(key, out);
        return out;
      });
    });
  }
  function bulkInsert(table, rows) {
    if (!rows.length) return Promise.resolve(0);
    const deck = rows[0].deck;
    const setName = rows[0].set_name;
    return tx([table], "readwrite").then(t => {
      const store = t.objectStore(table);
      return new Promise((resolve, reject) => {
        let n = 0;
        t.oncomplete = () => {
          invalidate(table, deck, setName);
          resolve(n);
        };
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
        for (const row of rows) {
          store.add(row);
          n++;
        }
      });
    });
  }
  function update(table, row) {
    return tx([table], "readwrite").then(t => {
      const store = t.objectStore(table);
      return new Promise((resolve, reject) => {
        const r = store.put(row);
        r.onsuccess = () => {
          // Keep existing cached arrays live and consistent.
          for (const [key, arr] of rowCache) {
            if (!key.startsWith(table + "|")) continue;
            const idx = arr.findIndex(x => x.id === row.id);
            if (idx !== -1) arr[idx] = row;
          }
          globalThis.LanguageDeckLiveSync?.markDirty?.("practice-db");
          resolve(true);
        };
        r.onerror = () => reject(r.error);
      });
    });
  }
  function getById(table, id) {
    return tx([table]).then(t => {
      return new Promise((resolve, reject) => {
        const r = t.objectStore(table).get(id);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    });
  }
  function clear(table, deck, setName) {
    return tx([table], "readwrite").then(t => {
      const store = t.objectStore(table);
      return new Promise((resolve, reject) => {
        const req = store.openCursor();
        let n = 0;
        req.onsuccess = e => {
          const cursor = e.target.result;
          if (cursor) {
            const row = cursor.value;
            const matches = isPracticeRow(row) && row.deck === deck && (setName === "__all__" || row.set_name === setName);
            if (matches) {
              cursor.delete();
              n++;
            }
            cursor.continue();
          } else {
            invalidate(table, deck, setName);
            resolve(n);
          }
        };
        req.onerror = () => reject(req.error);
      });
    });
  }
  function deleteWhere(table, predicate) {
    return tx([table], "readwrite").then(t => {
      const store = t.objectStore(table);
      return new Promise((resolve, reject) => {
        const req = store.openCursor();
        let n = 0;
        req.onsuccess = e => {
          const cursor = e.target.result;
          if (!cursor) {
            rowCache.clear();
            resolve(n);
            return;
          }
          if (predicate(cursor.value)) {
            cursor.delete();
            n++;
          }
          cursor.continue();
        };
        req.onerror = () => reject(req.error);
      });
    });
  }
  function getSets(table, deck) {
    return getAll(table, deck, "__all__").then(rows => {
      const counts = new Map();
      for (const r of rows) {
        counts.set(r.set_name, (counts.get(r.set_name) || 0) + 1);
      }
      const arr = [...counts.entries()].map(([set_name, item_count]) => ({
        set_name,
        item_count
      }));
      arr.sort((a, b) => set_nameSort(a.set_name, b.set_name));
      return arr;
    });
  }
  function set_nameSort(a, b) {
    if (a === "__all__") return -1;
    if (b === "__all__") return 1;
    return String(a).localeCompare(String(b));
  }
  function getRecord(table, key) {
    return tx([table]).then(t => new Promise((resolve, reject) => {
      const r = t.objectStore(table).get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error);
    }));
  }
  function putRecord(table, row) {
    return tx([table], "readwrite").then(t => new Promise((resolve, reject) => {
      const r = t.objectStore(table).put(row);
      r.onsuccess = () => {
        globalThis.LanguageDeckLiveSync?.markDirty?.("shared");
        resolve(row);
      };
      r.onerror = () => reject(r.error);
    }));
  }
  function getAllRecords(table) {
    return tx([table]).then(t => readAllFromRequest(t.objectStore(table).getAll()));
  }
  function deleteRecord(table, key) {
    return tx([table], "readwrite").then(t => new Promise((resolve, reject) => {
      const r = t.objectStore(table).delete(key);
      r.onsuccess = () => resolve(true);
      r.onerror = () => reject(r.error);
    }));
  }
  return {
    open,
    getAll,
    bulkInsert,
    update,
    getById,
    clear,
    deleteWhere,
    getSets,
    getRecord,
    putRecord,
    getAllRecords,
    deleteRecord
  };
})();
