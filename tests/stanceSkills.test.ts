import { describe, expect, it } from 'vitest';
import { MOVES } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { getAllItems, itemsBuild, itemsSkills } from '../src/equipment/registry';
import { BASE_STATS, moveOf } from '../src/logic/build';
import { evaluateSkills } from '../src/logic/skills';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import { STANCES } from '../src/render/stances';
import { formatCheck } from '../src/ui/skillText';

// 站姿参与技能解锁：和装备标签一样是解锁条件，结果进构建（联机双方必须一致）。

const stanceRules = SKILL_RULES.filter((r) => r.requires.stance);

describe('站姿解锁', () => {
  it('规则里写的站姿 id 都存在；默认的空手道没有专属技能', () => {
    const ids = STANCES.map((s) => s.id);
    for (const r of stanceRules) for (const id of r.requires.stance!) expect(ids, r.id).toContain(id);
    expect(stanceRules.some((r) => r.requires.stance!.includes('karate'))).toBe(false);
    // 其余每个站姿至少一条（站姿流派修正，部分站姿还有专属的下重脚）
    for (const id of ids.filter((x) => x !== 'karate')) {
      expect(stanceRules.filter((r) => r.requires.stance!.includes(id)).length, id).toBeGreaterThanOrEqual(1);
    }
  });

  it('不传站姿、或传不认识的站姿，站姿技能都不解锁，构建和以前一样', () => {
    const none = itemsBuild([], []);
    expect(itemsBuild([], [], undefined, 'karate')).toEqual(none);
    expect(itemsBuild([], [], undefined, 'no-such-stance')).toEqual(none);
    expect(none.moveData).toEqual({});
    for (const r of itemsSkills([], []).report.filter((x) => x.rule.requires.stance)) expect(r.ok, r.rule.id).toBe(false);
  });

  it('选了站姿只解锁它自己的那条', () => {
    for (const st of STANCES) {
      const got = itemsSkills([], [], st.id).report.filter((r) => r.ok && r.rule.requires.stance).map((r) => r.rule.id);
      expect(got, st.id).toEqual(stanceRules.filter((r) => r.requires.stance!.includes(st.id)).map((r) => r.id));
    }
  });

  it('站姿条件和别的条件要同时满足', () => {
    const rules = [{ ...SKILL_RULES[0], id: 'x', requires: { stance: ['boxing'], slotTags: { hands: ['fist'] } } }];
    const fist = [{ slot: 'hands', tags: ['fist'] }];
    const ok = (items: typeof fist, stance?: string) => evaluateSkills({ stats: BASE_STATS, items, stance }, rules).report[0].ok;
    expect(ok(fist, 'boxing')).toBe(true);
    expect(ok(fist, 'ninja')).toBe(false);
    expect(ok([], 'boxing')).toBe(false);
    expect(ok(fist)).toBe(false);
  });

  it('解锁条件显示成站姿的名字', () => {
    const check = itemsSkills([], [], 'boxing').report.find((r) => r.rule.id === 'st_boxing')!.checks[0];
    expect(formatCheck(check)).toBe('站姿：拳击');
  });
});

describe('站姿修正招式', () => {
  it('拳击：站重拳发生 -2、伤害 -10；别的招不变', () => {
    const b = itemsBuild([], [], undefined, 'boxing');
    expect(moveOf(b, 's_hp').startup).toBe(MOVES.s_hp.startup - 2);
    expect(moveOf(b, 's_hp').damage).toBe(MOVES.s_hp.damage - 10);
    expect(moveOf(b, 's_hk')).toEqual(MOVES.s_hk);
    expect(b.maxHp).toBe(itemsBuild([], []).maxHp);
  });

  it('各站姿的数值', () => {
    const mv = (stance: string, id: string) => moveOf(itemsBuild([], [], undefined, stance), id);
    expect(mv('sword', 's_hp').hitboxes[0].w).toBe(MOVES.s_hp.hitboxes[0].w + 10);
    expect(mv('sword', 's_hp').recovery).toBe(MOVES.s_hp.recovery + 2);
    // 剑客的加长不是武器：不让 IK 把手当成握着武器
    expect(mv('sword', 's_hp').weapon).toBeUndefined();
    expect(mv('ninja', 's_lk').startup).toBe(MOVES.s_lk.startup - 1);
    expect(mv('heavy', 's_hk').damage).toBe(MOVES.s_hk.damage + 15);
    expect(mv('heavy', 's_hk').startup).toBe(MOVES.s_hk.startup + 2);
    expect(mv('ironwaltz', 's_hk').recovery).toBe(MOVES.s_hk.recovery - 3);
  });

  it('和装备的修正叠加：剑客 + 大剑', () => {
    const sword = getAllItems().find((it) => it.id === 'sword_back')!;
    const plain = moveOf(itemsBuild([sword], []), 's_hp');
    const both = moveOf(itemsBuild([sword], [], undefined, 'sword'), 's_hp');
    expect(both.hitboxes[0].w).toBe(plain.hitboxes[0].w + 10);
    expect(both.recovery).toBe(plain.recovery + 2);
    expect(both.weapon).toBe(plain.weapon);
  });

  it('对局里真的生效：拳击的站重拳早 2 帧出判定', () => {
    const firstActive = (stance?: string): number => {
      const s = createGame([itemsBuild([], [], undefined, stance), itemsBuild([], [])]);
      for (let i = 0; i < 200 && s.phase !== 'fight'; i++) step(s, [0, 0]);
      step(s, [IN.HP, 0]);
      for (let i = 0; i < 30; i++) {
        const mv = s.fighters[0].move;
        if (mv && mv.id === 's_hp' && mv.frame >= moveOf(s.builds[0], 's_hp').startup - 1) return mv.frame;
        step(s, [0, 0]);
      }
      return -1;
    };
    const base = firstActive();
    expect(base).toBe(MOVES.s_hp.startup - 1);
    expect(firstActive('boxing')).toBe(base - 2);
  });
});
