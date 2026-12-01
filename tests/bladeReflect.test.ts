import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';
import { CLIPS, CLIP_META } from '../src/render/animations';

// 刃反（重装站姿 + 四件重型 + 背着利刃，41236P）：抡大剑转两圈，碰到的飞行道具打回去

const kit = KITS.find((k) => k.id === 'juggernaut')!;
const jugg = () => loadoutBuild(kit.loadout, undefined, kitLook(kit).stance);
const mageKit = KITS.find((k) => k.id === 'crimson')!;
const mage = () => loadoutBuild(mageKit.loadout, undefined, kitLook(mageKit).stance);
const L = IN.LEFT;
const R = IN.RIGHT;
const D = IN.DOWN;
/** 面朝右：41236P = ← ↙ ↓ ↘ → + 拳 */
const REFLECT_IN = (t: number) => [L, D | L, D, D | R, R | IN.HP][t] ?? 0;
/** 面朝左：236P = ↓ ↙ ← + 拳 */
const FIREBALL_L = (t: number) => [D, D | L, L | IN.HP][t] ?? 0;

function fight(p1: FighterBuild, p2: FighterBuild, gap = 360) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 400 * SUB;
  s.fighters[1].x = (400 + gap) * SUB;
  const events: HitEvent[] = [];
  const run = (frames: number, a: (t: number) => number = () => 0, b: (t: number) => number = () => 0) => {
    for (let t = 0; t < frames; t++) {
      step(s, [a(t), b(t)]);
      events.push(...s.events);
    }
  };
  return { s, run, events };
}

describe('刃反的解锁', () => {
  it('重装套装有；不是重装站姿、重型不到四件、后背没有利刃都没有', () => {
    expect(jugg().specials).toContain('sp_blade_reflect');
    expect(loadoutBuild(kit.loadout, undefined, 'karate').specials).not.toContain('sp_blade_reflect');
    expect(loadoutBuild({ ...kit.loadout, legs: undefined }, undefined, 'heavy').specials).not.toContain('sp_blade_reflect');
    expect(loadoutBuild({ ...kit.loadout, back: undefined }, undefined, 'heavy').specials).not.toContain('sp_blade_reflect');
  });
});

describe('刃反的招式', () => {
  const m = MOVES.sp_blade_reflect;
  it('一秒左右的转剑、往前挪一个身位、收招有硬直、被防吃亏', () => {
    expect(m.startup - 1 + m.active).toBeGreaterThanOrEqual(55);
    expect(m.startup - 1 + m.active).toBeLessThanOrEqual(65);
    const dist = ((m.advance!.to - m.advance!.from) * m.advance!.vx) / SUB;
    expect(dist).toBeGreaterThan(45);
    expect(dist).toBeLessThan(75);
    expect(m.recovery).toBeGreaterThanOrEqual(20);
    expect(m.blockstun - m.recovery).toBeLessThan(-8);
    expect(m.wield).toBe(true);
    expect(m.reflect).toBeDefined();
    expect(m.active).toBeGreaterThanOrEqual((m.multi!.count - 1) * m.multi!.gap + 1);
  });

  it('动画：转两圈（yaw 到 720），整身姿势和站姿无关', () => {
    const keys = CLIPS.sp_blade_reflect.keys;
    expect(keys.at(-1)!.pose.yaw).toBe(720);
    expect(CLIP_META.sp_blade_reflect.strike).toBeUndefined();
    expect(CLIP_META.sp_blade_reflect.override).toContain('torso');
  });

  it('真的往前挪了一个身位左右', () => {
    const { s, run } = fight(jugg(), mage(), 400);
    const x0 = s.fighters[0].x;
    run(5, REFLECT_IN);
    expect(s.fighters[0].move?.id).toBe('sp_blade_reflect');
    run(90);
    const moved = (s.fighters[0].x - x0) / SUB;
    expect(moved).toBeGreaterThan(45);
    expect(moved).toBeLessThan(80);
  });
});

describe('反射飞行道具', () => {
  it('对手的波动碰到转着的剑就被打回去，打中原来放它的人', () => {
    const { s, run, events } = fight(jugg(), mage());
    const [hp0, hp1] = s.fighters.map((f) => f.hp);
    run(3, () => 0, FIREBALL_L);
    run(12);
    expect(s.projectiles).toHaveLength(1);
    const speed = Math.abs(s.projectiles[0].vx);
    run(5, REFLECT_IN);
    let reflected = false;
    for (let t = 0; t < 80 && !reflected; t++) {
      run(1);
      reflected = s.projectiles.some((p) => p.owner === 0);
    }
    expect(reflected).toBe(true);
    const p = s.projectiles.find((x) => x.owner === 0)!;
    expect(p.vx).toBeGreaterThan(speed);
    expect(s.fighters[0].hp).toBe(hp0);
    run(80);
    const hit = events.find((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'sp_fireball');
    expect(hit).toBeDefined();
    expect(s.fighters[1].hp).toBeLessThan(hp1);
  });

  it('不转的时候照常挨打', () => {
    const { s, run } = fight(jugg(), mage());
    const hp0 = s.fighters[0].hp;
    run(3, () => 0, FIREBALL_L);
    run(80);
    expect(s.fighters[0].hp).toBeLessThan(hp0);
  });
});
