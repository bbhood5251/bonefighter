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
 * yaw（绕竖轴的转身角度，度：0 = 侧身朝前，180 = 转过去朝后，360 = 转回来；只影响怎么画，见 rig.ts）
 */
export type Pose = Record<string, number>;

export interface BoneWorld {
  x: number;
  y: number;
  angle: number;
  length: number;
}

export type SolvedSkeleton = Record<string, BoneWorld>;

const RAD = Math.PI / 180;

/** 前向运动学：以骨盆为原点求出每根骨骼的世界变换 */
export function solvePose(pose: Pose): SolvedSkeleton {
  const out: SolvedSkeleton = {};
  for (const b of BONES) {
    const local = pose[b.name] ?? b.rest;
    if (!b.parent) {
      out[b.name] = { x: 0, y: 0, angle: local, length: b.length };
      continue;
    }
    const p = out[b.parent];
    const t = (b.at ?? 1) * p.length;
    out[b.name] = {
      x: p.x + Math.cos(p.angle * RAD) * t,
      y: p.y + Math.sin(p.angle * RAD) * t,
      angle: p.angle + local,
      length: b.length,
    };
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

function thickness(a: Attachment): number {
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
