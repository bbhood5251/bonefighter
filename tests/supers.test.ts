import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { DEFAULT_LOADOUTS, getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { cloneState, createGame, hashState, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 超必杀升级：多段命中、投技超必杀、空中超必杀；空中普通技打中后取消接空中必杀技。

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const BAR = CHAR.meterBar;
const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const fire = () => loadoutBuild(DEFAULT_LOADOUTS[0]);
const kit = (id: string) => loadoutBuild(KITS.find((k) => k.id === id)!.loadout);
const qcf2 = (btn: number) => [D, D | R, R, D, D | R, R | btn];
const qcb2 = (btn: number) => [D, D | L, L, D, D | L, L | btn];

function fight(b0: FighterBuild, gap = 90, b1: FighterBuild = itemsBuild([], [])): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

function run(s: GameState, inputs: number[], frames: number, p2: number | ((t: number) => number) = 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, typeof p2 === 'function' ? p2(t) : p2]);
    ev.push(...s.events);
  }
  return ev;
}

const hitsOf = (ev: HitEvent[], move: string) => ev.filter((e) => e.kind === 'hit' && e.move === move);
const total = (ev: HitEvent[]) => ev.reduce((t, e) => t + e.damage, 0);

describe('多段命中', () => {
  it('数据自洽：持续帧数够打完所有段；总伤害在超必杀的范围里', () => {
    for (const m of Object.values(MOVES).filter((x) => x.multi)) {
      const { count, gap, damage } = m.multi!;
      expect(m.active, m.id).toBeGreaterThanOrEqual((count - 1) * gap + 1);
      const sum = (count - 1) * damage + m.damage;
      // 普通技也可以多段（例如忍者的双段扫），伤害范围只约束超必杀
      if (!m.super) continue;
      expect(sum, m.id).toBeGreaterThanOrEqual(200);
      expect(sum, m.id).toBeLessThanOrEqual(m.super === 2 ? 440 : 300);
    }
  });

  it('爆裂拳：打满五段，前四段不击倒、最后一段击倒；伤害合计等于各段之和', () => {
    const s = fight(itemsBuild([], []));
    s.fighters[0].meter = BAR;
    const states: string[] = [];
    const ev: HitEvent[] = [];
    for (let t = 0; t < 120; t++) {
      step(s, [qcf2(IN.HP)[t] ?? 0, 0]);
      for (const e of s.events) {
        if (e.kind !== 'hit') continue;
        ev.push(e);
        states.push(s.fighters[1].state);
      }
    }
    expect(ev).toHaveLength(5);
    expect(states.slice(0, 4)).toEqual(['hitstun', 'hitstun', 'hitstun', 'hitstun']);
    expect(states[4]).toBe('airHit');
    const m = MOVES.su_burst;
    expect(ev.map((e) => e.damage)).toEqual([28, 28, 28, 28, 110]);
    expect(total(ev)).toBe(4 * m.multi!.damage + m.damage);
    expect(1000 - s.fighters[1].hp).toBe(total(ev));
    // 连击数一路数上去
    expect(ev.map((e) => e.combo)).toEqual([1, 2, 3, 4, 5]);
  });

  it('连击修正整招只算一次：接在连段后面，每一段都按同一个比例打折', () => {
    const s = fight(itemsBuild([], []), 70);
    s.fighters[0].meter = BAR;
    // 轻拳 ×2 → 爆裂拳：爆裂拳第一段是连击的第 3 下（90%）
    const ev = run(s, [IN.LP, 0, 0, 0, 0, 0, 0, 0, IN.LP, 0, ...qcf2(IN.HP)], 140);
    const burst = hitsOf(ev, 'su_burst');
    expect(burst).toHaveLength(5);
    const pct = burst[0].combo >= 3 ? 100 - 10 * (burst[0].combo - 2) : 100;
    expect(burst.map((e) => e.damage)).toEqual([...Array<number>(4).fill(Math.trunc((28 * pct) / 100)), Math.trunc((110 * pct) / 100)]);
  });

  it('被防住：每一段都要防，防住的一方不掉血；中途松开就挨打', () => {
    const blocked = fight(itemsBuild([], []));
    blocked.fighters[0].meter = BAR;
    const ev = run(blocked, qcf2(IN.HP), 120, R);
    expect(ev.filter((e) => e.kind === 'block' && e.move === 'su_burst')).toHaveLength(5);
    expect(blocked.fighters[1].hp).toBe(1000);

    const late = fight(itemsBuild([], []));
    late.fighters[0].meter = BAR;
    let blocks = 0;
    const ev2: HitEvent[] = [];
    for (let t = 0; t < 120; t++) {
      step(late, [qcf2(IN.HP)[t] ?? 0, blocks >= 2 ? 0 : R]);
      for (const e of late.events) {
        if (e.kind === 'block') blocks++;
        ev2.push(e);
      }
    }
    expect(blocks).toBe(2);
    expect(hitsOf(ev2, 'su_burst').length).toBeGreaterThanOrEqual(1);
    expect(late.fighters[1].hp).toBeLessThan(1000);
  });

  it('各个多段超必杀都能打满段数', () => {
    const cases: [string, FighterBuild, number[], number][] = [
      ['su_thousand', kit('waltz'), qcf2(IN.LK), 120],
      ['su_clawstorm', kit('blood'), qcf2(IN.LK), 140],
      ['su_inferno', kit('flame'), qcf2(IN.HP), 60],
    ];
    for (const [id, b, input, gap] of cases) {
      const s = fight(b, gap);
      s.fighters[0].meter = BAR;
      const hits = hitsOf(run(s, input, 140), id);
      expect(hits.length, id).toBe(MOVES[id].multi!.count);
    }
    // 两格的灭杀·极：六段
    const s = fight(itemsBuild([item('gauntlet_iron'), item('sword_back')], []), 80);
    s.fighters[0].meter = BAR * 2;
    expect(hitsOf(run(s, qcf2(IN.HP), 160), 'su_ultimate')).toHaveLength(6);
  });

  it('打死在中间的某一段就结束，不会鞭尸', () => {
    const s = fight(itemsBuild([], []));
    s.fighters[0].meter = BAR;
    s.fighters[1].hp = 40;
    const ev = run(s, qcf2(IN.HP), 120);
    expect(hitsOf(ev, 'su_burst')).toHaveLength(2);
    expect(s.fighters[1].state).toBe('ko');
  });

  it('确定性：同样的输入跑两遍，状态哈希一样；状态里只多了整数字段', () => {
    const a = fight(itemsBuild([], []));
    a.fighters[0].meter = BAR;
    const b = cloneState(a);
    run(a, qcf2(IN.HP), 90);
    run(b, qcf2(IN.HP), 90);
    expect(hashState(a)).toBe(hashState(b));
  });
});

describe('投技超必杀：碎岳投', () => {
  const heavy = () => kit('juggernaut');

  it('重型 ×2、力 ≥ 18 解锁；一格能量', () => {
    expect(heavy().specials).toContain('su_grave');
    expect(fire().specials).not.toContain('su_grave');
    expect(MOVES.su_grave.super).toBe(1);
    expect(MOVES.su_grave.damage).toBeGreaterThan(MOVES.sp_suplex.damage);
  });

  it('抓住防御中的对手：防不住、拆不了，伤害三百多，扣一格', () => {
    const s = fight(heavy(), 70);
    s.fighters[0].meter = BAR;
    // 对手一直按着后防御，被抓后狂按投技想拆
    const ev = run(s, qcb2(IN.HP), 140, (t) => (t < 30 ? R : R | IN.LP | (t % 2 ? IN.LK : 0)));
    expect(ev.some((e) => e.kind === 'super')).toBe(true);
    expect(ev.some((e) => e.kind === 'grab')).toBe(true);
    expect(ev.some((e) => e.kind === 'tech')).toBe(false);
    const hit = hitsOf(ev, 'su_grave');
    expect(hit).toHaveLength(1);
    expect(hit[0].damage).toBeGreaterThanOrEqual(300);
    expect(s.fighters[0].meter).toBeLessThan(BAR);
  });

  it('抓空：能量照扣，收招很长', () => {
    const s = fight(heavy(), 300);
    s.fighters[0].meter = BAR;
    const ev = run(s, qcb2(IN.HP), 30);
    expect(ev.some((e) => e.kind === 'grab')).toBe(false);
    expect(s.fighters[0].meter).toBe(0);
    expect(s.fighters[0].move?.id).toBe('su_grave');
  });

  it('没能量时同样的指令出不来', () => {
    const s = fight(heavy(), 70);
    run(s, qcb2(IN.HP), 12);
    expect(s.fighters[0].move?.id).not.toBe('su_grave');
  });
});

describe('空中超必杀：流星坠', () => {
  /** 原地跳起来，在空中第 at 帧开始搓指令 */
  function jumpAnd(s: GameState, at: number, input: number[], frames = 120, p2 = 0): HitEvent[] {
    const seq: number[] = [];
    for (let t = 0; t < 3; t++) seq[t] = IN.UP;
    input.forEach((v, k) => (seq[at + k] = v));
    return run(s, seq, frames, p2);
  }

  it('足部带「踢」、敏 ≥ 14 解锁', () => {
    expect(fire().specials).toContain('su_meteor');
    expect(itemsBuild([], []).specials).not.toContain('su_meteor');
    expect(MOVES.su_meteor.stance).toBe('air');
  });

  it('跳起来搓出来：定格、扣一格、砸中击倒，伤害两百多', () => {
    const s = fight(fire(), 60);
    s.fighters[0].meter = BAR;
    const ev = jumpAnd(s, 14, qcf2(IN.HK));
    expect(ev.some((e) => e.kind === 'super' && e.move === 'su_meteor')).toBe(true);
    const hit = hitsOf(ev, 'su_meteor');
    expect(hit).toHaveLength(1);
    expect(hit[0].damage).toBeGreaterThanOrEqual(200);
    expect(s.fighters[0].meter).toBeLessThan(BAR);
  });

  it('地面上搓同样的指令不会出空中超必杀；没能量时在空中也出不来', () => {
    const ground = fight(fire(), 200);
    ground.fighters[0].meter = BAR;
    run(ground, qcf2(IN.HK), 10);
    expect(ground.fighters[0].move?.id).not.toBe('su_meteor');
    const empty = fight(fire(), 60);
    const ev = jumpAnd(empty, 14, qcf2(IN.HK));
    expect(ev.some((e) => e.kind === 'super')).toBe(false);
  });
});

describe('空中取消', () => {
  it('空中普通技打中后可以接空中必杀技：跳重拳 → 流星坠', () => {
    const s = fight(fire(), 60);
    s.fighters[0].meter = BAR;
    // 直接把 P1 摆在对手面前的半空中，正在往下落
    Object.assign(s.fighters[0], { state: 'air', y: 100 * SUB, vy: -200, stateFrame: 10 });
    const hits: string[] = [];
    let queue: number[] = [IN.HP];
    let sent = false;
    for (let t = 0; t < 120; t++) {
      const f = s.fighters[0];
      // 跳重拳打中的顿帧里搓超必杀
      if (!sent && f.move?.id === 'j_hp' && f.move.contact) {
        queue = qcf2(IN.HK);
        sent = true;
      }
      step(s, [queue.shift() ?? 0, 0]);
      for (const e of s.events) if (e.kind === 'hit' && e.attacker === 0) hits.push(e.move!);
    }
    expect(hits).toEqual(['j_hp', 'su_meteor']);
  });

  it('没碰到对手不能取消；空中必杀技后面也不能再接', () => {
    const s = fight(fire(), 400);
    s.fighters[0].meter = BAR;
    const seq: number[] = [IN.UP, IN.UP, IN.UP];
    seq[12] = IN.HP;
    qcf2(IN.HK).forEach((v, k) => (seq[16 + k] = v));
    const moves = new Set<string>();
    for (let t = 0; t < 60; t++) {
      step(s, [seq[t] ?? 0, 0]);
      if (s.fighters[0].move) moves.add(s.fighters[0].move.id);
    }
    expect([...moves]).toEqual(['j_hp']);
  });
});
