import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { BOSS_KITS, KITS } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { EN_EQUIPMENT } from '../src/i18n/en/equipment';
import { EN_KITS } from '../src/i18n/en/kits';
import { EN_MOVES } from '../src/i18n/en/moves';
import { EN_SKILLS } from '../src/i18n/en/skills';
import { LANG, localize, tr } from '../src/i18n/lang';

// 新加内置数据时要在 src/i18n/en/ 的英文表里加一条（见 docs/i18n.md）

const CJK = /[一-鿿]/;

function missing(ids: string[], table: Record<string, object>): string[] {
  return ids.filter((id) => !table[id]);
}
function extra(ids: string[], table: Record<string, object>): string[] {
  const set = new Set(ids);
  return Object.keys(table).filter((id) => !set.has(id));
}

describe('i18n', () => {
  it('tests run in Chinese', () => {
    expect(LANG).toBe('zh');
    expect(tr('中', 'en')).toBe('中');
    const list = [{ id: 'a', name: '甲' }];
    expect(localize(list, { a: { name: 'A' } })).toBe(list);
  });

  it('every built-in gear item has an English name', () => {
    const ids = BUILTIN_ITEMS.map((i) => i.id);
    expect(missing(ids, EN_EQUIPMENT)).toEqual([]);
    expect(extra(ids, EN_EQUIPMENT)).toEqual([]);
  });

  it('every kit has an English name', () => {
    const ids = [...KITS, ...BOSS_KITS].map((k) => k.id);
    expect(missing(ids, EN_KITS)).toEqual([]);
    expect(extra(ids, EN_KITS)).toEqual([]);
  });

  it('every move has an English name', () => {
    const ids = Object.keys(MOVES);
    expect(missing(ids, EN_MOVES)).toEqual([]);
    expect(extra(ids, EN_MOVES)).toEqual([]);
  });

  it('every skill rule has English name, desc and (when Chinese) notation', () => {
    const rules = SKILL_RULES.filter((r) => !r.custom);
    expect(missing(rules.map((r) => r.id), EN_SKILLS)).toEqual([]);
    expect(extra(rules.map((r) => r.id), EN_SKILLS)).toEqual([]);
    for (const r of rules) {
      const en = EN_SKILLS[r.id];
      expect(en.name, r.id).toBeTruthy();
      expect(en.desc, r.id).toBeTruthy();
      if (r.notation && CJK.test(r.notation)) expect(en.notation, r.id).toBeTruthy();
    }
  });

  it('English tables contain no Chinese', () => {
    for (const table of [EN_EQUIPMENT, EN_KITS, EN_MOVES, EN_SKILLS]) {
      const bad = Object.entries(table).filter(([, v]) => CJK.test(JSON.stringify(v)));
      expect(bad.map(([id]) => id)).toEqual([]);
    }
  });
});
