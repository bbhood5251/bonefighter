import { describe, expect, it } from 'vitest';
import { applyBuiltinOverrides } from '../src/data/builtinOverrides';
import { KITS, kitLook } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { BASE_STATS, computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { GEAR, GEAR_SLOTS, GUARD_SLOT, SLOT_HIT, brokenBuild, brokenMask, freshBuild, gearCuts, gearDurability, gearStage, hitRegion } from '../src/logic/gear';
import { IN } from '../src/logic/input';
import { createGame, hashState, resetMatch, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';
import { wearFrom, wearRises } from '../src/render/wear';

// 装备耐久与部位破坏（逻辑层）：挨打扣耐久，归零 = 破坏，这个部位绑定的技能失效；属性不变；整场不恢复。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const build = (...ids: string[]) => itemsBuild(ids.map(item), []);
const idx = (slot: string) => GEAR_SLOTS.indexOf(slot as (typeof GEAR_SLOTS)[number]);

function fight(b0: FighterBuild = build(), b1: FighterBuild = build(), gap = 70): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}
function run(s: GameState, frames: number, p1: (t: number) => number, p2: (t: number) => number = () => 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [p1(t), p2(t)]);
    ev.push(...s.events);
  }
  return ev;
}
const at = (t0: number, v: number) => (t: number) => (t === t0 ? v : 0);
/** P2 背对 P1、在硬直里转不过身：接下来 P1 的攻击打在它背后 */
function turnAway(s: GameState): void {
  const d = s.fighters[1];
  d.facing = s.fighters[0].x < d.x ? 1 : -1;
  d.state = 'hitstun';
  d.stun = 60;
}

describe('耐久上限', () => {
  it('越重、耐加得越多越抗打；负的耐不倒扣；再轻也有保底', () => {
    expect(gearDurability('torso', { wgt: 0, end: 0 })).toBe(GEAR.base);
    expect(gearDurability('torso', { wgt: 12, end: 10 })).toBe(GEAR.base + 12 * GEAR.perWgt + 10 * GEAR.perEnd);
    expect(gearDurability('torso', { wgt: 12, end: 10 })).toBeGreaterThan(gearDurability('torso', { wgt: 1, end: 0 }) * 2);
    expect(gearDurability('back', { wgt: 3, end: -4 })).toBe(GEAR.base + 3 * GEAR.perWgt);
    expect(GEAR.min).toBeLessThanOrEqual(GEAR.base);
  });

  it('防御用的部位（手臂、腿）同样的装备更耐打', () => {
    const st = { wgt: 4, end: 2 };
    for (const slot of ['arms', 'legs'] as const) expect(gearDurability(slot, st)).toBe(Math.trunc((gearDurability('torso', st) * GEAR.guardPct) / 100));
    for (const slot of ['head', 'back', 'hands', 'feet'] as const) expect(gearDurability(slot, st)).toBe(gearDurability('torso', st));
    expect(GEAR.guardPct).toBeGreaterThan(100);
  });

  it('构成里：穿了装备的部位有上限，没穿的是 0；全是整数', () => {
    const b = build('chest_iron', 'wings');
    expect(b.gear!.max[idx('torso')]).toBe(gearDurability('torso', item('chest_iron').stats));
    expect(b.gear!.max[idx('back')]).toBe(gearDurability('back', item('wings').stats));
    expect(b.gear!.max[idx('head')]).toBe(0);
    for (const v of b.gear!.max) expect(Number.isInteger(v)).toBe(true);
    // 没穿装备：没有耐久数据
    expect(build().gear).toBeUndefined();
    expect(computeBuild(BASE_STATS).gear).toBeUndefined();
  });
});

describe('打在哪儿扣哪儿', () => {
  it('按高度分段：头 / 身上 / 腿脚', () => {
    expect(hitRegion(GEAR.high)).toBe('high');
    expect(hitRegion(GEAR.high - 1)).toBe('mid');
    expect(hitRegion(GEAR.low)).toBe('mid');
    expect(hitRegion(GEAR.low - 1)).toBe('low');
  });

  it('打中：那一段的部位按各自的比例扣（身体全吃，手臂、手少一些）；后背只有从背后打中才扣，扣全额', () => {
    const cuts = Object.fromEntries(gearCuts(95, 100, false, false).map(([i, c]) => [GEAR_SLOTS[i], c]));
    expect(cuts).toEqual({ torso: 100, arms: 80, hands: 60 });
    expect(Object.fromEntries(gearCuts(95, 100, false, false, true).map(([i, c]) => [GEAR_SLOTS[i], c]))).toEqual({ torso: 100, back: 100, arms: 80, hands: 60 });
    // 从背后打到头 / 腿，后背也不扣
    expect(gearCuts(150, 100, false, false, true).map(([i]) => GEAR_SLOTS[i])).toEqual(['head']);
    expect(Object.fromEntries(gearCuts(150, 100, false, false).map(([i, c]) => [GEAR_SLOTS[i], c]))).toEqual({ head: 100 });
    expect(Object.fromEntries(gearCuts(20, 100, false, false).map(([i, c]) => [GEAR_SLOTS[i], c]))).toEqual({ legs: 100, feet: 70 });
    for (const s of GEAR_SLOTS) expect(SLOT_HIT[s].pct).toBeGreaterThan(0);
  });

  it('防住：只磨防御的部位（站着手臂、蹲着腿），按四分之一算；不管打在多高', () => {
    expect(gearCuts(150, 100, true, false)).toEqual([[idx(GUARD_SLOT.stand), 25]]);
    expect(gearCuts(20, 100, true, true)).toEqual([[idx(GUARD_SLOT.crouch), 25]]);
    expect(GUARD_SLOT).toEqual({ stand: 'arms', crouch: 'legs' });
    expect(gearCuts(95, 0, false, false)).toEqual([]);
    // 再小的伤害也至少扣 1
    expect(gearCuts(95, 1, true, false)[0][1]).toBe(1);
  });

  it('画成哪一步：剩一半以下破损，归零破坏；没穿装备的算完好', () => {
    expect(gearStage(100, 100)).toBe(0);
    expect(gearStage(51, 100)).toBe(0);
    expect(gearStage(50, 100)).toBe(1);
    expect(gearStage(0, 100)).toBe(2);
    expect(gearStage(0, 0)).toBe(0);
    const map = wearFrom([0, 40, 0, 100, 0, 0, 0], [100, 100, 0, 100, 0, 0, 0]);
    expect(map).toMatchObject({ head: 2, torso: 1, back: 0, arms: 0 });
    expect(wearRises(wearFrom([100, 100, 0, 100, 0, 0, 0], [100, 100, 0, 100, 0, 0, 0]), map)).toEqual([{ slot: 'head', stage: 2 }, { slot: 'torso', stage: 1 }]);
    expect(wearRises(undefined, map)).toEqual([]);
    expect(wearFrom(undefined, undefined).head).toBe(0);
  });
});

describe('绑定技能的部位和坏了之后的构成', () => {
  it('羽翼绑着二段跳：后背是绑定部位；坏了没有二段跳，属性、体力、速度都不变', () => {
    const b = build('wings', 'chest_iron');
    expect(b.passives).toContain('double_jump');
    expect(b.gear!.bound).toEqual(['back']);
    const broken = brokenBuild(b.gear!, 1)!;
    expect(broken.passives).not.toContain('double_jump');
    expect(broken.stats).toEqual(b.stats);
    expect(broken.maxHp).toBe(b.maxHp);
    expect(broken.speedPct).toBe(b.speedPct);
    expect(broken.gear).toBeUndefined();
    // 0 号是完好的构成
    expect(brokenBuild(b.gear!, 0)!.passives).toContain('double_jump');
  });

  it('按件数算的主题技能不丢：钢爪坏了爪的普通技没了，但两件火的波动还在', () => {
    const b = build('claws', 'crown_flame', 'robe_flame');
    expect(b.specials).toContain('sp_fireball');
    expect(b.gear!.bound).toContain('hands');
    const broken = brokenBuild(b.gear!, 1 << b.gear!.bound.indexOf('hands'))!;
    expect(broken.specials).toContain('sp_fireball');
    // 手上钢爪绑着的东西没了（爪的普通技替换、够得更远的修正）
    const sig = (x: typeof b) => JSON.stringify([x.moves, x.normals, x.moveData]);
    expect(sig(broken)).not.toBe(sig(b));
  });

  it('剑被打坏：剑技的位置换回站姿自己的拳脚，站重拳不再拔剑', () => {
    const k = KITS.find((x) => x.id === 'exorcist')!;
    const b = loadoutBuild(k.loadout, undefined, kitLook(k).stance, kitLook(k).body);
    expect(b.normals.crouch.HP).toBe('c_hp_sword');
    const bit = b.gear!.bound.indexOf('back');
    expect(bit).toBeGreaterThanOrEqual(0);
    const broken = brokenBuild(b.gear!, 1 << bit)!;
    expect(broken.normals.crouch.HP).not.toBe('c_hp_sword');
    expect(broken.normals.air.HP).not.toBe('j_hp_sword');
    // 站重拳回到站姿自己的居合斩：「大剑」的修正（加长、加伤害）没了。剑客低架的居合斩本来就拔剑（只是外观）
    const hp = broken.moveData[broken.normals.stand.HP] ?? MOVES[broken.normals.stand.HP];
    expect(broken.normals.stand.HP).toBe('s_hp_sword');
    expect(hp.damage).toBe(MOVES.s_hp_sword.damage);
    expect(hp.weapon ?? 0).toBe(0);
    expect(broken.maxHp).toBe(b.maxHp);
  });

  it('规则写了 unbreakable：部位坏了也不丢（用全服修改把鹰落踢标上），不写的照丢', () => {
    // 疾风靴：脚上的 kick 绑着鹰落踢
    const feetBroken = () => {
      const b = build('boots_wind', 'hood_ninja', 'wraps_wind');
      expect(b.specials).toContain('sp_divekick');
      const i = b.gear!.bound.indexOf('feet');
      return i < 0 ? b : brokenBuild(b.gear!, 1 << i)!;
    };
    expect(feetBroken().specials).not.toContain('sp_divekick');
    applyBuiltinOverrides({ moves: {}, rules: { divekick: { unbreakable: true } } });
    try {
      expect(feetBroken().specials).toContain('sp_divekick');
    } finally {
      applyBuiltinOverrides(null);
    }
    // 解锁照旧要穿着：没有 kick 的脚就没有鹰落踢
    expect(build('hood_ninja', 'wraps_wind').specials).not.toContain('sp_divekick');
    // 站姿自带的招（忍者的旋风腿、空手道的升龙）不绑在哪个部位上，什么坏了都不丢
    const stanceMoves = { ninja: 'sp_spinkick', karate: 'sp_uppercut' } as const;
    for (const [stance, move] of Object.entries(stanceMoves)) {
      const b = itemsBuild(['boots_wind', 'hood_ninja', 'wraps_wind'].map(item), [], undefined, stance);
      expect(b.specials, stance).toContain(move);
      expect(b.gear!.bound.length, stance).toBeGreaterThan(0);
      for (let i = 0; i < b.gear!.bound.length; i++) expect(brokenBuild(b.gear!, 1 << i)!.specials, stance).toContain(move);
    }
    // 撑地回旋看装备（手上拳套 / 掌 + 敏 15），没写 unbreakable：手坏了就丢，脚坏了不丢；同一场的旋风腿照旧
    const hs = itemsBuild(['gauntlet_flame', 'boots_wind'].map(item), [], undefined, 'ninja');
    expect(hs.specials).toEqual(expect.arrayContaining(['sp_handspin', 'sp_spinkick']));
    const hsBit = (slot: 'hands' | 'feet') => 1 << hs.gear!.bound.indexOf(slot);
    expect(hs.gear!.bound).toEqual(expect.arrayContaining(['hands', 'feet']));
    expect(brokenBuild(hs.gear!, hsBit('hands'))!.specials).not.toContain('sp_handspin');
    expect(brokenBuild(hs.gear!, hsBit('hands'))!.specials).toContain('sp_spinkick');
    expect(brokenBuild(hs.gear!, hsBit('feet'))!.specials).toContain('sp_handspin');
  });

  it('坏了哪几个绑定部位 → 位掩码；不是绑定部位的坏了不算', () => {
    // 羽翼绑着二段跳（后背），疾风靴绑着流星坠（脚），炎拳套绑着撑地回旋（手上拳套 + 敏 ≥ 15）；忍者头巾不绑任何技能
    const b = build('wings', 'gauntlet_flame', 'boots_wind', 'hood_ninja');
    const g = b.gear!;
    expect(b.specials).toContain('sp_handspin');
    expect([...g.bound].sort()).toEqual(['back', 'feet', 'hands']);
    const bit = (slot: string) => 1 << g.bound.indexOf(slot as (typeof g.bound)[number]);
    const left = [...g.max];
    expect(brokenMask(g, left)).toBe(0);
    // 没穿装备的部位（耐久上限 0）不算坏
    expect(g.max[idx('arms')]).toBe(0);
    left[idx('arms')] = 0;
    expect(brokenMask(g, left)).toBe(0);
    // 穿着但没绑技能的部位（头）坏了也不算
    expect(g.max[idx('head')]).toBeGreaterThan(0);
    left[idx('head')] = 0;
    expect(brokenMask(g, left)).toBe(0);
    left[idx('back')] = 0;
    expect(brokenMask(g, left)).toBe(bit('back'));
    left[idx('hands')] = 0;
    expect(brokenMask(g, left)).toBe(bit('back') | bit('hands'));
    left[idx('feet')] = 0;
    expect(brokenMask(g, left)).toBe(bit('back') | bit('hands') | bit('feet'));
  });

  it('内置九套都有耐久数据；装备完好时现算的构成和配装时算的一模一样', () => {
    for (const k of KITS) {
      const l = kitLook(k);
      const b = loadoutBuild(l.loadout, undefined, l.stance, l.body);
      expect(b.gear, k.id).toBeDefined();
      const { gear: _g, ...plain } = b;
      expect(brokenBuild(b.gear!, 0), k.id).toEqual(plain);
    }
  });

  it('绑定部位不限个数：盾卫五个部位都带绑定技能，第五个坏了也丢招', () => {
    const l = kitLook(KITS.find((k) => k.id === 'bulwark')!);
    const b = loadoutBuild(l.loadout, undefined, l.stance, l.body);
    const g = b.gear!;
    expect(g.bound.length).toBeGreaterThan(4);
    const last = g.bound[g.bound.length - 1];
    const lost = brokenBuild(g, 1 << (g.bound.length - 1))!;
    const whole = brokenBuild(g, 0)!;
    // 绑定的也可能是数值修正（铁靴的踢技加成）：连招式数据一起比
    const names = (x: typeof whole) => JSON.stringify([x.moves, x.passives, x.guards, x.normals, x.commands, x.moveData]);
    expect(names(lost), `坏了 ${last}`).not.toBe(names(whole));
  });

  it('各部位全带绑定技能也行（手臂现在没有绑定技能：盾挪到了后背），全坏了的构成和不穿装备时的技能一样少', () => {
    const slots = ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'];
    const rich = slots.map((s) => {
      const its = getAllItems().filter((i) => i.slot === s);
      return { ...its[0], tags: [...new Set(its.flatMap((i) => i.tags))] };
    });
    const b = itemsBuild(rich, []);
    const g = b.gear!;
    expect(g.bound.length).toBeGreaterThanOrEqual(5);
    const all = brokenBuild(g, (1 << g.bound.length) - 1)!;
    expect(all.moves.length).toBeLessThan(b.moves.length);
    // 只坏最后一个也算数（以前排在第四个之后的部位坏了不丢招）
    const lastOnly = brokenBuild(g, 1 << (g.bound.length - 1))!;
    expect(JSON.stringify(lastOnly)).not.toBe(JSON.stringify(brokenBuild(g, 0)));
  });
});

describe('对局里', () => {
  it('开局耐久是满的；没穿装备的全是 0，怎么打都不出破坏事件', () => {
    const s = fight(build(), build('chest_iron'));
    expect(s.gear[1]).toEqual(s.builds[1].gear!.max);
    expect(s.gear[0]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    const s2 = fight();
    const ev = run(s2, 40, at(1, IN.HP));
    expect(ev.some((e) => e.kind === 'hit')).toBe(true);
    expect(ev.some((e) => e.kind === 'break')).toBe(false);
  });

  it('打中身上：身体的装备按伤害扣耐久，头和腿的不动', () => {
    const s = fight(build(), build('chest_iron', 'helm_iron', 'greaves_iron'));
    const before = [...s.gear[1]];
    const ev = run(s, 40, at(1, IN.HP));
    const hit = ev.find((e) => e.kind === 'hit')!;
    expect(hit.damage).toBeGreaterThan(0);
    expect(before[idx('torso')] - s.gear[1][idx('torso')]).toBe(hit.damage);
    expect(s.gear[1][idx('head')]).toBe(before[idx('head')]);
    expect(s.gear[1][idx('legs')]).toBe(before[idx('legs')]);
  });

  it('后背：正面打中不掉，从背后打中按伤害全扣', () => {
    const front = fight(build(), build('wings', 'chest_iron'));
    const full = front.gear[1][idx('back')];
    expect(run(front, 40, at(1, IN.HP)).some((e) => e.kind === 'hit')).toBe(true);
    expect(front.gear[1][idx('back')]).toBe(full);
    const behind = fight(build(), build('wings', 'chest_iron'));
    turnAway(behind);
    const hit = run(behind, 40, at(1, IN.HP)).find((e) => e.kind === 'hit')!;
    expect(hit).toBeDefined();
    expect(full - behind.gear[1][idx('back')]).toBe(hit.damage);
  });

  it('下段打中腿脚的装备', () => {
    const s = fight(build(), build('chest_iron', 'greaves_iron'));
    const before = [...s.gear[1]];
    const ev = run(s, 40, (t) => IN.DOWN | (t === 1 ? IN.LK : 0));
    expect(ev.some((e) => e.kind === 'hit')).toBe(true);
    expect(s.gear[1][idx('legs')]).toBeLessThan(before[idx('legs')]);
    expect(s.gear[1][idx('torso')]).toBe(before[idx('torso')]);
  });

  it('防住了：只磨手臂（站防），扣得比打中少得多；身体的不动', () => {
    const s = fight(build(), build('chest_iron', 'bracer_iron'));
    const before = [...s.gear[1]];
    // P2 面朝左，按住右 = 后 = 防御
    const ev = run(s, 40, at(1, IN.HP), () => IN.RIGHT);
    expect(ev.some((e) => e.kind === 'block')).toBe(true);
    const cut = before[idx('arms')] - s.gear[1][idx('arms')];
    expect(cut).toBe(Math.max(1, Math.trunc((MOVES.s_hp.damage * GEAR.blockPct) / 100)));
    expect(s.gear[1][idx('torso')]).toBe(before[idx('torso')]);
  });

  it('耐久打到零：发破坏事件，绑定的技能当场失效，属性和体力上限不变；之后不再重复发', () => {
    const s = fight(build(), build('wings'));
    expect(s.builds[1].passives).toContain('double_jump');
    const maxHp = s.builds[1].maxHp;
    s.gear[1][idx('back')] = 5;
    turnAway(s);
    const ev = run(s, 40, at(1, IN.HP));
    const br = ev.filter((e) => e.kind === 'break');
    expect(br).toHaveLength(1);
    expect(br[0]).toMatchObject({ slot: 'back', attacker: 0 });
    expect(s.gear[1][idx('back')]).toBe(0);
    expect(s.builds[1].passives).not.toContain('double_jump');
    expect(s.builds[1].maxHp).toBe(maxHp);
    expect(s.builds[1].gear!.bound).toEqual(['back']);
    // 再挨一下：已经坏了的不再发事件
    s.fighters[1].x = s.fighters[0].x + 70 * SUB;
    const again = run(s, 60, at(20, IN.HP));
    expect(again.some((e) => e.kind === 'hit')).toBe(true);
    expect(again.some((e) => e.kind === 'break')).toBe(false);
  });

  it('不带绑定技能的部位坏了：有事件，构成不变', () => {
    const s = fight(build(), build('chest_iron'));
    const before = JSON.stringify(s.builds[1]);
    s.gear[1][idx('torso')] = 3;
    const ev = run(s, 40, at(1, IN.HP));
    expect(ev.filter((e) => e.kind === 'break').map((e) => e.slot)).toEqual(['torso']);
    expect(JSON.stringify(s.builds[1])).toBe(before);
  });

  it('换回合不恢复：耐久和丢掉的技能都带到下一回合；重开整场才复原', () => {
    const s = fight(build(), build('wings'));
    s.gear[1][idx('back')] = 5;
    s.fighters[1].hp = 20;
    turnAway(s);
    run(s, 40, at(1, IN.HP));
    expect(s.fighters[1].hp).toBe(0);
    // 等到下一回合开始
    let guard = 0;
    while (s.round === 1 && guard++ < 1200) step(s, [0, 0]);
    expect(s.round).toBe(2);
    expect(s.fighters[1].hp).toBe(s.builds[1].maxHp);
    expect(s.gear[1][idx('back')]).toBe(0);
    expect(s.builds[1].passives).not.toContain('double_jump');
    resetMatch(s);
    expect(s.gear[1]).toEqual(s.builds[1].gear!.max);
    expect(s.builds[1].passives).toContain('double_jump');
  });

  it('坏掉之后的构成再开一场：换回完好的（freshBuild），不改原来的', () => {
    const b = build('wings');
    const broken = { ...brokenBuild(b.gear!, 1)!, gear: b.gear };
    const fresh = freshBuild(broken);
    expect(fresh.passives).toContain('double_jump');
    expect(fresh.gear).toEqual(b.gear);
    expect(broken.passives).not.toContain('double_jump');
    expect(freshBuild(computeBuild(BASE_STATS)).gear).toBeUndefined();
  });

  it('两边各自算一遍结果一样（状态哈希一致），耐久在哈希里', () => {
    const mk = () => fight(build('gauntlet_flame'), build('wings', 'chest_iron'));
    const a = mk();
    const b = mk();
    const p1 = (t: number) => (t % 30 === 1 ? IN.HP : 0);
    run(a, 200, p1);
    run(b, 200, p1);
    expect(hashState(a)).toBe(hashState(b));
    const h = hashState(a);
    a.gear[1][idx('torso')] -= 1;
    expect(hashState(a)).not.toBe(h);
  });
});
