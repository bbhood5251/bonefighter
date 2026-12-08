// 账户与分享 API（纯 Node，无第三方依赖）。数据存一个 JSON 文件。
//
//   POST   /api/register      {name, password}        → {token, name}
//   POST   /api/login         {name, password}        → {token, name}
//   POST   /api/logout                                 → {}
//   GET    /api/me                                     → {name, data, updated}
//   PUT    /api/me/data       {data, base?}            → {updated}   base = 客户端上次同步的版本，冲突时 409
//   GET    /api/shares                                 → {shares: [...我的分享]}
//   POST   /api/shares        {kind, title, payload}   → {code}
//   GET    /api/shares/:code                           → {code, kind, title, owner, payload, created, views}
//   DELETE /api/shares/:code                           → {}
//   /api/assets…                                        在线素材库，见 assets.mjs
//   /api/overrides…                                     内置招式 / 技能规则的全服修改（管理员），见 overrides.mjs
//
// 登录后请求头带 Authorization: Bearer <token>。密码用 scrypt 加盐哈希；令牌只存哈希。

import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { createAssets } from './assets.mjs';
import { createOverrides } from './overrides.mjs';
import { localizeError } from './messages.mjs';

const scrypt = promisify(scryptCb);

export const LIMITS = {
  body: 6 * 1024 * 1024, // 自定义装备里带图片（data URL），给大一点
  data: 5 * 1024 * 1024,
  share: 3 * 1024 * 1024,
  sharesPerUser: 200,
  sessionDays: 90,
};
const NAME_RE = /^[\p{L}\p{N}_]{2,16}$/u;
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const SHARE_KINDS = new Set(['item', 'move', 'kit']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** JSON 文件数据库：启动时读入内存，改动后合并写盘（先写临时文件再改名，避免写一半） */
class Store {
  constructor(file) {
    this.file = file;
    this.timer = null;
    try {
      this.db = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      this.db = {};
    }
    this.db.users ??= {};
    this.db.sessions ??= {};
    this.db.shares ??= {};
  }

  save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => this.flush(), 150);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.db));
    renameSync(tmp, this.file);
  }
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

async function hashPassword(password, salt) {
  return (await scrypt(password, salt, 32)).toString('hex');
}

function newCode(taken) {
  for (;;) {
    const bytes = randomBytes(6);
    const code = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    if (!taken[code]) return code;
  }
}

/** 简单的失败次数限制（按 IP）：10 分钟内最多 10 次登录/注册失败 */
class Throttle {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();
  }
  check(key) {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    this.hits.set(key, list);
    if (list.length >= this.max) throw new HttpError(429, '尝试次数太多，请过几分钟再试');
  }
  fail(key) {
    const list = this.hits.get(key) ?? [];
    list.push(Date.now());
    this.hits.set(key, list);
  }
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > LIMITS.body) throw new HttpError(413, '数据太大');
    chunks.push(c);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, '请求格式不对');
  }
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * 创建 API 处理函数：handle(req, res) 处理了这个请求就返回 true。
 * file 为 null 时只存内存（测试用）。
 */
export function createApi({ file = null, now = () => Date.now(), admins = [], reserved = [] } = {}) {
  const store = new Store(file);
  const db = store.db;
  const loginThrottle = new Throttle(10, 10 * 60 * 1000);

  function userOf(req, required = true) {
    const m = /^Bearer\s+(\S+)$/.exec(req.headers.authorization ?? '');
    const s = m ? db.sessions[sha(m[1])] : null;
    if (s && now() - s.created < LIMITS.sessionDays * 86400e3 && db.users[s.user]) return db.users[s.user];
    if (required) throw new HttpError(401, '请先登录');
    return null;
  }

  function newSession(user) {
    const token = randomBytes(24).toString('base64url');
    db.sessions[sha(token)] = { user: user.name.toLowerCase(), created: now() };
    store.save();
    return { token, name: user.name, admin: assets.isAdmin(user) };
  }

  const routes = {
    'POST /api/register': async (req, body, ip) => {
      loginThrottle.check(ip);
      const name = str(body.name, 32).trim();
      const password = str(body.password, 200);
      if (!NAME_RE.test(name)) throw new HttpError(400, '用户名为 2–16 个字（字母、数字、汉字或下划线）');
      if (password.length < 6) throw new HttpError(400, '密码至少 6 位');
      const key = name.toLowerCase();
      if (db.users[key]) {
        loginThrottle.fail(ip);
        throw new HttpError(409, '这个用户名已经有人用了');
      }
      const salt = randomBytes(16).toString('hex');
      const user = { name, salt, hash: await hashPassword(password, salt), created: now(), data: null, updated: 0 };
      db.users[key] = user;
      return newSession(user);
    },

    'POST /api/login': async (req, body, ip) => {
      loginThrottle.check(ip);
      const user = db.users[str(body.name, 32).trim().toLowerCase()];
      const password = str(body.password, 200);
      // 用户不存在时也算一次哈希，响应时间差不多，免得被用来探测用户名
      const salt = user?.salt ?? 'x'.repeat(32);
      const hash = Buffer.from(await hashPassword(password, salt), 'hex');
      if (!user || !timingSafeEqual(hash, Buffer.from(user.hash, 'hex'))) {
        loginThrottle.fail(ip);
        throw new HttpError(401, '用户名或密码不对');
      }
      return newSession(user);
    },

    'POST /api/logout': async (req) => {
      const m = /^Bearer\s+(\S+)$/.exec(req.headers.authorization ?? '');
      if (m) delete db.sessions[sha(m[1])];
      store.save();
      return {};
    },

    'GET /api/me': async (req) => {
      const u = userOf(req);
      return { name: u.name, data: u.data, updated: u.updated };
    },

    'PUT /api/me/data': async (req, body) => {
      const u = userOf(req);
      if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) throw new HttpError(400, '数据格式不对');
      if (JSON.stringify(body.data).length > LIMITS.data) throw new HttpError(413, '存档太大（自定义装备的图片太多或太大）');
      // 别的设备先改过了：交给客户端决定（拉取后合并或覆盖）
      if (typeof body.base === 'number' && u.updated && body.base !== u.updated && !body.force) {
        throw new HttpError(409, '存档在别的设备上更新过');
      }
      u.data = body.data;
      u.updated = Math.max(now(), u.updated + 1);
      store.save();
      return { updated: u.updated };
    },

    'GET /api/shares': async (req) => {
      const u = userOf(req);
      const mine = Object.values(db.shares)
        .filter((s) => s.owner.toLowerCase() === u.name.toLowerCase())
        .sort((a, b) => b.created - a.created)
        .map(({ payload: _p, ...meta }) => meta);
      return { shares: mine };
    },

    'POST /api/shares': async (req, body) => {
      const u = userOf(req);
      const kind = str(body.kind, 8);
      const title = str(body.title, 40).trim() || '未命名';
      if (!SHARE_KINDS.has(kind)) throw new HttpError(400, '不支持的分享类型');
      if (!body.payload || typeof body.payload !== 'object') throw new HttpError(400, '分享内容为空');
      if (JSON.stringify(body.payload).length > LIMITS.share) throw new HttpError(413, '分享内容太大');
      const count = Object.values(db.shares).filter((s) => s.owner.toLowerCase() === u.name.toLowerCase()).length;
      if (count >= LIMITS.sharesPerUser) throw new HttpError(400, `最多保留 ${LIMITS.sharesPerUser} 个分享，先删掉一些旧的`);
      const code = newCode(db.shares);
      db.shares[code] = { code, kind, title, owner: u.name, payload: body.payload, created: now(), views: 0 };
      store.save();
      return { code };
    },
  };

  const assets = createAssets({
    db,
    save: () => store.save(),
    dir: file ? join(dirname(file), 'assets') : null,
    userOf,
    fail: (status, message) => {
      throw new HttpError(status, message);
    },
    now,
    admins,
    reserved,
  });
  const overrides = createOverrides({
    db,
    save: () => store.save(),
    userOf,
    fail: (status, message) => {
      throw new HttpError(status, message);
    },
    isAdmin: assets.isAdmin,
    now,
  });
  routes['GET /api/me'] = async (req) => {
    const u = userOf(req);
    return { name: u.name, data: u.data, updated: u.updated, admin: assets.isAdmin(u) };
  };

  const shareRoute = /^\/api\/shares\/([A-Za-z0-9]{4,12})$/;

  async function dispatch(req, path, ip) {
    const key = `${req.method} ${path}`;
    if (routes[key]) return routes[key](req, req.method === 'GET' ? {} : await readBody(req), ip);
    const viaAssets = await assets.dispatch(req, path, () => readBody(req));
    if (viaAssets !== undefined) return viaAssets;
    const viaOverrides = await overrides.dispatch(req, path, () => readBody(req));
    if (viaOverrides !== undefined) return viaOverrides;
    const m = shareRoute.exec(path);
    if (m) {
      const code = m[1].toUpperCase();
      const share = db.shares[code];
      if (req.method === 'GET') {
        if (!share) throw new HttpError(404, '找不到这个分享码');
        share.views++;
        store.save();
        return share;
      }
      if (req.method === 'DELETE') {
        const u = userOf(req);
        if (!share) throw new HttpError(404, '找不到这个分享码');
        if (share.owner.toLowerCase() !== u.name.toLowerCase()) throw new HttpError(403, '只能删除自己的分享');
        delete db.shares[code];
        store.save();
        return {};
      }
    }
    throw new HttpError(404, '没有这个接口');
  }

  async function handle(req, res) {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (!path.startsWith('/api/')) return false;
    // 素材图片：二进制，地址里带版本号，可以长期缓存
    const img = assets.image(req.method, path);
    if (img) {
      if (!img.body) res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
      else {
        res.writeHead(200, {
          'content-type': img.type,
          'content-length': img.body.length,
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        });
        res.end(img.body);
      }
      return true;
    }
    const ip = req.socket.remoteAddress ?? '?';
    let status = 200;
    let out;
    try {
      out = await dispatch(req, path, ip);
    } catch (e) {
      status = e instanceof HttpError ? e.status : 500;
      out = { error: localizeError(req, e instanceof HttpError ? e.message : '服务器出错了') };
      if (!(e instanceof HttpError)) console.error(e);
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(out));
    return true;
  }

  return { handle, flush: () => store.flush(), db };
}

/** 只跑 API 的 HTTP 服务器（测试用）：返回 { url, close } */
export async function listenApi(api, port = 0, host = '127.0.0.1') {
  const { createServer } = await import('node:http');
  const server = createServer(async (req, res) => {
    if (!(await api.handle(req, res))) res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(port, host, r));
  return { url: `http://${host}:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}
