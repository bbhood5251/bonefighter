// 每帧输入压缩为一个位掩码，便于网络传输与回放。
export const IN = {
  UP: 1,
  DOWN: 2,
  LEFT: 4,
  RIGHT: 8,
  LP: 16,
  HP: 32,
  LK: 64,
  HK: 128,
  /** 技能键：方向 + 技能键 = 一键使出配置好的技能（见 build.quick） */
  SP: 256,
} as const;

export type ButtonName = 'LP' | 'HP' | 'LK' | 'HK';

/** 同帧多键时的优先级：重攻击优先 */
export const BUTTON_PRIORITY: readonly ButtonName[] = ['HK', 'HP', 'LK', 'LP'];

/** 保存的历史输入帧数（M2 的搓招解析也读取这里） */
export const INPUT_HISTORY = 32;
/** 按键缓冲：按下后多少帧内仍可生效 */
export const BUFFER_FRAMES = 4;

export function forwardBit(facing: 1 | -1): number {
  return facing === 1 ? IN.RIGHT : IN.LEFT;
}

export function backBit(facing: 1 | -1): number {
  return facing === 1 ? IN.LEFT : IN.RIGHT;
}

/** SOCD 清理：左右同按视为都没按，上下同按视为都没按 */
export function cleanInput(bits: number): number {
  if ((bits & (IN.LEFT | IN.RIGHT)) === (IN.LEFT | IN.RIGHT)) bits &= ~(IN.LEFT | IN.RIGHT);
  if ((bits & (IN.UP | IN.DOWN)) === (IN.UP | IN.DOWN)) bits &= ~(IN.UP | IN.DOWN);
  return bits;
}
