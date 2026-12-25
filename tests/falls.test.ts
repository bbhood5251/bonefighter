import { describe, expect, it } from 'vitest';
import { itemsBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import { Falls, hitStyleOf } from '../src/render/falls';
import { poseFighter } from '../src/render/fighterPose';
import { JOINT_LIMITS } from '../src/render/ik';
import { stanceById } from '../src/render/stances';

// 半物理倒地（render/falls.ts + ragdoll.ts）：只管画面，不碰对局；接得上前后的动作；回滚不出怪样子

const { RIGHT: R, DOWN: D, HP, HK } = IN;
const st = stanceById('karate');
const SWEEP = [D, D, D | HK, D];
const DRAGON = [R, D, D | R | HP];

function fight(gap: number, hp?: number): GameState {
  const b = itemsBuild([], [], undefined, 'karate');
  const s = createGame([b, b]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = (300 + gap) * SUB;
  if (hp) s.fighters[1].hp = hp;
  return s;
}

/** 画 P2：返回骨盆和手脚、头的末端在场地里的位置 */
function draw(falls: Falls, s: GameState) {
  const f = s.fighters[1];
  const p = poseFighter(f, s.builds[1], st);
  const v = falls.view(s, 1, { ...p, x: f.x / SUB, y: f.y / SUB, rot: 0, size: 1 }, false);
  const d = v ?? p;
  const at = (n: string) => {
    const b = d.sk[n];
    const a = (b.angle * Math.PI) / 180;
    return { x: f.x / SUB + f.facing * (d.px + b.x + Math.cos(a) * b.length), y: f.y / SUB + d.py - b.y - Math.sin(a) * b.length };
  };
  return { fall: !!v, sk: d.sk, tips: ['pelvis', 'head', 'hand_R', 'hand_L', 'foot_R', 'foot_L'].map(at) };
}

function play(keys: number[], s: GameState, frames: number, each: (d: ReturnType<typeof draw>, s: GameState) => void, falls = new Falls()): void {
  for (let t = 0; t < frames; t++) {
    step(s, [keys[t - 4] ?? 0, 0]);
    each(draw(falls, s), s);
  }
}

describe('半物理倒地', () => {
  for (const [name, keys, gap, hp] of [['扫腿', SWEEP, 70, 0], ['升龙', DRAGON, 50, 0], ['升龙 KO', DRAGON, 50, 1]] as const) {
    it(`${name}：连得上、不钻地、膝肘不反折，躺下后安静下来`, () => {
      let prev: ReturnType<typeof draw> | null = null;
      let fell = 0;
      let still = 0;
      play([...keys], fight(gap, hp || undefined), 170, (d, s) => {
        const f = s.fighters[1];
        d.tips.forEach((p, i) => {
          expect(Number.isFinite(p.x + p.y)).toBe(true);
          if (d.fall) expect(p.y).toBeGreaterThan(-12);
          // 一帧里手脚最多挪这么多：换画法的那几帧不跳
          if (prev && (d.fall || prev.fall)) expect(Math.hypot(p.x - prev.tips[i].x, p.y - prev.tips[i].y), `${f.state} ${f.stateFrame} #${i}`).toBeLessThan(40);
        });
        if (d.fall) {
          fell++;
          for (const [b, [lo, hi]] of Object.entries(JOINT_LIMITS)) {
            const local = ((((d.sk[b].angle - d.sk[b.replace('shin', 'thigh').replace('forearm', 'upper_arm')].angle) % 360) + 540) % 360) - 180;
            expect(local, `${b} ${f.state} ${f.stateFrame}`).toBeGreaterThan(lo - 25);
            expect(local, `${b} ${f.state} ${f.stateFrame}`).toBeLessThan(hi + 25);
          }
        }
        if (hp && f.state === 'ko' && f.y === 0 && f.stateFrame > 110 && prev) still = Math.max(still, ...d.tips.map((p, i) => Math.hypot(p.x - prev!.tips[i].x, p.y - prev!.tips[i].y)));
        prev = d;
      });
      expect(fell).toBeGreaterThan(40);
      expect(still).toBeLessThan(1);
    });
  }

  it('不改对局：画不画结果都一样', () => {
    const a = fight(70);
    const b = fight(70);
    play(SWEEP, a, 120, () => {});
    for (let t = 0; t < 120; t++) step(b, [SWEEP[t - 4] ?? 0, 0]);
    expect(a).toEqual(b);
  });

  it('看得出是扫腿还是升龙', () => {
    const style = (keys: number[], gap: number) => {
      const s = fight(gap);
      for (let t = 0; t < 60; t++) {
        step(s, [keys[t - 4] ?? 0, 0]);
        if (s.fighters[1].state === 'airHit') return hitStyleOf(s, 1).style;
      }
      return '';
    };
    expect(style(SWEEP, 70)).toBe('low');
    expect(style(DRAGON, 50)).toBe('up');
  });

  it('回滚后发现没打中：几帧内收回照常的姿势', () => {
    const falls = new Falls();
    const s = fight(70);
    let before: GameState | null = null;
    for (let t = 0; t < 40 && s.fighters[1].stateFrame + (s.fighters[1].state === 'airHit' ? 100 : 0) < 112; t++) {
      if (s.fighters[1].state !== 'airHit') before = structuredClone(s);
      step(s, [SWEEP[t - 4] ?? 0, 0]);
      draw(falls, s);
    }
    expect(s.fighters[1].state).toBe('airHit');
    // 换成「没打中」的那条线，追到同一帧再画
    const alt = before!;
    alt.fighters[0].x -= 200 * SUB;
    while (alt.frame < s.frame + 1) step(alt, [0, 0]);
    expect(draw(falls, alt).fall).toBe(true);
    let last = true;
    for (let i = 0; i < 8; i++) {
      step(alt, [0, 0]);
      last = draw(falls, alt).fall;
    }
    expect(last).toBe(false);
  });

  it('一上来就躺着（重放跳到中间）：用照旧的姿势', () => {
    const s = fight(70);
    for (let t = 0; t < 60 && s.fighters[1].state !== 'knockdown'; t++) step(s, [SWEEP[t - 4] ?? 0, 0]);
    expect(s.fighters[1].state).toBe('knockdown');
    const falls = new Falls();
    expect(draw(falls, s).fall).toBe(false);
    step(s, [0, 0]);
    expect(draw(falls, s).fall).toBe(false);
  });
});
