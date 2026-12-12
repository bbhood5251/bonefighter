import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';
import { animate } from '../src/render/animator';

// 疾风忍者：手里剑（地上 / 空中 / 超必杀，都绑在手上）、风舞（四件风：一跳出好几次空中攻击，空中普通技互相取消）、往后跳往后翻

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const build = (...ids: string[]) => itemsBuild(ids.map(item), []);
const ninja = () => loadoutBuild(KITS.find((k) => k.id === 'ninja')!.loadout);
const D = IN.DOWN;
const L = IN.LEFT;
const R = IN.RIGHT;

function setup(p1 = ninja(), p2 = build(), gap = 80) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 600 * SUB;
  s.fighters[1].x = (600 + gap) * SUB;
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

describe('解锁', () => {
  it('手里剑三招都绑在手上；风刃、风神斩不再有', () => {
    const b = ninja();
    expect(b.specials).toEqual(expect.arrayContaining(['sp_shuriken', 'sp_shuriken_air', 'su_shuriken']));
    expect(b.specials).not.toContain('sp_windblade');
    expect(b.specials).not.toContain('su_tempest');
    // 没有风手甲：一招手里剑都没有
    const noHands = build('hood_ninja', 'wraps_wind', 'boots_wind', 'cape_wind');
    expect(noHands.specials.filter((id) => id.includes('shuriken'))).toEqual([]);
  });

  it('风舞：四件风装备才有', () => {
    expect(ninja().passives).toContain('air_dance');
    expect(build('gloves_wind', 'hood_ninja', 'wraps_wind', 'boots_wind').passives).toContain('air_dance');
    expect(build('gloves_wind', 'hood_ninja', 'wraps_wind').passives).not.toContain('air_dance');
  });
});

describe('空中手里剑', () => {
  it('空中斜着往下飞，打中站着的对手，落地就没了', () => {
    const { s, run, events } = setup(ninja(), build(), 260);
    run(16, (t) => (t === 0 ? IN.UP : 0));
    expect(s.fighters[0].state).toBe('air');
    run(3, seq(D, D | L, L | IN.LP));
    expect(s.fighters[0].move?.id).toBe('sp_shuriken_air');
    run(6);
    expect(s.projectiles).toHaveLength(1);
    expect(s.projectiles[0].vy).toBeLessThan(0);
    const y0 = s.projectiles[0].y;
    run(2);
    if (s.projectiles.length) expect(s.projectiles[0].y).toBeLessThan(y0);
    run(40);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_shuriken_air')).toBe(true);
  });

  it('打空了碰到地面就消失', () => {
    const { s, run } = setup(ninja(), build(), 700);
    run(16, (t) => (t === 0 ? IN.UP : 0));
    run(3, seq(D, D | L, L | IN.LP));
    run(6);
    expect(s.projectiles).toHaveLength(1);
    run(40);
    expect(s.projectiles).toHaveLength(0);
  });
});

describe('风舞', () => {
  /** 原地跳起，到快最高点时按 btns 里的键，每个键之间隔 gapFrames 帧 */
  function airPresses(b: ReturnType<typeof build>, btns: number[], gapFrames: number) {
    const { s, run } = setup(b, build(), 400);
    run(8, (t) => (t === 0 ? IN.UP : 0));
    const used: string[] = [];
    for (const btn of btns) {
      run(1, () => btn);
      if (s.fighters[0].move && !used.includes(s.fighters[0].move.id)) used.push(s.fighters[0].move.id);
      run(gapFrames - 1);
    }
    return used;
  }

  it('没有风舞：一跳只能出一次空中攻击', () => {
    const b = build('gloves_wind', 'hood_ninja');
    expect(airPresses(b, [IN.LP, IN.LK, IN.HP], 12)).toHaveLength(1);
  });

  it('有风舞：前一招收完还能再出（一跳最多 4 次）', () => {
    const b = ninja();
    const s = setup(b, build(), 400);
    s.run(6, (t) => (t === 0 ? IN.UP : 0));
    let n = 0;
    let last = '';
    for (let t = 0; t < 60 && s.s.fighters[0].state === 'air'; t++) {
      // 招收完就按下一个键（轻拳 / 轻脚轮流，按下的那一帧才算）
      const f = s.s.fighters[0];
      const btn = !f.move ? (n % 2 ? IN.LK : IN.LP) : 0;
      s.run(1, () => btn);
      const id = s.s.fighters[0].move?.id ?? '';
      if (s.s.fighters[0].move?.frame === 0 && id) {
        n++;
        last = id;
      }
      s.run(1);
    }
    expect(last).not.toBe('');
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(4);
  });

  it('空中连段：跳轻拳 → 跳轻脚 → 跳重拳 → 跳重脚，四下都打中；第五次出不了', () => {
    const { s, run, events } = setup(ninja(), build(), 70);
    const btns = [IN.LP, IN.LK, IN.HP, IN.HK, IN.LP];
    const order: string[] = [];
    let k = 0;
    for (let t = 0; t < 80; t++) {
      const f = s.fighters[0];
      // 跳起来以后：还没出招，或者这一招碰到对手了，就按下一个键
      const ready = t > 10 && (!f.move || f.move.contact) && t % 2 === 0 && k < btns.length;
      // 两边都按住上（普通跳，空对空）
      run(1, () => (t < 5 ? IN.UP : ready ? btns[k] : 0), () => (t < 5 ? IN.UP : 0));
      const mv = s.fighters[0].move;
      if (mv && s.fighters[0].state === 'air' && mv.id !== order[order.length - 1]) {
        order.push(mv.id);
        k++;
      }
    }
    expect(order).toEqual(['j_lp', 'j_lk', 'j_hp', 'j_hk']);
    expect(events.filter((e) => e.kind === 'hit' && e.attacker === 0).map((e) => e.move)).toEqual(order);
  });

  it('没有风舞：空中普通技打中后不能取消接另一个空中普通技', () => {
    const { s, run, events } = setup(build('gloves_wind', 'hood_ninja'), build(), 70);
    for (let t = 0; t < 60; t++) {
      const f = s.fighters[0];
      const btn = t > 10 && t % 2 === 0 ? (f.move?.contact ? IN.LK : IN.LP) : 0;
      run(1, () => (t === 0 ? IN.UP : btn), () => (t === 0 ? IN.UP : 0));
    }
    expect(events.filter((e) => e.kind === 'hit' && e.attacker === 0).map((e) => e.move)).toEqual(['j_lp']);
  });

  it('打中不会把自己托高：跳入打中站着的对手，照常落地，落地马上能接着打', () => {
    const { s, run, events } = setup(ninja(), build(), 270);
    const a = s.fighters[0];
    // 往前跳（按住上撑满起跳准备），下落时出跳重脚
    let vyAtHit: number | null = null;
    for (let t = 0; t < 60 && vyAtHit === null; t++) {
      const press = a.state === 'air' && a.vy < 0 && a.y < 175 * SUB && !a.move ? IN.HK : 0;
      run(1, () => (t < 5 ? IN.UP | R : press));
      if (events.some((e) => e.kind === 'hit' && e.attacker === 0)) vyAtHit = a.vy;
    }
    expect(vyAtHit).not.toBeNull();
    // 还在往下落（没被往上托）
    expect(vyAtHit!).toBeLessThanOrEqual(0);
    let maxY = a.y;
    // 落地后马上出轻拳，接得上（对手还在硬直里）
    for (let t = 0; t < 40 && events.filter((e) => e.kind === 'hit' && e.attacker === 0).length < 2; t++) {
      run(1, () => (a.state !== 'air' && t % 2 === 0 ? IN.LP : 0));
      if (a.state === 'air' && a.hitstop === 0) maxY = Math.max(maxY, a.y);
    }
    const hits = events.filter((e) => e.kind === 'hit' && e.attacker === 0);
    expect(hits).toHaveLength(2);
    expect(hits[1].combo).toBe(2);
  });
});

describe('往后跳往后翻', () => {
  it('忍者往后跳播后空翻，往前跳播前空翻', () => {
    const b = ninja();
    const back = setup(b);
    back.run(8, (t) => (t === 0 ? IN.UP | L : 0));
    expect(back.s.fighters[0].state).toBe('air');
    const rates = { fwd: 1, back: 1, run: 1, backdash: 1 };
    expect(animate(back.s.fighters[0], rates, b, undefined, 'jump_flip').clip).toBe('jump_flip_back');
    const fwd = setup(b, build(), 300);
    fwd.run(8, (t) => (t === 0 ? IN.UP | R : 0));
    expect(animate(fwd.s.fighters[0], rates, b, undefined, 'jump_flip').clip).toBe('jump_flip');
  });
});
