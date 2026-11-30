import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SLOTS } from '../scripts/gear-assets.mjs';
import { MAX_PART_FRAMES, PACK_FORMAT, checkPack, packImageRefs } from '../scripts/gear-pack-spec.mjs';
import { packItems } from '../src/assets/pack';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { MAX_FRAMES, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { DEFAULT_FPS, frameAt } from '../src/render/rig';

// 动态小零件：部件带几帧循环播的图（火苗、灯、齿轮），以及任何部件都能按状态换图。纯表现。

describe('动图播到第几张', () => {
  it('按时间轮着来：每秒 fps 张，播完回到第一张', () => {
    // 3 张、每秒 10 张：每 6 帧（60 帧 / 秒）换一张
    expect([0, 5, 6, 11, 12, 17, 18].map((t) => frameAt(t, 3, 10))).toEqual([0, 0, 1, 1, 2, 2, 0]);
    expect(frameAt(1000, 1, 10)).toBe(0);
    expect(frameAt(0, 4)).toBe(0);
  });

  it('不写 fps 用默认的；乱写的夹到 1~30；帧号是小数、负数也不出错', () => {
    expect(DEFAULT_FPS).toBe(8);
    expect(frameAt(8, 2)).toBe(1);
    expect(frameAt(59, 2, 0.01)).toBe(0);
    expect(frameAt(60, 2, 0.01)).toBe(1);
    expect(frameAt(2, 2, 999)).toBe(1);
    expect(frameAt(-5, 3, 10)).toBe(0);
    expect(Number.isInteger(frameAt(123.7, 3, 7))).toBe(true);
  });
});

describe('装备数据里的动图', () => {
  const part = { slot: 'head', image: '/equipment/a.svg', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer: 'over' };
  const item = (p) => ({ id: 'custom_t', name: 't', slot: 'head', stats: { str: 1, agi: 0, end: 0, wgt: 1 }, tags: [], parts: [{ ...part, ...p }] });

  it('清洗后留着帧和 fps；帧太多的截掉，fps 夹到 1~30', () => {
    const p = sanitizeItem(item({ frames: ['/equipment/a_a1.svg', '/equipment/a_a2.svg'], fps: 12 })).parts[0];
    expect(p.frames).toEqual(['/equipment/a_a1.svg', '/equipment/a_a2.svg']);
    expect(p.fps).toBe(12);
    const many = sanitizeItem(item({ frames: Array.from({ length: 20 }, (_, i) => `/equipment/a_a${i}.svg`), fps: 500 })).parts[0];
    expect(many.frames).toHaveLength(MAX_FRAMES);
    expect(many.fps).toBe(30);
    const none = sanitizeItem(item({ frames: [], fps: 9 })).parts[0];
    expect(none.frames).toBeUndefined();
    expect(none.fps).toBeUndefined();
    expect(sanitizeItem(item({ frames: 'x' })).parts[0].frames).toBeUndefined();
  });

  it('对方发来的：有一帧是外部地址就整个动图不要，装备本身还在', () => {
    const ok = sanitizeRemoteItems([item({ frames: ['/equipment/a_a1.svg'], fps: 6 })])[0].parts[0];
    expect(ok.frames).toEqual(['/equipment/a_a1.svg']);
    const evil = sanitizeRemoteItems([item({ frames: ['/equipment/a_a1.svg', 'https://evil.example/t.png'], fps: 6 })])[0].parts[0];
    expect(evil.frames).toBeUndefined();
    expect(evil.fps).toBeUndefined();
    expect(evil.image).toBe('/equipment/a.svg');
  });

  it('内置的炎冠带火苗的动图，每一帧的文件都在、画布和原图一样大', () => {
    const crown = BUILTIN_ITEMS.find((it) => it.id === 'crown_flame').parts[0];
    expect(crown.frames.length).toBeGreaterThanOrEqual(2);
    const size = (url) => /width="(\d+)" height="(\d+)"/.exec(fs.readFileSync(`public${url}`, 'utf8')).slice(1, 3);
    for (const url of crown.frames) expect(size(url), url).toEqual(size(crown.image));
  });
});

describe('方案包里的动图和状态图', () => {
  const IMG = { 'a.png': 1, 'a2.png': 1, 'a3.png': 1, 'open.png': 1, 'small.png': 0.5 };
  const sizes = (ref) => (IMG[ref] ? { w: SLOTS.hand_R.canvas[0] * 4 * IMG[ref], h: SLOTS.hand_R.canvas[1] * 4 * IMG[ref], alpha: true } : null);
  const pack = (part) => ({ format: PACK_FORMAT, id: 'lamp', name: '灯', items: [{ slot: 'hands', name: '灯手', stats: { str: 1, wgt: 1 }, tags: [], parts: [{ bone: 'hand_R', side: 'a.png', ...part }] }] });
  const check = (part) => checkPack(pack(part), SLOTS, sizes);
  const asset = (p) => ({ id: p.assetId, name: '', bone: p.bone, side: '/x.png', px: [96, 80], size: p.size, pivot: p.pivot, style: '', tags: [] });

  it('frames：整理出每一帧的素材名；fps 可选', () => {
    const r = check({ frames: ['a2.png', 'a3.png'], fps: 12 });
    expect(r.problems).toEqual([]);
    expect(r.pack.items[0].parts[0]).toMatchObject({ frames: [{ ref: 'a2.png', assetId: 'pk_lamp_hand_a1' }, { ref: 'a3.png', assetId: 'pk_lamp_hand_a2' }], fps: 12 });
    expect(check({ frames: ['a2.png'] }).pack.items[0].parts[0].fps).toBeUndefined();
    expect(packImageRefs(pack({ frames: ['a2.png', 'a3.png'] })).sort()).toEqual(['a.png', 'a2.png', 'a3.png']);
  });

  it('写错的说得出问题：找不到、大小不一样、太多、fps 不对', () => {
    const bad = (part) => check(part).problems.join('\n');
    expect(bad({ frames: ['nope.png'] })).toMatch(/找不到动图的第 2 帧/);
    expect(bad({ frames: ['small.png'] })).toMatch(/要一样大/);
    expect(bad({ frames: Array(MAX_PART_FRAMES + 1).fill('a2.png') })).toMatch(/frames（动图）要写成/);
    expect(bad({ frames: 'a2.png' })).toMatch(/frames（动图）要写成/);
    expect(bad({ frames: ['a2.png'], fps: 99 })).toMatch(/fps/);
    expect(check({ fps: 8 }).warnings.join()).toMatch(/没有 frames/);
  });

  it('手上的部件也能写状态图（出招时换一张）', () => {
    const r = check({ faces: { attack: 'open.png' } });
    expect(r.problems).toEqual([]);
    expect(r.pack.items[0].parts[0].faces).toEqual([{ mood: 'attack', ref: 'open.png', assetId: 'pk_lamp_hand_atk' }]);
  });

  it('变成装备：每一帧的地址都拿得到才挂上动图', () => {
    const p = check({ frames: ['a2.png', 'a3.png'], fps: 12 }).pack;
    const full = packItems(p, asset, undefined, undefined, (part) => part.frames.map((f) => `/api/assets/${f.assetId}/side.png`))[0].parts[0];
    expect(full.frames).toEqual(['/api/assets/pk_lamp_hand_a1/side.png', '/api/assets/pk_lamp_hand_a2/side.png']);
    expect(full.fps).toBe(12);
    expect(packItems(p, asset, undefined, undefined, () => ['/only-one.png'])[0].parts[0].frames).toBeUndefined();
    expect(packItems(p, asset)[0].parts[0].frames).toBeUndefined();
  });
});
