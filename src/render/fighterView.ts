import type { EquipLayer, EquipPart, EquipView } from '../equipment/types';
import { drawRig, type Palette, type RigOptions } from './rig';
import type { SolvedSkeleton } from './skeleton';

// 人物绘制的入口：对战、主菜单、立绘都从这里画人，不直接调 drawRig。
// 现在只有一个画法（rig.ts 的 2D 骨骼贴图）。以后的 3D 画法实现 FighterBackend、用 registerFighterBackend 登记，
// 这里按「这一身能不能用 3D 画」逐个角色挑；挑不上、出错、玩家关掉了，都退回 2D。
// 给做 3D 的人看的说明在 docs/fighter-3d-handoff.md。
//
// 三个装备 / 素材编辑器（editor/、assets/studio、assets/packImport）是做 2D 图用的，仍然直接调 drawRig。

/**
 * 另一种人物画法（3D）。约定和 drawRig 完全一样，所以调用的地方不用知道画的是哪一种：
 * - 调用前 ctx 的原点在骨盆、已经按朝向镜像、按体格缩放、按倒地 / 被摔旋转好；单位是游戏像素，+x 是角色面朝的方向，+y 朝下
 * - 画完 ctx 的变换、透明度、混合方式要和进来时一样
 * - 只管画这一个人，不清画布、不画影子和特效
 */
export interface FighterBackend {
  /** 名字（调试和设置里显示用） */
  readonly id: string;
  /**
   * 这一身现在能不能画：模型都加载好了、设备撑得住。还在加载就返回 false（这一帧先用 2D 画，不许卡住等）。
   * 进来的 equip 已经保证每个部件都带 model（见 fullyModeled），不用再查
   */
  ready(equip: EquipView | null, opts: RigOptions): boolean;
  /** 画一个人。抛错的话这一帧退回 2D，并且这个画法停用到页面刷新为止 */
  draw(ctx: CanvasRenderingContext2D, sk: SolvedSkeleton, pal: Palette, equip: EquipView | null, opts: RigOptions): void;
  /** 提前告诉它接下来要画这一身（开始下载模型）。可以不实现 */
  prepare?(equip: EquipView | null, opts: RigOptions): void;
}

/** auto = 能用 3D 的角色用 3D，其余用 2D；2d = 全部用 2D（低配设备、玩家自己关掉） */
export type FighterMode = 'auto' | '2d';

const MODE_KEY = 'bf.fighterMode';

let backend: FighterBackend | null = null;
/** 3D 画法出过错：停用到页面刷新 */
let broken = false;
let mode: FighterMode | null = null;

/** 登记 3D 画法（只留最后登记的那个）。传 null = 撤掉 */
export function registerFighterBackend(b: FighterBackend | null): void {
  backend = b;
  broken = false;
}

/** 现在登记着的 3D 画法（没有 = null） */
export function fighterBackend(): FighterBackend | null {
  return backend;
}

export function fighterMode(): FighterMode {
  if (mode) return mode;
  try {
    mode = localStorage.getItem(MODE_KEY) === '2d' ? '2d' : 'auto';
  } catch {
    mode = 'auto';
  }
  return mode;
}

/** 只存在这台设备上（纯画面设置，不同步、不进联机） */
export function setFighterMode(m: FighterMode): void {
  mode = m;
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    /* 存不了就只管这一次 */
  }
}

const LAYERS: readonly EquipLayer[] = ['behind', 'under', 'body', 'over', 'front'];

/** 这一身一共几个部件、其中几个带 3D 模型 */
export function modelCoverage(equip: EquipView | null): { parts: number; modeled: number } {
  let parts = 0;
  let modeled = 0;
  const seen = new Set<EquipPart>();
  for (const slot of Object.values(equip ?? {})) {
    for (const layer of LAYERS) {
      for (const p of slot[layer] ?? []) {
        // 对称的部件在左右两个插槽里是同一个对象，只数一次
        if (seen.has(p)) continue;
        seen.add(p);
        parts++;
        if (p.model?.url) modeled++;
      }
    }
  }
  return { parts, modeled };
}

/**
 * 兜底规则：一身装备里只要有一个部件没有 3D 模型，这个角色就整个用 2D 画（不出现半 3D 半贴图）。
 * 什么都没穿也算「全有」——那就是 3D 的基础身体
 */
export function fullyModeled(equip: EquipView | null): boolean {
  const c = modelCoverage(equip);
  return c.modeled === c.parts;
}

/** 这一身这一帧会用哪种画法（'2d' 或者 3D 画法的 id）。设置界面、调试用 */
export function backendFor(equip: EquipView | null, opts: RigOptions = {}): string {
  return use3d(equip, opts) ? backend!.id : '2d';
}

function use3d(equip: EquipView | null, opts: RigOptions): boolean {
  if (!backend || broken || fighterMode() !== 'auto') return false;
  // 编辑器里的高亮、只画装备：只有 2D 画法有
  if (opts.highlight || opts.hideBody) return false;
  if (!fullyModeled(equip)) return false;
  try {
    return backend.ready(equip, opts);
  } catch {
    broken = true;
    return false;
  }
}

/** 提前准备这一身（换装、进对战前调一次）。没有 3D 画法、这一身用不上 3D 时什么都不做 */
export function prepareFighter(equip: EquipView | null, opts: RigOptions = {}): void {
  if (!backend?.prepare || broken || fighterMode() !== 'auto' || !fullyModeled(equip)) return;
  try {
    backend.prepare(equip, opts);
  } catch {
    broken = true;
  }
}

/** 画一个人。参数和约定同 drawRig（调用前 ctx 原点在骨盆、已按朝向镜像） */
export function drawFighter(ctx: CanvasRenderingContext2D, sk: SolvedSkeleton, pal: Palette, equip: EquipView | null, opts: RigOptions = {}): void {
  if (use3d(equip, opts)) {
    ctx.save();
    try {
      backend!.draw(ctx, sk, pal, equip, opts);
      ctx.restore();
      return;
    } catch (e) {
      // 出错：还原画布状态，这一帧和以后都用 2D
      ctx.restore();
      broken = true;
      console.warn('[fighterView] 3D backend failed, falling back to 2D', e);
    }
  }
  drawRig(ctx, sk, pal, equip, opts);
}
