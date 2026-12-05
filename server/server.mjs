// Bone Fighter 服务器：一个端口上同时提供
//   - 账户与分享 API（/api/…，见 api.mjs，数据存 server/data/db.json）
//   - 联机中继（WebSocket，见 relay.mjs）
//   - 小模型接口的转发（/api/llm，见 llmProxy.mjs）
//   - 打包后的游戏页面（dist/，先 npm run build；开发时用 vite，它会把 /api 转发过来）
//
// 用法：npm run server   （默认端口 8787，环境变量 PORT / DATA_FILE / ADMINS / LLM_HOSTS 可改）

import { setDefaultResultOrder } from 'node:dns';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createApi } from './api.mjs';
import { reservedNames } from './assets.mjs';
import { DEFAULT_LLM_HOSTS, createLlmProxy } from './llmProxy.mjs';
import { MAX_MESSAGE, attachRelay } from './relay.mjs';

function builtinAdmins() {
  try {
    return JSON.parse(readFileSync(resolve(fileURLToPath(new URL('.', import.meta.url)), '..', 'src', 'data', 'admins.json'), 'utf8')).map(String);
  } catch {
    return [];
  }
}

const here = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 8787);
const dataFile = process.env.DATA_FILE || join(here, 'data', 'db.json');
const dist = resolve(here, '..', 'dist');

const TYPES = {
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

// 管理员：能上传和内置图同名的素材（= 替换内置装备的图）、能删别人的素材、能全服修改内置招式和技能规则。
// 名单在 src/data/admins.json（客户端也读它来决定显示管理员功能）；环境变量 ADMINS（逗号分隔）可以再加人
const admins = [...new Set([...builtinAdmins(), ...(process.env.ADMINS || '').split(',').map((s) => s.trim()).filter(Boolean)])];
const api = createApi({ file: dataFile, admins, reserved: reservedNames(resolve(here, '..')) });

function serveStatic(req, res) {
  let path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(dist, path));
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(existsSync(dist) ? 'Not found' : '还没有打包：先运行 npm run build（开发时请用 npm run dev 打开页面）');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}

// 域名同时有 IPv4 和 IPv6 地址时先用 IPv4：不少云服务器没有 IPv6 出口，Node 默认按解析顺序连，
// 先拿到 IPv6 就直接连不上（curl 会自己换 IPv4 所以是通的）
setDefaultResultOrder('ipv4first');

// 小模型接口的转发（观战模式，见 llmProxy.mjs）：只转到名单里的主机，环境变量 LLM_HOSTS 可以再加
const llmHosts = [...DEFAULT_LLM_HOSTS, ...(process.env.LLM_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean)];
const llmProxy = createLlmProxy({ hosts: llmHosts });

const server = createServer(async (req, res) => {
  if (await llmProxy(req, res)) return;
  if (await api.handle(req, res)) return;
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
  res.writeHead(405).end();
});

attachRelay(new WebSocketServer({ server, maxPayload: MAX_MESSAGE }));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    api.flush();
    process.exit(0);
  });
}

server.listen(port, () => {
  console.log(`Bone Fighter 服务器已启动：http://0.0.0.0:${port}`);
  console.log(`  账户数据：${dataFile}`);
  console.log(`  管理员：${admins.join('、') || '（没有设置 ADMINS：在线素材不能替换内置装备的图）'}`);
  console.log(`  联机中继：ws://<本机 IP>:${port}`);
});
