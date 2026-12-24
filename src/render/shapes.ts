import type { Mood, PartShape } from '../equipment/types';

// 造型（EquipPart.shapes）：每一帧哪只手用哪个造型。纯表现，不进模拟。
// 脚不在这里：骨架按脚踝的角度自己定（render/rig.ts 的 footPointed）。

/**
 * 掌法：出这些招时两只手张开。按招式 id 记，因为好几招借的是出拳的片段（卸力掌、震掌借站重拳）。
 * 太极整个站姿都是掌（Stance.hands），不用一招一招列
 */
export const OPEN_HAND_MOVES: ReadonlySet<string> = new Set([
  'j_hp_ninja', 's_hp_ninja', 'j_hp_waltz', 's_lp_waltz', 's_lp_gunner', 'j_lp_sword',
  'cmd_palm', 'pr_deflect', 'pr_deflect_hit', 'fu_spinpalm', 'pr_readpalm', 'pr_shockpalm', 'sp_huajin', 'sp_yunshou',
]);

export interface ShapeCue {
  /** 角色现在的状态（挨打、倒地、胜利时手松开） */
  mood?: Mood;
  /** 正在出的招 */
  moveId?: string;
  /** 哪只手上拿着武器 */
  wieldHand?: 'hand_R' | 'hand_L';
  /** 站姿平时的手型（太极是掌） */
  stanceHands?: 'open';
}

/** 两只手现在各用哪个造型：没写的 = 平时的图（握拳） */
export function handShapes(c: ShapeCue): Partial<Record<string, PartShape>> {
  const out: Partial<Record<string, PartShape>> = {};
  const open = c.mood === 'hurt' || c.mood === 'down' || c.mood === 'win' || c.stanceHands === 'open' || (!!c.moveId && OPEN_HAND_MOVES.has(c.moveId));
  if (open) {
    out.hand_R = 'open';
    out.hand_L = 'open';
  }
  if (c.wieldHand) out[c.wieldHand] = 'grip';
  return out;
}
