import { ApiError, api } from './api';
import { DATA_CHANGED, DATA_KEYS, type DataKey, getSession, keyFor, noteAdmin, setSession } from './session';

// 存档同步：本地 localStorage 是工作副本（游戏和编辑器照常同步读写），
// 登录后每次改动在后台上传；打开页面时先拉一次服务器上的版本。
// 冲突（两台设备都改过）：按 id 合并自定义装备和招式，配装和站姿以本机为准。

export type SyncData = Partial<Record<DataKey, unknown>>;

interface SyncMeta {
  /** 本机最后一次和服务器一致时，服务器的版本号 */
  updated: number;
  /** 本机有还没上传的改动 */
  dirty: boolean;
}

export type SyncStatus = 'guest' | 'synced' | 'pending' | 'offline' | 'error';
let status: SyncStatus = getSession() ? 'pending' : 'guest';
const listeners = new Set<(s: SyncStatus) => void>();

export function syncStatus(): SyncStatus {
  return status;
}

export function onSyncStatus(fn: (s: SyncStatus) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setStatus(s: SyncStatus): void {
  status = s;
  for (const fn of listeners) fn(s);
}

function readMeta(user: string): SyncMeta {
  try {
    const v = JSON.parse(localStorage.getItem(keyFor(user, 'bf.sync')) ?? 'null');
    if (v && typeof v.updated === 'number') return { updated: v.updated, dirty: !!v.dirty };
  } catch {
    /* 当作没同步过 */
  }
  return { updated: 0, dirty: false };
}

function writeMeta(user: string, m: SyncMeta): void {
  localStorage.setItem(keyFor(user, 'bf.sync'), JSON.stringify(m));
}

/** 读出某个账户（null = 游客）在本机的存档 */
export function collect(user: string | null): SyncData {
  const out: SyncData = {};
  for (const k of DATA_KEYS) {
    const raw = localStorage.getItem(keyFor(user, k));
    if (raw == null) continue;
    try {
      out[k] = JSON.parse(raw);
    } catch {
      /* 坏数据不上传 */
    }
  }
  return out;
}

/** 把存档写进某个账户在本机的键（服务器上没有的项删掉） */
export function applyData(user: string | null, data: SyncData): void {
  for (const k of DATA_KEYS) {
    const key = keyFor(user, k);
    if (data[k] === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(data[k]));
  }
}

export function hasData(d: SyncData | null | undefined): boolean {
  return !!d && DATA_KEYS.some((k) => d[k] !== undefined);
}

/** 按 id 合并两个列表，b 覆盖 a */
function mergeById(a: unknown, b: unknown): unknown {
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as { id?: string }[];
  const map = new Map<string, unknown>();
  for (const x of [...list(a), ...list(b)]) if (x && typeof x.id === 'string') map.set(x.id, x);
  return [...map.values()];
}

/** 背包：两边拿到的都留着，同一件取拿到次数多的那边 */
function mergeOwned(a: unknown, b: unknown): unknown {
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as { id?: string; count?: number }[];
  const map = new Map<string, { id?: string; count?: number }>();
  for (const x of [...list(a), ...list(b)]) {
    if (!x || typeof x.id !== 'string') continue;
    const cur = map.get(x.id);
    if (!cur || (Number(x.count) || 0) >= (Number(cur.count) || 0)) map.set(x.id, x);
  }
  return [...map.values()];
}

export function mergeData(server: SyncData, local: SyncData): SyncData {
  const out: SyncData = {
    ...server,
    ...local,
    'bf.customItems': mergeById(server['bf.customItems'], local['bf.customItems']),
    'bf.customMoves': mergeById(server['bf.customMoves'], local['bf.customMoves']),
  };
  if (server['bf.inventory'] !== undefined || local['bf.inventory'] !== undefined) out['bf.inventory'] = mergeOwned(server['bf.inventory'], local['bf.inventory']);
  return out;
}

interface Me {
  name: string;
  data: SyncData | null;
  updated: number;
  admin?: boolean;
}

/** 上传本机存档。base 不匹配（别的设备改过）时先合并再强制上传 */
async function push(user: string): Promise<void> {
  const meta = readMeta(user);
  try {
    const r = await api<{ updated: number }>('PUT', '/api/me/data', { data: collect(user), base: meta.updated });
    writeMeta(user, { updated: r.updated, dirty: false });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      const me = await api<Me>('GET', '/api/me');
      const merged = mergeData(me.data ?? {}, collect(user));
      applyData(user, merged);
      const r = await api<{ updated: number }>('PUT', '/api/me/data', { data: merged, force: true });
      writeMeta(user, { updated: r.updated, dirty: false });
      return;
    }
    throw e;
  }
}

function fail(e: unknown, user: string): void {
  if (e instanceof ApiError && e.status === 401) {
    // 令牌过期：退回游客，本机缓存的存档留着，下次登录还能上传
    if (getSession()?.name === user) setSession(null);
    setStatus('guest');
  } else setStatus(e instanceof ApiError && e.status === 0 ? 'offline' : 'error');
}

/**
 * 页面启动时调用：有没上传的改动就先传，否则服务器版本更新时拉下来。
 * 返回本机存档是否被服务器的版本替换了。
 */
export async function pull(timeoutMs = 3000): Promise<boolean> {
  const s = getSession();
  if (!s) {
    setStatus('guest');
    return false;
  }
  const user = s.name;
  const meta = readMeta(user);
  try {
    if (meta.dirty) {
      await push(user);
      setStatus('synced');
      return true;
    }
    const me = await api<Me>('GET', '/api/me', undefined, timeoutMs);
    noteAdmin(user, me.admin);
    let changed = false;
    if (me.updated !== meta.updated) {
      if (me.data) applyData(user, me.data);
      writeMeta(user, { updated: me.updated, dirty: false });
      changed = true;
    }
    setStatus('synced');
    return changed;
  } catch (e) {
    fail(e, user);
    return false;
  }
}

let pushTimer = 0;
let pushing: Promise<void> | null = null;

/** 本页改动了存档：标记待上传，稍等一下合并成一次请求 */
function scheduleUpload(): void {
  const s = getSession();
  if (!s) return;
  writeMeta(s.name, { ...readMeta(s.name), dirty: true });
  setStatus('pending');
  clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void flush(), 800);
}

/** 立即上传（退出登录前也用这个） */
export async function flush(): Promise<void> {
  const s = getSession();
  if (!s || !readMeta(s.name).dirty) return;
  clearTimeout(pushTimer);
  if (pushing) await pushing;
  pushing = push(s.name)
    .then(() => setStatus('synced'))
    .catch((e) => fail(e, s.name))
    .finally(() => (pushing = null));
  await pushing;
}

/** 删除某个账户在本机缓存的存档（退出登录时） */
export function forgetLocal(user: string): void {
  for (const k of DATA_KEYS) localStorage.removeItem(keyFor(user, k));
  localStorage.removeItem(keyFor(user, 'bf.sync'));
}

let started = false;
/** 每个页面启动时调用一次：开始监听本地改动 */
export function startSync(): void {
  if (started) return;
  started = true;
  window.addEventListener(DATA_CHANGED, scheduleUpload);
  // 别的标签页（比如编辑器）保存了：它自己会上传，这里只更新状态显示
  window.addEventListener('pagehide', () => void flush());
}
