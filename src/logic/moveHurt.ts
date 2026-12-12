import { STANCE_FRAMES, type Box } from '../data/character';
import TRACKS from '../data/moveHurt.json';
import { scalePx } from './build';

// 出招时的受击框：站着 / 蹲着 / 空中的框是按「平时的姿势」定的，出招时身体会前倾、后仰、压低、跳起来。
// data/moveHurt.json 里记着每一招每一段时间里，身体和头相对平时的姿势挪了多少（从动画里量出来的，
// tests/moveHurt.test.mjs 生成并保证没过期），这里把它加到这个角色自己站姿的框上。全部整数。

/**
 * 一招的轨迹。k：'g' 地面的招（两个框：身体 + 头）、'a' 空中的招（一个框）。
 * abs：这一招的动作不跟站姿走（片段是写死的姿势），所以拿基准站姿（空手道）的框来挪，不拿角色自己站姿的。
 * s：一段一段的，每段 [从第几帧起, ...偏移]。
 *   地面：[from, 身体后沿, 身体前沿, 身体底, 身体顶, 头 x, 头 y]
 *   空中：[from, 后沿, 前沿, 底, 顶]
 */
export interface HurtTrack {
  k: 'g' | 'a';
  abs?: 1;
  s: number[][];
}

export const MOVE_HURT = TRACKS as unknown as Record<string, HurtTrack>;

/** 身体框最窄 / 最矮多少（偏移加上去不能把框挤没了） */
const MIN_W = 16;
const MIN_H = 16;

/** 这一帧用哪一段（段按 from 从小到大排；第一段之前没有偏移） */
export function trackSegment(t: HurtTrack, frame: number): number[] | null {
  let hit: number[] | null = null;
  for (const seg of t.s) {
    if (seg[0] > frame) break;
    hit = seg;
  }
  return hit;
}

/** 把一段偏移加到一组框上（base[0] 是身体，base[1] 是头，没有头框就只挪身体）。pct = 体格的大小，偏移跟着缩放 */
export function shiftBoxes(base: readonly Box[], seg: readonly number[], kind: 'g' | 'a', pct: number): Box[] {
  const d = (i: number) => scalePx(seg[i] ?? 0, pct);
  const body = base[0];
  if (!body) return [];
  const x0 = body.x + d(1);
  const x1 = Math.max(x0 + MIN_W, body.x + body.w + d(2));
  const y0 = Math.max(0, body.y + d(3));
  const y1 = Math.max(y0 + MIN_H, body.y + body.h + d(4));
  const out: Box[] = [{ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }];
  const head = base[1];
  if (kind === 'g' && head) out.push({ x: head.x + d(5), y: Math.max(0, head.y + d(6)), w: head.w, h: head.h });
  return out;
}

/**
 * 出这一招、打到这一帧时的受击框。stance = 现在算站着、蹲着还是空中；own = 角色自己这个姿态的框（已经按体格算好）。
 * 没有这招的轨迹、轨迹和姿态对不上（地面的招人在空中），就原样用 own
 */
export function moveHurtBoxes(id: string, anim: string | undefined, frame: number, stance: 'stand' | 'crouch' | 'air', own: Box[], sizePct: number): Box[] {
  const t = MOVE_HURT[id] ?? (anim ? MOVE_HURT[anim] : undefined);
  if (!t || (t.k === 'a') !== (stance === 'air')) return own;
  const seg = trackSegment(t, frame);
  if (!seg) return own;
  if (t.abs && stance !== 'air') {
    // 写死姿势的招：从基准站姿的框挪（按体格缩放）
    const ref = STANCE_FRAMES.karate[stance].map((b) => ({ x: scalePx(b.x, sizePct), y: scalePx(b.y, sizePct), w: scalePx(b.w, sizePct), h: scalePx(b.h, sizePct) }));
    return shiftBoxes(ref, seg, t.k, sizePct);
  }
  return shiftBoxes(own, seg, t.k, sizePct);
}
