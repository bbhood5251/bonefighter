import { overridesHash } from '../data/builtinOverrides';
import { customRule, type CustomMove } from '../data/customMoves';
import { scriptRulesById } from './scripts';
import { SKILL_RULES } from '../data/skills';
import { computeBuild, type FighterBuild, type Frame, type GearSlot, type Stats } from './build';
import { evaluateSkills, type SkillPrefs } from './skills';

// 装备耐久与部位破坏（逻辑层，全部整数）：
// 每件装备有一个耐久值（越重、耐力加得越多越抗打），挨打时按打在多高扣到那一段的装备上，防住的只磨防御用的部位。
// 后背只有从背后挨打才扣（打在身体靠后的一半上：被绕到身后、出招 / 挨打 / 在空中来不及转身时），正面打不掉。
// 耐久归零 = 破坏：这个部位绑定的技能（规则里按部位判断的那些：后背的翅膀 / 喷射 / 剑，手上的拳套 / 爪，脚上的踢 / 轮……）失效。
// 属性和按件数算的主题技能不受影响。整场比赛不恢复。

/** 会坏的部位（外观——脸、发型、躯体——没有耐久），下标就是耐久数组的下标 */
export const GEAR_SLOTS: readonly GearSlot[] = ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'];

/** 打在哪一段：头 / 身上 / 腿脚 */
export type GearRegion = 'high' | 'mid' | 'low';

export const GEAR = {
  /** 耐久 = base + 重量 × perWgt + 耐 × perEnd（负的耐不倒扣） */
  base: 300,
  perWgt: 30,
  perEnd: 25,
  /** 防御用的部位（手臂、腿）耐久再乘这个百分比 */
  guardPct: 150,
  /** 再轻的装备也有这么多 */
  min: 150,
  /** 被防住的攻击，按招式伤害的这个百分比磨防御的部位 */
  blockPct: 25,
  /** 标准身材上分段的高度（离地，像素）：这个高度以上算头，low 以下算腿脚 */
  high: 118,
  low: 62,
} as const;

/**
 * 每个部位算哪一段、这一段的伤害按百分之多少扣它的耐久（小的部位吃得少）。
 * behind = 只有从背后挨打才扣（后背：正面打不到它，背后打中整个吃）
 */
export const SLOT_HIT: Record<GearSlot, { region: GearRegion; pct: number; behind?: boolean }> = {
  head: { region: 'high', pct: 100 },
  torso: { region: 'mid', pct: 100 },
  arms: { region: 'mid', pct: 80 },
  back: { region: 'mid', pct: 100, behind: true },
  hands: { region: 'mid', pct: 60 },
  legs: { region: 'low', pct: 100 },
  feet: { region: 'low', pct: 70 },
};

/** 防御时磨哪个部位：站着防磨手臂，蹲着防磨腿 */
export const GUARD_SLOT = { stand: 'arms', crouch: 'legs' } as const satisfies Record<string, GearSlot>;
const GUARD_SLOTS: readonly GearSlot[] = ['arms', 'legs'];

/** 一件装备的耐久上限 */
export function gearDurability(slot: GearSlot, stats: Pick<Stats, 'wgt' | 'end'>): number {
  const raw = GEAR.base + Math.max(0, Math.trunc(stats.wgt)) * GEAR.perWgt + Math.max(0, Math.trunc(stats.end)) * GEAR.perEnd;
  const v = GUARD_SLOTS.includes(slot) ? Math.trunc((raw * GEAR.guardPct) / 100) : raw;
  return Math.max(GEAR.min, v);
}

/** 打中的位置离地多高（像素，已经按体格折回标准身材）→ 哪一段 */
export function hitRegion(height: number): GearRegion {
  return height >= GEAR.high ? 'high' : height < GEAR.low ? 'low' : 'mid';
}

/** 超级破坏打飞哪一段的装备：一段，或者全身（超必杀） */
export type FinishRegion = GearRegion | 'all';

/** 超级破坏会打飞的部位：这一段里穿了装备的（后背算中段，不管从哪边打） */
export function finishSlots(max: readonly number[] | undefined, region: FinishRegion): GearSlot[] {
  if (!max) return [];
  return GEAR_SLOTS.filter((s, i) => (max[i] ?? 0) > 0 && (region === 'all' || SLOT_HIT[s].region === region));
}

/**
 * 超级破坏（最后一击）：重的一击打倒对手时，把打中那一段的装备整件打飞；超必杀打飞全身的。
 * 纯演出：不改耐久、不丢技能，下一回合装备照旧。返回 null = 不触发（轻攻击，或者那一段没穿装备）
 */
export function finishRegion(max: readonly number[] | undefined, height: number, heavy: boolean, whole: boolean): FinishRegion | null {
  if (!heavy && !whole) return null;
  const region: FinishRegion = whole ? 'all' : hitRegion(height);
  return finishSlots(max, region).length ? region : null;
}

/**
 * 一次打击扣哪些部位、各扣多少。blocked = 防住了：只磨防御的那个部位（crouching 决定手臂还是腿），按 blockPct 打折。
 * fromBehind = 打在身体靠后的一半上（只有这时才扣后背）。
 * 返回 [部位下标, 扣多少]（不看这个部位还有没有耐久）
 */
export function gearCuts(height: number, amount: number, blocked: boolean, crouching: boolean, fromBehind = false): [number, number][] {
  if (amount <= 0) return [];
  if (blocked) {
    const slot = crouching ? GUARD_SLOT.crouch : GUARD_SLOT.stand;
    return [[GEAR_SLOTS.indexOf(slot), Math.max(1, Math.trunc((amount * GEAR.blockPct) / 100))]];
  }
  const region = hitRegion(height);
  return GEAR_SLOTS.map((s, i): [number, number] => {
    const h = SLOT_HIT[s];
    const hit = h.region === region && (!h.behind || fromBehind);
    return [i, hit ? Math.max(1, Math.trunc((amount * h.pct) / 100)) : 0];
  }).filter(([, cut]) => cut > 0);
}

/** 哪些带绑定技能的部位已经坏了 → 位掩码（按 build.gear.bound 的顺序） */
export function brokenMask(gear: NonNullable<FighterBuild['gear']>, left: readonly number[]): number {
  let mask = 0;
  gear.bound.forEach((slot, k) => {
    const i = GEAR_SLOTS.indexOf(slot);
    if (gear.max[i] > 0 && left[i] <= 0) mask |= 1 << k;
  });
  return mask;
}

/** 算构成的全部输入（构成 = 这些输入的纯函数）。items 只要部位和标签，外观部位不在里面 */
export interface GearInputs {
  stats: Stats;
  items: { slot: string; tags: string[] }[];
  stance?: string;
  customs: CustomMove[];
  /** 一起参与解锁的脚本技能 id（logic/scripts.ts 里登记的；只有本机对局有） */
  scripts?: string[];
  quick?: string[];
  /** 玩家的技能取舍（喜好 / 放弃） */
  prefs?: SkillPrefs;
  frame?: Frame;
}

/** 某些部位坏了之后的构成（不带 gear）。broken 为空 = 装备都完好。itemsBuild 也用它算完好时的构成，保证两边一致 */
export function gearBuild(inputs: GearInputs, broken: readonly string[] = []): FighterBuild {
  const { skills } = evaluateSkills(
    { stats: inputs.stats, items: inputs.items, stance: inputs.stance, ...(broken.length ? { broken } : {}), ...(inputs.prefs ? { prefs: inputs.prefs } : {}) },
    [...scriptRulesById(inputs.scripts ?? []), ...inputs.customs.map(customRule), ...SKILL_RULES],
  );
  return computeBuild(inputs.stats, skills, inputs.quick, inputs.frame);
}

/** 算过的坏法：输入文本 → 位掩码 → 构成。键里带上内置规则全服修改的指纹，规则换了不会用旧的 */
const cache = new Map<string, Map<number, FighterBuild>>();

/**
 * 坏了这些部位之后的构成：第一次用到时现算（只有真坏了才算，不再预先算 2^n 种），之后从缓存里拿。
 * mask = 0 是装备都完好时的构成。返回的构成不带 gear（复制一份），调用的人自己挂上
 */
export function brokenBuild(gear: NonNullable<FighterBuild['gear']>, mask: number): FighterBuild | null {
  if (!gear.inputs) return null;
  const key = `${overridesHash()}|${gear.inputs}`;
  let byMask = cache.get(key);
  if (!byMask) {
    byMask = new Map();
    cache.set(key, byMask);
    // 同时打的对局有限，留几份就够
    if (cache.size > 16) cache.delete(cache.keys().next().value!);
  }
  let b = byMask.get(mask);
  if (!b) {
    b = gearBuild(JSON.parse(gear.inputs) as GearInputs, gear.bound.filter((_, k) => mask & (1 << k)));
    byMask.set(mask, b);
  }
  return structuredClone(b);
}

/** 开一场新比赛用的构成：上一场被打坏、丢了招的，换回装备完好时的那一份（复制一份，不动原来的） */
export function freshBuild(b: FighterBuild): FighterBuild {
  const base = b.gear ? brokenBuild(b.gear, 0) : null;
  if (!base) return structuredClone(b);
  base.gear = structuredClone(b.gear);
  return base;
}

/** 耐久现在算哪一步：0 完好、1 破损（剩一半以下）、2 破坏（归零）。没有这件装备（max = 0）算完好 */
export function gearStage(left: number, max: number): 0 | 1 | 2 {
  if (max <= 0) return 0;
  return left <= 0 ? 2 : left * 2 <= max ? 1 : 0;
}
