import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { MOVES } from '../src/data/moves';
import { buildEquipView } from '../src/equipment/registry';
import { RIM_COLORS, rimColor, rimStat } from '../src/equipment/rim';
import { COSMETIC_SLOTS, type EquipItem, type EquipPart } from '../src/equipment/types';
import { computeBuild, BASE_STATS } from '../src/logic/build';
import { createGame } from '../src/logic/sim';
import { RIM_REST, STREAK_LEAD, STREAK_TAIL, rimLevel, streakLive } from '../src/render/light';

// 属性色描边 + 光弧：一件装备主要加哪项属性，轮廓就泛哪种颜色的光；出招的手脚划出一道光弧。纯表现。

const partsOf = (items: EquipItem[]): EquipPart[] => Object.values(buildEquipView(items)).flatMap((l) => Object.values(l).flat());
const item = (over: Partial<EquipItem>): EquipItem => ({
  id: 't', name: 't', slot: 'hands', stats: { str: 0, agi: 0, end: 0, wgt: 0 }, tags: [],
  parts: [{ slot: 'hand_R', image: '/x.svg', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer: 'over', symmetric: true }],
  ...over,
});

describe('主属性和描边颜色', () => {
  it('正的加成里最大的那一项；并列按 力 > 敏 > 耐 > 魔', () => {
    expect(rimStat({ str: 6, agi: -1, end: 1, wgt: 5 })).toBe('str');
    expect(rimStat({ str: 0, agi: 5, end: 0, wgt: 1 })).toBe('agi');
    expect(rimStat({ str: 0, agi: -2, end: 10, wgt: 12 })).toBe('end');
    expect(rimStat({ str: 1, agi: 1, end: 2, wgt: 2, mag: 6 })).toBe('mag');
    expect(rimStat({ str: 3, agi: 3, end: 0, wgt: 2 })).toBe('str');
    expect(rimStat({ str: 0, agi: 4, end: 4, wgt: 2 })).toBe('agi');
  });

  it('没有正的加成（只有重量、全是负的、没写）就不描', () => {
    expect(rimStat({ str: 0, agi: 0, end: 0, wgt: 9 })).toBeUndefined();
    expect(rimStat({ str: -1, agi: -2, end: 0, wgt: 0 })).toBeUndefined();
    expect(rimStat(undefined)).toBeUndefined();
    expect(rimColor({ str: 0, agi: 0, end: 0, wgt: 3 })).toBeUndefined();
    expect(rimColor({ str: 0, agi: 2, end: 0, wgt: 0 })).toBe(RIM_COLORS.agi);
  });

  it('五种颜色各不相同', () => {
    expect(new Set(Object.values(RIM_COLORS)).size).toBe(5);
  });
});

describe('整理绘制数据时标上颜色', () => {
  it('装备的每个部件（含另一侧对称的那份）都带主属性的颜色', () => {
    const parts = partsOf([item({ stats: { str: 0, agi: 0, end: 7, wgt: 3 } })]);
    expect(parts).toHaveLength(2);
    for (const p of parts) expect(p.rim).toBe(RIM_COLORS.end);
  });

  it('手持形态的部件也带', () => {
    const it0 = item({ slot: 'back', stats: { str: 6, agi: -2, end: 0, wgt: 10 }, wield: [{ slot: 'hand', image: '/w.svg', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer: 'front' }] });
    const view = buildEquipView([it0], 'hand_L');
    expect(view.hand_L.front[0].rim).toBe(RIM_COLORS.str);
  });

  it('外观（躯体 / 脸 / 发型）和没有加成的装备不描', () => {
    for (const slot of COSMETIC_SLOTS) {
      // 就算数据里写了属性（清洗前的脏数据）也不描
      const parts = partsOf([item({ slot: slot as EquipItem['slot'], stats: { str: 9, agi: 0, end: 0, wgt: 0 } })]);
      for (const p of parts) expect(p.rim, slot).toBeUndefined();
    }
    for (const p of partsOf([item({})])) expect(p.rim).toBeUndefined();
  });

  it('内置装备：有正加成的都有颜色，五种颜色都用上了', () => {
    const seen = new Set<string>();
    for (const it0 of BUILTIN_ITEMS) {
      if (COSMETIC_SLOTS.has(it0.slot)) continue;
      const c = rimColor(it0.stats);
      const pos = (['str', 'agi', 'end', 'mag'] as const).some((k) => (it0.stats[k] ?? 0) > 0);
      expect(!!c, it0.id).toBe(pos);
      if (c) seen.add(c);
    }
    expect(seen.size).toBe(5);
  });
});

describe('描边的亮度', () => {
  const build = computeBuild(BASE_STATS);
  const base = () => createGame().fighters[0];

  it('平时淡淡一圈', () => {
    expect(rimLevel(base(), build, 0)).toBe(RIM_REST);
    expect(RIM_REST).toBeGreaterThan(0.3);
    expect(RIM_REST).toBeLessThan(0.8);
  });

  it('判定生效的那几帧最亮，出手前和收招时不亮', () => {
    const m = MOVES.s_hp;
    const f = (frame: number) => ({ ...base(), state: 'attack' as const, move: { id: 's_hp', frame, hit: false } as never });
    expect(rimLevel(f(m.startup - 1), build, 0)).toBe(1);
    expect(rimLevel(f(m.startup - 2 + m.active), build, 0)).toBe(1);
    expect(rimLevel(f(0), build, 0)).toBe(RIM_REST);
    expect(rimLevel(f(m.startup - 1 + m.active), build, 0)).toBe(RIM_REST);
  });

  it('能量攒满：比平时亮，而且一明一暗', () => {
    const f = { ...base(), meter: CHAR.meterBar * CHAR.meterBars };
    const levels = Array.from({ length: 60 }, (_, i) => rimLevel(f, build, i));
    expect(Math.min(...levels)).toBeGreaterThan(RIM_REST);
    expect(Math.max(...levels)).toBeLessThan(1);
    expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(0.2);
    expect(rimLevel({ ...f, meter: f.meter - 1 }, build, 0)).toBe(RIM_REST);
  });
});

describe('光弧什么时候记点', () => {
  it('从判定生效前几帧记到结束后几帧', () => {
    const m = MOVES.s_hp;
    const first = m.startup - 1;
    expect(streakLive(m, first - STREAK_LEAD)).toBe(true);
    expect(streakLive(m, first - STREAK_LEAD - 1)).toBe(false);
    expect(streakLive(m, first)).toBe(true);
    expect(streakLive(m, first + m.active + STREAK_TAIL - 1)).toBe(true);
    expect(streakLive(m, first + m.active + STREAK_TAIL)).toBe(false);
  });
});
