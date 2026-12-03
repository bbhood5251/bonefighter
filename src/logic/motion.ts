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
 * 指令里夹在两个正方向中间、方向挨着的斜方向（41236 的 1 和 3、63214 的 3 和 1、236 的 3）可以不按：
 * 键盘上从 ← 换到 ↓ 时，常常先松开 ← 再按 ↓，根本没有 ↙ 那一帧。
 * 指令开头、结尾的斜方向（623 的 3、421 的 1）照样要按，不然 623 和 236、421 和 214 就分不开了
 */
function optionalDiag(motion: string, i: number): boolean {
  const d = motion.charCodeAt(i) - 48;
  if (i === 0 || i === motion.length - 1 || d % 2 === 0) return false;
  const a = motion.charCodeAt(i - 1) - 48;
  const b = motion.charCodeAt(i + 1) - 48;
  // 1 挨着 2 和 4，3 挨着 2 和 6，7 挨着 4 和 8，9 挨着 6 和 8
  const near = d === 1 ? [2, 4] : d === 3 ? [2, 6] : d === 7 ? [4, 8] : [6, 8];
  return a !== b && near.includes(a) && near.includes(b);
}

/** 小键盘上挨着的方向（只算正方向和斜方向互相挨着） */
const ADJACENT: Record<number, number[]> = {
  1: [2, 4], 2: [1, 3], 3: [2, 6], 4: [1, 7], 5: [], 6: [3, 9], 7: [4, 8], 8: [7, 9], 9: [6, 8],
};

/**
 * 从按键那一帧（inputs 下标 from）往回最多 window 帧，按倒序依次找到指令中的每个方向。
 * 中间夹杂其他方向也算，因此 236 输入成 2-3-3-6 或 2-1-3-6 都能识别；
 * 夹在两个正方向中间的斜方向可以跳过（见 optionalDiag），所以 41236 按成 4-2-6 也算。
 * 半圈（41236 / 63214）最后那个正方向可以不按，停在斜方向就出：← ↙ ↓ ↘ + 键也是 41236
 */
export function matchMotion(
  inputs: readonly number[],
  facing: 1 | -1,
  motion: string,
  from: number,
  window: number,
): boolean {
  const first = motion.charCodeAt(0) - 48;
  const goal = motion.charCodeAt(motion.length - 1) - 48;
  const half = (first === 4 && goal === 6) || (first === 6 && goal === 4);
  if (!half) return scan(inputs, facing, motion, from, window, 0);
  return scan(inputs, facing, motion, from, window, goal) || scan(inputs, facing, motion.slice(0, -1), from, window, goal);
}

/** goal：半圈的终点方向（6 或 4），不是半圈传 0 */
function scan(inputs: readonly number[], facing: 1 | -1, motion: string, from: number, window: number, goal: number): boolean {
  let idx = motion.length - 1;
  const last = motion.charCodeAt(idx) - 48;
  const mid = motion.indexOf('2');
  const end = Math.min(inputs.length, from + window);
  for (let k = from; k < end; k++) {
    const d = numpad(inputs[k], facing);
    // 指令的最后一个方向之后（离按键更近的帧）只能是回中或挨着它的方向：
    // 后 → 下 → 623 里有 4-2-6，但 6 之后又搓了 2-3，那是 623 不是 41236
    if (idx === motion.length - 1 && d !== last && d !== 5 && !ADJACENT[last].includes(d)) return false;
    // 半圈：从后转到下的这一段里不能先按过终点那边的正方向——后 → 前 → 下 → 前下 是升龙，不是半圈
    if (goal && idx <= mid && (d === goal || d === goal + 3)) return false;
    if (d === motion.charCodeAt(idx) - 48) idx--;
    // 正在找的是可以跳过的斜方向，而这一帧已经是它前面那个方向了：跳过斜方向，前面那个也算找到
    else if (optionalDiag(motion, idx) && d === motion.charCodeAt(idx - 1) - 48) idx -= 2;
    else continue;
    if (idx < 0) return true;
  }
  return false;
}
