import { describe, expect, it } from 'vitest';
import { itemsBuild } from '../src/equipment/registry';
import {
  FLOORS,
  LEGEND_TIER,
  LORD_FLOORS,
  MAX_HEARTS,
  nodeLoot,
  enemyOf,
  enter,
  equip,
  equippedItems,
  findNode,
  finishFight,
  generateMap,
  newRun,
  reachable,
  rest,
  takeReward,
  toEquip,
  type TowerRun,
} from '../src/tower/run';

// 爬塔：地图结构、一局的流程、敌人和掉落。

describe('地图', () => {
  const map = generateMap('seed-a');

  it('15 层，每层 2~3 个节点，顶层是唯一的塔顶，第 14 层休整', () => {
    expect(map).toHaveLength(FLOORS);
    for (const row of map.slice(0, FLOORS - 1)) expect(row.length).toBeGreaterThanOrEqual(2);
    for (const row of map) expect(row.length).toBeLessThanOrEqual(3);
    expect(map[FLOORS - 1]).toHaveLength(1);
    expect(map[FLOORS - 1][0].kind).toBe('boss');
    expect(map[FLOORS - 2].every((n) => n.kind === 'rest')).toBe(true);
    expect(map[0].every((n) => n.kind === 'fight')).toBe(true);
  });

  it('每个节点都连得上去，每个节点都有入口；每个节点连 1~3 个', () => {
    for (let f = 0; f < FLOORS - 1; f++) {
      for (const n of map[f]) {
        expect(n.next.length).toBeGreaterThan(0);
        for (const id of n.next) expect(findNode(map, id)?.floor).toBe(f + 2);
      }
      for (const n of map[f + 1]) expect(map[f].some((m) => m.next.includes(n.id))).toBe(true);
    }
  });

  it('同一个种子同一张图，不同种子不同', () => {
    expect(generateMap('seed-a')).toEqual(map);
    expect(JSON.stringify(generateMap('seed-b'))).not.toBe(JSON.stringify(map));
  });

  it('第 5、10 层各有一个首领，其他层没有', () => {
    for (let i = 0; i < 30; i++) {
      const m = generateMap(`L${i}`);
      m.forEach((row, f) => {
        const lords = row.filter((n) => n.kind === 'lord').length;
        expect(lords).toBe(LORD_FLOORS.includes(f + 1) ? 1 : 0);
      });
    }
  });

  it('很多种子下都不会生成一整层都不用打的层（第 3~12 层）', () => {
    for (let i = 0; i < 50; i++) {
      const m = generateMap(`s${i}`);
      for (const row of m.slice(1, FLOORS - 2)) expect(row.some((n) => n.kind === 'fight' || n.kind === 'elite' || n.kind === 'lord')).toBe(true);
    }
  });
});

/** 一路往上走：每次选第一个能去的节点，战斗全赢，奖励拿第一件，休整回心 */
function climb(run: TowerRun, until = FLOORS) {
  const map = generateMap(run.seed);
  for (let guard = 0; guard < 100 && !run.result; guard++) {
    if (run.reward) {
      if (run.reward.kind === 'pick') takeReward(run, run.reward.choices[0]?.uid ?? null);
      else rest(run, { heal: true });
      continue;
    }
    const next = reachable(run, map)[0];
    if (!next || next.floor > until) break;
    if (enter(run, map, next.id) === 'fight') finishFight(run, map, true);
  }
  return map;
}

describe('一局的流程', () => {
  it('开局先挑一件起手装备，挑了自动装上', () => {
    const run = newRun('r1');
    expect(run.reward?.kind).toBe('pick');
    expect(run.reward!.choices).toHaveLength(3);
    const pick = run.reward!.choices[1];
    takeReward(run, pick.uid);
    expect(run.inventory).toEqual([pick]);
    expect(Object.values(run.equipped)).toEqual([pick.uid]);
    expect(run.reward).toBeNull();
  });

  it('有奖励没领时不能往上走；只能去连着的节点', () => {
    const run = newRun('r2');
    const map = generateMap(run.seed);
    expect(reachable(run, map)).toEqual([]);
    takeReward(run, null);
    expect(reachable(run, map).map((n) => n.floor)).toEqual([1, 1, 1]);
    expect(() => enter(run, map, '2-0')).toThrow();
  });

  it('赢了往上走一层并掉落，输了扣心、留在原地，心扣光这一局结束', () => {
    const run = newRun('r3');
    const map = generateMap(run.seed);
    takeReward(run, null);
    expect(enter(run, map, '1-0')).toBe('fight');
    finishFight(run, map, false);
    expect(run.hearts).toBe(MAX_HEARTS - 1);
    expect(run.path).toEqual([]);
    expect(run.losses['1-0']).toBe(1);

    enter(run, map, '1-0');
    finishFight(run, map, true);
    expect(run.path).toEqual(['1-0']);
    expect(run.reward?.choices).toHaveLength(3);
    takeReward(run, null);

    const n = reachable(run, map)[0];
    for (let i = 0; i < MAX_HEARTS - 1; i++) {
      enter(run, map, n.id);
      finishFight(run, map, false);
    }
    expect(run.hearts).toBe(0);
    expect(run.result).toBe('lost');
    expect(reachable(run, map)).toEqual([]);
  });

  it('全赢能一路打到塔顶', () => {
    const run = newRun('r4');
    climb(run);
    expect(run.result).toBe('won');
    expect(run.path).toHaveLength(FLOORS);
    expect(run.path[FLOORS - 1]).toBe(`${FLOORS}-0`);
    expect(run.inventory.length).toBeGreaterThan(5);
    // 打赢塔顶：挑一件极品带出塔
    expect(run.reward?.choices.every((c) => c.tier === LEGEND_TIER)).toBe(true);
    const pick = run.reward!.choices[2];
    takeReward(run, pick.uid);
    expect(run.trophy).toEqual(pick);
  });

  it('选路时看到的掉落就是打完拿到的（和之前拿了什么无关）', () => {
    const run = newRun('loot');
    const map = generateMap(run.seed);
    expect(run.reward!.choices.map((c) => [c.base, c.tier])).toEqual(nodeLoot(run.seed, null).map((d) => [d.base, d.tier]));
    takeReward(run, run.reward!.choices[0].uid);
    const node = reachable(run, map)[1];
    const preview = nodeLoot(run.seed, node);
    expect(preview).toHaveLength(3);
    expect(new Set(preview.map((d) => d.base)).size).toBe(3);
    enter(run, map, node.id);
    finishFight(run, map, true);
    expect(run.reward!.choices.map((c) => ({ base: c.base, tier: c.tier }))).toEqual(preview);
  });

  it('首领和塔顶掉极品，宝箱和精英掉强化，休整不掉', () => {
    const map = generateMap('kinds');
    for (const n of map.flat()) {
      const loot = nodeLoot('kinds', n);
      if (n.kind === 'lord' || n.kind === 'boss') expect(loot.every((d) => d.tier === LEGEND_TIER)).toBe(true);
      else if (n.kind === 'elite' || n.kind === 'treasure') expect(loot.every((d) => d.tier === 1 || d.tier === 2)).toBe(true);
      else if (n.kind === 'rest') expect(loot).toEqual([]);
      else expect(loot.every((d) => d.tier < LEGEND_TIER)).toBe(true);
    }
  });

  it('休整：回心不超过上限；锻造把装备强化一阶，最高 +2', () => {
    const run = newRun('r5');
    takeReward(run, run.reward!.choices[0].uid);
    const t = run.inventory[0];
    run.reward = { from: 'x', kind: 'forge', choices: [] };
    rest(run, { heal: true });
    expect(run.hearts).toBe(MAX_HEARTS);
    for (let i = 0; i < 3; i++) {
      run.reward = { from: 'x', kind: 'forge', choices: [] };
      rest(run, { forge: t.uid });
    }
    expect(t.tier).toBe(2);
  });

  it('装备只能装到对应部位；卸下', () => {
    const run = newRun('r6');
    takeReward(run, run.reward!.choices[0].uid);
    const t = run.inventory[0];
    const slot = toEquip(t)!.slot;
    const other = slot === 'head' ? 'feet' : 'head';
    equip(run, other, t.uid);
    expect(run.equipped[other]).toBeUndefined();
    equip(run, slot, null);
    expect(equippedItems(run)).toEqual([]);
    equip(run, slot, t.uid);
    expect(equippedItems(run).map((e) => e.id)).toEqual([t.uid]);
  });
});

describe('极品', () => {
  it('主属性 +6、第二属性 +2、重量 -2，名字带「极·」；休整强化不到极品', () => {
    const base = toEquip({ uid: 'a', base: 'gauntlet_iron', tier: 0 })!;
    const leg = toEquip({ uid: 'b', base: 'gauntlet_iron', tier: LEGEND_TIER })!;
    expect(leg.name).toBe('极·铁拳套');
    const sum = (e: typeof base) => e.stats.str + e.stats.agi + e.stats.end;
    expect(sum(leg) - sum(base)).toBe(8);
    expect(leg.stats.wgt).toBe(base.stats.wgt - 2);
    // 很轻的装备重量不会减成负数
    expect(toEquip({ uid: 'c', base: 'hood_ninja', tier: LEGEND_TIER })!.stats.wgt).toBe(0);

    const run = newRun('forge-legend');
    run.inventory.push({ uid: 'x', base: 'claws', tier: LEGEND_TIER });
    run.reward = { from: 'y', kind: 'forge', choices: [] };
    rest(run, { forge: 'x' });
    expect(run.inventory.find((t) => t.uid === 'x')!.tier).toBe(LEGEND_TIER);
  });

  it('首领比同层精英更难，穿满七个部位', () => {
    const run = newRun('lord');
    const map = generateMap(run.seed);
    const lord = map[4].find((n) => n.kind === 'lord')!;
    const e = enemyOf(run, lord);
    expect(e.items).toHaveLength(7);
    expect(e.name.startsWith('首领')).toBe(true);
    expect(['hard', 'master']).toContain(e.difficulty);
  });
});

describe('装备强化', () => {
  it('+1 在主属性上加 2，+2 加 4 并减 1 重量', () => {
    const base = toEquip({ uid: 'a', base: 'claws', tier: 0 })!;
    const t1 = toEquip({ uid: 'b', base: 'claws', tier: 1 })!;
    const t2 = toEquip({ uid: 'c', base: 'claws', tier: 2 })!;
    expect(t1.name).toBe('钢爪+1');
    const sum = (e: typeof base) => e.stats.str + e.stats.agi + e.stats.end;
    expect(sum(t1) - sum(base)).toBe(2);
    expect(sum(t2) - sum(base)).toBe(4);
    expect(t2.stats.wgt).toBe(base.stats.wgt - 1);
    // 标签和部位不变，所以一样能解锁技能
    expect(t2.tags).toEqual(base.tags);
    expect(t2.slot).toBe(base.slot);
  });
});

describe('敌人', () => {
  it('越往上越强：难度不降，装备件数不减；精英和塔顶穿强化装备', () => {
    const run = newRun('e1');
    const map = generateMap(run.seed);
    const order = ['easy', 'normal', 'hard', 'master'];
    let lastDiff = 0;
    let lastCount = 0;
    for (const row of map) {
      for (const n of row.filter((x) => x.kind === 'fight')) {
        const e = enemyOf(run, n);
        expect(order.indexOf(e.difficulty)).toBeGreaterThanOrEqual(lastDiff);
        expect(e.items.length).toBeGreaterThanOrEqual(lastCount);
        lastDiff = order.indexOf(e.difficulty);
        lastCount = e.items.length;
        // 每个部位最多一件，能正常算出角色
        expect(new Set(e.items.map((i) => i.slot)).size).toBe(e.items.length);
        expect(itemsBuild(e.items, []).maxHp).toBeGreaterThan(0);
      }
    }
    const boss = enemyOf(run, map[FLOORS - 1][0]);
    expect(boss.difficulty).toBe('master');
    expect(boss.items.every((i) => i.name.endsWith('+2'))).toBe(true);
    // 同一个节点每次都是同一个人（输了重打也一样）
    expect(enemyOf(run, map[3][0])).toEqual(enemyOf(run, map[3][0]));
  });
});
