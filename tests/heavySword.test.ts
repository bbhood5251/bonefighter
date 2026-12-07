import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, isActionable, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';

// 重装的两招大剑技（重量 ≥ 45、背着利刃）：问天（623P，对空，挑住甩到身后）、压制（空中 214P，下劈到落地 + 砸地崩人）

const kitOf = (id: string) => KITS.find((k) => k.id === id)!;
const kit = (id: string) => loadoutBuild(kitOf(id).loadout, undefined, kitLook(kitOf(id)).stance);
const plain = () => loadoutBuild({}, undefined, 'karate');
const R = IN.RIGHT;
const L = IN.LEFT;
const D = IN.DOWN;
/** 面朝右：623P */
const WENTIAN = (t: number) => [R, D, D | R | IN.LP][t] ?? 0;
/** 面朝右：214P */
const SUPPRESS = (t: number) => [D, D | L, L | IN.LP][t] ?? 0;

function fight(p1: FighterBuild, p2: FighterBuild, gap: number) {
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

describe('解锁', () => {
  it('重装套装（重量 ≥ 45、背着大剑）两招都有；驱魔士背着剑但太轻，都没有', () => {
    const j = kit('juggernaut');
    expect(j.specials).toEqual(expect.arrayContaining(['sp_wentian', 'sp_suppress']));
    // 飞身蹬还在 623K 上，没被问天挤掉
    expect(j.specials).toContain('sp_dropkick');
    const ex = kit('exorcist');
    expect(ex.specials).not.toContain('sp_wentian');
    expect(ex.specials).not.toContain('sp_suppress');
    expect(loadoutBuild({ ...kitOf('juggernaut').loadout, back: undefined }).specials).not.toContain('sp_wentian');
  });
});

describe('问天', () => {
  it('朝前上方 45 度刺：判定沿着剑身从身前斜着往上排', () => {
    const [tip, mid, guard] = MOVES.sp_wentian.hitboxes;
    expect(tip.x).toBeGreaterThan(mid.x);
    expect(tip.y).toBeGreaterThan(mid.y);
    expect(mid.x).toBeGreaterThan(guard.x);
    // 45 度：往前多少就往上多少
    expect(tip.x - guard.x).toBe(tip.y - guard.y);
    expect(tip.w).toBe(guard.w);
    expect(MOVES.sp_wentian.invuln).toBeDefined();
  });

  it('刺中空中的对手：挑在剑尖上（拆不掉），抡过头顶甩到身后', () => {
    const { s, run, events } = fight(kit('juggernaut'), plain(), 80);
    const hp = s.fighters[1].hp;
    // 对手悬在身前上方（每帧摆回去，等于正好跳到剑尖上）
    const hang = () => {
      if (s.fighters[1].state === 'idle' || s.fighters[1].state === 'air') {
        Object.assign(s.fighters[1], { state: 'air', y: 110 * SUB, vy: 0, vx: 0, x: 580 * SUB });
      }
    };
    for (let t = 0; t < 14 && !events.some((e) => e.kind === 'grab'); t++) {
      hang();
      run(1, (k) => WENTIAN(t + k));
    }
    expect(events.some((e) => e.kind === 'grab' && e.move === 'sp_wentian')).toBe(true);
    expect(s.fighters[1].state).toBe('thrown');
    // 挑住期间按投技键拆不掉
    run(6, () => 0, () => IN.LP | IN.LK);
    expect(s.fighters[1].state).toBe('thrown');
    for (let t = 0; t < 40 && s.fighters[1].state === 'thrown'; t++) run(1);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_wentian')).toBe(true);
    expect(s.fighters[1].hp).toBeLessThan(hp);
    // 甩到了身后，往身后飞
    expect(Math.sign(s.fighters[1].x - s.fighters[0].x)).toBe(-s.fighters[0].facing);
    expect(s.fighters[1].state).toBe('airHit');
    expect(Math.sign(s.fighters[1].vx)).toBe(-s.fighters[0].facing);
  });

  it('刺空了收招很长', () => {
    const m = MOVES.sp_wentian;
    expect(m.recovery).toBeGreaterThanOrEqual(25);
    expect(m.blockstun - m.recovery).toBeLessThan(-10);
  });
});

describe('压制', () => {
  /** 跳起来，过了最高点附近搓 214P */
  function jumpSuppress(gap: number, p2 = plain()) {
    const f = fight(kit('juggernaut'), p2, gap);
    f.run(1, () => IN.UP);
    f.run(10);
    f.run(3, SUPPRESS);
    return f;
  }

  it('空中下劈一直劈到落地，落地接着砸地', () => {
    const { s, run, events } = jumpSuppress(400);
    expect(s.fighters[0].move?.id).toBe('sp_suppress');
    for (let t = 0; t < 60 && s.fighters[0].move?.id !== 'fx_suppress_quake'; t++) run(1);
    expect(s.fighters[0].move?.id).toBe('fx_suppress_quake');
    expect(s.fighters[0].y).toBe(0);
    expect(events.some((e) => e.kind === 'hit')).toBe(false);
  });

  it('劈中站着的对手，落地的冲击波把人崩起来，自己先恢复行动、对手还在空中（能追打）', () => {
    const { s, run, events } = jumpSuppress(90);
    for (let t = 0; t < 60 && !events.some((e) => e.move === 'fx_suppress_quake' && e.kind === 'hit'); t++) run(1);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_suppress')).toBe(true);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'fx_suppress_quake')).toBe(true);
    expect(s.fighters[1].state).toBe('airHit');
    for (let t = 0; t < 60 && !isActionable(s.fighters[0]); t++) run(1);
    expect(isActionable(s.fighters[0])).toBe(true);
    expect(s.fighters[1].y).toBeGreaterThan(60 * SUB);
  });

  it('砸地前后都崩得到（身后的人也算）；中段，站着蹲着都防得住', () => {
    const box = MOVES.fx_suppress_quake.hitboxes[0];
    expect(box.x).toBeLessThan(-80);
    expect(box.x + box.w).toBeGreaterThan(80);
    expect(MOVES.fx_suppress_quake.level).toBe('mid');
    expect(MOVES.sp_suppress.level).toBe('high');
  });
});
