// 标准人形骨骼：所有角色共用同一套拓扑，装备与动作因此可以通用。
// 角度单位为度，屏幕坐标系（y 向下，正角度为顺时针）。角色默认面朝右（+x）。
// 命名约定：_R = 靠近镜头的前侧肢体，_L = 远侧肢体（画在身体后面）。

export interface BoneDef {
  name: string;
  parent: string | null;
  length: number;
  /** 默认局部角度 */
  rest: number;
  /** 挂在父骨骼上的位置（0 = 起点，1 = 末端，默认 1） */
  at?: number;
}

export const BONES: readonly BoneDef[] = [
  { name: 'pelvis', parent: null, length: 0, rest: 0 },
  { name: 'torso', parent: 'pelvis', length: 46, rest: -90 },
  { name: 'neck', parent: 'torso', length: 8, rest: 0 },
  { name: 'head', parent: 'neck', length: 24, rest: 0 },
  { name: 'back', parent: 'torso', length: 0, rest: 180, at: 0.55 },
  { name: 'upper_arm_L', parent: 'torso', length: 27, rest: 180, at: 0.92 },
  { name: 'forearm_L', parent: 'upper_arm_L', length: 25, rest: 0 },
  { name: 'hand_L', parent: 'forearm_L', length: 9, rest: 0 },
  { name: 'upper_arm_R', parent: 'torso', length: 27, rest: 180, at: 0.92 },
  { name: 'forearm_R', parent: 'upper_arm_R', length: 25, rest: 0 },
  { name: 'hand_R', parent: 'forearm_R', length: 9, rest: 0 },
  { name: 'thigh_L', parent: 'pelvis', length: 40, rest: 90 },
  { name: 'shin_L', parent: 'thigh_L', length: 40, rest: 0 },
  { name: 'foot_L', parent: 'shin_L', length: 16, rest: -90 },
  { name: 'thigh_R', parent: 'pelvis', length: 40, rest: 90 },
  { name: 'shin_R', parent: 'thigh_R', length: 40, rest: 0 },
  { name: 'foot_R', parent: 'shin_R', length: 16, rest: -90 },
];

const BONE_MAP: Record<string, BoneDef> = Object.fromEntries(BONES.map((b) => [b.name, b]));

export function restAngle(name: string): number {
  return BONE_MAP[name]?.rest ?? 0;
}

/**
 * 姿势：骨骼名 → 局部角度；另有 rootX / rootY（根节点偏移，像素，仅视觉）和
 * yaw（绕竖轴的转身角度，度：0 = 侧身朝前，90 = 正对镜头，180 = 转过去朝后，270 = 背对镜头，360 = 转回来；
 * 只影响怎么画，见下面的 projectSkeleton 和 rig.ts）。
 * 每根骨骼还可以写两个值（都只影响画面，不写就和没有一样）：
 * 「骨骼名_len」= 伸缩，长度乘多少（1 = 原长；出拳那一帧前臂 1.2、蓄力时躯干 0.92 这样用）；
 * 「骨骼名_dep」= 纵深角，这根骨骼朝镜头倾斜多少度（正 = 朝镜头，负 = 离开镜头，±85 以内）：
 * 侧面看它按 cos 缩短，转过身来看才显出它往前 / 往后伸了多少
 */
export type Pose = Record<string, number>;

export const lenKey = (bone: string): string => `${bone}_len`;
export const depKey = (bone: string): string => `${bone}_dep`;
/** 是不是伸缩 / 纵深角的键（不是角度，插值和叠加站姿时不能按角度算） */
export const isShapeKey = (key: string): boolean => key.endsWith('_len') || key.endsWith('_dep');
/** 姿势里没写这个键时当它是多少：伸缩 1、纵深角 0、骨骼角度是默认角度 */
export function poseRest(key: string): number {
  return key.endsWith('_len') ? 1 : key.endsWith('_dep') ? 0 : restAngle(key);
}
/** 纵深角最多这么多度（到 90 骨骼在侧面就缩没了） */
export const MAX_DEPTH = 85;

export interface BoneWorld {
  x: number;
  y: number;
  angle: number;
  /** 在侧面（纸面）里的长度：已经乘了伸缩、按纵深角缩短过 */
  length: number;
  /** 起点离纸面多远（像素，正 = 靠镜头）。没有纵深角时不写 */
  z?: number;
  /** 这根骨骼朝镜头伸出去多远（像素）。没有纵深角时不写 */
  dz?: number;
}

export type SolvedSkeleton = Record<string, BoneWorld>;

const RAD = Math.PI / 180;

/** 前向运动学：以骨盆为原点求出每根骨骼的世界变换 */
export function solvePose(pose: Pose): SolvedSkeleton {
  const out: SolvedSkeleton = {};
  for (const b of BONES) {
    const local = pose[b.name] ?? b.rest;
    const full = b.length * (pose[lenKey(b.name)] ?? 1);
    const dep = Math.min(MAX_DEPTH, Math.max(-MAX_DEPTH, pose[depKey(b.name)] ?? 0));
    const length = dep ? full * Math.cos(dep * RAD) : full;
    const p = b.parent ? out[b.parent] : null;
    const at = b.at ?? 1;
    const t = p ? at * p.length : 0;
    const w: BoneWorld = p
      ? { x: p.x + Math.cos(p.angle * RAD) * t, y: p.y + Math.sin(p.angle * RAD) * t, angle: p.angle + local, length }
      : { x: 0, y: 0, angle: local, length };
    const z = p ? (p.z ?? 0) + at * (p.dz ?? 0) : 0;
    if (z) w.z = z;
    if (dep) w.dz = full * Math.sin(dep * RAD);
    out[b.name] = w;
  }
  return out;
}

// ---------------------------------------------------------------- 插槽与附件

export type Paint = 'gi' | 'pants' | 'skin' | 'glove' | 'shoe' | 'belt';

/**
 * 附件 = 挂在骨骼局部空间里的图形。M1 用程序绘制的占位身体；
 * M2 的装备就是在同一插槽上叠加 kind: 'image' 的附件（锚点/偏移/缩放）。
 */
export type Attachment =
  | { kind: 'limb'; width: number; paint: Paint }
  | { kind: 'torso'; bottom: number; top: number; paint: Paint }
  | { kind: 'hips'; width: number; height: number; paint: Paint }
  | { kind: 'head'; radius: number }
  | { kind: 'hand'; radius: number; paint: Paint }
  | { kind: 'foot'; height: number; paint: Paint };

export interface SlotDef {
  /** 插槽名即装备部位名 */
  name: string;
  bone: string;
  /** 远侧肢体加暗处理 */
  far: boolean;
  attachment: Attachment | null;
}

/** 数组顺序即绘制顺序（先画的在后面） */
export const SLOTS: readonly SlotDef[] = [
  { name: 'back', bone: 'back', far: true, attachment: null },
  { name: 'upper_arm_L', bone: 'upper_arm_L', far: true, attachment: { kind: 'limb', width: 13, paint: 'gi' } },
  { name: 'forearm_L', bone: 'forearm_L', far: true, attachment: { kind: 'limb', width: 11, paint: 'skin' } },
  { name: 'hand_L', bone: 'hand_L', far: true, attachment: { kind: 'hand', radius: 7, paint: 'glove' } },
  { name: 'thigh_L', bone: 'thigh_L', far: true, attachment: { kind: 'limb', width: 17, paint: 'pants' } },
  { name: 'shin_L', bone: 'shin_L', far: true, attachment: { kind: 'limb', width: 14, paint: 'pants' } },
  { name: 'foot_L', bone: 'foot_L', far: true, attachment: { kind: 'foot', height: 9, paint: 'shoe' } },
  { name: 'neck', bone: 'neck', far: false, attachment: { kind: 'limb', width: 10, paint: 'skin' } },
  { name: 'torso', bone: 'torso', far: false, attachment: { kind: 'torso', bottom: 30, top: 40, paint: 'gi' } },
  { name: 'pelvis', bone: 'pelvis', far: false, attachment: { kind: 'hips', width: 34, height: 18, paint: 'belt' } },
  { name: 'head', bone: 'head', far: false, attachment: { kind: 'head', radius: 15 } },
  { name: 'thigh_R', bone: 'thigh_R', far: false, attachment: { kind: 'limb', width: 17, paint: 'pants' } },
  { name: 'shin_R', bone: 'shin_R', far: false, attachment: { kind: 'limb', width: 14, paint: 'pants' } },
  { name: 'foot_R', bone: 'foot_R', far: false, attachment: { kind: 'foot', height: 9, paint: 'shoe' } },
  { name: 'upper_arm_R', bone: 'upper_arm_R', far: false, attachment: { kind: 'limb', width: 13, paint: 'gi' } },
  { name: 'forearm_R', bone: 'forearm_R', far: false, attachment: { kind: 'limb', width: 11, paint: 'skin' } },
  { name: 'hand_R', bone: 'hand_R', far: false, attachment: { kind: 'hand', radius: 7, paint: 'glove' } },
];

const otherSide = (n: string): string => (n.endsWith('_L') ? `${n.slice(0, -1)}R` : n.endsWith('_R') ? `${n.slice(0, -1)}L` : n);

/**
 * 转过身（yaw 在 90°~270°）时的绘制顺序：左右肢体对调——原来靠镜头的 _R 画到后层并压暗，_L 画到前层。
 * 每个位置上换成另一侧的插槽，明暗沿用这个位置原来的
 */
export const SLOTS_TURNED: readonly SlotDef[] = SLOTS.map((s) => ({ ...SLOTS.find((o) => o.name === otherSide(s.name))!, far: s.far }));

export function thickness(a: Attachment): number {
  switch (a.kind) {
    case 'limb':
      return a.width / 2;
    case 'torso':
      return Math.max(a.bottom, a.top) / 2;
    case 'hips':
      return a.height / 2;
    case 'head':
    case 'hand':
      return a.radius;
    case 'foot':
      return a.height / 2;
  }
}

/** 骨架最低点（相对骨盆，y 向下为正），用于把着地姿势贴到地面 */
export function lowestPoint(sk: SolvedSkeleton): number {
  let max = -Infinity;
  for (const slot of SLOTS) {
    if (!slot.attachment) continue;
    const b = sk[slot.bone];
    const pad = thickness(slot.attachment);
    const ey = b.y + Math.sin(b.angle * RAD) * b.length;
    max = Math.max(max, b.y + pad, ey + pad);
  }
  return max;
}

// ---------------------------------------------------------------- 转身：把侧面的骨架投影成转过一个角度的样子

/** 肩、胯离身体中线的距离（像素）。_R 在靠镜头的一侧。转身时两边的手脚因此左右分开 */
const SHOULDER_HALF = 16;
const HIP_HALF = 10;

function sideOffset(bone: string): number {
  const side = bone.endsWith('_R') ? 1 : bone.endsWith('_L') ? -1 : 0;
  if (!side) return 0;
  return side * (/arm|hand/.test(bone) ? SHOULDER_HALF : HIP_HALF);
}

/** 有厚度的部位（不是细长的肢体）：转过去不会变薄，而是换成斜向 / 背面的画法 */
const VOLUME = new Set(['pelvis', 'torso', 'neck', 'head', 'back']);

export interface YawView {
  yaw: number;
  cos: number;
  sin: number;
  /** 没转身（或正好转回来）：按原来的侧面画 */
  flat: boolean;
  /** 朝向反了（90°~270°）：左右肢体对调前后层 */
  turned: boolean;
  /** 偏离侧面超过约 9°：躯干、头和装备换成 45 度的画法 / 图片（各站姿平时就斜对着镜头，所以门槛很低） */
  quarter: boolean;
  /** 背朝镜头的那半圈（180°~360°）：斜向画法里不画脸和胸口 */
  back: boolean;
  /** 有厚度的部位的横向宽度倍率：侧面是 1，越转向正面越宽（正面比侧面宽 15%），中间平滑过渡 */
  wide: number;
}

const QUARTER_SIN = 0.15;

export function yawView(yaw = 0): YawView {
  const r = yaw * RAD;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const flat = Math.abs(sin) < 1e-4 && cos > 0;
  const quarter = Math.abs(sin) > QUARTER_SIN;
  return {
    yaw, cos, sin, flat,
    turned: cos < 0,
    quarter,
    back: sin < -QUARTER_SIN,
    wide: quarter ? Math.hypot(cos, 1.15 * sin) : 1,
  };
}

/** 投影后的骨骼：位置、角度、长度都已经是转身后的；along / lateral 是画图片和身体部件时沿骨骼、垂直骨骼的缩放 */
export interface BoneView extends BoneWorld {
  along: number;
  lateral: number;
}

/** 肢体正对镜头时最短缩到原长的多少（缩成 0 的话装备图就看不见了） */
const MIN_FORESHORTEN = 0.28;
/** 脚是横着的骨骼，正对镜头时缩得最狠：鞋从正面看也有一只鞋那么宽，缩到 0.28 就成了一根细条 */
const MIN_FORESHORTEN_FOOT = 0.6;
const minShorten = (bone: string): number => (bone.startsWith('foot_') ? MIN_FORESHORTEN_FOOT : MIN_FORESHORTEN);

/**
 * 侧面的骨架（x 向前、y 向下）绕竖轴转 yaw 之后在屏幕上的样子：
 * 关节的 x 乘 cos，再按肩 / 胯的侧向偏移乘 sin 分开；骨骼方向跟着投影——朝镜头的肢体变短，转过去的整根翻面。
 * 肢体的粗细不变（圆柱从哪个角度看都一样粗），有厚度的部位用 wide。
 */
export function projectSkeleton(sk: SolvedSkeleton, v: YawView): Record<string, BoneView> {
  const out: Record<string, BoneView> = {};
  const sign = v.turned ? -1 : 1;
  for (const b of BONES) {
    const w = sk[b.name];
    // 骨骼真正的长度（伸缩过、还没按纵深角缩短）；画在上面的图先按伸缩拉长 / 压扁，再按「看上去短了多少」缩
    const dz = w.dz ?? 0;
    const full = dz ? Math.hypot(w.length, dz) : w.length;
    const stretch = b.length > 0 ? full / b.length : 1;
    if (v.flat) {
      const k = full > 0 ? w.length / full : 1;
      out[b.name] = { ...w, along: (k < 1 ? Math.max(k, minShorten(b.name)) : 1) * stretch, lateral: 1 };
      continue;
    }
    const a = w.angle * RAD;
    // 屏幕上的 x = 侧面的 x 乘 cos，减去离纸面的距离乘 sin（靠镜头的一侧转过来往后退）
    const ux = Math.cos(a) * v.cos;
    const dy = Math.sin(a);
    const dx = full > 0 ? ux * w.length - dz * v.sin : ux;
    const len = full > 0 ? Math.hypot(dx, dy * w.length) : 0;
    const k = full > 0 ? len / full : Math.hypot(ux, dy);
    const volume = VOLUME.has(b.name);
    const along = b.name === 'pelvis' ? v.wide : Math.max(k, minShorten(b.name)) * stretch;
    out[b.name] = {
      x: w.x * v.cos - (sideOffset(b.name) + (w.z ?? 0)) * v.sin,
      y: w.y,
      angle: k > 1e-6 ? Math.atan2(full > 0 ? dy * w.length : dy, dx) / RAD : w.angle,
      length: len,
      along,
      lateral: sign * (volume && b.name !== 'pelvis' ? v.wide : 1),
    };
  }
  return out;
}
