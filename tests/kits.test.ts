import { describe, expect, it } from 'vitest';
import { BODIES, bodyById } from '../src/data/bodies';
import { KITS, kitLook } from '../src/data/kits';
import { findItem, loadoutBuild, loadoutSkills } from '../src/equipment/registry';
import { STANCES } from '../src/render/stances';
import { VICTORIES } from '../src/render/victory';

// 成套配装：每件装备都存在、部位对得上，绑定的站姿 / 胜利动作 / 体型都存在，
// 而且按绑定的站姿和体型（选人时真正用的样子）确实解锁了介绍里写的技能。

describe('成套配装', () => {
  it.each(KITS.map((k) => [k.name, k] as const))('%s', (_, kit) => {
    for (const [slot, id] of Object.entries(kit.loadout)) expect(findItem(id)?.slot).toBe(slot);
    const look = kitLook(kit);
    expect(STANCES.map((s) => s.id)).toContain(look.stance);
    expect(VICTORIES.map((v) => v.id)).toContain(look.victory);
    // 体型规格：内置体型，或者带体格的「id:大小:胖瘦」（写法要规范，bodyById 认得出来）
    expect(BODIES.map((b) => b.id)).toContain(bodyById(look.body).base);
    expect(bodyById(look.body).id).toBe(look.body);
    const got = loadoutSkills(kit.loadout, look.stance, look.body).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.name);
    for (const name of kit.blurb.split(/[、·]/)) expect(got).toContain(name);
    expect(loadoutBuild(kit.loadout, undefined, look.stance, look.body).maxHp).toBeGreaterThan(0);
  });
});
