import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { filterMaker, makerOf } from '../src/equipment/makers';
import { sanitizeItem } from '../src/equipment/registry';
import { COSMETIC_SLOTS } from '../src/equipment/types';
import { toEquip } from '../src/tower/run';

// 装备生产商（equipment/makers.ts）：苍星裁剪系列是小大厂，其余装备都是卡卡智能；脸、发型、躯体没有

const by = (id: string) => BUILTIN_ITEMS.find((b) => b.id === id)!;

describe('装备生产商', () => {
  it('苍星裁剪系列是小大厂，其他装备是卡卡智能，外观没有', () => {
    const cut = BUILTIN_ITEMS.filter((b) => makerOf(b) === 'xiaodachang').map((b) => b.id);
    expect(cut.sort()).toEqual(['gc_boots', 'gc_cell', 'gc_gloves', 'gc_headset', 'gc_jacket', 'gc_kneepad', 'gc_skirt', 'gc_terminal']);
    for (const b of BUILTIN_ITEMS) if (!cut.includes(b.id)) expect(makerOf(b), b.id).toBe(COSMETIC_SLOTS.has(b.slot) ? '' : 'kaka');
  });

  it('爬塔强化过、另存成自己的装备：生产商不变；不认识的当卡卡智能', () => {
    expect(makerOf(toEquip({ uid: 'x', base: 'gc_boots', tier: 2 })!)).toBe('xiaodachang');
    expect(makerOf(sanitizeItem({ ...by('gc_boots'), id: 'custom_x' }))).toBe('xiaodachang');
    expect(sanitizeItem({ ...by('helm_iron'), maker: 'nope' })).not.toHaveProperty('maker');
  });

  it('筛选：只留这家的，正穿着的那件也留着；外观部位不筛', () => {
    const heads = BUILTIN_ITEMS.filter((b) => b.slot === 'head');
    expect(filterMaker(heads, '')).toEqual(heads);
    expect(filterMaker(heads, 'xiaodachang').map((b) => b.id)).toEqual(['gc_headset']);
    expect(filterMaker(heads, 'xiaodachang', 'helm_iron').map((b) => b.id).sort()).toEqual(['gc_headset', 'helm_iron']);
    const faces = BUILTIN_ITEMS.filter((b) => b.slot === 'face');
    expect(filterMaker(faces, 'xiaodachang')).toEqual(faces);
  });
});
