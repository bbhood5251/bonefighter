import manifest from '../data/gearAssets.json';
import slots from '../data/gearSlots.json';
import type { EquipItem, EquipLayer, EquipPart } from './types';
import { tr } from '../i18n/lang';

// 装备素材库：图片素材和装备数据分开管理。
// 素材放在 public/gear-assets/<素材名>/（侧面图 + 45 度图 + asset.json），scripts/gear-assets.mjs 检查后
// 生成清单 src/data/gearAssets.json；装备只引用素材的名字。说明见 docs/gear-assets.md。

/** 一个骨骼插槽的画布约定：多大、挂点在哪、贴上去怎么转 */
export interface GearSlotSpec {
  name: string;
  canvas: [number, number];
  pivot: [number, number];
  rotation: number;
  layer: EquipLayer;
  symmetric: boolean;
  note: string;
}

export const GEAR_SLOTS = slots as unknown as Record<string, GearSlotSpec>;

export interface GearAsset {
  id: string;
  name: string;
  /** 画的是哪个骨骼插槽（_R 的那一侧；对称的会自动贴到 _L） */
  bone: string;
  /** 侧面图 / 45 度图的地址 */
  side: string;
  quarter?: string;
  /** 图片的像素尺寸 */
  px: [number, number];
  /** 在游戏里画多大（游戏像素）。px 比它大 = 高清图，画的时候缩回去 */
  size: [number, number];
  /** 挂点：图上对准关节的那个点（游戏像素，从图的左上角算） */
  pivot: [number, number];
  /** 风格分组（素材选择器按它筛选） */
  style: string;
  author?: string;
  tags: string[];
  thrusters?: [number, number][];
  /** library = 仓库素材库里的；online = 在线上传的；generated = scripts/gen-gear.cjs 画的原版图 */
  source?: 'library' | 'online' | 'generated';
  /** 在线素材：谁传的、什么时候改的 */
  owner?: string;
  updated?: number;
}

/** 仓库里的素材（随版本发布） */
export const LIBRARY: readonly GearAsset[] = (manifest as unknown as { assets: GearAsset[] }).assets.map((a) => ({ ...a, source: 'library' }));

let online: GearAsset[] = [];
let byId = new Map(LIBRARY.map((a) => [a.id, a]));

const ONLINE_IMAGE = /^\/api\/assets\/[a-z][a-z0-9_]*\/(side|quarter)\.(png|webp)(\?v=\d+)?$/;
const pairOf = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * 登记在线素材（服务器 /api/assets 返回的，或者上次缓存的）。只收格式对、图片地址是本站素材接口的；
 * 和仓库素材同名时在线的优先（那是管理员特意传上去替换的）。要在装备数据（data/equipment.ts）加载之前调用
 */
export function setOnlineAssets(raw: unknown): void {
  const list: GearAsset[] = [];
  for (const r of Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []) {
    if (!r || typeof r !== 'object') continue;
    const { id, bone, side, quarter, px, size, pivot } = r;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(id) || typeof bone !== 'string' || !GEAR_SLOTS[bone]) continue;
    if (typeof side !== 'string' || !ONLINE_IMAGE.test(side) || !pairOf(px) || !pairOf(size) || !pairOf(pivot) || px[0] <= 0 || size[0] <= 0) continue;
    list.push({
      id, bone, side,
      name: typeof r.name === 'string' ? r.name.slice(0, 40) : id,
      ...(typeof quarter === 'string' && ONLINE_IMAGE.test(quarter) ? { quarter } : {}),
      px, size, pivot,
      style: typeof r.style === 'string' ? r.style.slice(0, 20) : '未分类',
      ...(typeof r.author === 'string' ? { author: r.author.slice(0, 32) } : {}),
      tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string').slice(0, 12) : [],
      ...(Array.isArray(r.thrusters) && r.thrusters.every(pairOf) ? { thrusters: r.thrusters.slice(0, 4) as [number, number][] } : {}),
      source: 'online',
      ...(typeof r.owner === 'string' ? { owner: r.owner } : {}),
      ...(typeof r.updated === 'number' ? { updated: r.updated } : {}),
    });
  }
  online = list;
  byId = new Map([...LIBRARY, ...online].map((a) => [a.id, a]));
}

/** 全部素材：在线的在前，然后是仓库里的（同名的只留在线那份） */
export function library(): GearAsset[] {
  const ids = new Set(online.map((a) => a.id));
  return [...online, ...LIBRARY.filter((a) => !ids.has(a.id))];
}

export function libraryAsset(id: string): GearAsset | undefined {
  return byId.get(id);
}

/** 同一个骨骼的左右两侧算一个插槽 */
export const boneKey = (slot: string): string => slot.replace(/_L$/, '_R');

/**
 * 素材 → 贴在骨骼上的部件。高清图按 size / px 缩回游戏尺寸，挂点换算成图片像素。
 * 旋转、图层、是否对称默认取这个插槽的约定，extra 里写了就用 extra 的
 */
export function assetPart(a: GearAsset, extra: Partial<EquipPart> = {}): EquipPart {
  const spec = GEAR_SLOTS[boneKey(a.bone)];
  const k = a.px[0] / a.size[0];
  // 武器不是骨骼：预览 / 选用时挂在手上
  const slot = a.bone === 'weapon' ? 'hand_R' : a.bone;
  const px = (p: readonly [number, number]): [number, number] => [p[0] * k, p[1] * k];
  return {
    slot,
    image: a.side,
    ...(a.quarter ? { image45: a.quarter } : {}),
    pivot: px(a.pivot),
    offset: [0, 0],
    rotation: spec?.rotation ?? 0,
    scale: 1 / k,
    layer: spec?.layer ?? 'over',
    ...(spec?.symmetric ? { symmetric: true } : {}),
    ...(a.thrusters ? { thrusters: a.thrusters.map(px) } : {}),
    ...extra,
  };
}

/**
 * 设计装备时能选的全部素材：素材库里的，加上内置装备正在用的原版图（从装备数据里反推它画的是哪个插槽、挂点在哪）。
 * 同一张图只出现一次；素材库里和原版图同名的，已经把原版图顶掉了，所以原版那张不再列出
 */
export function allAssets(items: readonly EquipItem[]): GearAsset[] {
  const out: GearAsset[] = library();
  const seen = new Set(out.map((a) => a.side));
  for (const it of items) {
    for (const p of [...it.parts, ...(it.wield ?? [])]) {
      if (seen.has(p.image) || !p.image.startsWith('/equipment/')) continue;
      seen.add(p.image);
      const id = p.image.split('/').pop()!.replace(/\.svg$/, '');
      if (byId.has(id)) continue;
      const spec = GEAR_SLOTS[boneKey(p.slot)];
      out.push({
        id,
        name: `${it.name}${it.parts.length > 1 ? ` · ${spec?.name ?? p.slot}` : ''}`,
        // 握在手上的武器（slot 'hand'）不是骨骼，归到「武器」
        bone: p.slot === 'hand' ? 'weapon' : boneKey(p.slot),
        side: p.image,
        ...(p.image45 ? { quarter: p.image45 } : {}),
        // 原版图是 1:1 画的，尺寸要等图片加载了才知道；选的时候用部件自己的挂点和缩放
        px: [0, 0],
        size: [0, 0],
        pivot: p.pivot,
        style: tr('原版（赛博废土）', 'Original (cyber wasteland)'),
        tags: it.tags,
        ...(p.thrusters ? { thrusters: p.thrusters } : {}),
        source: 'generated',
      });
    }
  }
  return out;
}

/** 把素材套到一个已有的部件上（装备编辑器里选素材时用）：换图、挂点、缩放，插槽不合适时也换掉 */
export function applyAsset(p: EquipPart, a: GearAsset, items: readonly EquipItem[]): void {
  delete p.pivot45;
  delete p.image45;
  delete p.thrusters;
  if (a.source === 'generated') {
    // 原版图：照内置装备里那个部件的摆法
    const src = items.flatMap((it) => [...it.parts, ...(it.wield ?? [])]).find((x) => x.image === a.side);
    if (!src) return;
    Object.assign(p, { ...src, slot: boneKey(p.slot) === a.bone ? p.slot : src.slot, pivot: [...src.pivot], offset: [...src.offset] });
    return;
  }
  const next = assetPart(a);
  Object.assign(p, next, { slot: boneKey(p.slot) === a.bone ? p.slot : a.bone, symmetric: !!next.symmetric });
}
