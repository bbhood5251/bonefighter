import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { getAllItems, itemsBuild, loadoutItems } from '../src/equipment/registry';
import { QUICK_DMG_PCT, quickCandidates, resolveQuick, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, quickSlotOf, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 一键技能：技能键 / → / ↓ / ← + 技能键，直接使出配置好的技能。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const items = (...ids: string[]) => ids.map(item);
const kitItems = (id: string) => loadoutItems(KITS.find((k) => k.id === id)!.loadout);

function fight(b0: FighterBuild, b1: FighterBuild = itemsBuild([], []), gap = 90): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

function run(s: GameState, frames: number, p1: (t: number) => number): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [p1(t), 0]);
    ev.push(...s.events);
  }
  return ev;
}

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const at = (t0: number, v: number) => (t: number) => (t === t0 ? v : 0);
const fire = () => items('gauntlet_flame', 'robe_flame', 'crown_flame', 'bracer_flame'); // 波动（两件火）
/** 空手道站姿：多一招升龙（升龙只跟站姿走，和装备、属性无关） */
const karate = (its: ReturnType<typeof items>, quick?: readonly string[]) => itemsBuild(its, [], quick, 'karate');

describe('槽数', () => {
  it('人人 2 槽；敏 ≥ 18、每件科技装备各 +1；最多 4', () => {
    expect(itemsBuild([], []).quickSlots).toBe(2);
    expect(itemsBuild(items('boots_wind', 'hood_ninja'), []).quickSlots).toBe(3); // 敏 19
    expect(itemsBuild(items('tac_visor'), []).quickSlots).toBe(3);
    expect(itemsBuild(items('tac_visor', 'neuro_bracer'), []).quickSlots).toBe(4);
    expect(itemsBuild(items('tac_visor', 'neuro_bracer', 'boots_wind', 'wraps_wind'), []).quickSlots).toBe(4);
  });

  it('方向 → 槽', () => {
    expect([5, 8, 6, 9, 2, 1, 3, 4, 7].map(quickSlotOf)).toEqual([0, 0, 1, 1, 2, 2, 2, 3, 3]);
  });
});

describe('配置', () => {
  const cands = ['a', 'b', 'c', 'd'];
  it('指定的优先，没指定的按顺序自动补上，不重复', () => {
    expect(resolveQuick(3, cands)).toEqual(['a', 'b', 'c']);
    expect(resolveQuick(3, cands, ['c'])).toEqual(['c', 'a', 'b']);
    expect(resolveQuick(3, cands, ['', 'a'])).toEqual(['b', 'a', 'c']);
    // '-' = 故意留空；没解锁的招当作没指定；同一招只放一个槽
    expect(resolveQuick(3, cands, ['-', 'zzz', 'a'])).toEqual(['', 'b', 'a']);
    expect(resolveQuick(2, cands, ['b', 'b'])).toEqual(['b', 'a']);
    // 候选不够时空着
    expect(resolveQuick(3, ['a'])).toEqual(['a', '', '']);
  });

  it('自动：普通必杀技在前、特殊技其次、超必杀最后', () => {
    const b = karate(fire());
    expect(b.quick[0]).toBe('sp_uppercut');
    const fourItems = [...fire().filter((i) => i.slot !== 'head' && i.slot !== 'arms'), ...items('tac_visor', 'neuro_bracer', 'boots_wind')];
    const four = karate(fourItems);
    expect(four.quickSlots).toBe(4);
    // 623 的升龙排在 236 的波动、撑地回旋前面（按指令优先级）；空中的鹰落踢排在地面必杀技后面。
    // 撑地回旋是炎拳套 + 疾风靴给的（手上拳套、敏捷够），跟哪个站姿都有
    expect(four.quick).toEqual(['sp_uppercut', 'sp_fireball', 'sp_handspin', 'sp_divekick']);
    // 换成重装站姿：623 的换成飞身蹬，照样排在 236 的前面
    expect(itemsBuild(fourItems, [], undefined, 'heavy').quick).toEqual(['sp_dropkick', 'sp_fireball', 'sp_handspin', 'sp_divekick']);
    // 换成忍者站姿：没有 623 的招，236 的波动、撑地回旋排前面；站姿自带的旋风腿（214）排最后
    expect(itemsBuild(fourItems, [], undefined, 'ninja').quick).toEqual(['sp_fireball', 'sp_handspin', 'sp_divekick', 'sp_spinkick']);
    // 换成拳击站姿：升龙没了，多出 236K 的组合拳一式，排在同指令的撑地回旋后面（规则顺序）
    expect(itemsBuild(fourItems, [], undefined, 'boxing').quick).toEqual(['sp_fireball', 'sp_clawrush', 'sp_handspin', 'sp_divekick']);
    // 候选顺序：超必杀都排在普通必杀技后面
    const c = quickCandidates(four);
    const firstSuper = c.findIndex((id) => id.startsWith('su_'));
    expect(firstSuper).toBeGreaterThan(0);
    expect(c.slice(firstSuper).every((id) => id.startsWith('su_'))).toBe(true);
  });
});

describe('出招', () => {
  it('按技能键直接放出槽里的必杀技，伤害打 8 折', () => {
    const quick = fight(itemsBuild(fire(), [], ['sp_fireball']), undefined, 260);
    const ev = run(quick, 80, at(0, IN.SP));
    const qHit = ev.find((e) => e.kind === 'hit' && e.move === 'sp_fireball');
    expect(qHit).toBeTruthy();

    const motion = fight(itemsBuild(fire(), []), undefined, 260);
    const ev2 = run(motion, 80, (t) => [D, D | R, R | IN.LP][t] ?? 0);
    const mHit = ev2.find((e) => e.kind === 'hit' && e.move === 'sp_fireball');
    expect(mHit).toBeTruthy();
    expect(qHit!.damage).toBe(Math.trunc((mHit!.damage * QUICK_DMG_PCT) / 100));
  });

  it('方向选槽：→ + 技能键放第 2 槽', () => {
    // 人人都有 2 槽，不用再靠科技装备开第 2 槽
    const b = karate(fire(), ['sp_uppercut', 'sp_fireball']);
    expect(b.quick).toEqual(['sp_uppercut', 'sp_fireball']);
    const s = fight(b);
    run(s, 2, at(0, R | IN.SP));
    expect(s.fighters[0].move?.id).toBe('sp_fireball');
    expect(s.fighters[0].move?.quick).toBe(true);
    const s2 = fight(b);
    run(s2, 2, at(0, IN.SP));
    expect(s2.fighters[0].move?.id).toBe('sp_uppercut');
  });

  it('普通技命中后可以用技能键取消接必杀技', () => {
    const s = fight(karate(fire(), ['sp_uppercut']), undefined, 50);
    const ev = run(s, 60, (t) => (t === 0 ? IN.LP : t === 6 ? IN.SP : 0));
    const hits = ev.filter((e) => e.kind === 'hit' && e.attacker === 0).map((e) => e.move);
    expect(hits).toEqual(['s_lp', 'sp_uppercut']);
  });

  it('超必杀也能放进槽：能量够才出，不够什么都不出', () => {
    const b = itemsBuild([], [], ['su_burst']);
    // 第 2 槽没有别的招可放，空着
    expect(b.quick).toEqual(['su_burst', '']);
    const poor = fight(b);
    run(poor, 3, at(0, IN.SP));
    expect(poor.fighters[0].move).toBeNull();
    const rich = fight(b);
    rich.fighters[0].meter = CHAR.meterBar;
    const ev = run(rich, 3, at(0, IN.SP));
    expect(ev.some((e) => e.kind === 'super')).toBe(true);
    expect(rich.fighters[0].meter).toBe(0);
  });

  it('按住不放只出一次', () => {
    const s = fight(itemsBuild(fire(), [], ['sp_fireball']), undefined, 300);
    run(s, 120, () => IN.SP);
    // 第一发打中之后再也没有新的输入（按住不算重新按）
    expect(s.fighters[0].move).toBeNull();
  });

  it('空中招放在槽里时在空中使出', () => {
    const b = itemsBuild(kitItems('ninja'), [], ['sp_divekick']);
    expect(b.quick[0]).toBe('sp_divekick');
    const s = fight(b, undefined, 300);
    run(s, 14, (t) => (t === 0 ? IN.UP : t === 12 ? IN.SP : 0));
    expect(s.fighters[0].state).toBe('air');
    expect(s.fighters[0].move?.id).toBe('sp_divekick');
    // 地面按不出空中招
    const g = fight(b, undefined, 300);
    run(g, 3, at(0, IN.SP));
    expect(g.fighters[0].move).toBeNull();
  });

  it('没指定时 ← + 技能键 在只有 1 个槽时什么都不出', () => {
    const s = fight(itemsBuild(fire(), []));
    run(s, 3, at(0, L | IN.SP));
    expect(s.fighters[0].move).toBeNull();
  });
});
