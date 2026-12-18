import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { checkTarget, createLlmProxy, DEFAULT_LLM_HOSTS } from '../server/llmProxy.mjs';
import { buildRequest, endpointError, parseAnswers, sanitizeLlmConfig } from '../src/ai/llm/jev';
import { sanitizeWatch, TEST_QUESTIONS, TEST_STATE } from '../src/ui/watchPanel';

// 小模型接口（Jev）：请求怎么拼、回答怎么读；服务器的转发只去名单里的主机。

const CFG = sanitizeLlmConfig({ endpoint: 'https://api.typesafe.ai/v1/systemone', key: 'ts_test', model: 'jev-latest' });

describe('Jev 客户端', () => {
  it('直连：密钥在 Authorization 里，请求体是 model + state + questions', () => {
    const { url, init } = buildRequest(CFG, TEST_STATE, TEST_QUESTIONS);
    expect(url).toBe('https://api.typesafe.ai/v1/systemone');
    expect(init.headers.authorization).toBe('Bearer ts_test');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('jev-latest');
    expect(body.state).toBe(TEST_STATE);
    expect(body.questions.action.type).toBe('choice');
    expect(Object.keys(body.questions.action.criteria)).toContain('anti_air');
  });

  it('X-API-Key 的中转站、地址里带模型的不发 model', () => {
    const { init } = buildRequest({ ...CFG, auth: 'x-api-key', model: '' }, 's', TEST_QUESTIONS);
    expect(init.headers['x-api-key']).toBe('ts_test');
    expect(init.headers.authorization).toBeUndefined();
    expect('model' in JSON.parse(init.body)).toBe(false);
  });

  it('经本站转发：发到 /api/llm，目标和密钥在 x-llm-* 头里，不占用 Authorization', () => {
    const { url, init } = buildRequest({ ...CFG, proxy: true }, 's', TEST_QUESTIONS);
    expect(url).toBe('/api/llm');
    expect(init.headers['x-llm-target']).toBe(CFG.endpoint);
    expect(init.headers['x-llm-key']).toBe('ts_test');
    expect(init.headers.authorization).toBeUndefined();
  });

  it('读回答：三种题型，别的丢掉', () => {
    const a = parseAnswers({
      answers: {
        route: { type: 'choice', choice: 'billing', confidence: 0.98, probabilities: { billing: 0.98, other: 0.02 } },
        yes: { type: 'noul', noul: 0.97 },
        gw: { type: 'noul', probability: 0.4 },
        urgency: { type: 'score', score: 1.6, confidence: 0.62 },
        junk: { type: 'box', box: {} },
        bad: 'x',
      },
    });
    expect(a.route).toEqual({ type: 'choice', choice: 'billing', confidence: 0.98, probabilities: { billing: 0.98, other: 0.02 } });
    expect(a.yes).toEqual({ type: 'noul', noul: 0.97 });
    expect(a.gw).toEqual({ type: 'noul', noul: 0.4 });
    expect(a.urgency.score).toBe(1.6);
    expect(Object.keys(a)).toEqual(['route', 'yes', 'gw', 'urgency']);
    expect(parseAnswers(null)).toEqual({});
  });

  it('配置：地址只收 https，数值夹好', () => {
    expect(endpointError('https://api.typesafe.ai/v1/systemone')).toBeNull();
    expect(endpointError('http://example.com/x')).toMatch(/https/);
    expect(endpointError('http://localhost:9000/x')).toBeNull();
    expect(endpointError('not a url')).toBeTruthy();
    const c = sanitizeLlmConfig({ timeoutMs: 5, auth: 'weird', enabled: 'yes' });
    expect(c.timeoutMs).toBe(500);
    expect(c.auth).toBe('bearer');
    expect(c.enabled).toBe(false);
    expect(sanitizeWatch({ speed: 1, dmgPct: 99999, wait: 'yes' })).toMatchObject({ speed: 5, dmgPct: 1000, wait: false });
    expect(sanitizeWatch(null)).toMatchObject({ speed: 100, dmgPct: 100, wait: false });
    expect(sanitizeWatch({ wait: true }).wait).toBe(true);
  });
});

describe('服务器转发 /api/llm', () => {
  it('只转到名单里的 https 主机', () => {
    expect(checkTarget('https://api.typesafe.ai/v1/systemone', DEFAULT_LLM_HOSTS)).toBeInstanceOf(URL);
    expect(checkTarget('http://api.typesafe.ai/v1/systemone', DEFAULT_LLM_HOSTS)).toMatch(/https/);
    expect(checkTarget('https://evil.example/v1', DEFAULT_LLM_HOSTS)).toMatch(/不转发/);
    expect(checkTarget('https://api.typesafe.ai:8443/x', DEFAULT_LLM_HOSTS)).toMatch(/端口/);
    expect(checkTarget('https://user:pw@api.typesafe.ai/x', DEFAULT_LLM_HOSTS)).toMatch(/用户名/);
    expect(checkTarget('https://api.typesafe.ai.evil.example/x', DEFAULT_LLM_HOSTS)).toMatch(/不转发/);
    expect(checkTarget(undefined, DEFAULT_LLM_HOSTS)).toMatch(/网址/);
  });

  async function withProxy(fetchImpl, fn) {
    const handle = createLlmProxy({ fetchImpl });
    const server = createServer(async (req, res) => {
      if (!(await handle(req, res))) res.writeHead(404).end();
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      return await fn(`http://127.0.0.1:${server.address().port}`);
    } finally {
      await new Promise((r) => server.close(r));
    }
  }

  it('把请求体和密钥原样转过去，把对方的状态码和回答带回来', async () => {
    const seen = [];
    const fake = async (url, init) => {
      seen.push({ url, headers: init.headers, body: init.body.toString('utf8'), redirect: init.redirect });
      return new Response(JSON.stringify({ answers: { action: { type: 'choice', choice: 'guard' } } }), { status: 200 });
    };
    await withProxy(fake, async (base) => {
      const { init } = buildRequest({ ...CFG, proxy: true }, TEST_STATE, TEST_QUESTIONS);
      const r = await fetch(`${base}/api/llm`, init);
      expect(r.status).toBe(200);
      expect((await r.json()).answers.action.choice).toBe('guard');
      expect(seen[0].url).toBe(CFG.endpoint);
      expect(seen[0].headers.authorization).toBe('Bearer ts_test');
      expect(seen[0].redirect).toBe('error');
      expect(JSON.parse(seen[0].body).state).toBe(TEST_STATE);

      const bad = await fetch(`${base}/api/llm`, { ...init, headers: { ...init.headers, 'x-llm-target': 'https://evil.example/x' } });
      expect(bad.status).toBe(400);
      expect(seen.length).toBe(1);
      const nokey = await fetch(`${base}/api/llm`, { ...init, headers: { ...init.headers, 'x-llm-key': '' } });
      expect(nokey.status).toBe(400);
      expect((await fetch(`${base}/api/other`)).status).toBe(404);
    });
  });

  it('对方报错照样带回来；连不上是 502', async () => {
    await withProxy(async () => new Response(JSON.stringify({ error: 'bad key' }), { status: 401 }), async (base) => {
      const { init } = buildRequest({ ...CFG, proxy: true }, 's', TEST_QUESTIONS);
      expect((await fetch(`${base}/api/llm`, init)).status).toBe(401);
    });
    await withProxy(async () => {
      throw new Error('ECONNREFUSED');
    }, async (base) => {
      const { init } = buildRequest({ ...CFG, proxy: true }, 's', TEST_QUESTIONS);
      expect((await fetch(`${base}/api/llm`, init)).status).toBe(502);
    });
  });
});

describe('转发失败时说得清原因', () => {
  const call = async (handle, method, url, headers = {}, body = '{}') => {
    const out = { status: 0, body: '' };
    const req = Object.assign((async function* () { yield Buffer.from(body); })(), { method, url, headers });
    await handle(req, { writeHead: (s) => (out.status = s), end: (b) => (out.body = b) });
    return { status: out.status, json: JSON.parse(out.body) };
  };

  it('502 里带主机、底层错误码和 Node 版本，不带密钥', async () => {
    const handle = createLlmProxy({ fetchImpl: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENETUNREACH' } }); } });
    const r = await call(handle, 'POST', '/api/llm', { 'x-llm-target': 'https://api.typesafe.ai/v1/systemone', 'x-llm-key': 'secret-key' });
    expect(r.status).toBe(502);
    expect(r.json.error).toContain('api.typesafe.ai');
    expect(r.json.error).toContain('ENETUNREACH');
    expect(r.json.error).not.toContain('secret-key');
  });

  it('GET /api/llm/check 逐个报告名单里的主机通不通', async () => {
    const handle = createLlmProxy({ hosts: ['localhost'], fetchImpl: async () => new Response('{"ok":1}', { status: 404 }) });
    const r = await call(handle, 'GET', '/api/llm/check');
    expect(r.status).toBe(200);
    expect(r.json.node).toBe(process.version);
    expect(r.json.hosts[0]).toMatchObject({ host: 'localhost', ok: true, status: 404 });
  });
});
