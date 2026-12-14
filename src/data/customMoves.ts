import { sanitizeSounds } from '../audio/presets';
import type { Box } from './character';
import { MOTIONS, MOVES, motionWindow, moveTotal, type HitLevel, type MoveData, type NormalSlot, type Stance } from './moves';
import type { Requirement, SkillRule } from './skills';
import type { Stats } from '../logic/build';
import type { ButtonName } from '../logic/input';
import { tr } from '../i18n/lang';

// 自定义招式（招式编辑器）：一份招式数据 + 出招方式 + 解锁条件，等价于一条自带招式的技能规则。
// 数据来自本机存储或联机对方，进入逻辑层之前一律经过 sanitizeCustomMove 规范化并夹到合理范围，
// 保证双方算出同样的角色构成，也防止对方塞进 0 帧发生、上万伤害之类的数据。

/** 出招方式：替换某个按键位置的普通技 / 搓招必杀技 / 方向 + 按键的特殊技 / 接在某招后面的衍生技 */
export type MoveBind =
  | { kind: 'slot'; slot: NormalSlot }
  | { kind: 'motion'; input: string; button: 'P' | 'K' }
  | { kind: 'command'; dir: number; button: ButtonName }
  | { kind: 'followup'; after: string; button: FollowButton; on: 'hit' | 'contact' | 'miss' };

export type FollowButton = ButtonName | 'P' | 'K';
export const FOLLOW_BUTTONS: readonly FollowButton[] = ['P', 'K', 'LP', 'HP', 'LK', 'HK'];
/** 衍生技能接的招式 id：内置招式或自定义招式 */
const AFTER_RE = /^[a-z][a-z0-9_]{0,31}$/;

export interface CustomMove {
  /** 'cm_' 开头，同时是招式 id 与技能规则 id */
  id: string;
  move: MoveData;
  bind: MoveBind;
  requires: Requirement;
  desc: string;
  /** 停用：保留在招式库里但不参与解锁 */
  disabled?: boolean;
  /** 不怕部位破坏：解锁之后，部位标签那个部位被打坏也不失效（见 SkillRule.unbreakable） */
  unbreakable?: boolean;
}

export const BUTTONS: readonly ButtonName[] = ['LP', 'HP', 'LK', 'HK'];
export const NORMAL_SLOTS: readonly NormalSlot[] = (['stand', 'crouch', 'air'] as const).flatMap((st) =>
  BUTTONS.map((b) => `${st}.${b}` as NormalSlot),
);
/** 特殊技可用的方向（2 是蹲、7~9 是跳，用替换普通技代替） */
export const COMMAND_DIRS: readonly number[] = [6, 3, 4, 1];
export const EQUIP_SLOTS = ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'] as const;
const LEVELS: readonly HitLevel[] = ['high', 'mid', 'low'];
const STAT_KEYS: readonly (keyof Stats)[] = ['str', 'agi', 'end', 'wgt', 'mag', 'tech'];

/** 每个数值字段的取值范围，编辑器的输入框也用这张表 */
export const LIMITS = {
  startup: [1, 40],
  active: [1, 30],
  recovery: [2, 60],
  damage: [1, 300],
  hitstun: [0, 60],
  blockstun: [0, 60],
  hitstop: [0, 20],
  push: [0, 2000],
  weapon: [0, 120],
  boxX: [-200, 300],
  boxY: [-20, 260],
  boxW: [4, 300],
  boxH: [4, 260],
  advanceVx: [-1500, 1500],
  projX: [-50, 200],
  projY: [0, 200],
  projSize: [8, 120],
  projVx: [200, 2000],
  projLife: [10, 180],
} as const satisfies Record<string, readonly [number, number]>;

export const MAX_HITBOXES = 3;
/** 联机时每位玩家最多带几个自定义招式 */
export const MAX_REMOTE_MOVES = 8;
const ID_RE = /^cm_[a-z0-9_]{1,24}$/;
const ANIM_RE = /^[a-z0-9_]{1,32}$/;
const STANCE_RE = /^[a-z][a-z0-9_]{0,23}$/;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function int(v: unknown, [lo, hi]: readonly [number, number], d = lo): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.trunc(n))) : d;
}

function box(v: unknown): Box | null {
  if (!isObj(v)) return null;
  return { x: int(v.x, LIMITS.boxX, 0), y: int(v.y, LIMITS.boxY, 0), w: int(v.w, LIMITS.boxW, 40), h: int(v.h, LIMITS.boxH, 30) };
}

function str(v: unknown, max: number, d: string): string {
  const s = typeof v === 'string' ? v.trim().slice(0, max) : '';
  return s || d;
}

export function slotStance(slot: NormalSlot): Stance {
  return slot.split('.')[0] as Stance;
}

function sanitizeBind(v: unknown): MoveBind {
  if (isObj(v)) {
    if (v.kind === 'slot' && NORMAL_SLOTS.includes(v.slot as NormalSlot)) return { kind: 'slot', slot: v.slot as NormalSlot };
    if (v.kind === 'motion' && MOTIONS.includes(v.input as string)) {
      return { kind: 'motion', input: v.input as string, button: v.button === 'K' ? 'K' : 'P' };
    }
    if (v.kind === 'followup' && typeof v.after === 'string' && AFTER_RE.test(v.after)) {
      return {
        kind: 'followup',
        after: v.after,
        button: FOLLOW_BUTTONS.includes(v.button as FollowButton) ? (v.button as FollowButton) : 'P',
        on: v.on === 'contact' || v.on === 'miss' ? v.on : 'hit',
      };
    }
    if (v.kind === 'command' && COMMAND_DIRS.includes(Number(v.dir))) {
      return { kind: 'command', dir: Number(v.dir), button: BUTTONS.includes(v.button as ButtonName) ? (v.button as ButtonName) : 'HP' };
    }
  }
  return { kind: 'slot', slot: 'stand.HP' };
}

export function sanitizeRequires(v: unknown): Requirement {
  const r = isObj(v) ? v : {};
  const out: Requirement = {};
  const tag = (t: unknown) => String(t).trim().slice(0, 24);
  if (isObj(r.tags)) {
    const tags = Object.entries(r.tags)
      .map(([t, n]) => [tag(t), int(n, [1, 8], 1)] as const)
      .filter(([t]) => t)
      .slice(0, 6);
    if (tags.length) out.tags = Object.fromEntries(tags);
  }
  if (isObj(r.slotTags)) {
    const slots = Object.entries(r.slotTags)
      .filter(([s, ts]) => (EQUIP_SLOTS as readonly string[]).includes(s) && Array.isArray(ts))
      .map(([s, ts]) => [s, (ts as unknown[]).map(tag).filter(Boolean).slice(0, 6)] as const)
      .filter(([, ts]) => ts.length);
    if (slots.length) out.slotTags = Object.fromEntries(slots);
  }
  if (isObj(r.stats)) {
    const stats = STAT_KEYS.filter((k) => r.stats && (r.stats as Record<string, unknown>)[k] !== undefined).map(
      (k) => [k, int((r.stats as Record<string, unknown>)[k], [0, 99])] as const,
    );
    if (stats.length) out.stats = Object.fromEntries(stats);
  }
  // 站姿：只收形如站姿 id 的短字符串（不认识的 id 等于永远不满足）
  if (Array.isArray(r.stance)) {
    const stance = [...new Set(r.stance.filter((x): x is string => typeof x === 'string' && STANCE_RE.test(x)))].slice(0, 8);
    if (stance.length) out.stance = stance;
  }
  return out;
}

/** 规范化一个自定义招式；id 不合法时返回 null。幂等：对结果再处理一次得到相同数据 */
export function sanitizeCustomMove(raw: unknown): CustomMove | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return null;
  const id = raw.id;
  const src = isObj(raw.move) ? raw.move : {};
  const bind = sanitizeBind(raw.bind);
  const stance: Stance =
    bind.kind === 'slot' ? slotStance(bind.slot) : src.stance === 'crouch' ? 'crouch' : 'stand';

  const m: MoveData = {
    id,
    name: str(src.name, 16, '自定义招式'),
    stance,
    startup: int(src.startup, LIMITS.startup, 6),
    active: int(src.active, LIMITS.active, 3),
    recovery: int(src.recovery, LIMITS.recovery, 12),
    hitboxes: (Array.isArray(src.hitboxes) ? src.hitboxes : [])
      .map(box)
      .filter((b): b is Box => !!b)
      .slice(0, MAX_HITBOXES),
    damage: int(src.damage, LIMITS.damage, 50),
    hitstun: int(src.hitstun, LIMITS.hitstun, 16),
    blockstun: int(src.blockstun, LIMITS.blockstun, 12),
    hitstop: int(src.hitstop, LIMITS.hitstop, 8),
    push: int(src.push, LIMITS.push, 600),
    level: LEVELS.includes(src.level as HitLevel) ? (src.level as HitLevel) : 'mid',
  };
  const total = moveTotal(m);
  const frame = (v: unknown) => int(v, [0, total], 0);

  const hurt = box(src.hurtExtend);
  if (hurt) m.hurtExtend = hurt;
  if (src.knockdown) m.knockdown = true;
  if (src.launch) m.launch = true;
  if (src.armor) m.armor = true;
  // 魔法招式：伤害看魔不看力
  if (src.magic) m.magic = true;
  // 破体：伤害按对手最大血量放大
  if (src.hpScale) m.hpScale = true;
  if (src.wield) m.wield = true;
  if (src.weapon !== undefined) {
    const w = int(src.weapon, LIMITS.weapon);
    if (w) m.weapon = w;
  }
  if (typeof src.anim === 'string' && ANIM_RE.test(src.anim)) m.anim = src.anim;
  const sound = sanitizeSounds(src.sound, ['swing', 'hit', 'projectile']);
  if (sound) m.sound = sound;

  if (bind.kind === 'motion') {
    m.special = true;
    m.motion = { input: bind.input, button: bind.button, window: motionWindow(bind.input) };
    // 超必杀：消耗 1~2 格能量（只有搓招必杀技可以）
    const sup = int(src.super, [0, 2], 0);
    if (sup) m.super = sup;
  } else {
    if (bind.kind === 'command') {
      m.command = { dir: bind.dir, button: bind.button };
      // 连携小技：只有「方向 + 按键」的特殊技可以（闪避、当身不算）
      if (src.chain && !isObj(src.evade) && !Array.isArray(src.parry)) m.chain = true;
    }
    if (bind.kind === 'followup') m.followUp = { after: [bind.after], button: bind.button, on: bind.on };
    // 必杀技本身不能再取消；普通技/特殊技可以按按键位置取消接普通技，或取消接必杀技
    const cancel = (Array.isArray(src.cancelInto) ? src.cancelInto : []).filter(
      (s, i, a): s is NormalSlot => NORMAL_SLOTS.includes(s as NormalSlot) && slotStance(s as NormalSlot) !== 'air' && a.indexOf(s) === i,
    );
    if (cancel.length) m.cancelInto = cancel;
    if (src.specialCancel) m.specialCancel = true;
  }

  if (Array.isArray(src.invuln)) {
    const a = frame(src.invuln[0]);
    const b = frame(src.invuln[1]);
    m.invuln = [Math.min(a, b), Math.max(a, b)];
  }
  // 闪避：帧内打不到，躲开攻击后可以取消出任何招
  if (isObj(src.evade) && Array.isArray(src.evade.frames)) {
    const a = frame(src.evade.frames[0]);
    const b = frame(src.evade.frames[1]);
    m.evade = { frames: [Math.min(a, b), Math.max(a, b)], ...(src.evade.through ? { through: true } : {}) };
  }
  // 当身：可以只接某些段位；反击只能用内置招式（不能再是当身）
  if (Array.isArray(src.parry)) {
    const a = frame(src.parry[0]);
    const b = frame(src.parry[1]);
    m.parry = [Math.min(a, b), Math.max(a, b)];
    const lv = Array.isArray(src.parryLevels)
      ? LEVELS.filter((l) => (src.parryLevels as unknown[]).includes(l))
      : [];
    if (lv.length && lv.length < LEVELS.length) m.parryLevels = lv;
    const c = src.parryCounter;
    if (typeof c === 'string' && MOVES[c] && !MOVES[c].parry && !MOVES[c].super) m.parryCounter = c;
  }
  // 防反：防御硬直里出招，消耗半格或一格能量（只有搓招/特殊技，和超必杀互斥）
  if ((bind.kind === 'motion' || bind.kind === 'command') && !m.super) {
    const gc = Math.round(int(src.guardCancel, [0, 1000], 0) / 500) * 500;
    if (gc) m.guardCancel = gc;
  }
  if (isObj(src.advance)) {
    const a = frame(src.advance.from);
    const b = frame(src.advance.to);
    const vx = int(src.advance.vx, LIMITS.advanceVx, 0);
    if (vx && a !== b) m.advance = { from: Math.min(a, b), to: Math.max(a, b), vx };
  }
  if (isObj(src.projectile) && stance !== 'air') {
    const p = src.projectile;
    m.projectile = {
      frame: int(p.frame, [0, total - 1], m.startup - 1),
      x: int(p.x, LIMITS.projX, 80),
      y: int(p.y, LIMITS.projY, 90),
      w: int(p.w, LIMITS.projSize, 36),
      h: int(p.h, LIMITS.projSize, 32),
      vx: int(p.vx, LIMITS.projVx, 650),
      life: int(p.life, LIMITS.projLife, 150),
    };
  }

  return {
    id,
    move: m,
    bind,
    requires: sanitizeRequires(raw.requires),
    desc: str(raw.desc, 60, ''),
    ...(raw.disabled ? { disabled: true } : {}),
    ...(raw.unbreakable === true ? { unbreakable: true } : {}),
  };
}

/** 联机收到的自定义招式列表：逐个规范化、去重、限量 */
export function sanitizeRemoteMoves(raw: unknown): CustomMove[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomMove[] = [];
  for (const r of raw) {
    const c = sanitizeCustomMove(r);
    if (c && !out.some((o) => o.id === c.id)) out.push(c);
    if (out.length >= MAX_REMOTE_MOVES) break;
  }
  return out;
}

/** 出招方式的文字记法，例如 236P、6HP、蹲 HK */
export function bindNotation(b: MoveBind): string {
  if (b.kind === 'motion') return `${b.input}${b.button}`;
  if (b.kind === 'command') return `${b.dir}${b.button}`;
  if (b.kind === 'followup') {
    const after = MOVES[b.after]?.name ?? tr('自定义招式', 'custom move');
    return tr(`${after}${b.on === 'hit' ? '命中' : '碰到'}后 ${b.button}`, `After ${after} ${b.on === 'hit' ? 'hits' : 'connects'} ${b.button}`);
  }
  return '';
}

/** 转成技能规则，和内置规则一起参与解锁判定 */
export function customRule(c: CustomMove): SkillRule {
  const base = { id: c.id, name: c.move.name, grants: c.id, desc: c.desc, requires: c.requires, move: c.move, custom: true, ...(c.unbreakable ? { unbreakable: true } : {}) };
  if (c.bind.kind === 'slot') return { ...base, kind: 'normal', replaces: c.bind.slot };
  return { ...base, kind: 'move', notation: bindNotation(c.bind) };
}

/** 以某个招式为模板新建（换上新 id，去掉只属于内置招式的出招方式） */
export function customFrom(template: MoveData, id: string, bind: MoveBind): CustomMove {
  const move: MoveData = { ...structuredClone(template), id, name: tr(`${template.name}·改`, `${template.name} (Mod)`), anim: template.anim ?? template.id };
  delete move.motion;
  delete move.command;
  delete move.special;
  return sanitizeCustomMove({ id, move, bind, requires: {}, desc: '' })!;
}

export function newCustomId(): string {
  return `cm_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
