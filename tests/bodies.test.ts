import { describe, expect, it } from 'vitest';
import { BODIES, bodyById, bodyStats } from '../src/data/bodies';
import { DEFAULT_LOADOUTS, getAllItems, itemsBuild, itemsSkills, itemsStats, loadoutBuild, loadoutStats } from '../src/equipment/registry';
import { BASE_STATS } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, hashState, step } from '../src/logic/sim';

// 体型：身体的样子 + 一组属性修正。修正加在角色本身的属性上，进构成（联机双方必须一致）。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;

describe('体型数据', () => {
  it('标准体型不加不减；女性体型都是力低、敏高、更轻', () => {
    expect(bodyStats('standard')).toEqual({ str: 0, agi: 0, end: 0, wgt: 0 });
    const female = BODIES.filter((b) => b.shape.female);
    expect(female.length).toBeGreaterThanOrEqual(2);
    for (const b of female) {
      expect(b.stats.str, b.id).toBeLessThan(0);
      expect(b.stats.agi, b.id).toBeGreaterThan(0);
      expect(b.stats.wgt, b.id).toBeLessThan(0);
      // 有得有失：力敏耐加起来不赚
      expect(b.stats.str + b.stats.agi + b.stats.end, b.id).toBeLessThanOrEqual(1);
      expect(b.shape.limb, b.id).toBeLessThan(1);
    }
  });

  it('不认识的 id 当标准体型', () => {
    expect(bodyById('nope').id).toBe('standard');
    expect(bodyById(undefined).id).toBe('standard');
    expect(itemsBuild([], [], undefined, undefined, 'nope')).toEqual(itemsBuild([], []));
  });
});

describe('体型进构成', () => {
  it('不传体型和传标准体型，结果和以前一样', () => {
    expect(itemsStats([])).toEqual(BASE_STATS);
    expect(itemsStats([], 'standard')).toEqual(BASE_STATS);
    expect(itemsBuild([], [], undefined, undefined, 'standard')).toEqual(itemsBuild([], []));
  });

  it('轻灵：属性按修正变，跑得快、打得轻、血少、更容易被打飞', () => {
    const base = itemsBuild([], []);
    const lithe = itemsBuild([], [], undefined, undefined, 'lithe');
    expect(itemsStats([], 'lithe')).toEqual({ str: 6, agi: 15, end: 9, wgt: 8, mag: 10, tech: 0 });
    expect(lithe.speedPct).toBeGreaterThan(base.speedPct);
    expect(lithe.runSpeed).toBeGreaterThan(base.runSpeed);
    expect(lithe.dmgPct).toBeLessThan(base.dmgPct);
    expect(lithe.maxHp).toBeLessThan(base.maxHp);
    expect(lithe.pushTakenPct).toBeGreaterThan(base.pushTakenPct);
  });

  it('和装备相加；loadoutStats / loadoutBuild 也认体型', () => {
    const boots = item('boots_wind');
    expect(itemsStats([boots], 'lithe').agi).toBe(10 + 5 + boots.stats.agi);
    const l = DEFAULT_LOADOUTS[0];
    expect(loadoutStats(l, 'agile').str).toBe(loadoutStats(l).str - 2);
    expect(loadoutBuild(l, undefined, undefined, 'agile').stats).toEqual(loadoutStats(l, 'agile'));
  });

  it('体型的属性参与技能门槛：敏捷够了就解锁，力量不够了就没了', () => {
    const names = (items: ReturnType<typeof item>[], body?: string) =>
      itemsSkills(items, [], undefined, body).report.filter((r) => r.ok).map((r) => r.rule.id);
    // 疾风靴：标准体型敏 15 正好有流星坠（脚上 kick + 敏 ≥ 14）；轻灵敏 20 还多出鹰落踢（敏 ≥ 18）
    // （升龙、旋风腿现在只看站姿，不看属性，所以这里用还带属性门槛的规则）
    expect(names([item('boots_wind'), item('gauntlet_flame')])).toContain('meteor');
    expect(names([item('gauntlet_flame')])).not.toContain('meteor');
    expect(names([item('boots_wind')])).not.toContain('divekick');
    expect(names([item('boots_wind')], 'lithe')).toContain('divekick');
    // 疾风手套：标准体型敏 13 没有空中手里剑（手上 wind + 敏 ≥ 16）；轻灵敏 18 就有了
    expect(names([item('gloves_wind')])).not.toContain('shuriken_air');
    expect(names([item('gloves_wind')], 'lithe')).toContain('shuriken_air');
    // 炎拳套：标准体型敏 10 没有撑地回旋（手上拳套 / 掌 + 敏 ≥ 15）；轻灵敏 15 正好有；标准体型加疾风靴也有
    expect(names([item('gauntlet_flame')])).not.toContain('handspin');
    expect(names([item('gauntlet_flame')], 'lithe')).toContain('handspin');
    expect(names([item('boots_wind'), item('gauntlet_flame')])).toContain('handspin');
    // 只看站姿的招不受体型影响：旋风腿要忍者站姿，换什么体型、穿不穿疾风靴都一样
    const stanceOnly = (stance?: string, body?: string, ...ids: string[]) =>
      itemsSkills(ids.map(item), [], stance, body).report.filter((r) => r.ok).map((r) => r.rule.id);
    for (const body of [undefined, 'lithe', 'agile']) {
      expect(stanceOnly(undefined, body, 'gloves_wind', 'boots_wind'), String(body)).not.toContain('spinkick');
      expect(stanceOnly('ninja', body, 'gloves_wind', 'boots_wind'), String(body)).toContain('spinkick');
      expect(stanceOnly('ninja', body), String(body)).toContain('spinkick');
    }
    // 驱魔大剑 + 炎拳套 + 疾风靴：标准体型力 19 有下砍（背剑 + 力 ≥ 16 + 敏 ≥ 14）；换成轻灵（力 15）就没了
    const sword = [item('ex_sword'), item('gauntlet_flame'), item('boots_wind')];
    expect(names(sword)).toContain('sword_chop');
    expect(names(sword, 'lithe')).not.toContain('sword_chop');
  });

  it('对局里真的不一样：轻灵往前走得更远，同一拳打得更轻', () => {
    const run = (body?: string) => {
      const s = createGame([itemsBuild([], [], undefined, undefined, body), itemsBuild([], [])]);
      s.phase = 'fight';
      s.fighters[0].x = 300 * SUB;
      s.fighters[1].x = 900 * SUB;
      for (let t = 0; t < 30; t++) step(s, [IN.RIGHT, 0]);
      const walked = s.fighters[0].x;
      s.fighters[0].x = 500 * SUB;
      s.fighters[1].x = 580 * SUB;
      for (let t = 0; t < 4; t++) step(s, [0, 0]);
      for (let t = 0; t < 40; t++) step(s, [t === 0 ? IN.HP : 0, 0]);
      return { walked, hp: s.fighters[1].hp, hash: hashState(s) };
    };
    const a = run();
    const b = run('lithe');
    expect(b.walked).toBeGreaterThan(a.walked);
    expect(b.hp).toBeGreaterThan(a.hp);
    // 确定性：同样的体型跑两遍结果一样
    expect(run('lithe').hash).toBe(b.hash);
  });
});

describe('装备跟着体型变细', () => {
  it('标准体型不变；女性体型四肢按 limb 收、手脚收一半、躯干收窄、头不变', async () => {
    const { gearSlim } = await import('../src/render/rig');
    const { bodyById } = await import('../src/data/bodies');
    const std = bodyById('standard').shape;
    const lithe = bodyById('lithe').shape;
    for (const slot of ['thigh_R', 'hand_L', 'torso', 'head', 'back']) expect(gearSlim(slot, std), slot).toBe(1);
    expect(gearSlim('thigh_R')).toBe(1);
    expect(gearSlim('thigh_R', lithe)).toBe(lithe.limb);
    expect(gearSlim('forearm_L', lithe)).toBe(lithe.limb);
    expect(gearSlim('foot_R', lithe)).toBeGreaterThan(lithe.limb);
    expect(gearSlim('foot_R', lithe)).toBeLessThan(1);
    expect(gearSlim('torso', lithe)).toBeLessThan(1);
    expect(gearSlim('head', lithe)).toBe(1);
    // 胯那根骨骼是横着的：收的是宽度（沿骨骼），不是高度；躯干按行收腰
    const { gearFit } = await import('../src/render/rig');
    expect(gearFit('pelvis', lithe)).toEqual({ along: 0.9, across: 1 });
    expect(gearFit('torso', lithe).waist).toBe(true);
    expect(gearFit('thigh_R', lithe)).toEqual({ along: 1, across: lithe.limb, waist: false });
    expect(gearFit('torso', std)).toEqual({ along: 1, across: 1 });
    // 越细的体型装备越细
    expect(gearSlim('shin_R', lithe)).toBeLessThan(gearSlim('shin_R', bodyById('agile').shape));
  });
});
