import { dataKey, noteLocalChange } from '../account/session';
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
