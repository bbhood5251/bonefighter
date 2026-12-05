// 小模型接口的转发：POST /api/llm
//
// 观战模式里玩家可以配自己的小模型接口（src/ai/llm/jev.ts）。有的接口不允许浏览器直接访问（跨域），
// 这时页面把请求发到这里，由服务器原样转过去。目标地址和密钥都在请求头里，服务器不保存、不写日志。
//
//   x-llm-target: 目标地址（必须 https，主机必须在名单里）
//   x-llm-auth:   bearer | x-api-key
//   x-llm-key:    玩家自己的密钥
//
// 只转发到名单里的主机，不然这就成了谁都能借来访问任意地址的跳板。
// 名单：环境变量 LLM_HOSTS（逗号分隔）可以再加，例如自己搭的网关。

import { lookup } from 'node:dns/promises';

export const DEFAULT_LLM_HOSTS = ['api.typesafe.ai', 'api.teamorouter.com', 'api.teamorouter.cn', 'api.comfy.org'];
const MAX_BODY = 256 * 1024;
const TIMEOUT_MS = 30_000;

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

/** 目标地址能不能转：返回 URL，不行返回错误文字 */
export function checkTarget(target, hosts) {
  let u;
  try {
    u = new URL(String(target ?? ''));
  } catch {
    return '目标地址不是一个完整的网址';
  }
  if (u.protocol !== 'https:') return '目标地址要用 https';
  if (u.username || u.password) return '目标地址里不能带用户名密码';
  if (u.port && u.port !== '443') return '目标地址不能带端口';
  if (!hosts.includes(u.hostname.toLowerCase())) return `这台服务器不转发到 ${u.hostname}（在服务器的环境变量 LLM_HOSTS 里加上它）`;
  return u;
}

/** 失败的原因写成一小段（不含密钥）：错误名、底层的错误码（ECONNRESET / ENETUNREACH / ETIMEDOUT…）、Node 版本 */
function why(e) {
  const c = e?.cause;
  const inner = c?.errors?.map((x) => x?.code ?? x?.message).join(',');
  return [e?.name, c?.code ?? c?.name, inner, c?.message ?? e?.message].filter(Boolean).join(' / ');
}

/**
 * 自检：GET /api/llm/check。从这台服务器挨个连名单里的主机（不带密钥，只发一个空请求），
 * 报告域名解析到哪、连不连得上、对方回了什么状态码。用来查「转发 502」到底卡在哪一步。
 */
async function check(allow, fetchImpl) {
  const hosts = await Promise.all(
    allow.map(async (host) => {
      const out = { host };
      try {
        out.dns = (await lookup(host, { all: true })).map((a) => a.address);
      } catch (e) {
        out.dns = `解析失败：${e?.code ?? e?.message}`;
      }
      const t0 = Date.now();
      try {
        const r = await fetchImpl(`https://${host}/`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', redirect: 'manual', signal: AbortSignal.timeout(10_000) });
        out.ok = true;
        out.status = r.status;
        out.body = (await r.text()).slice(0, 160);
      } catch (e) {
        out.ok = false;
        out.error = why(e);
      }
      out.ms = Date.now() - t0;
      return out;
    }),
  );
  // 设了代理的环境变量时 curl 会走代理而 Node 不会，所以「curl 通、转发不通」先看这一项（只报有没有，不报内容）
  const proxyEnv = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'].filter((k) => process.env[k]);
  return { node: process.version, proxyEnv, hosts };
}

/**
 * hosts：允许转发到的主机；fetchImpl：测试时换掉。
 * 返回 handle(req, res)：是 /api/llm 就处理并返回 true。
 */
export function createLlmProxy({ hosts = DEFAULT_LLM_HOSTS, fetchImpl = fetch } = {}) {
  const allow = hosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean);
  return async function handle(req, res) {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/api/llm/check' && req.method === 'GET') return send(res, 200, await check(allow, fetchImpl)), true;
    if (path !== '/api/llm') return false;
    if (req.method !== 'POST') return send(res, 405, { error: '只收 POST' }), true;
    const target = checkTarget(req.headers['x-llm-target'], allow);
    if (typeof target === 'string') return send(res, 400, { error: target }), true;
    const key = String(req.headers['x-llm-key'] ?? '');
    if (!key) return send(res, 400, { error: '没有带密钥' }), true;

    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) return send(res, 413, { error: '请求太大' }), true;
      chunks.push(c);
    }
    const body = Buffer.concat(chunks);
    try {
      JSON.parse(body.toString('utf8'));
    } catch {
      return send(res, 400, { error: '请求体不是 JSON' }), true;
    }

    const headers = { 'content-type': 'application/json' };
    if (req.headers['x-llm-auth'] === 'x-api-key') headers['x-api-key'] = key;
    else headers.authorization = `Bearer ${key}`;
    try {
      // redirect: 'error'：不跟着跳到名单以外的地方去
      const r = await fetchImpl(target.href, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await r.text();
      send(res, r.status, text || '{}');
    } catch (e) {
      // 只记主机和原因，不记密钥和内容
      console.warn(`[llm] 转发到 ${target.hostname} 失败：${why(e)}`);
      send(res, 502, { error: `转发失败：${e?.name === 'TimeoutError' ? '对方没有在 30 秒内回答' : `连不上 ${target.hostname}（${why(e) || '网络错误'}；Node ${process.version}）。打开本站的 /api/llm/check 可以看这台服务器到各个地址通不通`}` });
    }
    return true;
  };
}
