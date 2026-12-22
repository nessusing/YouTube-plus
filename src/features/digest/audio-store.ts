// The audio files (F-27-AC8), in IndexedDB: the service worker writes them and
// the report page, on the same origin, reads them.

export interface AudioStore {
  put(id: string, audio: Blob): Promise<void>;
  get(id: string): Promise<Blob | undefined>;
  remove(id: string): Promise<void>;
}

const STORE = 'audio';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('ytpp-digest', 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const r = f(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(r.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? r.error);
    });
  } finally {
    db.close();
  }
}

export const audioStore: AudioStore = {
  put: async (id, audio) => void (await run('readwrite', (s) => s.put(audio, id))),
  get: (id) => run('readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>),
  remove: async (id) => void (await run('readwrite', (s) => s.delete(id))),
};
