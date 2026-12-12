import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SLOTS } from '../scripts/gear-assets.mjs';
import { KIT_DIR, bundleText, exampleFiles, kitStale, readPack, skeletonPack } from '../scripts/gear-pack.mjs';
import { BODY_IDS, COSMETIC_BONES, FRAME_LIMITS, KNOWN_TAGS, MOOD_SUFFIX, PACK_FORMAT, SLOT_BONES, STANCE_IDS, checkPack, packAssetId, packImageRefs } from '../scripts/gear-pack-spec.mjs';
import { createApi, listenApi } from '../server/api.mjs';
import { equipPack, packFile, packItems, pngAlpha, readPackSource, savePackItems } from '../src/assets/pack';
import { unzip } from '../src/assets/zip';
import { BODIES, FRAME_RANGE } from '../src/data/bodies';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { getCustomItems, itemsArt, loadLoadouts, loadoutSkills, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { STANCES } from '../src/render/stances';
import { TAG_NAMES } from '../src/ui/skillText';

// 装备方案包：格式检查（scripts/gear-pack-spec.mjs）、命令行脚本、网页导入时读文件和生成装备的部分。
// 用 .mjs 写，因为要用 node 的文件接口。

/** 只有文件头的 PNG：够读尺寸和颜色类型 */
function pngHeader(w, h, colorType = 6) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  b[24] = 8;
  b[25] = colorType;
  return b;
}
const pngUrl = (w, h) => `data:image/png;base64,${pngHeader(w, h).toString('base64')}`;

/** 一件手套的方案包，图的尺寸由 sizes 给（文件名 → [w, h, alpha?]） */
const glovePack = (extra = {}, part = {}) => ({
  format: PACK_FORMAT, id: 'test_set', name: '测试套',
  items: [{ slot: 'hands', name: '测试手套', stats: { str: 3, agi: 1, end: 0, wgt: 2 }, tags: ['fist'], parts: [{ bone: 'hand_R', side: 'hand.png', quarter: 'hand_q.png', ...part }], ...extra }],
});
const sizes = (map) => (ref) => (map[ref] ? { w: map[ref][0], h: map[ref][1], alpha: map[ref][2] ?? true } : null);
const GOOD = { 'hand.png': [96, 80], 'hand_q.png': [96, 80] };

class MemStorage {
  map = new Map();
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}
beforeEach(() => {
  globalThis.localStorage = new MemStorage();
});

/** 打一个 zip（deflate = true 时压缩） */
function makeZip(files, deflate = true) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const packed = deflate ? zlib.deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(deflate ? 8 : 0, 8);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    local.push(head, nameBuf, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

describe('体格', () => {
  it('size / girth 可以不写；写了要是范围里的整数，检查过的方案里带着', () => {
    expect(checkPack({ ...glovePack(), size: 120, girth: 85 }, SLOTS, sizes(GOOD))).toMatchObject({ problems: [], pack: { size: 120, girth: 85 } });
    const plain = checkPack(glovePack(), SLOTS, sizes(GOOD)).pack;
    expect('size' in plain || 'girth' in plain).toBe(false);
    for (const extra of [{ size: 200 }, { size: 110.5 }, { girth: 10 }, { girth: '120' }]) {
      expect(checkPack({ ...glovePack(), ...extra }, SLOTS, sizes(GOOD)).problems.join(), JSON.stringify(extra)).toMatch(/体格/);
    }
  });
});

describe('外观部位：发型、身体外观、表情图', () => {
  const HEAD = { 'h.png': [200, 200], 'h_q.png': [200, 200], 'hurt.png': [200, 200], 'win.png': [200, 200], 'small.png': [100, 100], 't.png': [208, 272], 'arm.png': [152, 128] };
  const skinPack = (headExtra = {}, itemExtra = {}) => ({
    format: PACK_FORMAT, id: 'puppet', name: '人偶',
    items: [
      { slot: 'skin', name: '人偶身体', parts: [{ bone: 'head', side: 'h.png', quarter: 'h_q.png', ...headExtra }, { bone: 'torso', side: 't.png' }, { bone: 'upper_arm_R', side: 'arm.png' }], ...itemExtra },
      { slot: 'hair', name: '刺头', parts: [{ bone: 'head', side: 'h.png' }] },
    ],
  });

  it('外观和发型不带属性；外观的部件默认图层是 body；素材名和装备的分开', () => {
    const r = checkPack(skinPack({ faces: { hurt: 'hurt.png', win: 'win.png' } }), SLOTS, sizes(HEAD));
    expect(r.problems).toEqual([]);
    const [skin, hair] = r.pack.items;
    expect(skin).toMatchObject({ id: 'custom_puppet_skin', slot: 'skin', stats: { str: 0, agi: 0, end: 0, wgt: 0 }, tags: [] });
    expect(skin.parts.map((p) => [p.assetId, p.extra.layer])).toEqual([['pk_puppet_s_head', 'body'], ['pk_puppet_s_torso', 'body'], ['pk_puppet_s_upper_arm', 'body']]);
    expect(skin.parts[0].faces).toEqual([{ mood: 'hurt', ref: 'hurt.png', assetId: 'pk_puppet_s_head_hurt' }, { mood: 'win', ref: 'win.png', assetId: 'pk_puppet_s_head_win' }]);
    expect(hair.parts[0]).toMatchObject({ assetId: 'pk_puppet_h_head', extra: {} });
    // 没做装备：七个装备部位都算没做，但不是问题
    expect(r.pack.missing).toEqual(Object.keys(SLOT_BONES));
    expect(r.pack.total).toEqual({ str: 10, agi: 10, end: 10, wgt: 10, mag: 10, tech: 0 });
    expect(r.warnings.join()).not.toMatch(/重量至少给 1/);
    expect(packAssetId('puppet', 'head')).toBe('pk_puppet_head');
    expect(packImageRefs(skinPack({ faces: { hurt: 'hurt.png' } })).sort()).toEqual(['arm.png', 'h.png', 'h_q.png', 'hurt.png', 't.png']);
    // 素材名不超过服务器的 40 个字符
    const long = checkPack({ ...skinPack({ faces: { attack: 'hurt.png' } }), id: 'a'.repeat(24) }, SLOTS, sizes(HEAD));
    for (const p of long.pack.items.flatMap((i) => i.parts)) for (const id of [p.assetId, ...(p.faces ?? []).map((f) => f.assetId)]) expect(id.length, id).toBeLessThanOrEqual(40);
  });

  it('写了属性 / 标签只提醒，不算数', () => {
    const r = checkPack(skinPack({}, { stats: { str: 9, wgt: 30 }, tags: ['fire'] }), SLOTS, sizes(HEAD));
    expect(r.problems).toEqual([]);
    expect(r.warnings.join()).toMatch(/躯体只改样子/);
    expect(r.pack.items[0]).toMatchObject({ stats: { str: 0, wgt: 0 }, tags: [] });
    expect(r.pack.total.wgt).toBe(10);
  });

  it('表情图 / 状态图：表情名要认识、图要找得到、和侧面图一样大', () => {
    const bad = (pack) => checkPack(pack, SLOTS, sizes(HEAD)).problems.join();
    expect(bad(skinPack({ faces: { hurt: 'small.png' } }))).toMatch(/要一样大/);
    expect(bad(skinPack({ faces: { hurt: 'nope.png' } }))).toMatch(/找不到「挨打」的表情图/);
    expect(bad(skinPack({ faces: { angry: 'hurt.png' } }))).toMatch(/不认识/);
    expect(bad(skinPack({ faces: ['hurt.png'] }))).toMatch(/faces 要写成/);
    // 别的部件也能写（状态图）：一样要找得到图
    const onArm = skinPack();
    onArm.items[0].parts[2].faces = { hurt: 'nope.png' };
    expect(bad(onArm)).toMatch(/找不到「挨打」的表情图/);
    // 头上的装备（面具）也能带表情
    const mask = { format: PACK_FORMAT, id: 'mask', name: '面具', items: [{ slot: 'head', name: '面具', stats: { wgt: 1 }, tags: [], parts: [{ bone: 'head', side: 'h.png', quarter: 'h_q.png', faces: { hurt: 'hurt.png' } }] }] };
    expect(checkPack(mask, SLOTS, sizes(HEAD))).toMatchObject({ problems: [], pack: { items: [{ parts: [{ faces: [{ assetId: 'pk_mask_head_hurt' }] }] }] } });
  });

  it('外观用不了的骨骼（后背）报出来', () => {
    const p = skinPack();
    p.items[0].parts.push({ bone: 'back', side: 'h.png' });
    expect(checkPack(p, SLOTS, sizes(HEAD)).problems.join()).toMatch(/不属于这个部位/);
  });

  it('生成装备：表情图的地址带进部件；穿上时不动玩家原来的发型 / 外观', () => {
    const { pack } = checkPack(skinPack({ faces: { hurt: 'hurt.png', win: 'win.png' } }), SLOTS, sizes(HEAD));
    const asset = (p) => ({ id: p.assetId, name: '', bone: p.bone, side: `/api/assets/${p.assetId}/side.png`, px: p.px, size: p.size, pivot: p.pivot, style: '', tags: [] });
    const items = packItems(pack, asset, (p) => Object.fromEntries(p.faces.map((f) => [f.mood, `/api/assets/${f.assetId}/side.png`])));
    expect(items[0].parts[0]).toMatchObject({ slot: 'head', layer: 'body', faces: { hurt: '/api/assets/pk_puppet_s_head_hurt/side.png', win: '/api/assets/pk_puppet_s_head_win/side.png' } });
    expect(items[0].parts[1].faces).toBeUndefined();
    expect(items[0].parts[2]).toMatchObject({ slot: 'upper_arm_R', layer: 'body', symmetric: true });
    expect(packItems(pack, asset)[0].parts[0].faces).toBeUndefined();
    expect(sanitizeRemoteItems(items)[0].parts[0].faces).toEqual(items[0].parts[0].faces);

    savePackItems(items);
    equipPack(pack);
    expect(loadLoadouts()[0]).toEqual({ skin: 'custom_puppet_skin', hair: 'custom_puppet_hair' });
    // 再导入一套只有装备的：发型和外观留着
    const gear = checkPack(glovePack(), SLOTS, sizes(GOOD)).pack;
    equipPack(gear);
    expect(loadLoadouts()[0]).toEqual({ skin: 'custom_puppet_skin', hair: 'custom_puppet_hair', hands: 'custom_test_set_hands' });
  });
});

describe('立绘', () => {
  const withArt = (portrait, extraItems = []) => ({ ...glovePack(), portrait, items: [...glovePack().items, ...extraItems] });
  const IMG = { ...GOOD, 'art.png': [900, 1200], 'wide.png': [1200, 900], 'tiny.png': [300, 400], 't.png': [208, 272], 'h.png': [200, 200] };

  it('要 3:4 的竖图；太小只提醒；检查过的方案里带着素材名', () => {
    const ok = checkPack(withArt('art.png'), SLOTS, sizes(IMG));
    expect(ok.problems).toEqual([]);
    expect(ok.pack.portrait).toEqual({ ref: 'art.png', assetId: 'pk_test_set_art', px: [900, 1200] });
    expect(checkPack(withArt('wide.png'), SLOTS, sizes(IMG)).problems.join()).toMatch(/3:4/);
    expect(checkPack(withArt('nope.png'), SLOTS, sizes(IMG)).problems.join()).toMatch(/找不到立绘/);
    const tiny = checkPack(withArt('tiny.png'), SLOTS, sizes(IMG));
    expect(tiny.problems).toEqual([]);
    expect(tiny.warnings.join()).toMatch(/立绘只有/);
    expect(checkPack(glovePack(), SLOTS, sizes(IMG)).pack.portrait).toBeUndefined();
    expect(packImageRefs(withArt('art.png'))).toContain('art.png');
  });

  it('生成装备：立绘挂在脸上，没有脸挂在躯体上、身体上，再没有挂在第一件上；全身按这个顺序找', () => {
    const asset = (p) => ({ id: p.assetId, name: '', bone: p.bone, side: `/api/assets/${p.assetId}/side.png`, px: p.px, size: p.size, pivot: p.pivot, style: '', tags: [] });
    const URL = '/api/assets/pk_test_set_art/side.webp?v=3';
    const torso = { slot: 'torso', name: '衣服', stats: { wgt: 1 }, tags: [], parts: [{ bone: 'torso', side: 't.png' }] };
    const skin = { slot: 'skin', name: '身体', parts: [{ bone: 'head', side: 'h.png' }] };
    const face = { slot: 'face', name: '脸', parts: [{ bone: 'head', side: 'h.png' }] };
    const art = (items) => packItems(checkPack(withArt('art.png', items), SLOTS, sizes(IMG)).pack, asset, undefined, URL).filter((i) => i.art).map((i) => i.slot);
    expect(art([])).toEqual(['hands']);
    expect(art([torso])).toEqual(['torso']);
    expect(art([torso, skin])).toEqual(['skin']);
    expect(art([torso, skin, face])).toEqual(['face']);
    const items = packItems(checkPack(withArt('art.png', [torso]), SLOTS, sizes(IMG)).pack, asset, undefined, URL);
    expect(itemsArt(items)).toBe(URL);
    expect(itemsArt(items.filter((i) => i.slot !== 'torso'))).toBeUndefined();
    expect(packItems(checkPack(withArt('art.png'), SLOTS, sizes(IMG)).pack, asset).some((i) => i.art)).toBe(false);
    // 存盘、发给对方都留着；地址不合格的对方那边去掉
    expect(sanitizeItem(items[1]).art).toBe(URL);
    expect(sanitizeRemoteItems(items).find((i) => i.slot === 'torso').art).toBe(URL);
    expect(sanitizeRemoteItems([{ ...items[1], art: 'https://evil.example/a.png' }])[0].art).toBeUndefined();
  });

  it('示例方案包带一张立绘', () => {
    const files = exampleFiles();
    expect(JSON.parse(files['pack.json']).portrait).toBe('portrait.svg');
    expect(files['portrait.svg']).toMatch(/width="300" height="400"/);
  });
});

describe('内置的外观和发型', () => {
  it('用到的图（侧面、45 度、表情、立绘）都在 public/equipment 里', () => {
    const cosmetics = BUILTIN_ITEMS.filter((i) => ['skin', 'hair', 'face'].includes(i.slot));
    expect(cosmetics.length).toBeGreaterThanOrEqual(2);
    for (const it of cosmetics) {
      const urls = [...(it.art ? [it.art] : []), ...it.parts.flatMap((p) => [p.image, p.image45, ...Object.values(p.faces ?? {})])];
      for (const u of urls) expect(fs.existsSync(path.join('public', u)), u).toBe(true);
    }
  });
});

describe('格式和游戏数据对得上', () => {
  it('标签、体型、站姿、骨骼都是游戏里有的', () => {
    expect([...KNOWN_TAGS].sort()).toEqual(Object.keys(TAG_NAMES).sort());
    expect(BODY_IDS).toEqual(BODIES.map((b) => b.id));
    expect(FRAME_LIMITS).toEqual({ size: [...FRAME_RANGE.size], girth: [...FRAME_RANGE.girth] });
    expect(STANCE_IDS).toEqual(STANCES.map((s) => s.id));
    for (const bone of Object.values(SLOT_BONES).flat()) expect(SLOTS[bone], bone).toBeTruthy();
  });

  it('方案包的素材名带 pk_ 前缀，不会和内置装备的图撞名', () => {
    expect(packAssetId('crimson_mage', 'upper_arm_R')).toBe('pk_crimson_mage_upper_arm');
    expect(packAssetId('a'.repeat(24), 'upper_arm_R').length).toBeLessThanOrEqual(40);
    const builtin = BUILTIN_ITEMS.flatMap((it) => [...it.parts, ...(it.wield ?? [])]).map((p) => p.image.split('/').pop());
    expect(builtin.filter((n) => n.startsWith('pk_'))).toEqual([]);
  });
});

describe('检查方案包', () => {
  it('合格的包：整理出装备、素材名、全套属性、没做的部位', () => {
    const r = checkPack(glovePack(), SLOTS, sizes(GOOD));
    expect(r.problems).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.pack.items[0]).toMatchObject({ id: 'custom_test_set_hands', slot: 'hands', stats: { str: 3, agi: 1, end: 0, wgt: 2 } });
    expect(r.pack.items[0].parts[0]).toMatchObject({ bone: 'hand_R', assetId: 'pk_test_set_hand', size: [24, 20], pivot: [4, 10], px: [96, 80], custom: false });
    expect(r.pack.total).toEqual({ str: 13, agi: 11, end: 10, wgt: 12, mag: 10, tech: 0 });
    expect(r.pack.missing).toEqual(['head', 'torso', 'back', 'arms', 'legs', 'feet']);
  });

  it('必须改的：格式标记、id、部位、骨骼、属性、图的比例、两张图不一样大、缺图', () => {
    const bad = (pack, map = GOOD) => checkPack(pack, SLOTS, sizes(map)).problems.join('\n');
    expect(bad({ ...glovePack(), format: 'x' })).toMatch(/format/);
    expect(bad({ ...glovePack(), id: 'Bad Id' })).toMatch(/id 要是/);
    expect(bad({ ...glovePack(), body: 'giant' })).toMatch(/体型/);
    expect(bad({ ...glovePack(), stance: 'drunk' })).toMatch(/站姿/);
    expect(bad(glovePack({ slot: 'tail' }))).toMatch(/部位/);
    expect(bad(glovePack({}, { bone: 'foot_R' }))).toMatch(/不属于这个部位/);
    expect(bad(glovePack({ stats: { str: 20, agi: 0.5, end: 0, wgt: 1 } }))).toMatch(/str=20[\s\S]*agi=0.5/);
    expect(bad(glovePack(), { 'hand.png': [100, 100], 'hand_q.png': [100, 100] })).toMatch(/比例不一样/);
    expect(bad(glovePack(), { 'hand.png': [96, 80], 'hand_q.png': [120, 100] })).toMatch(/两张要一样大/);
    expect(bad(glovePack(), { 'hand_q.png': [96, 80] })).toMatch(/找不到侧面图 hand\.png/);
    expect(bad({ ...glovePack(), items: [...glovePack().items, ...glovePack().items] })).toMatch(/一个部位只能有一件/);
    expect(bad({ ...glovePack(), items: [] })).toMatch(/items 是空的/);
  });

  it('提醒：倍数太低、没有 45 度图、没有透明通道、不认识的标签、超重', () => {
    const warn = (pack, map = GOOD) => {
      const r = checkPack(pack, SLOTS, sizes(map));
      expect(r.problems).toEqual([]);
      return r.warnings.join('\n');
    };
    expect(warn(glovePack(), { 'hand.png': [48, 40], 'hand_q.png': [48, 40] })).toMatch(/只有 2\.0 倍/);
    expect(warn(glovePack({}, { quarter: undefined }))).toMatch(/没有 45 度图/);
    expect(warn(glovePack(), { 'hand.png': [96, 80, false], 'hand_q.png': [96, 80] })).toMatch(/没有透明通道/);
    expect(warn(glovePack({ tags: ['sparkle'] }))).toMatch(/sparkle/);
    expect(warn(glovePack({ stats: { str: 0, agi: 0, end: 0, wgt: 14 } }))).not.toMatch(/超过 50/);
  });

  it('自定画布：size / pivot 跟着部件走，比例按它算', () => {
    const r = checkPack({ ...glovePack(), items: [{ slot: 'back', name: '大翅膀', stats: { wgt: 3 }, tags: ['wings'], parts: [{ bone: 'back', side: 'w.png', size: [80, 80], pivot: [60, 22], layer: 'front', offset: [0, 2], hidesHair: true }] }] }, SLOTS, sizes({ 'w.png': [320, 320] }));
    expect(r.problems).toEqual([]);
    expect(r.pack.items[0].parts[0]).toMatchObject({ size: [80, 80], pivot: [60, 22], custom: true, extra: { layer: 'front', offset: [0, 2], hidesHair: true } });
  });
});

describe('命令行脚本', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-pack-'));
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('示例方案包没有问题，七个部位都有，另带发型、躯体和脸', () => {
    for (const [name, text] of Object.entries(exampleFiles())) fs.writeFileSync(path.join(tmp, name), text);
    const r = readPack(tmp);
    expect(r.problems).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.pack.items.map((i) => i.slot)).toEqual([...Object.keys(SLOT_BONES), 'hair', 'skin', 'face']);
    expect(r.pack.missing).toEqual([]);
    const skin = r.pack.items.find((i) => i.slot === 'skin');
    expect(skin.parts.map((p) => p.bone)).toEqual(COSMETIC_BONES.skin.filter((b) => b !== 'head'));
    const face = r.pack.items.find((i) => i.slot === 'face');
    expect(face.parts.map((p) => [p.bone, p.assetId, p.extra.layer])).toEqual([['head', 'pk_example_trainee_f_head', 'body']]);
    expect(face.parts[0].faces.map((f) => f.mood)).toEqual(Object.keys(MOOD_SUFFIX));
  });

  it('文件夹里缺图、图不对会报出来；不读包外面的文件', () => {
    const dir = path.join(tmp, 'broken');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'pack.json'), JSON.stringify(glovePack({}, { side: '../head.svg', quarter: 'hand_q.png' })));
    fs.writeFileSync(path.join(dir, 'hand_q.png'), pngHeader(96, 80));
    expect(readPack(dir).problems.join('\n')).toMatch(/找不到侧面图/);
    expect(readPack(path.join(tmp, 'nope')).problems[0]).toMatch(/不存在/);
  });

  it('新建的骨架：七个部位、十个骨骼', () => {
    const p = skeletonPack('my_set');
    expect(p.items.map((i) => i.slot)).toEqual(Object.keys(SLOT_BONES));
    expect(p.items.flatMap((i) => i.parts).length).toBe(10);
  });

  it('public/gear-pack/（给绘图 agent 的资料）是最新的', () => {
    // 过期了运行：npm run pack kit
    expect(kitStale(KIT_DIR)).toEqual([]);
  });
});

describe('读 zip', () => {
  it('压缩和不压缩的都能读，目录不算文件', async () => {
    for (const deflate of [true, false]) {
      const z = makeZip({ 'set/': '', 'set/pack.json': '{"a":1}', 'set/图.txt': '你好'.repeat(200) }, deflate);
      const files = await unzip(new Uint8Array(z));
      expect([...files.keys()]).toEqual(['set/pack.json', 'set/图.txt']);
      expect(new TextDecoder().decode(files.get('set/图.txt'))).toBe('你好'.repeat(200));
    }
  });

  it('不是 zip 就报错', async () => {
    await expect(unzip(new Uint8Array(Buffer.from('just some text, definitely not an archive')))).rejects.toThrow(/不是 zip/);
  });
});

describe('网页导入：读文件', () => {
  const example = exampleFiles();
  const check = (src) => checkPack(src.raw, SLOTS, (ref) => (packFile(src, ref) ? { w: SLOTS.hand_R.canvas[0], h: SLOTS.hand_R.canvas[1] } : null));

  it('打包好的单文件：图在 files 里', async () => {
    const files = new Map(Object.entries(example).filter(([n]) => n !== 'pack.json').map(([n, t]) => [n, Buffer.from(t)]));
    const text = bundleText(JSON.parse(example['pack.json']), files);
    const src = await readPackSource([{ name: 'example_trainee.gearpack.json', blob: new Blob([text]) }]);
    expect(src.raw.id).toBe('example_trainee');
    expect(src.files.size).toBe(45);
    expect(packFile(src, './hand.svg')).toMatch(/^data:image\/svg\+xml;base64,/);
    // 每张图都找得到（尺寸这里随便给的，只看有没有「找不到」）
    expect(check(src).problems.filter((p) => p.includes('找不到'))).toEqual([]);
  });

  it('zip：包在一层文件夹里也行', async () => {
    const z = makeZip(Object.fromEntries(Object.entries(example).map(([n, t]) => [`trainee/${n}`, t])));
    const src = await readPackSource([{ name: 'trainee.zip', blob: new Blob([z]) }]);
    expect(src.raw.name).toBe('示例·训练服');
    expect(src.files.get('hand_q.svg').type).toBe('image/svg+xml');
    expect(await src.files.get('hand.svg').text()).toBe(example['hand.svg']);
  });

  it('pack.json 和图片一起选（选文件夹时带着文件夹名）', async () => {
    const inputs = Object.entries(example).map(([n, t]) => ({ name: `下载/trainee/${n}`, blob: new Blob([t]) }));
    const src = await readPackSource([...inputs, { name: '下载/trainee/notes.txt', blob: new Blob(['x']) }]);
    expect(src.files.size).toBe(45);
    expect(packFile(src, 'torso.svg')).toBeInstanceOf(Blob);
    expect(packFile(src, 'missing.png')).toBeNull();
  });

  it('不是方案包的文件报清楚的错', async () => {
    await expect(readPackSource([{ name: 'a.png', blob: new Blob(['x']) }])).rejects.toThrow(/没找到 pack\.json/);
    await expect(readPackSource([{ name: 'pack.json', blob: new Blob(['{oops']) }])).rejects.toThrow(/不是合法的 JSON/);
    await expect(readPackSource([{ name: 'items.json', blob: new Blob(['[]']) }])).rejects.toThrow(/不是装备方案包/);
  });

  it('PNG 有没有透明通道', () => {
    expect(pngAlpha(new Uint8Array(pngHeader(8, 8, 6)))).toBe(true);
    expect(pngAlpha(new Uint8Array(pngHeader(8, 8, 2)))).toBe(false);
    expect(pngAlpha(new Uint8Array(pngHeader(8, 8, 3)))).toBeUndefined();
    expect(pngAlpha(new Uint8Array(8))).toBeUndefined();
  });
});

describe('网页导入：上传到在线素材库 → 生成装备 → 穿上', () => {
  let base = '';
  let close;
  let token = '';
  beforeAll(async () => {
    ({ url: base, close } = await listenApi(createApi({ file: null, admins: [], reserved: ['gauntlet_flame'] })));
    const res = await fetch(`${base}/api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'painter', password: 'secret1' }) });
    token = (await res.json()).token;
  });
  afterAll(() => close());

  it('普通账户就能导入：每个部件一份素材，装备只存图片地址，联机时对方收得下', async () => {
    const raw = {
      format: PACK_FORMAT, id: 'ember', name: '余烬', body: 'lithe', stance: 'ninja',
      items: [
        { slot: 'hands', name: '余烬·手套', stats: { str: 1, agi: 1, end: 0, wgt: 1, mag: 4 }, tags: ['fire'], parts: [{ bone: 'hand_R', side: 'hand.png', quarter: 'hand_q.png' }] },
        { slot: 'head', name: '余烬·兜帽', stats: { str: 0, agi: 2, end: 0, wgt: 1, mag: 3 }, tags: ['fire'], parts: [{ bone: 'head', side: 'head.png', hidesHair: true }] },
      ],
    };
    const { problems, pack } = checkPack(raw, SLOTS, sizes({ 'hand.png': [96, 80], 'hand_q.png': [96, 80], 'head.png': [200, 200] }));
    expect(problems).toEqual([]);
    const assets = new Map();
    for (const it of pack.items) {
      for (const part of it.parts) {
        const res = await fetch(`${base}/api/assets/${part.assetId}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ name: it.name, bone: part.bone, style: pack.name, tags: [pack.id], side: pngUrl(...part.px), quarter: part.quarter ? pngUrl(...part.px) : null }),
        });
        expect(res.status, part.assetId).toBe(200);
        assets.set(part.assetId, (await res.json()).asset);
      }
    }
    const items = packItems(pack, (p) => assets.get(p.assetId));
    expect(items.map((i) => i.id)).toEqual(['custom_ember_hands', 'custom_ember_head']);
    const glove = items[0].parts[0];
    expect(glove).toMatchObject({ slot: 'hand_R', pivot: [16, 40], scale: 0.25, symmetric: true, layer: 'over' });
    expect(glove.image).toMatch(/^\/api\/assets\/pk_ember_hand\/side\.png\?v=\d+$/);
    expect(glove.image45).toMatch(/^\/api\/assets\/pk_ember_hand\/quarter\.png\?v=\d+$/);
    expect(items[1].parts[0]).toMatchObject({ slot: 'head', hidesHair: true, rotation: 90 });
    expect(items[1].parts[0].image45).toBeUndefined();
    // 对方收到这套装备：图片地址是本站素材接口的，全部保留
    expect(sanitizeRemoteItems(items).map((i) => i.parts.length)).toEqual([1, 1]);

    savePackItems(items);
    expect(getCustomItems().map((i) => i.id)).toEqual(['custom_ember_hands', 'custom_ember_head']);
    equipPack(pack);
    expect(loadLoadouts()[0]).toEqual({ hands: 'custom_ember_hands', head: 'custom_ember_head' });
    expect(JSON.parse(localStorage.getItem('bf.bodies'))[0]).toBe('lithe');
    expect(JSON.parse(localStorage.getItem('bf.stances'))[0]).toBe('ninja');
    // 两件 fire = 波动
    expect(loadoutSkills(loadLoadouts()[0], 'ninja', 'lithe').report.find((r) => r.rule.id === 'fireball')?.ok).toBe(true);
    // 再导入一次是覆盖，不会多出一份
    savePackItems(items);
    expect(getCustomItems().length).toBe(2);
  });
});
