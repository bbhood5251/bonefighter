import { angleDiff, lerpAngle } from './animations';
import { BONES, solvePose, type Pose, type SolvedSkeleton } from './skeleton';

// 半物理倒地（对战里由 render/falls.ts 用，ragdoll.html 是对比页）：被打飞、倒地、KO 时，身体由质点 + 骨长约束算，关节像弹簧一样往目标姿势靠。
// 只管画面：骨盆跟着逻辑层给的位置走，不改位置、判定和倒地时间。
// 同样的输入（开始的姿势、每帧的逻辑位置、种子）算出来的结果一样，不用随机数。
//
// 坐标：角色自己的朝向，x 向前（原点随便定，和 RagdollRoot 用同一个就行）、y 向下，地面 y = 0，单位是没乘体格的像素。角度约定同 skeleton.ts。

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const SUBSTEPS = 4;
/** 手脚相对骨盆最快一帧甩多少像素 */
const MAX_WHIP = 20;

/** 打在哪：low = 扫腿，up = 往上挑，mid = 正面重击 */
export type HitStyle = 'low' | 'up' | 'mid';

/** 一个人的样子：骨骼（骨盆为原点）和骨盆的位置 */
export interface Body {
  sk: SolvedSkeleton;
  hip: { x: number; y: number };
}

/** 挨的那一下 */
export interface RagdollHit {
  style: HitStyle;
  ko: boolean;
  /** 逻辑层给的初速（像素 / 帧，x 向前、y 向上） */
  vx: number;
  vy: number;
  /** 打中的高度（离地像素） */
  hitY: number;
  /** 这一刻脚底离地多高（空中挨打时不是 0） */
  rootY?: number;
  seed: number;
}

/** 开始：被打中那一刻画着的样子 */
export interface RagdollStart extends Body, RagdollHit {
  gravity: number;
  /** 装备重量：越重落得越沉、弹得越少 */
  weight: number;
}

/** 逻辑层这一帧的位置：脚底原点，y 向上 */
export interface RagdollRoot {
  x: number;
  y: number;
  vy: number;
  grounded: boolean;
}

interface Pt { x: number; y: number; px: number; py: number; vx: number; vy: number; w: number; r: number }

// 质点：名字 = 哪根骨骼的末端（hip = 骨盆）。[质量, 碰地的半径]
const POINTS: Record<string, readonly [number, number]> = {
  hip: [3, 15], torso: [3, 17], neck: [1, 11], head: [1.3, 12],
  upper_arm_R: [0.8, 7], forearm_R: [0.5, 6], hand_R: [0.3, 6],
  upper_arm_L: [0.8, 7], forearm_L: [0.5, 6], hand_L: [0.3, 6],
  thigh_R: [1.3, 9], shin_R: [0.8, 7], foot_R: [0.3, 5],
  thigh_L: [1.3, 9], shin_L: [0.8, 7], foot_L: [0.3, 5],
};
const LIMB = BONES.filter((b) => POINTS[b.name] && b.name !== 'torso');
const ARM_AT = 0.92;

/**
 * 关节活动范围（局部角度）。大腿是相对「骨盆朝向 = 躯干 + 90」量的：90 = 伸直，越小抬得越高。
 * 膝、肘和 ik.ts 的 JOINT_LIMITS 一样只能往一个方向弯
 */
const LIMITS: Record<string, readonly [number, number]> = {
  neck: [-30, 38], head: [-18, 24],
  forearm_R: [-150, 4], forearm_L: [-150, 4], hand_R: [-45, 45], hand_L: [-45, 45],
  thigh_R: [-30, 118], thigh_L: [-30, 118], shin_R: [-3, 145], shin_L: [-3, 145],
  foot_R: [-118, -18], foot_L: [-118, -18],
};

type Target = Record<string, number>;
const pair = (ua: number, fa: number, ua2: number, fa2: number, th: number, sh: number, th2: number, sh2: number, neck: number, foot = -80): Target => ({
  upper_arm_R: ua, forearm_R: fa, hand_R: 0, upper_arm_L: ua2, forearm_L: fa2, hand_L: 0,
  thigh_R: th, shin_R: sh, foot_R: foot, thigh_L: th2, shin_L: sh2, foot_L: foot, neck, head: neck * 0.4,
});

/** 在空中往哪个样子靠 */
const AIR: Record<HitStyle, Target> = {
  // 两腿被扫起来，手往后撑
  low: pair(205, -25, 160, -35, 22, 22, 44, 34, 22),
  // 挺胸后仰，手脚拖在下面
  up: pair(150, -18, 195, -25, 98, 34, 76, 58, -20),
  // 对折：腰被顶出去，手脚留在前面
  mid: pair(88, -22, 112, -30, 34, 18, 52, 30, 30),
};

/** 躺下以后的样子。torso = 躯干的世界角度：-180 仰面，0 趴着 */
const LIE: readonly { torso: number; koOnly?: boolean; t: Target }[] = [
  // 仰躺，一条腿屈着
  { torso: -180, t: pair(165, -20, 40, -35, 42, 88, 86, 10, 6) },
  // 仰躺，摊开，一只手甩过头
  { torso: -180, t: pair(20, -20, 170, -12, 84, 8, 78, 24, -6) },
  // 蜷着
  { torso: -180, t: pair(118, -75, 100, -60, 28, 92, 44, 78, 28) },
  // 两膝都立着，手搭在肚子上
  { torso: -180, t: pair(140, -70, 175, -15, 48, 82, 60, 66, 14) },
  // 脸朝下趴着
  { torso: 0, koOnly: true, t: pair(18, -30, 165, -10, 88, 14, 80, 40, -14, -24) },
  // 趴着，一条腿蜷在身下
  { torso: 0, koOnly: true, t: pair(150, -35, 25, -45, 60, 70, 92, 6, -10, -30) },
];

function hash(n: number): number {
  let h = (n ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export class Ragdoll {
  private pts: Record<string, Pt> = {};
  private readonly torsoLen = BONES.find((b) => b.name === 'torso')!.length;
  private age = 0;
  /** 落地后过了几帧（-1 = 还在空中） */
  private landed = -1;
  private top = 0;
  private torso0 = 0;
  private air: Target = {};
  private lie: { torso: number; t: Target } = LIE[0];
  /** 预计在空中多少帧 */
  private airTime = 0;
  private readonly bounce: number;
  /** 骨盆比逻辑位置（脚底）高多少，落地时降到躺着的高度 */
  private hipStart = 0;

  constructor(private readonly o: RagdollStart) {
    const { sk, hip } = o;
    const end = (n: string): [number, number] => [sk[n].x + Math.cos(sk[n].angle * RAD) * sk[n].length, sk[n].y + Math.sin(sk[n].angle * RAD) * sk[n].length];
    for (const [n, [m, r]] of Object.entries(POINTS)) {
      const [x, y] = n === 'hip' ? [0, 0] : end(n);
      this.pts[n] = { x: hip.x + x, y: hip.y + y, px: 0, py: 0, vx: 0, vy: 0, w: 1 / m, r };
    }
    this.bounce = clamp(0.42 - o.weight * 0.012, 0.06, 0.42);
    this.hit(o);
  }

  /** 挨一下：开始时一下，空中又被打中（连段）再来一下 */
  hit(o: RagdollHit): void {
    this.torso0 = this.angleOf('torso');
    this.hipStart = Math.max(22, -this.pts.hip.y - (o.rootY ?? 0));
    this.age = 0;
    this.landed = -1;
    this.top = o.rootY ?? 0;
    const u = (k: number): number => hash(o.seed * 31 + k) * 2 - 1;
    // 每次都稍微不一样：目标姿势上每个关节偏一点
    const vary = (t: Target, amp: number): Target => Object.fromEntries(Object.entries(t).map(([k, v], i) => [k, v + u(i + 7) * amp * (/foot|hand|neck|head/.test(k) ? 0.4 : /arm/.test(k) ? 2 : 1)]));
    this.air = vary(AIR[o.style], 12);
    const pool = LIE.filter((l) => !l.koOnly || (o.ko && o.style !== 'low'));
    const lie = pool[Math.floor(hash(o.seed) * pool.length) % pool.length];
    this.lie = { torso: lie.torso + u(3) * 4, t: vary(lie.t, 9) };
    const up = Math.max(0, o.vy);
    this.airTime = Math.max(12, (up + Math.sqrt(up * up + 2 * this.o.gravity * (o.rootY ?? 0))) / this.o.gravity);
    this.push(o);
  }

  /** 被打中的瞬间：全身跟着飞，打中的那一段先甩出去 */
  private push(o: RagdollHit): void {
    const speed = Math.hypot(o.vx, o.vy);
    const kick = clamp(speed * 0.75, 7, 12);
    for (const [n, p] of Object.entries(this.pts)) {
      p.vx = o.vx * 0.8;
      p.vy = -o.vy * 0.8;
      const near = Math.exp(-(((-p.y - (o.rootY ?? 0) - o.hitY) / 34) ** 2));
      if (o.style === 'low') {
        if (/thigh|shin|foot/.test(n)) { p.vx += kick * 1.15; p.vy -= kick * 0.7; }
        if (/torso|neck|head/.test(n)) p.vx -= kick * 0.35;
      } else if (o.style === 'up') {
        if (/neck|head/.test(n)) { p.vx -= kick * 0.8; p.vy -= kick * 0.55; }
        if (n === 'torso') p.vy -= kick * 0.3;
        if (/hand|forearm|foot|shin/.test(n)) p.vy += kick * 0.45;
      } else {
        p.vx -= kick * near * 0.8;
        if (/hand|forearm|foot|shin/.test(n)) p.vx += kick * 0.4;
        if (/head/.test(n)) p.vx += kick * 0.3;
      }
    }
  }

  private angleOf(n: string): number {
    const [a, b] = [this.origin(n), this.pts[n]];
    return Math.atan2(b.y - a.y, b.x - a.x) * DEG;
  }

  private origin(n: string): { x: number; y: number } {
    const { hip, torso } = this.pts;
    if (/^upper_arm/.test(n)) return { x: hip.x + (torso.x - hip.x) * ARM_AT, y: hip.y + (torso.y - hip.y) * ARM_AT };
    if (/^thigh/.test(n) || n === 'torso') return hip;
    return this.pts[BONES.find((b) => b.name === n)!.parent!];
  }

  /** 把骨骼 n 的两头往「末端 = 起点 + (dx, dy)」拉，按质量分摊 */
  private fit(n: string, dx: number, dy: number, k: number): void {
    const b = this.pts[n];
    const a = this.origin(n);
    const ex = a.x + dx - b.x;
    const ey = a.y + dy - b.y;
    const { hip, torso } = this.pts;
    const arm = /^upper_arm/.test(n);
    const parent = arm ? null : (a as Pt);
    const wa = arm ? hip.w * (1 - ARM_AT) ** 2 + torso.w * ARM_AT ** 2 : parent!.w;
    const s = k / (wa + b.w);
    b.x += ex * s * b.w;
    b.y += ey * s * b.w;
    if (arm) {
      hip.x -= ex * s * hip.w * (1 - ARM_AT);
      hip.y -= ey * s * hip.w * (1 - ARM_AT);
      torso.x -= ex * s * torso.w * ARM_AT;
      torso.y -= ey * s * torso.w * ARM_AT;
    } else {
      parent!.x -= ex * s * parent!.w;
      parent!.y -= ey * s * parent!.w;
    }
  }

  private rod(n: string, len: number): void {
    const a = this.origin(n);
    const b = this.pts[n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    this.fit(n, (dx / d) * len, (dy / d) * len, 1);
  }

  private parentAngle(n: string): number {
    if (/^thigh/.test(n)) return this.angleOf('torso') + 90;
    return this.angleOf(BONES.find((b) => b.name === n)!.parent!);
  }

  step(root: RagdollRoot): void {
    const { o } = this;
    this.age++;
    this.top = Math.max(this.top, root.y);
    if (root.grounded && this.landed < 0) this.landed = 0;
    else if (this.landed >= 0) this.landed++;
    const down = this.landed >= 0;
    const h = 1 / SUBSTEPS;

    // 空中：骨盆跟着逻辑位置，下落时从站着的高度慢慢降到躺着的高度。落地：只轻轻把水平位置拉住
    const fall = root.vy > 0 || this.top <= 0 ? 1 : clamp(root.y / this.top, 0, 1);
    const hipH = 22 + (this.hipStart - 22) * fall;
    const g = down ? 1.35 + clamp(o.weight, 0, 30) * 0.015 : o.gravity;

    // 肌肉：空中半紧，着地那一下全松，之后慢慢靠到躺着的样子
    const settle = down ? clamp((this.landed - 3) / 9, 0, 1) : 0;
    // 手臂落在哪就是哪（力气比重力小，举不起来），腿留一点力气，膝盖才立得住
    const muscle = (n: string): number => (!down ? 0.028 : /arm|hand/.test(n) ? 0.0006 : (/shin/.test(n) ? 0.011 : 0.004) * settle + 0.0005);
    const turn = clamp(this.age / (this.airTime * 0.95), 0, 1);
    const torsoGoal = this.torso0 + angleDiff(this.torso0, this.lie.torso) * turn * turn * (3 - 2 * turn);
    const torsoK = down ? 0.02 : 0.05;
    const goal = down ? this.lie.t : this.air;

    for (let s = 0; s < SUBSTEPS; s++) {
      const hit: Record<string, number> = {};
      for (const [n, p] of Object.entries(this.pts)) {
        // 落地后腿再往下砸一点：竖着的腿不会停在半空
        p.vy += g * h * (down && this.landed > 4 && /shin|foot/.test(n) ? 1.8 : 1);
        p.px = p.x;
        p.py = p.y;
        p.x += p.vx * h;
        p.y += p.vy * h;
      }
      const { hip } = this.pts;
      if (!down) {
        hip.x += (root.x - hip.x) * 0.35;
        hip.y += (-(root.y + hipH) - hip.y) * 0.35;
      } else {
        hip.x += (root.x - hip.x) * 0.02;
      }
      // 躯干的朝向
      const ta = this.angleOf('torso');
      const tw = (ta + angleDiff(ta, torsoGoal) * torsoK) * RAD;
      this.fit('torso', Math.cos(tw) * this.torsoLen, Math.sin(tw) * this.torsoLen, 1);
      for (const b of LIMB) {
        const pa = this.parentAngle(b.name);
        const cur = angleDiff(pa, this.angleOf(b.name));
        let to = cur + angleDiff(cur, goal[b.name] ?? cur) * muscle(b.name) * (/hand|foot|neck|head/.test(b.name) ? 1.6 : 1);
        const lim = LIMITS[b.name];
        if (lim) {
          // 超出活动范围：往近的那头拉回来
          const c = clamp(to, lim[0], lim[1]);
          to = c === to ? to : cur + (c - cur) * 0.6;
        }
        const wa = (pa + to) * RAD;
        this.fit(b.name, Math.cos(wa) * b.length, Math.sin(wa) * b.length, 1);
      }
      for (let k = 0; k < 4; k++) {
        this.rod('torso', this.torsoLen);
        for (const b of LIMB) this.rod(b.name, b.length);
        for (const [n, p] of Object.entries(this.pts)) {
          if (p.y > -p.r) {
            hit[n] ??= p.vy;
            p.y = -p.r;
          }
        }
      }
      const drag = down ? 0.992 : 0.997;
      for (const [n, p] of Object.entries(this.pts)) {
        p.vx = ((p.x - p.px) / h) * drag;
        p.vy = ((p.y - p.py) / h) * drag;
        // 手脚相对骨盆甩得太快会糊成一跳
        const rx = p.vx - this.pts.hip.vx;
        const ry = p.vy - this.pts.hip.vy;
        const fast = Math.hypot(rx, ry) / MAX_WHIP;
        if (n !== 'hip' && fast > 1) {
          p.vx = this.pts.hip.vx + rx / fast;
          p.vy = this.pts.hip.vy + ry / fast;
        }
        const v = hit[n];
        if (v !== undefined) {
          // 弹一下；速度小了就不弹，免得一直抖
          p.vy = v > 1.6 ? -v * this.bounce : Math.min(0, p.vy) * 0.3;
          p.vx *= 0.8;
        }
      }
    }
  }

  /** 现在的样子 */
  body(): Body {
    const world: Record<string, number> = { torso: this.angleOf('torso') };
    world.pelvis = world.torso + 90;
    for (const b of LIMB) world[b.name] = this.angleOf(b.name);
    return { sk: fromWorld(world), hip: { x: this.pts.hip.x, y: this.pts.hip.y } };
  }
}

/** 每根骨骼的世界角度 → 骨架 */
function fromWorld(world: Record<string, number>): SolvedSkeleton {
  const pose: Pose = {};
  for (const b of BONES) if (world[b.name] !== undefined) pose[b.name] = b.parent ? angleDiff(world[b.parent], world[b.name]) : world[b.name];
  return solvePose(pose);
}

/** 从 a 过渡到 b（k = 1 就是 b） */
export function blendBody(a: Body, b: Body, k: number): Body {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const world: Record<string, number> = {};
  for (const n of Object.keys(POINTS)) if (n !== 'hip') world[n] = lerpAngle(a.sk[n].angle, b.sk[n].angle, k);
  world.pelvis = lerpAngle(a.sk.pelvis.angle, b.sk.pelvis.angle, k);
  return { sk: fromWorld(world), hip: { x: a.hip.x + (b.hip.x - a.hip.x) * k, y: a.hip.y + (b.hip.y - a.hip.y) * k } };
}

/** 整个人绕骨盆转 rot 度（被投时举着的样子） */
export function rotateBody(b: Body, rot: number): Body {
  if (!rot) return b;
  const c = Math.cos(rot * RAD);
  const s = Math.sin(rot * RAD);
  return { hip: b.hip, sk: Object.fromEntries(Object.entries(b.sk).map(([n, w]) => [n, { ...w, x: w.x * c - w.y * s, y: w.x * s + w.y * c, angle: w.angle + rot }])) };
}
