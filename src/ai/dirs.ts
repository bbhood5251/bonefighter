import { IN, backBit, forwardBit } from '../logic/input';

/** 小键盘方向（相对朝向，6 = 前）→ 输入位 */
export function dirBits(dir: number, facing: 1 | -1): number {
  const h = (dir - 1) % 3; // 0 后 1 中 2 前
  const v = Math.floor((dir - 1) / 3); // 0 下 1 中 2 上
  return (h === 0 ? backBit(facing) : h === 2 ? forwardBit(facing) : 0) | (v === 0 ? IN.DOWN : v === 2 ? IN.UP : 0);
}
