import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';
import { SKILL_RULES } from '../src/data/skills';

// 打背后：回身踢（两件风，空中往身后踹，打中后转过来、对手背对自己）、
// 穿影投（两件风 + 两件义体，一格能量的投技超必杀，松手后穿到对手身后）、风魔手里剑连投、风舞的空中一键连招和「每招一跳一次」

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

describe('背刺（回身踢停用）', () => {
  it('两件风解锁背刺；回身踢的规则还在但停用，谁都解锁不了', () => {
    expect(ninja().commands).toContain('sp_backstab');
    expect(ninja().specials).not.toContain('sp_backkick');
    expect(SKILL_RULES.find((r) => r.id === 'backkick')!.disabled).toBe(true);
    expect(loadoutBuild({ head: 'hood_ninja' }).commands).not.toContain('sp_backstab');
    expect(loadoutBuild({ head: 'hood_ninja', back: 'cape_wind' }).commands).toContain('sp_backstab');
  });

  /** P1 在空中、面朝右，P2 在它身后（左边） */
  function crossedUp(x2 = 600) {
    const t = fight(ninja(), plain(), 650, x2);
    const f = t.s.fighters[0];
    f.state = 'air';
    f.y = 110 * SUB;
    f.vx = 300;
    f.vy = 0;
    f.facing = 1;
    t.run(1);
    return t;
  }

  it('对手在身后：空中 ← + 拳，一出手就转身，锤中对手；打中后贴近对手，落地还能接着打', () => {
    const { s, run, events } = crossedUp();
    const [a, d] = s.fighters;
    run(1, () => L | IN.HP);
    expect(a.move?.id).toBe('sp_backstab');
    // 转过身了：面朝左对着 P2
    expect(a.facing).toBe(-1);
    run(8);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_backstab')).toBe(true);
    const gapHit = Math.abs(a.x - d.x) / SUB;
    // 贴近：顿帧过后往对手那边靠，靠到两人中心相距 50 像素
    // 贴近：顿帧过后往对手那边靠，同时落地；落地马上按轻拳
    const before = events.filter((e) => e.kind === 'hit' && e.attacker === 0).length;
    for (let t = 0; t < 40 && events.filter((e) => e.kind === 'hit' && e.attacker === 0).length === before; t++) {
      run(1, () => (a.state !== 'air' && t % 2 === 0 ? IN.LP : 0));
    }
    // 靠到两人中心相距 50 像素左右
    const gapAfter = Math.abs(a.x - d.x) / SUB;
    expect(gapAfter).toBeLessThan(gapHit - 10);
    expect(gapAfter).toBeLessThanOrEqual(56);
    // 落地后接上了轻拳，对手还在硬直里（连段）
    const last = events.filter((e) => e.kind === 'hit' && e.attacker === 0).slice(-1)[0];
    expect(last.move).toMatch(/^s_lp/);
    expect(last.combo).toBe(2);
  });

  it('轻拳、重拳都行；← 加上下也算（↖ / ↙）', () => {
    for (const input of [L | IN.LP, L | IN.UP | IN.HP, L | D | IN.LP]) {
      const { s, run } = crossedUp();
      run(1, () => input);
      expect(s.fighters[0].move?.id).toBe('sp_backstab');
    }
  });

  it('不按后：照常出跳轻拳，不转身', () => {
    const { s, run } = crossedUp();
    run(1, () => IN.LP);
    expect(s.fighters[0].move?.id).not.toBe('sp_backstab');
    expect(s.fighters[0].facing).toBe(1);
  });

  it('打空了也转过身，不会贴近', () => {
    const { s, run, events } = crossedUp(300);
    const x0 = s.fighters[0].x;
    run(1, () => L | IN.LP);
    run(10);
    expect(events.some((e) => e.kind === 'hit')).toBe(false);
    expect(s.fighters[0].facing).toBe(-1);
    // 只有原来的飘移（往右），没有往对手那边贴
    expect(s.fighters[0].x).toBeGreaterThanOrEqual(x0);
  });
});

describe('穿影投', () => {
  const phaseBuild = () => loadoutBuild({ head: 'hood_ninja', back: 'cape_wind', arms: 'mb_blades', legs: 'mb_greaves' }, undefined, 'ninja');
  /** 面朝右：214214K */
  const PHASE_IN = seq(D, D | L, L, D, D | L, L | IN.LK);

  it('两件风 + 两件义体解锁一格能量的投技超必杀；垫步踢照旧', () => {
    const b = phaseBuild();
    expect(b.specials).toContain('su_phase');
    expect(b.commands).toContain('cmd_stepkick');
    expect(b.commands).not.toContain('cmd_phase');
    expect(ninja().specials).not.toContain('su_phase');
  });

  it('能量不够出不来', () => {
    const { s, run } = fight(phaseBuild(), plain(), 600, 660);
    s.fighters[0].meter = 900;
    run(7, PHASE_IN);
    expect(s.fighters[0].move?.id).not.toBe('su_phase');
  });

  it('扣住对手（防着也没用），松手后穿到对手身后、对手背对自己还在硬直里，接着打背后', () => {
    const { s, run, events } = fight(phaseBuild(), plain(), 600, 660);
    s.fighters[0].meter = 1000;
    // 对手一直蹲着防（不会走开）
    run(7, PHASE_IN, () => D | R);
    expect(s.fighters[0].move?.id).toBe('su_phase');
    expect(s.fighters[0].meter).toBe(0);
    let free = -1;
    for (let t = 0; t < 120; t++) {
      run(1, () => 0, () => D | R);
      if (s.fighters[0].state === 'idle') {
        free = t;
        break;
      }
    }
    expect(events.some((e) => e.kind === 'hit' && e.move === 'su_phase')).toBe(true);
    const [a, d] = s.fighters;
    expect(free).toBeGreaterThan(0);
    // 在对手右边（身后），面朝左；对手也朝左（背对），还在硬直里、没倒地
    expect(a.x).toBeGreaterThan(d.x + 30 * SUB);
    expect(a.facing).toBe(-1);
    expect(d.facing).toBe(-1);
    expect(d.state).toBe('hitstun');
    // 接一下站重拳打背后
    run(1, () => IN.HP);
    run(14);
    const last = events.filter((e) => e.kind === 'hit' && e.attacker === 0).slice(-1)[0];
    expect(last.move).not.toBe('su_phase');
    expect(last.combo).toBe(2);
  });

  it('抓空：对手跳开，收招很长', () => {
    const { s, run } = fight(phaseBuild(), plain(), 600, 660);
    s.fighters[0].meter = 1000;
    run(2, () => 0, () => IN.UP);
    run(5, seq(D, D | L, L, D, D | L, L | IN.LK), () => IN.UP);
    run(60);
    expect(s.fighters[1].hp).toBe(1000);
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
