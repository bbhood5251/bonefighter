// 打包后的静态文件（dist/）：缓存头 + 304 + 预压缩
//
// - /assets/ 下的文件名带内容哈希（vite 打包生成），内容一变名字就变：浏览器和 CDN 缓存一年，不再来问
// - 页面（.html）名字固定：每次都要来问（no-cache），没变就回 304，发布后玩家马上拿到新页面
// - 其他名字固定的文件（装备图、场景图、模板……）：缓存 1 小时。前面的 CDN（EdgeOne）不会把
//   If-None-Match 转回来，每次都是 200 全量下载，所以宁可晚 1 小时看到新图，也不要每次进对战都重下一遍
// - 打包时 scripts/compress-dist.mjs 给文本文件生成了 .br / .gz：浏览器支持就直接发压缩版

import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.md': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';
const HOUR = 'public, max-age=3600';

/** 按路径选缓存策略：带哈希的长期缓存，页面每次确认，其余缓存 1 小时 */
function cacheFor(path, file) {
  if (path.startsWith('/assets/')) return IMMUTABLE;
  if (extname(file) === '.html') return REVALIDATE;
  return HOUR;
}

/** 按 Accept-Encoding 选预压缩文件：优先 br，其次 gzip */
function pickEncoding(file, accept) {
  const a = String(accept ?? '');
  if (/\bbr\b/.test(a) && existsSync(`${file}.br`)) return { enc: 'br', path: `${file}.br` };
  if (/\bgzip\b/.test(a) && existsSync(`${file}.gz`)) return { enc: 'gzip', path: `${file}.gz` };
  return null;
}

/** ETag 里带上编码：同一个文件的压缩版和原版不能共用一个 ETag */
const etagOf = (st, enc) => `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}${enc ? `-${enc}` : ''}"`;

export function createStatic(dist) {
  return function serveStatic(req, res) {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(dist, path));
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': REVALIDATE });
      res.end(existsSync(dist) ? 'Not found' : '还没有打包：先运行 npm run build（开发时请用 npm run dev 打开页面）');
      return;
    }

    const pre = pickEncoding(file, req.headers['accept-encoding']);
    const sent = pre ? pre.path : file;
    const st = statSync(sent);
    const etag = etagOf(st, pre?.enc);
    const headers = {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': cacheFor(path, file),
      etag,
      'last-modified': new Date(st.mtimeMs).toUTCString(),
    };
    // 有压缩版的文件，缓存（含 CDN）要按 Accept-Encoding 分开存
    if (pre || existsSync(`${file}.br`) || existsSync(`${file}.gz`)) headers.vary = 'Accept-Encoding';
    if (pre) headers['content-encoding'] = pre.enc;

    const inm = req.headers['if-none-match'];
    if (inm && inm.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    headers['content-length'] = String(st.size);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(sent).pipe(res);
  };
}
