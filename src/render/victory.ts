import { CLIPS } from './animations';
import { tr } from '../i18n/lang';

// 胜利动作：赢下一回合后摆的姿势，纯外观，和站姿一样在配装面板里选、联机时发给对方。
// 片段在 animations.ts（win_ 开头），播到最后一帧就停住。

export interface Victory {
  id: string;
  name: string;
  desc: string;
  clip: string;
}

export const VICTORIES: readonly Victory[] = [
  { id: 'fist', name: tr('举拳', 'Fist Raise'), desc: tr('转向镜头，一拳举过头顶（默认）', 'Turns to the camera and raises a fist overhead (default)'), clip: 'win_fist' },
  { id: 'cross', name: tr('抱臂', 'Arms Crossed'), desc: tr('背过身去抱起双臂，回头瞥一眼', 'Turns away, crosses arms and glances back'), clip: 'win_cross' },
  { id: 'bow', name: tr('抱拳', 'Fist Salute'), desc: tr('收势站直，抱拳行礼', 'Stands tall and salutes, fist in palm'), clip: 'win_bow' },
  { id: 'flex', name: tr('振臂', 'V Cheer'), desc: tr('转向镜头，双臂高高举成 V 字，跳一小下', 'Turns to the camera, throws both arms up in a V and hops'), clip: 'win_flex' },
  { id: 'spin', name: tr('转身指天', 'Spin & Point'), desc: tr('原地转一圈，一指指向天上', 'Spins on the spot and points to the sky'), clip: 'win_spin' },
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
