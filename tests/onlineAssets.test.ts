import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 服务器是纯 JS 模块
import { createApi, listenApi } from '../server/api.mjs';
import { autoLayout, chromaKey, dataUrlBytes, exactLayout, fitLayout, suggestId, zoomAt } from '../src/assets/bake';
import { LIBRARY, library, libraryAsset, setOnlineAssets } from '../src/equipment/assets';

// 在线素材库：服务器接口（起一个只存内存的实例，用真实 HTTP 请求测），客户端登记，工作台的摆图计算。

let base = '';
let close: () => Promise<void>;
const tokens: Record<string, string> = {};

/** 只有文件头的 PNG：服务器只读尺寸，够用 */
function png(w: number, h: number, pad = 0): string {
  const b = new Uint8Array(33 + pad);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  b[24] = 8;
  b[25] = 6;
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return `data:image/png;base64,${btoa(s)}`;
}

async function call(method: string, path: string, body?: unknown, user?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${tokens[user]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

beforeAll(async () => {
  ({ url: base, close } = await listenApi(createApi({ file: null, admins: ['Boss'], reserved: ['gauntlet_flame'] })));
  for (const name of ['artist', 'other', 'boss']) {
    const r = await call('POST', '/api/register', { name: name === 'boss' ? 'Boss' : name, password: 'secret1' });
    tokens[name] = r.json.token;
    // 登录结果直接带管理员身份（名单只在服务器上，客户端靠它决定显示不显示管理员功能）
    expect(r.json.admin, name).toBe(name === 'boss');
  }
});

afterAll(() => close());

const glove = { name: '手绘手套', bone: 'hand_R', style: '手绘', tags: ['火', '拳套'], side: png(96, 80), quarter: png(96, 80) };

describe('上传', () => {
  it('要登录；登录后能传，列表里谁都看得到', async () => {
    expect((await call('PUT', '/api/assets/glove_a', glove)).status).toBe(401);
    const put = await call('PUT', '/api/assets/glove_a', glove, 'artist');
    expect(put.status).toBe(200);
    expect(put.json.asset).toMatchObject({
      id: 'glove_a', name: '手绘手套', bone: 'hand_R', px: [96, 80], size: [24, 20], pivot: [4, 10], style: '手绘', tags: ['火', '拳套'], owner: 'artist', author: 'artist',
    });
    expect(put.json.asset.side).toMatch(/^\/api\/assets\/glove_a\/side\.png\?v=\d+$/);
    expect(put.json.asset.quarter).toMatch(/^\/api\/assets\/glove_a\/quarter\.png\?v=\d+$/);
    const list = await call('GET', '/api/assets');
    expect(list.json.assets.map((a: { id: string }) => a.id)).toContain('glove_a');
  });

  it('图片能取回来：内容一样、类型对、可以长期缓存；没有的 404', async () => {
    const res = await fetch(`${base}/api/assets/glove_a/side.png?v=1`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await res.arrayBuffer()).byteLength).toBe(33);
    expect((await fetch(`${base}/api/assets/nope/side.png`)).status).toBe(404);
    expect((await fetch(`${base}/api/assets/glove_a/side.webp`)).status).toBe(404);
  });

  it('不合格的不收：名字、部位、比例、两张图不一样大、不是 PNG / WebP、太大', async () => {
    const bad = async (id: string, body: unknown) => (await call('PUT', `/api/assets/${id}`, body, 'artist')).status;
    expect(await bad('Bad-Name', glove)).toBe(400);
    expect(await bad('..%2Fx', glove)).toBe(400);
    expect(await bad('x1', { ...glove, bone: 'tail' })).toBe(400);
    expect(await bad('x1', { ...glove, side: png(100, 100), quarter: undefined })).toBe(400);
    expect(await bad('x1', { ...glove, quarter: png(48, 40) })).toBe(400);
    expect(await bad('x1', { ...glove, side: 'data:image/svg+xml;base64,PHN2Zy8+' })).toBe(400);
    expect(await bad('x1', { ...glove, side: 'https://example.com/a.png' })).toBe(400);
    expect(await bad('x1', { ...glove, side: undefined })).toBe(400);
    expect(await bad('x1', { ...glove, side: png(96, 80, 700 * 1024), quarter: undefined })).toBe(413);
    expect(await bad('x1', { ...glove, side: png(4096, 3413), quarter: undefined })).toBe(400);
    expect((await call('GET', '/api/assets')).json.assets.some((a: { id: string }) => a.id === 'x1')).toBe(false);
  });

  it('自定画布和挂点（武器）', async () => {
    const r = await call('PUT', '/api/assets/big_sword', { name: '大剑', bone: 'weapon', size: [30, 140], pivot: [15, 20], side: png(120, 560) }, 'artist');
    expect(r.status).toBe(200);
    expect(r.json.asset).toMatchObject({ bone: 'weapon', size: [30, 140], pivot: [15, 20], px: [120, 560] });
    expect(r.json.asset.quarter).toBeUndefined();
  });
});

describe('改和删', () => {
  it('只改说明不用重新传图；版本号会涨（图片地址跟着变，缓存失效）', async () => {
    const before = (await call('GET', '/api/assets')).json.assets.find((a: { id: string }) => a.id === 'glove_a');
    const r = await call('PUT', '/api/assets/glove_a', { name: '改名了', bone: 'hand_R', style: '像素' }, 'artist');
    expect(r.status).toBe(200);
    expect(r.json.asset).toMatchObject({ name: '改名了', style: '像素', px: [96, 80] });
    expect(r.json.asset.updated).toBeGreaterThan(before.updated);
    expect(r.json.asset.quarter).toBeTruthy();
    expect(r.json.asset.side).not.toBe(before.side);
  });

  it('quarter 传 null = 去掉 45 度图', async () => {
    await call('PUT', '/api/assets/tmp_q', glove, 'artist');
    const r = await call('PUT', '/api/assets/tmp_q', { ...glove, side: undefined, quarter: null }, 'artist');
    expect(r.json.asset.quarter).toBeUndefined();
    expect((await fetch(`${base}/api/assets/tmp_q/quarter.png`)).status).toBe(404);
  });

  it('别人的素材不能改、不能删；自己能删；管理员都能', async () => {
    expect((await call('PUT', '/api/assets/glove_a', glove, 'other')).status).toBe(403);
    expect((await call('DELETE', '/api/assets/glove_a', undefined, 'other')).status).toBe(403);
    expect((await call('DELETE', '/api/assets/glove_a')).status).toBe(401);
    expect((await call('PUT', '/api/assets/glove_a', { ...glove, name: '管理员改的' }, 'boss')).status).toBe(200);
    // 管理员改了，主人还是原来的人
    expect((await call('GET', '/api/assets')).json.assets.find((a: { id: string }) => a.id === 'glove_a').owner).toBe('artist');
    expect((await call('DELETE', '/api/assets/tmp_q', undefined, 'artist')).status).toBe(200);
    expect((await call('DELETE', '/api/assets/tmp_q', undefined, 'artist')).status).toBe(404);
    expect((await fetch(`${base}/api/assets/tmp_q/side.png`)).status).toBe(404);
    expect((await call('DELETE', '/api/assets/big_sword', undefined, 'boss')).status).toBe(200);
  });

  it('和内置图同名（= 替换内置装备的图）：只有管理员能传', async () => {
    const r = await call('PUT', '/api/assets/gauntlet_flame', glove, 'artist');
    expect(r.status).toBe(403);
    expect(r.json.error).toContain('管理员');
    expect((await call('PUT', '/api/assets/gauntlet_flame', glove, 'boss')).status).toBe(200);
    expect((await call('GET', '/api/me', undefined, 'boss')).json.admin).toBe(true);
    expect((await call('GET', '/api/me', undefined, 'artist')).json.admin).toBe(false);
  });
});

describe('客户端登记在线素材', () => {
  it('服务器给的列表登记后能按名字找到，排在仓库素材前面；同名时在线的优先', async () => {
    const { assets } = (await call('GET', '/api/assets')).json;
    setOnlineAssets(assets);
    expect(libraryAsset('glove_a')).toMatchObject({ source: 'online', owner: 'artist', px: [96, 80] });
    expect(libraryAsset('gauntlet_flame')?.source).toBe('online');
    expect(library().slice(0, assets.length).every((a) => a.source === 'online')).toBe(true);
    expect(library().length).toBe(assets.length + LIBRARY.filter((a) => !assets.some((o: { id: string }) => o.id === a.id)).length);
    setOnlineAssets([]);
    expect(libraryAsset('glove_a')).toBeUndefined();
  });

  it('来路不明的条目不收：图片地址不是本站素材接口、缺字段、部位不对', () => {
    const ok = { id: 'ok_one', name: 'x', bone: 'hand_R', side: '/api/assets/ok_one/side.png?v=3', px: [96, 80], size: [24, 20], pivot: [4, 10], style: 's', tags: [] };
    setOnlineAssets([
      ok,
      { ...ok, id: 'evil_url', side: 'https://example.com/a.png' },
      { ...ok, id: 'evil_path', side: '/api/assets/../me/side.png' },
      { ...ok, id: 'no_px', px: undefined },
      { ...ok, id: 'bad_bone', bone: 'tail' },
      { ...ok, id: 'Bad' },
      { ...ok, id: 'q_evil', quarter: 'javascript:alert(1)' },
      null,
      'x',
    ]);
    expect(library().filter((a) => a.source === 'online').map((a) => a.id)).toEqual(['ok_one', 'q_evil']);
    expect(libraryAsset('q_evil')?.quarter).toBeUndefined();
    setOnlineAssets('nonsense');
    expect(library().filter((a) => a.source === 'online')).toEqual([]);
  });
});

describe('工作台：把图摆到画布上', () => {
  it('照模板导出的图（比例一样）铺满画布；别的图缩到放得进去、居中', () => {
    expect(autoLayout(96, 80, [24, 20])).toEqual(exactLayout(96, [24, 20]));
    expect(exactLayout(96, [24, 20])).toMatchObject({ x: 12, y: 10, scale: 0.25 });
    const l = autoLayout(1024, 1024, [24, 20]);
    expect(l).toEqual(fitLayout(1024, 1024, [24, 20]));
    expect(l.scale * 1024).toBeCloseTo(20);
    expect([l.x, l.y]).toEqual([12, 10]);
  });

  it('滚轮缩放：鼠标指着的那一点不动', () => {
    const l = fitLayout(100, 100, [24, 20]);
    const z = zoomAt(l, 5, 5, 2);
    expect(z.scale).toBeCloseTo(l.scale * 2);
    // 画布上 (5,5) 对应图上的同一个点
    const srcBefore = [(5 - l.x) / l.scale, (5 - l.y) / l.scale];
    const srcAfter = [(5 - z.x) / z.scale, (5 - z.y) / z.scale];
    expect(srcAfter[0]).toBeCloseTo(srcBefore[0]);
    expect(srcAfter[1]).toBeCloseTo(srcBefore[1]);
  });

  it('去底色：和四个角颜色接近的变透明，主体留着；本来就透明的图不动', () => {
    const w = 4;
    const data = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) data.set([250, 250, 250, 255], i * 4);
    data.set([200, 30, 30, 255], (1 * w + 1) * 4);
    data.set([240, 244, 248, 255], (2 * w + 2) * 4);
    expect(chromaKey(data, w, w, 30)).toBe(15);
    expect(data[(1 * w + 1) * 4 + 3]).toBe(255);
    expect(data[3]).toBe(0);
    expect(data[(2 * w + 2) * 4 + 3]).toBe(0);
    const clear = new Uint8ClampedArray(w * w * 4);
    clear.set([10, 200, 10, 255], (1 * w + 1) * 4);
    expect(chromaKey(clear, w, w, 30)).toBe(0);
    expect(clear[(1 * w + 1) * 4 + 3]).toBe(255);
  });

  it('素材名建议和体积估算', () => {
    expect(suggestId('Flame Glove v2', 'hand_R', 1)).toBe('flame_glove_v2');
    expect(suggestId('炎纹拳套', 'hand_R', 46655)).toBe('hand_zzz');
    // 开头的数字和下划线去掉（素材名要字母开头）
    expect(suggestId('2024 boots', 'foot_R', 1)).toBe('boots');
    expect(dataUrlBytes(png(96, 80))).toBeGreaterThanOrEqual(32);
    expect(dataUrlBytes(png(96, 80))).toBeLessThanOrEqual(34);
  });
});
