import { describe, expect, it } from 'vitest';
import { SKILL_RULES } from '../src/data/skills';
import { DEFAULT_LOADOUTS, loadoutBuild, loadoutSkills } from '../src/equipment/registry';
import { BASE_BUILD, BASE_STATS, addStats, computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { evaluateSkills } from '../src/logic/skills';
import { createGame, hashState, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

type Inputs = [number, number];
const R = IN.RIGHT;
const D = IN.DOWN;

const ALL_MOVES = SKILL_RULES.filter((r) => r.kind === 'move').map((r) => r.grants!);
const withSkills = (moves: string[], passives: string[] = []) => computeBuild(BASE_STATS, { moves, passives, normals: {}, mods: [] });

function fightAt(gapPx: number, builds: [FighterBuild, FighterBuild]): GameState {
  const s = createGame(builds);
  s.phase = 'fight';
  s.fighters[0].x = 600 * SUB;
  s.fighters[1].x = (600 + gapPx) * SUB;
  return s;
}

function hold(s: GameState, inputs: Inputs, frames: number): void {
  for (let i = 0; i < frames; i++) step(s, inputs);
}

/** 连携小技按站姿分（见 stanceSkills.test.ts）；这里的构成都没传站姿，所以一个都没有 */
const CHAIN: string[] = [];

describe('技能规则引擎', () => {
  const unlocked = (items: { slot: string; tags: string[] }[], stats = BASE_STATS) =>
    evaluateSkills({ stats, items }).skills;

  it('无装备只有人人都有的超必杀', () => {
    // 没装备、没站姿：只有人人都有的超必杀「爆裂拳」
    expect(unlocked([])).toEqual({ moves: ['su_burst', ...CHAIN], passives: ['quick_slot', 'quick_slot'], normals: {}, mods: [], moveDefs: {} });
  });

  it('两件火属性解锁波动，一件不够', () => {
    expect(unlocked([{ slot: 'head', tags: ['fire'] }]).moves).not.toContain('sp_fireball');
    expect(unlocked([{ slot: 'head', tags: ['fire'] }, { slot: 'hands', tags: ['fire', 'fist'] }]).moves).toContain('sp_fireball');
  });

  it('部位标签要在指定部位：拳套必须戴在手上', () => {
    // 化劲：手上有拳套 + 耐 16（升龙只看站姿；撑地回旋也看手上的拳套，见下面「只看站姿的招」那条）
    const tough = addStats(BASE_STATS, { str: 0, agi: 0, end: 10, wgt: 0 });
    expect(unlocked([{ slot: 'hands', tags: ['fist'] }], tough).moves).toContain('pr_deflect');
    expect(unlocked([{ slot: 'head', tags: ['fist'] }], tough).moves).not.toContain('pr_deflect');
  });

  it('属性门槛不足时不解锁，并报告差多少', () => {
    const { skills, report } = evaluateSkills({ stats: BASE_STATS, items: [{ slot: 'hands', tags: ['fist'] }] });
    expect(skills.moves).not.toContain('pr_deflect');
    const deflect = report.find((r) => r.rule.id === 'deflect')!;
    expect(deflect.checks).toContainEqual({ kind: 'stat', stat: 'end', have: 10, need: 16, ok: false });
    expect(deflect.checks).toContainEqual({ kind: 'slot', slot: 'hands', tags: ['fist'], ok: true });
  });

  it('只看站姿的招：不要装备也不要属性，站姿对了就有，不对就报站姿没过', () => {
    const at = (stance?: string) => evaluateSkills({ stats: BASE_STATS, items: [], ...(stance ? { stance } : {}) });
    for (const [stance, move] of [['ninja', 'sp_spinkick'], ['karate', 'sp_uppercut'], ['boxing', 'sp_clawrush']] as const) {
      expect(at(stance).skills.moves, stance).toContain(move);
      expect(at().skills.moves, stance).not.toContain(move);
    }
    // 升龙回到空手道，拳击站姿给的是组合拳（一式 / 二式 / 三式），没有升龙；旋风腿只看忍者站姿
    expect(at('boxing').skills.moves).toEqual(expect.arrayContaining(['sp_clawrush', 'fu_claw_chase']));
    expect(at('boxing').skills.normals['crouch.LP']).toBe('c_lp_claw');
    expect(at('karate').skills.normals['crouch.LP']).toBeUndefined();
    expect(at('boxing').skills.moves).not.toContain('sp_uppercut');
    expect(at('karate').skills.moves).not.toContain('sp_clawrush');
    expect(at('karate').skills.moves).not.toContain('sp_spinkick');
    expect(at('boxing').skills.moves).not.toContain('sp_spinkick');
    expect(at('karate').report.find((r) => r.rule.id === 'spinkick')!.checks).toEqual([{ kind: 'stance', stances: ['ninja'], ok: false }]);
    expect(at('boxing').report.find((r) => r.rule.id === 'uppercut')!.checks).toEqual([{ kind: 'stance', stances: ['karate'], ok: false }]);
    // 撑地回旋不跟站姿走：手上有拳套 / 掌 + 敏 15，哪个站姿（没站姿也行）都有；少一样就没有
    const quickHands = addStats(BASE_STATS, { str: 0, agi: 15 - BASE_STATS.agi, end: 0, wgt: 0 });
    const glove = (stats: typeof BASE_STATS, slot: 'feet' | 'hands', tag = 'fist', stance?: string) =>
      evaluateSkills({ stats, items: [{ slot, tags: [tag] }], ...(stance ? { stance } : {}) });
    for (const stance of [undefined, 'karate', 'ninja', 'boxing', 'heavy']) {
      expect(glove(quickHands, 'hands', 'fist', stance).skills.moves, String(stance)).toContain('sp_handspin');
      expect(glove(quickHands, 'hands', 'palm', stance).skills.moves, String(stance)).toContain('sp_handspin');
      expect(at(stance).skills.moves, String(stance)).not.toContain('sp_handspin');
    }
    expect(glove(quickHands, 'feet').skills.moves).not.toContain('sp_handspin');
    expect(glove(quickHands, 'hands', 'kick').skills.moves).not.toContain('sp_handspin');
    const slow = glove(addStats(BASE_STATS, { str: 0, agi: 14 - BASE_STATS.agi, end: 0, wgt: 0 }), 'hands');
    expect(slow.skills.moves).not.toContain('sp_handspin');
    const spin = slow.report.find((r) => r.rule.id === 'handspin')!;
    expect(spin.checks).toContainEqual({ kind: 'slot', slot: 'hands', tags: ['fist', 'palm'], ok: true });
    expect(spin.checks).toContainEqual({ kind: 'stat', stat: 'agi', have: 14, need: 15, ok: false });
    expect(spin.checks.some((c) => c.kind === 'stance')).toBe(false);
    // 拳击站姿 + 拳套 + 敏 15：236K 上撑地回旋和组合拳一式两条都中，站姿自带的组合拳一式排前面
    const both = glove(quickHands, 'hands', 'fist', 'boxing').skills.moves;
    expect(both).toContain('sp_clawrush');
    expect(both).toContain('sp_handspin');
    expect(both.indexOf('sp_clawrush')).toBeLessThan(both.indexOf('sp_handspin'));
  });

  it('默认配装：P1 火拳流、P2 重装流', () => {
    // 没传站姿：升龙 / 旋风腿 / 组合拳 / 飞身蹬 / 破魔升斩这些跟站姿走的招都没有，只剩装备给的
    // （撑地回旋看的是手上的拳套 + 敏捷，不看站姿，所以还在）
    expect(loadoutSkills(DEFAULT_LOADOUTS[0]).skills).toEqual({
      moves: ['sp_fireball', 'sp_handspin', 'su_inferno', 'su_meteor', 'su_burst', ...CHAIN],
      passives: ['quick_slot', 'quick_slot'],
      normals: {},
      mods: [],
      moveDefs: {},
    });
    expect(loadoutSkills(DEFAULT_LOADOUTS[1]).skills).toEqual({
      moves: ['cmd_overhead', 'cmd_shoulder', 'su_quake', 'su_burst', ...CHAIN],
      passives: ['armor', 'quick_slot', 'quick_slot'],
      normals: { 'stand.LK': 's_lk_low' },
      mods: [SKILL_RULES.find((r) => r.id === 'greatsword')!.modify],
      moveDefs: {},
    });
    expect(loadoutBuild(DEFAULT_LOADOUTS[1]).passives).toEqual(['armor', 'quick_slot', 'quick_slot']);
  });
});

describe('解锁对出招的影响', () => {
  it('未解锁时搓招只会出普通技', () => {
    const s = fightAt(300, [BASE_BUILD, BASE_BUILD]);
    for (const i of [D, D | R, R | IN.LP] as const) step(s, [i, 0]);
    expect(s.fighters[0].move?.id).toBe('s_lp');
  });

  it('解锁后同样的输入出波动', () => {
    const s = fightAt(300, [withSkills(['sp_fireball']), BASE_BUILD]);
    for (const i of [D, D | R, R | IN.LP] as const) step(s, [i, 0]);
    expect(s.fighters[0].move?.id).toBe('sp_fireball');
  });

  it('6+重拳 未解锁时是站重拳', () => {
    const s = fightAt(70, [BASE_BUILD, BASE_BUILD]);
    step(s, [R | IN.HP, 0]);
    expect(s.fighters[0].move?.id).toBe('s_hp');
  });

  it('236K 组合拳一式向前冲并命中', () => {
    const s = fightAt(200, [withSkills(['sp_clawrush']), BASE_BUILD]);
    const x0 = s.fighters[0].x;
    for (const i of [D, D | R, R | IN.LK] as const) step(s, [i, 0]);
    expect(s.fighters[0].move?.id).toBe('sp_clawrush');
    hold(s, [0, 0], 30);
    expect(s.fighters[0].x - x0).toBeGreaterThan(60 * SUB);
    expect(s.fighters[1].hp).toBeLessThan(1000);
  });
});

describe('被动', () => {
  function jumpThenUp(build: FighterBuild): { vyAfter: number; peak: number } {
    const s = fightAt(600, [build, BASE_BUILD]);
    hold(s, [IN.UP, 0], 3);
    hold(s, [0, 0], 14);
    step(s, [IN.UP, 0]);
    const vyAfter = s.fighters[0].vy;
    let peak = 0;
    for (let i = 0; i < 80; i++) {
      step(s, [IN.UP, 0]);
      peak = Math.max(peak, s.fighters[0].y);
    }
    return { vyAfter, peak };
  }

  it('二段跳：空中重新按上会再跳一次，且只能一次', () => {
    const plain = jumpThenUp(BASE_BUILD);
    const winged = jumpThenUp(withSkills([], ['double_jump']));
    expect(winged.vyAfter).toBeGreaterThan(plain.vyAfter);
    expect(winged.peak).toBeGreaterThan(plain.peak);
  });

  it('按住上不会自动二段跳', () => {
    const s = fightAt(600, [withSkills([], ['double_jump']), BASE_BUILD]);
    hold(s, [IN.UP, 0], 40);
    expect(s.fighters[0].airJumped).toBe(false);
  });

  it('被打落地后下一次跳跃仍可空中攻击', () => {
    const s = fightAt(60, [BASE_BUILD, BASE_BUILD]);
    hold(s, [IN.UP, 0], 10);
    step(s, [IN.LK, 0]);
    expect(s.fighters[0].airActionUsed).toBe(true);
    // 让 P1 落地后被扫倒，再起身起跳
    hold(s, [0, 0], 60);
    s.fighters[0].airActionUsed = true; // 模拟「空中出招后被打落」的残留状态
    hold(s, [IN.UP, 0], 6);
    expect(s.fighters[0].airActionUsed).toBe(false);
  });

  it('霸体：重攻击起手吃一击照常扣血但不中断，随后打中对手', () => {
    const tank = withSkills([], ['armor']);
    const s = fightAt(60, [BASE_BUILD, tank]);
    // P2 先出站重拳（发生 8 帧），P1 隔 1 帧出轻拳（发生 4 帧）打在 P2 起手阶段
    step(s, [0, IN.HP]);
    step(s, [IN.LP, 0]);
    hold(s, [0, 0], 4);
    expect(s.fighters[1].hp).toBe(970);
    expect(s.fighters[1].move?.id).toBe('s_hp');
    expect(s.fighters[1].move?.armored).toBe(true);
    hold(s, [0, 0], 20);
    expect(s.fighters[0].hp).toBe(910);
  });

  it('没有霸体时同样的情况会被打断', () => {
    const s = fightAt(60, [BASE_BUILD, BASE_BUILD]);
    step(s, [0, IN.HP]);
    step(s, [IN.LP, 0]);
    hold(s, [0, 0], 24);
    expect(s.fighters[1].hp).toBe(970);
    expect(s.fighters[0].hp).toBe(1000);
  });

  it('霸体只能吃一击', () => {
    const s = fightAt(60, [BASE_BUILD, withSkills([], ['armor'])]);
    // P2 站重脚起手（发生 10 帧），且本招已经吃过一次霸体
    Object.assign(s.fighters[1], { state: 'attack', stateFrame: 0, move: { id: 's_hk', frame: 0, contact: false, hit: false, armored: true } });
    step(s, [IN.LP, 0]);
    hold(s, [0, 0], 3);
    expect(s.fighters[1].state).toBe('hitstun');
  });
});

describe('确定性（含全部技能与被动）', () => {
  it('随机输入两次运行哈希一致', () => {
    const full = withSkills(ALL_MOVES, ['double_jump', 'armor']);
    const run = () => {
      const s = createGame([full, full]);
      let seed = 12345;
      const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
      const cur: Inputs = [0, 0];
      for (let i = 0; i < 6000; i++) {
        for (let p = 0; p < 2; p++) if (rnd() % 5 === 0) cur[p] = rnd() & 0xff;
        step(s, cur);
      }
      return hashState(s);
    };
    expect(run()).toBe(run());
  });
});
