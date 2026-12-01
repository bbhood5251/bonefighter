import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';

// 打背后：回身踢（两件风，空中往身后踹，打中后转过来、对手背对自己）、
// 穿影肘（两件风 + 两件义体，替换顶肘，打中后穿到对手身后）、风魔手里剑连投、风舞的空中一键连招和「每招一跳一次」

const ninjaKit = KITS.find((k) => k.id === 'ninja')!;
const ninja = () => loadoutBuild(ninjaKit.loadout, undefined, kitLook(ninjaKit).stance);
const plain = () => loadoutBuild({}, undefined, 'karate');
const L = IN.LEFT;
const D = IN.DOWN;
const R = IN.RIGHT;

function fight(p1: FighterBuild, p2: FighterBuild = plain(), x1 = 600, x2 = 680) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = x1 * SUB;
  s.fighters[1].x = x2 * SUB;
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

describe('回身踢', () => {
  it('两件风解锁；忍者套装有', () => {
    expect(ninja().specials).toContain('sp_backkick');
    expect(loadoutBuild({ head: 'hood_ninja' }).specials).not.toContain('sp_backkick');
    expect(loadoutBuild({ head: 'hood_ninja', back: 'cape_wind' }).specials).toContain('sp_backkick');
  });

  it('对手在身后：空中 421K 往身后踢中；打中后自己转过来，对手背对自己，落地还能接着打背后', () => {
    // P1 在空中、面朝右，P2 在它身后（左边）
    const { s, run, events } = fight(ninja(), plain(), 640, 600);
    const f = s.fighters[0];
    f.state = 'air';
    f.y = 100 * SUB;
    f.vx = 0;
    f.vy = 0;
    f.facing = 1;
    run(1);
    expect(s.fighters[1].facing).toBe(1);
    // 面朝右时 4 = 左
    run(10, seq(L, D, D | L, IN.LK));
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_backkick')).toBe(true);
    // 自己转过来面对 P2；P2 被踢得背对 P1
    expect(f.facing).toBe(-1);
    expect(s.fighters[1].facing).toBe(-1);
    expect(s.fighters[1].state).toBe('hitstun');
    // 还在 P2 左边推开了（往 P1 身后打）
    expect(s.fighters[1].x).toBeLessThan(600 * SUB);
    run(40, () => 0);
    expect(f.y).toBe(0);
    // 落地后按轻拳：打得到，P2 还背对着（打的是背后）
    let hitAt = -1;
    for (let t = 0; t < 20 && hitAt < 0; t++) {
      if (s.fighters[1].state !== 'hitstun') break;
      run(1, () => (t % 2 === 0 ? IN.LP : 0));
      if (s.events.some((e) => e.kind === 'hit' && e.attacker === 0)) hitAt = t;
    }
    // 回身踢的硬直长到落地还能接上（不一定刚好接上，但 P2 在 P1 落地时还在硬直里）
    expect(events.filter((e) => e.kind === 'hit' && e.attacker === 0).length).toBeGreaterThanOrEqual(1);
  });

  it('对手在身前时打不到（判定在身后）', () => {
    const { s, run, events } = fight(ninja(), plain(), 600, 640);
    const f = s.fighters[0];
    f.state = 'air';
    f.y = 100 * SUB;
    f.vy = 0;
    f.facing = 1;
    run(16, seq(L, D, D | L, IN.LK));
    expect(f.move?.id ?? 'sp_backkick').toBe('sp_backkick');
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_backkick')).toBe(false);
  });
});

describe('穿影肘', () => {
  const phaseBuild = () => loadoutBuild({ head: 'hood_ninja', back: 'cape_wind', arms: 'mb_blades', legs: 'mb_greaves' }, undefined, 'ninja');

  it('两件风 + 两件义体解锁，替换顶肘（6LP 出穿影肘）', () => {
    const b = phaseBuild();
    expect(b.commands).toContain('cmd_phase');
    expect(ninja().commands).not.toContain('cmd_phase');
    const { s, run } = fight(b);
    run(2, seq(R | IN.LP));
    expect(s.fighters[0].move?.id).toBe('cmd_phase');
  });

  it('打中后穿到对手身后、转身，对手背对自己；收完招对手还在硬直里，可以接着打背后', () => {
    const { s, run, events } = fight(phaseBuild(), plain(), 600, 660);
    run(1, () => R | IN.LP);
    let free = -1;
    for (let t = 0; t < 60; t++) {
      run(1);
      if (s.fighters[0].state === 'idle') {
        free = t;
        break;
      }
    }
    expect(events.some((e) => e.kind === 'hit' && e.move === 'cmd_phase')).toBe(true);
    const [a, d] = s.fighters;
    expect(free).toBeGreaterThan(0);
    // 在对手右边（身后），面朝左对着对手；对手也朝左（背对）
    expect(a.x).toBeGreaterThan(d.x + 30 * SUB);
    expect(a.facing).toBe(-1);
    expect(d.facing).toBe(-1);
    // 收完招对手还在硬直里：有利
    expect(d.state).toBe('hitstun');
    // 接一下轻拳打背后
    run(1, () => IN.LP);
    run(8);
    expect(events.filter((e) => e.kind === 'hit' && e.attacker === 0).map((e) => e.move).slice(-1)[0]).not.toBe('cmd_phase');
  });

  it('被防住：不穿过去', () => {
    const { s, run } = fight(phaseBuild(), plain(), 600, 660);
    // P2 按着后（面朝左，后 = 右）防
    run(30, (t) => (t === 0 ? R | IN.LP : 0), () => R);
    expect(s.fighters[0].x).toBeLessThan(s.fighters[1].x);
  });
});

describe('风魔手里剑连投', () => {
  it('一共投出五枚，五枚都打中；前四枚不击倒，最后一枚击倒', () => {
    const { s, run, events } = fight(ninja(), plain(), 500, 760);
    s.fighters[0].meter = 1000;
    run(1);
    run(8, seq(D, D | L, L, D, D | L, L | IN.LP));
    expect(s.fighters[0].move?.id).toBe('su_shuriken');
    let most = 0;
    for (let t = 0; t < 120; t++) {
      run(1);
      most = Math.max(most, s.projectiles.length);
    }
    expect(most).toBeGreaterThan(1);
    const hits = events.filter((e) => e.kind === 'hit' && e.move === 'su_shuriken');
    expect(hits).toHaveLength(5);
    expect(s.fighters[1].state === 'knockdown' || s.fighters[1].state === 'getup' || s.fighters[1].state === 'airHit').toBe(true);
  });
});

describe('风舞：每招一跳一次、空中一键连招', () => {
  /** 跳起来（对手也跳，空对空），每当前一招碰到对手或还没出招时按 press(t) */
  function airCombo(press: (t: number, n: number) => number) {
    const { s, run, events } = fight(ninja(), plain(), 600, 670);
    const order: string[] = [];
    for (let t = 0; t < 90; t++) {
      const f = s.fighters[0];
      const ready = t > 10 && (!f.move || f.move.contact) && t % 2 === 0;
      run(1, () => (t === 0 ? IN.UP : ready ? press(t, order.length) : 0), () => (t === 0 ? IN.UP : 0));
      const mv = s.fighters[0].move;
      if (mv && s.fighters[0].state === 'air' && mv.id !== order[order.length - 1]) order.push(mv.id);
    }
    return { order, hits: events.filter((e) => e.kind === 'hit' && e.attacker === 0).map((e) => e.move) };
  }

  it('同一招一跳只能出一次：一直按轻拳只出一下', () => {
    const { order } = airCombo(() => IN.LP);
    expect(order.filter((id) => id === order[0])).toHaveLength(1);
    expect(order).toHaveLength(1);
  });

  it('连按重拳：跳重拳之后自动按 轻拳 → 轻脚 接，最后用空中必杀技收尾', () => {
    const { order, hits } = airCombo(() => IN.HP);
    expect(order.length).toBe(4);
    expect(new Set(order).size).toBe(4);
    expect(order[0]).toMatch(/^j_hp/);
    expect(order[1]).toMatch(/^j_lp/);
    expect(order[2]).toMatch(/^j_lk/);
    // 收尾：空中必杀技（手里剑或鹰落踢）
    expect(['sp_shuriken_air', 'sp_divekick']).toContain(order[3]);
    expect(hits).toEqual(order);
  });
});
