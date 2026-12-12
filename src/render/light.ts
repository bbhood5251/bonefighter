import { CHAR } from '../data/character';
import { movePhase, type MoveData } from '../data/moves';
import { moveOf, type FighterBuild } from '../logic/build';
import type { Fighter } from '../logic/types';

// 赛博光效里不碰画布的那一半：描边什么时候亮、光弧什么时候记点。纯表现，不进模拟。

export interface StreakPoint {
  x: number;
  y: number;
}

/** 平时描边的亮度 */
export const RIM_REST = 0.55;

/**
 * 属性色描边现在多亮（0~1）：平时淡淡一圈；能量攒满时慢慢地一明一暗；
 * 出招判定生效的那几帧最亮
 */
export function rimLevel(f: Fighter, build: FighterBuild, frame: number): number {
  if (f.state === 'attack' && f.move && movePhase(moveOf(build, f.move.id), f.move.frame) === 'active') return 1;
  if (f.meter >= CHAR.meterBar * CHAR.meterBars) return 0.78 + 0.17 * Math.sin(frame * 0.14);
  return RIM_REST;
}

/** 光弧从判定生效前几帧开始记 */
export const STREAK_LEAD = 3;
/** 光弧最多留几个点（= 几帧） */
export const STREAK_POINTS = 7;
/** 一帧里挪得比这还少（像素）就不记点 */
export const STREAK_MIN_STEP = 5;
/** 判定结束后还多记几帧 */
export const STREAK_TAIL = 2;

/** 招式的这一帧要不要给光弧记点：判定生效前 STREAK_LEAD 帧到结束后 STREAK_TAIL 帧 */
export function streakLive(m: MoveData, frame: number): boolean {
  return frame >= m.startup - 1 - STREAK_LEAD && frame < m.startup - 1 + m.active + STREAK_TAIL;
}
