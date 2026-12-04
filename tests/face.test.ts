import { describe, expect, it } from 'vitest';
import { MOODS } from '../src/equipment/types';
import { cleanColors, colorSpec, faceOf, paletteFor, parseColors } from '../src/render/colors';
import { FACE_PARTS, defaultFace, drawFace, faceText, parseFace, type Face } from '../src/render/face';
import type { Pen } from '../src/render/rig';

// 自定义的脸：6 个部件各选一种画法，写在配色规格里（'…,face:a.b.c.d.e.f'），跟着配色一起存、一起发。

describe('脸的规格', () => {
  it('写出来再读回去是同一张脸；段数不对、有不认识的画法就当没有', () => {
    const f: Face = { hair: 'spiky', eyes: 'sharp', brow: 'angry', mouth: 'grit', jaw: 'beard', mark: 'paint' };
    expect(faceText(f)).toBe('spiky.sharp.angry.grit.beard.paint');
    expect(parseFace(faceText(f))).toEqual(f);
    expect(parseFace('spiky.sharp.angry.grit.beard')).toBeUndefined();
    expect(parseFace('spiky.laser.angry.grit.beard.paint')).toBeUndefined();
    expect(parseFace(undefined)).toBeUndefined();
  });

  it('每个部件的画法 id 不重复，只有小写字母（规格里拿 . , : 当分隔）', () => {
    for (const p of FACE_PARTS) {
      expect(new Set(p.options.map((o) => o.id)).size, p.id).toBe(p.options.length);
      for (const o of p.options) expect(o.id, p.id).toMatch(/^[a-z]+$/);
    }
  });

  it('默认的起点（像体型原来的头）是合法的脸', () => {
    for (const f of [defaultFace(false), defaultFace(true, 'ponytail'), defaultFace(true, 'bob')]) expect(parseFace(faceText(f))).toEqual(f);
  });
});

describe('写在配色规格里', () => {
  const spec = 'hair:3ad0ff,neon:ff4fd8,face:bob.round.soft.smile.plain.implant';

  it('整理规格时脸留着，颜色照旧；乱写的脸丢掉', () => {
    expect(cleanColors(spec)).toBe(spec);
    expect(parseColors(spec)).toEqual({ hair: '#3ad0ff', neon: '#ff4fd8' });
    expect(faceOf(spec)?.hair).toBe('bob');
    expect(cleanColors('hair:3ad0ff,face:nope')).toBe('hair:3ad0ff');
    expect(cleanColors('face:bob.round.soft.smile.plain.implant')).toBe('face:bob.round.soft.smile.plain.implant');
    // 五种颜色全改 + 脸，也放得下
    const full = colorSpec({ hair: '#111111', skin: '#222222', gi: '#333333', pants: '#444444', neon: '#555555' }, faceOf(spec));
    expect(cleanColors(full)).toBe(full);
  });

  it('只改颜色不动脸：重写规格时把脸带上', () => {
    const cur = parseColors(spec);
    cur.skin = '#aa8866';
    expect(faceOf(colorSpec(cur, faceOf(spec)))).toEqual(faceOf(spec));
    // 恢复默认配色：只剩脸
    expect(colorSpec({}, faceOf(spec))).toBe('face:bob.round.soft.smile.plain.implant');
  });

  it('调色板带着脸；没自定义脸的调色板没有', () => {
    expect(paletteFor(0, spec).face).toEqual(faceOf(spec));
    expect(paletteFor(0, 'hair:3ad0ff').face).toBeUndefined();
    expect(paletteFor(1, '').face).toBeUndefined();
  });
});

describe('画', () => {
  /** 什么都不干的画布：只要不抛错 */
  const fakeCtx = (): CanvasRenderingContext2D => new Proxy({}, { get: () => () => undefined, set: () => true }) as unknown as CanvasRenderingContext2D;

  it('每种画法、侧面 / 斜向 / 背面、每种表情、戴不戴全罩头盔都画得出来', () => {
    const pen: Pen = { ctx: fakeCtx(), pal: paletteFor(0, ''), far: false, tint: (c) => c };
    const base = defaultFace(false);
    let n = 0;
    for (const part of FACE_PARTS) {
      for (const o of part.options) {
        const face = { ...base, mouth: 'line', brow: 'flat', [part.id]: o.id };
        for (const mode of ['side', 'quarter', 'back'] as const) {
          for (const mood of [undefined, ...MOODS.map((m) => m.id)]) {
            for (const noHair of [false, true]) {
              expect(() => drawFace(pen, 30, 15, noHair, mode, face, mood)).not.toThrow();
              n++;
            }
          }
        }
      }
    }
    expect(n).toBeGreaterThan(500);
  });
});
