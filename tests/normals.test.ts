import { describe, expect, it } from 'vitest';
import { MOVES, type MoveMod } from '../src/data/moves';
import { SKILL_RULES, type SkillRule } from '../src/data/skills';
import { buildEquipView, getAllItems, itemsBuild, sanitizeRemoteItems } from '../src/equipment/registry';
import { BASE_BUILD, BASE_STATS, computeBuild, moveOf, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { evaluateSkills } from '../src/logic/skills';
import { createGame, hashState, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import { angleDiff } from '../src/render/animations';
import { poseFighter } from '../src/render/fighterPose';
import { limbTip } from '../src/render/ik';
import { STANCES } from '../src/render/stances';

// 普通技替换与数值修正：装备规则把某个按键位置换成别的招式，或修改它的距离/帧数/伤害。

type Inputs = [number, number];

function fightAt(gapPx: number, builds: [FighterBuild, FighterBuild] = [BASE_BUILD, BASE_BUILD]): GameState {
  const s = createGame(builds);
  s.phase = 'fight';
  s.fighters[0].x = 600 * SUB;
  s.fighters[1].x = (600 + gapPx) * SUB;
  return s;
}

function hold(s: GameState, inputs: Inputs, frames: number): void {
  for (let i = 0; i < frames; i++) step(s, inputs);
}

const replaced = (normals: Record<string, string>) => computeBuild(BASE_STATS, { moves: [], passives: [], normals, mods: [] });
const item = (id: string) => getAllItems().find((it) => it.id === id)!;

describe('普通技替换规则', () => {
  it('拳击站姿：蹲轻拳换成组合拳三式，戴不戴钢爪都一样；别的站姿、没有站姿不算', () => {
    const claws = [{ slot: 'hands', tags: ['claw'] }];
    const on = evaluateSkills({ stats: BASE_STATS, items: [], stance: 'boxing' }).skills;
    expect(on.normals['crouch.LP']).toBe('c_lp_claw');
    expect(evaluateSkills({ stats: BASE_STATS, items: claws, stance: 'boxing' }).skills.normals['crouch.LP']).toBe('c_lp_claw');
    // 手上戴着钢爪但没有站姿：一个位置都不换
    const off = evaluateSkills({ stats: BASE_STATS, items: claws }).skills;
    expect(off.normals).toEqual({});
    expect(evaluateSkills({ stats: BASE_STATS, items: claws, stance: 'karate' }).skills.normals['crouch.LP']).toBeUndefined();
  });

  it('多条规则替换同一位置：排在前面的生效，后面的标记为被覆盖', () => {
    const rules: SkillRule[] = [
      { id: 'a', name: 'A', kind: 'normal', grants: 's_hk', replaces: 'stand.HP', desc: '', requires: { tags: { x: 1 } } },
      { id: 'b', name: 'B', kind: 'normal', grants: 's_lk', replaces: 'stand.HP', desc: '', requires: { tags: { x: 1 } } },
    ];
    const { skills, report } = evaluateSkills({ stats: BASE_STATS, items: [{ slot: 'head', tags: ['x'] }] }, rules);
    expect(skills.normals).toEqual({ 'stand.HP': 's_hk' });
    expect(report[0].shadowedBy).toBeUndefined();
    expect(report[1].ok).toBe(true);
    expect(report[1].shadowedBy?.id).toBe('a');
  });

  it('未知招式 id 不会进入按键表', () => {
    expect(replaced({ 'stand.HP': 'nope' }).normals.stand.HP).toBe('s_hp');
  });
});

describe('对局中的替换', () => {
  it('拳击站姿（装备钢爪）↓ + 轻拳出组合拳三式，默认配装仍是蹲轻拳', () => {
    const claw = itemsBuild([item('claws')], [], undefined, 'boxing');
    const s = fightAt(200, [claw, BASE_BUILD]);
    step(s, [IN.DOWN | IN.LP, IN.DOWN | IN.LP]);
    expect(s.fighters[0].move?.id).toBe('c_lp_claw');
    expect(s.fighters[1].move?.id).toBe('c_lp');
  });

  it('连段按按键位置判断：重拳位置被替换后，轻拳照样能取消接新招', () => {
    const s = fightAt(55, [replaced({ 'stand.HP': 's_hk' }), BASE_BUILD]);
    step(s, [IN.LP, 0]);
    hold(s, [0, 0], 4);
    step(s, [IN.HP, 0]);
    expect(s.fighters[0].move?.id).toBe('s_hk');
    hold(s, [0, 0], 30);
    expect(s.fighters[1].hp).toBe(1000 - 30 - 100);
  });

  it('低扫踢是下段：站防挡不住，蹲防可以挡', () => {
    const low = replaced({ 'stand.LK': 's_lk_low' });
    const stand = fightAt(55, [low, BASE_BUILD]);
    step(stand, [IN.LK, IN.RIGHT]);
    hold(stand, [0, IN.RIGHT], 30);
    expect(stand.fighters[1].hp).toBeLessThan(1000);

    const crouch = fightAt(55, [low, BASE_BUILD]);
    step(crouch, [IN.LK, IN.DOWN | IN.RIGHT]);
    hold(crouch, [0, IN.DOWN | IN.RIGHT], 30);
    expect(crouch.fighters[1].hp).toBe(1000);
  });

  it('按键表随状态快照保存，参与校验哈希', () => {
    const a = fightAt(100, [BASE_BUILD, BASE_BUILD]);
    const b = fightAt(100, [replaced({ 'crouch.LP': 'c_lp_claw' }), BASE_BUILD]);
    expect(hashState(a)).not.toBe(hashState(b));
  });
});

// ---------------------------------------------------------------- 数值修正

const modded = (mods: MoveMod[], normals: Record<string, string> = {}) =>
  computeBuild(BASE_STATS, { moves: [], passives: [], normals, mods });
const GREATSWORD = SKILL_RULES.find((r) => r.id === 'greatsword')!.modify!;

describe('普通技数值修正', () => {
  it('大剑：站重拳判定加长、变慢、伤害更高，并标记手持武器；原始数据不被改动', () => {
    const m = moveOf(modded([GREATSWORD]), 's_hp');
    expect(m.hitboxes[0].w).toBe(MOVES.s_hp.hitboxes[0].w + 40);
    expect(m.hurtExtend!.w).toBe(MOVES.s_hp.hurtExtend!.w + 20);
    expect(m.startup).toBe(MOVES.s_hp.startup + 3);
    expect(m.damage).toBe(MOVES.s_hp.damage + 25);
    expect(m.weapon).toBe(66);
    expect(m.wield).toBe(true);
    expect(MOVES.s_hp.hitboxes[0].w).toBe(46);
    expect(MOVES.s_hp.weapon).toBeUndefined();
  });

  it('修正作用在替换之后的招式上，多条修正叠加', () => {
    const b = modded(
      [{ targets: ['crouch.LP'], reach: 12 }, { targets: ['crouch.LP'], reach: 8, damage: 5 }],
      { 'crouch.LP': 'c_lp_claw' },
    );
    expect(moveOf(b, 'c_lp_claw').hitboxes[0].w).toBe(MOVES.c_lp_claw.hitboxes[0].w + 20);
    expect(moveOf(b, 'c_lp_claw').damage).toBe(MOVES.c_lp_claw.damage + 5);
    expect(b.moveData.c_lp).toBeUndefined();
  });

  it('数值有上下限：发生至少 1 帧、收招至少 2 帧、伤害至少 1', () => {
    const m = moveOf(modded([{ targets: ['stand.LP'], startup: -99, recovery: -99, damage: -999 }]), 's_lp');
    expect([m.startup, m.recovery, m.damage]).toEqual([1, 2, 1]);
  });

  it('对局中：普通站重拳够不着的距离，大剑能打中，伤害按修正后计算', () => {
    const gap = 150;
    const plain = fightAt(gap);
    step(plain, [IN.HP, 0]);
    hold(plain, [0, 0], 40);
    expect(plain.fighters[1].hp).toBe(1000);

    const sword = fightAt(gap, [modded([GREATSWORD]), BASE_BUILD]);
    step(sword, [IN.HP, 0]);
    hold(sword, [0, 0], 40);
    expect(sword.fighters[1].hp).toBe(1000 - (MOVES.s_hp.damage + 25));
  });

  for (const st of STANCES) {
    it(`${st.name}：拔剑横斩时剑尖在判定框里，手停在框前`, () => {
      // 每个站姿用它自己的站重拳（背着大剑：再加长、拔出剑来）
      const build = itemsBuild([getAllItems().find((it) => it.id === 'sword_back')!], [], undefined, st.id);
      const m = moveOf(build, build.normals.stand.HP);
      expect(m.wield, st.id).toBe(true);
      const box = m.hitboxes[0];
      const f = { ...createGame().fighters[0], state: 'attack' as const, move: { id: m.id, frame: m.startup - 1, contact: false, hit: false, armored: false } };
      const fp = poseFighter(f, build, st);
      const hand = limbTip(fp.sk, 'arm_L');
      const x = hand.x + fp.px;
      expect(x + m.weapon!, st.id).toBeGreaterThanOrEqual(box.x);
      expect(x + m.weapon!, st.id).toBeLessThanOrEqual(box.x + box.w);
      expect(x, st.id).toBeLessThan(box.x + box.w - 20);
      // 剑沿手的方向伸出：生效帧手是水平向前的，「手 + weapon」才是真实剑尖
      expect(Math.abs(angleDiff(0, fp.sk.hand_L.angle)), st.id).toBeLessThan(1);
    });
  }
});

describe('手持形态外观', () => {
  const sword = getAllItems().find((it) => it.id === 'sword_back')!;

  it('平时剑在背上，持剑时画在指定的手上', () => {
    expect(buildEquipView([sword]).back.behind).toHaveLength(1);
    const held = buildEquipView([sword], 'hand_L');
    expect(held.back).toBeUndefined();
    expect(held.hand_L.front[0].image).toBe('/equipment/sword_back.svg');
  });

  it('联机收到的手持部件同样只允许安全图片', () => {
    const evil = { ...sword, wield: [...sword.wield!, { ...sword.wield![0], image: 'https://evil.example/x.png' }] };
    const [clean] = sanitizeRemoteItems([evil]);
    expect(clean.wield).toHaveLength(1);
    expect(sanitizeRemoteItems([clean])).toEqual([clean]);
  });
});
