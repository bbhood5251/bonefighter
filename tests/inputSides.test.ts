import { describe, expect, it } from 'vitest';
import { cleanSides } from '../src/input/devices';
import { IN } from '../src/logic/input';

// 键盘左右同时按着：只留后按下的那个。逻辑层收到两个会一律当成「前」，跑着按后就没反应。

describe('左右同时按着', () => {
  it('只按一个、都没按：原样', () => {
    expect(cleanSides(IN.LEFT | IN.LP, IN.RIGHT)).toBe(IN.LEFT | IN.LP);
    expect(cleanSides(IN.UP, IN.LEFT)).toBe(IN.UP);
  });

  it('两个都按着：留后按下的，别的键不动', () => {
    expect(cleanSides(IN.LEFT | IN.RIGHT | IN.DOWN | IN.HK, IN.LEFT)).toBe(IN.LEFT | IN.DOWN | IN.HK);
    expect(cleanSides(IN.LEFT | IN.RIGHT, IN.RIGHT)).toBe(IN.RIGHT);
  });

  it('不知道谁后按的：两个都不算', () => {
    expect(cleanSides(IN.LEFT | IN.RIGHT | IN.LP, 0)).toBe(IN.LP);
  });
});
