import type { EquipLayer, EquipPart, EquipView } from '../equipment/types';
import { finishSlots, type FinishRegion } from '../logic/gear';
import { STAGE_WIDTH, cloneState } from '../logic/sim';
import type { GameState, HitEvent } from '../logic/types';
import { tr } from '../i18n/lang';
import { drawPart, type GearFit } from './rig';
import { SLOTS, type SolvedSkeleton } from './skeleton';
import { seeded, type WearMap } from './wear';

// 超级破坏的演出（纯表现）：逻辑层在最后一击时发一个 finish 事件（logic/gear.ts 的 finishRegion），这里接着演：
// 定格特写 → 慢动作里被打那一段的装备整件崩飞 → 落地留在场上，到下一回合开始为止。
//
// 定格和慢动作不动逻辑：回合结束后逻辑照常一帧一帧走，这里把每一帧的状态存下来，画面晚一点、慢一点地放，
// 之后稍快一点追上。所以联机双方的对局完全一样，开不开这个演出各人自己定。

const KEY = 'bf.finish';

/** 超级破坏演出开不开（存在本机浏览器；默认开） */
export function loadFinishPref(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveFinishPref(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* 存不了就只在这次有效 */
  }
}

export const FINISH = {
  /** 定格多少帧 */
  freeze: 26,
  /** 定格之后的慢动作：从 slow 倍速用 ramp 帧渐渐回到原速 */
  slow: 0.3,
  ramp: 50,
  /** 之后用这个倍速追上逻辑 */
  catchUp: 1.5,
  /** 镜头推近多少（在平时的缩放上再乘） */
  zoom: 1.3,
  /** 「超级破坏」几个字显示多少帧 */
  text: 80,
} as const;

const LAYERS: readonly EquipLayer[] = ['behind', 'under', 'over', 'front'];
const GRAVITY = 0.42;

/** 崩飞的一件装备部件 */
interface Piece {
  p: EquipPart;
  angle: number;
  length: number;
  fit: GearFit;
  /** 画的时候左右翻不翻、放多大（跟着挨打的人） */
  flip: 1 | -1;
  size: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  rest: boolean;
}

const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class FinishShow {
  readonly attacker: 0 | 1;
  readonly victim: 0 | 1;
  readonly region: FinishRegion;
  /** 打中的位置（世界像素，y 是离地高度） */
  readonly x: number;
  readonly y: number;
  /** 演完了（下一回合开始，或者这次击倒被联机回滚掉了） */
  over = false;

  /** 演出从逻辑的哪一帧开始 */
  private start = -1;
  /** 逻辑从开始到现在走了几帧 */
  private live = 0;
  /** 画面放到了第几帧（从开始算，可以是小数） */
  private played = 0;
  /** 定格结束时从第几帧接着放（逻辑自己的顿帧已经算在定格里了，跳过去） */
  private skip = -1;
  private caught = false;
  private buf = new Map<number, GameState>();
  private gone: Set<string> | null = null;
  private burst = false;
  private pieces: Piece[] = [];
  private stripped = new WeakMap<EquipView, EquipView>();

  constructor(e: HitEvent) {
    this.attacker = e.attacker;
    this.victim = e.attacker === 0 ? 1 : 0;
    this.region = (e.slot ?? 'mid') as FinishRegion;
    this.x = e.x;
    this.y = e.y;
  }

  /** 每个逻辑帧调用一次：存下这一帧，推进画面的时间和飞着的部件 */
  record(s: GameState): void {
    if (this.over) return;
    if (this.start < 0) this.start = s.frame;
    if ((s.phase !== 'roundEnd' && s.phase !== 'matchEnd') || s.frame < this.start) {
      this.over = true;
      this.buf.clear();
      return;
    }
    this.gone ??= new Set(finishSlots(s.builds[this.victim].gear?.max, this.region));
    this.live = s.frame - this.start;
    if (!this.caught) this.buf.set(s.frame, cloneState(s));
    const next = this.caught ? this.live : this.playedAt(this.live);
    const dt = Math.max(0, next - this.played);
    this.played = next;
    if (!this.caught && this.live > FINISH.freeze && next >= this.live) {
      this.caught = true;
      this.buf.clear();
    }
    if (this.burst) this.stepPieces(dt);
  }

  /** 逻辑走了 e 帧时，画面该放到第几帧 */
  private playedAt(e: number): number {
    if (e < FINISH.freeze) return 0;
    if (this.skip < 0) {
      // 逻辑自己的顿帧有多长：挨打的人什么时候开始动
      let k = 0;
      while (k < FINISH.freeze && (this.buf.get(this.start + k)?.fighters[this.victim].hitstop ?? 0) > 0) k++;
      this.skip = k;
    }
    const t = e - FINISH.freeze;
    const R = FINISH.ramp;
    const g = t <= R ? FINISH.slow * t + ((1 - FINISH.slow) * t * t) / (2 * R) : FINISH.slow * R + ((1 - FINISH.slow) * R) / 2 + (t - R) * FINISH.catchUp;
    return Math.min(e, this.skip + g);
  }

  /** 画面该画哪一帧的状态（还没追上逻辑时是存下来的旧状态） */
  view(s: GameState): GameState {
    if (this.over || this.caught || this.start < 0) return s;
    for (let f = this.start + Math.floor(this.played); f >= this.start; f--) {
      const v = this.buf.get(f);
      if (v) return v;
    }
    return s;
  }

  /** 定格特写的强度 0~1：镜头推近、背景压暗都按它 */
  get focus(): number {
    if (this.over) return 0;
    return this.live < FINISH.freeze ? ease((this.live + 1) / 6) : 1 - ease((this.live - FINISH.freeze) / 40);
  }

  /** 定格结束、部件该崩飞了，但还没崩（渲染器画挨打的人时看到这个就调 burstFrom） */
  wantsBurst(idx: number): boolean {
    return !this.over && !this.burst && idx === this.victim && this.live >= FINISH.freeze;
  }

  private isGone(p: EquipPart): boolean {
    return !!p.gear && !!this.gone?.has(p.gear);
  }

  /**
   * 把被打那一段的部件从身上摘下来，变成飞出去的东西。
   * bones：挨打的人这一帧的骨架；at：骨盆原点在世界里的位置、朝向和大小（和 drawRig 之前的变换一样）
   */
  burstFrom(equip: EquipView, bones: SolvedSkeleton, at: { x: number; y: number; px: number; py: number; size: number; facing: 1 | -1 }, fitOf: (slot: string) => GearFit, dir: 1 | -1, ground: number): void {
    this.burst = true;
    const rnd = seeded(this.start + 7);
    for (const slot of SLOTS) {
      const b = bones[slot.bone];
      const layers = equip[slot.name];
      if (!b || !layers) continue;
      for (const layer of LAYERS) {
        for (const p of layers[layer] ?? []) {
          if (!this.isGone(p)) continue;
          this.pieces.push({
            p,
            angle: b.angle,
            length: b.length,
            fit: fitOf(slot.name),
            flip: at.facing,
            size: at.size,
            x: at.x + at.facing * at.size * (at.px + b.x),
            y: Math.min(ground - 8, at.y + at.size * (b.y - at.py)),
            // 顺着挨打的方向飞，带一点散开
            vx: dir * (2.5 + rnd() * 5.5),
            vy: -(3 + rnd() * 6.5),
            rot: 0,
            spin: (rnd() - 0.5) * 0.5,
            rest: false,
          });
        }
      }
    }
    this.ground = ground;
  }

  private ground = 0;

  private stepPieces(dt: number): void {
    const floor = this.ground - 6;
    for (const c of this.pieces) {
      if (c.rest) continue;
      c.vy += GRAVITY * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.spin * dt;
      // 不飞出场地
      if (c.x < 24 || c.x > STAGE_WIDTH - 24) {
        c.x = Math.min(STAGE_WIDTH - 24, Math.max(24, c.x));
        c.vx *= -0.4;
      }
      if (c.y > floor) {
        c.y = floor;
        if (Math.abs(c.vy) < 2) c.rest = true;
        else {
          c.vy *= -0.38;
          c.vx *= 0.6;
          c.spin *= 0.5;
        }
      }
    }
  }

  /** 挨打的人身上还剩什么：崩飞之后，被打那一段的部件不画了 */
  strip(idx: number, equip: EquipView): EquipView {
    if (this.over || !this.burst || idx !== this.victim) return equip;
    let out = this.stripped.get(equip);
    if (!out) {
      out = {};
      for (const [name, layers] of Object.entries(equip)) {
        const kept = { ...layers };
        for (const layer of LAYERS) kept[layer] = (layers[layer] ?? []).filter((p) => !this.isGone(p));
        out[name] = kept;
      }
      this.stripped.set(equip, out);
    }
    return out;
  }

  /** 挨打的人的装备画成什么样：被打那一段是崩坏的，其余的至少是破损 */
  wear(idx: number, map: WearMap): WearMap {
    if (this.over || idx !== this.victim) return map;
    const out = { ...map };
    for (const k of Object.keys(out) as (keyof WearMap)[]) out[k] = this.gone?.has(k) ? 2 : out[k] === 0 ? 1 : out[k];
    return out;
  }

  /** 定格时把场景压暗（画在舞台上面、角色下面；世界坐标） */
  drawDim(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const k = this.focus;
    if (k <= 0) return;
    ctx.fillStyle = `rgba(4,4,10,${0.55 * k})`;
    ctx.fillRect(-400, -400, w + 800, h + 800);
  }

  /** 画在角色上面（世界坐标）：飞着 / 落地的部件、打中那一下的光、崩开的火花 */
  drawWorld(ctx: CanvasRenderingContext2D, ground: number): void {
    if (this.over) return;
    for (const c of this.pieces) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.flip * c.size, c.size);
      ctx.rotate(c.rot);
      drawPart(ctx, { x: 0, y: 0, angle: c.angle, length: c.length }, c.p, false, 0, false, c.fit, undefined, undefined, c.rest ? 0 : 0.9, 0, 1);
      ctx.restore();
    }
    const hx = this.x;
    const hy = ground - this.y;
    if (this.live < FINISH.freeze) {
      const k = 1 - this.live / FINISH.freeze;
      const glow = ctx.createRadialGradient(hx, hy, 2, hx, hy, 150);
      glow.addColorStop(0, `rgba(255,255,255,${0.95 * k})`);
      glow.addColorStop(0.25, `rgba(255,190,80,${0.55 * k})`);
      glow.addColorStop(1, 'rgba(255,140,40,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(hx - 200, hy - 200, 400, 400);
      const r = seeded(this.start + 3);
      ctx.strokeStyle = `rgba(255,240,200,${0.9 * k})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const a = r() * Math.PI * 2;
        const r0 = 26 + r() * 20 + (1 - k) * 40;
        const r1 = r0 + 40 + r() * 70;
        ctx.moveTo(hx + Math.cos(a) * r0, hy + Math.sin(a) * r0);
        ctx.lineTo(hx + Math.cos(a) * r1, hy + Math.sin(a) * r1);
      }
      ctx.stroke();
    }
    // 崩开那一下：火花和碎屑（按画面的时间走，慢动作里也慢）
    const t = this.played - Math.max(0, this.skip);
    if (this.burst && this.pieces.length && t < 40) {
      const r = seeded(this.start + 11);
      for (let i = 0; i < 46; i++) {
        const a = -Math.PI / 2 + (r() - 0.5) * 2.6;
        const sp = 3 + r() * 9;
        const x = hx + Math.cos(a) * sp * t;
        const y = hy + Math.sin(a) * sp * t + (GRAVITY / 2) * t * t;
        const s = 1.5 + r() * 3;
        const warm = 170 + Math.floor(r() * 70);
        if (y > ground) continue;
        ctx.fillStyle = i % 3 ? `rgba(255,${warm},70,${1 - t / 40})` : `rgba(210,220,235,${1 - t / 40})`;
        ctx.fillRect(x, y, s, s);
      }
    }
  }

  /** 画在最上面（屏幕坐标）：白闪、定格时的上下黑边、「超级破坏」 */
  drawScreen(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (this.over) return;
    if (this.live < 4) {
      ctx.fillStyle = `rgba(255,255,255,${0.7 - this.live * 0.17})`;
      ctx.fillRect(0, 0, w, h);
    }
    const bar = this.live < FINISH.freeze ? ease((this.live + 1) / 6) : 1 - ease((this.live - FINISH.freeze) / 10);
    if (bar > 0) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, 60 * bar);
      ctx.fillRect(0, h - 60 * bar, w, 60 * bar);
    }
    const t = this.live - FINISH.freeze - 4;
    if (t >= 0 && t < FINISH.text) {
      const k = ease(t / 10);
      ctx.save();
      ctx.translate(w / 2, 190);
      ctx.scale(1.6 - 0.6 * k, 1.6 - 0.6 * k);
      ctx.globalAlpha = k * (1 - ease((t - (FINISH.text - 14)) / 14));
      ctx.textAlign = 'center';
      ctx.font = 'italic 900 68px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#0b0a10';
      const text = tr('超级破坏', 'SUPER BREAK');
      ctx.strokeText(text, 0, 0);
      ctx.fillStyle = '#ffb21f';
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  }
}
