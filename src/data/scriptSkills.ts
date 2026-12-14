import { CHAR, type Box } from './character';
import { MOTIONS, MOVES, motionWindow, moveTotal, type HitLevel, type MoveData, type NormalSlot, type Stance } from './moves';
import type { Requirement, SkillRule } from './skills';
import { NORMAL_SLOTS, sanitizeRequires } from './customMoves';
import { FPS, SUB } from '../logic/fixed';
import { IN } from '../logic/input';
import { clearScripts, registerScript, scriptRules, type ScriptHooks, type ScriptSkill } from '../logic/scripts';
import { CLIPS, CLIP_META, REF_POSES, type ClipMeta } from '../render/animations';

// 脚本技能：玩家上传一个 JS 文件，文件里调 defineSkill({...}) 造技能。
// 和招式编辑器的区别：招式数据不夹范围、MoveData 的全部字段都能写（投技、多段、飞行道具、跳起来的招……），
// 还能写钩子函数（开始 / 每帧 / 打中 / 被防 / 结束，被动的每帧 / 挨打 / 防住）在对局里直接改状态，以及自带动作片段。
// 写法和全部接口见 .claude/skills/skill-script/SKILL.md（招式编辑器的「脚本技能」里能下载）。
//
// 文件是玩家自己选的、在自己的浏览器里跑的代码，所以：
// - 只存在这台设备上（不跟账户同步，不进分享码 / 方案包），别人给的文件要自己看过再装；
// - 只在本机对局里生效，联机、爬塔、横板过关不带。

const KEY = 'bf.scriptSkills';
const ID_RE = /^[a-z][a-z0-9_]{0,23}$/;
const PART_RE = /^[a-z][a-z0-9_]{0,15}$/;
const HOOK_NAMES = ['onStart', 'onFrame', 'onHit', 'onBlock', 'onEnd', 'onTick', 'onHurt', 'onGuard'] as const;
const LEVELS: readonly HitLevel[] = ['high', 'mid', 'low'];
const BUTTONS = ['LP', 'HP', 'LK', 'HK'] as const;
const FOLLOW_BUTTONS = ['P', 'K', ...BUTTONS] as const;
/** 一个文件最多造几个技能、一共最多装几个文件 */
export const MAX_SKILLS_PER_FILE = 16;
export const MAX_SCRIPT_FILES = 32;
export const MAX_SCRIPT_BYTES = 200_000;

export interface ScriptFile {
  /** 文件名（同名的再上传就是更新） */
  name: string;
  source: string;
  disabled?: boolean;
}

export interface CompiledSkill extends ScriptSkill {
  /** 自带的动作片段（登记到 render/animations.ts 的 CLIPS，名字 = 技能 id） */
  clip?: { length: number; loop: boolean; keys: { f: number; pose: Record<string, number> }[]; meta?: ClipMeta };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = (msg: string): never => {
  throw new Error(msg);
};

function int(v: unknown, name: string, lo: number, hi: number, d?: number): number {
  if (v === undefined && d !== undefined) return d;
  const n = Number(v);
  if (!Number.isFinite(n)) return fail(`${name} 要是数字`);
  return Math.min(hi, Math.max(lo, Math.trunc(n)));
}

function box(v: unknown, name: string): Box {
  if (!isObj(v)) return fail(`${name} 要写成 { x, y, w, h }`);
  return { x: int(v.x, `${name}.x`, -2000, 2000), y: int(v.y, `${name}.y`, -500, 1000), w: int(v.w, `${name}.w`, 1, 2000), h: int(v.h, `${name}.h`, 1, 1000) };
}

/** 去掉函数、undefined 这些存不进状态的东西 */
function plain<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/**
 * 招式数据：MoveData 的字段原样收（不认识的也留着，方便跟着引擎加的新字段走），
 * 只保证模拟一定会读的那几个是合法的整数；出不了手的（附属招式）去掉指令。
 */
function normMove(raw: unknown, id: string, name: string, part: boolean): MoveData {
  if (!isObj(raw)) return fail(`${part ? `parts.${name}` : 'move'} 要是一个对象（招式数据）`);
  const src = plain(raw);
  const stance: Stance = src.stance === 'crouch' || src.stance === 'air' ? src.stance : 'stand';
  const m = {
    ...src,
    id,
    name: typeof src.name === 'string' && src.name.trim() ? src.name.trim().slice(0, 24) : name,
    stance,
    startup: int(src.startup, 'startup', 1, 300, 6),
    active: int(src.active, 'active', 1, 300, 3),
    recovery: int(src.recovery, 'recovery', 1, 300, 12),
    hitboxes: (Array.isArray(src.hitboxes) ? src.hitboxes : []).map((b, k) => box(b, `hitboxes[${k}]`)),
    damage: int(src.damage, 'damage', 0, 9999, 50),
    hitstun: int(src.hitstun, 'hitstun', 0, 600, 16),
    blockstun: int(src.blockstun, 'blockstun', 0, 600, 12),
    hitstop: int(src.hitstop, 'hitstop', 0, 60, 8),
    push: int(src.push, 'push', 0, 20000, 600),
    level: LEVELS.includes(src.level as HitLevel) ? (src.level as HitLevel) : 'mid',
  } as MoveData;
  if (moveTotal(m) > 600) fail('招式总帧数（startup - 1 + active + recovery）不能超过 600');
  if (src.hurtExtend !== undefined) m.hurtExtend = box(src.hurtExtend, 'hurtExtend');
  if (m.projectile) {
    const p = m.projectile as unknown as Obj;
    for (const k of ['frame', 'x', 'y', 'w', 'h', 'vx', 'life']) if (!Number.isFinite(Number(p[k]))) fail(`projectile.${k} 要是数字`);
  }
  if (m.anim !== undefined && typeof m.anim !== 'string') fail('anim 要是动作片段的名字');
  if (m.parryCounter !== undefined && !MOVES[m.parryCounter]) fail(`parryCounter：没有内置招式 ${m.parryCounter}`);
  if (part) {
    delete m.motion;
    delete m.command;
    delete m.followUp;
    delete m.special;
    return m;
  }
  if (m.motion) {
    if (!isObj(m.motion) || !MOTIONS.includes(m.motion.input)) fail(`motion.input 只能是 ${MOTIONS.join(' / ')}`);
    m.motion = { input: m.motion.input, button: m.motion.button === 'K' ? 'K' : 'P', window: int(m.motion.window, 'motion.window', 4, 60, motionWindow(m.motion.input)) };
    m.special = true;
  }
  if (m.command) {
    if (!isObj(m.command) || !BUTTONS.includes(m.command.button)) fail('command 要写成 { dir, button }，button 是 LP / HP / LK / HK');
    m.command = { dir: int(m.command.dir, 'command.dir', 1, 9), button: m.command.button };
  }
  if (m.followUp) {
    const fu = m.followUp as unknown as Obj;
    const after = (Array.isArray(fu.after) ? fu.after : [fu.after]).filter((a): a is string => typeof a === 'string' && !!a);
    if (!after.length) fail('followUp.after 要写接在哪一招后面（招式 id）');
    if (!FOLLOW_BUTTONS.includes(fu.button as (typeof FOLLOW_BUTTONS)[number])) fail('followUp.button 是 P / K / LP / HP / LK / HK');
    m.followUp = { ...(m.followUp as object), after, button: fu.button, on: fu.on === 'contact' || fu.on === 'miss' ? fu.on : 'hit' } as MoveData['followUp'];
  }
  return m;
}

/** bind：出招方式的简写，等价于在 move 里写 motion / command / followUp，或者规则里写 replaces */
function applyBind(m: MoveData, bind: unknown): NormalSlot | undefined {
  if (bind === undefined) return undefined;
  if (!isObj(bind)) return fail('bind 要是一个对象');
  if (bind.kind === 'slot') {
    if (!NORMAL_SLOTS.includes(bind.slot as NormalSlot)) fail(`bind.slot 只能是 ${NORMAL_SLOTS.join(' / ')}`);
    m.stance = String(bind.slot).split('.')[0] as Stance;
    return bind.slot as NormalSlot;
  }
  if (bind.kind === 'motion') m.motion = { input: bind.input as string, button: bind.button as 'P' | 'K', window: 0 };
  else if (bind.kind === 'command') m.command = { dir: bind.dir as number, button: bind.button as (typeof BUTTONS)[number] };
  else if (bind.kind === 'followup') m.followUp = { after: [bind.after as string], button: bind.button as 'P', on: bind.on === 'contact' || bind.on === 'miss' ? bind.on : 'hit' };
  else fail('bind.kind 只能是 motion / command / slot / followup');
  if (m.motion && !m.motion.window) delete (m.motion as Partial<NonNullable<MoveData['motion']>>).window;
  return undefined;
}

function notationOf(m: MoveData): string {
  const air = m.stance === 'air' ? '空中 ' : '';
  if (m.followUp) return `${MOVES[m.followUp.after[0]]?.name ?? m.followUp.after[0]} ${m.followUp.on === 'contact' ? '碰到' : m.followUp.on === 'miss' ? '没打中' : '命中'}后 ${m.followUp.button}`;
  if (m.motion) return `${air}${m.motion.input}${m.motion.button}`;
  if (m.command) return `${air}${m.command.dir}${m.command.button}`;
  return '';
}

function normClip(raw: unknown): CompiledSkill['clip'] {
  if (!isObj(raw)) return fail('clip 要写成 { length, loop, keys }');
  const length = int(raw.length, 'clip.length', 1, 600);
  if (!Array.isArray(raw.keys) || !raw.keys.length) fail('clip.keys 要是 [[帧, 姿势], ...]');
  const keys = (raw.keys as unknown[]).map((k, n) => {
    const [f, pose] = Array.isArray(k) ? k : isObj(k) ? [k.f, k.pose] : [NaN, null];
    if (!isObj(pose)) return fail(`clip.keys[${n}] 要写成 [帧, { 骨骼: 角度 }]`);
    const out: Record<string, number> = {};
    for (const [bone, v] of Object.entries(pose)) if (Number.isFinite(Number(v))) out[bone] = Number(v);
    return { f: int(f, `clip.keys[${n}] 的帧`, 0, length), pose: out };
  });
  keys.sort((a, b) => a.f - b.f);
  return { length, loop: !!raw.loop, keys, ...(isObj(raw.meta) ? { meta: plain(raw.meta) as unknown as ClipMeta } : {}) };
}

/** 一条 defineSkill({...}) → 技能。写错了抛错（消息给玩家看） */
export function compileSkill(def: unknown): CompiledSkill {
  if (!isObj(def)) return fail('defineSkill 要传一个对象');
  if (typeof def.id !== 'string' || !ID_RE.test(def.id)) fail('id 要是小写字母开头的小写字母 / 数字 / 下划线，最多 24 个字符');
  const id = `sk_${def.id as string}`;
  const name = typeof def.name === 'string' && def.name.trim() ? def.name.trim().slice(0, 24) : fail(`${id}：要写 name`);
  const desc = typeof def.desc === 'string' ? def.desc.trim().slice(0, 200) : '';
  const requires: Requirement = sanitizeRequires(def.requires);
  if (isObj(def.requires) && isObj(def.requires.statsMax)) {
    const mx = Object.entries(def.requires.statsMax).filter(([k, v]) => ['str', 'agi', 'end', 'wgt', 'mag', 'tech'].includes(k) && Number.isFinite(Number(v)));
    if (mx.length) requires.statsMax = Object.fromEntries(mx.map(([k, v]) => [k, Math.trunc(Number(v))]));
  }
  const hooks: ScriptHooks = {};
  const hsrc = isObj(def.hooks) ? { ...def, ...def.hooks } : def;
  for (const h of HOOK_NAMES) {
    const fn = hsrc[h];
    if (fn === undefined) continue;
    if (typeof fn !== 'function') fail(`${id}：${h} 要是函数`);
    hooks[h] = fn as never;
  }
  const base = { id, name, desc, requires, grants: id, custom: true, ...(def.unbreakable === true ? { unbreakable: true } : {}) };
  const parts: MoveData[] = [];
  if (def.parts !== undefined) {
    if (!isObj(def.parts)) fail(`${id}：parts 要写成 { 名字: 招式数据 }`);
    for (const [pn, pv] of Object.entries(def.parts as Obj)) {
      if (!PART_RE.test(pn)) fail(`${id}：附属招式的名字 ${pn} 要是小写字母开头的小写字母 / 数字 / 下划线`);
      parts.push(normMove(pv, `${id}_${pn}`, `${name}·${pn}`, true));
    }
    if (parts.length > 8) fail(`${id}：附属招式最多 8 个`);
  }
  const partIds = parts.map((p) => p.id);
  const withParts = parts.length ? { parts } : {};

  if (def.kind === 'passive') {
    if (def.move !== undefined) fail(`${id}：被动（kind: 'passive'）不写 move`);
    return { id, hooks, parts: partIds, rule: { ...base, ...withParts, kind: 'passive' } };
  }
  if (def.kind !== undefined && def.kind !== 'move') fail(`${id}：kind 只能是 'move' 或 'passive'`);
  const pre = isObj(def.move) ? { ...def.move } : fail(`${id}：要写 move（招式数据）`);
  const replaces0 = applyBind(pre as unknown as MoveData, def.bind);
  const move = normMove(pre, id, name, false);
  const replaces = replaces0 ?? (NORMAL_SLOTS.includes(def.replaces as NormalSlot) ? (def.replaces as NormalSlot) : undefined);
  const clip = def.clip !== undefined ? normClip(def.clip) : undefined;
  if (replaces) {
    if (move.motion || move.command || move.followUp) fail(`${id}：替换普通技（slot / replaces）的招不能再写 motion / command / followUp`);
    move.stance = replaces.split('.')[0] as Stance;
    return { id, hooks, parts: partIds, clip, rule: { ...base, ...withParts, kind: 'normal', replaces, move } };
  }
  if (!move.motion && !move.command && !move.followUp) fail(`${id}：要写出招方式（bind，或者 move 里的 motion / command / followUp）`);
  const notation = typeof def.notation === 'string' && def.notation.trim() ? def.notation.trim().slice(0, 40) : notationOf(move);
  return { id, hooks, parts: partIds, clip, rule: { ...base, ...withParts, kind: 'move', notation, move } };
}

/** 给脚本用的常量（第二个参数 BF）：只读着用 */
const BF = Object.freeze({ SUB, FPS, IN, CHAR, MOTIONS, MOVES, POSES: REF_POSES });

/** 跑一个技能文件，收集它 defineSkill 的技能。语法错、写错字段都抛错 */
export function compileSource(source: string): CompiledSkill[] {
  if (source.length > MAX_SCRIPT_BYTES) fail(`文件太大（最多 ${MAX_SCRIPT_BYTES / 1000} KB）`);
  const defs: unknown[] = [];
  // 玩家自己上传的代码，就在页面里跑（钩子要在模拟里同步调用，隔离不了）
  const run = new Function('defineSkill', 'BF', `"use strict";\n${source}\n`);
  run((d: unknown) => void defs.push(d), BF);
  if (!defs.length) fail('文件里没有调用 defineSkill({...})');
  if (defs.length > MAX_SKILLS_PER_FILE) fail(`一个文件最多 ${MAX_SKILLS_PER_FILE} 个技能`);
  const out = defs.map(compileSkill);
  const ids = new Set<string>();
  for (const s of out) {
    if (ids.has(s.id)) fail(`id 重复：${s.id}`);
    ids.add(s.id);
  }
  return out;
}

// ---------------------------------------------------------------- 本机的脚本库

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

export function getScriptFiles(): ScriptFile[] {
  try {
    const raw = JSON.parse(storage()?.getItem(KEY) ?? '[]');
    return (Array.isArray(raw) ? raw : [])
      .filter((f): f is ScriptFile => isObj(f) && typeof f.name === 'string' && typeof f.source === 'string')
      .map((f) => ({ name: f.name, source: f.source, ...(f.disabled ? { disabled: true } : {}) }));
  } catch {
    return [];
  }
}

function writeFiles(list: ScriptFile[]): void {
  storage()?.setItem(KEY, JSON.stringify(list));
  loadScripts();
}

export interface ScriptFileStatus {
  file: ScriptFile;
  /** 这个文件造出来的技能（文件有错时是空的） */
  skills: CompiledSkill[];
  error?: string;
}

let loaded = false;
let status: ScriptFileStatus[] = [];
/** 脚本登记过的动作片段名（重新加载时先摘掉） */
let ownClips: string[] = [];

/** 重新读本机的脚本库，登记到模拟用的注册表里。一个文件出错不影响别的 */
export function loadScripts(): ScriptFileStatus[] {
  loaded = true;
  clearScripts();
  for (const c of ownClips) {
    delete CLIPS[c];
    delete CLIP_META[c];
  }
  ownClips = [];
  const seen = new Set<string>();
  status = getScriptFiles().map((file): ScriptFileStatus => {
    if (file.disabled) return { file, skills: [] };
    try {
      const skills = compileSource(file.source);
      const dup = skills.find((s) => seen.has(s.id));
      if (dup) return { file, skills: [], error: `id 和别的文件重复：${dup.id}` };
      for (const s of skills) {
        seen.add(s.id);
        registerScript(s);
        if (s.clip) {
          CLIPS[s.id] = { length: s.clip.length, loop: s.clip.loop, keys: s.clip.keys } as (typeof CLIPS)[string];
          if (s.clip.meta) CLIP_META[s.id] = s.clip.meta;
          ownClips.push(s.id);
        }
      }
      return { file, skills };
    } catch (e) {
      return { file, skills: [], error: e instanceof Error ? e.message : String(e) };
    }
  });
  return status;
}

export function scriptStatus(): ScriptFileStatus[] {
  if (!loaded) loadScripts();
  return status;
}

/** 本机对局里参与解锁的脚本技能规则（排在招式编辑器的招式和内置规则前面）。第一次用到时才读脚本库 */
export function activeScriptRules(): SkillRule[] {
  if (!loaded) loadScripts();
  return scriptRules();
}

/** 装一个文件（同名的换掉）。先编译一遍，有错直接抛、不保存 */
export function addScriptFile(name: string, source: string): CompiledSkill[] {
  const skills = compileSource(source);
  const list = getScriptFiles();
  const clean = name.trim().slice(0, 80) || 'skill.js';
  const others = list.filter((f) => f.name !== clean);
  if (others.length >= MAX_SCRIPT_FILES) fail(`最多装 ${MAX_SCRIPT_FILES} 个文件`);
  for (const o of others) {
    if (o.disabled) continue;
    let theirs: CompiledSkill[] = [];
    try {
      theirs = compileSource(o.source);
    } catch {
      /* 那个文件自己有错，不挡这个 */
    }
    const dup = skills.find((s) => theirs.some((t) => t.id === s.id));
    if (dup) fail(`id ${dup.id} 已经被 ${o.name} 用了`);
  }
  writeFiles([...others, { name: clean, source }]);
  return skills;
}

export function removeScriptFile(name: string): void {
  writeFiles(getScriptFiles().filter((f) => f.name !== name));
}

export function setScriptFileDisabled(name: string, disabled: boolean): void {
  writeFiles(getScriptFiles().map((f) => (f.name === name ? { name: f.name, source: f.source, ...(disabled ? { disabled: true } : {}) } : f)));
}
