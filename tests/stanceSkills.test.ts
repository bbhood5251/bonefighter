import { describe, expect, it } from 'vitest';
import { MOVES } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { getAllItems, itemsBuild, itemsSkills } from '../src/equipment/registry';
import { BASE_STATS, moveOf } from '../src/logic/build';
import { evaluateSkills } from '../src/logic/skills';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import { CLIPS } from '../src/render/animations';
import { STANCES } from '../src/render/stances';
import { formatCheck } from '../src/ui/skillText';

// 站姿参与技能解锁：和装备标签一样是解锁条件，结果进构建（联机双方必须一致）。
// 每个站姿（空手道是基准）有自己的一套站立普通技，连携小技也按站姿分。

const stanceRules = SKILL_RULES.filter((r) => r.requires.stance);
const CHAIN = ['cmd_elbow', 'cmd_stepkick', 'cmd_palm'];
const build = (stance?: string) => itemsBuild([], [], undefined, stance);
const STAND = ['LP', 'HP', 'LK', 'HK'] as const;

describe('站姿解锁', () => {
  it('规则里写的站姿 id 都存在；空手道是基准，没有替换普通技的规则', () => {
    const ids = STANCES.map((s) => s.id);
    for (const r of stanceRules) for (const id of r.requires.stance!) expect(ids, r.id).toContain(id);
    expect(stanceRules.some((r) => r.kind === 'normal' && r.requires.stance!.includes('karate'))).toBe(false);
    // 其余每个站姿：站立四个键各一条，外加下重脚
    for (const id of ids.filter((x) => x !== 'karate')) {
      const slots = stanceRules.filter((r) => r.kind === 'normal' && r.requires.stance!.includes(id)).map((r) => r.replaces);
      for (const b of STAND) expect(slots, `${id} stand.${b}`).toContain(`stand.${b}`);
      if (id !== 'sword') expect(slots, id).toContain('crouch.HK');
    }
  });

  it('不传站姿、或传不认识的站姿，都当默认的空手道', () => {
    const karate = build('karate');
    expect(build()).toEqual(karate);
    expect(build('no-such-stance').normals).toEqual(karate.normals);
    expect(karate.moveData).toEqual({});
    expect(karate.normals.stand).toEqual({ LP: 's_lp', HP: 's_hp', LK: 's_lk', HK: 's_hk' });
  });

  it('选了站姿只解锁它自己的那些', () => {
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
    const check = itemsSkills([], [], 'boxing').report.find((r) => r.rule.id === 'st_boxing_lp')!.checks[0];
    expect(formatCheck(check)).toBe('站姿：拳击');
  });
});

describe('各站姿自己的站立普通技', () => {
  it('五个站姿各有四招，都是独立的招式，动作片段都存在', () => {
    const seen = new Set<string>();
    for (const st of STANCES.filter((s) => s.id !== 'karate')) {
      const b = build(st.id);
      for (const btn of STAND) {
        const id = b.normals.stand[btn];
        expect(id, `${st.id} ${btn}`).not.toBe(build('karate').normals.stand[btn]);
        expect(seen.has(id), id).toBe(false);
        seen.add(id);
        const m = MOVES[id];
        expect(m.stance, id).toBe('stand');
        expect(CLIPS[m.anim ?? id], id).toBeDefined();
        expect(m.hurtExtend, id).toBeDefined();
      }
    }
    expect(seen.size).toBe(20);
  });

  it('拳击：手快脚弱。刺拳全场最快；摆拳能接后手直拳；重脚位置是拳，能接必杀技', () => {
    const b = build('boxing');
    const [lp, hp, lk, hk] = STAND.map((k) => moveOf(b, b.normals.stand[k]));
    for (const st of STANCES) {
      const o = build(st.id);
      for (const k of STAND) expect(lp.startup, `${st.id} ${k}`).toBeLessThanOrEqual(moveOf(o, o.normals.stand[k]).startup);
    }
    expect(hp.startup).toBeLessThan(MOVES.s_hp.startup);
    expect(hp.cancelInto).toContain('stand.HK');
    expect(hk.specialCancel).toBe(true);
    expect(hk.hitboxes[0].y).toBeGreaterThan(80);
    expect(hk.advance).toBeDefined();
    // 前蹬：伤害最低的一档，推得最远，接不了别的
    expect(lk.damage).toBeLessThan(MOVES.s_lk.damage);
    expect(lk.push).toBeGreaterThan(MOVES.s_lk.push);
    expect(lk.cancelInto).toBeUndefined();
    expect(lk.specialCancel).toBeUndefined();
    expect(moveOf(b, b.normals.crouch.HP).startup).toBeLessThan(MOVES.c_hp.startup);
  });

  it('剑客：打得远、出手慢。居合斩是最远的重拳；轻脚是带滑步的下段；轻拳不能连点', () => {
    const b = build('sword');
    const [lp, hp, lk, hk] = STAND.map((k) => moveOf(b, b.normals.stand[k]));
    const reach = (m: typeof hp) => m.hitboxes[0].x + m.hitboxes[0].w;
    for (const st of STANCES) {
      const o = build(st.id);
      expect(reach(hp), st.id).toBeGreaterThanOrEqual(reach(moveOf(o, o.normals.stand.HP)));
    }
    expect(hp.startup).toBeGreaterThan(MOVES.s_hp.startup);
    expect(lk.level).toBe('low');
    expect(lk.advance).toBeDefined();
    expect(lp.cancelInto).not.toContain('stand.LP');
    expect(reach(lp)).toBeGreaterThan(reach(MOVES.s_lp));
    expect(reach(hk)).toBeGreaterThan(reach(MOVES.s_hk));
  });

  it('忍者：最快最轻。每招都不比空手道慢、伤害都更低；重拳带突进；重攻击没有霸体', () => {
    const b = build('ninja');
    const k = build('karate');
    for (const btn of STAND) {
      const m = moveOf(b, b.normals.stand[btn]);
      const base = moveOf(k, k.normals.stand[btn]);
      expect(m.startup, btn).toBeLessThan(base.startup);
      expect(m.damage, btn).toBeLessThan(base.damage);
      expect(m.armor, btn).toBeUndefined();
    }
    expect(moveOf(b, b.normals.stand.HP).advance).toBeDefined();
  });

  it('重装：最慢最疼。每招都比空手道慢、伤害都更高；重攻击有霸体；轻脚是下段；重脚踢倒', () => {
    const b = build('heavy');
    const k = build('karate');
    for (const btn of STAND) {
      const m = moveOf(b, b.normals.stand[btn]);
      const base = moveOf(k, k.normals.stand[btn]);
      expect(m.startup, btn).toBeGreaterThan(base.startup);
      expect(m.damage, btn).toBeGreaterThan(base.damage);
    }
    expect(moveOf(b, b.normals.stand.HP).armor).toBe(true);
    expect(moveOf(b, b.normals.stand.HK).armor).toBe(true);
    expect(moveOf(b, b.normals.stand.HK).knockdown).toBe(true);
    expect(moveOf(b, b.normals.stand.LK).level).toBe('low');
    expect(moveOf(b, b.normals.stand.LP).cancelInto).toEqual(['stand.HP']);
  });

  it('铁舞：收招短、边打边滑。每招收招都比空手道短；重攻击带滑步；弹踢能自己连点', () => {
    const b = build('ironwaltz');
    const k = build('karate');
    for (const btn of STAND) {
      expect(moveOf(b, b.normals.stand[btn]).recovery, btn).toBeLessThan(moveOf(k, k.normals.stand[btn]).recovery);
    }
    expect(moveOf(b, b.normals.stand.HP).advance).toBeDefined();
    expect(moveOf(b, b.normals.stand.HK).advance).toBeDefined();
    expect(moveOf(b, b.normals.stand.LK).cancelInto).toContain('stand.LK');
  });

  it('装备换掉的位置以装备为准；装备的数值修正照样叠在站姿的招上', () => {
    const all = getAllItems();
    // 重型腿甲：站轻脚 = 低扫踢，不管什么站姿
    const greaves = all.find((it) => it.id === 'greaves_iron')!;
    for (const st of STANCES) expect(itemsBuild([greaves], [], undefined, st.id).normals.stand.LK, st.id).toBe('s_lk_low');
    // 背着大剑：剑客的居合斩再加长、变慢、变疼，拔出剑来
    const sword = all.find((it) => it.id === 'sword_back')!;
    const b = itemsBuild([sword], [], undefined, 'sword');
    const hp = moveOf(b, b.normals.stand.HP);
    expect(hp.id).toBe('s_hp_sword');
    expect(hp.hitboxes[0].w).toBe(MOVES.s_hp_sword.hitboxes[0].w + 40);
    expect(hp.damage).toBe(MOVES.s_hp_sword.damage + 25);
    expect(hp.wield).toBe(true);
  });

  it('对局里真的生效：拳击的站重拳比空手道早 2 帧出判定，打出来的是摆拳', () => {
    const firstActive = (stance?: string): [string, number] => {
      const s = createGame([build(stance), build()]);
      for (let i = 0; i < 200 && s.phase !== 'fight'; i++) step(s, [0, 0]);
      step(s, [IN.HP, 0]);
      for (let i = 0; i < 30; i++) {
        const mv = s.fighters[0].move;
        if (mv && mv.frame >= moveOf(s.builds[0], mv.id).startup - 1) return [mv.id, mv.frame];
        step(s, [0, 0]);
      }
      return ['', -1];
    };
    expect(firstActive()).toEqual(['s_hp', MOVES.s_hp.startup - 1]);
    expect(firstActive('boxing')).toEqual(['s_hp_boxing', MOVES.s_hp.startup - 3]);
  });
});

describe('连携小技按站姿分', () => {
  const has = (stance: string) => CHAIN.filter((id) => build(stance).commands.includes(id));

  it('重装没有，拳击只有崩掌，剑客只有垫步踢，空手道顶肘 + 崩掌，忍者顶肘 + 垫步踢，铁舞都会', () => {
    expect(has('heavy')).toEqual([]);
    expect(has('boxing')).toEqual(['cmd_palm']);
    expect(has('sword')).toEqual(['cmd_stepkick']);
    expect(has('karate')).toEqual(['cmd_elbow', 'cmd_palm']);
    expect(has('ninja')).toEqual(['cmd_elbow', 'cmd_stepkick']);
    expect(has('ironwaltz')).toEqual(CHAIN);
  });

  it('没有的那一招，前 + 键出的就是普通技', () => {
    const s = createGame([build('heavy'), build()]);
    for (let i = 0; i < 200 && s.phase !== 'fight'; i++) step(s, [0, 0]);
    step(s, [IN.RIGHT | IN.LP, 0]);
    expect(s.fighters[0].move?.id).toBe('s_lp_heavy');
  });
});
