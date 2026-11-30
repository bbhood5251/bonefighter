// 部位破坏（纯表现）：挨打多了，装备一件一件地裂开、崩掉。只看画面上发生了什么（掉了多少血、打在多高的地方），
// 不进模拟、不影响属性和招式——回滚、跳帧时最多是哪件先坏略有出入。

/** 会坏的部位（外观——脸、发型、躯体——不会坏） */
export type WearSlot = 'head' | 'torso' | 'back' | 'arms' | 'hands' | 'legs' | 'feet';
/** 0 完好、1 破损（裂纹、缺角）、2 崩坏（缺一大块、不再发光） */
export type WearStage = 0 | 1 | 2;
/** 打在哪一段：头 / 身上 / 腿脚 */
export type WearRegion = 'high' | 'mid' | 'low';

export const WEAR_SLOTS: readonly WearSlot[] = ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'];

/** 每个部位算哪一段、吃多少（1 = 这一段的伤害全算它的；小的、靠后的部位坏得慢） */
export const SLOT_WEAR: Record<WearSlot, { region: WearRegion; weight: number }> = {
  head: { region: 'high', weight: 1 },
  torso: { region: 'mid', weight: 1 },
  arms: { region: 'mid', weight: 0.8 },
  back: { region: 'mid', weight: 0.7 },
  hands: { region: 'mid', weight: 0.6 },
  legs: { region: 'low', weight: 1 },
  feet: { region: 'low', weight: 0.7 },
};

/** 这一段累计挨了体力上限的多少，部位（权重 1 的）进入破损 / 崩坏 */
export const WEAR_DAMAGED = 0.14;
export const WEAR_BROKEN = 0.3;

/** 标准身材上分段的高度（离地，像素）：以上算头，以下算腿脚 */
export const REGION_HIGH = 118;
export const REGION_LOW = 62;

/** 打中的位置离地多高（已经按体格折回标准身材）→ 哪一段 */
export function hitRegion(height: number): WearRegion {
  return height >= REGION_HIGH ? 'high' : height < REGION_LOW ? 'low' : 'mid';
}

/** 这一段累计挨了 dmg，体力上限 maxHp：这个部位现在坏到哪一步 */
export function wearStage(slot: WearSlot, dmg: number, maxHp: number): WearStage {
  const k = (dmg * SLOT_WEAR[slot].weight) / Math.max(1, maxHp);
  return k >= WEAR_BROKEN ? 2 : k >= WEAR_DAMAGED ? 1 : 0;
}

export interface WearState {
  /** 每一段累计挨了多少 */
  dmg: Record<WearRegion, number>;
  /** 上一次看到的体力、回合、帧号 */
  hp: number;
  round: number;
  frame: number;
}

export const newWear = (hp: number, round: number, frame: number): WearState => ({ dmg: { high: 0, mid: 0, low: 0 }, hp, round, frame });

export interface WearInput {
  hp: number;
  maxHp: number;
  round: number;
  frame: number;
  /** 这一帧打在这个角色身上的：哪一段、多少伤害 */
  hits: readonly { region: WearRegion; damage: number }[];
}

/** 各部位现在的状态 */
export type WearMap = Record<WearSlot, WearStage>;

export function wearMap(w: WearState, maxHp: number): WearMap {
  const out = {} as WearMap;
  for (const s of WEAR_SLOTS) out[s] = wearStage(s, w.dmg[SLOT_WEAR[s].region], maxHp);
  return out;
}

/**
 * 跟着一帧一帧地记（同一帧只记一次）。返回这一帧坏得更厉害了的部位（用来崩碎片）。
 * - 换回合、帧号往回跳了一大截（重开、回滚得很远）、体力回满（训练场回血）：全部复原；
 * - 体力掉了：按这一帧的命中分到各段；看不到命中（跳帧时漏掉的）算打在身上；
 * - 体力没掉（霸体只掉一点、被防住）：不算。
 */
export function trackWear(w: WearState, input: WearInput): { slot: WearSlot; stage: WearStage }[] {
  if (input.frame === w.frame && input.round === w.round) return [];
  const reset = input.round !== w.round || input.frame < w.frame - 30 || input.hp >= input.maxHp;
  if (reset) {
    w.dmg = { high: 0, mid: 0, low: 0 };
    w.hp = input.hp;
    w.round = input.round;
    w.frame = input.frame;
    return [];
  }
  const before = wearMap(w, input.maxHp);
  const lost = w.hp - input.hp;
  if (lost > 0) {
    let left = lost;
    for (const h of input.hits) {
      const d = Math.min(left, Math.max(0, h.damage));
      w.dmg[h.region] += d;
      left -= d;
    }
    if (left > 0) w.dmg.mid += left;
  }
  w.hp = input.hp;
  w.frame = input.frame;
  const after = wearMap(w, input.maxHp);
  return WEAR_SLOTS.filter((s) => after[s] > before[s]).map((s) => ({ slot: s, stage: after[s] }));
}

/** 这一段大概在多高（离地，像素，标准身材）：碎片从这里崩出来 */
export const REGION_HEIGHT: Record<WearRegion, number> = { high: 140, mid: 95, low: 40 };

/** 一个确定的小随机数发生器（同一个种子出同一串数）：破损的图、碎片都用它，免得每次不一样 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串 → 种子 */
export function hashText(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
