import { describe, expect, it } from 'vitest';
import { footTaper } from '../src/render/rig';

// 鞋朝镜头转过来：鞋筒不缩，越往鞋底缩得越多，鞋底不会缩成细条

describe('鞋转过来时分层缩', () => {
  it('没转（或者被拉长）时整只一样', () => {
    expect(footTaper(-20, 1)).toBe(1);
    expect(footTaper(20, 1)).toBe(1);
    expect(footTaper(0, 1.2)).toBe(1.2);
  });
  it('脚踝以上不缩，鞋底按转了多少缩，中间平滑过渡', () => {
    expect(footTaper(-20, 0.7)).toBe(1);
    expect(footTaper(-5, 0.7)).toBe(1);
    expect(footTaper(20, 0.7)).toBeCloseTo(0.7);
    expect(footTaper(0, 0.7)).toBeCloseTo(0.85);
  });
  it('正对镜头时鞋底留一只鞋正面的宽度', () => {
    expect(footTaper(20, 0.28)).toBeCloseTo(0.45);
    expect(footTaper(-20, 0.28)).toBe(1);
  });
});
