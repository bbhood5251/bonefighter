import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 服务器是纯 JS 模块
import { createApi, listenApi } from '../server/api.mjs';
import { mergeData } from '../src/account/sync';

// 账户与分享服务器：起一个只存内存的实例，用真实 HTTP 请求测。

let base = '';
let close: () => Promise<void>;

beforeAll(async () => {
  ({ url: base, close } = await listenApi(createApi({ file: null })));
});

afterAll(() => close());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

describe('账户', () => {
  it('注册、登录、读写存档', async () => {
    const reg = await call('POST', '/api/register', { name: '阿骨', password: 'secret1' });
    expect(reg.status).toBe(200);
    expect(reg.json.name).toBe('阿骨');

    const me = await call('GET', '/api/me', undefined, reg.json.token);
    expect(me.json).toMatchObject({ name: '阿骨', data: null });

    const put = await call('PUT', '/api/me/data', { data: { 'bf.loadouts': [{ head: 'helm_iron' }, {}] }, base: 0 }, reg.json.token);
    expect(put.status).toBe(200);

    // 另一台设备登录后能拿到同一份存档
    const login = await call('POST', '/api/login', { name: '阿骨', password: 'secret1' });
    expect(login.status).toBe(200);
    expect(login.json.token).not.toBe(reg.json.token);
    const me2 = await call('GET', '/api/me', undefined, login.json.token);
    expect(me2.json.data).toEqual({ 'bf.loadouts': [{ head: 'helm_iron' }, {}] });
    expect(me2.json.updated).toBe(put.json.updated);
  });

  it('用户名不分大小写、不能重复；密码错误被拒', async () => {
    await call('POST', '/api/register', { name: 'Bone', password: 'abcdef' });
    expect((await call('POST', '/api/register', { name: 'bone', password: 'abcdef' })).status).toBe(409);
    expect((await call('POST', '/api/login', { name: 'BONE', password: 'abcdef' })).status).toBe(200);
    expect((await call('POST', '/api/login', { name: 'bone', password: 'wrong!!' })).status).toBe(401);
    expect((await call('POST', '/api/login', { name: 'nobody', password: 'abcdef' })).status).toBe(401);
  });

  it('非法用户名 / 太短的密码 / 没登录', async () => {
    expect((await call('POST', '/api/register', { name: 'a', password: 'abcdef' })).status).toBe(400);
    expect((await call('POST', '/api/register', { name: 'a b', password: 'abcdef' })).status).toBe(400);
    expect((await call('POST', '/api/register', { name: 'okname', password: '123' })).status).toBe(400);
    expect((await call('GET', '/api/me')).status).toBe(401);
    expect((await call('GET', '/api/me', undefined, 'bogus')).status).toBe(401);
  });

  it('退出后令牌失效', async () => {
    const r = await call('POST', '/api/register', { name: 'quitter', password: 'abcdef' });
    await call('POST', '/api/logout', {}, r.json.token);
    expect((await call('GET', '/api/me', undefined, r.json.token)).status).toBe(401);
  });

  it('两台设备同时改：旧版本上传返回 409，带 force 可以覆盖', async () => {
    const { json: a } = await call('POST', '/api/register', { name: 'twodev', password: 'abcdef' });
    const v1 = (await call('PUT', '/api/me/data', { data: { x: 1 }, base: 0 }, a.token)).json.updated;
    const v2 = (await call('PUT', '/api/me/data', { data: { x: 2 }, base: v1 }, a.token)).json.updated;
    expect(v2).toBeGreaterThan(v1);
    expect((await call('PUT', '/api/me/data', { data: { x: 3 }, base: v1 }, a.token)).status).toBe(409);
    expect((await call('PUT', '/api/me/data', { data: { x: 3 }, force: true }, a.token)).status).toBe(200);
  });
});

describe('分享', () => {
  it('生成分享码，任何人都能看，只有自己能删', async () => {
    const { json: owner } = await call('POST', '/api/register', { name: 'sharer', password: 'abcdef' });
    const { json: other } = await call('POST', '/api/register', { name: 'friend', password: 'abcdef' });
    const payload = { item: { id: 'custom_x', name: '测试', slot: 'head', stats: { str: 1, agi: 0, end: 0, wgt: 1 }, tags: [], parts: [] } };

    expect((await call('POST', '/api/shares', { kind: 'item', title: 't', payload })).status).toBe(401);
    expect((await call('POST', '/api/shares', { kind: 'bad', title: 't', payload }, owner.token)).status).toBe(400);

    const made = await call('POST', '/api/shares', { kind: 'item', title: '测试装备', payload }, owner.token);
    expect(made.status).toBe(200);
    const code: string = made.json.code;
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);

    // 不登录也能看；小写也认
    const got = await call('GET', `/api/shares/${code.toLowerCase()}`);
    expect(got.json).toMatchObject({ code, kind: 'item', title: '测试装备', owner: 'sharer', payload, views: 1 });

    const mine = await call('GET', '/api/shares', undefined, owner.token);
    expect(mine.json.shares.map((s: { code: string }) => s.code)).toContain(code);
    expect(mine.json.shares[0].payload).toBeUndefined();

    expect((await call('DELETE', `/api/shares/${code}`, undefined, other.token)).status).toBe(403);
    expect((await call('DELETE', `/api/shares/${code}`, undefined, owner.token)).status).toBe(200);
    expect((await call('GET', `/api/shares/${code}`)).status).toBe(404);
  });
});

describe('存档合并', () => {
  it('自定义装备和招式按 id 合并，本机版本优先；配装用本机的', () => {
    const server = {
      'bf.customItems': [{ id: 'a', v: 1 }, { id: 'b', v: 1 }],
      'bf.customMoves': [{ id: 'cm_1', v: 1 }],
      'bf.loadouts': [{ head: 'x' }, {}],
    };
    const local = {
      'bf.customItems': [{ id: 'b', v: 2 }, { id: 'c', v: 2 }],
      'bf.loadouts': [{ head: 'y' }, {}],
    };
    const m = mergeData(server, local);
    expect(m['bf.customItems']).toEqual([{ id: 'a', v: 1 }, { id: 'b', v: 2 }, { id: 'c', v: 2 }]);
    expect(m['bf.customMoves']).toEqual([{ id: 'cm_1', v: 1 }]);
    expect(m['bf.loadouts']).toEqual([{ head: 'y' }, {}]);
  });
});
