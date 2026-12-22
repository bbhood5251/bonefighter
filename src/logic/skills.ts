import type { MoveData, MoveMod, NormalSlot } from '../data/moves';
import { SKILL_RULES, type SkillRule } from '../data/skills';
import type { Stats } from './build';

// 技能规则引擎：纯函数，只看「每件装备的部位与标签」、总属性和站姿。
// 与装备库/图片无关，因此逻辑层和测试都可以直接使用。

/**
 * 玩家自己的技能取舍（规则 id）：
 * prefer 喜好：排到所有规则前面（按这里的先后），抢同一个按键位置 / 同一个指令时它赢；
 * ban 放弃：条件够了也不解锁，按出来的是原来那个位置的招。
 */
export interface SkillPrefs {
  prefer?: readonly string[];
  ban?: readonly string[];
}

const PREF_MAX = 48;
const prefIds = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[\w:.-]{1,64}$/.test(x)))].slice(0, PREF_MAX) : []);

/** 清洗（存档 / 联机对面来的）：只留像 id 的字符串，去重、限个数；放弃的不再算喜好。两项都空 = {} */
export function cleanPrefs(v: unknown): SkillPrefs {
  const o = (v && typeof v === 'object' ? v : {}) as { prefer?: unknown; ban?: unknown };
  const ban = prefIds(o.ban);
  const prefer = prefIds(o.prefer).filter((id) => !ban.includes(id));
  return { ...(prefer.length ? { prefer } : {}), ...(ban.length ? { ban } : {}) };
}

export const hasPrefs = (p: SkillPrefs | undefined): p is SkillPrefs => !!p && !!(p.prefer?.length || p.ban?.length);

export interface SkillInput {
  stats: Stats;
  items: readonly { slot: string; tags: readonly string[] }[];
  /** 站姿 id；不传 = 没有站姿，要求站姿的规则都不解锁 */
  stance?: string;
  /** 已经被打坏的部位：按部位判断的条件（slotTags）一律不满足（规则写了 unbreakable 的除外）；按件数算的标签、属性照旧 */
  broken?: readonly string[];
  /** 玩家的技能取舍 */
  prefs?: SkillPrefs;
}

export type Check =
  | { kind: 'tag'; tag: string; have: number; need: number; ok: boolean }
  | { kind: 'slot'; slot: string; tags: readonly string[]; ok: boolean }
  | { kind: 'stat'; stat: keyof Stats; have: number; need: number; ok: boolean }
  /** 属性上限：have 不能超过 max */
  | { kind: 'statMax'; stat: keyof Stats; have: number; max: number; ok: boolean }
  | { kind: 'stance'; stances: readonly string[]; ok: boolean }
  /** 玩家自己放弃了这条（ok 永远是 false） */
  | { kind: 'ban'; ok: false };

export interface RuleResult {
  rule: SkillRule;
  ok: boolean;
  checks: Check[];
  /** 条件满足，但同一按键位置已被排在前面的规则替换 */
  shadowedBy?: SkillRule;
}

export interface Skills {
  /** 解锁的招式 id */
  moves: string[];
  /** 解锁的被动 id */
  passives: string[];
  /** 普通技替换：按键位置 → 招式 id */
  normals: Partial<Record<NormalSlot, string>>;
  /** 普通技数值修正（按规则顺序） */
  mods: MoveMod[];
  /** 自定义招式的数据（规则自带 move 定义，解锁后才会出现在这里） */
  moveDefs?: Record<string, MoveData>;
}

export const NO_SKILLS: Skills = { moves: [], passives: [], normals: {}, mods: [] };

export function evaluateSkills(input: SkillInput, rules: readonly SkillRule[] = SKILL_RULES): { skills: Skills; report: RuleResult[] } {
  const ban = new Set(input.prefs?.ban);
  const prefer = input.prefs?.prefer ?? [];
  let live = rules.filter((rule) => !rule.disabled && !(input.stance && rule.notStance?.includes(input.stance)));
  if (prefer.length) {
    // 喜好的排到最前面（稳定排序：其余的先后不变）
    const rank = (r: SkillRule) => {
      const i = prefer.indexOf(r.id);
      return i < 0 ? prefer.length : i;
    };
    live = [...live].sort((a, b) => rank(a) - rank(b));
  }
  const report = live.map((rule): RuleResult => {
    const checks: Check[] = [];
    const r = rule.requires;
    for (const [tag, need] of Object.entries(r.tags ?? {})) {
      const have = input.items.filter((it) => it.tags.includes(tag)).length;
      checks.push({ kind: 'tag', tag, have, need, ok: have >= need });
    }
    for (const [slot, tags] of Object.entries(r.slotTags ?? {})) {
      const ok = (rule.unbreakable || !input.broken?.includes(slot)) && input.items.some((it) => it.slot === slot && it.tags.some((t) => tags.includes(t)));
      checks.push({ kind: 'slot', slot, tags, ok });
    }
    for (const [stat, need] of Object.entries(r.stats ?? {}) as [keyof Stats, number][]) {
      const have = input.stats[stat] ?? 0;
      checks.push({ kind: 'stat', stat, have, need, ok: have >= need });
    }
    for (const [stat, max] of Object.entries(r.statsMax ?? {}) as [keyof Stats, number][]) {
      const have = input.stats[stat] ?? 0;
      checks.push({ kind: 'statMax', stat, have, max, ok: have <= max });
    }
    // 没给站姿 = 站姿的规则一条都不中（只剩默认那套普通技，没有连携小技）。游戏里总有一个站姿；只有测试和工具会不传
    if (r.stance) checks.push({ kind: 'stance', stances: r.stance, ok: !!input.stance && r.stance.includes(input.stance) });
    if (ban.has(rule.id)) checks.push({ kind: 'ban', ok: false });
    return { rule, ok: checks.every((c) => c.ok), checks };
  });
  const unlocked = report.filter((r) => r.ok).map((r) => r.rule);
  const normals: Skills['normals'] = {};
  const owner: Partial<Record<NormalSlot, SkillRule>> = {};
  for (const r of report) {
    const slot = r.rule.replaces;
    if (!r.ok || r.rule.kind !== 'normal' || !slot || !r.rule.grants) continue;
    if (owner[slot]) r.shadowedBy = owner[slot];
    else {
      owner[slot] = r.rule;
      normals[slot] = r.rule.grants!;
    }
  }
  // 只收录实际生效（解锁且没被覆盖）的自定义招式
  const moveDefs: Record<string, MoveData> = {};
  for (const r of report) {
    const m = r.rule.move;
    if (r.ok && !r.shadowedBy && m && r.rule.grants === m.id && (r.rule.kind === 'move' || r.rule.kind === 'normal')) {
      moveDefs[m.id] = structuredClone(m);
    }
    if (r.ok && !r.shadowedBy && r.rule.parts) for (const p of r.rule.parts) moveDefs[p.id] = structuredClone(p);
  }
  return {
    skills: {
      moves: unlocked.filter((r) => r.kind === 'move' && r.grants).map((r) => r.grants!),
      passives: unlocked.filter((r) => r.kind === 'passive' && r.grants).map((r) => r.grants!),
      normals,
      mods: unlocked.filter((r) => r.kind === 'modifier' && r.modify).map((r) => structuredClone(r.modify!)),
      moveDefs,
    },
    report,
  };
}
