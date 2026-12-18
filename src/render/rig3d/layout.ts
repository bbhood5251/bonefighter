import type { EquipLayer, EquipPart, EquipView } from '../../equipment/types';
import type { BodyShape } from '../../data/bodies';
import { gearFit } from '../rig';
import { BONES, type SolvedSkeleton } from '../skeleton';

// 3D 人物画法里不依赖 three.js 的那一半：每根骨骼摆在哪、每个插槽该画哪些模型。
// 单独放一个文件，一是能进单元测试（测试环境没有 WebGL），二是不把 three.js 拖进首屏包。
// 坐标约定见 docs/fighter-3d-handoff.md 第 4 节：1 单位 = 1 游戏像素，3D 里 +Y 朝上、+Z 朝镜头。

const RAD = Math.PI / 180;

/** 肩、胯离身体中线的距离，和 2D 转身时的侧向偏移一致（skeleton.ts 的 SHOULDER_HALF / HIP_HALF） */
export const SHOULDER_HALF = 16;
export const HIP_HALF = 10;

/** 身体基础模型：没有装备模型代替的插槽画它里面同名的节点 */
export const BODY_URL = '/equipment3d/body.glb';

/** 每根骨骼在「人」这个组里的摆法（人这个组再整体绕 Y 转 -yaw） */
export interface BonePlace {
  /** 关节位置（3D 坐标：y 朝上、z 朝镜头） */
  x: number;
  y: number;
  z: number;
  /** 绕 Z 转多少弧度（= -游戏角度） */
  rot: number;
  /** 远侧（_L）的段：模型按 _R 侧做，这里沿 Z 镜像 */
  mirror: boolean;
  /** 纵深角（弧度，正 = 朝镜头倾斜）：先朝镜头倾这么多，再绕 Z 转 rot。姿势没写纵深角时是 0 */
  tilt: number;
  /** 伸缩：模型沿骨骼方向拉长 / 压扁多少。姿势没写伸缩时是 1 */
  stretch: number;
}

export function sideOf(bone: string): number {
  const side = bone.endsWith('_R') ? 1 : bone.endsWith('_L') ? -1 : 0;
  if (!side) return 0;
  return side * (/arm|hand/.test(bone) ? SHOULDER_HALF : HIP_HALF);
}

export function placeBones(sk: SolvedSkeleton): Record<string, BonePlace> {
  const out: Record<string, BonePlace> = {};
  for (const b of BONES) {
    const w = sk[b.name];
    const dz = w.dz ?? 0;
    const full = dz ? Math.hypot(w.length, dz) : w.length;
    out[b.name] = {
      x: w.x, y: -w.y, z: sideOf(b.name) + (w.z ?? 0), rot: -w.angle * RAD, mirror: b.name.endsWith('_L'),
      tilt: dz ? Math.atan2(dz, w.length) : 0,
      stretch: b.length > 0 ? full / b.length : 1,
    };
  }
  return out;
}

/** 关节转身后在屏幕上的位置（游戏坐标：y 朝下）。和 2D 的 projectSkeleton 对得上，测试用它核对 */
export function screenOf(p: BonePlace, yaw: number): { x: number; y: number } {
  const r = yaw * RAD;
  return { x: p.x * Math.cos(r) - p.z * Math.sin(r), y: -p.y };
}

const LAYERS: readonly EquipLayer[] = ['behind', 'under', 'body', 'over', 'front'];

/** 画身体的插槽（骨骼名）。back 只是挂点，没有身体 */
export const BODY_SLOTS: readonly string[] = BONES.map((b) => b.name).filter((n) => n !== 'back');
export const ALL_SLOTS: readonly string[] = BONES.map((b) => b.name);

export interface SlotPlan {
  slot: string;
  /** 要画的装备部件（都带 model） */
  parts: EquipPart[];
  /** 这一段还画不画基础身体（body.glb 里的同名节点） */
  base: boolean;
}

/**
 * 一个插槽里画哪些模型：
 * - attach 的部件都画
 * - replace 的部件：装备的（图层不是 body）优先；没有装备的 replace 时才画外观（躯体 / 脸，图层 body）的
 *   ——外观就是「这个角色的身体」，装备的 replace 代替的就是它，两个都画会叠在一起
 * - 一个 replace 都没有：画基础身体
 * - 罩住整个头的头盔（hidesHair 且不是发型）：发型部位的部件不画
 */
export function planSlot(equip: EquipView | null, slot: string): SlotPlan {
  const eq = equip?.[slot];
  const all = eq ? LAYERS.flatMap((l) => eq[l].map((p) => ({ p, skin: l === 'body' }))) : [];
  const modeled = all.filter((e) => e.p.model?.url);
  const helmet = slot === 'head' && all.some((e) => e.p.hidesHair && !e.p.hair);
  const attach = modeled.filter((e) => e.p.model!.mode === 'attach' && !(helmet && e.p.hair));
  const replace = modeled.filter((e) => e.p.model!.mode !== 'attach');
  const gear = replace.filter((e) => !e.skin);
  const shown = gear.length ? gear : replace;
  return { slot, parts: [...shown, ...attach].map((e) => e.p), base: !shown.length && slot !== 'back' };
}

/** 这一身的每个插槽画什么 */
export function planOutfit(equip: EquipView | null): SlotPlan[] {
  return ALL_SLOTS.map((s) => planSlot(equip, s));
}

/** 这一身要用到的模型文件（含基础身体） */
export function outfitUrls(equip: EquipView | null): string[] {
  const urls = new Set<string>();
  for (const plan of planOutfit(equip)) {
    if (plan.base) urls.add(BODY_URL);
    for (const p of plan.parts) urls.add(p.model!.url);
  }
  return [...urls];
}

/** 一身的「签名」：同一个签名的两个人可以共用一副装好的模型 */
export function outfitKey(equip: EquipView | null): string {
  return planOutfit(equip)
    .map((pl) => `${pl.base ? '+' : ''}${pl.parts.map((p) => `${p.model!.url}#${p.model!.node ?? ''}${p.hair ? 'h' : ''}`).join(',')}`)
    .join('|');
}

/**
 * 第一版的限制：头必须是模型（脸这个外观部位带模型）。代码画的脸 / 玩家捏的脸（Palette.face）在 3D 里还没有对应的画法，
 * 这样的角色继续用 2D——包括什么都没穿的
 */
export function headModeled(equip: EquipView | null): boolean {
  return planSlot(equip, 'head').parts.some((p) => p.model!.mode !== 'attach');
}

/** 这一段模型在垂直于骨骼的两个方向（厚度、左右）按体型缩多少。和 2D 的 gearFit 同一套倍率 */
export function slotFit(slot: string, body?: BodyShape): { along: number; across: number } {
  const f = gearFit(slot, body);
  return { along: f.along, across: f.across };
}
