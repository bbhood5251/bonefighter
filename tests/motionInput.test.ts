import { describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';

// 搓招在键盘的正常速度下要按得出来：每个方向按 5~6 帧（约 0.1 秒），斜方向按不按都行

const kitOf = (id: string) => KITS.find((k) => k.id === id)!;
const kit = (id: string) => loadoutBuild(kitOf(id).loadout, undefined, kitLook(kitOf(id)).stance);
const DIR: Record<number, number> = { 1: IN.DOWN | IN.LEFT, 2: IN.DOWN, 3: IN.DOWN | IN.RIGHT, 4: IN.LEFT, 5: 0, 6: IN.RIGHT };

/** 面朝右，按顺序每个方向按 hold 帧，最后一个方向那帧按下 btn，返回出的招 */
function input(b: FighterBuild, dirs: number[], hold: number, btn: number, meter = 0, pre: number[] = []): string {
  const s = createGame([b, loadoutBuild({})]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = 900 * SUB;
  s.fighters[0].meter = meter;
  const frames: number[] = [...pre];
  for (const d of dirs) for (let i = 0; i < hold; i++) frames.push(DIR[d]);
  frames[frames.length - 1] |= btn;
  for (const f of frames) step(s, [f, 0]);
  for (let i = 0; i < 2; i++) step(s, [0, 0]);
  return s.fighters[0].move?.id ?? s.fighters[0].state;
}

describe('半圈指令（41236 / 63214）', () => {
  for (const hold of [3, 4, 5, 6]) {
    it(`每个方向按 ${hold} 帧：带斜方向、不带斜方向、中间松开一下都出得来`, () => {
      expect(input(kit('bulwark'), [4, 1, 2, 3, 6], hold, IN.LK)).toBe('sp_shield_charge');
      expect(input(kit('bulwark'), [4, 2, 6], hold, IN.LK)).toBe('sp_shield_charge');
      expect(input(kit('bulwark'), [4, 5, 2, 5, 6], hold, IN.LK)).toBe('sp_shield_charge');
      expect(input(kit('bulwark'), [6, 3, 2, 1, 4], hold, IN.LP)).toBe('sp_suplex');
      expect(input(kit('bulwark'), [6, 2, 4], hold, IN.LP)).toBe('sp_suplex');
    });
  }
});

describe('指令用过就作废', () => {
  it('连着两次 236K 出两次裂爪突，不会被认成 236236K 的超必杀', () => {
    const blood = kit('blood');
    expect(blood.specials).toContain('su_clawstorm');
    // 第一次 236K 打完（裂爪突 34 帧）马上再搓一次：两次的方向都还在超必杀的 40 帧窗口里，能量是满的。
    // 第一次用掉的方向不再算，所以第二次还是裂爪突
    const first = [DIR[2], DIR[3], DIR[6] | IN.LK, ...new Array(30).fill(0)];
    expect(input(blood, [2, 3, 6], 2, IN.LK, 3000, first)).toBe('sp_clawrush');
    // 真的搓 236236K 照样是超必杀
    expect(input(blood, [2, 3, 6, 2, 3, 6], 2, IN.LK, 3000)).toBe('su_clawstorm');
  });
});

describe('623 和 41236 分得开', () => {
  it('按着后、再按下、接着搓 623K 出地旋刃，不会被认成疾轮突（41236 的 6 之后又搓了 2-3）', () => {
    const b = kit('waltz');
    for (const hold of [1, 3, 5]) {
      expect(input(b, [4, 2, 6, 2, 3], hold, IN.LK), `hold ${hold}`).toBe('sp_flipblade');
      expect(input(b, [4, 2, 3, 6, 2, 3], hold, IN.LK), `hold ${hold}`).toBe('sp_flipblade');
      // 搓完 623 顺手滑到前、或者 前下 → 前 → 前下：前面按过后也一样
      // 五个方向按太慢会超出 623 的窗口，这两条只看正常速度
      if (hold < 5) expect(input(b, [4, 6, 2, 3, 6], hold, IN.LK), `hold ${hold}`).toBe('sp_flipblade');
      // 五个方向按太慢会超出 623 的窗口，这两条只看正常速度
      if (hold < 5) expect(input(b, [4, 6, 2, 6, 3], hold, IN.LK), `hold ${hold}`).toBe('sp_flipblade');
      expect(input(b, [1, 6, 2, 3], hold, IN.LK), `hold ${hold}`).toBe('sp_flipblade');
      expect(input(b, [4, 1, 2, 3, 6], hold, IN.LK), `hold ${hold}`).toBe('sp_wheelrush');
      expect(input(b, [4, 2, 6], hold, IN.LK), `hold ${hold}`).toBe('sp_wheelrush');
      // 半圈最后的 → 可以不按：← ↙ ↓ ↘ 就出
      expect(input(b, [4, 1, 2, 3], hold, IN.LK), `hold ${hold}`).toBe('sp_wheelrush');
      expect(input(b, [4, 2, 3], hold, IN.LK), `hold ${hold}`).toBe('sp_wheelrush');
      // 斜方向这一步要按：← ↙ ↓ 只是普通的蹲脚
      expect(input(b, [4, 1, 2], hold, IN.LK), `hold ${hold}`).not.toBe('sp_wheelrush');
    }
  });
});
