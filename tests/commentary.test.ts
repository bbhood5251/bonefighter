import { describe, expect, it } from 'vitest';
import { COMMENTARY, COMMON_COMBOS, DEFAULT_TRAIT, SCENES, combosFor, lineSkills, sceneFor, traitOf } from '../src/data/commentary';
import { BOSS_KITS, KITS, kitLook } from '../src/data/kits';
import { SKILL_RULES } from '../src/data/skills';
import { loadoutSkills } from '../src/equipment/registry';

// 解说员的台词：引用的技能都存在，而且每个角色的连招只用到这一套真正解锁的技能（不念不存在的招）。

const ALL = [...KITS, ...BOSS_KITS];
const unlockedOf = (id: string): Set<string> => {
  const kit = ALL.find((k) => k.id === id)!;
  const look = kitLook(kit);
  return new Set(loadoutSkills(kit.loadout, look.stance, look.body).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.id));
};

describe('解说员', () => {
  it('台词里的角色都是现有的套装', () => {
    for (const id of Object.keys(COMMENTARY)) expect(ALL.map((k) => k.id)).toContain(id);
  });

  it.each(Object.entries(COMMENTARY))('%s 的连招只用这一套解锁了的技能', (id, c) => {
    const unlocked = unlockedOf(id);
    expect(c.combos.length).toBeGreaterThan(0);
    for (const line of c.combos) {
      const ids = lineSkills(line);
      expect(ids.length).toBeGreaterThan(0);
      for (const skill of ids) {
        expect(SKILL_RULES.map((r) => r.id)).toContain(skill);
        expect([...unlocked], `${id}: ${line[0]}`).toContain(skill);
      }
      // 中英文引用的是同一批技能
      expect(lineSkills([line[0], line[0]])).toEqual(expect.arrayContaining(lineSkills([line[1], line[1]])));
      expect(lineSkills([line[1], line[1]])).toEqual(expect.arrayContaining(lineSkills([line[0], line[0]])));
    }
    expect(combosFor(id, unlocked)).toEqual(c.combos);
  });

  it('没有专门文案的角色说默认那句', () => {
    expect(traitOf('flame')[0]).toBe('拳脚刚猛，骨头踢后进行追击。');
    for (const id of ['hunyuan', 'ma_dashuai', 'nobody', null, undefined]) expect(traitOf(id)).toBe(DEFAULT_TRAIT);
    expect(DEFAULT_TRAIT[0]).toBe('这名选手目前还深藏不漏。');
    expect(traitOf('blood')[0]).toBe('攻击不但恢复体力，空中的扑袭更让人防不胜防。');
  });

  it('场景解说：id 不重复、指的角色都存在、中英文都有', () => {
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
    for (const sc of SCENES) {
      if (sc.when.kit) expect(ALL.map((k) => k.id)).toContain(sc.when.kit);
      expect(sc.lines.length).toBeGreaterThan(0);
      for (const l of sc.lines) expect(l[0] && l[1]).toBeTruthy();
    }
  });

  it('大师马连到第 5 下喊「连五鞭」，别人、别的段数不喊', () => {
    const hit = (attacker: 0 | 1, combo: number, kind = 'hit') => ({ kind, attacker, combo, move: 'st_hp' });
    expect(sceneFor(hit(1, 5), ['flame', 'ma_dashuai'])?.lines[0][0]).toBe('大师马打出了一套连五鞭！');
    expect(sceneFor(hit(0, 5), ['ma_dashuai', null])?.id).toBe('ma_five_whips');
    expect(sceneFor(hit(0, 5), ['flame', 'ma_dashuai'])).toBeUndefined();
    expect(sceneFor(hit(1, 4), ['flame', 'ma_dashuai'])).toBeUndefined();
    expect(sceneFor(hit(1, 6), ['flame', 'ma_dashuai'])).toBeUndefined();
    expect(sceneFor(hit(1, 5, 'block'), ['flame', 'ma_dashuai'])).toBeUndefined();
  });

  it('自己配的装备：从所有连招里挑凑得齐的，一条都没有就说通用的', () => {
    expect(combosFor(null, new Set())).toBe(COMMON_COMBOS);
    const mine = combosFor(null, new Set(['danbian', 'yunshou']));
    expect(mine).toHaveLength(1);
    expect(lineSkills(mine[0]).sort()).toEqual(['danbian', 'yunshou']);
    // 套装里少了一件、有的招没解锁：那几条不念
    expect(combosFor('flame', new Set(['uppercut', 'palm'])).map(lineSkills)).toEqual([['palm', 'uppercut']]);
  });
});
