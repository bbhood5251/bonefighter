import { describe, expect, it } from 'vitest';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { cloneState, createGame, hashState, hurtboxes, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

type Inputs = [number, number];

/** 确定性伪随机输入：按住一段时间再换，近似真人操作 */
function randomInputs(seed: number, frames: number): Inputs[] {
  let s = seed >>> 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  const out: Inputs[] = [];
  const cur: Inputs = [0, 0];
  for (let i = 0; i < frames; i++) {
    for (let p = 0; p < 2; p++) if (rnd() % 6 === 0) cur[p] = rnd() & 0xff;
    out.push([cur[0], cur[1]]);
  }
  return out;
}

function run(s: GameState, inputs: Inputs[]): GameState {
  for (const i of inputs) step(s, i);
  return s;
}

/** 跳过开场，把两人放到指定距离 */
function fightAt(gapPx: number): GameState {
  const s = createGame();
  s.phase = 'fight';
  s.fighters[0].x = 600 * SUB;
  s.fighters[1].x = (600 + gapPx) * SUB;
  return s;
}

function hold(s: GameState, inputs: Inputs, frames: number): void {
  for (let i = 0; i < frames; i++) step(s, inputs);
}

function allIntegers(v: unknown): boolean {
  if (typeof v === 'number') return Number.isInteger(v);
  if (Array.isArray(v)) return v.every(allIntegers);
  if (v && typeof v === 'object') return Object.values(v).every(allIntegers);
  return true;
}

describe('确定性', () => {
  it('相同输入序列得到相同状态哈希', () => {
    for (const seed of [1, 42, 2026]) {
      const inputs = randomInputs(seed, 6000);
      expect(hashState(run(createGame(), inputs))).toBe(hashState(run(createGame(), inputs)));
    }
  });

  it('快照/恢复后重放结果一致（回滚联机前提）', () => {
    const inputs = randomInputs(7, 3000);
    const s = run(createGame(), inputs.slice(0, 1500));
    const snap = cloneState(s);
    const expected = hashState(run(s, inputs.slice(1500)));
    expect(hashState(run(snap, inputs.slice(1500)))).toBe(expected);
  });

  it('逻辑状态中只有整数', () => {
    const s = createGame();
    for (const i of randomInputs(99, 4000)) {
      step(s, i);
      expect(allIntegers(s)).toBe(true);
    }
  });
});

describe('帧数据', () => {
  it('站轻拳第 4 帧命中站立对手', () => {
    const s = fightAt(60);
    step(s, [IN.LP, 0]);
    hold(s, [0, 0], 2);
    expect(s.fighters[1].hp).toBe(1000);
    step(s, [0, 0]);
    expect(s.fighters[1].hp).toBe(970);
    expect(s.fighters[1].state).toBe('hitstun');
  });

  it('后退方向防住中段，帧优势被正确测量', () => {
    const s = fightAt(60);
    step(s, [IN.LP, IN.RIGHT]);
    hold(s, [0, IN.RIGHT], 40);
    expect(s.fighters[1].hp).toBe(1000);
    expect(s.adv.resultKind).toBe('block');
    expect(s.adv.result).toBe(1);
  });

  it('下段必须蹲防', () => {
    const standing = fightAt(60);
    step(standing, [IN.DOWN | IN.LK, IN.RIGHT]);
    hold(standing, [IN.DOWN, IN.RIGHT], 10);
    expect(standing.fighters[1].hp).toBeLessThan(1000);

    const crouching = fightAt(60);
    step(crouching, [IN.DOWN | IN.LK, IN.RIGHT | IN.DOWN]);
    hold(crouching, [IN.DOWN, IN.RIGHT | IN.DOWN], 10);
    expect(crouching.fighters[1].hp).toBe(1000);
  });

  it('跳攻必须站防', () => {
    const jumpIn = (p2Hold: number) => {
      const s = fightAt(160);
      hold(s, [IN.UP | IN.RIGHT, p2Hold], 2);
      hold(s, [0, p2Hold], 32);
      step(s, [IN.HP, p2Hold]);
      hold(s, [0, p2Hold], 40);
      return s.fighters[1].hp;
    };
    expect(jumpIn(0)).toBeLessThan(1000);
    expect(jumpIn(IN.RIGHT)).toBe(1000);
    expect(jumpIn(IN.RIGHT | IN.DOWN)).toBeLessThan(1000);
  });

  it('扫堂腿造成倒地，倒地期间无受击框', () => {
    const s = fightAt(70);
    step(s, [IN.DOWN | IN.HK, 0]);
    hold(s, [IN.DOWN, 0], 40);
    expect(s.fighters[1].state).toBe('knockdown');
    expect(hurtboxes(s.fighters[1], s.builds[1])).toEqual([]);
  });

  it('轻拳命中后可取消接重拳，形成连击', () => {
    const s = fightAt(55);
    step(s, [IN.LP, 0]);
    hold(s, [0, 0], 4);
    step(s, [IN.HP, 0]);
    hold(s, [0, 0], 30);
    expect(s.fighters[1].hp).toBe(1000 - 30 - 90);
  });
});
