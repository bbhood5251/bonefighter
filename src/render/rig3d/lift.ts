import { BONES, type SolvedSkeleton } from '../skeleton';
import { HIP_HALF, SHOULDER_HALF } from './layout';

// 试验：把 2D 姿势换算成立体的姿势（不改动作数据，按规则补出纵深）。
// 2D 的关键帧只有「每根骨头在纸面里转多少度」，手往前伸还是往旁边伸、身体拧了多少都不知道。这里：
//   1. 手腕、脚踝、膝肘的前后上下位置照抄 2D（判定框、画面节奏都对着它们）
//   2. 只补「离镜头多远」：手越往前伸越收向身体中线（出拳打的是正前方），垂着的手在身体两侧
//   3. 哪只手更靠前，胸口就往那边拧；哪只脚更靠前，胯就往那边转；头反着转回来一点，脸还看着对手
//   4. 肩到手腕、胯到脚踝用两节 IK 解出手肘、膝盖，弯的方向参考 2D 里手肘、膝盖的位置再往外撇一点
//   5. 头、脖子、后背挂点、手、脚：照搬 2D 里和上一节的夹角
// 只给 3D 后端用（rig3d.html 的 IK 那几格），游戏里还没开。不依赖 three.js，能进单元测试。
// 坐标：3D（y 朝上、z 朝镜头），1 单位 = 1 游戏像素，和 layout.ts 的 placeBones 一样。

type V = [number, number, number];

const RAD = Math.PI / 180;

const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V): V => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : [1, 0, 0];
};
/** 绕单位轴 k 转 t 弧度（罗德里格斯公式） */
function rot(v: V, k: V, t: number): V {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 一根骨骼的摆法：关节位置 + 自己的三根轴（+X 沿骨骼，+Z 大致朝镜头那一侧） */
export interface LiftPlace {
  pos: V;
  x: V;
  y: V;
  z: V;
  /** 远侧（_L）的段：模型沿 Z 镜像 */
  mirror: boolean;
}

export interface LiftRules {
  /** 补纵深（手往中线收、脚在胯下） */
  depth: boolean;
  /** 胸口、胯、头的拧转 */
  twist: boolean;
}

const ALL_ON: LiftRules = { depth: true, twist: true };

/** 胸口最多拧多少度、手腕前后差一整条手臂时拧多少度 */
const CHEST_MAX = 38;
const CHEST_GAIN = 46;
/** 胯 */
const HIP_MAX = 24;
const HIP_GAIN = 30;
/** 胸口拧了以后头转回来多少（1 = 完全不跟着转） */
const HEAD_BACK = 0.7;
/** 手肘、膝盖往外撇（弯的方向参考点离中线是肩宽 / 胯宽的几倍） */
const ELBOW_OUT = 1.7;
const KNEE_OUT = 1.35;

/** 平放时（2D）一根骨骼的三根轴：绕 Z 转 -角度 */
function flatAxes(angle: number): { x: V; y: V; z: V } {
  const a = -angle * RAD;
  return { x: [Math.cos(a), Math.sin(a), 0], y: [-Math.sin(a), Math.cos(a), 0], z: [0, 0, 1] };
}

/** 子骨骼照搬 2D 里和父骨骼的夹角：在父骨骼自己的坐标系里绕 Z 转 */
function carry(p: { x: V; y: V; z: V }, rel: number): { x: V; y: V; z: V } {
  const a = -rel * RAD;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: add(mul(p.x, c), mul(p.y, s)), y: add(mul(p.x, -s), mul(p.y, c)), z: p.z };
}

/** 三根轴整体绕 k 转 */
function turn(f: { x: V; y: V; z: V }, k: V, t: number): { x: V; y: V; z: V } {
  return { x: rot(f.x, k, t), y: rot(f.y, k, t), z: rot(f.z, k, t) };
}

/** 沿 dir 的骨骼，Z 尽量贴着 zRef（正交化） */
function frameAlong(dir: V, zRef: V): { x: V; y: V; z: V } {
  const x = norm(dir);
  let z = sub(zRef, mul(x, dot(zRef, x)));
  if (len(z) < 1e-6) z = sub([0, 0, 1], mul(x, x[2]));
  z = norm(z);
  return { x, y: cross(z, x), z };
}

/** 两节 IK：从 s 出发、两节长 a / b，末端尽量够到 t，中间关节往 pole 那边弯。返回 [中间关节, 末端] */
export function twoBone(s: V, t: V, a: number, b: number, pole: V): [V, V] {
  const toT = sub(t, s);
  const d = clamp(len(toT), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const dir = norm(toT);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  let up = sub(sub(pole, s), mul(dir, dot(sub(pole, s), dir)));
  if (len(up) < 1e-6) up = cross(dir, [0, 0, 1]);
  up = norm(up);
  const mid = add(add(s, mul(dir, a * cosA)), mul(up, a * Math.sqrt(1 - cosA * cosA)));
  return [mid, add(s, mul(dir, d))];
}

/** 2D 骨骼起点 / 终点放到 3D（z = 0 的平面上） */
function start2(sk: SolvedSkeleton, b: string): V {
  return [sk[b].x, -sk[b].y, 0];
}
function end2(sk: SolvedSkeleton, b: string): V {
  const w = sk[b];
  const a = w.angle * RAD;
  return [w.x + Math.cos(a) * w.length, -(w.y + Math.sin(a) * w.length), 0];
}

export function liftBones(sk: SolvedSkeleton, rules: LiftRules = ALL_ON): Record<string, LiftPlace> {
  const out: Record<string, LiftPlace> = {};
  const put = (name: string, pos: V, f: { x: V; y: V; z: V }) => {
    out[name] = { pos, ...f, mirror: name.endsWith('_L') };
  };
  const U: V = [0, 1, 0];

  // 拧多少：哪只手腕更靠前胸口往哪边拧，哪只脚踝更靠前胯往哪边转（正 = 靠镜头那侧往前）
  const arm = sk.upper_arm_R.length + sk.forearm_R.length;
  const leg = sk.thigh_R.length + sk.shin_R.length;
  const hipTw = rules.twist ? clamp((HIP_GAIN * (end2(sk, 'shin_R')[0] - end2(sk, 'shin_L')[0])) / leg, -HIP_MAX, HIP_MAX) * RAD : 0;
  const chestTw = rules.twist
    ? clamp((CHEST_GAIN * (end2(sk, 'forearm_R')[0] - end2(sk, 'forearm_L')[0])) / arm + hipTw / RAD * 0.6, -CHEST_MAX, CHEST_MAX) * RAD
    : 0;

  // 胯：绕竖轴转
  const pelvis = turn(flatAxes(sk.pelvis.angle), U, hipTw);
  const p0 = start2(sk, 'pelvis');
  put('pelvis', p0, pelvis);

  // 躯干：2D 的倾斜 + 绕自己转
  let torso = flatAxes(sk.torso.angle);
  torso = turn(torso, torso.x, chestTw);
  put('torso', start2(sk, 'torso'), torso);

  // 脖子、头：照搬夹角，再反着转回来；后背挂点跟着躯干
  const along = (name: string, parent: string, f: { x: V }, at: number) =>
    add(out[parent].pos, mul(f.x, at * sk[parent].length * (BONES.find((b) => b.name === name)!.at ?? 1)));
  let neck = carry(torso, sk.neck.angle - sk.torso.angle);
  neck = turn(neck, neck.x, -chestTw * HEAD_BACK);
  put('neck', along('neck', 'torso', torso, 1), neck);
  const head = carry(neck, sk.head.angle - sk.neck.angle);
  put('head', along('head', 'neck', neck, 1), head);
  put('back', along('back', 'torso', torso, 1), carry(torso, sk.back.angle - sk.torso.angle));

  // 手臂
  for (const s of ['R', 'L'] as const) {
    const side = s === 'R' ? 1 : -1;
    const ua = `upper_arm_${s}`;
    const fa = `forearm_${s}`;
    const hd = `hand_${s}`;
    const sh = add(start2(sk, ua), mul(torso.z, side * SHOULDER_HALF));
    const w2 = end2(sk, fa);
    // 手腕离镜头多远：越往前伸越靠近中线
    const fwd = (w2[0] - start2(sk, ua)[0]) / arm;
    const k = rules.depth ? 1.1 - 0.9 * smooth(0.1, 0.8, fwd) : 1;
    const target: V = [w2[0], w2[1], side * SHOULDER_HALF * k];
    const e2 = end2(sk, ua);
    const pole: V = [e2[0], e2[1], side * SHOULDER_HALF * (rules.depth ? ELBOW_OUT : 1)];
    const [elbow, wrist] = rules.depth || rules.twist ? twoBone(sh, target, sk[ua].length, sk[fa].length, pole) : [add(e2, [0, 0, side * SHOULDER_HALF]), add(w2, [0, 0, side * SHOULDER_HALF])];
    const upper = frameAlong(sub(elbow, sh), torso.z);
    const fore = frameAlong(sub(wrist, elbow), torso.z);
    put(ua, sh, upper);
    put(fa, elbow, fore);
    put(hd, wrist, carry(fore, sk[hd].angle - sk[fa].angle));
  }

  // 腿
  for (const s of ['R', 'L'] as const) {
    const side = s === 'R' ? 1 : -1;
    const th = `thigh_${s}`;
    const sn = `shin_${s}`;
    const ft = `foot_${s}`;
    const hip = add(start2(sk, th), mul(pelvis.z, side * HIP_HALF));
    const a2 = end2(sk, sn);
    const target: V = [a2[0], a2[1], side * HIP_HALF];
    const k2 = end2(sk, th);
    const pole: V = [k2[0], k2[1], side * HIP_HALF * (rules.depth ? KNEE_OUT : 1)];
    const [knee, ankle] = rules.depth || rules.twist ? twoBone(hip, target, sk[th].length, sk[sn].length, pole) : [add(k2, [0, 0, side * HIP_HALF]), add(a2, [0, 0, side * HIP_HALF])];
    const thigh = frameAlong(sub(knee, hip), pelvis.z);
    const shin = frameAlong(sub(ankle, knee), pelvis.z);
    put(th, hip, thigh);
    put(sn, knee, shin);
    put(ft, ankle, carry(shin, sk[ft].angle - sk[sn].angle));
  }
  return out;
}
