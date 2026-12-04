import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { MOVES, MOVE_TABLE } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { loadoutBuild } from '../src/equipment/registry';
import { BASE_STATS, computeBuild, moveOf } from '../src/logic/build';
import { evaluateSkills } from '../src/logic/skills';
import { CLIPS, CLIP_META } from '../src/render/animations';
import { STANCES } from '../src/render/stances';
import { formatCheck } from '../src/ui/skillText';

// 剑技：背着剑、够轻、力量和敏捷够高，就一招一招地把拳换成剑。
// 站重拳的拔剑横斩背着剑就有（「大剑」）；之后依次是 蹲重拳 → 下砍、跳重拳 → 空中下劈、蹲轻拳 → 下扫。

const SWORD = [{ slot: 'back', tags: ['blade'] }];
const at = (str: number, agi: number, wgt = 20, items = SWORD, stance?: string) =>
  evaluateSkills({ stats: { ...BASE_STATS, str, agi, wgt }, items, stance }).skills.normals;
const TECH = ['crouch.HP', 'air.HP', 'crouch.LP'] as const;

describe('剑技的解锁', () => {
  it('三条规则：都要后背带利刃、重量不超过 34，力 / 敏的门槛一条比一条高', () => {
    const rules = ['sword_chop', 'sword_air', 'sword_low'].map((id) => SKILL_RULES.find((r) => r.id === id)!);
    expect(rules.map((r) => r.replaces)).toEqual([...TECH]);
    for (const r of rules) {
      expect(r.kind).toBe('normal');
      expect(r.requires.slotTags).toEqual({ back: ['blade'] });
      expect(r.requires.statsMax).toEqual({ wgt: 34 });
    }
    for (let i = 1; i < rules.length; i++) {
      expect(rules[i].requires.stats!.str).toBeGreaterThan(rules[i - 1].requires.stats!.str!);
      expect(rules[i].requires.stats!.agi).toBeGreaterThan(rules[i - 1].requires.stats!.agi!);
    }
  });

  it('随着力和敏提高，依次换掉蹲重拳、跳重拳、蹲轻拳', () => {
    expect(at(15, 30)).toEqual({});
    expect(at(30, 13)).toEqual({});
    expect(at(16, 14)).toEqual({ 'crouch.HP': 'c_hp_sword' });
    expect(at(18, 18)).toEqual({ 'crouch.HP': 'c_hp_sword', 'air.HP': 'j_hp_sword' });
    expect(at(20, 22)).toEqual({ 'crouch.HP': 'c_hp_sword', 'air.HP': 'j_hp_sword', 'crouch.LP': 'c_lp_sword' });
    // 力够敏不够，只到够得着的那一档
    expect(at(30, 18)).toEqual({ 'crouch.HP': 'c_hp_sword', 'air.HP': 'j_hp_sword' });
  });

  it('太重（超过 34）一招都没有；没背剑也没有', () => {
    expect(at(30, 30, 34)).toHaveProperty(['crouch.LP'], 'c_lp_sword');
    expect(at(30, 30, 35)).toEqual({});
    expect(at(30, 30, 20, [])).toEqual({});
    expect(at(30, 30, 20, [{ slot: 'hands', tags: ['blade'] }])).toEqual({});
  });

  it('解锁条件里重量显示成「≤」', () => {
    const r = evaluateSkills({ stats: { ...BASE_STATS, wgt: 40 }, items: SWORD }).report.find((x) => x.rule.id === 'sword_chop')!;
    const check = r.checks.find((c) => c.kind === 'statMax')!;
    expect(check).toMatchObject({ kind: 'statMax', stat: 'wgt', have: 40, max: 34, ok: false });
    expect(formatCheck(check)).toBe('重量 ≤ 34（40）');
    expect(r.ok).toBe(false);
  });

  it('有剑技的位置用剑，不用站姿自己的拳脚（规则排在站姿前面）', () => {
    for (const st of STANCES) {
      const n = at(30, 30, 20, SWORD, st.id);
      expect(n['crouch.HP'], st.id).toBe('c_hp_sword');
      expect(n['air.HP'], st.id).toBe('j_hp_sword');
      expect(n['crouch.LP'], st.id).toBe('c_lp_sword');
    }
    // 没到门槛的位置还是站姿的招
    expect(at(16, 14, 20, SWORD, 'ninja')['air.HP']).toBe('j_hp_ninja');
  });
});

describe('剑技的招式', () => {
  it('都把剑拔到手里，剑有长度和指向，用后手出招，声音是刀刃声', () => {
    for (const id of ['c_hp_sword', 'j_hp_sword', 'c_lp_sword']) {
      const m = MOVES[id];
      expect(m.wield, id).toBe(true);
      expect(m.weapon, id).toBeGreaterThan(50);
      expect(m.weaponDir, id).toBeGreaterThanOrEqual(0);
      expect(m.sound, id).toEqual({ swing: 'whoosh_blade', hit: 'hit_slash' });
      expect(CLIPS[id], id).toBeDefined();
      expect(CLIP_META[id].strike, id).toBe('arm_L');
      expect(CLIPS[id].length, id).toBe(m.startup - 1 + m.active + m.recovery);
    }
    // 空中下劈的剑朝斜下方，另外两招接近水平
    expect(MOVES.j_hp_sword.weaponDir).toBeGreaterThan(40);
    expect(MOVES.c_lp_sword.weaponDir).toBeLessThan(15);
  });

  it('比换掉的拳远、疼、慢：下砍不再对空；下扫是下段，比低爪撩还远', () => {
    const reach = (id: string) => MOVES[id].hitboxes[0].x + MOVES[id].hitboxes[0].w;
    const top = (id: string) => MOVES[id].hitboxes[0].y + MOVES[id].hitboxes[0].h;
    for (const [sword, fist] of [['c_hp_sword', 'c_hp'], ['j_hp_sword', 'j_hp'], ['c_lp_sword', 'c_lp']]) {
      expect(reach(sword), sword).toBeGreaterThan(reach(fist) + 20);
      expect(MOVES[sword].damage, sword).toBeGreaterThan(MOVES[fist].damage);
      expect(MOVES[sword].startup, sword).toBeGreaterThanOrEqual(MOVES[fist].startup);
    }
    expect(top('c_hp_sword')).toBeLessThan(100);
    expect(top('c_hp')).toBeGreaterThan(150);
    expect(MOVES.c_lp_sword.level).toBe('low');
    expect(reach('c_lp_sword')).toBeGreaterThan(reach('c_lp_claw'));
    expect(MOVES.c_lp_sword.cancelInto).not.toContain('crouch.LP');
  });
});

describe('剑技落到套装上', () => {
  const build = (id: string) => {
    const k = KITS.find((x) => x.id === id)!;
    return loadoutBuild(k.loadout, undefined, kitLook(k).stance, kitLook(k).body);
  };

  it('银誓驱魔士（背大剑、力敏都高、不重）：四个位置都用剑', () => {
    const b = build('exorcist');
    expect(b.stats.wgt).toBeLessThanOrEqual(34);
    expect(b.normals.crouch.HP).toBe('c_hp_sword');
    expect(b.normals.air.HP).toBe('j_hp_sword');
    expect(b.normals.crouch.LP).toBe('c_lp_sword');
    // 站重拳是居合斩加上「大剑」的修正：拔出剑来
    expect(moveOf(b, b.normals.stand.HP).wield).toBe(true);
    // 没换的位置照旧
    expect(b.normals.crouch.LK).toBe(MOVE_TABLE.crouch.LK);
    // 跳轻拳是剑客低架站姿的推掌
    expect(b.normals.air.LP).toBe('j_lp_sword');
  });

  it('重装（一身重甲背着大剑）：太重、不够快，只有站重拳的拔剑横斩', () => {
    const b = build('juggernaut');
    expect(b.stats.wgt).toBeGreaterThan(34);
    expect(b.normals.crouch.HP).not.toBe('c_hp_sword');
    expect(b.normals.air.HP).not.toBe('j_hp_sword');
    expect(b.normals.crouch.LP).not.toBe('c_lp_sword');
    expect(moveOf(b, b.normals.stand.HP).wield).toBe(true);
  });

  it('不背剑的套装一招都没有', () => {
    for (const k of KITS.filter((x) => !['exorcist', 'juggernaut'].includes(x.id))) {
      const b = build(k.id);
      for (const id of ['c_hp_sword', 'j_hp_sword', 'c_lp_sword']) expect(Object.values(b.normals).flatMap((t) => Object.values(t)), k.id).not.toContain(id);
    }
    expect(computeBuild(BASE_STATS).normals).toEqual(MOVE_TABLE);
  });
});
