import { describe, expect, it } from 'vitest';
import { resolveSound } from '../src/audio/resolve';
import { KITS } from '../src/data/kits';
import { WEIGHT_LIMIT } from '../src/logic/build';
import { getAllItems, itemsBuild, loadoutBuild, loadoutItems } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';

// 钢誓动力甲：一整套重甲，背包（jet）提供二段跳。

const kit = KITS.find((k) => k.id === 'power')!;

describe('钢誓动力甲', () => {
  it('全套是重甲：体力高、力量高、敏捷略低，重量正好不超', () => {
    const b = loadoutBuild(kit.loadout);
    expect(b.stats.wgt).toBe(WEIGHT_LIMIT);
    expect(b.stats.end).toBeGreaterThanOrEqual(34);
    expect(b.stats.str).toBeGreaterThanOrEqual(20);
    expect(b.stats.agi).toBeLessThan(10);
    expect(b.maxHp).toBeGreaterThan(1200);
    expect(b.passives).toEqual(expect.arrayContaining(['double_jump', 'armor', 'regen']));
  });

  it('只穿动力背包也能二段跳；空中再按上真的再跳一次', () => {
    const pack = getAllItems().find((it) => it.id === 'pa_jumppack')!;
    const b = itemsBuild([pack], []);
    expect(b.passives).toContain('double_jump');
    const s = createGame([b, itemsBuild([], [])]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[1].x = s.fighters[0].x + 300 * SUB;
    for (let t = 0; t < 14; t++) step(s, [t < 2 ? IN.UP : 0, 0]);
    const vyBefore = s.fighters[0].vy;
    step(s, [IN.UP, 0]);
    expect(s.fighters[0].airJumped).toBe(true);
    expect(s.fighters[0].vy).toBeGreaterThan(vyBefore);
  });

  it('起跳是推进器的声音', () => {
    const items = loadoutItems(kit.loadout).map((it) => ({ slot: it.slot, tags: it.tags, name: it.name }));
    expect(resolveSound('jump', items).id).toBe('jump_jet');
  });
});
