import { CLIPS } from './animations';

// 胜利动作：赢下一回合后摆的姿势，纯外观，和站姿一样在配装面板里选、联机时发给对方。
// 片段在 animations.ts（win_ 开头），播到最后一帧就停住。

export interface Victory {
  id: string;
  name: string;
  desc: string;
  clip: string;
}

export const VICTORIES: readonly Victory[] = [
  { id: 'fist', name: '举拳', desc: '转向镜头，一拳举过头顶（默认）', clip: 'win_fist' },
  { id: 'cross', name: '抱臂', desc: '背过身去抱起双臂，回头瞥一眼', clip: 'win_cross' },
  { id: 'bow', name: '抱拳', desc: '收势站直，抱拳行礼', clip: 'win_bow' },
  { id: 'flex', name: '振臂', desc: '转向镜头，双臂高高举成 V 字，跳一小下', clip: 'win_flex' },
  { id: 'spin', name: '转身指天', desc: '原地转一圈，一指指向天上', clip: 'win_spin' },
];

export const DEFAULT_VICTORY = 'fist';

export function victoryById(id: unknown): Victory {
  return VICTORIES.find((v) => v.id === id) ?? VICTORIES[0];
}

/** 胜利动作 id → 片段名（不认识的 id 用默认的） */
export function victoryClip(id: unknown): string {
  const v = victoryById(id);
  return CLIPS[v.clip] ? v.clip : VICTORIES[0].clip;
}

const KEY_BASE = 'bf.victory';

/** 两名玩家各自选的胜利动作（本机保存） */
export function loadVictories(key: string = KEY_BASE): [string, string] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return [victoryById(v[0]).id, victoryById(v[1]).id];
  } catch {
    /* 用默认值 */
  }
  return [DEFAULT_VICTORY, DEFAULT_VICTORY];
}

export function saveVictories(v: readonly [string, string], key: string = KEY_BASE): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 存不了就算了 */
  }
}
