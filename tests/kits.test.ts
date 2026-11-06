import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { findItem, loadoutBuild, loadoutSkills } from '../src/equipment/registry';

// 成套配装：每件装备都存在、部位对得上，而且确实解锁了介绍里写的技能。

describe('成套配装', () => {
  it.each(KITS.map((k) => [k.name, k] as const))('%s', (_, kit) => {
    for (const [slot, id] of Object.entries(kit.loadout)) expect(findItem(id)?.slot).toBe(slot);
    const got = loadoutSkills(kit.loadout).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.name);
    for (const name of kit.blurb.split(/[、·]/)) expect(got).toContain(name);
    expect(loadoutBuild(kit.loadout).maxHp).toBeGreaterThan(0);
  });
});
