import type { CustomMove } from '../data/customMoves';
import type { EquipItem } from '../equipment/types';
import type { SkillPrefs } from '../logic/skills';

/** 协议版本：双方不一致时拒绝连接（逻辑或数据有改动时递增） */
export const PROTOCOL_VERSION = 106;

export type NetMessage =
  /**
   * 握手：各自的配装（装备定义含图片，供对方显示外观）、配装用到的自定义招式与站姿；cap = 这一边想要的战力上限（0 / 不写 = 不限）；
   * ov = 内置招式 / 技能全服修改的指纹（data/builtinOverrides.ts 的 overridesHash，没有修改时是空字符串），双方必须一样
   */
  | { t: 'hello'; v: number; items: EquipItem[]; moves?: CustomMove[]; stance?: string; quick?: string[]; win?: string; body?: string; colors?: string; cap?: number; ov?: string; prefs?: SkillPrefs }
  /** 房主确定双方配装后开局，双方据此创建完全相同的初始状态 */
  | { t: 'start'; items: [EquipItem[], EquipItem[]]; moves?: [CustomMove[], CustomMove[]]; stances?: [string, string]; quick?: [string[], string[]]; wins?: [string, string]; bodies?: [string, string]; colors?: [string, string]; prefs?: [SkillPrefs, SkillPrefs] }
  /** 输入：从帧 s 开始的连续输入（含未确认部分的重发），f = 发送方当前帧，a = 已收到对方的最后连续帧 */
  | { t: 'in'; s: number; i: number[]; f: number; a: number }
  /** 校验：帧 f 开始时的状态哈希 */
  | { t: 'cs'; f: number; h: string }
  | { t: 'ping'; ts: number }
  | { t: 'pong'; ts: number }
  /** why：为什么走（例如战力超过了房间上限），对方显示出来 */
  | { t: 'bye'; why?: string };
