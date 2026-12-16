import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { SKILL_RULES } from '../src/data/skills';
import { BASE_BUILD, BASE_STATS, addStats, computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { matchMotion } from '../src/logic/motion';
import { createGame, hurtboxes, isActionable, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

type Inputs = [number, number];

/**
 * 解锁全部招式（M3 起必杀技需要装备解锁，这里只测招式本身）。
 * 火焰地雷和旋风腿是同一个指令、地雷优先（见 skills.ts），这里要测的是旋风腿，所以不带地雷；地雷在 mage.test.ts 里测。
 * 破魔升斩和升龙同理（升斩优先），升斩在 exorcist.test.ts 里测；肩炮和波动同理（肩炮优先），肩炮在 powerArmor.test.ts 里测
 */
const BOSS_WHIPS = ['sp_jiehuafa', 'sp_wubian', 'sp_sibian', 'sp_sanbian', 's_hp_lianbian', 'sp_huajin', 'sp_danbian', 'sp_yunshou', 'sp_tongbi'];
const ALL = computeBuild(BASE_STATS, {
  // 大师马的五鞭系列（BOSS 专用）和混元太极的三招（太极站姿专用），都排在前面抢 236P / 214P，也不算进来，在 taichiWhips / hunyuan 的测试里测
  moves: SKILL_RULES.filter(
    (r) => r.kind === 'move' && r.grants !== 'sp_firemine' && r.grants !== 'sp_sword_rise' && r.grants !== 'sp_shoulder_cannon' && !BOSS_WHIPS.includes(r.grants!),
  ).map((r) => r.grants!),
  passives: [],
  normals: {},
  mods: [],
});

function fightAt(gapPx: number, builds: [FighterBuild, FighterBuild] = [ALL, ALL]): GameState {
  const s = createGame(builds);
  s.phase = 'fight';
  s.fighters[0].x = 600 * SUB;
  s.fighters[1].x = (600 + gapPx) * SUB;
  return s;
}

function play(s: GameState, seq: Inputs[]): void {
  for (const i of seq) step(s, i);
}

function hold(s: GameState, inputs: Inputs, frames: number): void {
  for (let i = 0; i < frames; i++) step(s, inputs);
}

const R = IN.RIGHT;
const L = IN.LEFT;
const D = IN.DOWN;

describe('属性构建', () => {
  it('无装备时与基础参数一致', () => {
    expect(BASE_BUILD.maxHp).toBe(CHAR.maxHp);
    expect(BASE_BUILD.walkFwd).toBe(CHAR.walkFwd);
    expect(BASE_BUILD.jumpVy).toBe(CHAR.jumpVy);
    expect(BASE_BUILD.gravity).toBe(CHAR.gravity);
    expect(BASE_BUILD.dmgPct).toBe(100);
  });

  it('重装：更慢、更耐打、更难击退；轻装：更快、收招更短', () => {
    const heavy = computeBuild(addStats(BASE_STATS, { str: 0, agi: -4, end: 20, wgt: 35 }));
    const light = computeBuild(addStats(BASE_STATS, { str: 0, agi: 20, end: 0, wgt: 3 }));
    expect(heavy.walkFwd).toBeLessThan(BASE_BUILD.walkFwd);
    expect(heavy.maxHp).toBe(1200);
    expect(heavy.pushTakenPct).toBeLessThan(100);
    expect(heavy.jumpVy).toBeLessThan(BASE_BUILD.jumpVy);
    expect(light.walkFwd).toBeGreaterThan(BASE_BUILD.walkFwd);
    expect(light.recoveryCut).toBe(2);
  });

  it('力量提高伤害', () => {
    const strong = computeBuild(addStats(BASE_STATS, { str: 20, agi: 0, end: 0, wgt: 0 }));
    const s = fightAt(60, [strong, BASE_BUILD]);
    step(s, [IN.HP, 0]);
    hold(s, [0, 0], 20);
    expect(s.fighters[1].hp).toBe(1000 - Math.trunc((90 * strong.dmgPct) / 100));
  });

  it('体力上限随耐力变化并在回合开始时生效', () => {
    const tank = computeBuild(addStats(BASE_STATS, { str: 0, agi: 0, end: 15, wgt: 0 }));
    const s = createGame([tank, BASE_BUILD]);
    expect(s.fighters[0].hp).toBe(1150);
  });
});

describe('搓招解析', () => {
  // inputs[0] 为最新帧
  it('236 允许夹杂方向，顺序错误不认', () => {
    expect(matchMotion([R | IN.LP, R, R | D, D | R, D], 1, '236', 0, 12)).toBe(true);
    // 6 → 3 → 2（倒着搓）不认
    expect(matchMotion([D | IN.LP, R | D, R], 1, '236', 0, 12)).toBe(false);
  });

  it('夹在两个正方向中间的斜方向可以不按：41236 按成 4-2-6、236 按成 2-6 都算', () => {
    // 输入是倒序的：下标 0 是最新的一帧
    expect(matchMotion([R | IN.LK, R, 0, D, D, 0, L, L], 1, '41236', 0, 30)).toBe(true);
    expect(matchMotion([R | IN.LP, R, D, D], 1, '236', 0, 15)).toBe(true);
    expect(matchMotion([L | IN.LP, L, D, R], 1, '63214', 0, 30)).toBe(true);
    expect(matchMotion([L | IN.LP, D, D, L, L | D, D, R], 1, '214214', 0, 40)).toBe(true);
  });

  it('开头、结尾的斜方向还是要按：623 不能按成 6-2，421 不能按成 4-2', () => {
    expect(matchMotion([D | IN.LP, D, R], 1, '623', 0, 15)).toBe(false);
    expect(matchMotion([D | R | IN.LP, D, R], 1, '623', 0, 15)).toBe(true);
    expect(matchMotion([D | IN.LP, D, L], 1, '421', 0, 15)).toBe(false);
  });

  it('朝左时方向镜像', () => {
    expect(matchMotion([L, L | D, D], -1, '236', 0, 12)).toBe(true);
  });

  it('超出时间窗不认', () => {
    const late = [R, ...new Array(15).fill(0), R | D, D];
    expect(matchMotion(late, 1, '236', 0, 12)).toBe(false);
  });
});

describe('必杀技', () => {
  const qcf = (btn: number): Inputs[] => [[D, 0], [D | R, 0], [R | btn, 0]];

  it('236P 发出波动并命中远处对手', () => {
    const s = fightAt(400);
    play(s, qcf(IN.LP));
    expect(s.fighters[0].move?.id).toBe('sp_fireball');
    hold(s, [0, 0], 12);
    expect(s.projectiles.length).toBe(1);
    hold(s, [0, 0], 60);
    expect(s.fighters[1].hp).toBe(940);
    expect(s.projectiles.length).toBe(0);
  });

  it('场上已有自己的波动时不能再发', () => {
    const s = fightAt(900);
    play(s, qcf(IN.LP));
    hold(s, [0, 0], 45);
    play(s, qcf(IN.LP));
    expect(s.fighters[0].move?.id).not.toBe('sp_fireball');
  });

  it('双方波动相撞抵消', () => {
    const s = fightAt(500);
    // P2 朝左，所以它的「前」是 LEFT
    play(s, [[D, D], [D | R, D | L], [R | IN.LP, L | IN.LP]]);
    expect(s.fighters[0].move?.id).toBe('sp_fireball');
    expect(s.fighters[1].move?.id).toBe('sp_fireball');
    let clashed = false;
    for (let i = 0; i < 60; i++) {
      step(s, [0, 0]);
      clashed ||= s.events.some((e) => e.kind === 'clash');
    }
    expect(clashed).toBe(true);
    expect(s.fighters[0].hp).toBe(1000);
    expect(s.fighters[1].hp).toBe(1000);
  });

  it('623P 升龙前几帧无敌，命中后击飞', () => {
    const s = fightAt(50);
    play(s, [[R, 0], [D, 0], [D | R | IN.HP, 0]]);
    expect(s.fighters[0].move?.id).toBe('sp_uppercut');
    expect(hurtboxes(s.fighters[0], s.builds[0])).toEqual([]);
    hold(s, [0, 0], 30);
    expect(s.fighters[1].hp).toBeLessThan(1000);
    expect(['airHit', 'knockdown']).toContain(s.fighters[1].state);
  });

  it('214K 旋风腿向前移动并击倒', () => {
    const s = fightAt(150);
    const x0 = s.fighters[0].x;
    play(s, [[D, 0], [D | L, 0], [L | IN.LK, 0]]);
    expect(s.fighters[0].move?.id).toBe('sp_spinkick');
    hold(s, [0, 0], 40);
    expect(s.fighters[0].x).toBeGreaterThan(x0);
    expect(s.fighters[1].hp).toBeLessThan(1000);
  });

  it('旋风腿打不到蹲着的对手', () => {
    const s = fightAt(150);
    play(s, [[D, D], [D | L, D], [L | IN.LK, D]]);
    hold(s, [0, D], 40);
    expect(s.fighters[1].hp).toBe(1000);
  });

  it('6+重拳 摆锤：往上锤把人挑起来，自己收完招对手还在空中（能追打）', () => {
    const s = fightAt(70);
    step(s, [R | IN.HP, 0]);
    expect(s.fighters[0].move?.id).toBe('cmd_overhead');
    let t = 0;
    while (t++ < 40 && s.fighters[1].state !== 'airHit') step(s, [0, 0]);
    expect(s.fighters[1].hp).toBeLessThan(1000);
    expect(s.fighters[1].state).toBe('airHit');
    while (t++ < 120 && !isActionable(s.fighters[0])) step(s, [0, 0]);
    expect(isActionable(s.fighters[0])).toBe(true);
    // 自己能动的时候对手还高高地在空中，离得也不远
    expect(s.fighters[1].y).toBeGreaterThan(80 * SUB);
    expect(Math.abs(s.fighters[1].x - s.fighters[0].x)).toBeLessThan(140 * SUB);
  });

  it('摆锤不再是中段：蹲防也挡得住', () => {
    const s = fightAt(70);
    // P2 面朝左，按着 → + ↓ 是蹲防
    step(s, [R | IN.HP, R | D]);
    hold(s, [0, R | D], 40);
    expect(s.fighters[1].hp).toBe(1000);
  });

  it('轻拳命中可取消接必杀技', () => {
    const s = fightAt(55);
    step(s, [IN.LP, 0]);
    play(s, [[D, 0], [D | R, 0], [R, 0], [R | IN.HP, 0]]);
    hold(s, [0, 0], 30);
    expect(s.fighters[0].move?.id ?? 'done').not.toBe('s_lp');
    expect(s.fighters[1].hp).toBe(1000 - 30 - 60);
  });
});
