import { describe, expect, it } from 'vitest';
import { MOVES, MOVE_TABLE, hitboxesAt } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { getAllItems, itemsBuild, itemsSkills } from '../src/equipment/registry';
import { BASE_STATS, moveOf } from '../src/logic/build';
import { evaluateSkills } from '../src/logic/skills';
import { IN } from '../src/logic/input';
import { activeHitboxes, createGame, step } from '../src/logic/sim';
import { SUB } from '../src/logic/fixed';
import { CLIPS, CLIP_META } from '../src/render/animations';
import { animate } from '../src/render/animator';
import { STANCES, stanceById } from '../src/render/stances';
import { formatCheck } from '../src/ui/skillText';

// 站姿参与技能解锁：和装备标签一样是解锁条件，结果进构建（联机双方必须一致）。
// 每个站姿（空手道是基准）有自己的一套站立普通技，连携小技也按站姿分。

const stanceRules = SKILL_RULES.filter((r) => r.requires.stance);
const CHAIN = ['cmd_elbow', 'cmd_stepkick', 'cmd_palm'];
const build = (stance?: string) => itemsBuild([], [], undefined, stance);
const STAND = ['LP', 'HP', 'LK', 'HK'] as const;

describe('站姿解锁', () => {
  it('规则里写的站姿 id 都存在；每个站姿换掉哪些键', () => {
    const ids = STANCES.map((s) => s.id);
    for (const r of stanceRules) for (const id of r.requires.stance!) expect(ids, r.id).toContain(id);
    const slotsOf = (id: string) => [...new Set(stanceRules.filter((r) => r.kind === 'normal' && r.requires.stance!.includes(id)).map((r) => r.replaces))].sort();
    // 空手道只换下重脚和跳重脚，别的都用默认的
    expect(slotsOf('karate')).toEqual(['air.HK', 'crouch.HK']);
    // 其余每个站姿：站立四个键各一条，外加下重脚（剑客用默认的扫堂腿）
    for (const id of ids.filter((x) => x !== 'karate')) {
      for (const b of STAND) expect(slotsOf(id), `${id} stand.${b}`).toContain(`stand.${b}`);
      if (id !== 'sword') expect(slotsOf(id), id).toContain('crouch.HK');
    }
    // 空中：忍者三招，重装一招，铁舞三招，拳击一招，剑客一招
    const air = (id: string) => slotsOf(id).filter((x) => x!.startsWith('air.'));
    expect(air('ninja')).toEqual(['air.HK', 'air.HP', 'air.LP']);
    expect(air('heavy')).toEqual(['air.HK']);
    expect(air('ironwaltz')).toEqual(['air.HK', 'air.HP', 'air.LK']);
    expect(air('boxing')).toEqual(['air.HP']);
    expect(air('sword')).toEqual(['air.LP']);
  });

  it('不传站姿、或传不认识的站姿：站姿的规则一条都不中，只有默认那套普通技，没有连携小技', () => {
    const none = build();
    expect(build('no-such-stance')).toEqual(none);
    expect(none.normals).toEqual(MOVE_TABLE);
    expect(none.commands).toEqual([]);
    expect(none.moveData).toEqual({});
    for (const r of itemsSkills([], []).report.filter((x) => x.rule.requires.stance)) expect(r.ok, r.rule.id).toBe(false);
  });

  it('选了站姿只解锁它自己的那些', () => {
    for (const st of STANCES) {
      const got = itemsSkills([], [], st.id).report.filter((r) => r.ok && r.rule.requires.stance).map((r) => r.rule.id);
      // 另外还要装备条件的（空手道背着大剑的「拔剑」、机甲的周期招式）、属性门槛的（空手道的回受、骨头踢）不算
      expect(got, st.id).toEqual(stanceRules.filter((r) => !r.disabled && r.requires.stance!.includes(st.id) && !r.requires.slotTags && !r.requires.stats && !r.requires.tags).map((r) => r.id));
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
  it('八个站姿各有四招，都是独立的招式，动作片段都存在', () => {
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
    expect(seen.size).toBe(32);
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

  it('铁舞：收招短。每招收招都比空手道短；站重脚带滑步；弹踢能自己连点', () => {
    const b = build('ironwaltz');
    const k = build('karate');
    for (const btn of STAND) {
      expect(moveOf(b, b.normals.stand[btn]).recovery, btn).toBeLessThan(moveOf(k, k.normals.stand[btn]).recovery);
    }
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

  it('重装没有，拳击、空手道只有崩掌，剑客、忍者只有垫步踢，铁舞两个都会（顶肘停用）', () => {
    expect(has('heavy')).toEqual([]);
    expect(has('boxing')).toEqual(['cmd_palm']);
    expect(has('sword')).toEqual(['cmd_stepkick']);
    expect(has('karate')).toEqual(['cmd_palm']);
    expect(has('ninja')).toEqual(['cmd_stepkick']);
    expect(has('ironwaltz')).toEqual(['cmd_stepkick', 'cmd_palm']);
  });

  it('没有的那一招，前 + 键出的就是普通技', () => {
    const s = createGame([build('heavy'), build()]);
    for (let i = 0; i < 200 && s.phase !== 'fight'; i++) step(s, [0, 0]);
    step(s, [IN.RIGHT | IN.LP, 0]);
    expect(s.fighters[0].move?.id).toBe('s_lp_heavy');
  });
});

describe('空手道', () => {
  const b = build('karate');

  it('稳重：站着的四招和蹲重拳都是默认的，只有下重脚（后腿扫）和跳重脚（侧身飞踢）是自己的', () => {
    expect(b.normals.stand).toEqual(MOVE_TABLE.stand);
    expect(b.normals.crouch).toEqual({ ...MOVE_TABLE.crouch, HK: 'c_hk_karate' });
    expect(b.normals.air).toEqual({ ...MOVE_TABLE.air, HK: 'j_hk_karate' });
    for (const id of ['c_hk_karate', 'j_hk_karate']) expect(CLIPS[id], id).toBeDefined();
    // 后腿扫用的是后面那条腿
    expect(CLIP_META.c_hk_karate.strike).toBe('leg_L');
    expect(CLIP_META.j_hk_karate.strike).toBe('leg_R');
    const reach = (id: string) => MOVES[id].hitboxes[0].x + MOVES[id].hitboxes[0].w;
    expect(MOVES.c_hk_karate).toMatchObject({ level: 'low', knockdown: true });
    expect(reach('c_hk_karate')).toBeGreaterThan(reach('c_hk'));
    expect(reach('j_hk_karate')).toBeGreaterThan(reach('j_hk'));
    // 背着大剑照常是拔剑横斩
    const sword = getAllItems().find((it) => it.id === 'sword_back')!;
    expect(moveOf(itemsBuild([sword], [], undefined, 'karate'), 's_hp').wield).toBe(true);
  });
});

describe('铁舞的腿法', () => {
  const b = build('ironwaltz');

  it('站重拳是直踢、蹲重拳是冲天踢，都是用腿', () => {
    expect(b.normals.stand.HP).toBe('s_hp_waltz');
    expect(b.normals.crouch.HP).toBe('c_hp_waltz');
    expect(MOVES.s_hp_waltz.name).toBe('直踢');
    expect(MOVES.c_hp_waltz.name).toBe('冲天踢');
    expect(CLIP_META.s_hp_waltz.strike).toBe('leg_R');
    expect(CLIP_META.c_hp_waltz.strike).toBe('leg_R');
    // 动作片段的帧数和招式对得上
    expect(CLIPS.s_hp_waltz.length).toBe(MOVES.s_hp_waltz.startup - 1 + MOVES.s_hp_waltz.active + MOVES.s_hp_waltz.recovery);
    expect(CLIPS.c_hp_waltz.length).toBe(MOVES.c_hp_waltz.startup - 1 + MOVES.c_hp_waltz.active + MOVES.c_hp_waltz.recovery);
  });

  it('直踢比默认的站重拳远、收招短、能接重脚、没有霸体；冲天踢打头顶上方，比默认的蹲重拳快', () => {
    const reach = (id: string) => MOVES[id].hitboxes[0].x + MOVES[id].hitboxes[0].w;
    expect(reach('s_hp_waltz')).toBeGreaterThan(reach('s_hp'));
    expect(MOVES.s_hp_waltz.recovery).toBeLessThan(MOVES.s_hp.recovery);
    expect(MOVES.s_hp_waltz.cancelInto).toContain('stand.HK');
    expect(MOVES.s_hp_waltz.armor).toBeUndefined();
    const up = MOVES.c_hp_waltz.hitboxes[0];
    expect(up.y + up.h).toBeGreaterThan(180);
    expect(MOVES.c_hp_waltz.recovery).toBeLessThan(MOVES.c_hp.recovery);
  });

  it('背着大剑时站重拳让给拔剑横斩，冲天踢照旧', () => {
    const sword = getAllItems().find((it) => it.id === 'sword_back')!;
    const withSword = itemsBuild([sword], [], undefined, 'ironwaltz');
    expect(withSword.normals.stand.HP).toBe('s_hp');
    expect(moveOf(withSword, 's_hp').wield).toBe(true);
    expect(withSword.normals.crouch.HP).toBe('c_hp_waltz');
  });
});

describe('各站姿空中的招', () => {
  /** 0 号原地起跳，升到最高点附近按一下 btn，返回这一跳里的情况 */
  function jumpAttack(stance: string, btn: number, opts: { gap?: number; again?: boolean } = {}) {
    const s = createGame([build(stance), build()]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[0].x = 500 * SUB;
    s.fighters[1].x = (500 + (opts.gap ?? 400)) * SUB;
    const b = s.builds[0];
    const seen: { id: string; frame: number; boxes: number; y: number }[] = [];
    let jumps = 0;
    let wasUp = false;
    for (let t = 0; t < 140; t++) {
      const f = s.fighters[0];
      // 第 0 帧起跳；要二段跳的话，开始下落之后再按一次上
      const up = t === 0 || (!!opts.again && t === 36);
      const press = t === 14 && !opts.again ? btn : 0;
      step(s, [(up ? IN.UP : 0) | press, 0]);
      if (f.state === 'air' && f.vy > 0 && !wasUp) jumps++;
      wasUp = f.state === 'air' && f.vy > 0;
      if (f.move) seen.push({ id: f.move.id, frame: f.move.frame, boxes: activeHitboxes(f, b).length, y: f.y });
      if (t > 20 && f.state !== 'air' && f.state !== 'jumpSquat') break;
    }
    return { seen, jumps, s };
  }

  it('忍者：起跳带一个筋斗，只是动作——不会二段跳', () => {
    for (const st of STANCES) expect(build(st.id).passives, st.id).not.toContain('double_jump');
    expect(jumpAttack('ninja', 0, { again: true }).jumps).toBe(1);
    // 筋斗：只有忍者站姿有，骨盆转一整圈（太极也换了起跳片段，但只是双手的姿势，不翻）
    expect(STANCES.filter((x) => x.jump).map((x) => x.id)).toEqual(['ninja', 'taichi']);
    expect(CLIPS.jump_taichi.keys.every((k) => !k.pose.pelvis)).toBe(true);
    const flip = CLIPS[stanceById('ninja').jump!];
    expect(flip.keys[0].pose.pelvis).toBe(0);
    expect(flip.keys[flip.keys.length - 1].pose.pelvis).toBe(360);
    expect(CLIP_META.jump_flip.override).toContain('pelvis');
    // 离地后播筋斗；这一跳出过招之后回到普通的收腿姿势；别的站姿一直是普通的
    const air = { ...createGame().fighters[0], state: 'air' as const, stateFrame: 8, y: 50 * SUB };
    const rates = { fwd: 1, back: 1, run: 1, backdash: 1 };
    expect(animate(air, rates, build('ninja'), undefined, stanceById('ninja').jump)).toMatchObject({ clip: 'jump_flip', frame: 8 });
    expect(animate({ ...air, airActionUsed: true }, rates, build('ninja'), undefined, stanceById('ninja').jump).clip).toBe('jump');
    expect(animate(air, rates, build('karate'), undefined, stanceById('karate').jump).clip).toBe('jump');
  });

  it('忍者：轻拳往正下方劈，判定伸到身后（跳过头顶也打得到）；重拳斜着往下、够得远；重脚是飞膝，贴身、偏高、留得久', () => {
    const b = build('ninja');
    const lp = MOVES[b.normals.air.LP].hitboxes[0];
    expect(lp.x).toBeLessThan(0);
    expect(lp.x + lp.w).toBeGreaterThan(20);
    expect(lp.y).toBeLessThan(MOVES.j_lp.hitboxes[0].y);
    const hp = MOVES[b.normals.air.HP];
    expect(hp.hitboxes[0].y).toBeLessThan(MOVES.j_hp.hitboxes[0].y);
    expect(hp.hitboxes[0].x + hp.hitboxes[0].w).toBeGreaterThan(MOVES.j_hp.hitboxes[0].x + MOVES.j_hp.hitboxes[0].w);
    expect(hp.active).toBeGreaterThan(MOVES.j_hp.active);
    const hk = MOVES[b.normals.air.HK];
    expect(hk.name).toBe('飞膝');
    expect(hk.startup).toBeLessThan(MOVES.j_hk.startup);
    expect(hk.active).toBeGreaterThanOrEqual(2 * MOVES.j_hk.active);
    expect(hk.hitboxes[0].x + hk.hitboxes[0].w).toBeLessThan(MOVES.j_hk.hitboxes[0].x + MOVES.j_hk.hitboxes[0].w);
    expect(hk.hitboxes[0].y).toBeGreaterThan(MOVES.j_hk.hitboxes[0].y);
    // 膝盖不是肢体末端，不做对准：判定框是照动作里膝盖的位置定的
    expect(CLIP_META.j_hk_ninja.strike).toBeUndefined();
  });

  it('重装：跳重脚是双腿蹬，出手慢，判定留得比谁都久', () => {
    const m = MOVES[build('heavy').normals.air.HK];
    expect(m.id).toBe('j_hk_heavy');
    expect(m.startup).toBeGreaterThan(MOVES.j_hk.startup);
    // 铁舞、忍者、拳击（扑爪一直扎到落地）各有自己留得久的空中招，只和默认的比
    for (const st of STANCES.filter((x) => x.id !== 'heavy' && x.id !== 'ironwaltz' && x.id !== 'ninja' && x.id !== 'boxing')) {
      const o = build(st.id);
      for (const k of ['LP', 'HP', 'LK', 'HK'] as const) expect(m.active, `${st.id} ${k}`).toBeGreaterThan(MOVES[o.normals.air[k]].active);
    }
    expect(m.damage).toBeGreaterThan(MOVES.j_hk.damage);
  });

  it('铁舞 · 翻身双踢：倒立时就有判定（在头顶上方），再跟着脚转到正前方、斜下方，落地才结束', () => {
    const m = MOVES.j_hk_waltz;
    expect(m.name).toBe('翻身双踢');
    const first = m.startup - 1;
    const at = (f: number) => hitboxesAt(m, f)[0];
    const cx = (f: number) => at(f).x + at(f).w / 2;
    const cy = (f: number) => at(f).y + at(f).h / 2;
    // 出手不比默认的跳重脚慢：早按就有压制
    expect(m.startup).toBeLessThanOrEqual(MOVES.j_hk.startup);
    // 头顶上方 → 正前方 → 斜下方
    expect(cy(first)).toBeGreaterThan(130);
    expect(Math.abs(cx(first))).toBeLessThan(20);
    expect(cx(6)).toBeGreaterThan(50);
    expect(cy(6)).toBeLessThan(cy(first));
    expect(cy(6)).toBeGreaterThan(40);
    expect(cy(8)).toBeLessThan(30);
    expect(cx(8)).toBeGreaterThan(40);
    expect(at(30)).toEqual(at(8));
    // 斜下方那一段比默认的跳重脚低
    expect(at(8).y).toBeLessThan(MOVES.j_hk.hitboxes[0].y);
    // 对局里：起跳后按重脚，出了判定之后一直到落地前一帧都还有
    const { seen } = jumpAttack('ironwaltz', IN.HK);
    const kick = seen.filter((x) => x.id === 'j_hk_waltz');
    expect(kick.length).toBeGreaterThan(20);
    expect(kick[kick.length - 1].boxes).toBe(1);
    expect(kick.filter((x) => x.frame >= first).every((x) => x.boxes === 1)).toBe(true);
    expect(kick.filter((x) => x.frame < first).every((x) => x.boxes === 0)).toBe(true);
  });

  it('铁舞 · 翻身双踢的动作：骨盆转一整圈，倒立时腿已经蹬直，最后两条腿并拢朝斜下方、身子后仰', () => {
    const keys = CLIPS.j_hk_waltz.keys;
    const first = MOVES.j_hk_waltz.startup - 1;
    const key = (f: number) => keys.find((k) => k.f === f)!.pose;
    expect(CLIPS.j_hk_waltz.length).toBe(first + MOVES.j_hk_waltz.active + MOVES.j_hk_waltz.recovery);
    expect(CLIP_META.j_hk_waltz.override).toContain('pelvis');
    // 一圈：0 → 360，每一段不超过 120°（保证插值都往同一个方向转）
    const turn = keys.filter((k) => k.f <= 8).map((k) => k.pose.pelvis!);
    expect(turn[0]).toBe(0);
    expect(turn[turn.length - 1]).toBe(360);
    for (let i = 1; i < turn.length; i++) {
      expect(turn[i]).toBeGreaterThan(turn[i - 1]);
      expect(turn[i] - turn[i - 1]).toBeLessThanOrEqual(120);
    }
    // 出判定的那一帧正好倒立（转了 180°），两条腿伸直、和上身成一条直线
    const up = key(first);
    expect(up.pelvis).toBe(180);
    expect(up.shin_R).toBe(0);
    expect(up.shin_L).toBe(0);
    expect(Math.abs(up.thigh_R! - 90)).toBeLessThan(10);
    expect(Math.abs(up.torso! + 90)).toBeLessThan(10);
    // 最后的姿势：两条腿都伸直、方向差不到 15°、朝斜下方；上身往后仰过 120°；一直保持到快结束
    const kick = key(8);
    expect(kick.shin_R).toBe(0);
    expect(kick.shin_L).toBe(0);
    expect(Math.abs(kick.thigh_R! - kick.thigh_L!)).toBeLessThan(15);
    expect(kick.thigh_R).toBeGreaterThan(30);
    expect(kick.thigh_R).toBeLessThan(60);
    expect(kick.torso).toBeLessThan(-120);
    expect(key(first + MOVES.j_hk_waltz.active - 1).thigh_R).toBe(kick.thigh_R);
  });

  it('铁舞 · 回天掌：先头朝下斜着扎，再整个身子逆时针往上扬 45°，判定从斜下方跟到正前方', () => {
    const m = MOVES.j_hp_waltz;
    const first = m.startup - 1;
    const at = (f: number) => hitboxesAt(m, f)[0];
    // 起手的判定和忍者的斜掌一样；之后一段比一段高，前后位置基本不变
    expect(at(first)).toEqual(MOVES.j_hp_ninja.hitboxes[0]);
    expect(at(10).y).toBeGreaterThan(at(first).y);
    expect(at(13).y).toBeGreaterThan(at(10).y);
    expect(at(first + m.active - 1)).toEqual(at(13));
    expect(Math.abs(at(13).x - at(first).x)).toBeLessThan(20);
    // 动作：上身一共往上扬 45°（逆时针 = 角度变小），腿收着跟着转；起手那一帧和忍者的斜掌是同一个姿势
    const key = (f: number) => CLIPS.j_hp_waltz.keys.find((k) => k.f === f)!.pose;
    expect(key(first).torso).toBe(CLIPS.j_hp_ninja.keys.find((k) => k.f === MOVES.j_hp_ninja.startup - 1)!.pose.torso);
    expect(key(first).torso! - key(15).torso!).toBe(45);
    expect(key(first).thigh_R! - key(15).thigh_R!).toBe(45);
    expect(key(first).forearm_R).toBe(0);
    expect(CLIP_META.j_hp_waltz.strike).toBe('arm_R');
  });

  it('铁舞：跳轻脚踢两下', () => {
    const b = build('ironwaltz');
    expect(b.normals.air).toEqual({ LP: 'j_lp', HP: 'j_hp_waltz', LK: 'j_lk_waltz', HK: 'j_hk_waltz' });
    expect(MOVES.j_lk_waltz.multi).toMatchObject({ count: 2 });
    // 两下真的都打得到：贴着对手起跳，下落时踢
    const s = createGame([b, build()]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[0].x = 500 * SUB;
    s.fighters[1].x = 570 * SUB;
    let hits = 0;
    for (let t = 0; t < 90; t++) {
      const f = s.fighters[0];
      const press = f.state === 'air' && f.vy < 0 && f.y < 150 * SUB && !f.move && !f.airActionUsed;
      step(s, [(t === 0 ? IN.UP : 0) | (press ? IN.LK : 0), 0]);
      hits += s.events.filter((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'j_lk_waltz').length;
    }
    expect(hits).toBe(2);
  });
});
