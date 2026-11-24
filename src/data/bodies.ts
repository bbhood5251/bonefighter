import type { Stats } from '../logic/build';

// 体型：角色身体本身的样子和底子。和站姿一样在配装面板里选。
// 体型带一组属性修正（加在角色本身的 10/10/10/10 上），所以是构成的一部分：联机时双方交换，各自按对方的体型算。
// shape 是画身体时用的尺寸（render/rig.ts、render/bodyFemale.ts），骨骼长度不变，所以判定框和动作都一样。

export interface BodyShape {
  /** 女性体型：用另一套身体画法（发型、脸、收腰的躯干、细一些的四肢） */
  female: boolean;
  /** 发型（女性体型） */
  hair: 'ponytail' | 'bob';
  /** 四肢粗细倍率 */
  limb: number;
}

export interface Body {
  id: string;
  name: string;
  desc: string;
  /** 属性修正：加在角色本身的基础属性上 */
  stats: Stats;
  shape: BodyShape;
}

export const BODIES: readonly Body[] = [
  {
    id: 'standard', name: '标准', desc: '原来的体型：不加不减',
    stats: { str: 0, agi: 0, end: 0, wgt: 0 },
    shape: { female: false, hair: 'ponytail', limb: 1 },
  },
  {
    id: 'lithe', name: '轻灵（女）', desc: '纤细的女性体型，高马尾。力 -4、敏 +5、耐 -1、重量 -2：又快又远，但打得轻、不经打、容易被打飞',
    stats: { str: -4, agi: 5, end: -1, wgt: -2 },
    shape: { female: true, hair: 'ponytail', limb: 0.76 },
  },
  {
    id: 'agile', name: '矫健（女）', desc: '结实一些的女性体型，短发。力 -2、敏 +3、重量 -1：比轻灵稳，比标准快',
    stats: { str: -2, agi: 3, end: 0, wgt: -1 },
    shape: { female: true, hair: 'bob', limb: 0.84 },
  },
];

export const DEFAULT_BODY = 'standard';

export function bodyById(id: unknown): Body {
  return BODIES.find((b) => b.id === id) ?? BODIES[0];
}

/** 体型的属性修正（不认识的 id 当标准体型，不加不减） */
export function bodyStats(id: unknown): Stats {
  return bodyById(id).stats;
}

const KEY_BASE = 'bf.bodies';

/** 两名玩家各自选的体型（本机保存） */
export function loadBodies(key: string = KEY_BASE): [string, string] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return [bodyById(v[0]).id, bodyById(v[1]).id];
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
