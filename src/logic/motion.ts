import { IN, backBit, forwardBit } from './input';

// 搓招解析。方向用小键盘记法（相对朝向）：
//   7 8 9
//   4 5 6     6 = 前，4 = 后，2 = 下
//   1 2 3

export function numpad(bits: number, facing: 1 | -1): number {
  const h = bits & forwardBit(facing) ? 1 : bits & backBit(facing) ? -1 : 0;
  const v = bits & IN.UP ? 1 : bits & IN.DOWN ? -1 : 0;
  return 5 + h + 3 * v;
}

/**
 * 从按键那一帧（inputs 下标 from）往回最多 window 帧，按倒序依次找到指令中的每个方向。
 * 中间夹杂其他方向也算，因此 236 输入成 2-3-3-6 或 2-1-3-6 都能识别。
 */
export function matchMotion(
  inputs: readonly number[],
  facing: 1 | -1,
  motion: string,
  from: number,
  window: number,
): boolean {
  let idx = motion.length - 1;
  const end = Math.min(inputs.length, from + window);
  for (let k = from; k < end; k++) {
    if (numpad(inputs[k], facing) === motion.charCodeAt(idx) - 48) {
      idx--;
      if (idx < 0) return true;
    }
  }
  return false;
}
