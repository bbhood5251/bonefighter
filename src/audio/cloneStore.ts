import { getSession } from '../account/session';
import { CLIP_KINDS, OWN_RANGE, type Clip, type ClipKind, type OwnVoice } from './clone';

// 玩家自己的声音只存在这台设备的浏览器里（IndexedDB）：不进账户同步、不进分享、联机也不发给对手。
// 存的只有剪出来的三声（每声最长 1 秒），原始录音用完就丢。按账户分开放，同一台电脑换个账户登录用不到别人的声音。

const DB = 'bf-voice';
const STORE = 'voice';
const key = (): string => getSession()?.name.toLowerCase() ?? '';

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB'));
  });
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

const num = (v: unknown, [lo, hi]: readonly [number, number], d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

function okClip(c: Clip | undefined): c is Clip {
  return (
    !!c && [c.pcm, c.at, c.period, c.level].every((a) => a instanceof Float32Array && a.length > 0 && a.every(Number.isFinite)) &&
    c.at.length === c.period.length && c.at.length === c.level.length && c.period.every((p) => p !== 0) && c.f0 > 0 && c.loud > 0
  );
}

/** 存的东西坏了 / 是旧格式就当没有 */
export function sanitizeOwn(raw: unknown): OwnVoice | null {
  const v = raw as Partial<OwnVoice> | null | undefined;
  if (!v || typeof v !== 'object' || typeof v.rev !== 'string' || !v.clips) return null;
  if (!CLIP_KINDS.every((k: ClipKind) => okClip(v.clips![k]))) return null;
  return { rev: v.rev, on: v.on !== false, pitch: num(v.pitch, OWN_RANGE.pitch, 1), size: num(v.size, OWN_RANGE.size, 1), rough: num(v.rough, OWN_RANGE.rough, 0), clips: v.clips };
}

/** 没存过、浏览器不让存（隐私窗口）都返回 null */
export async function loadOwnVoice(): Promise<OwnVoice | null> {
  try {
    return sanitizeOwn(await run<unknown>('readonly', (s) => s.get(key())));
  } catch {
    return null;
  }
}

export async function saveOwnVoice(v: OwnVoice): Promise<void> {
  await run('readwrite', (s) => s.put(v, key()));
}

export async function deleteOwnVoice(): Promise<void> {
  await run('readwrite', (s) => s.delete(key()));
}
