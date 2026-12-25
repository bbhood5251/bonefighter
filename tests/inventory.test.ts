import { beforeEach, describe, expect, it } from 'vitest';
import { mergeData } from '../src/account/sync';
import { addOwned, isStarred, loadInventory, mergeOwned, ownedId, ownedTieredItems } from '../src/equipment/inventory';
import { findItem, loadLoadouts, saveLoadouts, slotItems } from '../src/equipment/registry';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { isBossItem } from '../src/equipment/types';
import { bankRun, finishFight, generateMap, newRun, takeReward, tierBonus } from '../src/tower/run';
import { saveTower } from '../src/tower/store';

// 背包（equipment/inventory.ts）：爬塔一局结束时把拿到的装备放进来；内置装备随便选，强化过的（★）拿到了才能选。

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}
beforeEach(() => {
  (globalThis as unknown as { localStorage: MemStorage }).localStorage = new MemStorage();
});

describe('背包存档', () => {
  it('同一件同一阶只记一条，次数累加；强化过的是单独一件；不认识的装备不收', () => {
    let list = mergeOwned([], [{ base: 'helm_iron', tier: 0 }, { base: 'helm_iron', tier: 0 }, { base: 'helm_iron', tier: 2 }, { base: 'nope', tier: 0 }], 'tower', 5);
    expect(list.map((o) => [o.id, o.count, o.source])).toEqual([
      ['helm_iron', 2, 'tower'],
      ['own_helm_iron_t2', 1, 'tower'],
    ]);
    list = mergeOwned(list, [{ base: 'helm_iron', tier: 2 }], 'tower', 9);
    expect(list.find((o) => o.id === 'own_helm_iron_t2')).toMatchObject({ count: 2, got: 5 });
  });

  it('存进去能读回来；强化过的进装备库，属性带强化', () => {
    addOwned([{ base: 'helm_iron', tier: 1 }], 'tower');
    expect(loadInventory()).toHaveLength(1);
    const id = ownedId('helm_iron', 1);
    const it = findItem(id)!;
    const base = BUILTIN_ITEMS.find((b) => b.id === 'helm_iron')!;
    const bonus = tierBonus(base, 1);
    expect(it.slot).toBe('head');
    expect(it.stats.str + it.stats.agi + it.stats.end).toBe(base.stats.str + base.stats.agi + base.stats.end + bonus.str + bonus.agi + bonus.end);
    expect(ownedTieredItems().map((e) => e.id)).toEqual([id]);
  });

  it('坏数据当空背包', () => {
    localStorage.setItem('bf.inventory', '{oops');
    expect(loadInventory()).toEqual([]);
    localStorage.setItem('bf.inventory', JSON.stringify([{ base: 'helm_iron', tier: 9, count: -3 }, 7, null]));
    expect(loadInventory()).toEqual([expect.objectContaining({ id: 'own_helm_iron_t3', tier: 3, count: 1, source: 'tower' })]);
  });

  it('两台设备的背包合并：都留着，同一件取次数多的', () => {
    const m = mergeData({ 'bf.inventory': [{ id: 'a', count: 3 }, { id: 'b', count: 1 }] }, { 'bf.inventory': [{ id: 'a', count: 1 }, { id: 'c', count: 1 }] });
    expect(m['bf.inventory']).toEqual([{ id: 'a', count: 3 }, { id: 'b', count: 1 }, { id: 'c', count: 1 }]);
    expect('bf.inventory' in mergeData({}, {})).toBe(false);
  });
});

describe('爬塔一局结束时放进背包', () => {
  it('输光了：这一局拿到的放进去，只放一次', () => {
    const run = newRun('inv-seed');
    const map = generateMap(run.seed);
    takeReward(run, run.reward!.choices[0].uid);
    const got = run.inventory[0];
    const save = { run, best: { floor: 0, clears: 0, runs: 1 } };
    saveTower(save);
    expect(loadInventory()).toEqual([]); // 还在打，不放
    for (let i = 0; i < 3; i++) {
      run.fighting = map[0][0].id;
      finishFight(run, map, false);
    }
    expect(run.result).toBe('lost');
    saveTower(save);
    saveTower(save);
    expect(loadInventory().map((o) => [o.base, o.tier, o.count])).toEqual([[got.base, got.tier, 1]]);
  });

  it('赢了要等塔顶那件挑完才放；中途放弃的不放', () => {
    const run = newRun('inv-seed-2');
    takeReward(run, run.reward!.choices[0].uid);
    expect(bankRun(run)).toEqual([]);
    run.result = 'won';
    run.reward = { from: '15-0', kind: 'pick', choices: [{ uid: 'tw99', base: 'helm_iron', tier: 3 }] };
    expect(bankRun(run)).toEqual([]);
    takeReward(run, 'tw99');
    expect(bankRun(run)).toHaveLength(2);
    expect(bankRun(run)).toEqual([]);
  });
});

describe('配装能选哪些', () => {
  it('内置装备全都能选（BOSS 装备除外）；强化过的拿到了才有，标 ★', () => {
    const heads = () => slotItems('head', false);
    const builtin = BUILTIN_ITEMS.filter((b) => b.slot === 'head' && !isBossItem(b)).map((b) => b.id);
    expect(heads().map((it) => it.id)).toEqual(builtin);
    expect(heads().some(isStarred)).toBe(false);
    addOwned([{ base: 'helm_iron', tier: 0 }, { base: 'helm_iron', tier: 2 }], 'tower');
    expect(heads().map((it) => it.id)).toEqual([...builtin, 'own_helm_iron_t2']);
    expect(heads().filter(isStarred).map((it) => it.id)).toEqual(['own_helm_iron_t2']);
    expect(isStarred({ id: 'custom_x', custom: true })).toBe(true);
  });

  it('没爬塔拿到过的内置装备照穿；强化过的那件不在背包里了，换回没强化的', () => {
    const l = { head: 'helm_iron', torso: 'chest_iron', hands: 'gauntlet_flame' };
    saveLoadouts([l, { head: 'helm_iron' }]);
    expect(loadLoadouts()).toEqual([l, { head: 'helm_iron' }]);
    saveLoadouts([{ head: 'own_helm_iron_t2' }, { legs: 'own_greaves_iron_t1' }]);
    expect(loadLoadouts()).toEqual([{ head: 'helm_iron' }, { legs: 'greaves_iron' }]);
    addOwned([{ base: 'helm_iron', tier: 2 }], 'tower');
    expect(loadLoadouts()[0]).toEqual({ head: 'own_helm_iron_t2' });
  });
});
