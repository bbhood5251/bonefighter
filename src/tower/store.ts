import { dataKey, noteLocalChange } from '../account/session';
import type { EquipItem } from '../equipment/types';
import { addOwned } from '../equipment/inventory';
import { type TowerRun, bankRun, currentFloor } from './run';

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

/** 保存，并顺手更新纪录；一局刚结束就把这一局拿到的装备放进背包 */
export function saveTower(save: TowerSave): void {
  if (save.run) {
    save.best.floor = Math.max(save.best.floor, currentFloor(save.run));
    addOwned(bankRun(save.run), 'tower');
  }
  localStorage.setItem(dataKey(KEY), JSON.stringify(save));
  noteLocalChange();
}

// ---------------------------------------------------------------- 对战里的样子

/**
 * 爬塔对战里玩家的样子（属性和技能永远按塔里穿的算，这里只管画什么）：
 * gear = 只画塔里穿的装备，没穿的部位就空着（默认：开局空手就是什么都不穿）；脸、发型、躯体这三个外观部位一直是自己的；
 * mix = 塔里穿了的部位画塔里那件，空着的部位画自己保存的配装里那件；mine = 整身都照自己保存的配装画。只存在这台设备上
 */
export type TowerLook = 'mix' | 'mine' | 'gear';
export const TOWER_LOOKS: readonly TowerLook[] = ['gear', 'mix', 'mine'];
const LOOK_KEY = 'bf.towerLook';

export function loadTowerLook(): TowerLook {
  try {
    const v = localStorage.getItem(LOOK_KEY) as TowerLook;
    return TOWER_LOOKS.includes(v) ? v : 'gear';
  } catch {
    return 'gear';
  }
}

export function saveTowerLook(v: TowerLook): void {
  try {
    localStorage.setItem(LOOK_KEY, v);
  } catch {
    /* 存不了就算了 */
  }
}

const NO_STATS = { str: 0, agi: 0, end: 0, wgt: 0 };
const COSMETIC = new Set(['face', 'hair', 'skin']);

/**
 * 爬塔对战里拿去画的那一身。mine = 自己保存的配装（带外观部位），worn = 塔里穿着的装备。
 * 借来只当样子的那几件，属性换成塔里同部位那件的（没穿就是 0）——描边颜色是按属性来的，这样描边说的还是塔里真实的属性
 */
export function towerLookItems(look: TowerLook, mine: readonly EquipItem[], worn: readonly EquipItem[]): EquipItem[] {
  const wornAt = (slot: string) => worn.find((w) => w.slot === slot);
  const lent = (it: EquipItem): EquipItem => ({ ...it, stats: wornAt(it.slot)?.stats ?? NO_STATS });
  if (look === 'mine') return mine.map(lent);
  if (look === 'gear') return [...worn, ...mine.filter((it) => COSMETIC.has(it.slot))];
  return [...worn, ...mine.filter((it) => !wornAt(it.slot)).map(lent)];
}
