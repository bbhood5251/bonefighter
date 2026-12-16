import type { Difficulty } from '../ai/personality';
import { Rng } from '../ai/rng';
import { BUILTIN_ITEMS } from '../data/equipment';
import { KITS } from '../data/kits';
import type { Stats } from '../logic/build';
import { COSMETIC_SLOTS, isBossItem, type EquipItem, type EquipSlot, type Loadout } from '../equipment/types';
import { tr } from '../i18n/lang';

// 爬塔（Roguelike）：15 层，每层 2~3 个节点，节点连向上一层的 1~2 个节点。
// 地图、敌人、掉落全部由这一局的种子决定（同一个种子同样的选择得到同样的结果）。
// 这里只有纯逻辑，没有 DOM，存取见 tower/store.ts。

export const FLOORS = 15;
export const MAX_HEARTS = 3;
/** 休整能强化到的最高阶 */
export const MAX_TIER = 2;
/** 极品：只有首领和塔顶会掉 */
export const LEGEND_TIER = 3;
export const TIER_NAMES = [tr('普通', 'Common'), tr('精良', 'Fine'), tr('稀有', 'Rare'), tr('极品', 'Legendary')];
/** 首领出现的楼层（每层一个，可以绕开） */
export const LORD_FLOORS = [5, 10];

export type NodeKind = 'fight' | 'elite' | 'lord' | 'rest' | 'treasure' | 'boss';

export const NODE_INFO: Record<NodeKind, { name: string; icon: string; desc: string }> = {
  fight: { name: tr('战斗', 'Fight'), icon: '⚔', desc: tr('普通对手。赢了从 3 件装备里挑 1 件', 'A regular opponent. Win to pick 1 of 3 items') },
  elite: {
    name: tr('精英', 'Elite'),
    icon: '💀',
    desc: tr('更强的对手，穿着强化过的整套装备。掉落一定是强化装备', 'A tougher opponent in a full set of upgraded gear. Always drops upgraded gear'),
  },
  lord: {
    name: tr('首领', 'Lord'),
    icon: '👹',
    desc: tr(
      '可选的挑战：比精英还强，穿满全身强化装备。赢了从 3 件极品装备里挑 1 件',
      'An optional challenge: stronger than an Elite, upgraded gear in every slot. Win to pick 1 of 3 Legendary items',
    ),
  },
  rest: { name: tr('休整', 'Rest'), icon: '🔥', desc: tr('回复 1 颗心，或者把一件装备强化一阶', 'Recover 1 heart, or upgrade a piece of gear by one tier') },
  treasure: { name: tr('宝箱', 'Treasure'), icon: '🎁', desc: tr('不用打，从 3 件强化装备里挑 1 件', 'No fight: pick 1 of 3 upgraded items') },
  boss: {
    name: tr('塔顶', 'Summit'),
    icon: '👑',
    desc: tr(
      '最后的对手：大师级，全身 +2 装备。赢了挑一件极品装备带出塔，放进背包，所有模式都能用',
      'The final opponent: Master difficulty in full +2 gear. Win to take a Legendary item out of the Tower into your Inventory, usable in every mode',
    ),
  },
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
  /** 这一局开局选的站姿（老存档没有：用配装面板里保存的） */
  stance?: string;
  /** 打败塔顶后带出塔的极品 */
  trophy?: TowerItem;
  /** 这一局拿到的装备已经放进背包了（一局结束时放一次，equipment/inventory.ts） */
  banked?: boolean;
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
  // 首领：指定楼层随机一个节点
  for (const f of LORD_FLOORS) floors[f - 1][rng.int(0, floors[f - 1].length - 1)].kind = 'lord';
  // 同一层不全是休整/宝箱：至少有一场战斗
  for (const row of floors.slice(1, FLOORS - 2)) {
    if (!row.some((n) => n.kind === 'fight' || n.kind === 'elite' || n.kind === 'lord')) {
      const free = row.filter((n) => n.kind !== 'lord');
      free[rng.int(0, free.length - 1)].kind = 'fight';
    }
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

/**
 * 强化：+1 / +2 在装备最突出的属性上加 2 / 4，+2 再减 1 重量。
 * 极品：主属性 +6、第二属性 +2、重量 -2（不会减到负数）。
 */
export function tierBonus(base: EquipItem, tier: number): Stats {
  const order = [...STAT_KEYS].sort((a, b) => base.stats[b] - base.stats[a] || STAT_KEYS.indexOf(a) - STAT_KEYS.indexOf(b));
  const out: Stats = { str: 0, agi: 0, end: 0, wgt: 0 };
  if (tier >= LEGEND_TIER) {
    out[order[0]] += 6;
    out[order[1]] += 2;
    out.wgt -= Math.min(2, Math.max(0, base.stats.wgt));
    return out;
  }
  out[order[0]] += 2 * tier;
  if (tier >= 2 && base.stats.wgt > 0) out.wgt -= 1;
  return out;
}

export function tierLabel(name: string, tier: number): string {
  return tier >= LEGEND_TIER ? tr(`极·${name}`, `Legendary ${name}`) : tier ? `${name}+${tier}` : name;
}

/** 爬塔装备 → 游戏用的装备（id 换成 uid，名字带强化阶数） */
export function toEquip(t: TowerItem): EquipItem | null {
  const base = BUILTIN_ITEMS.find((b) => b.id === t.base);
  if (!base) return null;
  const bonus = tierBonus(base, t.tier);
  return {
    ...base,
    id: t.uid,
    name: tierLabel(base.name, t.tier),
    stats: {
      ...base.stats,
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
  return { uid: `tw${run.serial}`, base, tier: Math.min(LEGEND_TIER, Math.max(0, tier)) };
}

/** 一件掉落（还没拿到手，所以没有 uid） */
export interface Drop {
  base: string;
  tier: number;
}

/**
 * 节点的掉落：3 件不同的内置装备。只由这一局的种子和节点决定（和之前拿了什么无关），
 * 所以选路时就能看到每条路会掉什么，打完拿到的就是看到的这几件。node = null 是开局的起手装备。
 */
export function nodeLoot(seed: string, node: TowerNode | null): Drop[] {
  if (node && node.kind === 'rest') return [];
  const rng = new Rng(`${seed}#${node?.id ?? 'start'}#loot`);
  // 外观部位（发型、身体外观）不掉落
  const pool = BUILTIN_ITEMS.filter((it) => !COSMETIC_SLOTS.has(it.slot) && !isBossItem(it));
  const out: Drop[] = [];
  const f = node?.floor ?? 0;
  while (out.length < 3 && pool.length) {
    const base = pool.splice(rng.int(0, pool.length - 1), 1)[0];
    let tier = 0;
    if (!node) tier = 0;
    else if (node.kind === 'lord' || node.kind === 'boss') tier = LEGEND_TIER;
    else if (node.kind === 'elite' || node.kind === 'treasure') tier = rng.chance(0.25 + f * 0.04) ? 2 : 1;
    else tier = rng.chance(0.03 * f) ? (rng.chance(0.2) ? 2 : 1) : 0;
    out.push({ base: base.id, tier });
  }
  return out;
}

export function dropName(d: Drop): string {
  const base = BUILTIN_ITEMS.find((b) => b.id === d.base);
  return base ? tierLabel(base.name, d.tier) : d.base;
}

function choicesOf(run: TowerRun, node: TowerNode | null): TowerItem[] {
  return nodeLoot(run.seed, node).map((d) => newItem(run, d.base, d.tier));
}

// ---------------------------------------------------------------- 一局的流程

export function newRun(seed: string, stance?: string): TowerRun {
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
    ...(stance ? { stance } : {}),
    started: Date.now(),
  };
  // 开局先挑一件起手装备
  run.reward = { from: 'start', kind: 'pick', choices: choicesOf(run, null) };
  return run;
}

/** 这一局结束了（赢了的话塔顶那件也挑完了），还没放进背包：返回要放进去的装备，并记下已经放过 */
export function bankRun(run: TowerRun): { base: string; tier: number }[] {
  if (!run.result || run.reward || run.banked) return [];
  run.banked = true;
  return run.inventory.map((t) => ({ base: t.base, tier: t.tier }));
}

/** 走到一个节点。战斗类节点返回 'fight'（交给对战页），其余直接结算 */
export function enter(run: TowerRun, map: TowerMap, id: string): 'fight' | 'done' {
  const node = reachable(run, map).find((n) => n.id === id);
  if (!node) throw new Error('这个节点现在去不了');
  if (node.kind === 'rest') {
    run.path.push(id);
    run.reward = { from: id, kind: 'forge', choices: [] };
    return 'done';
  }
  if (node.kind === 'treasure') {
    run.path.push(id);
    run.reward = { from: id, kind: 'pick', choices: choicesOf(run, node) };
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
  // 塔顶：这一局赢了，还能挑一件极品带出塔
  if (node.kind === 'boss') run.result = 'won';
  run.reward = { from: id, kind: 'pick', choices: choicesOf(run, node) };
}

/** 领取奖励：挑一件（uid），或者跳过（null）。新装备对应部位空着就自动装上 */
export function takeReward(run: TowerRun, uid: string | null): void {
  const r = run.reward;
  if (!r || r.kind !== 'pick') return;
  const t = uid ? r.choices.find((c) => c.uid === uid) : null;
  if (t && r.from === `${FLOORS}-0`) run.trophy = t;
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
  /** 外观（身体、发型）：照着某套装备穿的对手，样子也是那一套的。不算装备、不带属性 */
  looks: EquipItem[];
}

const DIFF_BY_FLOOR: Difficulty[] = ['easy', 'easy', 'easy', 'normal', 'normal', 'normal', 'normal', 'hard', 'hard', 'hard', 'hard', 'hard', 'master', 'master', 'master'];
const DIFF_ORDER: Difficulty[] = ['easy', 'normal', 'hard', 'master'];
const SLOTS: EquipSlot[] = ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'];

/** 节点上的对手：楼层越高装备越多、越强；精英和塔顶穿整套强化装备 */
export function enemyOf(run: TowerRun, node: TowerNode): Enemy {
  const rng = new Rng(`${run.seed}#${node.id}#enemy`);
  const f = node.floor;
  let difficulty = DIFF_BY_FLOOR[f - 1];
  const up = node.kind === 'elite' ? 1 : node.kind === 'lord' ? 2 : 0;
  difficulty = DIFF_ORDER[Math.min(3, DIFF_ORDER.indexOf(difficulty) + up)];
  const kit = KITS[rng.int(0, KITS.length - 1)];
  const mk = (base: string, tier: number) => toEquip({ uid: `en_${base}`, base, tier: Math.min(MAX_TIER, tier) })!;

  // 套装里的外观（身体、发型）不算装备：单独拿出来，不强化、不占件数
  const kitItems = Object.values(kit.loadout).map((id) => BUILTIN_ITEMS.find((b) => b.id === id)!);
  const gearIds = kitItems.filter((it) => !COSMETIC_SLOTS.has(it.slot)).map((it) => it.id);
  let looks = kitItems.filter((it) => COSMETIC_SLOTS.has(it.slot));
  let items: EquipItem[];
  let name: string;
  if (node.kind === 'boss' || node.kind === 'elite' || node.kind === 'lord') {
    const tier = node.kind === 'boss' ? 2 : f >= 9 ? 2 : 1;
    items = gearIds.map((id) => mk(id, tier));
    name =
      node.kind === 'boss'
        ? tr(`塔顶守卫 · ${kit.name}`, `Summit Guardian · ${kit.name}`)
        : node.kind === 'lord'
          ? tr(`首领 · ${kit.name}`, `Lord · ${kit.name}`)
          : tr(`精英 · ${kit.name}`, `Elite · ${kit.name}`);
    // 首领穿满全身：套装没有的部位也补上强化装备
    if (node.kind === 'lord') {
      for (const slot of SLOTS.filter((sl) => !items.some((it) => it.slot === sl))) {
        const pool = BUILTIN_ITEMS.filter((it) => it.slot === slot && !isBossItem(it));
        items.push(mk(pool[rng.int(0, pool.length - 1)].id, tier));
      }
    }
  } else {
    // 普通对手：一半照着某套装备穿几件，一半随便捡的
    const count = Math.min(7, 1 + Math.floor(f / 2));
    const tier = f >= 11 ? 1 : 0;
    const themed = rng.chance(0.5);
    items = themed ? gearIds.slice(0, count).map((id) => mk(id, tier)) : [];
    if (!themed) looks = [];
    name = themed ? tr(`${kit.name}学徒`, `${kit.name} Apprentice`) : tr('流浪拾荒者', 'Wandering Scavenger');
    // 不够的部位随便捡（照套装穿的穿满了套装也一样）
    const slots = SLOTS.filter((sl) => !items.some((it) => it.slot === sl));
    while (items.length < count && slots.length) {
      const slot = slots.splice(rng.int(0, slots.length - 1), 1)[0];
      const pool = BUILTIN_ITEMS.filter((it) => it.slot === slot && !isBossItem(it));
      items.push(mk(pool[rng.int(0, pool.length - 1)].id, tier));
    }
  }
  return { name, seed: `${run.seed}#${node.id}`, difficulty, items, looks };
}
