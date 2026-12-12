import { sanitizeMap, type BrawlMap } from './map';

// 自己做的地图存在浏览器的 IndexedDB 里（图是整张存进去的，localStorage 那 5MB 放不下）。只存在这台设备上；
// 要换设备或给别人，用地图编辑器的「导出」存成一个文件。

const DB = 'bf-brawl-maps';
const STORE = 'maps';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB'));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error('indexedDB'));
      tx.onabort = () => reject(tx.error ?? new Error('indexedDB'));
    });
  } finally {
    db.close();
  }
}

export interface MapInfo {
  id: string;
  name: string;
  layers: number;
  obstacles: number;
}

export async function listMaps(): Promise<MapInfo[]> {
  const all = await run<unknown[]>('readonly', (s) => s.getAll());
  return all.flatMap((raw) => {
    const m = sanitizeMap(raw);
    return m ? [{ id: m.id, name: m.name, layers: m.layers.length, obstacles: m.obstacles.length }] : [];
  });
}

export async function loadMap(id: string): Promise<BrawlMap | null> {
  return sanitizeMap(await run<unknown>('readonly', (s) => s.get(id)));
}

export async function saveMap(m: BrawlMap): Promise<void> {
  await run('readwrite', (s) => s.put(m));
}

export async function deleteMap(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}
