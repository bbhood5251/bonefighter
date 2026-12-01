import { NORMAL_SLOTS, sanitizeCustomMove, sanitizeRequires, type MoveBind } from './customMoves';
import { MOVES, MOVE_TABLE, normalAt, type MoveData } from './moves';
import { SKILL_RULES, type Requirement, type SkillRule } from './skills';
import type { Stats } from '../logic/build';

// 内置招式（MOVES）和内置技能规则（SKILL_RULES）的全服修改：管理员在招式编辑器里改，存在服务器上，
// 每个客户端启动时取一次（account/builtinSync.ts），用 applyBuiltinOverrides 直接改写 MOVES / SKILL_RULES，
// 所以游戏其余部分不用知道有这回事。联机时双方比 overridesHash()，不一致就不开打。
//
// 招式的修改只存「和出厂数据不同的、招式编辑器能改的字段」，应用时把这些字段夹到编辑器的合法范围
// （sanitizeCustomMove），没改的字段保持出厂原样（包括编辑器管不到的：投技、多段、陷阱……）。
// 出招方式（指令 / 按键位置）不能改：内置招式的按键位置写在 MOVE_TABLE 里，改了会和别的数据对不上。

/** 招式里招式编辑器能改的字段：只有这些能被修改 */
export const EDITABLE_MOVE_KEYS = [
  'name', 'startup', 'active', 'recovery', 'hitboxes', 'damage', 'hitstun', 'blockstun', 'hitstop', 'push', 'level',
  'hurtExtend', 'knockdown', 'launch', 'armor', 'magic', 'wield', 'weapon', 'anim', 'sound', 'super', 'chain',
  'cancelInto', 'specialCancel', 'invuln', 'evade', 'parry', 'parryLevels', 'parryCounter', 'guardCancel', 'advance', 'projectile',
] as const satisfies readonly (keyof MoveData)[];
type EditableKey = (typeof EDITABLE_MOVE_KEYS)[number];

/** 招式修改：字段 → 新值（null = 去掉这个字段） */
export type MovePatch = Partial<Record<EditableKey, unknown>>;
/** 规则修改：只能改名字、说明、出招表记法、解锁条件 */
export interface RulePatch {
  name?: string;
  desc?: string;
  notation?: string;
  requires?: Requirement;
}
export interface BuiltinOverrides {
  moves: Record<string, MovePatch>;
  rules: Record<string, RulePatch>;
}

const DEFAULT_MOVES: Record<string, MoveData> = structuredClone(MOVES);
const DEFAULT_RULES: SkillRule[] = structuredClone(SKILL_RULES as SkillRule[]);
const RULE_INDEX = new Map(DEFAULT_RULES.map((r, i) => [r.id, i]));

/** 现在生效的修改（已清洗） */
let active: BuiltinOverrides = { moves: {}, rules: {} };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function defaultMove(id: string): MoveData | undefined {
  return DEFAULT_MOVES[id];
}

export function defaultRule(id: string): SkillRule | undefined {
  const i = RULE_INDEX.get(id);
  return i === undefined ? undefined : DEFAULT_RULES[i];
}

/** 解锁这个内置招式的规则（出招 / 替换普通技那条）；基础招式没有 */
export function ruleForMove(id: string): SkillRule | undefined {
  return SKILL_RULES.find((r) => r.grants === id && (r.kind === 'move' || r.kind === 'normal'));
}

/** 内置招式的出招方式：沿用它原来的指令或按键位置 */
export function defaultBind(m: MoveData): MoveBind {
  if (m.motion) return { kind: 'motion', input: m.motion.input, button: m.motion.button };
  if (m.command) return { kind: 'command', dir: m.command.dir, button: m.command.button };
  if (m.followUp) return { kind: 'followup', after: m.followUp.after[0], button: m.followUp.button, on: m.followUp.on ?? 'hit' };
  const slot = NORMAL_SLOTS.find((s) => normalAt(MOVE_TABLE, s) === m.id);
  if (slot) return { kind: 'slot', slot };
  return { kind: 'slot', slot: m.stance === 'air' ? 'air.HP' : `${m.stance}.HP` };
}

/** 按招式编辑器的规则清洗一份内置招式（只看编辑器能改的字段；出招方式固定为出厂的） */
function editorView(id: string, move: MoveData): Record<string, unknown> {
  const d = DEFAULT_MOVES[id];
  const c = sanitizeCustomMove({ id: 'cm_builtin', move: { ...move, stance: d.stance }, bind: defaultBind(d), requires: {}, desc: '' })!;
  return c.move as unknown as Record<string, unknown>;
}

/** 修改套到出厂数据上，得到最终的招式（patch 应已清洗）。嵌套对象和出厂的合并，保留编辑器管不到的子字段 */
function merged(id: string, patch: MovePatch): MoveData {
  const out = structuredClone(DEFAULT_MOVES[id]) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete out[k];
    else if (isObj(v) && isObj(out[k])) out[k] = { ...(out[k] as object), ...structuredClone(v) };
    else out[k] = structuredClone(v);
  }
  return out as unknown as MoveData;
}

/** 两份编辑器视图里不一样的字段 */
function diffViews(base: Record<string, unknown>, ed: Record<string, unknown>, keys: readonly EditableKey[]): MovePatch {
  const out: MovePatch = {};
  for (const k of keys) if (!same(base[k], ed[k])) out[k] = ed[k] ?? null;
  return out;
}

/** 清洗一条招式修改：只留能改的字段，值夹到编辑器的范围；和出厂一样的字段丢掉 */
export function cleanMovePatch(id: string, raw: unknown): MovePatch {
  const d = DEFAULT_MOVES[id];
  if (!d || !isObj(raw)) return {};
  const keys = EDITABLE_MOVE_KEYS.filter((k) => k in raw);
  if (!keys.length) return {};
  const draft = structuredClone(d) as unknown as Record<string, unknown>;
  for (const k of keys) {
    if (raw[k] === null || raw[k] === undefined) delete draft[k];
    else draft[k] = raw[k];
  }
  return diffViews(editorView(id, d), editorView(id, draft as unknown as MoveData), keys);
}

/** 编辑器里改好的招式 → 和出厂数据比出的修改 */
export function diffMove(id: string, edited: MoveData): MovePatch {
  if (!DEFAULT_MOVES[id]) return {};
  return diffViews(editorView(id, DEFAULT_MOVES[id]), editorView(id, edited), EDITABLE_MOVE_KEYS);
}

/** 编辑器里改好的招式套上去之后的样子（试招用） */
export function previewMove(id: string, edited: MoveData): MoveData {
  return merged(id, diffMove(id, edited));
}

const STAT_KEYS: readonly (keyof Stats)[] = ['str', 'agi', 'end', 'wgt', 'mag'];

function cleanStatsMax(v: unknown): Partial<Stats> | undefined {
  if (!isObj(v)) return undefined;
  const out: Partial<Stats> = {};
  for (const k of STAT_KEYS) {
    const n = Number(v[k]);
    if (v[k] !== undefined && v[k] !== '' && Number.isFinite(n)) out[k] = Math.min(99, Math.max(0, Math.trunc(n)));
  }
  return Object.keys(out).length ? out : undefined;
}

/** 解锁条件的清洗：自定义招式那一套，再加上属性上限（内置规则用到） */
export function cleanRequires(v: unknown): Requirement {
  const r = sanitizeRequires(v);
  const max = isObj(v) ? cleanStatsMax(v.statsMax) : undefined;
  return max ? { ...r, statsMax: max } : r;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** 清洗一条规则修改；和出厂一样的字段丢掉 */
export function cleanRulePatch(id: string, raw: unknown): RulePatch {
  const d = defaultRule(id);
  if (!d || !isObj(raw)) return {};
  const out: RulePatch = {};
  const name = text(raw.name, 16);
  if (name && name !== d.name) out.name = name;
  if (typeof raw.desc === 'string' && text(raw.desc, 120) !== d.desc) out.desc = text(raw.desc, 120);
  if (typeof raw.notation === 'string' && text(raw.notation, 24) !== (d.notation ?? '')) out.notation = text(raw.notation, 24);
  if (isObj(raw.requires)) {
    const req = cleanRequires(raw.requires);
    if (!same(req, cleanRequires(d.requires))) out.requires = req;
  }
  return out;
}

/** 清洗服务器（或本机缓存）来的整份修改；不认识的 id 丢掉 */
export function cleanOverrides(raw: unknown): BuiltinOverrides {
  const out: BuiltinOverrides = { moves: {}, rules: {} };
  if (!isObj(raw)) return out;
  if (isObj(raw.moves)) {
    for (const id of Object.keys(raw.moves).sort()) {
      const p = cleanMovePatch(id, raw.moves[id]);
      if (Object.keys(p).length) out.moves[id] = p;
    }
  }
  if (isObj(raw.rules)) {
    for (const id of Object.keys(raw.rules).sort()) {
      const p = cleanRulePatch(id, raw.rules[id]);
      if (Object.keys(p).length) out.rules[id] = p;
    }
  }
  return out;
}

/** 原地改写一个对象（别的模块拿着它的引用也能看到新值） */
function replaceIn(target: object, src: object): void {
  const t = target as Record<string, unknown>;
  for (const k of Object.keys(t)) delete t[k];
  Object.assign(t, structuredClone(src));
}

/** 先恢复出厂数据，再套上这份修改（会清洗）。返回实际生效的修改 */
export function applyBuiltinOverrides(raw: unknown): BuiltinOverrides {
  const o = cleanOverrides(raw);
  for (const id of new Set([...Object.keys(active.moves), ...Object.keys(o.moves)])) {
    replaceIn(MOVES[id], o.moves[id] ? merged(id, o.moves[id]) : DEFAULT_MOVES[id]);
  }
  const rules = SKILL_RULES as SkillRule[];
  for (const id of new Set([...Object.keys(active.rules), ...Object.keys(o.rules)])) {
    const i = RULE_INDEX.get(id)!;
    replaceIn(rules[i], { ...DEFAULT_RULES[i], ...structuredClone(o.rules[id] ?? {}) });
  }
  active = o;
  return structuredClone(o);
}

/** 现在生效的修改 */
export function activeOverrides(): BuiltinOverrides {
  return structuredClone(active);
}

export function isMoveOverridden(id: string): boolean {
  return !!active.moves[id];
}

export function isRuleOverridden(id: string): boolean {
  return !!active.rules[id];
}

/** 生效修改的指纹：联机双方必须一样（没有修改时是空字符串） */
export function overridesHash(o: BuiltinOverrides = active): string {
  if (!Object.keys(o.moves).length && !Object.keys(o.rules).length) return '';
  const s = JSON.stringify(o);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16)}:${s.length}`;
}
