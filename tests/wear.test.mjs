import { describe, expect, it } from 'vitest';
import { SLOTS } from '../scripts/gear-assets.mjs';
import { PACK_FORMAT, checkPack, packImageRefs } from '../scripts/gear-pack-spec.mjs';
import { packItems } from '../src/assets/pack';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { buildEquipView, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { COSMETIC_SLOTS } from '../src/equipment/types';
import { GEAR_SLOTS } from '../src/logic/gear';
import { REGION_HEIGHT, SLOT_SHORT, hashText, seeded, slotHeight } from '../src/render/wear';

// 部位破坏的画面这一半：碎片从哪儿崩、破损图怎么来、装备数据里的破损图。耐久本身在逻辑层，见 gearBreak.test.ts。

describe('画面用的小东西', () => {
  it('每个部位有简称；碎片崩出来的高度：头最高、腿脚最低', () => {
    for (const s of GEAR_SLOTS) expect(SLOT_SHORT[s]).toHaveLength(1);
    expect(new Set(Object.values(SLOT_SHORT)).size).toBe(GEAR_SLOTS.length);
    expect(slotHeight('head')).toBe(REGION_HEIGHT.high);
    expect(slotHeight('back')).toBe(REGION_HEIGHT.mid);
    expect(slotHeight('feet')).toBe(REGION_HEIGHT.low);
    expect(REGION_HEIGHT.high).toBeGreaterThan(REGION_HEIGHT.mid);
    expect(REGION_HEIGHT.mid).toBeGreaterThan(REGION_HEIGHT.low);
  });
});

describe('确定的随机数', () => {
  it('同一个种子出同一串数，都在 0~1 之间；不同的字符串种子不同', () => {
    const a = seeded(42);
    const b = seeded(42);
    const xs = Array.from({ length: 50 }, () => a());
    expect(xs).toEqual(Array.from({ length: 50 }, () => b()));
    for (const x of xs) expect(x >= 0 && x < 1).toBe(true);
    expect(new Set(xs).size).toBeGreaterThan(40);
    expect(hashText('/equipment/a.svg')).not.toBe(hashText('/equipment/b.svg'));
    expect(hashText('x')).toBe(hashText('x'));
  });
});

describe('装备数据', () => {
  it('整理绘制数据时，装备的部件标上属于哪个部位；外观不标', () => {
    const gear = BUILTIN_ITEMS.filter((it) => !COSMETIC_SLOTS.has(it.slot)).slice(0, 12);
    for (const it of gear) {
      const parts = Object.values(buildEquipView([it])).flatMap((l) => Object.values(l).flat());
      expect(parts.length, it.id).toBeGreaterThan(0);
      for (const p of parts) expect(p.gear, it.id).toBe(it.slot);
    }
    const skin = BUILTIN_ITEMS.find((it) => it.slot === 'skin');
    for (const p of Object.values(buildEquipView([skin])).flatMap((l) => Object.values(l).flat())) expect(p.gear).toBeUndefined();
  });

  it('自己画的破损图 / 崩坏图：清洗后留着；对方发来的外部地址去掉', () => {
    const part = { slot: 'head', image: '/equipment/a.svg', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer: 'over' };
    const item = (p) => ({ id: 'custom_t', name: 't', slot: 'head', stats: { str: 1, agi: 0, end: 0, wgt: 1 }, tags: [], parts: [{ ...part, ...p }] });
    const kept = sanitizeItem(item({ damaged: '/equipment/a_d1.svg', broken: '/equipment/a_d2.svg' })).parts[0];
    expect(kept).toMatchObject({ damaged: '/equipment/a_d1.svg', broken: '/equipment/a_d2.svg' });
    const remote = sanitizeRemoteItems([item({ damaged: 'https://evil.example/x.png', broken: '/equipment/a_d2.svg' })])[0].parts[0];
    expect(remote.damaged).toBeUndefined();
    expect(remote.broken).toBe('/equipment/a_d2.svg');
  });
});

describe('方案包里的破损图', () => {
  const IMG = { 'a.png': 1, 'd1.png': 1, 'd2.png': 1, 'small.png': 0.5 };
  const sizes = (ref) => (IMG[ref] ? { w: SLOTS.hand_R.canvas[0] * 4 * IMG[ref], h: SLOTS.hand_R.canvas[1] * 4 * IMG[ref], alpha: true } : null);
  const pack = (part, slot = 'hands') => ({ format: PACK_FORMAT, id: 'shell', name: '壳', items: [{ slot, name: '壳手', stats: { str: 1, wgt: 1 }, tags: [], parts: [{ bone: slot === 'hands' ? 'hand_R' : 'head', side: 'a.png', ...part }] }] });
  const asset = (p) => ({ id: p.assetId, name: '', bone: p.bone, side: '/x.png', px: [96, 80], size: p.size, pivot: p.pivot, style: '', tags: [] });

  it('damaged / broken：整理出素材名，变成装备时挂上', () => {
    const r = checkPack(pack({ damaged: 'd1.png', broken: 'd2.png' }), SLOTS, sizes);
    expect(r.problems).toEqual([]);
    expect(r.pack.items[0].parts[0].worn).toEqual([{ key: 'damaged', ref: 'd1.png', assetId: 'pk_shell_hand_d1' }, { key: 'broken', ref: 'd2.png', assetId: 'pk_shell_hand_d2' }]);
    expect(packImageRefs(pack({ damaged: 'd1.png', broken: 'd2.png' })).sort()).toEqual(['a.png', 'd1.png', 'd2.png']);
    const part = packItems(r.pack, asset, undefined, undefined, undefined, (p) => Object.fromEntries(p.worn.map((w) => [w.key, `/api/assets/${w.assetId}/side.png`])))[0].parts[0];
    expect(part).toMatchObject({ damaged: '/api/assets/pk_shell_hand_d1/side.png', broken: '/api/assets/pk_shell_hand_d2/side.png' });
    expect(packItems(r.pack, asset)[0].parts[0].damaged).toBeUndefined();
  });

  it('找不到、大小不一样的报问题；外观不能写', () => {
    const bad = (part, slot) => checkPack(pack(part, slot), SLOTS, sizes).problems.join('\n');
    expect(bad({ damaged: 'nope.png' })).toMatch(/找不到破损图/);
    expect(bad({ broken: 'small.png' })).toMatch(/崩坏图是.*要一样大/);
    expect(bad({ broken: 'd2.png' }, 'hair')).toMatch(/只有装备能写/);
  });
});
