import { type DataKey, dataKey, noteLocalChange } from '../account/session';
import { BUILTIN_ITEMS } from '../data/equipment';
import { toEquip } from '../tower/run';
import { COSMETIC_SLOTS, type EquipItem, type EquipSlot, type Loadout } from './types';

// 背包：玩家拥有的装备。现在只有爬塔（一局结束时把这一局拿到的装备放进来），以后别的玩法也往这里加（source 区分来源）。
// 登录后跟着账户同步（account/session 的 DATA_KEYS）。
//
// 一件拥有的装备 = 内置装备 + 强化阶数。0 阶就是那件内置装备本身（id 一样）；强化过的是单独一件（id = own_<内置id>_t<阶>），
// 属性照爬塔里的算（tower/run.ts 的 tierBonus），所有模式都这样穿。同一件同一阶拿到多次只记一条，count 加一。
//
// 自己的配装（P1）里 7 个装备部位只能穿：拥有的 + 初始装备（STARTER_LOADOUT）+ 自己做的 ★ 装备；脸、发型、躯体随便选。
// 管理员和训练场不限。

const KEY: DataKey = 'bf.inventory';

/** 新玩家一开始就有的装备（也是 P1 的默认配装） */
export const STARTER_LOADOUT: Loadout = { hands: 'gauntlet_flame', head: 'crown_flame', feet: 'boots_wind' };
const STARTER_IDS: ReadonlySet<string> = new Set(Object.values(STARTER_LOADOUT));

/** 装备从哪来：tower = 爬塔。以后加别的来源往这里加（存档里认不得的来源原样留着） */
export type OwnedSource = 'tower' | (string & {});

export interface OwnedItem {
  /** 和游戏里用的装备 id 一样（ownedId） */
  id: string;
  /** 内置装备 id */
  base: string;
  /** 强化阶数（0 普通，1/2 强化，3 极品） */
  tier: number;
  /** 第一次是从哪拿到的 */
  source: OwnedSource;
  /** 拿到过几次 */
  count: number;
  /** 第一次拿到的时间 */
  got: number;
}

export function ownedId(base: string, tier: number): string {
  return tier > 0 ? `own_${base}_t${tier}` : base;
}

function clean(raw: unknown): OwnedItem[] {
  if (!Array.isArray(raw)) return [];
  const out: OwnedItem[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object' || typeof r.base !== 'string') continue;
    const tier = Math.max(0, Math.min(3, Math.trunc(Number(r.tier) || 0)));
    out.push({
      id: ownedId(r.base, tier),
      base: r.base,
      tier,
      source: typeof r.source === 'string' && r.source ? r.source : 'tower',
      count: Math.max(1, Math.trunc(Number(r.count) || 1)),
      got: Number(r.got) || 0,
    });
  }
  return out;
}

export function loadInventory(): OwnedItem[] {
  try {
    return clean(JSON.parse(localStorage.getItem(dataKey(KEY)) ?? '[]'));
  } catch {
    return [];
  }
}

function saveInventory(list: OwnedItem[]): void {
  localStorage.setItem(dataKey(KEY), JSON.stringify(list));
  noteLocalChange();
}

/** 把几件装备加进一份背包（纯函数）：同一件同一阶只多记一次 count */
export function mergeOwned(list: readonly OwnedItem[], add: readonly { base: string; tier: number }[], source: OwnedSource, now = Date.now()): OwnedItem[] {
  const out = list.map((o) => ({ ...o }));
  for (const a of add) {
    if (!BUILTIN_ITEMS.some((b) => b.id === a.base)) continue;
    const id = ownedId(a.base, a.tier);
    const cur = out.find((o) => o.id === id);
    if (cur) cur.count++;
    else out.push({ id, base: a.base, tier: a.tier, source, count: 1, got: now });
  }
  return out;
}

/** 拿到装备：存进背包 */
export function addOwned(add: readonly { base: string; tier: number }[], source: OwnedSource): void {
  if (!add.length) return;
  saveInventory(mergeOwned(loadInventory(), add, source));
}

/** 背包里的一条 → 游戏用的装备（0 阶就是内置那件） */
export function ownedEquip(o: OwnedItem): EquipItem | null {
  if (o.tier === 0) return BUILTIN_ITEMS.find((b) => b.id === o.base) ?? null;
  return toEquip({ uid: o.id, base: o.base, tier: o.tier });
}

let cacheRaw: string | null = null;
let cacheItems: EquipItem[] = [];
/** 强化过的那些（0 阶的已经在内置装备里了）：装备库要把它们也算进去，配装里才认得 */
export function ownedTieredItems(): EquipItem[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(dataKey(KEY));
  } catch {
    return [];
  }
  if (raw !== cacheRaw) {
    cacheRaw = raw;
    cacheItems = loadInventory()
      .filter((o) => o.tier > 0)
      .map(ownedEquip)
      .filter((e): e is EquipItem => !!e);
  }
  return cacheItems;
}

export function ownedIds(list: readonly OwnedItem[] = loadInventory()): Set<string> {
  return new Set(list.map((o) => o.id));
}

/** 不用拥有也能穿的：外观部位、自己做的 ★ 装备、初始装备 */
export function isFreeItem(it: Pick<EquipItem, 'id' | 'slot' | 'custom'>): boolean {
  return COSMETIC_SLOTS.has(it.slot) || !!it.custom || STARTER_IDS.has(it.id);
}

export function canWear(it: Pick<EquipItem, 'id' | 'slot' | 'custom'>, owned: ReadonlySet<string>): boolean {
  return isFreeItem(it) || owned.has(it.id);
}

/**
 * 把配装里穿不了的换掉：换回这个部位的初始装备，没有就空着。
 * 背包里强化过的那件（own_…）不在了就找不到，也算穿不了；别的找不到的 id 原样留着（交给别处处理坏数据）
 */
export function ownedLoadout(l: Loadout, owned: ReadonlySet<string>, find: (id: string) => EquipItem | undefined): Loadout {
  const out: Loadout = {};
  for (const [slot, id] of Object.entries(l) as [EquipSlot, string][]) {
    if (!id) continue;
    const it = find(id);
    if (it ? canWear(it, owned) : !id.startsWith('own_')) out[slot] = id;
    else if (STARTER_LOADOUT[slot]) out[slot] = STARTER_LOADOUT[slot];
  }
  return out;
}
