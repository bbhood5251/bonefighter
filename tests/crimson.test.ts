import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { getAllItems, itemsBuild, loadoutBuild, loadoutItems, loadoutStats } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 绯红法师：火系远程法师套装，以及靠「火」的件数解锁的两个远程招式（炎柱、陨炎弹）。

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const kit = KITS.find((k) => k.id === 'crimson')!;
const mage = () => loadoutBuild(kit.loadout);
const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const qcb = (btn: number) => [D, D | L, L | btn];
const qcb2 = (btn: number) => [D, D | L, L, D, D | L, L | btn];
const qcf = (btn: number) => [D, D | R, R | btn];

function fight(b0: FighterBuild, gap: number): GameState {
  const s = createGame([b0, itemsBuild([], [])]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = (300 + gap) * SUB;
  return s;
}

function run(s: GameState, inputs: number[], frames: number, p2 = 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, p2]);
    ev.push(...s.events);
  }
  return ev;
}

describe('绯红法师套装', () => {
  it('七个部位齐全，五件带火、三件带布，手是掌不是拳套', () => {
    // 外观（身体、发型）不算装备
    const items = loadoutItems(kit.loadout).filter((it) => !['skin', 'hair', 'face'].includes(it.slot));
    expect(items.map((it) => it.slot).sort()).toEqual(['arms', 'back', 'feet', 'hands', 'head', 'legs', 'torso']);
    expect(items.filter((it) => it.tags.includes('fire'))).toHaveLength(5);
    expect(items.filter((it) => it.tags.includes('cloth'))).toHaveLength(3);
    expect(item('cm_gloves').tags).toContain('palm');
    expect(items.some((it) => it.tags.includes('fist'))).toBe(false);
    // 不超重，敏捷高于力量
    const st = loadoutStats(kit.loadout);
    expect(st.wgt).toBeLessThan(30);
    expect(st.agi).toBeGreaterThan(st.str);
  });

  it('解锁的是远程火系：波动、炎柱、陨炎弹；没有升龙', () => {
    const b = mage();
    expect(b.specials).toEqual(expect.arrayContaining(['sp_fireball', 'sp_flamepillar', 'su_flare']));
    expect(b.specials).not.toContain('sp_uppercut');
    // 火 ×4 的爆炎波：波动更快更疼
    expect(b.moveData.sp_fireball.damage).toBe(MOVES.sp_fireball.damage + 30);
    expect(b.moveData.sp_fireball.startup).toBe(MOVES.sp_fireball.startup - 2);
  });

  it('凑不够件数就没有：四件火有炎柱没有陨炎弹，三件都没有', () => {
    const fire = ['cm_hair', 'cm_tunic', 'cm_cape', 'cm_pauldron', 'cm_gloves'].map(item);
    expect(itemsBuild(fire.slice(0, 4), []).specials).toContain('sp_flamepillar');
    expect(itemsBuild(fire.slice(0, 4), []).specials).not.toContain('su_flare');
    expect(itemsBuild(fire.slice(0, 3), []).specials).not.toContain('sp_flamepillar');
  });
});

describe('炎柱', () => {
  it('打得到远处的对手，命中击飞', () => {
    const s = fight(mage(), 190);
    const ev = run(s, qcb(IN.HP), 40);
    expect(ev.some((e) => e.kind === 'hit' && e.move === 'sp_flamepillar')).toBe(true);
    expect(s.fighters[1].state).toBe('airHit');
  });

  it('贴身的对手打不到，太远的也打不到', () => {
    expect(run(fight(mage(), 70), qcb(IN.HP), 50).some((e) => e.kind === 'hit')).toBe(false);
    expect(run(fight(mage(), 330), qcb(IN.HP), 50).some((e) => e.kind === 'hit')).toBe(false);
  });

  it('不是飞行道具：波动还在场上时也能放', () => {
    const s = fight(mage(), 600);
    run(s, qcf(IN.HP), 44);
    expect(s.projectiles.some((p) => p.owner === 0)).toBe(true);
    run(s, qcb(IN.HP), 6);
    expect(s.fighters[0].move?.id).toBe('sp_flamepillar');
  });

  it('出手比波动慢，打空破绽大', () => {
    const m = MOVES.sp_flamepillar;
    expect(m.startup).toBeGreaterThan(MOVES.sp_fireball.startup);
    expect(m.active + m.recovery).toBeGreaterThanOrEqual(26);
  });
});

describe('陨炎弹', () => {
  it('一格能量的飞行道具超必杀：隔着大半个场地打中，击倒，伤害两百多', () => {
    const s = fight(mage(), 500);
    s.fighters[0].meter = CHAR.meterBar;
    const ev = run(s, qcb2(IN.HK), 120);
    expect(ev.some((e) => e.kind === 'super' && e.move === 'su_flare')).toBe(true);
    const hit = ev.find((e) => e.kind === 'hit' && e.move === 'su_flare');
    expect(hit?.damage).toBeGreaterThanOrEqual(200);
    expect(s.fighters[0].meter).toBeLessThan(CHAR.meterBar);
  });

  it('飞得比波动快；没能量出不来', () => {
    expect(MOVES.su_flare.projectile!.vx).toBeGreaterThan(MOVES.sp_fireball.projectile!.vx * 2);
    const s = fight(mage(), 500);
    const ev = run(s, qcb2(IN.HK), 30);
    expect(ev.some((e) => e.kind === 'super')).toBe(false);
  });
});
