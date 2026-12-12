// 小模型接口（第一版照 TypeSafe 的 Jev 做）：判断模型，不是聊天模型。
// 发过去一段「局面」（state，文字或 JSON）和几道有固定选项的题（questions），
// 回来的是每道题各选项的概率，没有文字。所以用它做决策 = 把局面写成文字 + 把「下一步做什么」出成选择题，
// 方案见 docs/plan-ai-decision.md。这个文件只管配置和收发，不知道游戏。
//
// 请求：POST <endpoint>   Authorization: Bearer <key>（有的中转站用 X-API-Key）
//   { "model": "jev-latest", "state": ..., "questions": { "<题号>": { "type": "choice" | "noul" | "score", "instructions": "...", "criteria": ... } } }
// 回答：{ "model": "...", "answers": { "<题号>": { "type": "choice", "choice": "...", "confidence": 0.9, "probabilities": {...} } }, "usage": {...} }

export type JevQuestion =
  /** 选择题：criteria = 选项名 → 说明（最多 255 个） */
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  /** 是非题：回来的是「是」的概率 */
  | { type: 'noul'; instructions: string; criteria?: { true: string; false: string } }
  /** 打分题：criteria = 从低到高的 2~10 档说明 */
  | { type: 'score'; instructions: string; criteria: string[] };

export type JevAnswer =
  | { type: 'choice'; choice: string; confidence?: number; probabilities?: Record<string, number> }
  | { type: 'noul'; noul: number }
  | { type: 'score'; score: number; confidence?: number; probabilities?: Record<string, number>; legend?: Record<string, string> };

export interface JevResult {
  answers: Record<string, JevAnswer>;
  model?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
  /** 这一次问答用了多少毫秒（从发出去到解析完） */
  ms: number;
}

export interface LlmConfig {
  /** 观战里用不用小模型辅助决策（决策模板接上以后才起作用） */
  enabled: boolean;
  /** 完整地址，例如 https://api.typesafe.ai/v1/systemone */
  endpoint: string;
  key: string;
  /** 模型名；地址里已经带了模型的中转站（Comfy Router）可以留空 */
  model: string;
  /** 密钥放在哪个请求头里 */
  auth: 'bearer' | 'x-api-key';
  /** 经本站服务器转发（浏览器直连被跨域拦住时用；密钥会经过你自己的这台服务器，不保存） */
  proxy: boolean;
  /** 一次问答最多等多久（毫秒） */
  timeoutMs: number;
}

export const LLM_PRESETS: Record<string, Pick<LlmConfig, 'endpoint' | 'model' | 'auth'> & { name: string }> = {
  typesafe: { name: 'TypeSafe', endpoint: 'https://api.typesafe.ai/v1/systemone', model: 'jev-latest', auth: 'bearer' },
  teamo: { name: 'TeamoRouter', endpoint: 'https://api.teamorouter.com/v1/systemone', model: 'jev-1.14.0', auth: 'bearer' },
  // 国内的服务器连 .com 会被掐断，要用 .cn
  teamo_cn: { name: 'TeamoRouter（国内 / .cn）', endpoint: 'https://api.teamorouter.cn/v1/systemone', model: 'jev-1.14.0', auth: 'bearer' },
  comfy: { name: 'Comfy Router', endpoint: 'https://api.comfy.org/v2/models/typesafe/jev-1.14.0', model: '', auth: 'x-api-key' },
  demo: { name: '演示（不联网的假模型） / Demo (offline fake model)', endpoint: 'mock://demo', model: '', auth: 'bearer' },
};

/** 假模型的地址：填这个就不联网、不用密钥（ai/llm/advisor.ts 的 MockBackend 按几个关键词答题），用来看整条链路 */
export const MOCK_ENDPOINT = 'mock://demo';

/** 配置齐了、可以拿来辅助决策 */
export function llmReady(c: LlmConfig): boolean {
  return c.enabled && !endpointError(c.endpoint) && (c.endpoint === MOCK_ENDPOINT || !!c.key);
}

export const DEFAULT_LLM: LlmConfig = { enabled: false, ...pick(LLM_PRESETS.typesafe), key: '', proxy: false, timeoutMs: 8000 };

function pick(p: (typeof LLM_PRESETS)[string]): Pick<LlmConfig, 'endpoint' | 'model' | 'auth'> {
  return { endpoint: p.endpoint, model: p.model, auth: p.auth };
}

// 只存在这台设备上：不在账户同步的名单里（account/session.ts 的 DATA_KEYS），密钥不会传到游戏服务器的存档里
const KEY = 'bf.llm';

export function sanitizeLlmConfig(v: unknown): LlmConfig {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const s = (x: unknown, d: string, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : d);
  const t = Number(o.timeoutMs);
  return {
    enabled: o.enabled === true,
    endpoint: s(o.endpoint, DEFAULT_LLM.endpoint, 300),
    key: s(o.key, '', 300),
    model: s(o.model, DEFAULT_LLM.model, 80),
    auth: o.auth === 'x-api-key' ? 'x-api-key' : 'bearer',
    proxy: o.proxy === true,
    timeoutMs: Number.isFinite(t) ? Math.min(60000, Math.max(500, Math.trunc(t))) : DEFAULT_LLM.timeoutMs,
  };
}

export function loadLlmConfig(): LlmConfig {
  try {
    return sanitizeLlmConfig(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_LLM };
  }
}

export function saveLlmConfig(c: LlmConfig): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sanitizeLlmConfig(c)));
  } catch {
    /* 存不了就算了 */
  }
}

/** 地址能不能用：只收 https（本机调试可以 http://localhost） */
export function endpointError(endpoint: string): string | null {
  if (endpoint === MOCK_ENDPOINT) return null;
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return '地址不是一个完整的网址';
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return '地址要用 https';
  return null;
}

export class LlmError extends Error {
  constructor(
    message: string,
    /** HTTP 状态码；0 = 没连上（网络、跨域、超时） */
    readonly status: number,
  ) {
    super(message);
  }
}

/** 这一次请求实际发到哪、带什么头（直连 / 经本站转发）。单独拿出来好测 */
export function buildRequest(cfg: LlmConfig, state: unknown, questions: Record<string, JevQuestion>): { url: string; init: { method: 'POST'; headers: Record<string, string>; body: string } } {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.auth === 'x-api-key') headers['x-api-key'] = cfg.key;
  else headers.authorization = `Bearer ${cfg.key}`;
  const body = JSON.stringify({ ...(cfg.model ? { model: cfg.model } : {}), state, questions });
  if (!cfg.proxy) return { url: cfg.endpoint, init: { method: 'POST', headers, body } };
  // 转发：目标地址放在请求头里，密钥头换个名字（/api 上的 Authorization 是游戏账户的登录令牌）
  const fwd: Record<string, string> = { 'content-type': 'application/json', 'x-llm-target': cfg.endpoint, 'x-llm-auth': cfg.auth, 'x-llm-key': cfg.key };
  return { url: '/api/llm', init: { method: 'POST', headers: fwd, body } };
}

/** 回答里只留认识的题型，数字夹好 */
export function parseAnswers(raw: unknown): Record<string, JevAnswer> {
  const out: Record<string, JevAnswer> = {};
  const answers = (raw as { answers?: unknown } | null)?.answers;
  if (!answers || typeof answers !== 'object') return out;
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
  const probs = (v: unknown): Record<string, number> | undefined => {
    if (!v || typeof v !== 'object') return undefined;
    const p: Record<string, number> = {};
    for (const [k, x] of Object.entries(v)) if (Number.isFinite(Number(x))) p[k] = Number(x);
    return p;
  };
  for (const [id, a0] of Object.entries(answers)) {
    const a = a0 as Record<string, unknown> | null;
    if (!a || typeof a !== 'object') continue;
    if (a.type === 'choice' && typeof a.choice === 'string') out[id] = { type: 'choice', choice: a.choice, confidence: num(a.confidence), probabilities: probs(a.probabilities) };
    // Vercel AI Gateway 把是非题的概率叫 probability
    else if (a.type === 'noul' && num(a.noul ?? a.probability) !== undefined) out[id] = { type: 'noul', noul: num(a.noul ?? a.probability)! };
    else if (a.type === 'score' && num(a.score) !== undefined) out[id] = { type: 'score', score: num(a.score)!, confidence: num(a.confidence), probabilities: probs(a.probabilities) };
  }
  return out;
}

/** 问一次。出错抛 LlmError（消息是给人看的） */
export async function askJev(cfg: LlmConfig, state: unknown, questions: Record<string, JevQuestion>, signal?: AbortSignal): Promise<JevResult> {
  const bad = endpointError(cfg.endpoint);
  if (bad) throw new LlmError(bad, 0);
  if (!cfg.key) throw new LlmError('还没有填密钥', 0);
  const { url, init } = buildRequest(cfg, state, questions);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs);
  signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  const t0 = performance.now();
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: ctl.signal });
  } catch (e) {
    if (ctl.signal.aborted) throw new LlmError(signal?.aborted ? '已取消' : `超时（${cfg.timeoutMs} 毫秒没有回答）`, 0);
    // 浏览器不告诉页面是不是跨域拦的，只能一起说
    throw new LlmError(cfg.proxy ? `连不上本站服务器的转发接口（${(e as Error).message}）` : `连不上（网络不通，或者这个地址不允许浏览器直接访问——可以勾上「经本站服务器转发」再试）`, 0);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 不是 JSON：下面按状态码报 */
  }
  if (!res.ok) {
    const j = json as { error?: unknown; message?: unknown; detail?: unknown } | null;
    const e = j?.error;
    const detail = typeof e === 'string' ? e : ((e as { message?: string } | undefined)?.message ?? (typeof j?.message === 'string' ? j.message : typeof j?.detail === 'string' ? j.detail : text.slice(0, 200)));
    const hint: Record<number, string> = { 401: '密钥不对', 403: '没有权限', 404: '地址不对', 422: '请求格式不对', 400: '请求格式不对', 429: '请求太频繁', 529: '对方服务器忙', 451: '对方不对发请求的那台机器所在的地区开放（换一个服务商，或者换一台别的地区的服务器转发）', 502: '转发的服务器连不上对方' };
    throw new LlmError(`${res.status} ${hint[res.status] ?? ''}${detail ? `：${detail}` : ''}`.trim(), res.status);
  }
  const answers = parseAnswers(json);
  if (!Object.keys(answers).length) throw new LlmError('回答里没有 answers（这个地址可能不是 Jev 接口）', res.status);
  const j = json as { model?: unknown; usage?: JevResult['usage'] };
  return { answers, model: typeof j.model === 'string' ? j.model : undefined, usage: j.usage, ms: Math.round(performance.now() - t0) };
}
