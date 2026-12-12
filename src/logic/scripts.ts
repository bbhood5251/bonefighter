import type { SkillRule } from '../data/skills';

// 脚本技能的注册表：玩家上传的技能 JS 文件（data/scriptSkills.ts 负责读文件、校验）在这里登记
// 「技能规则」和「钩子函数」。函数不能放进对局状态（状态每帧整份复制、要能转成 JSON），
// 所以状态里只有招式 id，模拟（logic/sim.ts）按 id 到这里找钩子。
//
// 脚本技能只在本机的对局里生效：联机、爬塔、横板过关都不带（那几处算构成时明确传了招式列表）。

/** 钩子收到的接口：见 logic/sim.ts 的 scriptApi（文档在 .claude/skills/skill-script/SKILL.md） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ScriptApi = any;

export interface HitInfoArg {
  /** 这一下的伤害（被防住是 0） */
  damage: number;
  /** 对手身上的连击数 */
  combo: number;
  /** 打中的位置（像素） */
  x: number;
  y: number;
  /** 造成这一下的招式 id（招式本身，或者它的附属招式 sk_xxx_<名字>） */
  move: string;
  kind: string;
}

export interface ScriptHooks {
  /** 招式开始（第一帧之前） */
  onStart?(api: ScriptApi): void;
  /** 招式每前进一帧（顿帧期间不调） */
  onFrame?(api: ScriptApi): void;
  /** 打中了 */
  onHit?(api: ScriptApi, info: HitInfoArg): void;
  /** 被防住了 */
  onBlock?(api: ScriptApi, info: HitInfoArg): void;
  /** 招式结束（正常收招、被打断、被取消都算） */
  onEnd?(api: ScriptApi): void;
  /** 被动：每帧一次 */
  onTick?(api: ScriptApi): void;
  /** 被动：自己挨了一下 */
  onHurt?(api: ScriptApi, info: HitInfoArg): void;
  /** 被动：自己防住了一下 */
  onGuard?(api: ScriptApi, info: HitInfoArg): void;
}

export interface ScriptSkill {
  /** 'sk_' 开头：技能规则 id，也是招式 id / 被动 id */
  id: string;
  rule: SkillRule;
  hooks: ScriptHooks;
  /** 附属招式的 id（rule.parts 里的）：它们打中 / 被防也回调这个技能的钩子 */
  parts: string[];
}

const SKILLS = new Map<string, ScriptSkill>();
/** 招式 id / 被动 id / 附属招式 id → 技能 */
const BY_MOVE = new Map<string, ScriptSkill>();
/** 钩子抛了错的技能：停掉它的钩子（招式数据还在），界面上显示出来 */
const ERRORS = new Map<string, string>();

export function registerScript(sk: ScriptSkill): void {
  unregisterScript(sk.id);
  SKILLS.set(sk.id, sk);
  BY_MOVE.set(sk.id, sk);
  for (const p of sk.parts) BY_MOVE.set(p, sk);
}

export function unregisterScript(id: string): void {
  const old = SKILLS.get(id);
  if (!old) return;
  SKILLS.delete(id);
  for (const [k, v] of BY_MOVE) if (v === old) BY_MOVE.delete(k);
  ERRORS.delete(id);
}

export function clearScripts(): void {
  SKILLS.clear();
  BY_MOVE.clear();
  ERRORS.clear();
}

/** 登记了脚本技能没有（没有的时候模拟一步都不多走） */
export function hasScripts(): boolean {
  return SKILLS.size > 0;
}

export function scriptRules(): SkillRule[] {
  return [...SKILLS.values()].map((s) => s.rule);
}

export function scriptRulesById(ids: readonly string[]): SkillRule[] {
  return ids.map((id) => SKILLS.get(id)?.rule).filter((r): r is SkillRule => !!r);
}

/** 这个招式 / 被动的钩子（出过错的不给） */
export function hooksOf(id: string): ScriptSkill | undefined {
  const sk = BY_MOVE.get(id);
  return sk && !ERRORS.has(sk.id) ? sk : undefined;
}

export function scriptErrors(): ReadonlyMap<string, string> {
  return ERRORS;
}

/** 调一个钩子；抛错就记下来并停掉这个技能的钩子，对局照常进行 */
export function callHook(sk: ScriptSkill, name: keyof ScriptHooks, api: ScriptApi, info?: HitInfoArg): void {
  const fn = sk.hooks[name] as ((api: ScriptApi, info?: HitInfoArg) => void) | undefined;
  if (!fn) return;
  try {
    fn.call(sk.hooks, api, info);
  } catch (e) {
    const msg = `${name}: ${e instanceof Error ? e.message : String(e)}`;
    ERRORS.set(sk.id, msg);
    console.error(`[脚本技能 ${sk.id}] ${msg}`, e);
  }
}
