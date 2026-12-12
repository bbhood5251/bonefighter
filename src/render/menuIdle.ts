import { CLIPS } from './animations';
import { tr } from '../i18n/lang';
import type { Stance } from './stances';

// 主界面的待机：角色穿着当前配装站在那儿，站姿自己的呼吸播几个来回，中间穿插一段小动作，轮着放。
// 小动作的片段在 animations.ts（menu_ 开头），从站姿开始、回到站姿结束，所以和呼吸首尾相接。纯外观，对战里不用。

export interface MenuIdle {
  id: string;
  name: string;
  desc: string;
  clip: string;
}

export const MENU_IDLES: readonly MenuIdle[] = [
  { id: 'gear', name: tr('整备', 'Gear Check'), desc: tr('低头把护手拽紧两下，一拳砸进掌心', 'Tugs the gauntlet tight, then drives a fist into the palm'), clip: 'menu_gear' },
  { id: 'warmup', name: tr('热身', 'Warm-up'), desc: tr('原地轻跳、活动脖子，空打一组刺拳直拳', 'Light hops, a neck roll, then a shadow jab-cross'), clip: 'menu_warmup' },
];

/** 两段小动作之间，站姿的呼吸播几个来回 */
export const MENU_BREATHS = 3;

/** 这个站姿呼吸一个来回是多少帧（呼吸快的站姿短） */
export function breathFrames(st: Pick<Stance, 'idleRate'>): number {
  return CLIPS.idle.length / st.idleRate;
}

export interface MenuIdleFrame {
  clip: string;
  frame: number;
  /** 正在播哪一段小动作；null = 在呼吸 */
  idle: MenuIdle | null;
}

/**
 * 第 frame 帧（60 帧 / 秒，从 0 起）该播什么：呼吸 MENU_BREATHS 个来回 → 第一段小动作 → 呼吸 → 第二段 → …… 循环。
 * 呼吸段的长度按站姿的呼吸速度算，正好是整数个来回，所以接小动作时身体在原位
 */
export function menuIdleAt(frame: number, st: Pick<Stance, 'idleRate'>, idles: readonly MenuIdle[] = MENU_IDLES): MenuIdleFrame {
  const rest = breathFrames(st) * MENU_BREATHS;
  const list = idles.filter((m) => CLIPS[m.clip]);
  if (!list.length) return { clip: 'idle', frame, idle: null };
  const total = list.reduce((n, m) => n + rest + CLIPS[m.clip].length, 0);
  let t = ((frame % total) + total) % total;
  for (const m of list) {
    if (t < rest) return { clip: 'idle', frame: t, idle: null };
    t -= rest;
    const len = CLIPS[m.clip].length;
    if (t < len) return { clip: m.clip, frame: t, idle: m };
    t -= len;
  }
  return { clip: 'idle', frame: 0, idle: null };
}

/** 跳到下一段小动作开头的那一帧（点一下角色用）：从 frame 往后找第一段还没开始的小动作 */
export function nextMenuIdle(frame: number, st: Pick<Stance, 'idleRate'>, idles: readonly MenuIdle[] = MENU_IDLES): number {
  const rest = breathFrames(st) * MENU_BREATHS;
  const list = idles.filter((m) => CLIPS[m.clip]);
  if (!list.length) return frame;
  const total = list.reduce((n, m) => n + rest + CLIPS[m.clip].length, 0);
  const base = Math.floor(frame / total) * total;
  let at = base;
  for (let i = 0; i < list.length * 2; i++) {
    const m = list[i % list.length];
    at += rest;
    if (at > frame) return Math.ceil(at);
    at += CLIPS[m.clip].length;
  }
  return frame;
}
