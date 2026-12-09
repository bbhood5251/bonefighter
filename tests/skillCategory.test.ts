import { describe, expect, it } from 'vitest';
import { SKILL_RULES_ZH } from '../src/data/skills';
import { SKILL_CATEGORIES, skillCategory } from '../src/ui/skillText';

const byName = (name: string) => {
  const r = SKILL_RULES_ZH.find((x) => x.name === name);
  if (!r) throw new Error(`没有技能 ${name}`);
  return r;
};

describe('出招表的技能分类', () => {
  it('必杀、衍生技归必杀，超必杀单独一类', () => {
    expect(skillCategory(byName('波动'))).toBe('special');
    expect(skillCategory(byName('组合拳二式'))).toBe('special');
    expect(skillCategory(byName('天地摔'))).toBe('super');
  });

  it('方向 + 按键的特殊技和替换的普通技归特殊技', () => {
    expect(skillCategory(byName('重锤'))).toBe('command');
    expect(skillCategory(byName('滑铲'))).toBe('command');
    expect(skillCategory(byName('刺拳'))).toBe('command');
  });

  it('被动和数值修正归被动', () => {
    expect(skillCategory(byName('格挡'))).toBe('passive');
    expect(skillCategory(byName('大剑'))).toBe('passive');
  });

  it('每条内置技能都落在已知的分类里', () => {
    const ids = new Set(SKILL_CATEGORIES.map((c) => c.id));
    for (const r of SKILL_RULES_ZH) expect(ids.has(skillCategory(r))).toBe(true);
  });
});
