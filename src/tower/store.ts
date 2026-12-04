import { dataKey, noteLocalChange } from '../account/session';
import type { EquipItem } from '../equipment/types';
import { type TowerRun, currentFloor } from './run';

// 爬塔存档：当前这一局 + 历史纪录。登录后跟着账户走（和自定义装备一样同步到服务器）。

export interface TowerRecord {
  /** 到过的最高层 */
  floor: number;
  /** 登顶次数 */
  clears: number;
  /** 开过几局 */
  runs: number;
}

export interface TowerSave {
  run: TowerRun | null;
  best: TowerRecord;
}

const KEY = 'bf.tower' as const;

export function loadTower(): TowerSave {
  const empty: TowerSave = { run: null, best: { floor: 0, clears: 0, runs: 0 } };
  try {
    const v = JSON.parse(localStorage.getItem(dataKey(KEY)) ?? 'null');
    if (!v || typeof v !== 'object') return empty;
    const run = v.run && v.run.version === 1 ? (v.run as TowerRun) : null;
    return { run, best: { ...empty.best, ...(v.best ?? {}) } };
  } catch {
    return empty;
  }
}

/** 保存，并顺手更新纪录 */
export function saveTower(save: TowerSave): void {
  if (save.run) save.best.floor = Math.max(save.best.floor, currentFloor(save.run));
  localStorage.setItem(dataKey(KEY), JSON.stringify(save));
  noteLocalChange();
}

// ---------------------------------------------------------------- 对战里的样子

/**
 * 爬塔对战里玩家的样子：mine = 照自己保存的配装画（主界面「自定义角色」里看到的那一身），属性和技能还是按塔里穿的算；
 * gear = 画塔里实际穿的装备。纯外观，只存在这台设备上
 */
export type TowerLook = 'mine' | 'gear';
const LOOK_KEY = 'bf.towerLook';

export function loadTowerLook(): TowerLook {
  try {
    return localStorage.getItem(LOOK_KEY) === 'gear' ? 'gear' : 'mine';
  } catch {
    return 'mine';
  }
}

export function saveTowerLook(v: TowerLook): void {
  try {
    localStorage.setItem(LOOK_KEY, v);
  } catch {
    /* 存不了就算了 */
  }
}

/**
 * 「照自己的配装画」时拿去画的那一身：样子用保存的配装（mine），每件的属性换成塔里同部位那件的
 * （没穿就是 0）——描边颜色是按属性来的，这样描边说的还是塔里真实的属性
 */
export function towerLookItems(mine: readonly EquipItem[], worn: readonly EquipItem[]): EquipItem[] {
  return mine.map((it) => ({ ...it, stats: worn.find((w) => w.slot === it.slot)?.stats ?? { str: 0, agi: 0, end: 0, wgt: 0 } }));
}
