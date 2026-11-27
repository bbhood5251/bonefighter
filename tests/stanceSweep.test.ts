import { describe, expect, it } from 'vitest';
import { MOVES, moveTotal } from '../src/data/moves';
import { itemsBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';

// 下重脚按站姿区分：空手道 / 剑客用扫堂腿；忍者两段先近后远；拳击近距离扫拳；重装撑地横踢（远、慢）；铁舞回旋扫腿（中距离、收招快）。

const build = (stance?: string): FighterBuild => itemsBuild([], [], undefined, stance);
const sweepOf = (stance?: string) => build(stance).normals.crouch.HK;

/** P1 在距离 gap 处蹲下按重脚，返回 P1 打出的事件和打完后 P2 的状态 */
function sweep(stance: string | undefined, gap: number, frames = 60) {
  const s = createGame([build(stance), build()]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  const ev: HitEvent[] = [];
  const states: string[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [t === 0 ? IN.DOWN | IN.HK : IN.DOWN, 0]);
    ev.push(...s.events.filter((e) => e.attacker === 0));
    states.push(s.fighters[1].state);
  }
  return { hits: ev.filter((e) => e.kind === 'hit'), states };
}

describe('站姿专属的下重脚', () => {
  it('每个站姿的下重脚', () => {
    expect(sweepOf()).toBe('c_hk');
    expect(sweepOf('karate')).toBe('c_hk_karate');
    expect(sweepOf('sword')).toBe('c_hk');
    expect(sweepOf('ninja')).toBe('c_hk_ninja');
    expect(sweepOf('boxing')).toBe('c_hk_boxing');
    expect(sweepOf('heavy')).toBe('c_hk_heavy');
    expect(sweepOf('ironwaltz')).toBe('c_hk_waltz');
    for (const id of ['c_hk_karate', 'c_hk_ninja', 'c_hk_boxing', 'c_hk_heavy', 'c_hk_waltz']) {
      expect(MOVES[id].level, id).toBe('low');
      expect(MOVES[id].knockdown, id).toBe(true);
    }
  });

  it('忍者：两段，第一下钉住不倒，第二下踢倒', () => {
    const { hits, states } = sweep('ninja', 90);
    expect(hits.map((e) => e.move)).toEqual(['c_hk_ninja', 'c_hk_ninja']);
    const second = states.findIndex((st) => st === 'airHit' || st === 'knockdown');
    expect(second).toBeGreaterThan(0);
    // 第二下之前对手一直站着挨打（hitstun），没被打倒
    expect(states.slice(0, second).filter((st) => st === 'airHit' || st === 'knockdown')).toHaveLength(0);
    expect(states.slice(0, second)).toContain('hitstun');
  });

  it('忍者：先近再远——第一下够不着的距离，第二下照样扫得到', () => {
    const { hits } = sweep('ninja', 140);
    expect(hits.length).toBe(1);
    // 扫堂腿在这个距离打不到
    expect(sweep(undefined, 140).hits).toHaveLength(0);
  });

  it('拳击：距离近——扫堂腿打得到的距离扫拳够不着，贴近才行', () => {
    expect(sweep(undefined, 115).hits).toHaveLength(1);
    expect(sweep('boxing', 115).hits).toHaveLength(0);
    expect(sweep('boxing', 80).hits).toHaveLength(1);
  });

  it('重装：距离最远、收招最慢', () => {
    expect(sweep('heavy', 150).hits).toHaveLength(1);
    expect(sweep(undefined, 150).hits).toHaveLength(0);
    const totals = ['c_hk', 'c_hk_ninja', 'c_hk_boxing', 'c_hk_waltz'].map((id) => moveTotal(MOVES[id]));
    expect(moveTotal(MOVES.c_hk_heavy)).toBeGreaterThan(Math.max(...totals));
    expect(MOVES.c_hk_heavy.recovery).toBeGreaterThan(MOVES.c_hk.recovery);
  });

  it('铁舞：距离适中（比扫堂腿稍远、比重装近），收招比扫堂腿快', () => {
    expect(sweep('ironwaltz', 128).hits).toHaveLength(1);
    expect(sweep('ironwaltz', 150).hits).toHaveLength(0);
    expect(MOVES.c_hk_waltz.recovery).toBeLessThan(MOVES.c_hk.recovery);
    expect(moveTotal(MOVES.c_hk_waltz)).toBeLessThan(moveTotal(MOVES.c_hk));
  });

  it('忍者：第一下用左脚、第二下换右脚，两只脚各自都在当时的判定框里', async () => {
    const { poseFighter } = await import('../src/render/fighterPose');
    const { limbTip } = await import('../src/render/ik');
    const { clipMeta, strikeLimb } = await import('../src/render/animations');
    const { stanceById } = await import('../src/render/stances');
    const { hitboxesAt } = await import('../src/data/moves');
    const { BASE_BUILD } = await import('../src/logic/build');
    const { createGame } = await import('../src/logic/sim');
    const m = MOVES.c_hk_ninja;
    const meta = clipMeta('c_hk_ninja');
    expect(strikeLimb(meta, m.startup - 1)).toBe('leg_L');
    expect(strikeLimb(meta, 13)).toBe('leg_R');
    for (const frame of [m.startup - 1, 9, 13, 16]) {
      const f = { ...createGame().fighters[0], state: 'attack' as const, crouching: true, move: { id: m.id, frame, contact: false, hit: false, armored: false } };
      const fp = poseFighter(f, BASE_BUILD, stanceById('ninja'));
      const tip = limbTip(fp.sk, strikeLimb(meta, frame)!);
      const box = hitboxesAt(m, frame)[0];
      const x = tip.x + fp.px;
      const y = fp.py - tip.y;
      expect(x, `f${frame} x=${x.toFixed(1)}`).toBeGreaterThanOrEqual(box.x - 1);
      expect(x, `f${frame} x=${x.toFixed(1)}`).toBeLessThanOrEqual(box.x + box.w + 1);
      expect(y, `f${frame} y=${y.toFixed(1)}`).toBeLessThanOrEqual(box.y + box.h + 1);
    }
  });
});
