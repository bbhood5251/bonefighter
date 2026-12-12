import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS, kitLook } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';

// 小跳（轻点上）和御风（忍者站姿 + 披风：空中按左右微调落点）

const plain = () => loadoutBuild({}, undefined, 'karate');
const ninjaKit = KITS.find((k) => k.id === 'ninja')!;
const ninja = () => loadoutBuild(ninjaKit.loadout, undefined, kitLook(ninjaKit).stance);

function fight(p1: FighterBuild = plain(), p2: FighterBuild = plain(), gap = 300) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  const events: HitEvent[] = [];
  const run = (frames: number, p1in: (t: number) => number = () => 0, p2in: (t: number) => number = () => 0) => {
    for (let t = 0; t < frames; t++) {
      step(s, [p1in(t), p2in(t)]);
      events.push(...s.events);
    }
  };
  return { s, run, events };
}

/** 跳一下：按上 upFrames 帧，返回最高多高（像素）、在空中多少帧 */
function jump(upFrames: number, b: FighterBuild = plain()) {
  const { s, run } = fight(b);
  let top = 0;
  let air = 0;
  for (let t = 0; t < 80; t++) {
    run(1, () => (t < upFrames ? IN.UP : 0));
    const f = s.fighters[0];
    top = Math.max(top, f.y / SUB);
    if (f.state === 'air') air++;
  }
  return { top, air, hop: s.fighters[0].hop };
}

describe('小跳', () => {
  it('轻点上（起跳准备结束前松开）是小跳：跳得低、落得快；按住是普通跳', () => {
    const full = jump(CHAR.jumpSquat + 1);
    const hop = jump(1);
    expect(hop.top).toBeLessThan(full.top * 0.6);
    expect(hop.air).toBeLessThan(full.air * 0.8);
    // 按 2~3 帧也还是小跳，按满起跳准备才是普通跳
    expect(jump(3).top).toBeCloseTo(hop.top, 0);
    expect(jump(CHAR.jumpSquat + 1).top).toBeCloseTo(full.top, 0);
  });

  it('往前小跳出跳轻脚：中段，蹲着防不住', () => {
    const { s, run, events } = fight(plain(), plain(), 110);
    // 对手蹲着防（面朝左，后 = 右）
    const guard = () => IN.DOWN | IN.RIGHT;
    run(1, () => IN.UP | IN.RIGHT, guard);
    for (let t = 0; t < 40; t++) {
      const f = s.fighters[0];
      const press = f.state === 'air' && f.stateFrame === 12 ? IN.LK : 0;
      run(1, () => press, guard);
    }
    expect(events.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'j_lk')).toBe(true);
  });
});

describe('御风', () => {
  it('忍者站姿 + 披风才有；别的站姿、没有披风都没有', () => {
    expect(ninja().passives).toContain('air_drift');
    expect(loadoutBuild({ back: 'cm_cape' }, undefined, 'ninja').passives).toContain('air_drift');
    expect(loadoutBuild({ back: 'cape_wind' }, undefined, 'karate').passives).not.toContain('air_drift');
    expect(loadoutBuild({ back: 'wings' }, undefined, 'ninja').passives).not.toContain('air_drift');
  });

  /** 原地跳（按住上撑满起跳准备），空中一直按着 dir，落地时离起点多远（像素） */
  function drift(b: FighterBuild, dir: number) {
    const { s, run } = fight(b, plain(), 400);
    const x0 = s.fighters[0].x;
    run(CHAR.jumpSquat + 1, () => IN.UP);
    for (let t = 0; t < 60 && s.fighters[0].state === 'air'; t++) run(1, () => dir);
    return (s.fighters[0].x - x0) / SUB;
  }

  it('空中按着左右能把落点挪一点点（最多三十来像素），没有御风就不动', () => {
    const right = drift(ninja(), IN.RIGHT);
    const left = drift(ninja(), IN.LEFT);
    expect(right).toBeGreaterThan(15);
    expect(right).toBeLessThan(40);
    expect(left).toBeLessThan(-15);
    expect(drift(plain(), IN.RIGHT)).toBe(0);
  });
});
