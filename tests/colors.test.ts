import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { COLOR_KEYS, cleanColors, colorSpec, paletteFor, parseColors } from '../src/render/colors';
import { PALETTES } from '../src/render/rig';

// 配色：身体几种主要颜色，纯外观。存的是配色规格字符串，只写改了的颜色。

describe('配色规格', () => {
  it('只留认识的键和 6 位十六进制颜色，写法规范化', () => {
    expect(parseColors('hair:3AD0FF,neon:ff4fd8')).toEqual({ hair: '#3ad0ff', neon: '#ff4fd8' });
    expect(parseColors('hair:xyz,belt:112233,skin:12345,pants:445566')).toEqual({ pants: '#445566' });
    expect(parseColors('')).toEqual({});
    expect(parseColors(undefined)).toEqual({});
    expect(parseColors({ hair: '#fff' })).toEqual({});
    expect(cleanColors('neon:FF4FD8,hair:3ad0ff,junk')).toBe('hair:3ad0ff,neon:ff4fd8');
    expect(cleanColors('javascript:alert(1)')).toBe('');
    expect(colorSpec({ gi: '#AABBCC', hair: 'red' as never })).toBe('gi:aabbcc');
    // 再长也不超过 80 个字符的输入；全写上的规格本身不到 80
    expect(colorSpec(Object.fromEntries(COLOR_KEYS.map((c) => [c.id, '#123456']))).length).toBeLessThanOrEqual(80);
  });

  it('调色板：默认配色上盖改了的颜色，没改的照旧；两侧各有各的默认', () => {
    expect(paletteFor(0)).toBe(PALETTES[0]);
    expect(paletteFor(1, '')).toBe(PALETTES[1]);
    expect(paletteFor(0, 'junk')).toBe(PALETTES[0]);
    const p = paletteFor(1, 'hair:3ad0ff');
    expect(p.hair).toBe('#3ad0ff');
    expect(p.neon).toBe(PALETTES[1].neon);
    expect(p.cyberArm).toBe(PALETTES[1].cyberArm);
    expect(paletteFor(0, 'hair:3ad0ff').cyberArm).toBe(PALETTES[0].cyberArm);
    // 同一个规格拿到的是同一份（渲染器每帧都要取）
    expect(paletteFor(1, 'hair:3ad0ff')).toBe(p);
    expect(PALETTES[1].hair).not.toBe('#3ad0ff');
  });
});

describe('套装的配色', () => {
  it('每套都绑了配色，写法规范、各不相同', () => {
    const specs = KITS.map((k) => kitLook(k).colors);
    for (const [i, s] of specs.entries()) {
      expect(s, KITS[i].id).not.toBe('');
      expect(cleanColors(s), KITS[i].id).toBe(s);
    }
    expect(new Set(specs).size).toBe(KITS.length);
  });
});
