import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { BASE_BUILD, computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, hurtboxes, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

// 前前奔跑 / 后后后跳：输入识别、移动距离、无敌帧，以及敏捷/重量对它们的影响。

const R = IN.RIGHT;
const L = IN.LEFT;

/** P1 在左边面朝右，P2 远在右边不碍事 */
function setup(b: FighterBuild = BASE_BUILD): GameState {
  const s = createGame([b, BASE_BUILD]);
  s.phase = 'fight';
  s.fighters[0].x = 400 * SUB;
  s.fighters[1].x = 1100 * SUB;
  return s;
}

function play(s: GameState, seq: number[]): void {
  for (const i of seq) step(s, [i, 0]);
}

const rep = (v: number, n: number) => Array<number>(n).fill(v);

const AGILE = computeBuild({ str: 10, agi: 22, end: 10, wgt: 4 });
const HEAVY = computeBuild({ str: 10, agi: 8, end: 10, wgt: 40 });

describe('前前奔跑', () => {
  it('前-松-前进入奔跑，按住时每帧前进 runSpeed；松开后刹车滑行，再回到站立', () => {
    const s = setup();
    const f = s.fighters[0];
    play(s, [R, 0, R]);
    expect(f.state).toBe('run');
    const x0 = f.x;
    play(s, rep(R, 10));
    expect(f.x - x0).toBe(10 * BASE_BUILD.runSpeed);

    play(s, [0]);
    expect(f.state).toBe('runStop');
    const x1 = f.x;
    play(s, rep(0, BASE_BUILD.runStop));
    expect(f.x).toBeGreaterThan(x1);
    expect(f.state).toBe('idle');
  });

  it('两次点按间隔超过窗口、或一直按住前，都只是走路', () => {
    const late = setup();
    play(late, [R, ...rep(0, CHAR.dashWindow + 2), R]);
    expect(late.fighters[0].state).toBe('walkF');

    const hold = setup();
    play(hold, rep(R, 30));
    expect(hold.fighters[0].state).toBe('walkF');
  });

  it('跑动中可以直接出招', () => {
    const s = setup();
    play(s, [R, 0, R, R, R, R | IN.LP]);
    expect(s.fighters[0].move?.id).toBe('s_lp');
  });

  it('跑动中起跳比走路起跳远', () => {
    const jumpDist = (prefix: number[]) => {
      const s = setup();
      play(s, prefix);
      const x0 = s.fighters[0].x;
      play(s, [R | IN.UP, ...rep(R, 80)]);
      return s.fighters[0].x - x0;
    };
    const walk = jumpDist(rep(R, 6));
    const run = jumpDist([R, 0, R, R, R]);
    expect(run).toBeGreaterThan(walk);
  });

  it('下蹲或按后会停下', () => {
    const s = setup();
    play(s, [R, 0, R, R, R | IN.DOWN]);
    expect(s.fighters[0].state).toBe('crouch');
  });
});

describe('后后后跳', () => {
  it('后-松-后后跳，移动 backdashDist 像素（整数误差内）后回到站立', () => {
    const s = setup();
    const f = s.fighters[0];
    play(s, [L, 0]);
    const x0 = f.x;
    play(s, [L]);
    expect(f.state).toBe('backdash');
    play(s, rep(0, BASE_BUILD.backdashFrames));
    expect(f.state).toBe('idle');
    const moved = (x0 - f.x) / SUB;
    expect(Math.abs(moved - BASE_BUILD.backdashDist)).toBeLessThan(1);
  });

  it('起手若干帧无敌，之后可以被打', () => {
    const s = setup();
    const f = s.fighters[0];
    play(s, [L, 0, L]);
    while (f.stateFrame < BASE_BUILD.backdashInvuln) {
      expect(hurtboxes(f, s.builds[0])).toEqual([]);
      play(s, [0]);
    }
    expect(hurtboxes(f, s.builds[0])).toEqual([]);
    play(s, [0]);
    expect(hurtboxes(f, s.builds[0]).length).toBeGreaterThan(0);
  });
});

describe('敏捷与重量的影响', () => {
  it('轻而敏捷：跑得快、后跳远且快、无敌长、刹车短；又重又慢则相反', () => {
    expect(AGILE.runSpeed).toBeGreaterThan(BASE_BUILD.runSpeed);
    expect(HEAVY.runSpeed).toBeLessThan(BASE_BUILD.runSpeed);
    expect(AGILE.backdashDist).toBeGreaterThan(HEAVY.backdashDist);
    expect(AGILE.backdashFrames).toBeLessThan(HEAVY.backdashFrames);
    expect(AGILE.backdashInvuln).toBeGreaterThan(HEAVY.backdashInvuln);
    expect(AGILE.runStop).toBeLessThan(HEAVY.runStop);
  });

  it('同样按 30 帧前前，敏捷配装跑得更远', () => {
    const dist = (b: FighterBuild) => {
      const s = setup(b);
      const x0 = s.fighters[0].x;
      play(s, [R, 0, R, ...rep(R, 30)]);
      return s.fighters[0].x - x0;
    };
    expect(dist(AGILE)).toBeGreaterThan(dist(BASE_BUILD));
    expect(dist(BASE_BUILD)).toBeGreaterThan(dist(HEAVY));
  });
});
