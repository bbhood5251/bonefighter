import type { Difficulty } from '../ai/personality';
import { Rng } from '../ai/rng';
import { BUILTIN_ITEMS } from '../data/equipment';
import { KITS } from '../data/kits';
import type { Stats } from '../logic/build';
import type { EquipItem, EquipSlot, Loadout } from '../equipment/types';

// 爬塔（Roguelike）：15 层，每层 2~3 个节点，节点连向上一层的 1~2 个节点。
// 地图、敌人、掉落全部由这一局的种子决定（同一个种子同样的选择得到同样的结果）。
// 这里只有纯逻辑，没有 DOM，存取见 tower/store.ts。

export const FLOORS = 15;
export const MAX_HEARTS = 3;
export const MAX_TIER = 2;

export type NodeKind = 'fight' | 'elite' | 'rest' | 'treasure' | 'boss';

export const NODE_INFO: Record<NodeKind, { name: string; icon: string; desc: string }> = {
  fight: { name: '战斗', icon: '⚔', desc: '普通对手。赢了从 3 件装备里挑 1 件' },
  elite: { name: '精英', icon: '💀', desc: '更强的对手，穿着强化过的整套装备。掉落一定是强化装备' },
  rest: { name: '休整', icon: '🔥', desc: '回复 1 颗心，或者把一件装备强化一阶' },
  treasure: { name: '宝箱', icon: '🎁', desc: '不用打，从 3 件强化装备里挑 1 件' },
  boss: { name: '塔顶', icon: '👑', desc: '最后的对手：大师级，全身 +2 装备' },
};

export interface TowerNode {
  /** `${floor}-${index}` */
  id: string;
  /** 1 ~ FLOORS */
  floor: number;
  kind: NodeKind;
  /** 横向位置 0~1（画地图用） */
  x: number;
  /** 上一层能走到的节点 id */
  next: string[];
}

export type TowerMap = TowerNode[][];

/** 一件爬塔里的装备：内置装备 + 强化阶数 */
export interface TowerItem {
  uid: string;
  base: string;
  tier: number;
}

export interface Reward {
  /** 从哪个节点来的（开局 = 'start'） */
  from: string;
  kind: 'pick' | 'forge';
  /** kind = pick：挑一件 */
  choices: TowerItem[];
}

export interface TowerRun {
  version: 1;
  seed: string;
  /** 已通过的节点（按顺序），最后一个是当前位置 */
  path: string[];
  hearts: number;
  inventory: TowerItem[];
  /** 部位 → TowerItem.uid */
  equipped: Loadout;
  /** 待领取的奖励（领完才能继续往上走） */
  reward: Reward | null;
  /** 正在打的节点：打开对战页时写入，打完清掉。中途关掉页面 = 认输 */
  fighting: string | null;
  /** 每个节点输掉的次数（再打时敌人一样，记录给结算看） */
  losses: Record<string, number>;
  result: 'won' | 'lost' | null;
  /** 道具编号计数 */
  serial: number;
  started: number;
}

// ---------------------------------------------------------------- 地图

export function generateMap(seed: string): TowerMap {
  const rng = new Rng(`${seed}#map`);
  const floors: TowerMap = [];
  for (let f = 1; f <= FLOORS; f++) {
    const n = f === FLOORS ? 1 : f === 1 ? 3 : rng.int(2, 3);
    const nodes: TowerNode[] = [];
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? 0.5 : 0.15 + (0.7 * i) / (n - 1) + (rng.next() - 0.5) * 0.08;
      nodes.push({ id: `${f}-${i}`, floor: f, kind: nodeKind(f, rng), x, next: [] });
    }
    floors.push(nodes);
  }
  // 同一层不全是休整/宝箱：至少有一场战斗
  for (const row of floors.slice(1, FLOORS - 2)) {
    if (!row.some((n) => n.kind === 'fight' || n.kind === 'elite')) row[rng.int(0, row.length - 1)].kind = 'fight';
  }
  // 连线：按位置就近连，保证每个节点都有入口和出口
  for (let f = 0; f < FLOORS - 1; f++) {
    const a = floors[f];
    const b = floors[f + 1];
    a.forEach((node, i) => {
      const j = a.length === 1 ? Math.floor(b.length / 2) : Math.round((i * (b.length - 1)) / (a.length - 1));
      node.next.push(b[j].id);
      // 一半概率多连一个相邻的
      const k = j + (rng.chance(0.5) ? 1 : -1);
      if (b[k] && rng.chance(0.55)) node.next.push(b[k].id);
    });
    for (const target of b) {
      if (a.some((n) => n.next.includes(target.id))) continue;
      const near = a.reduce((p, c) => (Math.abs(c.x - target.x) < Math.abs(p.x - target.x) ? c : p));
      near.next.push(target.id);
    }
    for (const n of a) n.next.sort();
  }
  return floors;
}

function nodeKind(f: number, rng: Rng): NodeKind {
  if (f === FLOORS) return 'boss';
  if (f === FLOORS - 1) return 'rest';
  if (f <= 2) return 'fight';
  const w: [NodeKind, number][] = [
    ['fight', 55],
    ['elite', f >= 4 ? 18 : 0],
    ['rest', f >= 5 ? 12 : 0],
    ['treasure', 15],
  ];
  return w[rng.weighted(w.map((x) => x[1]))][0];
}

export function findNode(map: TowerMap, id: string): TowerNode | undefined {
  const f = Number(id.split('-')[0]);
  return map[f - 1]?.find((n) => n.id === id);
}

/** 现在能选的节点：开局是第 1 层全部，之后是当前节点连出去的 */
export function reachable(run: TowerRun, map: TowerMap): TowerNode[] {
  if (run.result || run.reward) return [];
  const at = run.path[run.path.length - 1];
  if (!at) return map[0];
  return (findNode(map, at)?.next ?? []).map((id) => findNode(map, id)!).filter(Boolean);
}

export function currentFloor(run: TowerRun): number {
  const at = run.path[run.path.length - 1];
  return at ? Number(at.split('-')[0]) : 0;
}

// ---------------------------------------------------------------- 装备

const STAT_KEYS = ['str', 'agi', 'end'] as const;

/** 强化：在装备最突出的属性上加 2×阶数，+2 再减 1 重量 */
export function tierBonus(base: EquipItem, tier: number): Stats {
  const main = STAT_KEYS.reduce((a, k) => (base.stats[k] > base.stats[a] ? k : a), 'str' as (typeof STAT_KEYS)[number]);
  const out: Stats = { str: 0, agi: 0, end: 0, wgt: 0 };
  out[main] += 2 * tier;
  if (tier >= 2 && base.stats.wgt > 0) out.wgt -= 1;
  return out;
}

/** 爬塔装备 → 游戏用的装备（id 换成 uid，名字带强化阶数） */
export function toEquip(t: TowerItem): EquipItem | null {
  const base = BUILTIN_ITEMS.find((b) => b.id === t.base);
  if (!base) return null;
  const bonus = tierBonus(base, t.tier);
  return {
    ...base,
    id: t.uid,
    name: t.tier ? `${base.name}+${t.tier}` : base.name,
    stats: {
      str: base.stats.str + bonus.str,
      agi: base.stats.agi + bonus.agi,
      end: base.stats.end + bonus.end,
      wgt: base.stats.wgt + bonus.wgt,
    },
  };
}

export function equippedItems(run: TowerRun): EquipItem[] {
  return Object.values(run.equipped)
    .map((uid) => run.inventory.find((t) => t.uid === uid))
    .filter((t): t is TowerItem => !!t)
    .map(toEquip)
    .filter((e): e is EquipItem => !!e);
}

function newItem(run: TowerRun, base: string, tier: number): TowerItem {
  run.serial++;
  return { uid: `tw${run.serial}`, base, tier: Math.min(MAX_TIER, Math.max(0, tier)) };
}

/** 掉落：3 件不同的内置装备，阶数按楼层和节点类型随机 */
function rollChoices(run: TowerRun, rng: Rng, floor: number, kind: NodeKind | 'start'): TowerItem[] {
  const owned = new Set(run.inventory.map((t) => `${t.base}:${t.tier}`));
  const pool = [...BUILTIN_ITEMS];
  const out: TowerItem[] = [];
  while (out.length < 3 && pool.length) {
    const base = pool.splice(rng.int(0, pool.length - 1), 1)[0];
    let tier = 0;
    if (kind === 'elite' || kind === 'treasure') tier = rng.chance(0.25 + floor * 0.04) ? 2 : 1;
    else if (kind === 'fight') tier = rng.chance(0.03 * floor) ? (rng.chance(0.2) ? 2 : 1) : 0;
    if (owned.has(`${base.id}:${tier}`)) continue;
    out.push(newItem(run, base.id, tier));
  }
  return out;
}

// ---------------------------------------------------------------- 一局的流程

export function newRun(seed: string): TowerRun {
  const run: TowerRun = {
    version: 1,
    seed,
    path: [],
    hearts: MAX_HEARTS,
    inventory: [],
    equipped: {},
    reward: null,
    fighting: null,
    losses: {},
    result: null,
    serial: 0,
    started: Date.now(),
  };
  // 开局先挑一件起手装备
  run.reward = { from: 'start', kind: 'pick', choices: rollChoices(run, new Rng(`${seed}#start`), 0, 'start') };
  return run;
}

/** 走到一个节点。战斗类节点返回 'fight'（交给对战页），其余直接结算 */
export function enter(run: TowerRun, map: TowerMap, id: string): 'fight' | 'done' {
  const node = reachable(run, map).find((n) => n.id === id);
  if (!node) throw new Error('这个节点现在去不了');
  const rng = new Rng(`${run.seed}#${id}#loot`);
  if (node.kind === 'rest') {
    run.path.push(id);
    run.reward = { from: id, kind: 'forge', choices: [] };
    return 'done';
  }
  if (node.kind === 'treasure') {
    run.path.push(id);
    run.reward = { from: id, kind: 'pick', choices: rollChoices(run, rng, node.floor, 'treasure') };
    return 'done';
  }
  run.fighting = id;
  return 'fight';
}

/** 一场战斗打完 */
export function finishFight(run: TowerRun, map: TowerMap, won: boolean): void {
  const id = run.fighting;
  if (!id) return;
  const node = findNode(map, id)!;
  run.fighting = null;
  if (!won) {
    run.losses[id] = (run.losses[id] ?? 0) + 1;
    run.hearts--;
    if (run.hearts <= 0) run.result = 'lost';
    return;
  }
  run.path.push(id);
  if (node.kind === 'boss') {
    run.result = 'won';
    return;
  }
  const rng = new Rng(`${run.seed}#${id}#loot`);
  run.reward = { from: id, kind: 'pick', choices: rollChoices(run, rng, node.floor, node.kind) };
}

/** 领取奖励：挑一件（uid），或者跳过（null）。新装备对应部位空着就自动装上 */
export function takeReward(run: TowerRun, uid: string | null): void {
  const r = run.reward;
  if (!r || r.kind !== 'pick') return;
  const t = uid ? r.choices.find((c) => c.uid === uid) : null;
  if (t) {
    run.inventory.push(t);
    const slot = toEquip(t)!.slot;
    if (!run.equipped[slot]) run.equipped[slot] = t.uid;
  }
  run.reward = null;
}

/** 休整：回心，或强化一件装备 */
export function rest(run: TowerRun, choice: { heal: true } | { forge: string }): void {
  if (run.reward?.kind !== 'forge') return;
  if ('heal' in choice) run.hearts = Math.min(MAX_HEARTS, run.hearts + 1);
  else {
    const t = run.inventory.find((x) => x.uid === choice.forge);
    if (!t || t.tier >= MAX_TIER) return;
    t.tier++;
  }
  run.reward = null;
}

export function equip(run: TowerRun, slot: EquipSlot, uid: string | null): void {
  if (!uid) delete run.equipped[slot];
  else {
    const t = run.inventory.find((x) => x.uid === uid);
    if (t && toEquip(t)?.slot === slot) run.equipped[slot] = uid;
  }
}

// ---------------------------------------------------------------- 敌人

export interface Enemy {
  name: string;
  seed: string;
  difficulty: Difficulty;
  items: EquipItem[];
}

const DIFF_BY_FLOOR: Difficulty[] = ['easy', 'easy', 'easy', 'normal', 'normal', 'normal', 'normal', 'hard', 'hard', 'hard', 'hard', 'hard', 'master', 'master', 'master'];
const DIFF_ORDER: Difficulty[] = ['easy', 'normal', 'hard', 'master'];
const SLOTS: EquipSlot[] = ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'];

/** 节点上的对手：楼层越高装备越多、越强；精英和塔顶穿整套强化装备 */
export function enemyOf(run: TowerRun, node: TowerNode): Enemy {
  const rng = new Rng(`${run.seed}#${node.id}#enemy`);
  const f = node.floor;
  let difficulty = DIFF_BY_FLOOR[f - 1];
  if (node.kind === 'elite') difficulty = DIFF_ORDER[Math.min(3, DIFF_ORDER.indexOf(difficulty) + 1)];
  const kit = KITS[rng.int(0, KITS.length - 1)];
  const mk = (base: string, tier: number) => toEquip({ uid: `en_${base}`, base, tier: Math.min(MAX_TIER, tier) })!;

  let items: EquipItem[];
  let name: string;
  if (node.kind === 'boss' || node.kind === 'elite') {
    const tier = node.kind === 'boss' ? 2 : f >= 9 ? 2 : 1;
    items = Object.values(kit.loadout).map((id) => mk(id!, tier));
    name = node.kind === 'boss' ? `塔顶守卫 · ${kit.name}` : `精英 · ${kit.name}`;
  } else {
    // 普通对手：一半照着某套装备穿几件，一半随便捡的
    const count = Math.min(7, 1 + Math.floor(f / 2));
    const tier = f >= 11 ? 1 : 0;
    const themed = rng.chance(0.5);
    items = themed
      ? Object.values(kit.loadout)
          .slice(0, count)
          .map((id) => mk(id!, tier))
      : [];
    name = themed ? `${kit.name}学徒` : '流浪拾荒者';
    // 不够的部位随便捡（照套装穿的穿满了套装也一样）
    const slots = SLOTS.filter((sl) => !items.some((it) => it.slot === sl));
    while (items.length < count && slots.length) {
      const slot = slots.splice(rng.int(0, slots.length - 1), 1)[0];
      const pool = BUILTIN_ITEMS.filter((it) => it.slot === slot);
      items.push(mk(pool[rng.int(0, pool.length - 1)].id, tier));
    }
  }
  return { name, seed: `${run.seed}#${node.id}`, difficulty, items };
}
