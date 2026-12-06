import { describe, expect, it } from 'vitest';
import { PLAIN_SWORD } from '../src/data/equipment';
import { KITS } from '../src/data/kits';
import { buildEquipView, getAllItems, itemsBuild, stanceAllows, stanceGear, stanceLook } from '../src/equipment/registry';

// 剑客低架锁定背部：只能背剑（带「利刃」的背部装备），别的背部装备在这个站姿下当没穿；
// 背上空着时画一把没有属性的无名剑（只进外观，不进构成）

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const wings = item('wings');
const sword = item('sword_back');
const hood = item('hood_ninja');

describe('剑客低架的背部', () => {
  it('只让背剑；别的站姿不管', () => {
    expect(stanceAllows(sword, 'sword')).toBe(true);
    expect(stanceAllows(item('ex_sword'), 'sword')).toBe(true);
    expect(stanceAllows(wings, 'sword')).toBe(false);
    expect(stanceAllows(item('cm_cape'), 'sword')).toBe(false);
    expect(stanceAllows(item('shield_back'), 'sword')).toBe(false);
    // 背部以外的部位不受限
    expect(stanceAllows(hood, 'sword')).toBe(true);
    for (const st of ['karate', 'boxing', 'ninja', 'heavy', 'ironwaltz', undefined]) expect(stanceAllows(wings, st)).toBe(true);
  });

  it('穿着翅膀进剑客低架：翅膀的属性和技能都不算', () => {
    const withWings = itemsBuild([hood, wings], [], undefined, 'sword');
    const without = itemsBuild([hood], [], undefined, 'sword');
    expect(withWings.stats).toEqual(without.stats);
    expect(withWings.passives).toEqual(without.passives);
    expect(withWings.specials).toEqual(without.specials);
    // 换成忍者站姿翅膀就算了
    expect(itemsBuild([hood, wings], [], undefined, 'ninja').stats.agi).toBeGreaterThan(itemsBuild([hood], [], undefined, 'ninja').stats.agi);
    expect(stanceGear([hood, wings], 'sword')).toEqual([hood]);
  });

  it('背上空着画无名剑：没有属性、没有标签，不进构成', () => {
    expect(PLAIN_SWORD.slot).toBe('back');
    expect(Object.values(PLAIN_SWORD.stats).every((v) => !v)).toBe(true);
    expect(PLAIN_SWORD.tags).toEqual([]);
    expect(stanceLook([hood], 'sword')).toEqual([hood, PLAIN_SWORD]);
    // 翅膀被摘掉，换成无名剑
    expect(stanceLook([hood, wings], 'sword')).toEqual([hood, PLAIN_SWORD]);
    // 背着剑就画那把剑；别的站姿不加
    expect(stanceLook([hood, sword], 'sword')).toEqual([hood, sword]);
    expect(stanceLook([hood], 'karate')).toEqual([hood]);
    expect(buildEquipView(stanceLook([], 'sword')).back.behind).toHaveLength(1);
    // 构成里没有它：光着身子的剑客和光着身子的空手道属性一样
    expect(itemsBuild([], [], undefined, 'sword').stats).toEqual(itemsBuild([], [], undefined, 'karate').stats);
    expect(itemsBuild([], [], undefined, 'sword').gear).toBeUndefined();
  });

  it('剑客低架的套装都背着剑；绯红法师改成空手道、披风留着', () => {
    for (const k of KITS.filter((x) => x.stance === 'sword')) {
      const back = k.loadout.back ? item(k.loadout.back) : undefined;
      expect(!back || stanceAllows(back, 'sword'), k.id).toBe(true);
    }
    const crimson = KITS.find((k) => k.id === 'crimson')!;
    expect(crimson.stance).toBe('karate');
    expect(crimson.loadout.back).toBe('cm_cape');
  });
});
