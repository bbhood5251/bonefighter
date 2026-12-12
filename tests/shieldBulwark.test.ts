import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { findItem, loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';

// 盾卫重做：背负塔盾（后背，盾 + 重型）→ 格挡（被动）、铁壁、防反；四件重型 + 盾 → 盾牌冲锋和它的两个衍生技

const kitOf = (id: string) => KITS.find((k) => k.id === id)!;
const bulwark = () => loadoutBuild(kitOf('bulwark').loadout, undefined, kitLook(kitOf('bulwark')).stance);
const noShield = () => loadoutBuild({ ...kitOf('bulwark').loadout, back: undefined }, undefined, 'heavy');
const plain = () => loadoutBuild({}, undefined, 'karate');
const mage = () => loadoutBuild(kitOf('crimson').loadout, undefined, kitLook(kitOf('crimson')).stance);
const L = IN.LEFT;
const R = IN.RIGHT;
const D = IN.DOWN;
const U = IN.UP;
/** 面朝右：41236K */
const CHARGE = (t: number) => [L, D | L, D, D | R, R | IN.LK][t] ?? 0;

function fight(p1: FighterBuild, p2: FighterBuild, gap = 300) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = (300 + gap) * SUB;
  const events: HitEvent[] = [];
  const run = (frames: number, a: (t: number) => number = () => 0, b: (t: number) => number = () => 0) => {
    for (let t = 0; t < frames; t++) {
      step(s, [a(t), b(t)]);
      events.push(...s.events);
    }
  };
  return { s, run, events };
}

describe('装备和解锁', () => {
  it('臂盾不再使用；背负塔盾在后背，带盾和重型', () => {
    expect(findItem('shield_arm')).toBeUndefined();
    const sh = findItem('shield_back')!;
    expect(sh.slot).toBe('back');
    expect(sh.tags).toEqual(expect.arrayContaining(['shield', 'heavy']));
    expect(sh.wield?.length).toBeGreaterThan(0);
  });

  it('盾卫套装：格挡、铁壁、防反、盾牌冲锋和两个衍生技', () => {
    const b = bulwark();
    expect(b.passives).toContain('shield_guard');
    expect(b.specials).toEqual(expect.arrayContaining(['sp_parry', 'sp_shield_charge']));
    expect(b.followUps).toEqual(expect.arrayContaining(['fu_shield_slide', 'fu_shield_leap']));
    expect(b.guards).toContain('gc_repel');
  });

  it('没背盾全都没有；盾有了但重型不到四件没有冲锋', () => {
    const b = noShield();
    expect(b.passives).not.toContain('shield_guard');
    expect(b.specials).not.toContain('sp_parry');
    expect(b.specials).not.toContain('sp_shield_charge');
    const light = loadoutBuild({ back: 'shield_back', torso: 'chest_iron' });
    expect(light.passives).toContain('shield_guard');
    expect(light.specials).toContain('sp_parry');
    expect(light.specials).not.toContain('sp_shield_charge');
  });
});

describe('格挡（被动）', () => {
  it('防住不磨装备；没有格挡的照样磨', () => {
    for (const [b, worn] of [[bulwark(), false], [noShield(), true]] as const) {
      const { s, run, events } = fight(b, plain(), 80);
      const before = [...s.gear[0]];
      run(40, () => L, (t) => (t === 2 ? IN.HP : 0));
      expect(events.some((e) => e.kind === 'block' && e.attacker === 1)).toBe(true);
      expect(s.gear[0].some((v, k) => v < before[k]), String(worn)).toBe(worn);
    }
  });

  it('挨打的伤害少 10%', () => {
    const dmg = (b: FighterBuild) => {
      const { run, events } = fight(b, plain(), 80);
      run(30, () => 0, (t) => (t === 2 ? IN.HP : 0));
      return events.find((e) => e.kind === 'hit' && e.attacker === 1)!.damage;
    };
    const base = dmg(loadoutBuild({ torso: 'chest_iron' }));
    expect(dmg(loadoutBuild({ torso: 'chest_iron', back: 'shield_back' }))).toBe(Math.trunc((base * 9) / 10));
  });
});

describe('盾牌冲锋', () => {
  it('帧数：跑将近一秒；被防亏；举盾、撞飞', () => {
    const m = MOVES.sp_shield_charge;
    expect(m.startup - 1 + m.active).toBeGreaterThanOrEqual(50);
    expect(m.blockstun - m.recovery).toBeLessThan(0);
    expect(m.frontGuard).toBeDefined();
    expect(m.launch).toBe(true);
  });

  it('跑着往前，撞上对手把人撞飞，撞上就停', () => {
    const { s, run, events } = fight(bulwark(), plain(), 240);
    run(5, CHARGE);
    expect(s.fighters[0].move?.id).toBe('sp_shield_charge');
    for (let t = 0; t < 80 && !events.some((e) => e.kind === 'hit' && e.attacker === 0); t++) run(1);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_shield_charge')).toBe(true);
    expect(s.fighters[1].state).toBe('airHit');
    const m = MOVES.sp_shield_charge;
    expect(s.fighters[0].move!.frame).toBeGreaterThanOrEqual(m.startup - 1 + m.active);
  });

  it('正面的轻攻击被盾弹开：不掉血', () => {
    const { s, run, events } = fight(bulwark(), plain(), 160);
    const hp = s.fighters[0].hp;
    run(5, CHARGE);
    // 冲到轻拳够得着的地方就出拳
    let pressed = false;
    for (let t = 0; t < 30; t++) {
      const go = !pressed && (s.fighters[1].x - s.fighters[0].x) / SUB < 135;
      if (go) pressed = true;
      run(1, () => 0, () => (go ? IN.LP : 0));
    }
    expect(events.some((e) => e.kind === 'block' && e.attacker === 1 && e.move === 's_lp')).toBe(true);
    expect(s.fighters[0].hp).toBe(hp);
  });

  it('重攻击照样打得断', () => {
    const { s, run, events } = fight(bulwark(), plain(), 200);
    const hp = s.fighters[0].hp;
    run(5, CHARGE);
    for (let t = 0; t < 60 && !events.some((e) => e.kind === 'hit'); t++) {
      run(1, () => 0, () => (Math.abs(s.fighters[1].x - s.fighters[0].x) < 150 * SUB ? IN.HP : 0));
    }
    expect(events.some((e) => e.kind === 'hit' && e.attacker === 1 && e.move === 's_hp')).toBe(true);
    expect(s.fighters[0].hp).toBeLessThan(hp);
  });

  it('飞行道具撞在盾上没了', () => {
    const { s, run, events } = fight(bulwark(), mage(), 420);
    const hp = s.fighters[0].hp;
    run(3, () => 0, (t) => [D, D | L, L | IN.HP][t] ?? 0);
    run(14);
    expect(s.projectiles).toHaveLength(1);
    run(5, CHARGE);
    run(40);
    expect(events.some((e) => e.kind === 'block' && e.attacker === 1 && e.move === 'sp_fireball')).toBe(true);
    expect(s.fighters[0].hp).toBe(hp);
    expect(s.projectiles).toHaveLength(0);
  });
});

describe('冲锋的衍生技', () => {
  const after = (frames: number, press: number, gap = 700) => {
    const { s, run } = fight(bulwark(), plain(), gap);
    run(5, CHARGE);
    run(frames);
    run(2, (t) => (t === 0 ? press : 0));
    return s.fighters[0].move?.id;
  };

  it('跑起来半秒以后：↓ + 脚 滑铲，↑ + 拳 跃击（按着前也算）', () => {
    expect(after(32, D | IN.LK)).toBe('fu_shield_slide');
    expect(after(32, D | R | IN.HK)).toBe('fu_shield_slide');
    expect(after(32, U | IN.LP)).toBe('fu_shield_leap');
    expect(after(32, U | R | IN.HP)).toBe('fu_shield_leap');
  });

  it('半秒之前按了没用', () => {
    expect(after(10, D | IN.LK)).toBe('sp_shield_charge');
    expect(after(10, U | IN.LP)).toBe('sp_shield_charge');
  });

  it('滑铲是下段、跃击是中段：蹲防挡不住跃击', () => {
    expect(MOVES.fu_shield_slide.level).toBe('low');
    expect(MOVES.fu_shield_leap.level).toBe('high');
    const { run, events } = fight(bulwark(), plain(), 330);
    run(5, CHARGE);
    run(30, () => 0, () => D | R);
    run(40, (t) => (t === 0 ? U | IN.LP : 0), () => D | R);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'fu_shield_leap')).toBe(true);
  });
});
