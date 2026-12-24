import { describe, expect, it } from 'vitest';
import { bendOverlap, bendStrips } from '../src/render/rig';

describe('飘动的图逐段弯曲', () => {
  it('弯得越多切得越细，每条最多差 3 度左右', () => {
    expect(bendStrips(0)).toBe(6);
    expect(bendStrips(62)).toBe(21);
    expect(bendStrips(-62)).toBe(21);
    expect(bendStrips(500)).toBe(24);
  });

  it('往回多画的一截盖得住最远处张开的口子', () => {
    // 宽 300 的披风、相邻两条差 3 度：最远处口子约 15.7 像素
    const gap = 300 * Math.tan((3 * Math.PI) / 180);
    expect(bendOverlap(300, 3)).toBeGreaterThan(gap);
    expect(bendOverlap(300, -3)).toBeGreaterThan(gap);
    // 细的图（辫子）几乎不用多画
    expect(bendOverlap(4, 3)).toBeLessThan(1);
  });
});
