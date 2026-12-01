import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { CLONE, cloneState, createGame, hashState, hurtboxes, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';

// 替身（四件风，421K）与分身术（五件风，两格能量，236236P）

const ninjaKit = KITS.find((k) => k.id === 'ninja')!;
const ninja = () => loadoutBuild(ninjaKit.loadout, undefined, kitLook(ninjaKit).stance);
const plain = () => loadoutBuild({}, undefined, 'karate');
const L = IN.LEFT;
const R = IN.RIGHT;
const D = IN.DOWN;

function fight(p1: FighterBuild = ninja(), p2: FighterBuild = plain(), gap = 200) {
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
const seq = (...xs: number[]) => (t: number) => xs[t] ?? 0;
/** 面朝右：421K = ← ↓ ↙ + 脚 */
const SUB_IN = seq(L, D, D | L, IN.LK);
/** 面朝右：236236P */
const CLONE_IN = seq(D, D | R, R, D, D | R, R | IN.HP);

describe('解锁', () => {
  it('四件风有替身，五件风有分身术；忍者套装两个都有', () => {
    expect(ninja().specials).toEqual(expect.arrayContaining(['sp_substitute', 'su_clone']));
    const four = loadoutBuild({ head: 'hood_ninja', hands: 'gloves_wind', legs: 'wraps_wind', feet: 'boots_wind' });
    expect(four.specials).toContain('sp_substitute');
    expect(four.specials).not.toContain('su_clone');
    expect(loadoutBuild({ head: 'hood_ninja', hands: 'gloves_wind', legs: 'wraps_wind' }).specials).not.toContain('sp_substitute');
  });
});

describe('替身', () => {
  it('花半格能量：自己原地隐身（打不到），替身往前大跳，落地变树枝', () => {
    const { s, run } = fight();
    s.fighters[0].meter = 500;
    run(4, SUB_IN);
    expect(s.fighters[0].move?.id).toBe('sp_substitute');
    const x0 = s.fighters[0].x;
    expect(s.fighters[0].meter).toBe(0);
    run(3);
    expect(s.decoys).toHaveLength(1);
    expect(hurtboxes(s.fighters[0], s.builds[0])).toEqual([]);
    expect(s.fighters[0].x).toBe(x0);
    run(10);
    const d = s.decoys![0];
    expect(d.y).toBeGreaterThan(50 * SUB);
    expect((d.x - x0) * 1).toBeGreaterThan(0);
    run(60);
    // 落地变成树枝，过一会儿没了
    expect(s.decoys!.every((x) => x.log !== undefined)).toBe(true);
    run(60);
    expect(s.decoys).toHaveLength(0);
  });

  it('能量不够出不来', () => {
    const { s, run } = fight();
    s.fighters[0].meter = 400;
    run(4, SUB_IN);
    expect(s.fighters[0].move?.id).not.toBe('sp_substitute');
  });

  it('替身被打中：变成树枝并炸开，炸到对手；那一下也打不到隐身的本体', () => {
    const { s, run, events } = fight(ninja(), plain(), 250);
    s.fighters[0].meter = 500;
    run(4, SUB_IN);
    // 替身落到对手身前时，对手出站重拳打它
    let hit = false;
    for (let t = 0; t < 70 && !hit; t++) {
      const d = s.decoys?.[0];
      const near = d && d.log === undefined && Math.abs(d.x - s.fighters[1].x) < 110 * SUB && d.y < 170 * SUB;
      run(1, () => 0, () => (near && s.fighters[1].state === 'idle' ? IN.HP : 0));
      hit = events.some((e) => e.kind === 'hit' && e.move === 'fx_sub_blast');
    }
    expect(hit).toBe(true);
    expect(s.decoys![0].blast).toBe(true);
    expect(s.fighters[1].hp).toBeLessThan(1000);
    expect(s.fighters[0].hp).toBe(s.builds[0].maxHp);
  });

  it('躲着的时候第 20 帧起能取消现身出招', () => {
    const { s, run } = fight();
    s.fighters[0].meter = 500;
    run(4, SUB_IN);
    run(10);
    run(1, () => IN.LP);
    expect(s.fighters[0].move?.id).toBe('sp_substitute');
    run(12);
    run(1, () => IN.HP);
    expect(s.fighters[0].move?.id).not.toBe('sp_substitute');
  });
});

describe('分身术', () => {
  it('两格能量：放出分身冲过去乱拳，打很多下，持续 3 秒后变树枝；自己放完就能动', () => {
    const { s, run, events } = fight(ninja(), plain(), 300);
    s.fighters[0].meter = 2000;
    run(7, CLONE_IN);
    expect(s.fighters[0].move?.id).toBe('su_clone');
    // 定格 + 出招
    run(70);
    expect(s.fighters[0].meter).toBe(0);
    expect(s.decoys?.some((d) => d.kind === 'clone')).toBe(true);
    expect(s.fighters[0].state).toBe('idle');
    run(CLONE.life);
    const hits = events.filter((e) => e.kind === 'hit' && e.move === 'fx_clone_punch');
    expect(hits.length).toBeGreaterThan(10);
    const dmg = 1000 - s.fighters[1].hp;
    expect(dmg).toBeGreaterThan(200);
    expect(dmg).toBeLessThan(500);
    run(60);
    expect(s.decoys).toHaveLength(0);
  });

  it('一格能量时同样的指令放别的超必杀（爆裂拳）', () => {
    const { s, run } = fight(ninja(), plain(), 300);
    s.fighters[0].meter = 1000;
    run(7, CLONE_IN);
    expect(s.fighters[0].move?.id).toBe('su_burst');
  });

  it('能防（防住了就一直被压着）', () => {
    const { s, run, events } = fight(ninja(), plain(), 300);
    s.fighters[0].meter = 2000;
    run(7, CLONE_IN);
    // 对手按着后防（面朝左，后 = 右）
    run(150, () => 0, () => R);
    expect(events.some((e) => e.kind === 'block' && e.move === 'fx_clone_punch')).toBe(true);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'fx_clone_punch')).toBe(false);
  });

  it('分身冲过来时被对手打中：变成树枝，不炸', () => {
    const { s, run, events } = fight(ninja(), plain(), 300);
    s.fighters[0].meter = 2000;
    run(7, CLONE_IN);
    let poofed = false;
    for (let t = 0; t < 200 && !poofed; t++) {
      const c = s.decoys?.find((d) => d.kind === 'clone');
      // 分身走到站轻拳够得着的地方（还没开始乱拳）就出轻拳
      const close = c && c.log === undefined && Math.abs(c.x - s.fighters[1].x) < 100 * SUB;
      run(1, () => 0, () => (close && s.fighters[1].state === 'idle' ? IN.LP : 0));
      poofed = !!s.decoys?.some((d) => d.kind === 'clone' && d.log !== undefined);
    }
    expect(poofed).toBe(true);
    expect(s.decoys!.find((d) => d.kind === 'clone')!.blast).toBeUndefined();
    expect(events.some((e) => e.kind === 'hit' && e.move === 'fx_sub_blast')).toBe(false);
  });

  it('确定性：复制状态后两边跑出同样的结果', () => {
    const { s, run } = fight(ninja(), plain(), 300);
    s.fighters[0].meter = 2000;
    run(7, CLONE_IN);
    run(30);
    const copy = cloneState(s);
    for (let t = 0; t < 120; t++) {
      step(s, [0, t % 7 === 0 ? IN.LP : 0]);
      step(copy, [0, t % 7 === 0 ? IN.LP : 0]);
    }
    expect(hashState(copy)).toBe(hashState(s));
  });
});
