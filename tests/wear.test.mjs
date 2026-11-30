import { describe, expect, it } from 'vitest';
import { SLOTS } from '../scripts/gear-assets.mjs';
import { PACK_FORMAT, checkPack, packImageRefs } from '../scripts/gear-pack-spec.mjs';
import { packItems } from '../src/assets/pack';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { buildEquipView, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { COSMETIC_SLOTS } from '../src/equipment/types';
import {
  REGION_HIGH, REGION_LOW, SLOT_WEAR, WEAR_BROKEN, WEAR_DAMAGED, WEAR_SLOTS,
  hashText, hitRegion, newWear, seeded, trackWear, wearMap, wearStage,
} from '../src/render/wear';

// 部位破坏（纯表现）：挨打多了装备一件件裂开、崩掉。这里测不碰画布的那一半：打在哪一段、累计多少算坏、什么时候复原。

const HP = 1000;
const at = (w, frame, hp, hits = [], round = 1) => trackWear(w, { hp, maxHp: HP, round, frame, hits });

describe('打在哪一段', () => {
  it('按离地的高度分：头 / 身上 / 腿脚', () => {
    expect(hitRegion(REGION_HIGH)).toBe('high');
    expect(hitRegion(150)).toBe('high');
    expect(hitRegion(REGION_HIGH - 1)).toBe('mid');
    expect(hitRegion(REGION_LOW)).toBe('mid');
    expect(hitRegion(REGION_LOW - 1)).toBe('low');
    expect(hitRegion(10)).toBe('low');
  });

  it('七个装备部位各归一段，外观部位不在里面', () => {
    expect([...WEAR_SLOTS].sort()).toEqual(['arms', 'back', 'feet', 'hands', 'head', 'legs', 'torso']);
    for (const s of COSMETIC_SLOTS) expect(WEAR_SLOTS).not.toContain(s);
    expect(SLOT_WEAR.head.region).toBe('high');
    expect(SLOT_WEAR.torso.region).toBe('mid');
    expect(SLOT_WEAR.feet.region).toBe('low');
  });
});

describe('坏到哪一步', () => {
  it('这一段累计挨了体力上限的 14% 破损、30% 崩坏（权重 1 的部位）', () => {
    expect(wearStage('torso', HP * WEAR_DAMAGED - 1, HP)).toBe(0);
    expect(wearStage('torso', HP * WEAR_DAMAGED, HP)).toBe(1);
    expect(wearStage('torso', HP * WEAR_BROKEN - 1, HP)).toBe(1);
    expect(wearStage('torso', HP * WEAR_BROKEN, HP)).toBe(2);
  });

  it('同一段里小的、靠后的部位坏得慢：身体先坏，然后手臂、后背、手', () => {
    const order = ['torso', 'arms', 'back', 'hands'];
    for (let i = 1; i < order.length; i++) expect(SLOT_WEAR[order[i]].weight).toBeLessThan(SLOT_WEAR[order[i - 1]].weight);
    expect(wearStage('torso', 300, HP)).toBe(2);
    expect(wearStage('hands', 300, HP)).toBe(1);
  });
});

describe('一帧一帧地记', () => {
  it('掉的血按命中记到各段；坏得更厉害的那一下报出来（只报一次）', () => {
    const w = newWear(HP, 1, 0);
    expect(at(w, 1, HP)).toEqual([]);
    expect(at(w, 2, HP - 100, [{ region: 'high', damage: 100 }])).toEqual([]);
    expect(at(w, 3, HP - 150, [{ region: 'high', damage: 50 }])).toEqual([{ slot: 'head', stage: 1 }]);
    expect(at(w, 4, HP - 150)).toEqual([]);
    expect(at(w, 5, HP - 310, [{ region: 'high', damage: 160 }])).toEqual([{ slot: 'head', stage: 2 }]);
    expect(wearMap(w, HP)).toMatchObject({ head: 2, torso: 0, legs: 0 });
    expect(w.dmg).toEqual({ high: 310, mid: 0, low: 0 });
  });

  it('打腿只坏腿脚；打身上一路坏下去', () => {
    const w = newWear(HP, 1, 0);
    at(w, 1, HP - 320, [{ region: 'low', damage: 320 }]);
    expect(wearMap(w, HP)).toMatchObject({ legs: 2, feet: 1, head: 0, torso: 0 });
    const w2 = newWear(HP, 1, 0);
    const broke = at(w2, 1, HP - 500, [{ region: 'mid', damage: 500 }]);
    expect(broke.map((b) => b.slot).sort()).toEqual(['arms', 'back', 'hands', 'torso']);
    expect(wearMap(w2, HP)).toMatchObject({ torso: 2, arms: 2, back: 2, hands: 2, head: 0 });
  });

  it('同一帧只记一次（一帧画两遍不会算两遍）', () => {
    const w = newWear(HP, 1, 0);
    at(w, 5, HP - 200, [{ region: 'mid', damage: 200 }]);
    at(w, 5, HP - 200, [{ region: 'mid', damage: 200 }]);
    expect(w.dmg.mid).toBe(200);
  });

  it('看不到命中（跳帧漏掉了）的掉血算打在身上；命中报的比实际掉的多时只算实际掉的', () => {
    const w = newWear(HP, 1, 0);
    at(w, 9, HP - 120);
    expect(w.dmg).toEqual({ high: 0, mid: 120, low: 0 });
    at(w, 10, HP - 150, [{ region: 'high', damage: 90 }]);
    expect(w.dmg).toEqual({ high: 30, mid: 120, low: 0 });
  });

  it('没掉血（被防住、回血）不算', () => {
    const w = newWear(HP - 100, 1, 0);
    at(w, 1, HP - 100, [{ region: 'mid', damage: 80 }]);
    at(w, 2, HP - 95);
    expect(w.dmg).toEqual({ high: 0, mid: 0, low: 0 });
    // 回了一点血之后再挨打，从回血后的体力算起
    at(w, 3, HP - 195, [{ region: 'mid', damage: 100 }]);
    expect(w.dmg.mid).toBe(100);
  });

  it('换回合、帧号往回跳了一大截、体力回满：全部复原', () => {
    const hurt = () => {
      const w = newWear(HP, 1, 0);
      at(w, 50, HP - 400, [{ region: 'mid', damage: 400 }]);
      expect(wearMap(w, HP).torso).toBe(2);
      return w;
    };
    let w = hurt();
    at(w, 51, HP - 400, [], 2);
    expect(wearMap(w, HP).torso).toBe(0);
    w = hurt();
    at(w, 5, HP - 400);
    expect(wearMap(w, HP).torso).toBe(0);
    w = hurt();
    at(w, 51, HP);
    expect(wearMap(w, HP).torso).toBe(0);
    // 回滚几帧不算往回跳了一大截：留着
    w = hurt();
    at(w, 44, HP - 400);
    expect(wearMap(w, HP).torso).toBe(2);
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
