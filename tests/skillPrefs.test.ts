import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { getAllItems, itemsBuild, itemsSkills, loadoutBuild } from '../src/equipment/registry';
import { setPref } from '../src/equipment/skillPrefs';
import { playerBuild, starterItem } from '../src/brawl/world';
import { BASE_STATS } from '../src/logic/build';
import { brokenBuild } from '../src/logic/gear';
import { cleanPrefs, evaluateSkills } from '../src/logic/skills';
import { newRun } from '../src/tower/run';

// 技能取舍：喜好（抢同一个按键 / 指令时它赢）和放弃（条件够了也不解锁）。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
// 拳击站姿 + 疾风三件：组合拳一式、二式、三式（三式换掉蹲轻拳）都跟站姿来；
// 疾风手甲是拳套、敏捷也够，236K 上撑地回旋和组合拳一式两条都中，出厂顺序是撑地回旋在前
const boxer = (prefs?: Parameters<typeof itemsBuild>[5]) => itemsBuild(['gloves_wind', 'wraps_wind', 'boots_wind'].map(item), [], undefined, 'boxing', undefined, prefs);
// 绯红法师换成忍者站姿：214K 上火焰地雷（火属性件数 + 魔）和旋风腿（忍者站姿）两条都中，出厂顺序是地雷在前
const mage = (prefs?: Parameters<typeof loadoutBuild>[4]) =>
  loadoutBuild(KITS.find((k) => k.id === 'crimson')!.loadout, undefined, 'ninja', undefined, prefs);

describe('技能取舍', () => {
  it('清洗：只留像 id 的字符串，去重；放弃的不再算喜好；都空 = {}', () => {
    expect(cleanPrefs(null)).toEqual({});
    expect(cleanPrefs({ prefer: [], ban: 'x' })).toEqual({});
    expect(cleanPrefs({ prefer: ['a', 'a', 3, 'b c', 'x'], ban: ['x', {}, 'y'] })).toEqual({ prefer: ['a'], ban: ['x', 'y'] });
    expect(cleanPrefs({ prefer: Array.from({ length: 200 }, (_, i) => `r${i}`) }).prefer).toHaveLength(48);
  });

  it('setPref：喜好 / 放弃互斥，新设的喜好排最前，null = 取消', () => {
    let p = setPref({}, 'a', 'prefer');
    p = setPref(p, 'b', 'prefer');
    expect(p).toEqual({ prefer: ['b', 'a'] });
    p = setPref(p, 'a', 'ban');
    expect(p).toEqual({ prefer: ['b'], ban: ['a'] });
    expect(setPref(setPref(p, 'a', null), 'b', null)).toEqual({});
  });

  it('放弃：条件够了也不解锁，报告里多一条没过的「已放弃」', () => {
    // 升龙跟空手道站姿走
    const karate = (prefs?: Parameters<typeof itemsBuild>[5]) => itemsBuild([item('gauntlet_flame')], [], undefined, 'karate', undefined, prefs);
    expect(karate().specials).toContain('sp_uppercut');
    expect(karate({ ban: ['uppercut'] }).specials).not.toContain('sp_uppercut');
    const r = itemsSkills([item('gauntlet_flame')], [], 'karate', undefined, undefined, { ban: ['uppercut'] }).report.find((x) => x.rule.id === 'uppercut')!;
    expect(r.ok).toBe(false);
    expect(r.checks.filter((c) => !c.ok).map((c) => c.kind)).toEqual(['ban']);
  });

  it('喜好：同一个指令两条都中时，喜好的排前面（先判它）', () => {
    const base = mage();
    expect(base.specials).toEqual(expect.arrayContaining(['sp_firemine', 'sp_spinkick']));
    expect(base.specials.indexOf('sp_firemine')).toBeLessThan(base.specials.indexOf('sp_spinkick'));
    const liked = mage({ prefer: ['spinkick'] });
    expect(liked.specials.indexOf('sp_spinkick')).toBeLessThan(liked.specials.indexOf('sp_firemine'));
    // 放弃前面那条也一样能让出位置
    const dropped = mage({ ban: ['firemine'] });
    expect(dropped.specials).not.toContain('sp_firemine');
    expect(dropped.specials).toContain('sp_spinkick');
    // 236K：拳击站姿 + 拳套，组合拳一式（站姿自带，排前面）和撑地回旋也是这样一对
    const box = boxer();
    expect(box.specials).toEqual(expect.arrayContaining(['sp_handspin', 'sp_clawrush']));
    expect(box.specials.indexOf('sp_clawrush')).toBeLessThan(box.specials.indexOf('sp_handspin'));
    const spin = boxer({ prefer: ['handspin'] });
    expect(spin.specials.indexOf('sp_handspin')).toBeLessThan(spin.specials.indexOf('sp_clawrush'));
    expect([...spin.specials].sort()).toEqual([...box.specials].sort());
    expect(boxer({ ban: ['clawrush'] }).specials).not.toContain('sp_clawrush');
    expect(boxer({ ban: ['clawrush'] }).specials).toContain('sp_handspin');
  });

  it('喜好：同一个普通技位置，喜好的那条生效，另一条标成被它盖住；放弃排前面的那条也让位', () => {
    const rules = [
      { id: 'a', name: 'A', desc: '', kind: 'normal' as const, grants: 'c_lp_sword', replaces: 'crouch.LP' as const, requires: {} },
      { id: 'b', name: 'B', desc: '', kind: 'normal' as const, grants: 'c_lp_claw', replaces: 'crouch.LP' as const, requires: {} },
    ];
    const run = (prefs?: object) => evaluateSkills({ stats: BASE_STATS, items: [], ...(prefs ? { prefs } : {}) }, rules);
    expect(run().skills.normals['crouch.LP']).toBe('c_lp_sword');
    const liked = run({ prefer: ['b'] });
    expect(liked.skills.normals['crouch.LP']).toBe('c_lp_claw');
    expect(liked.report.find((r) => r.rule.id === 'a')!.shadowedBy?.id).toBe('b');
    expect(run({ ban: ['a'] }).skills.normals['crouch.LP']).toBe('c_lp_claw');
  });

  it('部位破坏之后重算的构成还带着取舍', () => {
    // 放弃：不带取舍时蹲轻拳是组合拳三式；放弃之后打坏哪件它都不会回来
    expect(boxer().normals.crouch.LP).toBe('c_lp_claw');
    const b = boxer({ ban: ['claw_low'] });
    expect(b.gear).toBeTruthy();
    expect(b.normals.crouch.LP).not.toBe('c_lp_claw');
    for (let i = 0; i < b.gear!.bound.length; i++) {
      expect(brokenBuild(b.gear!, 1 << i)!.normals.crouch.LP).toBe(b.normals.crouch.LP);
    }
    expect(brokenBuild(b.gear!, 0)!.specials).toEqual(b.specials);
    // 喜好：法师 + 忍者站姿，214K 上喜好旋风腿；地雷看的是火属性件数和魔（不看部位），旋风腿只看站姿，打坏哪件两招都还在，旋风腿还排前面
    const m = mage({ prefer: ['spinkick'] });
    expect(m.gear).toBeTruthy();
    expect(m.gear!.bound.length).toBeGreaterThan(0);
    for (let i = 0; i < m.gear!.bound.length; i++) {
      const broken = brokenBuild(m.gear!, 1 << i)!;
      expect(broken.specials).toEqual(expect.arrayContaining(['sp_firemine', 'sp_spinkick']));
      expect(broken.specials.indexOf('sp_spinkick')).toBeLessThan(broken.specials.indexOf('sp_firemine'));
    }
    expect(brokenBuild(m.gear!, 0)!.specials).toEqual(m.specials);
    // 236K 也一样：喜好撑地回旋（看手上的拳套 + 敏捷），它还在的话就排在组合拳一式前面；组合拳一式打坏哪件都在
    const j = boxer({ prefer: ['handspin'] });
    for (let i = 0; i < j.gear!.bound.length; i++) {
      const broken = brokenBuild(j.gear!, 1 << i)!;
      expect(broken.specials).toContain('sp_clawrush');
      if (broken.specials.includes('sp_handspin')) expect(broken.specials.indexOf('sp_handspin')).toBeLessThan(broken.specials.indexOf('sp_clawrush'));
    }
    expect(brokenBuild(j.gear!, 0)!.specials).toEqual(j.specials);
  });

  it('横板过关：放弃了的招，站姿自带也不给', () => {
    const items = [starterItem('karate')];
    expect(playerBuild(items, 'karate', '').specials).toContain('sp_uppercut');
    expect(playerBuild(items, 'karate', '', { ban: ['uppercut'] }).specials).not.toContain('sp_uppercut');
  });

  it('爬塔：开局选的站姿记在这一局里', () => {
    expect(newRun('seed', 'ninja').stance).toBe('ninja');
    expect(newRun('seed').stance).toBeUndefined();
  });
});
