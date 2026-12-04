import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { MOVES, moveTotal } from '../src/data/moves';
import { itemsBuild, loadoutBuild, loadoutItems, loadoutStats } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 银誓驱魔士：高力高敏的大剑套装，以及「背上有大剑」才解锁的破魔升斩（623P）、圣痕突（214P，半格能量，可蓄力）。

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const kit = KITS.find((k) => k.id === 'exorcist')!;
const knight = () => loadoutBuild(kit.loadout);
const dp = (btn: number) => [R, D, D | R | btn];
const qcb = (btn: number) => [D, D | L, L | btn];

/** guard = 对手开训练场的自动防御（一直站着防，不会边按后边退开） */
function fight(b0: FighterBuild, gap: number, meter = 0, guard = false): GameState {
  const s = createGame([b0, itemsBuild([], [])]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = (300 + gap) * SUB;
  s.fighters[0].meter = meter;
  s.training.p2AutoBlock = guard;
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

/** 搓 214P 之后按住拳 hold 帧 */
function thrustInputs(hold: number): number[] {
  return [...qcb(IN.HP), ...Array(hold).fill(IN.HP)];
}

describe('银誓驱魔士套装', () => {
  it('七个部位齐全；重型 ×3，背上的驱魔大剑带利刃；力和敏都高、不超重', () => {
    // 外观（身体、发型）不算装备
    const items = loadoutItems(kit.loadout).filter((it) => !['skin', 'hair', 'face'].includes(it.slot));
    expect(items.map((it) => it.slot).sort()).toEqual(['arms', 'back', 'feet', 'hands', 'head', 'legs', 'torso']);
    expect(items.filter((it) => it.tags.includes('heavy'))).toHaveLength(3);
    expect(items.find((it) => it.slot === 'back')!.tags).toContain('blade');
    expect(items.some((it) => it.tags.includes('fist'))).toBe(false);
    const st = loadoutStats(kit.loadout);
    expect(st.str).toBeGreaterThanOrEqual(20);
    expect(st.agi).toBeGreaterThanOrEqual(20);
    expect(st.wgt).toBeLessThan(40);
  });

  it('大剑系两招都解锁，623P 是升斩不是升龙；重装那套也拿得到', () => {
    const b = knight();
    expect(b.specials).toEqual(expect.arrayContaining(['sp_sword_rise', 'sp_sword_thrust', 'sp_suplex', 'su_quake']));
    expect(b.specials).not.toContain('sp_uppercut');
    expect(b.passives).toContain('armor');
    expect(b.commands).toContain('cmd_shoulder');
  });

  it('背上没有大剑就没有；重装（背负大剑、敏捷低）只有升斩，没有圣痕突', () => {
    const noSword = loadoutBuild({ ...kit.loadout, back: undefined });
    expect(noSword.specials).not.toContain('sp_sword_rise');
    expect(noSword.specials).not.toContain('sp_sword_thrust');
    const jug = loadoutBuild(KITS.find((k) => k.id === 'juggernaut')!.loadout);
    expect(jug.specials).toContain('sp_sword_rise');
    expect(jug.specials).not.toContain('sp_sword_thrust');
  });
});

describe('破魔升斩', () => {
  it('范围大：对手在身前一个多身位也砍得到，命中击飞', () => {
    const s = fight(knight(), 150);
    const ev = run(s, dp(IN.HP), 30);
    expect(ev.find((e) => e.kind === 'hit' && e.move === 'sp_sword_rise')).toBeTruthy();
    expect(s.fighters[1].y).toBeGreaterThan(0);
  });

  it('收招慢：被防住之后对手先动很多帧', () => {
    const m = MOVES.sp_sword_rise;
    expect(moveTotal(m)).toBeGreaterThan(moveTotal(MOVES.sp_uppercut) + 8);
    expect(m.recovery - m.blockstun).toBeGreaterThanOrEqual(20);
  });
});

describe('圣痕突', () => {
  it('要半格能量：没有能量出不来，有就扣掉半格', () => {
    const s0 = fight(knight(), 200, 0);
    run(s0, thrustInputs(0), 6);
    expect(s0.fighters[0].move?.id).not.toBe('sp_sword_thrust');

    const s = fight(knight(), 200, CHAR.meterBar / 2 + 300);
    run(s, thrustInputs(0), 6);
    expect(s.fighters[0].move?.id).toBe('sp_sword_thrust');
    expect(s.fighters[0].meter).toBe(300);
  });

  it('不蓄力：冲得远、命中击倒；对手能防', () => {
    const s = fight(knight(), 200, CHAR.meterBar);
    const ev = run(s, thrustInputs(0), 40);
    expect(ev.find((e) => e.kind === 'hit' && e.move === 'sp_sword_thrust')).toBeTruthy();

    const b = fight(knight(), 200, CHAR.meterBar, true);
    const evb = run(b, thrustInputs(0), 40);
    expect(evb.find((e) => e.kind === 'block' && e.move === 'sp_sword_thrust')).toBeTruthy();
  });

  it('按住拳会停在蓄力帧，松开才放；蓄满 2 秒自动放，而且防不住、伤害更高', () => {
    const s = fight(knight(), 200, CHAR.meterBar);
    run(s, thrustInputs(40), 43);
    const mv = s.fighters[0].move!;
    expect(mv.frame).toBe(MOVES.sp_sword_thrust.charge!.at);
    expect(mv.charge).toBeGreaterThan(20);

    const full = fight(knight(), 200, CHAR.meterBar, true);
    const ev = run(full, thrustInputs(200), 200);
    const hit = ev.find((e) => e.kind === 'hit' && e.move === 'sp_sword_thrust');
    expect(hit).toBeTruthy();
    expect(ev.some((e) => e.kind === 'block')).toBe(false);

    const plain = fight(knight(), 200, CHAR.meterBar);
    const ev2 = run(plain, thrustInputs(0), 40);
    const hit2 = ev2.find((e) => e.kind === 'hit' && e.move === 'sp_sword_thrust')!;
    expect(hit!.damage).toBeGreaterThan(hit2.damage);
  });

  it('蓄力不满就放：照样能防', () => {
    const s = fight(knight(), 200, CHAR.meterBar, true);
    const ev = run(s, thrustInputs(60), 110);
    expect(ev.find((e) => e.kind === 'block' && e.move === 'sp_sword_thrust')).toBeTruthy();
  });
});
