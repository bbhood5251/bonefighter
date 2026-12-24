import type { Stats } from '../logic/build';
import { tr } from '../i18n/lang';

// 体型：角色身体本身的样子和底子。和站姿一样在配装面板里选。
// 体型带一组属性修正（加在角色本身的 10/10/10/10 上），所以是构成的一部分：联机时双方交换，各自按对方的体型算。
// shape 是画身体时用的尺寸（render/rig.ts、render/bodyFemale.ts），骨骼长度不变，动作都一样。
//
// 体格：在体型之上再调「大小」和「胖瘦」两个百分比，是真的会改判定的（logic/build.ts 的 frameGeometry）：
//   大小 —— 整个人等比放大 / 缩小：受击框、攻击框、投技距离、推挤盒一起变。大个子手长脚长但靶子大，小个子反过来
//   胖瘦 —— 只改身体的宽度：受击框和推挤盒变宽 / 变窄，攻击距离不变
// 两个都带一点属性修正（frameStats），和体型的修正加在一起。
// 存盘、联机交换的都是一个字符串「体型规格」：'lithe'，或者带体格的 'lithe:110:90'（大小 110%、胖瘦 90%）。
// 所有收体型 id 的地方（bodyById / bodyStats / itemsBuild …）都认这个规格。

export interface BodyShape {
  /** 女性体型：用另一套身体画法（发型、脸、收腰的躯干、细一些的四肢） */
  female: boolean;
  /** 发型（女性体型） */
  hair: 'ponytail' | 'bob';
  /** 四肢粗细倍率 */
  limb: number;
  /** 体格·大小：整个人的缩放倍率（1 = 原样）。渲染器画角色时用 */
  scale: number;
  /** 体格·胖瘦：身体各段在垂直骨骼方向的倍率（1 = 原样） */
  girth: number;
}

export interface Body {
  /** 体型规格：内置体型就是它的 id，带体格的是 'id:大小:胖瘦' */
  id: string;
  /** 内置体型的 id（不带体格） */
  base: string;
  /** 体格：大小 / 胖瘦，百分比整数 */
  size: number;
  girth: number;
  name: string;
  desc: string;
  /** 属性修正：加在角色本身的基础属性上 */
  stats: Stats;
  shape: BodyShape;
}

/** 体格能调的范围（百分比）和每一档的步长 */
export const FRAME_RANGE = { size: [80, 125], girth: [80, 130], step: 5 } as const;

/**
 * BOSS 专用的体格范围：规格最后带 `:boss` 的才认（如 'standard:170:120:boss'，只写在 data/kits.ts 的 BOSS 套装里）。
 * 玩家自己存的、联机对面发来的体型一律过 playerBody 去掉这个标记，夹回 FRAME_RANGE
 */
export const BOSS_FRAME_RANGE = { size: [80, 200], girth: [80, 200] } as const;

const std = { size: 100, girth: 100 };

export const BODIES: readonly Body[] = [
  {
    id: 'standard', base: 'standard', ...std, name: tr('标准', 'Standard'), desc: tr('原来的体型：不加不减', 'The original build: no bonuses, no penalties'),
    stats: { str: 0, agi: 0, end: 0, wgt: 0 },
    shape: { female: false, hair: 'ponytail', limb: 1, scale: 1, girth: 1 },
  },
  {
    id: 'lithe', base: 'lithe', ...std, name: tr('轻灵（女）', 'Lithe (F)'),
    desc: tr('纤细的女性体型，高马尾。力 -4、敏 +5、耐 -1、重量 -2：又快又远，但打得轻、不经打、容易被打飞', 'Slender female build with a high ponytail. STR -4, AGI +5, END -1, Weight -2: fast with long reach, but hits light, cannot take a beating and gets knocked flying easily'),
    stats: { str: -4, agi: 5, end: -1, wgt: -2 },
    shape: { female: true, hair: 'ponytail', limb: 0.76, scale: 1, girth: 1 },
  },
  {
    id: 'agile', base: 'agile', ...std, name: tr('矫健（女）', 'Athletic (F)'),
    desc: tr('结实一些的女性体型，短发。力 -2、敏 +3、重量 -1：比轻灵稳，比标准快', 'Sturdier female build with short hair. STR -2, AGI +3, Weight -1: steadier than Lithe, faster than Standard'),
    stats: { str: -2, agi: 3, end: 0, wgt: -1 },
    shape: { female: true, hair: 'bob', limb: 0.84, scale: 1, girth: 1 },
  },
];

export const DEFAULT_BODY = 'standard';

const clampInt = (v: unknown, [lo, hi]: readonly [number, number]): number => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 100;
};

/**
 * 体格的属性修正（全是整数）：
 * 大个子更重、力气大一点、慢一点；胖的更重更耐打、慢一点；瘦小的反过来
 */
export function frameStats(size: number, girth: number): Stats {
  // 属性只按玩家能调的范围算：BOSS 放得再大也只是样子和判定变大，强度不靠这个
  const ds = Math.min(size, FRAME_RANGE.size[1]) - 100;
  const dg = Math.min(girth, FRAME_RANGE.girth[1]) - 100;
  return {
    str: Math.trunc(ds / 10),
    agi: 0 - Math.trunc(ds / 10) - Math.trunc(dg / 10) || 0,
    end: Math.trunc(dg / 5),
    wgt: Math.trunc(ds / 5) + Math.trunc(dg / 5),
  };
}

/** 体型 id + 体格 → 体型规格 */
export function bodySpec(base: string, size = 100, girth = 100, boss = false): string {
  const b = BODIES.find((x) => x.id === base) ?? BODIES[0];
  const range = boss ? BOSS_FRAME_RANGE : FRAME_RANGE;
  const s = clampInt(size, range.size);
  const g = clampInt(girth, range.girth);
  // 没超出玩家范围的就不带 :boss，和普通规格是同一个
  const over = boss && (s > FRAME_RANGE.size[1] || g > FRAME_RANGE.girth[1] || s < FRAME_RANGE.size[0] || g < FRAME_RANGE.girth[0]);
  return s === 100 && g === 100 ? b.id : `${b.id}:${s}:${g}${over ? ':boss' : ''}`;
}

/** 玩家用的体型规格：去掉 BOSS 标记，体格夹回玩家能调的范围（存档、联机对面发来的都过这里） */
export function playerBody(id: unknown): string {
  return bodyById(typeof id === 'string' ? id.split(':').slice(0, 3).join(':') : id).id;
}

const derived = new Map<string, Body>();

/** 体型规格 → 体型（带体格的是在内置体型上算出来的一份）。不认识的当标准体型，体格超范围的夹回范围里 */
export function bodyById(id: unknown): Body {
  if (typeof id !== 'string') return BODIES[0];
  const plain = BODIES.find((b) => b.id === id);
  if (plain) return plain;
  const hit = derived.get(id);
  if (hit) return hit;
  const [baseId, size, girth, mark] = id.split(':');
  const base = BODIES.find((b) => b.id === baseId) ?? BODIES[0];
  const spec = bodySpec(base.id, size === undefined ? 100 : Number(size), girth === undefined ? 100 : Number(girth), mark === 'boss');
  if (spec === base.id) return base;
  let body = derived.get(spec);
  if (!body) {
    const [s, g] = spec.split(':').slice(1, 3).map(Number);
    const fs = frameStats(s, g);
    body = {
      ...base,
      id: spec,
      size: s,
      girth: g,
      stats: { str: base.stats.str + fs.str, agi: base.stats.agi + fs.agi, end: base.stats.end + fs.end, wgt: base.stats.wgt + fs.wgt },
      shape: { ...base.shape, scale: s / 100, girth: g / 100 },
    };
    derived.set(spec, body);
  }
  if (derived.size < 2000) derived.set(id, body);
  return body;
}

/** 体格的说明文字，如「大小 110% · 胖瘦 90%」；都是 100% 返回空串 */
export function frameLabel(b: Body): string {
  return [b.size !== 100 && tr(`大小 ${b.size}%`, `Size ${b.size}%`), b.girth !== 100 && tr(`胖瘦 ${b.girth}%`, `Girth ${b.girth}%`)].filter(Boolean).join(' · ');
}

/** 体型的属性修正，含体格的（不认识的 id 当标准体型，不加不减） */
export function bodyStats(id: unknown): Stats {
  return bodyById(id).stats;
}

const KEY_BASE = 'bf.bodies';

/** 两名玩家各自选的体型（本机保存） */
export function loadBodies(key: string = KEY_BASE): [string, string] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return [playerBody(v[0]), playerBody(v[1])];
  } catch {
    /* 用默认值 */
  }
  return [DEFAULT_BODY, DEFAULT_BODY];
}

export function saveBodies(v: readonly [string, string], key: string = KEY_BASE): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 存不了就算了 */
  }
}
