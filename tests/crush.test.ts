import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, isActionable, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';

// 碾压（重型 ×4 + 盾）：投技 / 抱摔摔倒对手后 ↓ + 拳，转身砸倒在地上的人；砸完和对手同时起身

const kitOf = (id: string) => KITS.find((k) => k.id === id)!;
const bulwark = () => loadoutBuild(kitOf('bulwark').loadout, undefined, kitLook(kitOf('bulwark')).stance);
const plain = () => loadoutBuild({}, undefined, 'karate');
const R = IN.RIGHT;
const L = IN.LEFT;
const D = IN.DOWN;
/** 面朝右：63214P（抱摔） */
const SUPLEX = (t: number) => [R, D | R, D, D | L, L | IN.LP][t] ?? 0;

function fight(p1: FighterBuild, p2: FighterBuild, gap = 84) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  const events: HitEvent[] = [];
  const run = (frames: number, a: (t: number) => number = () => 0, b: (t: number) => number = () => 0) => {
    for (let t = 0; t < frames; t++) {
      step(s, [a(t), b(t)]);
      events.push(...s.events);
    }
  };
  return { s, run, events };
}

/** 抱摔打中后马上按 ↓ + 拳 */
function suplexThenCrush(press = true) {
  const f = fight(bulwark(), plain());
  f.run(5, SUPLEX);
  for (let t = 0; t < 60 && !f.events.some((e) => e.kind === 'hit' && e.move === 'sp_suplex'); t++) f.run(1);
  if (press) f.run(2, (t) => (t === 0 ? D | IN.LP : 0));
  return f;
}

describe('碾压的解锁', () => {
  it('盾卫套装有，也有抱摔；没有盾就没有', () => {
    const b = bulwark();
    expect(b.followUps).toContain('fu_crush');
    expect(b.specials).toContain('sp_suplex');
    expect(loadoutBuild({ ...kitOf('bulwark').loadout, back: undefined }).followUps).not.toContain('fu_crush');
  });

  it('接在抱摔和普通投技后面', () => {
    expect(MOVES.fu_crush.followUp!.after).toEqual(expect.arrayContaining(['sp_suplex', 'throw_f', 'throw_b']));
    expect(MOVES.fu_crush.otg).toBe(true);
  });
});

describe('碾压', () => {
  it('抱摔后 ↓ + 拳：转身砸到倒地的对手', () => {
    const { s, run, events } = suplexThenCrush();
    expect(s.fighters[0].move?.id).toBe('fu_crush');
    // 抱摔把人摔到了身后：转过来了
    expect(Math.sign(s.fighters[1].x - s.fighters[0].x)).toBe(s.fighters[0].facing);
    const hp = s.fighters[1].hp;
    run(30);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'fu_crush' && e.attacker === 0)).toBe(true);
    expect(s.fighters[1].hp).toBeLessThan(hp);
  });

  it('砸完和对手在同一帧恢复行动', () => {
    const { s, run, events } = suplexThenCrush();
    for (let t = 0; t < 40 && !events.some((e) => e.move === 'fu_crush'); t++) run(1);
    expect(events.some((e) => e.move === 'fu_crush')).toBe(true);
    expect(s.fighters[1].state === 'knockdown' || s.fighters[1].state === 'getup').toBe(true);
    let a = -1;
    let d = -1;
    for (let t = 0; t < 200 && (a < 0 || d < 0); t++) {
      run(1);
      if (a < 0 && isActionable(s.fighters[0])) a = t;
      if (d < 0 && isActionable(s.fighters[1])) d = t;
    }
    expect(a).toBeGreaterThan(0);
    expect(a).toBe(d);
  });

  it('普通投技（LP + LK）摔倒以后也接得上', () => {
    const { s, run, events } = fight(bulwark(), plain(), 70);
    run(1, () => IN.LP | IN.LK);
    for (let t = 0; t < 80 && !events.some((e) => e.kind === 'hit' && e.move === 'throw_f'); t++) run(1);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'throw_f')).toBe(true);
    run(2, (t) => (t === 0 ? D | IN.LP : 0));
    expect(s.fighters[0].move?.id).toBe('fu_crush');
    run(40);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'fu_crush')).toBe(true);
  });

  it('不按就没有；站着的对手打不到', () => {
    const { run, events } = suplexThenCrush(false);
    run(60);
    expect(events.some((e) => e.move === 'fu_crush')).toBe(false);

    const f = fight(bulwark(), plain(), 60);
    // 直接把碾压塞进招式里试：站着的人碰不到
    f.s.fighters[0].state = 'attack';
    f.s.fighters[0].move = { id: 'fu_crush', frame: 0, contact: false, hit: false, armored: false };
    f.run(30);
    expect(f.events.some((e) => e.move === 'fu_crush')).toBe(false);
  });
});
