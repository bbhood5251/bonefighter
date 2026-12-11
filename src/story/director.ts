import type { SoundId } from '../audio/presets';
import { tr } from '../i18n/lang';
import { SUB } from '../logic/fixed';
import type { GameState } from '../logic/types';
import type { CutStep, Cutscene, Line, Role } from './scenes';

// 剧情演出的播放器：按顺序播一段 Cutscene 的步骤，每 1/60 秒走一拍（和对局的逻辑帧同步，暂停时也一起停）。
// 只管「演」：上下黑边、镜头、聊天框、乱入横幅、走向远方、大字、淡出。什么时候演哪一段由 main.ts 按 BossStory 决定。
// 对局状态只在「走向远方」时动（改走的那个人的位置和状态），别的时候对局照常由外面的 stepSim 往前走（只是不让回合开始/结束）。

const VIEW_W = 1280;
const VIEW_H = 720;
const GROUND_Y = 640;
const FONT = '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
/** 电影黑边的高度 */
const BAR_H = 92;
/** 逐字打出来：每个字几帧 */
const TYPE_FRAMES = 4;

/** 各种步骤不写 frames 时的长度 */
const DEFAULT_FRAMES: Record<CutStep['do'], number> = { bars: 24, focus: 0, say: 110, cutIn: 160, wait: 30, walkAway: 240, title: 180, fade: 40 };

/** 给渲染器的：这一帧镜头对准哪、哪个人画在远处（越远越小、越高、越淡） */
export interface CinemaView {
  cam?: { x: number; zoom: number };
  depth?: [DepthFx | null, DepthFx | null];
}
export interface DepthFx {
  /** 缩放（1 = 原样） */
  k: number;
  /** 脚底往上抬多少世界像素 */
  lift: number;
  alpha: number;
}

export interface DirectorOptions {
  /** 谁是 BOSS、谁是主角（P1 = 0，P2 = 1） */
  roles: Record<Role, 0 | 1>;
  /** 聊天框、横幅上显示的名字 */
  names: Record<Role, string>;
  /** 乱入横幅上的立绘（画好的 canvas），没有就只出名字 */
  portraits?: Partial<Record<Role, HTMLCanvasElement>>;
  /** 播音效 */
  sfx?: (id: SoundId) => void;
  /** 对局往前走一帧（演出期间人还在呼吸、倒地的还躺着）；走向远方开始后就不再调用 */
  stepSim?: () => void;
}

const lineText = (l: Line) => tr(l[0], l[1]);
/** 走向远方 frames 帧、走到进度 p 时走了多远（像素）：速度从每帧 2.4 降到 1 左右（近大远小） */
const walkDistance = (frames: number, p = 1) => 2.4 * frames * (p - 0.3 * p * p);
const ease = (t: number) => 1 - (1 - t) * (1 - t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export class Director {
  private i = -1;
  /** 当前这一步走了几帧 */
  private t = 0;
  private len = 0;
  private bars = 0;
  private barsFrom = 0;
  private fade = 0;
  private fadeFrom = 0;
  private focus: { who: Role; zoom: number } | null = null;
  /** 走向远方：谁、走了多少（0..1）、往哪边走。走完之后保持走完的样子 */
  private walk: { who: Role; p: number; dir: 1 | -1; x0: number } | null = null;
  /** 跳过时把逐字打完（还没打完的那句先打完，再按一次才跳到下一步） */
  private typedAll = false;
  /** 所有步骤都播完了 */
  done = false;

  constructor(
    private readonly scene: Cutscene,
    private readonly o: DirectorOptions,
  ) {
    this.next();
  }

  private get step(): CutStep | undefined {
    return this.scene[this.i];
  }

  private next(): void {
    this.i++;
    this.t = 0;
    this.typedAll = false;
    const st = this.step;
    if (!st) {
      this.done = true;
      return;
    }
    this.len = 'frames' in st && st.frames != null ? st.frames : DEFAULT_FRAMES[st.do];
    switch (st.do) {
      case 'bars':
        this.barsFrom = this.bars;
        break;
      case 'fade':
        this.fadeFrom = this.fade;
        break;
      case 'focus':
        this.focus = st.who ? { who: st.who, zoom: st.zoom ?? 1.5 } : null;
        break;
      case 'say':
      case 'cutIn':
      case 'title':
        if (st.sfx) this.o.sfx?.(st.sfx);
        break;
    }
    // 长度为 0 的步骤（镜头）立刻接下一步
    if (this.len <= 0) this.next();
  }

  /** 走一帧 */
  tick(s: GameState): void {
    if (this.done) return;
    if (!this.walk && this.step?.do !== 'walkAway') this.o.stepSim?.();
    const st = this.step!;
    this.t++;
    const p = clamp01(this.t / this.len);
    if (st.do === 'bars') this.bars = this.barsFrom + ((st.on ? 1 : 0) - this.barsFrom) * ease(p);
    if (st.do === 'fade') this.fade = this.fadeFrom + (st.to - this.fadeFrom) * p;
    if (st.do === 'walkAway') this.walkTick(s, st.who, p);
    if (this.t >= this.len) this.finish();
  }

  /** 跳过：正在打字的先打完；否则直接到这一步的结尾 */
  skip(s: GameState): void {
    if (this.done) return;
    const st = this.step!;
    if (st.do === 'say' && !this.typedAll && this.t < [...lineText(st.text)].length * TYPE_FRAMES) {
      this.typedAll = true;
      return;
    }
    if (st.do === 'walkAway') this.walkTick(s, st.who, 1);
    this.finish();
  }

  /** 把这一步结束时的样子定下来，进下一步 */
  private finish(): void {
    const st = this.step!;
    if (st.do === 'bars') this.bars = st.on ? 1 : 0;
    if (st.do === 'fade') this.fade = st.to;
    this.next();
  }

  private walkTick(s: GameState, who: Role, p: number): void {
    const idx = this.o.roles[who];
    const f = s.fighters[idx];
    const other = s.fighters[1 - idx];
    if (!this.walk || this.walk.who !== who) {
      // 背对对手走；背后的空地不够走完就往另一边走（从倒地的对手身后走过去）
      const away: 1 | -1 = f.x >= other.x ? 1 : -1;
      const room = away === 1 ? VIEW_W - f.x / SUB : f.x / SUB;
      this.walk = { who, p: 0, dir: room >= walkDistance(this.len) + 40 ? away : (-away as 1 | -1), x0: f.x };
    }
    const w = this.walk;
    w.p = p;
    // 越远走得越慢（近大远小）：速度从每帧 2.4 像素降到 1 像素左右
    const n = this.len;
    f.x = w.x0 + Math.round(w.dir * walkDistance(n, p) * SUB);
    f.state = 'walkF';
    f.facing = w.dir;
    f.stateFrame = Math.round(p * n);
    f.y = 0;
    f.move = null;
  }

  /** 给渲染器：镜头和远处的人 */
  view(s: GameState): CinemaView {
    const v: CinemaView = {};
    if (this.focus) {
      const f = s.fighters[this.o.roles[this.focus.who]];
      v.cam = { x: f.x / SUB, zoom: this.focus.zoom };
    }
    if (this.walk) {
      // 镜头退到看得见整个舞台，走的人一直在画面里，走远淡出
      v.cam ??= { x: VIEW_W / 2, zoom: 1 };
      const q = this.walk.p;
      const fx: DepthFx = { k: 1 - 0.62 * q, lift: 55 * q, alpha: q < 0.75 ? 1 : Math.max(0, 1 - (q - 0.75) / 0.25) };
      const d: [DepthFx | null, DepthFx | null] = [null, null];
      d[this.o.roles[this.walk.who]] = fx;
      v.depth = d;
    }
    return v;
  }

  /** 演出期间藏起血条、倒计时这些（只剩走向远方之后的黑屏和大字时也算） */
  get active(): boolean {
    return !this.done || this.fade > 0 || this.bars > 0;
  }

  /**
   * 画在画面最上层（渲染器画完对局之后）。toScreen：世界坐标 → 屏幕坐标（按当前镜头）
   */
  draw(ctx: CanvasRenderingContext2D, s: GameState, toScreen: (x: number, y: number) => { x: number; y: number; z: number }): void {
    const st = this.done ? undefined : this.step;
    ctx.save();
    if (st?.do === 'cutIn') this.drawCutIn(ctx, st);
    if (this.fade > 0) {
      ctx.fillStyle = `rgba(0,0,0,${this.fade})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (this.bars > 0) {
      const h = BAR_H * this.bars;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, VIEW_W, h);
      ctx.fillRect(0, VIEW_H - h, VIEW_W, h);
    }
    if (st?.do === 'say') this.drawSay(ctx, s, st, toScreen);
    if (st?.do === 'title') this.drawTitle(ctx, st);
    // 跳过提示
    if (st && st.do !== 'focus') {
      ctx.font = `14px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(tr('Enter / 点击 跳过', 'Enter / click to skip'), VIEW_W - 16, VIEW_H - 14);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- 聊天框

  private drawSay(ctx: CanvasRenderingContext2D, s: GameState, st: Extract<CutStep, { do: 'say' }>, toScreen: (x: number, y: number) => { x: number; y: number; z: number }): void {
    const idx = this.o.roles[st.who];
    const f = s.fighters[idx];
    const lying = f.state === 'knockdown' || f.state === 'ko';
    const size = s.builds[idx].sizePct / 100;
    const head = toScreen(f.x / SUB, GROUND_Y - f.y / SUB - (lying ? 45 : 172) * size);
    const chars = [...lineText(st.text)];
    const shown = this.typedAll ? chars.length : Math.min(chars.length, Math.floor(this.t / TYPE_FRAMES) + 1);
    const text = chars.slice(0, shown).join('');
    const full = chars.join('');
    // 最后几帧淡出
    const a = Math.min(1, this.t / 6, (this.len - this.t) / 10);
    ctx.globalAlpha = Math.max(0, a);

    ctx.font = `bold 30px ${FONT}`;
    const w = Math.max(ctx.measureText(full).width, 90) + 44;
    const h = 74;
    const top = Math.max(BAR_H * this.bars + 10, head.y - 22 - h);
    const tipY = Math.max(top + h + 6, head.y - 14);
    const cx = Math.min(VIEW_W - w / 2 - 14, Math.max(w / 2 + 14, head.x + (f.facing === 1 ? 30 : -30)));
    const x = cx - w / 2;
    // 一点弹出的感觉
    const pop = 1 + 0.12 * Math.max(0, 1 - this.t / 8);
    ctx.save();
    ctx.translate(cx, top + h);
    ctx.scale(pop, pop);
    ctx.translate(-cx, -(top + h));
    ctx.beginPath();
    ctx.roundRect(x, top, w, h, 18);
    // 尾巴指向头顶
    const tx = Math.min(x + w - 30, Math.max(x + 30, head.x));
    ctx.moveTo(tx - 14, top + h - 2);
    ctx.lineTo(head.x, tipY);
    ctx.lineTo(tx + 14, top + h - 2);
    ctx.fillStyle = '#fffdf6';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fill();
    // 名字条
    ctx.font = `bold 15px ${FONT}`;
    const name = this.o.names[st.who];
    const nw = ctx.measureText(name).width + 18;
    ctx.fillStyle = st.who === 'boss' ? '#b3261e' : '#1f5fbf';
    ctx.beginPath();
    ctx.roundRect(x + 16, top - 13, nw, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(name, x + 25, top + 5);
    ctx.font = `bold 30px ${FONT}`;
    ctx.fillStyle = '#141414';
    ctx.fillText(text, x + 22, top + 50);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- 乱入横幅

  private drawCutIn(ctx: CanvasRenderingContext2D, st: Extract<CutStep, { do: 'cutIn' }>): void {
    const t = this.t;
    const len = this.len;
    const inP = ease(clamp01(t / 12));
    const outP = clamp01((t - (len - 16)) / 16);
    // 压暗
    ctx.fillStyle = `rgba(8,4,10,${0.6 * Math.min(inP, 1 - outP)})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // 斜横幅：从右边砸进来，结束时往左边抽走
    const slide = (1 - inP) * VIEW_W - outP * VIEW_W * 1.2;
    const y0 = 210;
    const y1 = 520;
    const skew = 120;
    ctx.save();
    ctx.translate(slide, 0);
    ctx.beginPath();
    ctx.moveTo(-skew, y0 + 30);
    ctx.lineTo(VIEW_W + skew, y0 - 30);
    ctx.lineTo(VIEW_W + skew, y1 - 30);
    ctx.lineTo(-skew, y1 + 30);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#2a0606');
    g.addColorStop(0.5, '#120204');
    g.addColorStop(1, '#2a0606');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // 速度线
    ctx.strokeStyle = 'rgba(255,80,60,0.16)';
    ctx.lineWidth = 3;
    const span = VIEW_W + 400;
    for (let k = 0; k < 26; k++) {
      const yy = y0 - 30 + ((k * 53) % (y1 - y0 + 60));
      const xx = ((((k * 211 - t * 38) % span) + span) % span) - 200;
      ctx.beginPath();
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx + 260, yy - 6);
      ctx.stroke();
    }
    // 立绘：在右边，比横幅晚一点进来
    const por = this.o.portraits?.[st.who];
    if (por) {
      const pp = ease(clamp01((t - 4) / 12));
      const ph = 420;
      const pw = (por.width / por.height) * ph;
      ctx.globalAlpha = pp;
      const px = VIEW_W - pw - 40 + (1 - pp) * 160;
      ctx.drawImage(por, px, y1 + 30 - ph, pw, ph);
      // 立绘左边缘融进横幅
      const fade = ctx.createLinearGradient(px, 0, px + pw * 0.45, 0);
      fade.addColorStop(0, '#120204');
      fade.addColorStop(1, 'rgba(18,2,4,0)');
      ctx.fillStyle = fade;
      ctx.fillRect(px - 1, y1 + 30 - ph, pw * 0.45 + 1, ph);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // 上下两道红边
    ctx.strokeStyle = '#ff3b2f';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-skew, y0 + 30);
    ctx.lineTo(VIEW_W + skew, y0 - 30);
    ctx.moveTo(-skew, y1 + 30);
    ctx.lineTo(VIEW_W + skew, y1 - 30);
    ctx.stroke();

    // 「强敌乱入」：一闪一闪
    ctx.textAlign = 'left';
    if (st.tag && (t > 40 || t % 8 < 5)) {
      ctx.font = `bold 26px ${FONT}`;
      ctx.fillStyle = '#ff4a3a';
      ctx.fillText(`⚠ ${lineText(st.tag)} ⚠`, 120, y0 + 46);
    }
    // 名字
    ctx.font = `bold 44px ${FONT}`;
    ctx.fillStyle = '#f4efe2';
    ctx.fillText(this.o.names[st.who], 120, y0 + 108);
    // 台词：砸下来（从大到原样）
    const hit = clamp01((t - 16) / 8);
    if (t >= 16) {
      const sc = 1 + 0.7 * (1 - ease(hit));
      ctx.save();
      ctx.translate(120, y0 + 220);
      ctx.scale(sc, sc);
      ctx.font = `bold 64px ${FONT}`;
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#000';
      ctx.strokeText(lineText(st.text), 0, 0);
      ctx.fillStyle = '#ffd166';
      ctx.fillText(lineText(st.text), 0, 0);
      ctx.restore();
    }
    ctx.restore();
    // 刚插进来那一下白闪
    if (t < 8) {
      ctx.fillStyle = `rgba(255,255,255,${0.85 * (1 - t / 8)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  // ---------------------------------------------------------------- 大字

  private drawTitle(ctx: CanvasRenderingContext2D, st: Extract<CutStep, { do: 'title' }>): void {
    const a = Math.min(1, this.t / 30);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    const y = VIEW_H / 2 - 10;
    const sc = 1 + 0.15 * (1 - ease(Math.min(1, this.t / 30)));
    ctx.save();
    ctx.translate(VIEW_W / 2, y);
    ctx.scale(sc, sc);
    ctx.font = `bold 96px ${FONT}`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(lineText(st.text), 0, 0);
    const g = ctx.createLinearGradient(0, -80, 0, 10);
    g.addColorStop(0, '#fff3c4');
    g.addColorStop(1, '#ffb21f');
    ctx.fillStyle = g;
    ctx.fillText(lineText(st.text), 0, 0);
    ctx.restore();
    if (st.sub) {
      ctx.globalAlpha = Math.min(1, Math.max(0, (this.t - 25) / 30));
      ctx.font = `24px ${FONT}`;
      ctx.fillStyle = '#f4efe2';
      ctx.fillText(lineText(st.sub), VIEW_W / 2, y + 56);
    }
    ctx.globalAlpha = 1;
  }
}
