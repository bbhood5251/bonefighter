import { hitboxesAt } from '../data/moves';
import { moveOf } from '../logic/build';
import { SUB } from '../logic/fixed';
import type { GameState } from '../logic/types';
import { Ragdoll, blendBody, rotateBody, type Body, type HitStyle } from './ragdoll';
import type { SolvedSkeleton } from './skeleton';

// 对战里的半物理倒地：被打飞、倒地、KO 的人不再用固定的 fall / down 姿势，交给 render/ragdoll.ts 算。
// 只管画面。逻辑层给位置，这里每过一个模拟帧往前走一步。
//
// 联机回滚：物理只往前走，不倒回去重算。回滚改了位置，骨盆会被拉过去；发现那一下其实没打中（人已经不在倒地的状态里），
// 就从现在的样子几帧内收回照常的姿势。两边屏幕上躺的样子可能差一点，不影响对局。

const FLYING: ReadonlySet<string> = new Set(['airHit', 'knockdown', 'ko']);
/** 起身前几帧收回到照旧的倒地姿势，接上起身动作 */
const RETURN = 14;
/** 从半物理换回照常的姿势用几帧 */
const EXIT = 6;
/** 一次画面更新最多补几帧；隔得更久（切到后台回来）就当接不上了，用照旧的姿势 */
const MAX_GAP = 20;

/** 照常的画法算出来的样子（render/fighterPose.ts）。x / y = 画在哪（像素，y 是离地高度），rot = 被投时整个人转了多少度 */
export interface Usual {
  sk: SolvedSkeleton;
  px: number;
  py: number;
  yaw: number;
  x: number;
  y: number;
  rot: number;
  size: number;
}

export interface FallView {
  sk: SolvedSkeleton;
  px: number;
  py: number;
  yaw: number;
}

interface Track {
  frame: number;
  stateFrame: number;
  /** 上一次画的样子：以场地的 x、地面为原点（没乘体格，x 已按朝向翻过） */
  body: Body;
  yaw: number;
  facing: number;
  x: number;
  y: number;
  vy: number;
  rag: Ragdoll | null;
  /** 刚换回照常姿势的那一帧（-1 = 没有） */
  exit: number;
  /** 换回去之前最后的样子（以脚底为原点） */
  last: Body | null;
}

/** 从打人的那一招看是怎么被打倒的 */
export function hitStyleOf(s: GameState, victim: 0 | 1): { style: HitStyle; hitY: number } {
  const a = s.fighters[1 - victim];
  if (!a.move || a.hitstop <= 0) return { style: 'mid', hitY: 90 };
  const m = moveOf(s.builds[1 - victim], a.move.id);
  if (m.level === 'low') return { style: 'low', hitY: 15 };
  const box = hitboxesAt(m, a.move.frame)[0];
  const hitY = box ? Math.max(20, Math.min(140, box.y + box.h / 2 + a.y / SUB)) : 90;
  // 往上挑的：打得高、不怎么往后推
  if (m.launch && (m.launchVy ?? 900) >= 900 && (m.launchVx ?? 350) <= 450) return { style: 'up', hitY: Math.max(110, hitY) };
  return { style: 'mid', hitY };
}

export class Falls {
  private tracks: (Track | undefined)[] = [];

  /** 每次画一个人之前调。返回 null = 照常画 */
  view(s: GameState, idx: 0 | 1, u: Usual, held: boolean): FallView | null {
    const f = s.fighters[idx];
    const t = this.tracks[idx];
    const { size } = u;
    const dir = f.facing;
    const foot = { x: (f.x / SUB / size) * dir, y: -f.y / SUB / size };
    const usual = rotateBody({ sk: u.sk, hip: { x: u.px, y: -u.py } }, u.rot);
    /** 照常的样子，换到场地坐标 */
    const usualAt: Body = { sk: usual.sk, hip: { x: usual.hip.x + (u.x / size) * dir, y: usual.hip.y - u.y / size } };
    const gap = t ? s.frame - t.frame : Infinity;
    // 回滚后画面上的帧号可能退回去一点：等它追上来再接着往前走
    const next: Track = { frame: s.frame < (t?.frame ?? 0) && gap >= -MAX_GAP ? t!.frame : s.frame, stateFrame: f.stateFrame, body: usualAt, yaw: u.yaw, facing: dir, x: f.x, y: f.y, vy: f.vy, rag: null, exit: -1, last: null };
    this.tracks[idx] = next;
    // 接不上：刚开始画、换了一局、隔太久
    if (!t || gap > MAX_GAP || gap < -MAX_GAP || Math.abs(f.x - t.x) > 160 * SUB) return null;

    if (!held && FLYING.has(f.state) && t.facing === dir) {
      let rag = t.rag;
      const v = { vx: (f.vx / SUB / size) * dir, vy: f.vy / SUB / size };
      if (!rag) {
        // 一上来就躺着（重放跳到中间）：没有被打中的那一刻可以接
        if (f.state === 'knockdown') return null;
        const h = hitStyleOf(s, idx);
        rag = new Ragdoll({
          sk: t.body.sk, hip: t.body.hip, rootY: Math.max(0, -foot.y), ...v, gravity: s.builds[idx].gravity / SUB / size,
          style: h.style, hitY: h.hitY / size, ko: f.state === 'ko', weight: s.builds[idx].stats.wgt, seed: s.frame * 7 + Math.trunc(f.x / SUB) + idx,
        });
      } else if (gap > 0 && f.state !== 'knockdown' && f.vy > 0 && (f.stateFrame < t.stateFrame || (f.vy > t.vy && t.y > 0))) {
        // 还没落地又挨了一下（连段、追打）
        const h = hitStyleOf(s, idx);
        rag.hit({ ...v, style: h.style, hitY: h.hitY / size, ko: f.state === 'ko', rootY: Math.max(0, -foot.y), seed: s.frame * 7 + idx });
      }
      const grounded = f.y <= 0 && f.vy <= 0 && f.state !== 'airHit';
      if (f.hitstop <= 0 && s.freeze <= 0) {
        for (let n = 1; n <= gap; n++) {
          const k = n / gap;
          const x = t.x + (f.x - t.x) * k;
          rag.step({ x: (x / SUB / size) * dir, y: Math.max(0, (t.y + (f.y - t.y) * k) / SUB / size), vy: f.vy, grounded });
        }
      }
      const back = f.state === 'knockdown' ? Math.min(1, Math.max(0, 1 - (f.stun - 1) / RETURN)) : 0;
      const e = back * back * (3 - 2 * back);
      const body = blendBody(rag.body(), usualAt, e);
      next.rag = rag;
      next.body = body;
      next.yaw = t.rag ? t.yaw + (u.yaw - t.yaw) * (e ? 0.3 : 0) : t.yaw;
      next.last = { sk: body.sk, hip: { x: body.hip.x - foot.x, y: body.hip.y - foot.y } };
      return { sk: body.sk, px: next.last.hip.x, py: -next.last.hip.y, yaw: next.yaw };
    }

    // 换回照常的姿势：受身翻滚、回滚后发现没打中。KO 之后是新的一回合，直接换
    const exit = t.rag ? s.frame : t.exit;
    const n = s.frame - exit;
    if (held || exit < 0 || !t.last || t.facing !== dir || s.phase === 'intro' || n < 0 || n >= EXIT) return null;
    next.exit = exit;
    next.last = t.last;
    const now: Body = { sk: usual.sk, hip: usual.hip };
    const b = blendBody(t.last, now, (n + 1) / (EXIT + 1));
    return { sk: b.sk, px: b.hip.x, py: -b.hip.y, yaw: u.yaw };
  }
}
