// 在线素材库：登录用户上传的装备素材（侧面图 + 45 度图 + 说明）。
// 说明存在账户数据库里（db.assets），图片存成文件（数据文件旁边的 assets/ 目录，发布不会动它）。
//
//   GET    /api/assets                         → {assets: [...]}            谁都能看
//   GET    /api/assets/:id/side.png            → 图片（quarter 同理）
//   PUT    /api/assets/:id   {name, bone, style, tags, size?, pivot?, thrusters?, side, quarter?}   → {asset}
//          side / quarter 是 data URL（PNG / WebP）。更新时不传图 = 保留原来的；quarter 传 null = 去掉
//   DELETE /api/assets/:id                     → {}
//
// 只收位图：SVG 能带脚本，从自己的域名直接打开就是一个 XSS 口子，所以不收（工作台会先在浏览器里把 SVG 转成 PNG）。
// 和内置图 / 仓库素材同名的素材会把原图顶掉，这只有管理员能传（环境变量 ADMINS）。

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SLOTS, imageSize } from '../scripts/gear-assets.mjs';

export const ASSET_LIMITS = {
  /** 一张图的字节数上限 */
  image: 600 * 1024,
  /** 图片最长边（像素） */
  side: 2048,
  perUser: 300,
};

const ID = /^[a-z][a-z0-9_]{1,39}$/;
const DATA_URL = /^data:image\/(png|webp);base64,([A-Za-z0-9+/=]+)$/;
const TYPES = { png: 'image/png', webp: 'image/webp' };
const VIEWS = ['side', 'quarter'];

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const pair = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n));

/**
 * dir：图片目录（null = 只放内存，测试用）。reserved：只有管理员能用的素材名（内置图和仓库素材的名字）。
 * fail(status, message) 抛出 HTTP 错误；userOf(req) 取当前登录用户
 */
export function createAssets({ db, save, dir, userOf, fail, now, admins = [], reserved = [] }) {
  db.assets ??= {};
  const adminSet = new Set(admins.map((n) => n.toLowerCase()));
  const reservedSet = new Set(reserved);
  const memory = new Map();
  const isAdmin = (u) => adminSet.has(u.name.toLowerCase());
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  const fileOf = (id, view, ext) => join(dir, id, `${view}.${ext}`);
  function writeImage(id, view, ext, buf) {
    if (!dir) return void memory.set(`${id}/${view}`, buf);
    mkdirSync(join(dir, id), { recursive: true });
    for (const e of Object.keys(TYPES)) if (e !== ext) rmSync(fileOf(id, view, e), { force: true });
    writeFileSync(fileOf(id, view, ext), buf);
  }
  function readImage(id, view, ext) {
    if (!dir) return memory.get(`${id}/${view}`) ?? null;
    const f = fileOf(id, view, ext);
    return existsSync(f) ? readFileSync(f) : null;
  }
  function removeImages(id, view) {
    if (!dir) {
      for (const v of view ? [view] : VIEWS) memory.delete(`${id}/${v}`);
      return;
    }
    if (!view) return void rmSync(join(dir, id), { recursive: true, force: true });
    for (const e of Object.keys(TYPES)) rmSync(fileOf(id, view, e), { force: true });
  }

  /** 发给客户端的样子（和 src/data/gearAssets.json 里的一条同构，多了 owner / updated） */
  function publicOf(a) {
    const url = (view) => `/api/assets/${a.id}/${view}.${a.ext[view]}?v=${a.updated}`;
    return {
      id: a.id, name: a.name, bone: a.bone,
      side: url('side'),
      ...(a.ext.quarter ? { quarter: url('quarter') } : {}),
      px: a.px, size: a.size, pivot: a.pivot, style: a.style, author: a.owner, tags: a.tags,
      ...(a.thrusters ? { thrusters: a.thrusters } : {}),
      owner: a.owner, updated: a.updated,
    };
  }

  function decode(view, value, size) {
    const m = DATA_URL.exec(typeof value === 'string' ? value : '');
    if (!m) fail(400, `${view === 'side' ? '侧面图' : '45 度图'}要是 PNG 或 WebP 图片`);
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > ASSET_LIMITS.image) fail(413, `图片太大（${Math.round(buf.length / 1024)} KB），每张最多 ${ASSET_LIMITS.image / 1024} KB：把倍数调低一点`);
    const d = imageSize(buf, m[1]);
    if (!d || !(d.w > 0 && d.h > 0)) fail(400, '图片读不出尺寸，文件可能坏了');
    if (Math.max(d.w, d.h) > ASSET_LIMITS.side) fail(400, `图片最长边不能超过 ${ASSET_LIMITS.side} 像素`);
    if (Math.abs(d.w / d.h - size[0] / size[1]) > 0.02) fail(400, `图片是 ${d.w}×${d.h}，和画布 ${size[0]}×${size[1]} 的比例不一样`);
    return { ext: m[1], buf, px: [d.w, d.h] };
  }

  function put(req, id, body) {
    const u = userOf(req);
    if (!ID.test(id)) fail(400, '素材名要是小写字母开头，只含小写字母、数字、下划线，2~40 个字符');
    const old = db.assets[id];
    if (old && !same(old.owner, u.name) && !isAdmin(u)) fail(403, `「${id}」是 ${old.owner} 的素材，换一个名字`);
    if (reservedSet.has(id) && !isAdmin(u)) fail(403, `「${id}」是内置装备的图的名字，同名素材会替换掉原图，只有管理员能传。换一个名字就能传`);
    if (!old && Object.values(db.assets).filter((a) => same(a.owner, u.name)).length >= ASSET_LIMITS.perUser) fail(400, `每个账户最多 ${ASSET_LIMITS.perUser} 份素材`);

    const slot = SLOTS[body.bone];
    if (!slot) fail(400, `部位不对，只能是 ${Object.keys(SLOTS).join(' / ')}`);
    const size = body.size ?? slot.canvas;
    const pivot = body.pivot ?? slot.pivot;
    if (!pair(size) || size[0] < 4 || size[1] < 4 || size[0] > 400 || size[1] > 400) fail(400, '画布大小要是 [宽, 高]，4~400 游戏像素');
    if (!pair(pivot) || Math.abs(pivot[0]) > 800 || Math.abs(pivot[1]) > 800) fail(400, '挂点要是 [x, y]');
    if (body.thrusters !== undefined && !(Array.isArray(body.thrusters) && body.thrusters.length <= 4 && body.thrusters.every(pair))) fail(400, '喷口要是 [[x, y], ...]，最多 4 个');

    const side = body.side ? decode('side', body.side, size) : null;
    if (!side && !old) fail(400, '缺侧面图');
    const quarter = body.quarter ? decode('quarter', body.quarter, size) : null;
    const px = side?.px ?? old.px;
    // 两张图共用挂点，必须一样大（只换其中一张时和留下的那张比）
    if (Math.abs(px[0] / px[1] - size[0] / size[1]) > 0.02) fail(400, `原来的图是 ${px[0]}×${px[1]}，和新的画布 ${size[0]}×${size[1]} 比例不一样：改了画布要重新传图`);
    const keepQuarter = body.quarter === undefined && old?.ext.quarter && !side;
    if (quarter && (quarter.px[0] !== px[0] || quarter.px[1] !== px[1])) fail(400, `侧面图 ${px[0]}×${px[1]} 和 45 度图 ${quarter.px[0]}×${quarter.px[1]} 不一样大`);

    if (side) writeImage(id, 'side', side.ext, side.buf);
    if (quarter) writeImage(id, 'quarter', quarter.ext, quarter.buf);
    else if (!keepQuarter && old?.ext.quarter) removeImages(id, 'quarter');
    const asset = {
      id,
      name: str(body.name, 40) || id,
      bone: body.bone,
      px, size, pivot,
      style: str(body.style, 20) || '未分类',
      tags: Array.isArray(body.tags) ? body.tags.map((t) => str(t, 24)).filter(Boolean).slice(0, 12) : [],
      ...(body.thrusters?.length ? { thrusters: body.thrusters } : {}),
      owner: old?.owner ?? u.name,
      created: old?.created ?? now(),
      updated: Math.max(now(), (old?.updated ?? 0) + 1),
      ext: { side: side?.ext ?? old.ext.side, ...(quarter ? { quarter: quarter.ext } : keepQuarter ? { quarter: old.ext.quarter } : {}) },
    };
    db.assets[id] = asset;
    save();
    return { asset: publicOf(asset) };
  }

  function remove(req, id) {
    const u = userOf(req);
    const a = db.assets[id];
    if (!a) fail(404, '没有这个素材');
    if (!same(a.owner, u.name) && !isAdmin(u)) fail(403, '只能删除自己的素材');
    delete db.assets[id];
    removeImages(id);
    save();
    return {};
  }

  const list = () => ({ assets: Object.values(db.assets).sort((a, b) => b.updated - a.updated).map(publicOf) });

  const imageRoute = /^\/api\/assets\/([a-z][a-z0-9_]{1,39})\/(side|quarter)\.(png|webp)$/;
  const itemRoute = /^\/api\/assets\/([^/]{1,64})$/;

  /** 图片请求：是的话返回 { type, body }（没有这张图 body = null），不是返回 undefined */
  function image(method, path) {
    const m = imageRoute.exec(path);
    if (!m || method !== 'GET') return undefined;
    const a = db.assets[m[1]];
    const body = a && a.ext[m[2]] === m[3] ? readImage(m[1], m[2], m[3]) : null;
    return { type: TYPES[m[3]], body };
  }

  /** JSON 接口：处理了返回结果，不归这里管返回 undefined */
  function dispatch(req, path, readBody) {
    if (path === '/api/assets' && req.method === 'GET') return list();
    const m = itemRoute.exec(path);
    if (!m) return undefined;
    if (req.method === 'PUT') return readBody().then((body) => put(req, m[1], body));
    if (req.method === 'DELETE') return remove(req, m[1]);
    return undefined;
  }

  return { image, dispatch, isAdmin };
}

/** 内置图和仓库素材的名字：在线素材用了同名就会把它们顶掉 */
export function reservedNames(root) {
  const out = [];
  try {
    for (const f of readdirSync(join(root, 'public', 'equipment'))) if (f.endsWith('.svg') && !f.endsWith('_q.svg')) out.push(f.slice(0, -4));
  } catch {
    // 打包后的服务器上没有 public/ 也没关系，下面的清单里有
  }
  try {
    for (const a of JSON.parse(readFileSync(join(root, 'src', 'data', 'gearAssets.json'), 'utf8')).assets) out.push(a.id);
  } catch {
    // 没有清单
  }
  return out;
}
