import { LANG, tr } from '../i18n/lang';
import { getSession } from './session';

// 账户服务器接口（npm run server 提供；开发时 vite 把 /api 转发过去）

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const OFFLINE_HINT = tr('连不上账户服务器（需要先运行 npm run server）', "Can't reach the account server (run npm run server first)");

export async function api<T>(method: string, path: string, body?: unknown, timeoutMs = 10000): Promise<T> {
  const s = getSession();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(s ? { authorization: `Bearer ${s.token}` } : {}),
        // 服务器按这个语言回错误信息
        'x-bf-lang': LANG,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(0, OFFLINE_HINT);
  } finally {
    clearTimeout(timer);
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // 开发服务器在后端没启动时返回的不是 JSON
    if (!res.ok) throw new ApiError(0, OFFLINE_HINT);
  }
  if (!res.ok) {
    const msg = (json as { error?: string } | null)?.error;
    throw new ApiError(msg ? res.status : 0, msg ?? OFFLINE_HINT);
  }
  return json as T;
}
