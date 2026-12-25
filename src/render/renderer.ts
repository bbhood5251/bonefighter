import { CHAR } from '../data/character';
import { movePhase } from '../data/moves';
import type { EquipViews, Mood } from '../equipment/types';
import { SUB } from '../logic/fixed';
import { moveOf, scaleBox, type FighterBuild } from '../logic/build';
import {
  INTRO_FRAMES,
  STAGE_WIDTH,
  activeHitboxes,
  hurtboxes,
  projectileBox,
  worldBox,
  type WorldBox,
  fullyCharged,
  projMove,
  AUTO,
  AUTO_SKILLS,
  radarBroken,
  radarPeriod,
  venting,
  ARMOR_BREAK_DMG,
  ARMOR_BREAK_STUN,
} from '../logic/sim';
import type { Decoy, Fighter, GameState, Projectile } from '../logic/types';
import type { SpectatorView } from '../ai/spectator';
import { WHIP_REACH, clipMeta, strikeLimb } from './animations';
import { animate, grabCarry, holdThrust, moveAnim, wingFlap } from './animator';
import { poseFighter } from './fighterPose';
import { handShapes } from './shapes';
import type { Fx } from './fx';
import { Falls } from './falls';
import { FINISH, type FinishShow } from './finish';
import { GEAR_SLOTS } from '../logic/gear';
import { SLOT_SHORT, hashText, seeded, slotHeight, wearFrom, wearRises, type WearMap } from './wear';
import { LIMB_CHAINS, limbTip } from './ik';
import { STREAK_MIN_STEP, STREAK_POINTS, rimLevel, streakLive, type StreakPoint } from './light';
import { PALETTES, gearFit, type Palette } from './rig';
import { drawFighter, prepareFighter } from './fighterView';
import { installFighter3d } from './rig3d';
import { Stage, stageById } from './stage';
import type { Stance } from './stances';
import { victoryClip } from './victory';
import type { BodyShape } from '../data/bodies';
import { tr } from '../i18n/lang';
import type { CinemaView } from '../story/director';

export const VIEW_W = STAGE_WIDTH;
export const VIEW_H = 720;
export const GROUND_Y = 640;
const FONT = '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif';

/** 画面用的外观：装备贴图 + 站姿。站姿对数值的影响已经算在 builds 里，这里只管怎么画 */
export interface FighterLook extends EquipViews {
  stance: Stance;
  /** 胜利动作的 id（render/victory.ts），不写 = 默认的举拳 */
  victory?: string;
  /** 体型的身体画法（data/bodies.ts 的 shape），不写 = 标准体型 */
  body?: BodyShape;
  /** 配色（render/colors.ts 的 paletteFor），不写 = 这一侧默认的 */
  palette?: Palette;
}

export interface UiState {
  debug: boolean;
  paused: boolean;
  p1Label: string;
  p2Label: string;
  /** 联机状态（左下角），warn 为红色警告横幅 */
  net?: { lines: string[]; warn?: string };
  /** 临时提示（画面中下方） */
  notice?: string;
  /** 剧情演出中（story/director.ts）：藏起血条和回合字样，镜头 / 远处的人按演出来 */
  cinema?: CinemaView;
  /** 观战者技能（ai/spectator.ts）：两边各四个槽的冷却，和各自的按键提示。血条下面画一排 */
  spectator?: { sides: [SpectatorView, SpectatorView]; keys: [string[], string[]] };
}

/** 躺在地上时，地面以下还画这么多像素（身体的描边、影子那一圈） */
const LYING_SINK = 3;

/** 发光（霸体/当身）用的离屏图层：以脚底为原点、够装下整个角色（含武器、翅膀、倒地） */
const GLOW_W = 520;
const GLOW_H = 440;
const GLOW_FOOT = 60;

/** 镜头：两人靠近时拉近，最远也能把两人都框住 */
const ZOOM_MAX = 1.45;
/** 两人距离之外再留的宽度（够放下两个角色的身体和出拳） */
const FRAME_PAD = 560;
/** 每帧向目标靠近的比例 */
const CAM_EASE = 0.1;
/** 角色头顶离脚底的大约高度，用来判断跳起时要不要把镜头往上抬 */
const HEAD = 250;

/** 翻面过场的帧数，以及哪些状态下才播（出招、受击、倒地时照旧瞬间翻面） */
const TURN_FRAMES = CHAR.turnFrames;
/** 只为了问「现在播的是哪个片段」，走路的倍率用不上 */
const NO_RATES = { fwd: 1, back: 1, run: 1, backdash: 1 };
const TURN_STATES: ReadonlySet<Fighter['state']> = new Set(['idle', 'walkF', 'walkB', 'crouch', 'land']);

interface Camera {
  x: number;
  z: number;
  /** 镜头上抬的世界像素 */
  lift: number;
}

function shadeHex(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * f);
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function hexAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export class Renderer {
  protected ctx: CanvasRenderingContext2D;
  private dpr: number;
  private glow: CanvasRenderingContext2D | null = null;
  private stage: Stage;
  private cam: Camera | null;
  /** 翻面过场用：每个角色上次看到的朝向、翻面发生在哪一帧 */
  private turns: { facing: number; start: number }[] = [];
  /** 每个角色最近一次播「转身」片段（ClipMeta.turned）是哪一帧 */
  private turnedAt: number[] = [];
  /** 每个角色身上的「风」（软的部件往哪飘）：跟着移动走、带回弹。纯表现 */
  private winds: { x: number; y: number; vx: number; vy: number; px: number; py: number; frame: number }[] = [];
  /** 每个角色出招那只手 / 脚（或剑尖）最近几帧划过的位置：画成一道光弧。纯表现 */
  /** 被打飞、倒地、KO 的人按半物理画（render/falls.ts）。null = 照旧用固定姿势 */
  protected falls: Falls | null = new Falls();
  private streaks: { pts: StreakPoint[]; frame: number }[] = [];
  /** 每个角色各部位的装备挨了多少打（部位破坏，纯表现） */
  private wears: { map: WearMap; frame: number }[] = [];
  /** 装备坏的那一下崩出来的碎片 */
  private debris: { x: number; y: number; vx: number; vy: number; rot: number; vr: number; size: number; life: number; color: string }[] = [];
  private debrisFrame = -1;

  /** camera=false：固定看整个舞台（招式编辑器按舞台坐标裁剪预览，需要这样） */
  constructor(canvas: HTMLCanvasElement, opts: { camera?: boolean } = {}) {
    // 3D 人物画法：只登记一个占位，遇到整套都有模型的角色才去下载（render/rig3d）
    installFighter3d();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    canvas.width = VIEW_W * dpr;
    canvas.height = VIEW_H * dpr;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    this.cam = opts.camera === false ? null : { x: VIEW_W / 2, z: 1, lift: 0 };
    // 镜头会把背景放大，烘焙得更细一些免得糊
    this.stage = new Stage(VIEW_W, VIEW_H, GROUND_Y, this.cam ? Math.min(dpr * 1.4, 2.6) : dpr);
  }

  /** 跟随两名角色：中点居中，距离越近拉得越近；跳得高时往上抬，镜头不出舞台 */
  private updateCamera(s: GameState, cinema?: CinemaView): void {
    const cam = this.cam;
    if (!cam) return;
    const [a, b] = s.fighters;
    let ax = a.x / SUB;
    let bx = b.x / SUB;
    // 演出的镜头：对准一个人拉近（两个点都放在他身上）
    if (cinema?.cam) ax = bx = cinema.cam.x;
    // 演出里走向远方的人不算进镜头
    else if (cinema?.depth?.[0]) ax = bx;
    else if (cinema?.depth?.[1]) bx = ax;
    let zt = cinema?.cam ? cinema.cam.zoom : Math.min(ZOOM_MAX, Math.max(1, VIEW_W / (Math.abs(ax - bx) + FRAME_PAD)));
    // 超级破坏的定格特写：对准打中的地方再推近一些，推得比平时快
    const focus = cinema ? 0 : (this.show?.focus ?? 0);
    if (focus > 0) {
      zt *= 1 + (FINISH.zoom - 1) * focus;
      ax += (this.show!.x - ax) * focus;
      bx += (this.show!.x - bx) * focus;
    }
    cam.z += (zt - cam.z) * (focus > 0 ? 0.3 : CAM_EASE);
    const half = VIEW_W / 2 / cam.z;
    const xt = Math.min(VIEW_W - half, Math.max(half, (ax + bx) / 2));
    cam.x += (xt - cam.x) * CAM_EASE * 1.5;
    cam.x = Math.min(VIEW_W - half, Math.max(half, cam.x));
    // 画面顶端对应的世界 y；最高的头顶要留 30 像素
    const top = GROUND_Y - GROUND_Y / cam.z;
    const head = GROUND_Y - Math.max(a.y, b.y) / SUB - HEAD;
    const lt = Math.min(Math.max(0, top - (head - 30)), top);
    cam.lift += (lt - cam.lift) * CAM_EASE * 2;
  }

  /** 世界坐标 → 屏幕坐标（按当前镜头，不含震屏）。z = 镜头缩放 */
  toScreen(x: number, y: number): { x: number; y: number; z: number } {
    const cam = this.cam;
    if (!cam) return { x, y, z: 1 };
    return { x: VIEW_W / 2 + (x - cam.x) * cam.z, y: GROUND_Y + (y - (GROUND_Y - cam.lift)) * cam.z, z: cam.z };
  }

  private applyCamera(): void {
    const cam = this.cam;
    if (!cam) return;
    const ctx = this.ctx;
    ctx.translate(VIEW_W / 2, GROUND_Y);
    ctx.scale(cam.z, cam.z);
    ctx.translate(-cam.x, -(GROUND_Y - cam.lift));
  }

  private lastLooks?: readonly [FighterLook, FighterLook];

  /** 正在演的超级破坏（render/finish.ts） */
  private show: FinishShow | null = null;

  draw(s: GameState, fx: Fx, ui: UiState, looks: readonly [FighterLook, FighterLook]): void {
    if (this.lastLooks !== looks) {
      // 换了人 / 换了装：提前告诉 3D 画法要用哪些模型（平时的一身，和武器拿在手上的那一身）
      for (const l of looks) for (const v of [l.equip, l.wield.hand_R, l.wield.hand_L, ...Object.values(l.forms ?? {}).map((x) => x.hand_R)]) prepareFighter(v, { body: l.body });
    }
    this.lastLooks = looks;
    // 超级破坏：定格和慢动作期间画的是存下来的、稍早一点的状态
    const show = fx.finish && !fx.finish.over ? fx.finish : null;
    this.show = show;
    if (show) s = show.view(s);
    const ctx = this.ctx;
    ctx.save();
    const sx = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;
    const sy = fx.shake ? (Math.random() - 0.5) * fx.shake : 0;
    ctx.translate(sx, sy);
    this.updateCamera(s, ui.cinema);
    this.applyCamera();

    this.drawStage();
    // 超必杀定格：场景压暗，只留角色亮着
    if (s.freeze > 0) {
      const k = Math.min(1, s.freeze / 8);
      ctx.fillStyle = `rgba(6,2,14,${0.62 * k})`;
      ctx.fillRect(-200, -200, VIEW_W + 400, VIEW_H + 400);
    }
    show?.drawDim(ctx, VIEW_W, VIEW_H);
    const depth = ui.cinema?.depth;
    s.fighters.forEach((f, i) => depth?.[i] || this.drawShadow(f, s.builds[i]));
    // 正在出招的一方画在上层；演出里走向远方的人画在最下面
    const order = (depth?.[1] ? [1, 0] : depth?.[0] ? [0, 1] : s.fighters[0].move && !s.fighters[1].move ? [1, 0] : [0, 1]);
    for (const i of order) {
      const f = s.fighters[i];
      const far = depth?.[i];
      if (far) {
        // 绕脚底缩小、往地平线抬、变淡
        const fx0 = f.x / SUB;
        ctx.save();
        ctx.globalAlpha = far.alpha;
        ctx.translate(fx0, GROUND_Y - far.lift);
        ctx.scale(far.k, far.k);
        ctx.translate(-fx0, -GROUND_Y);
        this.drawShadow(f, s.builds[i]);
        this.drawFighter(s, f, i, looks[i], false);
        ctx.restore();
        continue;
      }
      // 超必杀出招期间全身发光（和霸体同一套发光）
      // 蓄力招蓄满之后也一样发光（提醒对手：这一下防不住）
      const sup = !!f.move && f.state === 'attack' && (!!moveOf(s.builds[i], f.move.id).super || fullyCharged(f, moveOf(s.builds[i], f.move.id)));
      // 瞬身消失的那几帧不画人
      const van = f.move && f.state === 'attack' ? moveOf(s.builds[i], f.move.id).vanish : undefined;
      // 誓言觉醒：变身期间一直发更厚的金光（最后 2 秒一闪一闪）
      const awake = (f.awaken ?? 0) > 0 && ((f.awaken ?? 0) > 120 || s.frame % 8 < 5);
      // 限时霸体（机甲的超载霸体）：期间一直发霸体的光，最后 1 秒一闪一闪
      const iron = (f.ironBody ?? 0) > 0 && ((f.ironBody ?? 0) > 60 || s.frame % 8 < 5);
      if (!van || f.move!.frame < van[0] || f.move!.frame >= van[1]) this.drawFighter(s, f, i, looks[i], fx.armorFlash[i] > 0 || sup || awake || iron, awake);
      if (f.move && f.state === 'attack' && moveOf(s.builds[i], f.move.id).beam) this.drawBeam(s, f, i as 0 | 1);
      if ((f.shield ?? 0) > 0) this.drawShield(s, f);
      if (s.builds[i].passives.includes('mech_armor') && f.state !== 'ko') this.drawArmorGauge(s, f, i as 0 | 1);
      if (s.builds[i].passives.includes('mech_armor') && f.move && f.state === 'attack') this.drawWindup(s, f, i as 0 | 1);
      if ((f.magnet ?? 0) > 0) this.drawMagnet(s, f, i as 0 | 1);
      if ((f.overload ?? 0) > 0) this.drawOverload(s, f);
      if ((f.awaken ?? 0) > 0 && f.zap) this.drawThunder(s, f);
    }
    for (const d of s.decoys ?? []) this.drawDecoy(s, d, looks[d.owner]);
    this.drawDebris(s);
    show?.drawWorld(ctx, GROUND_Y);
    for (const p of s.projectiles) this.drawProjectile(s, p);
    if (ui.debug) {
      s.fighters.forEach((f, i) => this.drawBoxes(f, s.builds[i]));
      for (const p of s.projectiles) this.drawBox(projectileBox(s, p), 'rgba(255,60,60,0.3)', 'rgba(255,60,60,1)');
    }
    this.drawParticles(fx);
    ctx.restore();

    if (!ui.cinema) {
      this.drawHud(s, fx, ui);
      this.drawSuperBanner(s, fx);
      this.drawAnnouncer(s);
      show?.drawScreen(ctx, VIEW_W, VIEW_H);
    }
    if (ui.debug) this.drawDebugPanel(s);
    if (ui.paused) this.banner(tr('暂停 — 按 4 单步，按 3 继续', 'Paused — 4 to step a frame, 3 to resume'), 690, 18, '#ffd166');
    if (ui.net) this.drawNet(ui.net);
    if (ui.notice) this.banner(ui.notice, 600, 20, '#ffd166');
  }

  private drawNet(net: NonNullable<UiState['net']>): void {
    const ctx = this.ctx;
    ctx.font = `12px Consolas, ${FONT}`;
    const w = Math.max(...net.lines.map((l) => ctx.measureText(l).width)) + 16;
    const h = net.lines.length * 16 + 8;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(10, VIEW_H - h - 10, w, h);
    ctx.fillStyle = '#9ecbff';
    ctx.textAlign = 'left';
    net.lines.forEach((l, i) => ctx.fillText(l, 18, VIEW_H - h - 10 + 18 + i * 16));
    if (net.warn) {
      ctx.fillStyle = 'rgba(160,20,20,0.85)';
      ctx.fillRect(0, 96, VIEW_W, 30);
      this.banner(net.warn, 117, 17, '#fff');
    }
  }

  // ---------------------------------------------------------------- 场景

  /** 换舞台主题（render/stage.ts 的 STAGES）。纯表现 */
  setStage(id: string): void {
    this.stage.setTheme(stageById(id));
  }

  /** 横板过关：图层舞台 / 3D 舞台跟着卷（画不了返回 false） */
  protected drawStageScrolling(scroll: number, ground: number): boolean {
    return this.stage.drawScrolling(this.ctx, performance.now(), scroll, ground);
  }

  protected drawStage(): void {
    this.stage.draw(this.ctx, performance.now(), this.cam ?? undefined);
  }

  protected drawShadow(f: Fighter, build: FighterBuild): void {
    const ctx = this.ctx;
    const h = f.y / SUB;
    const k = Math.max(0.35, 1 - h / 260);
    // 影子跟着体格走：宽度按推挤盒，厚度按大小
    const w = build.pushHalf / CHAR.pushHalfWidth;
    ctx.fillStyle = `rgba(0,0,0,${0.35 * k})`;
    ctx.beginPath();
    ctx.ellipse(f.x / SUB, GROUND_Y + 3, 42 * k * w, (8 * k * build.sizePct) / 100, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------------------------------------------------------------- 角色

  protected drawFighter(s: GameState, f: Fighter, idx: number, look: FighterLook, armorGlow: boolean, awake = false): void {
    const ctx = this.ctx;
    // 赢了这一回合、站稳之后摆胜利动作（纯表现：只看回合阶段和赢家是谁）
    const won = (s.phase === 'roundEnd' || s.phase === 'matchEnd') && s.winner === idx && f.state === 'idle';
    const pose = won ? { clip: victoryClip(look.victory), frame: Math.min(f.stateFrame, s.phaseFrame) } : undefined;
    const other = s.fighters[1 - idx];
    const carry = grabCarry(other, f, s.builds[1 - idx], this.lastLooks?.[1 - idx]?.stance.clips);
    // 被举着（包括刚投出去还在顿帧的那几帧）：一直是被抓住的姿势
    const held = carry && f.state !== 'thrown' ? { clip: 'thrown', frame: 8 } : undefined;
    let { sk, px, py, yaw } = poseFighter(f, s.builds[idx], look.stance, pose ?? held);
    // 受击方顿帧时抖动
    const stunned = f.state === 'hitstun' || f.state === 'blockstun' || f.state === 'airHit' || f.state === 'ko';
    const jitter = f.hitstop > 0 && stunned ? (s.frame % 2 ? 3 : -3) : 0;

    let x = f.x / SUB + jitter;
    let y = GROUND_Y - f.y / SUB;
    // 被投技抓着：按投方那一招的 carry 画在被举着的位置上
    // 体格的大小：整个人绕脚底等比缩放（判定框在逻辑层按同样的比例算，见 logic/build.ts 的 frameGeometry）
    // 用外观里的体型（配装面板里改体格时马上看得到），没有就用构成里的
    const size = look.body?.scale ?? s.builds[idx].sizePct / 100;
    if (carry) {
      // 举在多高多远是投方那一招定的，跟着投方的大小走
      const os = this.lastLooks?.[1 - idx]?.body?.scale ?? s.builds[1 - idx].sizePct / 100;
      x = other.x / SUB + other.facing * carry.x * os;
      y = GROUND_Y - other.y / SUB - carry.y * os;
    }
    const fall = this.falls?.view(s, idx as 0 | 1, { sk, px, py, yaw, x: carry ? x : f.x / SUB, y: GROUND_Y - y, rot: carry?.rot ?? 0, size }, !!carry);
    if (fall) ({ sk, px, py, yaw } = fall);
    const show = this.show;
    const worn = equipFor(f, s.builds[idx], look);
    // 超级破坏：定格一结束，被打那一段的部件从身上摘下来飞出去，之后身上就不画它们了
    if (show?.wantsBurst(idx) && !carry) {
      show.burstFrom(worn, sk, { x, y, px, py, size, facing: f.facing }, (slot) => gearFit(slot, look.body), other.x <= f.x ? 1 : -1, GROUND_Y);
    }
    const equip = show ? show.strip(idx, worn) : worn;
    const mood = moodOf(f, won);
    // 手的造型：拿着武器的那只手握持，掌法、挨打、倒地、胜利时张开，其余握拳
    const shapes = handShapes({ mood, moveId: f.move?.id, wieldHand: wieldHandOf(f, s.builds[idx], look), stanceHands: look.stance.hands });
    const wind = this.windOf(s, f, idx);
    // 喷射跳：刚点火时火焰最长，之后上升途中保持小火，开始下落就熄火
    const jet = f.state === 'air' && f.airJumped && s.builds[idx].passives.includes('jet_jump');
    const thrust = jet ? (f.jetDash ? 1 : Math.max(f.vy > 0 ? 0.3 : 0, 1 - f.stateFrame / 18)) : holdThrust(f, s.builds[idx]);
    const flap = wingFlap(f, s.builds[idx]);
    this.drawTrail(s, f, idx, look, x, y, size);
    const pal = look.palette ?? PALETTES[idx];
    // 属性色描边：平时淡淡一圈，判定生效的那几帧、能量攒满时亮起来
    const rim = rimLevel(f, s.builds[idx], s.frame);
    const wear = show ? show.wear(idx, this.wearOf(s, f, idx, look)) : this.wearOf(s, f, idx, look);
    this.trackStreak(s, f, idx, look, carry ? null : { sk, px, py, x, y, size });
    if (armorGlow) {
      // 发光：先把角色画到离屏图层，再带阴影贴一次。不能用 ctx.filter——它对每个肢体、每件装备都单独模糊一遍，
      // 一帧几十次，霸体期间会卡一秒左右
      const g = this.glowLayer();
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, GLOW_W, GLOW_H);
      g.translate(GLOW_W / 2, GLOW_H - GLOW_FOOT);
      g.scale(f.facing * size, size);
      g.translate(px, -py);
      drawFighter(g, sk, pal, equip, { thrust, yaw, body: look.body, mood, wind, rim, tick: s.frame, wear, flap, shapes });
      ctx.save();
      // 雷附（带雷的变身）：光是蓝白的
      const zap = awake && !!f.zap;
      ctx.shadowColor = zap ? '#5fc8ff' : '#ffc21a';
      ctx.shadowBlur = 14;
      if (awake) {
        // 变身：先贴两层大范围的金光（一层脉动），再照常贴一次，描边厚得多
        ctx.shadowColor = zap ? '#6fd0ff' : '#ffd24a';
        ctx.shadowBlur = 30 + Math.sin(s.frame * 0.25) * 6;
        ctx.drawImage(g.canvas, x - GLOW_W / 2, y - (GLOW_H - GLOW_FOOT), GLOW_W, GLOW_H);
        ctx.shadowBlur = 20;
        ctx.drawImage(g.canvas, x - GLOW_W / 2, y - (GLOW_H - GLOW_FOOT), GLOW_W, GLOW_H);
        ctx.shadowColor = zap ? '#e6f8ff' : '#fff2b0';
        ctx.shadowBlur = 10;
      }
      ctx.drawImage(g.canvas, x - GLOW_W / 2, y - (GLOW_H - GLOW_FOOT), GLOW_W, GLOW_H);
      ctx.restore();
      this.drawStreak(idx, pal.neon);
      return;
    }
    const turn = this.turnFlip(s, f, idx);
    ctx.save();
    // 躺在地上：压在身下的背包、翅膀、剑会画到地面以下，把地面以下的裁掉（不然像是被背包垫起来、陷进地里）
    if (!carry && (f.state === 'knockdown' || (f.state === 'ko' && f.y === 0 && f.vy === 0))) {
      ctx.beginPath();
      ctx.rect(x - 400, GROUND_Y - 600, 800, 600 + LYING_SINK);
      ctx.clip();
    }
    ctx.translate(x, y - turn.hop);
    ctx.scale(f.facing * turn.flip * size, size);
    ctx.translate(px, -py);
    if (carry) ctx.rotate((carry.rot * Math.PI) / 180);
    drawFighter(ctx, sk, pal, equip, { thrust, yaw: yaw + (90 - yaw) * turn.k, body: look.body, mood, wind, rim, tick: s.frame, wear, flap, shapes });
    ctx.restore();
    this.drawStreak(idx, pal.neon);
    if (!carry) this.drawWhipWind(s, f, idx, look, { sk, px, py, x, y, size });
    this.drawMoonCut(s, f, idx, look, carry ? null : { sk, px, py, x, y, size });
  }

  /**
   * 月牙手刀（片段标了 moonCut 的招，通臂劈）：每个模拟帧记下手尖和肩膀的位置，把手尖划过的弧线和往肩膀收进去的
   * 内弧围成一弯月牙（中间宽、两头尖），判定结束后 6 帧淡掉。只在画面上，不影响判定
   */
  private moonCuts: { pts: { x: number; y: number; cx: number; cy: number }[]; frame: number; move?: string }[] = [];
  private drawMoonCut(
    s: GameState, f: Fighter, idx: number, look: FighterLook,
    at: { sk: ReturnType<typeof poseFighter>['sk']; px: number; py: number; x: number; y: number; size: number } | null,
  ): void {
    const mc = (this.moonCuts[idx] ??= { pts: [], frame: -1 });
    const m = f.state === 'attack' && f.move ? moveOf(s.builds[idx], f.move.id) : null;
    const limb = m && f.move ? clipMeta(moveAnim(m, f.move.frame, look.stance.clips).clip).moonCut : undefined;
    if (!at || !m || !f.move || !limb) {
      mc.pts.length = 0;
      return;
    }
    const fr = f.move.frame;
    const first = m.startup - 1;
    const end = first + m.active;
    if (mc.move !== f.move.id || fr < first - 1) {
      mc.pts.length = 0;
      mc.move = f.move.id;
    }
    if (fr > end + 6) return;
    if (s.frame !== mc.frame && fr >= first - 1 && fr < end && f.hitstop === 0) {
      mc.frame = s.frame;
      const tip = limbTip(at.sk, limb);
      const sh = at.sk[LIMB_CHAINS[limb].upper];
      const toScreen = (px: number, py: number) => ({ x: at.x + f.facing * at.size * (at.px + px), y: at.y + at.size * (py - at.py) });
      const t = toScreen(tip.x, tip.y);
      const c = toScreen(sh.x, sh.y);
      mc.pts.push({ x: t.x, y: t.y, cx: c.x, cy: c.y });
    }
    const pts = mc.pts;
    if (pts.length < 3) return;
    const fade = fr < end ? 1 : 1 - (fr - end) / 7;
    // 外弧往外多甩一点，内弧往肩膀收：中间收得最多（月牙最宽），两头不收（尖）
    const outer = pts.map((p) => ({ x: p.cx + (p.x - p.cx) * 1.25, y: p.cy + (p.y - p.cy) * 1.25 }));
    const inner = pts.map((p, i) => {
      const k = 1.25 - 0.55 * Math.sin((Math.PI * i) / (pts.length - 1));
      return { x: p.cx + (p.x - p.cx) * k, y: p.cy + (p.y - p.cy) * k };
    });
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(outer[0].x, outer[0].y);
      for (let i = 1; i < outer.length; i++) ctx.lineTo(outer[i].x, outer[i].y);
      for (let i = inner.length - 1; i >= 0; i--) ctx.lineTo(inner[i].x, inner[i].y);
      ctx.closePath();
    };
    path();
    ctx.fillStyle = `rgba(120,200,255,${0.35 * fade})`;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(150,215,255,${0.45 * fade})`;
    ctx.lineWidth = 6;
    ctx.stroke();
    // 外沿一道细亮刃
    ctx.beginPath();
    ctx.moveTo(outer[0].x, outer[0].y);
    for (let i = 1; i < outer.length; i++) ctx.lineTo(outer[i].x, outer[i].y);
    ctx.strokeStyle = `rgba(245,252,255,${0.95 * fade})`;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * 鞭风（片段标了 whipWind 的招，连鞭）：判定生效的几帧，在出招的手前面甩出一道竖着的月牙风刃，
   * 往前多伸 WHIP_REACH 像素（和判定框比手多够到的那一截一样），一帧比一帧淡
   */
  private drawWhipWind(
    s: GameState, f: Fighter, idx: number, look: FighterLook,
    at: { sk: ReturnType<typeof poseFighter>['sk']; px: number; py: number; x: number; y: number; size: number },
  ): void {
    if (f.state !== 'attack' || !f.move) return;
    const m = moveOf(s.builds[idx], f.move.id);
    const a = moveAnim(m, f.move.frame, look.stance.clips);
    const meta = clipMeta(a.clip);
    const limb = strikeLimb(meta, a.frame);
    if (!meta.whipWind || !limb) return;
    // 多段招：每一段生效的前 4 帧各甩一道
    const first = m.startup - 1;
    const gap = m.multi?.gap ?? m.active;
    const k = (f.move.frame - first) % gap;
    if (f.move.frame < first || f.move.frame >= first + m.active || k > 3) return;
    const tip = limbTip(at.sk, limb);
    const ang = (at.sk[LIMB_CHAINS[limb].end].angle * Math.PI) / 180;
    const hx = at.x + f.facing * at.size * (at.px + tip.x + Math.cos(ang) * WHIP_REACH * 0.5);
    const hy = at.y + at.size * (tip.y + Math.sin(ang) * WHIP_REACH * 0.5 - at.py);
    const dir = f.facing;
    const r = 26 * at.size;
    const fade = 1 - k / 4;
    const hue = idx === 0 ? [255, 120, 40] : [80, 170, 255];
    const ctx = this.ctx;
    ctx.save();
    for (let n = 2; n >= 0; n--) {
      const cx = hx + dir * (k * 5 - n * 9);
      ctx.fillStyle = n === 0 ? `rgba(245,252,255,${0.95 * fade})` : `rgba(${hue[0]},${hue[1]},${hue[2]},${(0.4 - n * 0.12) * fade})`;
      ctx.beginPath();
      ctx.moveTo(cx, hy - r);
      ctx.quadraticCurveTo(cx + dir * r * 0.95, hy, cx, hy + r);
      ctx.quadraticCurveTo(cx + dir * r * 0.3, hy, cx, hy - r);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 替身 / 分身：没变树枝时照主人的样子画（替身在空中翻筋斗，分身走路或乱拳，半透明）；
   * 变成树枝后画一截树枝落在地上，刚变的时候冒一团烟，被打中炸开的再加一圈火光
   */
  private drawDecoy(s: GameState, d: Decoy, look: FighterLook): void {
    const ctx = this.ctx;
    const x = d.x / SUB;
    const y = GROUND_Y - d.y / SUB;
    if (d.log !== undefined) {
      const age = 40 - d.log;
      const fade = Math.min(1, d.log / 12);
      // 树枝：从变的那个高度掉到地上
      const ly = Math.min(GROUND_Y - 6, y - 60 + age * age * 0.6);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(x, ly);
      ctx.rotate((d.facing * Math.min(age, 14) * 6 * Math.PI) / 180);
      ctx.fillStyle = '#7a5230';
      ctx.strokeStyle = '#3b2614';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-26, -5, 52, 10, 5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(8, -4);
      ctx.lineTo(18, -16);
      ctx.moveTo(-12, 4);
      ctx.lineTo(-20, 14);
      ctx.stroke();
      ctx.fillStyle = '#4f8a3a';
      ctx.beginPath();
      ctx.ellipse(19, -17, 5, 3, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (age < 14) {
        // 一团烟
        ctx.save();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + d.t * 0.1;
          const r = 10 + age * 3;
          ctx.fillStyle = `rgba(220,220,225,${0.5 * (1 - age / 14)})`;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * r, y - 70 + Math.sin(a) * r * 0.7, 18 - age, 0, Math.PI * 2);
          ctx.fill();
        }
        if (d.blast) {
          const r = 20 + age * 8;
          const g = ctx.createRadialGradient(x, y - 70, 4, x, y - 70, r);
          g.addColorStop(0, `rgba(255,250,220,${1 - age / 14})`);
          g.addColorStop(0.4, `rgba(255,150,40,${0.8 * (1 - age / 14)})`);
          g.addColorStop(1, 'rgba(255,60,20,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y - 70, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      return;
    }
    const owner = s.fighters[d.owner];
    const b = s.builds[d.owner];
    // 照主人的样子摆一个假的角色：替身在空中，分身乱拳（借爆裂拳两手轮流打的那几帧）或者走路
    const fake: Fighter = {
      ...owner, x: d.x, y: d.y, facing: d.facing, vx: d.vx, vy: d.vy, hitstop: 0, airJumped: false, airActionUsed: false,
      state: d.kind === 'sub' ? 'air' : d.punching ? 'attack' : 'walkF',
      stateFrame: d.t,
      move: d.kind === 'clone' && d.punching ? { id: 'su_burst', frame: 5 + (d.t % 8), contact: false, hit: false, armored: false } : null,
    };
    const { sk, px, py, yaw } = poseFighter(fake, b, look.stance);
    const size = look.body?.scale ?? b.sizePct / 100;
    ctx.save();
    if (d.kind === 'clone') ctx.globalAlpha = 0.72;
    ctx.translate(x, y);
    ctx.scale(d.facing * size, size);
    ctx.translate(px, -py);
    drawFighter(ctx, sk, look.palette ?? PALETTES[d.owner], equipFor(fake, b, look), { yaw, body: look.body, tick: s.frame });
    ctx.restore();
  }

  /**
   * 部位破坏：这个角色各部位的装备坏到哪一步（看逻辑层的耐久，logic/gear.ts）。
   * 哪个部位比上一帧坏得更厉害了，就从那儿崩出几块碎片
   */
  private wearOf(s: GameState, f: Fighter, idx: number, look: FighterLook): WearMap {
    const build = s.builds[idx];
    const size = build.sizePct / 100;
    const map = wearFrom(s.gear[idx], build.gear?.max);
    const last = this.wears[idx];
    // 帧号往回跳（重开、回滚）时不崩碎片，只把状态对上
    const broke = last && s.frame > last.frame ? wearRises(last.map, map) : [];
    this.wears[idx] = { map, frame: s.frame };
    for (const b of broke) {
      // 这个部位没穿装备就没东西可崩
      const part = Object.values(look.equip).flatMap((l) => [...l.behind, ...l.under, ...l.over, ...l.front]).find((p) => p.gear === b.slot);
      if (!part) continue;
      const rnd = seeded(hashText(part.image) + s.frame);
      const n = b.stage === 2 ? 11 : 5;
      for (let i = 0; i < n; i++) {
        const a = -Math.PI * (0.15 + rnd() * 0.7);
        const v = 2.5 + rnd() * (b.stage === 2 ? 5 : 3.5);
        this.debris.push({
          x: f.x / SUB + (rnd() - 0.5) * 30,
          y: GROUND_Y - f.y / SUB - slotHeight(b.slot) * size + (rnd() - 0.5) * 24,
          vx: Math.cos(a) * v * (rnd() < 0.5 ? 1 : -1) - f.facing * 1.2,
          vy: Math.sin(a) * v,
          rot: rnd() * 6.28, vr: (rnd() - 0.5) * 0.7,
          size: 2.5 + rnd() * (b.stage === 2 ? 5 : 3),
          life: 34 + Math.floor(rnd() * 20),
          color: i % 3 === 0 && part.rim ? part.rim : ['#8d94a3', '#5b6170', '#c9cfda'][i % 3],
        });
      }
      if (this.debris.length > 80) this.debris.splice(0, this.debris.length - 80);
    }
    return map;
  }

  /**
   * 装备耐久：名字旁边一排小格子，一个部位一格（没穿装备的不画）。格子里的底色是剩下的耐久；
   * 剩一半以下变琥珀色，打坏了变红并划掉。带绑定技能的部位（坏了会丢招）底下多一道霓虹色的线
   */
  private drawGearHud(s: GameState, idx: number, x: number, y: number, left: boolean, neon: string): void {
    const g = s.builds[idx].gear;
    if (!g) return;
    const ctx = this.ctx;
    const W = 17;
    const H = 15;
    let k = 0;
    ctx.save();
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    GEAR_SLOTS.forEach((slot, i) => {
      if (g.max[i] <= 0) return;
      const px = left ? x + k * (W + 3) : x - (k + 1) * (W + 3) + 3;
      k++;
      const leftHp = Math.max(0, s.gear[idx][i]);
      const broken = leftHp <= 0;
      const color = broken ? '#ff3b5c' : leftHp * 2 <= g.max[i] ? '#ffb21f' : '#aeb7c8';
      ctx.fillStyle = 'rgba(8,6,12,0.82)';
      ctx.fillRect(px, y, W, H);
      ctx.fillStyle = hexAlpha(color, broken ? 0.18 : 0.38);
      const fill = broken ? H : Math.max(1, Math.round((leftHp / g.max[i]) * H));
      ctx.fillRect(px, y + H - fill, W, fill);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, y + 0.5, W - 1, H - 1);
      ctx.fillStyle = broken ? hexAlpha(color, 0.7) : '#f2f4ff';
      ctx.fillText(SLOT_SHORT[slot], px + W / 2, y + H / 2 + 0.5);
      if (broken) {
        ctx.beginPath();
        ctx.moveTo(px + 2, y + H - 2);
        ctx.lineTo(px + W - 2, y + 2);
        ctx.stroke();
      }
      if (g.bound.includes(slot)) {
        ctx.fillStyle = broken ? hexAlpha(neon, 0.25) : neon;
        ctx.fillRect(px, y + H + 1, W, 2);
      }
    });
    ctx.restore();
  }

  /**
   * 雷达：有周期类自动技能的角色，血条下面一个小圆表，外圈是最快要放的那个技能攒了多少，中间是还剩几秒。
   * 头被打坏（没有雷达，周期拉长）变红
   */
  private drawRadarHud(s: GameState, idx: number, x: number, y: number): void {
    const b = s.builds[idx];
    const owned = AUTO_SKILLS.map((id, k) => (b.passives.includes(id) ? k : -1)).filter((k) => k >= 0);
    if (!owned.length) return;
    const period = radarPeriod(s, idx);
    const t = s.fighters[idx].auto;
    const got = Math.max(0, Math.min(period, Math.max(...owned.map((k) => t?.[k] ?? -k * AUTO.stagger))));
    const broken = radarBroken(s, idx);
    const color = broken ? '#ff3b5c' : '#4fd8ff';
    const ctx = this.ctx;
    const R = 9;
    ctx.save();
    ctx.fillStyle = 'rgba(8,6,12,0.82)';
    ctx.beginPath();
    ctx.arc(x, y, R + 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexAlpha(color, 0.3);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, R - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, R - 1, -Math.PI / 2, -Math.PI / 2 + (got / period) * Math.PI * 2);
    ctx.stroke();
    ctx.font = `bold 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = broken ? color : '#f2f4ff';
    ctx.fillText(String(Math.ceil((period - got) / 60)), x, y + 0.5);
    ctx.restore();
  }

  /**
   * 观战者技能：能量条下面一排四格，每格是一个技能（按键 + 招式名），底色从左往右涨 = 冷却攒了多少。
   * 好了的亮起来；好了但现在放不出来（能量不够）的发暗；按了在等角色能动的闪；头被打坏（周期拉长）没好的用红色
   */
  private drawSpectatorHud(v: SpectatorView, keys: string[], x: number, y: number, left: boolean, neon: string): void {
    const ctx = this.ctx;
    const W = 90;
    const H = 21;
    const GAP = 4;
    ctx.save();
    ctx.textBaseline = 'middle';
    v.slots.forEach((slot, k) => {
      if (!slot.name) return;
      const px = left ? x + k * (W + GAP) : x - (k + 1) * (W + GAP) + GAP;
      const color = slot.ready ? (slot.usable ? neon : '#8b93a7') : v.broken ? '#ff3b5c' : '#aeb7c8';
      ctx.fillStyle = 'rgba(8,6,12,0.82)';
      ctx.fillRect(px, y, W, H);
      ctx.fillStyle = hexAlpha(color, slot.ready ? (slot.usable ? 0.45 : 0.2) : 0.3);
      ctx.fillRect(px, y, Math.round(W * slot.frac), H);
      const flash = slot.pending && Math.floor(performance.now() / 120) % 2 === 0;
      ctx.strokeStyle = flash ? '#ffffff' : hexAlpha(color, slot.ready ? 1 : 0.55);
      ctx.lineWidth = flash ? 2 : 1;
      ctx.strokeRect(px + 0.5, y + 0.5, W - 1, H - 1);
      // 按键
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = slot.ready && slot.usable ? '#0a0810' : '#f2f4ff';
      if (slot.ready && slot.usable) {
        ctx.fillStyle = color;
        ctx.fillRect(px + 2, y + 2, 15, H - 4);
        ctx.fillStyle = '#0a0810';
      }
      ctx.fillText(keys[k] ?? '', px + 9.5, y + H / 2 + 0.5);
      // 招式名：放不下就截短
      ctx.textAlign = 'left';
      ctx.font = `13px ${FONT}`;
      ctx.fillStyle = slot.ready && slot.usable ? '#f2f4ff' : 'rgba(242,244,255,0.6)';
      let name = slot.name;
      while (name.length > 1 && ctx.measureText(name).width > W - 24) name = name.slice(0, -1);
      ctx.fillText(name, px + 21, y + H / 2 + 0.5);
    });
    ctx.restore();
  }

  /** 碎片：每个模拟帧飞一步（落地弹一下），画成带深色边的小三角 */
  protected drawDebris(s: GameState): void {
    if (!this.debris.length) return;
    if (s.frame !== this.debrisFrame) {
      // 回滚、重开：帧号往回跳了就全清掉
      if (s.frame < this.debrisFrame) this.debris.length = 0;
      this.debrisFrame = s.frame;
      for (const d of this.debris) {
        d.x += d.vx;
        d.y += d.vy;
        d.vy += 0.45;
        d.rot += d.vr;
        if (d.y > GROUND_Y - 2 && d.vy > 0) {
          d.y = GROUND_Y - 2;
          d.vy *= -0.35;
          d.vx *= 0.6;
          d.vr *= 0.5;
        }
        d.life--;
      }
      this.debris = this.debris.filter((d) => d.life > 0);
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#0b0a10';
    for (const d of this.debris) {
      ctx.globalAlpha = Math.min(1, d.life / 12);
      ctx.fillStyle = d.color;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = d.rot + k * 2.2;
        const r = d.size * (k === 1 ? 0.6 : 1);
        if (k) ctx.lineTo(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r);
        else ctx.moveTo(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 光弧：出招的那只手 / 脚（拿着武器就是武器尖）在判定生效前后划过的轨迹。每个模拟帧记一个点（顿帧时不记，免得缩成一团），
   * 招式过了就一帧一帧地收掉。at = null（被举着）时只收不记
   */
  private trackStreak(
    s: GameState, f: Fighter, idx: number, look: FighterLook,
    at: { sk: ReturnType<typeof poseFighter>['sk']; px: number; py: number; x: number; y: number; size: number } | null,
  ): void {
    const st = (this.streaks[idx] ??= { pts: [], frame: s.frame });
    if (s.frame === st.frame) return;
    // 回滚、重开：从头来
    if (Math.abs(s.frame - st.frame) > 4) st.pts.length = 0;
    st.frame = s.frame;
    if (f.hitstop > 0) return;
    const m = f.state === 'attack' && f.move ? moveOf(s.builds[idx], f.move.id) : null;
    const a = m && f.move ? moveAnim(m, f.move.frame, look.stance.clips) : null;
    const limb = a ? strikeLimb(clipMeta(a.clip), a.frame) : undefined;
    if (!at || !m || !f.move || !limb || !streakLive(m, f.move.frame)) {
      st.pts.splice(0, 2);
      return;
    }
    const tip = limbTip(at.sk, limb);
    const reach = m.weapon ?? 0;
    const ang = (at.sk[LIMB_CHAINS[limb].end].angle * Math.PI) / 180;
    const tx = tip.x + Math.cos(ang) * reach;
    const ty = tip.y + Math.sin(ang) * reach;
    const pt = { x: at.x + f.facing * at.size * (at.px + tx), y: at.y + at.size * (ty - at.py) };
    const last = st.pts[st.pts.length - 1];
    // 几乎没动（直拳打到位停着）：不记新的点，旧的照样收掉，光弧不会在原地抖成一团
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < STREAK_MIN_STEP) {
      st.pts.shift();
      return;
    }
    st.pts.push(pt);
    if (st.pts.length > STREAK_POINTS) st.pts.shift();
  }

  /**
   * 把光弧画出来：过各点的中点连成一条圆滑的曲线，越新的一段越粗越亮；
   * 外面两层宽的半透明光晕，里面一条细的亮芯（叠描边，不用模糊）
   */
  private drawStreak(idx: number, color: string): void {
    const pts = this.streaks[idx]?.pts;
    if (!pts || pts.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const n = pts.length - 1;
    const mid = (a: StreakPoint, b: StreakPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    for (let i = 0; i <= n; i++) {
      // 这一段：从上一个中点，绕过第 i 个点，到下一个中点（两头直接接到端点）
      const from = i === 0 ? pts[0] : mid(pts[i - 1], pts[i]);
      const to = i === n ? pts[n] : mid(pts[i], pts[i + 1]);
      const t = (i + 0.5) / (n + 1);
      for (const [w, alpha, c] of [[5 + 15 * t, 0.14 * t, color], [2 + 7 * t, 0.38 * t, color], [0.8 + 2.4 * t, 0.8 * t, '#ffffff']] as const) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, to.x, to.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * 角色身上的「风」：往前跑，披风往后飘；起跳往下坠、下落往上扬；停下来晃两下回正；站着也有一点点微风。
   * 用一个带阻尼的弹簧跟着「这一帧挪了多少」走，每个模拟帧更新一次（暂停、逐帧时不乱飘）。骨架坐标系：+x 面朝的方向、+y 朝下
   */
  private windOf(s: GameState, f: Fighter, idx: number): readonly [number, number] {
    const w = (this.winds[idx] ??= { x: 0, y: 0, vx: 0, vy: 0, px: f.x, py: f.y, frame: s.frame });
    if (s.frame !== w.frame) {
      // 回滚、重开、换边时位置会跳一大截：当成没动
      const jump = Math.abs(s.frame - w.frame) > 4 || Math.abs(f.x - w.px) > 60 * SUB;
      const dx = jump ? 0 : ((f.x - w.px) * f.facing) / SUB;
      const dy = jump ? 0 : (f.y - w.py) / SUB;
      const tx = Math.max(-1.6, Math.min(1.6, -dx / 6)) + Math.sin(s.frame * 0.07 + idx * 2) * 0.05;
      const ty = Math.max(-1.4, Math.min(1.4, dy / 12));
      w.vx += (tx - w.x) * 0.14 - w.vx * 0.3;
      w.vy += (ty - w.y) * 0.14 - w.vy * 0.3;
      w.x += w.vx;
      w.y += w.vy;
      w.px = f.x;
      w.py = f.y;
      w.frame = s.frame;
    }
    return [w.x, w.y];
  }

  /**
   * 翻面过场：对手跳过头顶或穿身之后，逻辑层是瞬间翻面的；这里只看每个角色 facing 的变化，
   * 翻面后 TURN_FRAMES 帧内真的转过来：前一半还按原来的朝向画，从站姿平时的角度转到正对镜头（→ 90°），
   * 后一半换成新朝向，从正对镜头转回站姿的角度，顺带一个小垫步。左右手脚在正对镜头的那一瞬间交换，看不出跳变。
   * 不进逻辑状态。
   */
  private turnFlip(s: GameState, f: Fighter, idx: number): { flip: 1 | -1; k: number; hop: number } {
    const t = (this.turns[idx] ??= { facing: f.facing, start: -TURN_FRAMES });
    const canTurn = TURN_STATES.has(f.state);
    // 正在播「播完就已经转过身」的片段（后投）：记下来，紧接着的那次翻面不再播转身过场——动作里已经转过去了
    if (f.move && clipMeta(animate(f, NO_RATES, s.builds[idx], this.lastLooks?.[idx]?.stance.clips).clip).turned) this.turnedAt[idx] = s.frame;
    if (t.facing !== f.facing) {
      t.facing = f.facing;
      t.start = canTurn && s.frame - (this.turnedAt[idx] ?? -99) > 3 ? s.frame : -TURN_FRAMES;
    }
    const k = s.frame - t.start;
    if (k < 0 || k >= TURN_FRAMES || !canTurn) return { flip: 1, k: 0, hop: 0 };
    const u = (k + 1) / (TURN_FRAMES + 1);
    // k：从站姿平时的角度转到正对镜头的进度（0 → 1 → 0）
    return { flip: u < 0.5 ? -1 : 1, k: 2 * Math.min(u, 1 - u), hop: Math.sin(Math.PI * u) * 5 };
  }

  /** 残影：片段标了 trail 的招式，按前几帧的姿势在身后淡淡地再画两遍（位置按招式的前冲往回推） */
  private drawTrail(s: GameState, f: Fighter, idx: number, look: FighterLook, x: number, y: number, size: number): void {
    if (!f.move || f.state !== 'attack') return;
    const build = s.builds[idx];
    const m = moveOf(build, f.move.id);
    if (!clipMeta(moveAnim(m, 0, look.stance.clips).clip).trail) return;
    // 蓄力招停在蓄力帧的时候不画（人不动，残影只会多画一把剑）
    if (m.charge && f.move.frame <= m.charge.at) return;
    const ctx = this.ctx;
    const frame = f.move.frame;
    const equip = equipFor(f, build, look);
    for (const [back, alpha] of [[4, 0.16], [2, 0.3]] as const) {
      const gf = frame - back;
      if (gf < 0 || gf >= m.startup - 1 + m.active + 6) continue;
      const adv = m.advance ? Math.max(0, Math.min(frame, m.advance.to) - Math.max(gf, m.advance.from)) * m.advance.vx : 0;
      const g = poseFighter({ ...f, move: { ...f.move, frame: gf } }, build, look.stance);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x - (f.facing * adv) / SUB, y);
      ctx.scale(f.facing * size, size);
      ctx.translate(g.px, -g.py);
      drawFighter(ctx, g.sk, look.palette ?? PALETTES[idx], equip, { yaw: g.yaw, body: look.body, wear: this.wears[idx]?.map });
      ctx.restore();
    }
  }

  private glowLayer(): CanvasRenderingContext2D {
    if (!this.glow) {
      const c = document.createElement('canvas');
      c.width = GLOW_W * this.dpr;
      c.height = GLOW_H * this.dpr;
      this.glow = c.getContext('2d')!;
    }
    return this.glow;
  }

  /**
   * 光束招（MoveData.beam，机甲的全屏肩炮）：发生前沿判定框的中线画一道闪烁的红色瞄准线、炮口一团越聚越亮的光；
   * 判定帧画成一道粗激光（外面一层红、里面白芯）；之后散热的几帧机身上冒白汽
   */
  private drawBeam(s: GameState, f: Fighter, i: 0 | 1): void {
    const BEAM_MUZZLE = 70;
    const ctx = this.ctx;
    const b = s.builds[i];
    const mv = f.move!;
    const m = moveOf(b, mv.id);
    const hb = m.hitboxes[0];
    if (!hb) return;
    const w = worldBox(f, scaleBox(hb, b.sizePct));
    // 光束从炮口画起（判定框从身前就开始，贴身也打得到；炮口在身前 BEAM_MUZZLE 像素、判定框中线的高度）
    const x0 = f.x / SUB + f.facing * BEAM_MUZZLE * (b.sizePct / 100);
    const x1 = (f.facing > 0 ? w.x1 : w.x0) / SUB;
    const cy = GROUND_Y - (w.y0 + w.y1) / 2 / SUB;
    const half = (w.y1 - w.y0) / SUB / 2;
    const start = m.startup - 1;
    const end = start + m.active;
    // 青色的是玩家的聚能激光炮，红的是机甲的肩炮
    const cyan = m.beam === 'cyan';
    const tint = (red: string, blue: string): string => (cyan ? blue : red);
    ctx.save();
    ctx.lineCap = 'round';
    if (mv.frame < start) {
      const t = mv.frame / Math.max(1, start);
      // 瞄准线：越到后面越亮、闪得越快
      if (s.frame % (t > 0.7 ? 4 : 8) < (t > 0.7 ? 3 : 6)) {
        ctx.setLineDash([10, 8]);
        ctx.strokeStyle = `rgba(${tint('255,60,80', '70,215,255')},${0.35 + 0.5 * t})`;
        ctx.lineWidth = 1.5 + t * 1.5;
        ctx.beginPath();
        ctx.moveTo(x0, cy);
        ctx.lineTo(x1, cy);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 炮口聚光
      const r = 4 + t * 12;
      ctx.fillStyle = `rgba(${tint('255,80,100', '90,225,255')},${0.25 + 0.3 * t})`;
      ctx.beginPath();
      ctx.arc(x0, cy, r * 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(${tint('255,230,235', '230,250,255')},${0.5 + 0.5 * t})`;
      ctx.beginPath();
      ctx.arc(x0, cy, r * 0.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (mv.frame < end) {
      const wob = 1 + Math.sin(s.frame * 1.7) * 0.12;
      const layers: [string, number][] = [
        [`rgba(${tint('255,40,70', '50,200,255')},0.25)`, half * 2.6 * wob],
        [`rgba(${tint('255,70,90', '90,225,255')},0.7)`, half * 1.5 * wob],
        ['rgba(255,240,245,1)', half * 0.55],
      ];
      for (const [color, width] of layers) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x0, cy);
        ctx.lineTo(x1, cy);
        ctx.stroke();
      }
    } else if (venting(s, i)) {
      // 散热：背上冒白汽
      const size = b.sizePct / 100;
      const bx = f.x / SUB - f.facing * 26 * size;
      const by = GROUND_Y - f.y / SUB - 140 * size;
      for (let k = 0; k < 6; k++) {
        const t = ((s.frame * 2 + k * 23) % 70) / 70;
        ctx.fillStyle = `rgba(235,240,245,${0.5 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(bx - f.facing * t * 20 + Math.sin(k * 1.9 + s.frame * 0.1) * 8, by - t * 60, 6 + t * 14, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** 魔法护盾：罩住全身的一层火色光罩，快到时间时闪烁 */
  private drawShield(s: GameState, f: Fighter): void {
    const ctx = this.ctx;
    const left = f.shield ?? 0;
    if (left < 45 && s.frame % 6 < 3) return;
    const x = f.x / SUB;
    const size = s.builds[s.fighters.indexOf(f)]?.sizePct ?? 100;
    const y = GROUND_Y - f.y / SUB - (92 * size) / 100;
    const pulse = 1 + Math.sin(s.frame * 0.25) * 0.03;
    // 能挨好几下的力场护盾（机甲）是青色的，按体格放大，剩的下数越少越淡
    const field = f.shieldHits !== undefined;
    const k = field ? size / 100 : 1;
    const fade = field ? 0.45 + 0.55 * Math.min(1, Math.max(0, f.shieldHits! / 6)) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = field ? 'rgba(60,220,255,0.10)' : 'rgba(255,150,60,0.10)';
    ctx.strokeStyle = field ? 'rgba(120,235,255,0.8)' : 'rgba(255,190,110,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, 56 * pulse * k, 104 * pulse * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 绕着转的两道亮弧
    ctx.strokeStyle = field ? 'rgba(220,252,255,0.9)' : 'rgba(255,240,200,0.9)';
    ctx.lineWidth = 2;
    for (const k of [0, Math.PI]) {
      const a = s.frame * 0.12 + k;
      ctx.beginPath();
      ctx.ellipse(x, y, 56 * pulse * k, 104 * pulse * k, 0, a, a + 0.7);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 装甲机体的破甲槽：头顶一条小槽，挨的伤害攒进来（从黄到红），攒满就破甲。
   * 破甲中：槽变成倒计时，头顶闪「破甲」，身上冒火花
   */
  /**
   * 机甲出招的蓄力提示：前摇里出招的地方（判定框中间）一个越收越小、越来越亮的橙圈，头顶一个闪的「!」，
   * 让人看得出它要出手、还有多久。带 pulse 的招（电磁脉冲）换成脚下一整圈，出手时炸开。肩炮有自己的瞄准线，不画
   */
  private drawWindup(s: GameState, f: Fighter, i: 0 | 1): void {
    const ctx = this.ctx;
    const b = s.builds[i];
    const mv = f.move!;
    const m = moveOf(b, mv.id);
    if (m.beam || m.startup < 12) return;
    const start = m.startup - 1;
    const size = b.sizePct / 100;
    const fx = f.x / SUB;
    const fy = GROUND_Y - f.y / SUB;
    const hb = m.hitboxes[0];
    ctx.save();
    if (m.pulse && hb) {
      const R = (hb.w / 2) * size;
      const H = hb.h * size;
      if (mv.frame < start) {
        const t = mv.frame / start;
        // 地上的范围圈一直亮着，里面一个圈往里收
        ctx.strokeStyle = `rgba(80,230,255,${0.35 + 0.45 * t})`;
        ctx.fillStyle = `rgba(80,230,255,${0.06 + 0.1 * t})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(fx, fy - 2, R, R * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (s.frame % (t > 0.7 ? 4 : 8) < (t > 0.7 ? 3 : 6)) {
          ctx.beginPath();
          ctx.ellipse(fx, fy - 2, R * (1 - t), R * 0.16 * (1 - t), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = `rgba(200,250,255,${0.3 + 0.6 * t})`;
        ctx.beginPath();
        ctx.arc(fx + f.facing * 10 * size, fy - 118 * size, 4 + t * 10, 0, Math.PI * 2);
        ctx.fill();
      } else if (mv.frame < start + m.active + 6) {
        const k = (mv.frame - start) / (m.active + 6);
        ctx.strokeStyle = `rgba(160,245,255,${1 - k})`;
        ctx.lineWidth = 10 * (1 - k) + 2;
        ctx.beginPath();
        ctx.ellipse(fx, fy - H / 2, R * (0.3 + 0.7 * k), (H / 2) * (0.3 + 0.7 * k), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (mv.frame >= start) {
      ctx.restore();
      return;
    }
    const t = mv.frame / start;
    if (hb) {
      const w = worldBox(f, scaleBox(hb, b.sizePct));
      const cx = (w.x0 + w.x1) / 2 / SUB;
      const cy = GROUND_Y - (w.y0 + w.y1) / 2 / SUB;
      const r = 14 + (1 - t) * 30;
      ctx.strokeStyle = `rgba(255,150,40,${0.35 + 0.6 * t})`;
      ctx.lineWidth = 2 + t * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(255,190,80,${0.1 + 0.25 * t})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (s.frame % (t > 0.65 ? 4 : 10) < (t > 0.65 ? 3 : 7)) {
      const top = fy - 196 * size;
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#0b0a10';
      ctx.strokeText('!', fx, top);
      ctx.fillStyle = t > 0.65 ? '#ff4a30' : '#ffb21f';
      ctx.fillText('!', fx, top);
    }
    ctx.restore();
  }

  /** 磁力牵引：从对手身上往机甲脚下一串往里走的青色弧线 */
  private drawMagnet(s: GameState, f: Fighter, i: 0 | 1): void {
    const ctx = this.ctx;
    const d = s.fighters[1 - i];
    const x0 = d.x / SUB;
    const x1 = f.x / SUB;
    const y = GROUND_Y - 6;
    const fade = Math.min(1, (f.magnet ?? 0) / 20);
    ctx.save();
    ctx.strokeStyle = `rgba(90,230,255,${0.7 * fade})`;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let n = 0; n < 6; n++) {
      const k = ((s.frame * 0.02 + n / 6) % 1 + 1) % 1;
      const x = x0 + (x1 - x0) * k;
      const r = 26 - k * 12;
      const dir = Math.sign(x1 - x0) || 1;
      ctx.beginPath();
      ctx.arc(x - dir * r, y - 30, r + 30, dir > 0 ? -0.5 : Math.PI - 0.5, dir > 0 ? 0.5 : Math.PI + 0.5);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(90,230,255,${0.18 * fade})`;
    ctx.beginPath();
    ctx.ellipse(x1, GROUND_Y - 2, 70, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawArmorGauge(s: GameState, f: Fighter, i: 0 | 1): void {
    const ctx = this.ctx;
    const size = s.builds[i].sizePct ?? 100;
    const x = f.x / SUB;
    const top = GROUND_Y - f.y / SUB - (172 * size) / 100;
    const broken = f.armorBreak ?? 0;
    const k = broken > 0 ? broken / ARMOR_BREAK_STUN : Math.min(1, (f.armorDmg ?? 0) / ARMOR_BREAK_DMG);
    if (!broken && k <= 0) return;
    const W = 64;
    const H = 6;
    ctx.save();
    ctx.fillStyle = 'rgba(10,10,16,0.75)';
    ctx.fillRect(x - W / 2 - 2, top - H - 2, W + 4, H + 4);
    ctx.fillStyle = broken ? '#ff3a3a' : k > 0.75 ? '#ff6a2a' : k > 0.45 ? '#ffb21f' : '#ffe07a';
    ctx.fillRect(x - W / 2, top - H, W * k, H);
    if (broken) {
      if (s.frame % 10 < 7) {
        ctx.font = 'bold 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#0b0a10';
        ctx.strokeText(tr('破甲', 'ARMOR BREAK'), x, top - H - 6);
        ctx.fillStyle = '#ff5040';
        ctx.fillText(tr('破甲', 'ARMOR BREAK'), x, top - H - 6);
      }
      // 身上蹦火花：位置按帧数算，纯表现
      ctx.fillStyle = '#ffd060';
      for (let n = 0; n < 5; n++) {
        const t = s.frame * 0.7 + n * 2.1;
        const sx = x + Math.sin(t * 1.3) * 34 * (size / 100);
        const sy = GROUND_Y - f.y / SUB - (60 + ((n * 37 + s.frame * 3) % 90)) * (size / 100);
        ctx.fillRect(sx, sy, 3, 3);
      }
    }
    ctx.restore();
  }

  /** 过载：身上往上冒的热气 + 脚下一圈推进器的光；最后 2 秒一闪一闪 */
  /** 雷附：身上几道电弧一闪一闪（每 3 帧换一次样子），最后 2 秒闪烁 */
  private drawThunder(s: GameState, f: Fighter): void {
    const left = f.awaken ?? 0;
    if (left < 120 && s.frame % 8 < 4) return;
    const ctx = this.ctx;
    const x = f.x / SUB;
    const size = s.builds[s.fighters.indexOf(f)]?.sizePct ?? 100;
    const foot = GROUND_Y - f.y / SUB;
    const tall = (150 * size) / 100;
    const tick = Math.floor(s.frame / 3);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let k = 0; k < 3; k++) {
      const seed = tick * 7 + k * 131 + (f.facing > 0 ? 0 : 57);
      // 这一道没亮（约三分之一的时候）
      if (hash(seed) % 3 === 0) continue;
      const sx = x + ((hash(seed + 1) % 50) - 25);
      const sy = foot - 20 - (hash(seed + 2) % Math.floor(tall - 30));
      const ang = ((hash(seed + 3) % 628) / 100) - Math.PI;
      const pts = boltPath(sx, sy, ang, 22 + (hash(seed + 4) % 24), seed);
      for (const [w, c] of [[6, 'rgba(95,200,255,0.35)'], [2, 'rgba(235,250,255,0.95)']] as const) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        pts.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawOverload(s: GameState, f: Fighter): void {
    const left = f.overload ?? 0;
    if (left < 120 && s.frame % 8 < 4) return;
    const ctx = this.ctx;
    const x = f.x / SUB;
    const size = s.builds[s.fighters.indexOf(f)]?.sizePct ?? 100;
    const foot = GROUND_Y - f.y / SUB;
    const tall = (150 * size) / 100;
    ctx.save();
    // 脚下的光圈
    ctx.strokeStyle = 'rgba(157,255,58,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, foot - 2, 34 + Math.sin(s.frame * 0.4) * 3, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 往上飘的热气：六道短线，各自按自己的相位从脚边升到头顶
    ctx.lineCap = 'round';
    for (let k = 0; k < 8; k++) {
      const t = ((s.frame * 2 + k * 17) % 60) / 60;
      const dx = Math.sin(k * 2.1 + s.frame * 0.05) * 28;
      const y = foot - 10 - t * tall;
      const a = 0.95 * (1 - t * 0.8);
      // 外面一道宽的半透明，里面一道细的亮芯（不用 shadowBlur）
      ctx.strokeStyle = `rgba(157,255,58,${a * 0.35})`;
      ctx.lineWidth = 7 - t * 3;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx, y - 18);
      ctx.stroke();
      ctx.strokeStyle = `rgba(230,255,200,${a})`;
      ctx.lineWidth = 2.5 - t;
      ctx.beginPath();
      ctx.moveTo(x + dx, y);
      ctx.lineTo(x + dx, y - 18);
      ctx.stroke();
    }
    ctx.restore();
  }

  protected drawProjectile(s: GameState, p: Projectile): void {
    const ctx = this.ctx;
    const b = projectileBox(s, p);
    const pd = projMove(s, p).projectile;
    if (pd?.rain && (p.vy ?? 0) < 0) {
      // 从天上落的（机甲的背部导弹）：落点先亮一个红圈，越接近地面圈越小越亮
      const mx = (b.x0 + b.x1) / 2 / SUB;
      const h = Math.min(1, p.y / SUB / 500);
      const rr = 14 + h * 18;
      ctx.save();
      ctx.strokeStyle = `rgba(255,50,70,${0.9 - h * 0.5})`;
      ctx.fillStyle = `rgba(255,50,70,${0.25 - h * 0.15})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(mx, GROUND_Y - 2, rr, rr * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if (pd?.look === 'fist' || pd?.look === 'drone' || pd?.look === 'bolt') {
      const mx = (b.x0 + b.x1) / 2 / SUB;
      const my = GROUND_Y - (b.y0 + b.y1) / 2 / SUB;
      const W = (b.x1 - b.x0) / SUB;
      const H = (b.y1 - b.y0) / SUB;
      const dir = p.vx > 0 ? 1 : p.vx < 0 ? -1 : s.fighters[p.owner].facing;
      ctx.save();
      ctx.translate(mx, my);
      ctx.lineJoin = 'round';
      if (pd.look === 'fist') {
        // 火箭飞拳：方头铁拳，拳面一直朝外，尾巴（或回来时的拳面后头）一截火
        const face = p.ret ? -dir : dir;
        ctx.scale(face, 1);
        ctx.fillStyle = `rgba(255,${150 + Math.round(Math.sin(s.frame * 1.5) * 50)},50,0.85)`;
        ctx.beginPath();
        ctx.moveTo(-W / 2, -H * 0.3);
        ctx.lineTo(-W / 2 - W * (0.5 + 0.2 * Math.sin(s.frame * 1.9)) * (p.ret ? 0.4 : 1), 0);
        ctx.lineTo(-W / 2, H * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#2b313b';
        ctx.strokeStyle = '#0b0a10';
        ctx.lineWidth = 2.5;
        ctx.fillRect(-W / 2, -H * 0.36, W * 0.4, H * 0.72);
        ctx.strokeRect(-W / 2, -H * 0.36, W * 0.4, H * 0.72);
        ctx.fillStyle = '#7d8898';
        ctx.fillRect(-W * 0.14, -H / 2, W * 0.64, H);
        ctx.strokeRect(-W * 0.14, -H / 2, W * 0.64, H);
        ctx.fillStyle = '#ffb21f';
        ctx.fillRect(-W * 0.06, -H * 0.16, W * 0.26, H * 0.32);
        ctx.lineWidth = 1.5;
        for (let k = 1; k < 4; k++) {
          ctx.beginPath();
          ctx.moveTo(W * 0.36, -H / 2 + (H * k) / 4);
          ctx.lineTo(W / 2, -H / 2 + (H * k) / 4);
          ctx.stroke();
        }
      } else if (pd.look === 'drone') {
        // 浮游炮：扁的机身、一只红眼、底下一根炮管；上下轻轻浮动，快没了的时候闪
        if (p.life > 40 || s.frame % 6 < 4) {
          ctx.translate(0, Math.sin(s.frame * 0.12) * 4);
          ctx.scale(dir, 1);
          ctx.fillStyle = 'rgba(90,230,255,0.35)';
          ctx.beginPath();
          ctx.ellipse(0, H * 0.75, W * 0.3, 3 + Math.sin(s.frame * 0.9) * 1.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#5b6676';
          ctx.strokeStyle = '#0b0a10';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(0, 0, W / 2, H / 2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#272d37';
          ctx.fillRect(W * 0.1, H * 0.2, W * 0.5, H * 0.3);
          ctx.strokeRect(W * 0.1, H * 0.2, W * 0.5, H * 0.3);
          ctx.fillStyle = '#ff2a4a';
          ctx.beginPath();
          ctx.arc(W * 0.18, -H * 0.05, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // 点射：一小截红色的光弹，沿飞行方向斜着画
        ctx.rotate(Math.atan2(-(p.vy ?? 0), p.vx));
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255,60,80,0.45)';
        ctx.lineWidth = H * 0.9;
        ctx.beginPath();
        ctx.moveTo(-W / 2, 0);
        ctx.lineTo(W / 2, 0);
        ctx.stroke();
        ctx.strokeStyle = '#ffe6ea';
        ctx.lineWidth = H * 0.35;
        ctx.beginPath();
        ctx.moveTo(-W * 0.3, 0);
        ctx.lineTo(W / 2, 0);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (pd?.look === 'flame') {
      // 贴地火浪：一排上下窜的火舌，前面高、后面低，快没了的时候变矮
      const mx = (b.x0 + b.x1) / 2 / SUB;
      const wdt = (b.x1 - b.x0) / SUB;
      const tall = (b.y1 - b.y0) / SUB * 1.6 * Math.min(1, p.life / 12);
      const dir = p.vx > 0 ? 1 : -1;
      ctx.save();
      const tongues: [string, number][] = [['rgba(255,90,30,0.55)', 1], ['rgba(255,170,60,0.85)', 0.7], ['rgba(255,245,190,0.95)', 0.38]];
      for (const [color, k] of tongues) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(mx - (dir * wdt) / 2 - dir * 16, GROUND_Y);
        for (let n = 0; n <= 6; n++) {
          const fx0 = mx - (dir * wdt) / 2 + (dir * wdt * n) / 6;
          const hh = tall * k * (0.45 + 0.55 * (n / 6)) * (0.75 + 0.25 * Math.sin(s.frame * 0.9 + n * 1.7));
          ctx.lineTo(fx0 - dir * 4, GROUND_Y - hh);
          ctx.lineTo(fx0 + dir * 3, GROUND_Y - hh * 0.55);
        }
        ctx.lineTo(mx + (dir * wdt) / 2 + dir * 6, GROUND_Y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      return;
    }
    if (pd?.look === 'mine') {
      // 地雷：贴在地上的一圈符文，没生效时暗，生效后一明一暗；快消失时闪
      const mx = (b.x0 + b.x1) / 2 / SUB;
      const armed = pd.life - p.life >= (pd.arm ?? 0);
      if (p.life < 40 && s.frame % 6 < 3) return;
      const glow = armed ? 0.55 + Math.sin(s.frame * 0.3) * 0.3 : 0.25;
      const c = p.owner === 0 ? '255,120,40' : '80,170,255';
      ctx.save();
      ctx.fillStyle = `rgba(${c},${glow * 0.35})`;
      ctx.strokeStyle = `rgba(${c},${glow + 0.15})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(mx, GROUND_Y - 2, 30, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(mx, GROUND_Y - 2, 16, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (armed) {
        ctx.fillStyle = `rgba(255,240,200,${glow})`;
        ctx.beginPath();
        ctx.arc(mx, GROUND_Y - 5 - Math.abs(Math.sin(s.frame * 0.15)) * 5, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }
    const cx = (b.x0 + b.x1) / 2 / SUB;
    const cy = GROUND_Y - (b.y0 + b.y1) / 2 / SUB;
    const r = (b.y1 - b.y0) / SUB / 2;
    const dir = p.vx > 0 ? 1 : -1;
    // 太极的气浪（接化发）是白色的，不分属性色
    const hue = pd?.look === 'qi' ? [235, 245, 255] : p.owner === 0 ? [255, 120, 40] : [80, 170, 255];
    const flick = 1 + Math.sin(s.frame * 0.9) * 0.08;
    if (pd?.look === 'gust' || pd?.look === 'qi') {
      // 腕炮的拳风：从拳头往前推出去的几道弧形气浪（像「)))」），一道比一道大、一道比一道淡，
      // 外面几条速度线；弧的边上带一点属性色。越到最后越散、越淡
      const age = pd.life - p.life;
      const fade = Math.max(0, p.life / pd.life);
      const half = (b.x1 - b.x0) / SUB / 2;
      const x0 = cx - dir * half;
      const len = half * 2;
      ctx.save();
      ctx.lineCap = 'round';
      // 拳头前面一团被压缩的空气
      const core = ctx.createRadialGradient(x0, cy, 0, x0, cy, r * 1.2);
      core.addColorStop(0, `rgba(255,255,255,${0.75 * fade})`);
      core.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(x0, cy, r * 1.2, 0, Math.PI * 2);
      ctx.fill();
      // 三道弧形气浪：越靠前越大，整体随时间往前推
      for (let k = 0; k < 3; k++) {
        const t = Math.min(1, (k + 1) / 3 + age * 0.04);
        const ax = x0 + dir * len * t;
        const ar = r * (0.7 + 0.8 * t);
        const al = (0.95 - 0.25 * k) * fade;
        const span = 1.05;
        const a0 = dir > 0 ? -span : Math.PI - span;
        const a1 = dir > 0 ? span : Math.PI + span;
        ctx.strokeStyle = `rgba(${hue[0]},${hue[1]},${hue[2]},${al * 0.55})`;
        ctx.lineWidth = 6 - k;
        ctx.beginPath();
        ctx.arc(ax - dir * ar, cy, ar, a0, a1);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${al})`;
        ctx.lineWidth = 2.6 - k * 0.5;
        ctx.beginPath();
        ctx.arc(ax - dir * ar, cy, ar, a0, a1);
        ctx.stroke();
      }
      // 速度线
      ctx.strokeStyle = `rgba(255,255,255,${0.6 * fade})`;
      ctx.lineWidth = 1.4;
      for (let k = 0; k < 4; k++) {
        const oy = (k - 1.5) * r * 0.6;
        const sx = x0 + dir * len * (0.1 + 0.1 * ((k * 3 + age) % 3));
        ctx.beginPath();
        ctx.moveTo(sx, cy + oy);
        ctx.lineTo(sx + dir * len * 0.5, cy + oy * 1.3);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (pd?.look === 'mag') {
      // 甩出去的弹匣：翻着跟头飞的小黑匣，中间一道青色的光
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((pd.life - p.life) * 0.7 * (p.vx < 0 ? -1 : 1));
      ctx.fillStyle = '#1b2236';
      ctx.strokeStyle = '#0a0d18';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(-5, -9, 10, 18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3ad0ff';
      ctx.fillRect(-2, -6, 4, 12);
      ctx.restore();
      return;
    }
    if (pd?.look === 'bullet' || pd?.look === 'slug') {
      // 子弹：沿飞行方向的一道曳光（外面一层属性色、里面白芯）。slug = 重狙的大口径弹，青色、粗一些、弹头一圈激波
      const slug = pd.look === 'slug';
      const ang = Math.atan2(-(p.vy ?? 0), p.vx);
      const L = (slug ? 70 : 34);
      const color = slug ? '80,225,255' : '255,150,60';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.lineCap = 'round';
      for (const [a, w] of [[0.22, slug ? 11 : 6], [0.6, slug ? 6 : 3.4], [1, slug ? 2.6 : 1.5]] as const) {
        ctx.strokeStyle = a === 1 ? 'rgba(255,255,255,0.95)' : `rgba(${color},${a})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(-L, 0);
        ctx.lineTo(8, 0);
        ctx.stroke();
      }
      if (slug) {
        ctx.strokeStyle = `rgba(${color},0.7)`;
        ctx.lineWidth = 1.5;
        for (const r of [9, 15]) {
          ctx.beginPath();
          ctx.ellipse(-r * 1.4, 0, 3, r, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
      return;
    }
    if (pd?.look === 'missile') {
      // 小导弹：钢色弹身、属性色弹头，尾巴一截跳动的火，沿飞行方向斜着画
      const vy = -(p.vy ?? 0);
      const ang = Math.atan2(vy, p.vx);
      const L = (b.x1 - b.x0) / SUB;
      const H = Math.max(4, (b.y1 - b.y0) / SUB);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = `rgba(255,${160 + Math.round(Math.sin(s.frame * 1.3) * 40)},60,0.85)`;
      ctx.beginPath();
      ctx.moveTo(-L / 2, -H * 0.35);
      ctx.lineTo(-L / 2 - L * (0.45 + 0.15 * Math.sin(s.frame * 1.7)), 0);
      ctx.lineTo(-L / 2, H * 0.35);
      ctx.fill();
      ctx.fillStyle = '#b8c0c8';
      ctx.strokeStyle = '#1a1d22';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(-L / 2, -H / 2, L * 0.75, H);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `rgb(${hue[0]},${hue[1]},${hue[2]})`;
      ctx.beginPath();
      ctx.moveTo(L / 4, -H / 2);
      ctx.lineTo(L / 2, 0);
      ctx.lineTo(L / 4, H / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (pd?.look === 'dragon') {
      // 炎龙波：一条粗大的火龙贴地往前游。身子是一串由粗到细、上下起伏的火团（相位往后传，像在游），
      // 外层属性色、中层橙、里层黄白；龙头在判定框前端，张着嘴、两只角、一只亮眼，嘴里喷着火舌
      const age = pd.life - p.life;
      const fade = Math.min(1, p.life / 12);
      const W = (b.x1 - b.x0) / SUB;
      const H = (b.y1 - b.y0) / SUB;
      const head = cx + dir * W * 0.42;
      const len = Math.min(W * 1.9, 40 + age * 12);
      const at = (t: number) => {
        const x = head - dir * t * len;
        const y = cy + H * 0.08 + Math.sin(t * 7 - s.frame * 0.45) * H * 0.2 * Math.min(1, t * 2.5);
        return [x, y] as const;
      };
      ctx.save();
      ctx.globalAlpha = fade;
      const N = 16;
      const layers: ((t: number) => string)[] = [
        (t) => `rgba(${hue[0]},${hue[1]},${hue[2]},${0.3 - t * 0.15})`,
        (t) => `rgba(255,${110 + Math.round(t * 40)},30,${0.85 - t * 0.45})`,
        (t) => `rgba(255,${225 - Math.round(t * 50)},130,${0.95 - t * 0.6})`,
      ];
      const radii = [0.5, 0.36, 0.2];
      layers.forEach((color, li) => {
        for (let k = N; k >= 0; k--) {
          const t = k / N;
          const [x, y] = at(t);
          const wob = 1 + Math.sin(s.frame * 0.8 + k * 1.7) * 0.08;
          const rr = H * radii[li] * (1 - t * 0.7) * wob * flick;
          ctx.fillStyle = color(t);
          ctx.beginPath();
          ctx.arc(x, y, rr, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      // 背上的火焰鬃毛：一排往后上方甩的火舌
      for (let k = 1; k < 9; k++) {
        const t = k / 10;
        const [x, y] = at(t);
        const rr = H * 0.36 * (1 - t * 0.7);
        const tip = rr * (1.1 + Math.sin(s.frame * 0.9 + k * 2.3) * 0.35);
        ctx.fillStyle = `rgba(255,${170 + k * 6},60,${0.8 - t * 0.5})`;
        ctx.beginPath();
        ctx.moveTo(x + dir * rr * 0.5, y - rr * 0.6);
        ctx.quadraticCurveTo(x - dir * rr * 0.2, y - rr - tip * 0.6, x - dir * rr * 1.1, y - rr - tip);
        ctx.quadraticCurveTo(x - dir * rr * 0.2, y - rr * 0.8, x - dir * rr * 0.6, y - rr * 0.4);
        ctx.closePath();
        ctx.fill();
      }
      // 龙头
      const [hx, hy] = at(0);
      const hr = H * 0.32;
      const jaw = Math.sin(s.frame * 0.35) * 0.12 + 0.22;
      ctx.fillStyle = 'rgba(255,140,40,0.95)';
      ctx.beginPath();
      // 上颚
      ctx.moveTo(hx - dir * hr * 0.9, hy - hr * 0.7);
      ctx.quadraticCurveTo(hx + dir * hr * 0.6, hy - hr * 1.0, hx + dir * hr * 1.6, hy - hr * jaw);
      ctx.lineTo(hx + dir * hr * 0.4, hy - hr * 0.05);
      // 下颚
      ctx.lineTo(hx + dir * hr * 1.3, hy + hr * (0.35 + jaw));
      ctx.quadraticCurveTo(hx + dir * hr * 0.2, hy + hr * 0.9, hx - dir * hr * 0.9, hy + hr * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,230,150,0.9)';
      ctx.beginPath();
      ctx.moveTo(hx - dir * hr * 0.5, hy - hr * 0.35);
      ctx.quadraticCurveTo(hx + dir * hr * 0.6, hy - hr * 0.6, hx + dir * hr * 1.2, hy - hr * jaw * 0.8);
      ctx.lineTo(hx + dir * hr * 0.3, hy + hr * 0.1);
      ctx.lineTo(hx + dir * hr * 1.0, hy + hr * (0.3 + jaw));
      ctx.quadraticCurveTo(hx, hy + hr * 0.5, hx - dir * hr * 0.5, hy + hr * 0.3);
      ctx.closePath();
      ctx.fill();
      // 两只角，往后上方
      ctx.strokeStyle = 'rgba(255,200,90,0.95)';
      ctx.lineCap = 'round';
      for (const [ox, len2, w] of [[-0.1, 1.1, 5], [-0.45, 0.85, 4]] as const) {
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(hx + dir * hr * ox, hy - hr * 0.75);
        ctx.quadraticCurveTo(hx - dir * hr * (0.3 - ox), hy - hr * 1.5, hx - dir * hr * (0.6 - ox + len2 * 0.4), hy - hr * (1.2 + len2 * 0.5));
        ctx.stroke();
      }
      // 眼睛
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath();
      ctx.ellipse(hx + dir * hr * 0.35, hy - hr * 0.48, hr * 0.16, hr * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      // 嘴里喷出的火舌
      ctx.fillStyle = `rgba(255,245,200,${0.7 + Math.sin(s.frame * 1.1) * 0.2})`;
      ctx.beginPath();
      ctx.moveTo(hx + dir * hr * 0.5, hy - hr * 0.08);
      ctx.quadraticCurveTo(hx + dir * hr * 1.6, hy - hr * 0.2, hx + dir * hr * (1.9 + Math.sin(s.frame * 0.9) * 0.2), hy + hr * 0.1);
      ctx.quadraticCurveTo(hx + dir * hr * 1.5, hy + hr * 0.3, hx + dir * hr * 0.5, hy + hr * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }
    if (pd?.look === 'wave') {
      // 蛇形剑气：一条上下扭动的光带，头在前、身子拖在后面（最长 150 像素），停住后慢慢淡掉
      const moved = Math.min(pd.stop ?? pd.life, pd.life - p.life);
      const len = Math.min(150, 30 + moved * 6);
      const head = cx + dir * ((b.x1 - b.x0) / SUB / 2);
      const still = pd.stop !== undefined && pd.life - p.life >= pd.stop;
      const fade = still ? Math.max(0, p.life / Math.max(1, pd.life - pd.stop!)) : 1;
      const amp = r * 0.42;
      const at = (t: number) => {
        // t = 0 是头，1 是尾巴；越往后摆得越大，相位随时间往后传，看着像蛇往前爬
        const x = head - dir * t * len;
        const y = cy + Math.sin(t * 9 - s.frame * 0.55) * amp * (0.35 + t * 0.65);
        return [x, y] as const;
      };
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const N = 22;
      // 三层：外面一道宽的属性色、中间一道金色、里面细的白芯；越往尾巴越细越淡
      const layers: [string, number][] = [
        [`rgba(${hue[0]},${hue[1]},${hue[2]},0.28)`, 26],
        ['rgba(255,214,110,0.75)', 13],
        ['rgba(255,255,240,1)', 5],
      ];
      for (const [color, width] of layers) {
        ctx.strokeStyle = color;
        for (let k = 0; k < N; k++) {
          const [x0, y0] = at(k / N);
          const [x1, y1] = at((k + 1) / N);
          ctx.lineWidth = Math.max(1, width * (1 - (k / N) * 0.8));
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }
      // 蛇头：一片朝前的剑刃形亮光
      const [hx, hy] = at(0);
      ctx.fillStyle = 'rgba(255,248,220,0.95)';
      ctx.beginPath();
      ctx.moveTo(hx + dir * 22, hy);
      ctx.quadraticCurveTo(hx, hy - r * 0.5, hx - dir * 10, hy - r * 0.18);
      ctx.lineTo(hx - dir * 10, hy + r * 0.18);
      ctx.quadraticCurveTo(hx, hy + r * 0.5, hx + dir * 22, hy);
      ctx.fill();
      ctx.restore();
      return;
    }
    if (projMove(s, p).projectile?.look === 'blade') {
      // 风刃：竖着的月牙，带两道残影
      for (let k = 2; k >= 0; k--) {
        const x = cx - dir * k * 16;
        ctx.fillStyle = k === 0 ? '#f2fbff' : `rgba(${hue[0]},${hue[1]},${hue[2]},${0.35 - k * 0.1})`;
        ctx.beginPath();
        ctx.moveTo(x, cy - r * 1.2);
        ctx.quadraticCurveTo(x + dir * r * 1.1, cy, x, cy + r * 1.2);
        ctx.quadraticCurveTo(x + dir * r * 0.35, cy, x, cy - r * 1.2);
        ctx.fill();
      }
      return;
    }
    if (projMove(s, p).projectile?.look === 'star') {
      // 手里剑：转着的四角星，钢色带一圈属性色的风；沿飞行方向拖两道淡影
      const vy = -(p.vy ?? 0);
      const len = Math.hypot(p.vx, vy) || 1;
      const ux = p.vx / len;
      const uy = vy / len;
      const spin = s.frame * 0.7 * dir;
      for (let k = 2; k >= 0; k--) {
        const x = cx - ux * k * r * 0.9;
        const y = cy - uy * k * r * 0.9;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(spin - k * 0.5);
        ctx.globalAlpha = k === 0 ? 1 : 0.28 - k * 0.08;
        if (k === 0) {
          ctx.fillStyle = `rgba(${hue[0]},${hue[1]},${hue[2]},0.35)`;
          ctx.beginPath();
          ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = k === 0 ? '#dfe7ee' : `rgb(${hue[0]},${hue[1]},${hue[2]})`;
        ctx.strokeStyle = '#2a3038';
        ctx.lineWidth = Math.max(1, r * 0.08);
        ctx.beginPath();
        for (let n = 0; n < 8; n++) {
          const a = (n * Math.PI) / 4;
          const rr = n % 2 === 0 ? r : r * 0.32;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        if (k === 0) {
          ctx.stroke();
          ctx.fillStyle = '#2a3038';
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      return;
    }
    // 拖尾：沿飞行方向的反方向拖（斜着飞的炎弹尾巴朝后上方）
    const tvy = -(p.vy ?? 0);
    const tlen = Math.hypot(p.vx, tvy) || 1;
    const tx = p.vx ? p.vx / tlen : dir;
    const ty = p.vx ? tvy / tlen : 0;
    for (let k = 4; k >= 1; k--) {
      ctx.fillStyle = `rgba(${hue[0]},${hue[1]},${hue[2]},${0.12 * (5 - k)})`;
      ctx.beginPath();
      ctx.arc(cx - tx * k * 9, cy - ty * k * 9, r * (1 - k * 0.12), 0, Math.PI * 2);
      ctx.fill();
    }
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * flick);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, `rgb(${hue[0]},${Math.min(255, hue[1] + 80)},${Math.min(255, hue[2] + 60)})`);
    g.addColorStop(1, `rgba(${hue[0]},${hue[1]},${hue[2]},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.25 * flick, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------------------------------------------------------------- 调试判定框

  private drawBox(b: WorldBox, fill: string, stroke: string): void {
    const r: [number, number, number, number] = [b.x0 / SUB, GROUND_Y - b.y1 / SUB, (b.x1 - b.x0) / SUB, (b.y1 - b.y0) / SUB];
    this.ctx.fillStyle = fill;
    this.ctx.strokeStyle = stroke;
    this.ctx.lineWidth = 1.5;
    this.ctx.fillRect(...r);
    this.ctx.strokeRect(...r);
  }

  private drawBoxes(f: Fighter, build: FighterBuild): void {
    const ctx = this.ctx;
    for (const b of hurtboxes(f, build)) this.drawBox(worldBox(f, b), 'rgba(60,220,120,0.18)', 'rgba(60,220,120,0.9)');
    for (const b of activeHitboxes(f, build)) this.drawBox(worldBox(f, b), 'rgba(255,60,60,0.3)', 'rgba(255,60,60,1)');
    const hw = build.pushHalf;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,220,60,0.8)';
    ctx.strokeRect(f.x / SUB - hw, GROUND_Y - f.y / SUB - build.pushHeight, hw * 2, build.pushHeight);
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(f.x / SUB - 6, GROUND_Y - f.y / SUB);
    ctx.lineTo(f.x / SUB + 6, GROUND_Y - f.y / SUB);
    ctx.moveTo(f.x / SUB, GROUND_Y - f.y / SUB - 6);
    ctx.lineTo(f.x / SUB, GROUND_Y - f.y / SUB + 6);
    ctx.stroke();
  }

  /** 超必杀招名：从放招的一侧斜着划进来 */
  private drawSuperBanner(s: GameState, fx: Fx): void {
    const sf = fx.superFlash;
    if (!sf) return;
    const m = moveOf(s.builds[sf.attacker], sf.move);
    const ctx = this.ctx;
    const left = sf.attacker === 0;
    const neon = (this.lastLooks?.[sf.attacker]?.palette ?? PALETTES[sf.attacker]).neon;
    const inT = Math.min(1, (70 - sf.t) / 8);
    const alpha = Math.min(1, sf.t / 12);
    const y = 210;
    ctx.save();
    ctx.globalAlpha = alpha;
    // 斜切的底带
    const bandX = left ? -40 + (1 - inT) * -600 : VIEW_W * 0.35 + (1 - inT) * 600;
    ctx.beginPath();
    ctx.moveTo(bandX, y - 46);
    ctx.lineTo(bandX + VIEW_W * 0.7, y - 46);
    ctx.lineTo(bandX + VIEW_W * 0.7 - 30, y + 18);
    ctx.lineTo(bandX - 30, y + 18);
    ctx.closePath();
    ctx.fillStyle = 'rgba(8,4,16,0.78)';
    ctx.fill();
    ctx.strokeStyle = neon;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = `italic bold 54px ${FONT}`;
    ctx.textAlign = left ? 'left' : 'right';
    const tx = left ? 60 + (1 - inT) * -500 : VIEW_W - 60 + (1 - inT) * 500;
    ctx.lineWidth = 10;
    ctx.strokeStyle = hexAlpha(neon, 0.35);
    ctx.strokeText(m.name, tx, y);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    ctx.strokeText(m.name, tx, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(m.name, tx, y);
    ctx.font = `bold 16px ${FONT}`;
    ctx.fillStyle = neon;
    ctx.fillText(tr(`超必杀 · ${m.super} 格能量`, `Super · ${m.super} Meter bar${(m.super ?? 1) > 1 ? 's' : ''}`), tx, y - 52 + 18);
    ctx.restore();
  }

  protected drawParticles(fx: Fx): void {
    const ctx = this.ctx;
    for (const p of fx.particles) {
      const y = GROUND_Y - p.y;
      const k = p.life / p.max;
      if (p.kind === 'slash') {
        // 斩痕：从中间往两头收细，宽的半透明光晕 + 细亮芯（不用 shadowBlur）
        const half = ((p.len ?? 60) / 2) * (0.55 + 0.45 * (1 - k));
        const dx = Math.cos(p.ang ?? 0) * half;
        const dy = Math.sin(p.ang ?? 0) * half;
        ctx.lineCap = 'round';
        for (const [w, a, c] of [[p.size * 3, 0.25 * k, p.color], [p.size, 0.9 * k, p.color], [Math.max(1, p.size * 0.4), k, '#ffffff']] as const) {
          ctx.globalAlpha = a;
          ctx.strokeStyle = c;
          ctx.lineWidth = w * (0.4 + 0.6 * k);
          ctx.beginPath();
          ctx.moveTo(p.x - dx, y - dy);
          ctx.lineTo(p.x + dx, y + dy);
          ctx.stroke();
        }
        continue;
      }
      if (p.kind === 'bolt') {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const pts = boltPath(p.x, y, p.ang ?? 0, p.len ?? 30, p.seed ?? 0);
        for (const [w, a, c] of [[p.size * 3, 0.3 * k, p.color], [p.size, k, '#ffffff']] as const) {
          ctx.globalAlpha = a;
          ctx.strokeStyle = c;
          ctx.lineWidth = w;
          ctx.beginPath();
          pts.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
          ctx.stroke();
        }
        continue;
      }
      if (p.kind === 'ring') {
        ctx.globalAlpha = Math.min(1, k * 1.2);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1 + 4 * k;
        ctx.beginPath();
        ctx.arc(p.x, y, p.size, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      ctx.globalAlpha = p.kind === 'dust' ? 0.42 * Math.min(1, k * 1.6) : Math.min(1, p.life / 10);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 防守成功的字样
    ctx.textAlign = 'center';
    ctx.font = `italic bold 26px ${FONT}`;
    for (const c of fx.callouts) {
      ctx.globalAlpha = Math.min(1, c.t / 10);
      const y = GROUND_Y - c.y;
      ctx.lineWidth = 8;
      ctx.strokeStyle = hexAlpha(c.color, 0.3);
      ctx.strokeText(c.text, c.x, y);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000';
      ctx.strokeText(c.text, c.x, y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, y);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- HUD

  /** 能量条：两格，靠 x 对齐（左边那条从 x 往右，右边那条从 x 往左）。攒满一格的亮起来 */
  private drawMeter(meter: number, x: number, y: number, left: boolean, neon: string): void {
    const ctx = this.ctx;
    const segW = 120;
    const h = 11;
    const gap = 8;
    const per = CHAR.meterBar;
    const full = Math.floor(meter / per);
    for (let k = 0; k < CHAR.meterBars; k++) {
      const sx = left ? x + k * (segW + gap) : x - (k + 1) * segW - k * gap;
      ctx.fillStyle = 'rgba(8,6,12,0.85)';
      ctx.fillRect(sx - 2, y - 2, segW + 4, h + 4);
      const fill = Math.max(0, Math.min(1, (meter - k * per) / per));
      if (fill > 0) {
        const w = segW * fill;
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        const done = k < full;
        g.addColorStop(0, done ? '#ffffff' : hexAlpha('#ffe27a', 0.9));
        g.addColorStop(1, done ? neon : '#a8862a');
        ctx.fillStyle = g;
        ctx.fillRect(left ? sx : sx + segW - w, y, w, h);
      }
      ctx.strokeStyle = k < full ? neon : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx, y, segW, h);
      if (k < full) {
        ctx.strokeStyle = hexAlpha(neon, 0.3);
        ctx.lineWidth = 5;
        ctx.strokeRect(sx - 1, y - 1, segW + 2, h + 2);
      }
    }
    if (full > 0) {
      ctx.font = `bold 14px ${FONT}`;
      ctx.textAlign = left ? 'left' : 'right';
      const tx = left ? x + CHAR.meterBars * (segW + gap) + 4 : x - CHAR.meterBars * (segW + gap) - 4;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      const label = full >= CHAR.meterBars ? 'MAX' : `×${full}`;
      ctx.strokeText(label, tx, y + h);
      ctx.fillStyle = full >= CHAR.meterBars ? '#ff6af0' : neon;
      ctx.fillText(label, tx, y + h);
    }
  }

  private drawHud(s: GameState, fx: Fx, ui: UiState): void {
    const ctx = this.ctx;
    const barW = 500;
    const barH = 24;
    const top = 28;
    const slant = 14;
    /** 斜切的条：左边那条右端斜、右边那条左端斜（都朝中间） */
    const bar = (x: number, w: number, left: boolean) => {
      ctx.beginPath();
      if (left) {
        ctx.moveTo(x, top);
        ctx.lineTo(x + w, top);
        ctx.lineTo(x + w - slant, top + barH);
        ctx.lineTo(x, top + barH);
      } else {
        ctx.moveTo(x, top);
        ctx.lineTo(x + w, top);
        ctx.lineTo(x + w, top + barH);
        ctx.lineTo(x + slant, top + barH);
      }
      ctx.closePath();
    };
    for (let i = 0; i < 2; i++) {
      const f = s.fighters[i];
      const maxHp = s.builds[i].maxHp;
      const left = i === 0;
      const neon = (this.lastLooks?.[i]?.palette ?? PALETTES[i]).neon;
      const x = left ? 60 : VIEW_W - 60 - barW;
      // 底框
      ctx.fillStyle = 'rgba(8,6,12,0.82)';
      bar(x - 4, barW + 8, left);
      ctx.fill();
      ctx.fillStyle = '#2a0e16';
      bar(x, barW, left);
      ctx.fill();
      ctx.save();
      bar(x, barW, left);
      ctx.clip();
      const trailW = (Math.min(fx.hpTrail[i], maxHp) / maxHp) * barW;
      const hpW = (f.hp / maxHp) * barW;
      // 血条从靠近中间的一侧保留
      ctx.fillStyle = '#ff3b5c';
      ctx.fillRect(left ? x + barW - trailW : x, top, trailW, barH);
      const g = ctx.createLinearGradient(0, top, 0, top + barH);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.25, neon);
      g.addColorStop(1, shadeHex(neon, 0.55));
      ctx.fillStyle = g;
      ctx.fillRect(left ? x + barW - hpW : x, top, hpW, barH);
      // 分格刻度
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let k = 1; k < 20; k++) ctx.fillRect(x + (barW * k) / 20, top, 2, barH);
      ctx.restore();
      // 霓虹边框：宽而透明 + 细而亮
      bar(x - 2, barW + 4, left);
      ctx.strokeStyle = hexAlpha(neon, 0.25);
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = neon;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = `bold 18px ${FONT}`;
      ctx.textAlign = left ? 'left' : 'right';
      const name = left ? ui.p1Label : ui.p2Label;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(name, left ? x : x + barW, top + barH + 24);
      ctx.fillStyle = '#f2f4ff';
      ctx.fillText(name, left ? x : x + barW, top + barH + 24);
      // 耐久格子跟在名字后面：名字长（英文）时往后挪，不压字
      const gap = Math.max(96, Math.ceil(ctx.measureText(name).width) + 14);
      this.drawGearHud(s, i, left ? x + gap : x + barW - gap, top + barH + 9, left, neon);
      this.drawRadarHud(s, i, left ? x + barW - 62 : x + 62, top + barH + 16);
      this.drawMeter(f.meter, left ? x : x + barW, top + barH + 38, left, neon);
      if (ui.spectator) this.drawSpectatorHud(ui.spectator.sides[i], ui.spectator.keys[i], left ? x : x + barW, top + barH + 54, left, neon);
      // 回合胜场：菱形灯
      for (let w = 0; w < 2; w++) {
        const cx = left ? x + barW - 18 - w * 22 : x + 18 + w * 22;
        const cy = top + barH + 18;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 7);
        ctx.lineTo(cx + 7, cy);
        ctx.lineTo(cx, cy + 7);
        ctx.lineTo(cx - 7, cy);
        ctx.closePath();
        const won = w < f.roundWins;
        if (won) {
          ctx.strokeStyle = hexAlpha(neon, 0.3);
          ctx.lineWidth = 6;
          ctx.stroke();
        }
        ctx.fillStyle = won ? neon : 'rgba(255,255,255,0.1)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // 计时器：六边形框
    const tx = VIEW_W / 2;
    ctx.beginPath();
    ctx.moveTo(tx - 30, 16);
    ctx.lineTo(tx + 30, 16);
    ctx.lineTo(tx + 42, 44);
    ctx.lineTo(tx + 30, 72);
    ctx.lineTo(tx - 30, 72);
    ctx.lineTo(tx - 42, 44);
    ctx.closePath();
    ctx.fillStyle = 'rgba(8,6,12,0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,60,170,0.3)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = '#ff3caa';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = `bold 38px Consolas, ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = s.timer < 10 * 60 ? '#ff3b5c' : '#ffffff';
    ctx.fillText(String(Math.ceil(s.timer / 60)).padStart(2, '0'), tx, 58);

    // 连击提示
    const c = fx.combo;
    if (c && c.count >= 2) {
      const left = c.attacker === 0;
      const x = left ? 60 : VIEW_W - 60;
      ctx.textAlign = left ? 'left' : 'right';
      ctx.font = `italic bold 44px ${FONT}`;
      ctx.fillStyle = '#ffd166';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 5;
      const t = `${c.count} HITS`;
      ctx.strokeText(t, x, 230);
      ctx.fillText(t, x, 230);
      ctx.font = `bold 18px ${FONT}`;
      ctx.fillStyle = '#fff';
      ctx.fillText(tr(`伤害 ${c.damage}`, `Damage ${c.damage}`), x, 256);
    }
  }

  protected banner(text: string, y: number, size: number, color: string): void {
    const ctx = this.ctx;
    ctx.font = `bold ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = Math.max(3, size / 8);
    ctx.strokeStyle = '#000';
    ctx.fillStyle = color;
    ctx.strokeText(text, VIEW_W / 2, y);
    ctx.fillText(text, VIEW_W / 2, y);
  }

  private drawAnnouncer(s: GameState): void {
    if (s.phase === 'intro') {
      if (s.phaseFrame < INTRO_FRAMES - 25) this.banner(`ROUND ${s.round}`, 300, 72, '#fff');
      else this.banner('FIGHT!', 300, 90, '#ffd166');
    } else if (s.phase === 'fight' && s.phaseFrame < 30) {
      this.banner('FIGHT!', 300, 90, '#ffd166');
    } else if (s.phase === 'roundEnd') {
      const ko = s.fighters.some((f) => f.hp === 0);
      if (s.phaseFrame < 90) this.banner(ko ? 'K.O.' : 'TIME', 300, 96, '#ff5e5e');
      else this.banner(s.winner < 0 ? 'DRAW' : `P${s.winner + 1} WIN`, 300, 72, '#fff');
    } else if (s.phase === 'matchEnd') {
      const w = s.fighters[0].roundWins > s.fighters[1].roundWins ? 1 : 2;
      this.banner(tr(`P${w} 赢得比赛！`, `P${w} WINS THE MATCH!`), 300, 72, '#ffd166');
    }
  }

  private drawDebugPanel(s: GameState): void {
    const ctx = this.ctx;
    ctx.font = `13px Consolas, ${FONT}`;
    for (let i = 0; i < 2; i++) {
      const f = s.fighters[i];
      const lines = [
        `P${i + 1} ${f.state} f${f.stateFrame}${f.stun ? ` stun ${f.stun}` : ''}${f.hitstop ? ` hitstop ${f.hitstop}` : ''}`,
        f.move
          ? `${moveOf(s.builds[i], f.move.id).name} f${f.move.frame} [${movePhase(moveOf(s.builds[i], f.move.id), f.move.frame)}]${f.move.contact ? tr(' 已接触', ' contact') : ''}`
          : '—',
        `x ${(f.x / SUB).toFixed(1)}  y ${(f.y / SUB).toFixed(1)}  hp ${f.hp}`,
      ];
      const x = i === 0 ? 20 : VIEW_W - 300;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(x - 6, 96, 286, 62);
      ctx.fillStyle = '#9ef0b5';
      ctx.textAlign = 'left';
      lines.forEach((l, k) => ctx.fillText(l, x, 113 + k * 18));
    }
    const adv = s.adv;
    if (adv.result !== null) {
      const sign = adv.result > 0 ? '+' : '';
      const label = adv.resultKind === 'hit' ? tr('命中', 'on hit') : tr('被防', 'on block');
      ctx.font = `bold 16px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = adv.result >= 0 ? '#9ef0b5' : '#ff8a8a';
      ctx.fillText(tr(`帧优势（${label}）：${sign}${adv.result}`, `Frame advantage (${label}): ${sign}${adv.result}`), VIEW_W / 2, 96);
    }
  }
}

/** 出带 wield 标记的招式时，换成「武器在出招那只手上」的外观 */
/** 表情：看角色在干什么（纯表现）。防御、起身、平时都是平常的脸 */
export function moodOf(f: Fighter, won = false): Mood | undefined {
  if (won) return 'win';
  switch (f.state) {
    case 'knockdown':
    case 'ko':
      return 'down';
    case 'hitstun':
    case 'airHit':
    case 'thrown':
      return 'hurt';
    case 'attack':
      return 'attack';
    default:
      return undefined;
  }
}

/** 现在哪只手上拿着武器（没拿 = undefined） */
function wieldHandOf(f: Fighter, b: FighterBuild, look: FighterLook): 'hand_R' | 'hand_L' | undefined {
  // 被动「格挡」：防御的时候盾挂到手上
  if (f.state === 'blockstun' && b.passives.includes('shield_guard')) return 'hand_R';
  if (!f.move || !moveOf(b, f.move.id).wield) return undefined;
  return clipMeta(moveAnim(moveOf(b, f.move.id), 0, look.stance.clips).clip).strike === 'arm_L' ? 'hand_L' : 'hand_R';
}

function equipFor(f: Fighter, b: FighterBuild, look: FighterLook) {
  const hand = wieldHandOf(f, b, look);
  if (!hand) return look.equip;
  // 变形枪：招式点名了形态（长狙、炮）就用那一套
  const form = f.move ? moveOf(b, f.move.id).wieldForm : undefined;
  const held = (form && look.forms?.[form]) || look.wield;
  return held[hand];
}

/** 整数哈希（画电光用：同一帧同一个种子画出来一样，不闪得乱七八糟） */
function hash(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** 一道折线电光：从 (x, y) 往 ang 方向 len 长，分 5 段，每个折点往两边随机偏一点 */
function boltPath(x: number, y: number, ang: number, len: number, seed: number): [number, number][] {
  const pts: [number, number][] = [[x, y]];
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  for (let j = 1; j <= 5; j++) {
    const t = (len * j) / 5;
    const off = j === 5 ? 0 : ((hash(seed * 11 + j) % 100) / 100 - 0.5) * len * 0.45;
    pts.push([x + c * t - sn * off, y + sn * t + c * off]);
  }
  return pts;
}
