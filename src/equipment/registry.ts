import { isAdmin } from '../account/admin';
import { type DataKey, dataKey, noteLocalChange } from '../account/session';
import { sanitizeSounds } from '../audio/presets';
import { customRule, sanitizeCustomMove, type CustomMove } from '../data/customMoves';
import { activeScriptRules } from '../data/scriptSkills';
import { BUILTIN_ITEMS, MORPH_GUN, PLAIN_SWORD } from '../data/equipment';
import { SKILL_RULES, type SkillRule } from '../data/skills';
import { BASE_STATS, addStats, computeBuild, type FighterBuild, type Stats } from '../logic/build';
import { GEAR_SLOTS, gearDurability, type GearInputs } from '../logic/gear';
import { bodyById, bodyStats } from '../data/bodies';
import { cleanPrefs, evaluateSkills, hasPrefs, type SkillPrefs } from '../logic/skills';
import { tr } from '../i18n/lang';
import { ownedTieredItems, replaceMissing, STARTER_LOADOUT } from './inventory';
import { DEFAULT_MAKER, MAKERS } from './makers';
import { rimColor } from './rim';
import { BOSS_TAG, COSMETIC_SLOTS, EQUIP_SLOTS, isBossItem, MOODS, PART_SHAPES, type ItemBio, type EquipItem, type EquipPart, type PartModel, type EquipSlot, type EquipView, type EquipViews, type Loadout, type WieldHand } from './types';

// 装备库：内置装备 + 编辑器保存在 localStorage 的自定义装备与自定义招式。
// 登录后按账户分开存（键名由 account/session 决定），改动会在后台同步到服务器。

const CUSTOM_KEY: DataKey = 'bf.customItems';
const MOVES_KEY: DataKey = 'bf.customMoves';
const LOADOUT_KEY: DataKey = 'bf.loadouts';

/** 写存档并通知同步 */
function writeJson(key: DataKey, value: unknown): void {
  localStorage.setItem(dataKey(key), JSON.stringify(value));
  noteLocalChange();
}

function readJson<T>(key: DataKey, fallback: T): T {
  try {
    const raw = localStorage.getItem(dataKey(key));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** 造型图：只留认识的造型、字符串地址；一个都没有返回 undefined */
function shapes(raw: unknown): EquipPart['shapes'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: NonNullable<EquipPart['shapes']> = {};
  for (const k of PART_SHAPES) {
    const v = (raw as Record<string, unknown>)[k] as { image?: unknown; image45?: unknown; imageIn?: unknown; image45In?: unknown } | undefined;
    const str = (x: unknown): x is string => typeof x === 'string' && !!x;
    if (v && typeof v === 'object' && str(v.image)) out[k] = { image: v.image, ...(str(v.image45) ? { image45: v.image45 } : {}), ...(str(v.imageIn) ? { imageIn: v.imageIn } : {}), ...(str(v.image45In) ? { image45In: v.image45In } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

/** 规范化来自存储/导入的装备，保证属性为整数、字段齐全 */
/** 表情图：只留认识的表情、字符串地址；一张都没有返回 undefined */
function faces(raw: unknown): EquipPart['faces'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: NonNullable<EquipPart['faces']> = {};
  for (const m of MOODS) {
    const v = (raw as Record<string, unknown>)[m.id];
    if (typeof v === 'string' && v) out[m.id] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** 动图最多几帧（不算 image 本身） */
export const MAX_FRAMES = 7;
const frameList = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((u): u is string => typeof u === 'string' && !!u).slice(0, MAX_FRAMES) : []);

/** 部件的 3D 模型：只留认识的字段；没有地址就当没有 */
export function cleanModel(m: unknown): PartModel | undefined {
  if (!m || typeof m !== 'object') return undefined;
  const r = m as Record<string, unknown>;
  if (typeof r.url !== 'string' || !r.url) return undefined;
  return {
    url: r.url,
    ...(typeof r.node === 'string' && r.node ? { node: r.node } : {}),
    ...(r.mode === 'attach' ? { mode: 'attach' as const } : {}),
  };
}

/** 躯体的绑定套装：只留认识的部位（躯体自己除外）和非空的装备 id；一件都没有就当没有 */
export function cleanSet(raw: unknown): Partial<Record<EquipSlot, string>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<Record<EquipSlot, string>> = {};
  for (const { id } of EQUIP_SLOTS) {
    const v = (raw as Record<string, unknown>)[id];
    if (id !== 'skin' && typeof v === 'string' && v) out[id] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * 穿上躯体的绑定套装：套装里的每个部位换成原配的那件，别的部位不动。
 * can = 这一件现在能不能穿（没拥有的、站姿不让背的跳过，那个部位保持原样）
 */
export function wearSet(l: Loadout, skin: EquipItem | undefined, can: (slot: EquipSlot, id: string) => boolean = () => true): Loadout {
  const next: Loadout = { ...l };
  for (const [slot, id] of Object.entries(skin?.set ?? {}) as [EquipSlot, string][]) if (can(slot, id)) next[slot] = id;
  return next;
}

/** 现在穿的是不是整套原配（没有绑定套装的躯体算是） */
export function wearingSet(l: Loadout, skin: EquipItem | undefined): boolean {
  return Object.entries(skin?.set ?? {}).every(([slot, id]) => l[slot as EquipSlot] === id);
}

export function sanitizeItem(raw: EquipItem): EquipItem {
  const int = (v: unknown) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
  const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const part = (p: EquipPart): EquipPart => ({
    slot: String(p.slot),
    image: String(p.image),
    pivot: [num(p.pivot?.[0], 0), num(p.pivot?.[1], 0)],
    offset: [num(p.offset?.[0], 0), num(p.offset?.[1], 0)],
    rotation: num(p.rotation, 0),
    scale: num(p.scale, 1),
    layer: (['behind', 'under', 'body', 'front'] as const).find((l) => l === p.layer) ?? 'over',
    symmetric: !!p.symmetric,
    ...(typeof p.image45 === 'string' && p.image45 ? { image45: p.image45 } : {}),
    ...(cleanModel(p.model) ? { model: cleanModel(p.model) } : {}),
    ...(Array.isArray(p.pivot45) ? { pivot45: [num(p.pivot45[0], 0), num(p.pivot45[1], 0)] as [number, number] } : {}),
    ...(p.hidesHair ? { hidesHair: true } : {}),
    ...(num(p.sway, 0) > 0 ? { sway: Math.min(1, num(p.sway, 0)) } : {}),
    ...(p.follow && typeof p.follow === 'object' ? { follow: { side: p.follow.side === 'back' ? ('back' as const) : ('front' as const), k: Math.max(0, Math.min(1, num(p.follow.k, 0))) } } : {}),
    ...(num(p.flap, 0) > 0 ? { flap: Math.min(1, num(p.flap, 0)) } : {}),
    ...(faces(p.faces) ? { faces: faces(p.faces) } : {}),
    ...(shapes(p.shapes) ? { shapes: shapes(p.shapes) } : {}),
    ...(typeof p.imageIn === 'string' && p.imageIn ? { imageIn: p.imageIn } : {}),
    ...(typeof p.cover === 'string' && p.cover ? { cover: p.cover, ...(p.coverAll ? { coverAll: true } : {}) } : {}),
    ...(typeof p.image45In === 'string' && p.image45In ? { image45In: p.image45In } : {}),
    ...(typeof p.damaged === 'string' && p.damaged ? { damaged: p.damaged } : {}),
    ...(typeof p.broken === 'string' && p.broken ? { broken: p.broken } : {}),
    ...(frameList(p.frames).length ? { frames: frameList(p.frames), ...(Number.isFinite(Number(p.fps)) && Number(p.fps) > 0 ? { fps: Math.max(1, Math.min(30, Math.round(Number(p.fps)))) } : {}) } : {}),
    ...(Array.isArray(p.thrusters) && p.thrusters.length
      ? { thrusters: p.thrusters.slice(0, 4).map((t): [number, number] => [num(t?.[0], 0), num(t?.[1], 0)]) }
      : {}),
    ...(Number.isFinite(Number(p.thrustDir)) && Number(p.thrustDir) ? { thrustDir: Math.max(-180, Math.min(180, Math.trunc(Number(p.thrustDir)))) } : {}),
  });
  // 外观部位（发型、身体外观）只改样子：属性一律 0、没有标签、没有手持形态
  const cosmetic = COSMETIC_SLOTS.has(raw.slot);
  if (cosmetic) {
    return {
      id: String(raw.id),
      name: String(raw.name || tr('未命名外观', 'Untitled cosmetic')),
      slot: raw.slot,
      stats: { str: 0, agi: 0, end: 0, wgt: 0 },
      tags: [],
      parts: (raw.parts ?? []).map(part),
      ...(typeof raw.art === 'string' && raw.art ? { art: raw.art } : {}),
      ...(cleanBio(raw.bio) ? { bio: cleanBio(raw.bio) } : {}),
      ...(raw.slot === 'skin' && cleanSet(raw.set) ? { set: cleanSet(raw.set) } : {}),
      custom: raw.custom,
    };
  }
  return {
    id: String(raw.id),
    name: String(raw.name || tr('未命名装备', 'Untitled gear')),
    slot: raw.slot,
    stats: { str: int(raw.stats?.str), agi: int(raw.stats?.agi), end: int(raw.stats?.end), wgt: int(raw.stats?.wgt), ...(int(raw.stats?.mag) ? { mag: int(raw.stats?.mag) } : {}), ...(int(raw.stats?.tech) ? { tech: int(raw.stats?.tech) } : {}) },
    // BOSS 标签只有内置装备能带：自定义、导入、联机发来的一律去掉
    tags: Array.isArray(raw.tags) ? raw.tags.map(String).filter((t) => t !== BOSS_TAG) : [],
    parts: (raw.parts ?? []).map(part),
    ...(Array.isArray(raw.wield) ? { wield: raw.wield.map(part) } : {}),
    ...(int(raw.carry) > 0 ? { carry: Math.min(CARRY_MAX, int(raw.carry)) } : {}),
    ...(raw.maker !== DEFAULT_MAKER && MAKERS.some((m) => m.id === raw.maker) ? { maker: raw.maker } : {}),
    ...(sanitizeSounds(raw.sounds) ? { sounds: sanitizeSounds(raw.sounds) } : {}),
    ...(typeof raw.art === 'string' && raw.art ? { art: raw.art } : {}),
    ...(cleanBio(raw.bio) ? { bio: cleanBio(raw.bio) } : {}),
    custom: raw.custom,
  };
}

/** 角色简介：只留名字、定位、简介三段短文字 */
export function cleanBio(raw: unknown): ItemBio | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const name = s(r.name, 32);
  if (!name) return undefined;
  return { name, ...(s(r.tagline, 30) ? { tagline: s(r.tagline, 30) } : {}), ...(s(r.blurb, 120) ? { blurb: s(r.blurb, 120) } : {}) };
}

export function getCustomItems(): EquipItem[] {
  return readJson<EquipItem[]>(CUSTOM_KEY, []).map((it) => ({ ...sanitizeItem(it), custom: true }));
}

export function saveCustomItem(item: EquipItem): void {
  const list = getCustomItems().filter((it) => it.id !== item.id);
  list.push({ ...sanitizeItem(item), custom: true });
  writeJson(CUSTOM_KEY, list);
}

export function deleteCustomItem(id: string): void {
  writeJson(CUSTOM_KEY, getCustomItems().filter((it) => it.id !== id));
}

export function getAllItems(): EquipItem[] {
  // 背包里强化过的装备（爬塔带出来的 +1 / +2 / 极品）也算装备库的一部分
  return [...BUILTIN_ITEMS, ...ownedTieredItems(), ...getCustomItems()];
}

export function findItem(id: string | undefined): EquipItem | undefined {
  return id ? getAllItems().find((it) => it.id === id) : undefined;
}

/**
 * 站姿锁定背部：剑客低架的背上只能是剑（带「利刃」标签的背部装备），别的背部装备在这个站姿下当没穿
 * （不算属性、不算标签、不画）。空着时画一把没有属性的剑（PLAIN_SWORD，只进外观）
 */
const STANCE_BACK: Readonly<Record<string, { tag: string; fallback: EquipItem }>> = {
  sword: { tag: 'blade', fallback: PLAIN_SWORD },
};

/** 这件装备在这个站姿下能不能穿（只有背部受站姿限制） */
export function stanceAllows(it: EquipItem, stance?: string): boolean {
  const rule = stance ? STANCE_BACK[stance] : undefined;
  return !rule || it.slot !== 'back' || it.tags.includes(rule.tag);
}

/** 站姿下实际穿着的装备：去掉这个站姿不让穿的（构成、技能都用它） */
export function stanceGear(items: readonly EquipItem[], stance?: string): EquipItem[] {
  return items.filter((it) => stanceAllows(it, stance));
}

/** 画出来的装备：stanceGear 之后，剑客低架背上空着就背上那把没有属性的剑 */
export function stanceLook(items: readonly EquipItem[], stance?: string): EquipItem[] {
  const out = stanceGear(items, stance);
  const rule = stance ? STANCE_BACK[stance] : undefined;
  // 枪斗术：大腿上总挂着枪套和变形枪（没有属性，只进外观；放枪技时拔到手上）
  const extra = stance === 'gunner' ? [MORPH_GUN] : [];
  return rule && !out.some((it) => it.slot === 'back') ? [...out, rule.fallback, ...extra] : [...out, ...extra];
}

export function loadoutItems(l: Loadout): EquipItem[] {
  const all = getAllItems();
  return Object.values(l)
    .map((id) => all.find((it) => it.id === id))
    .filter((it): it is EquipItem => !!it);
}

const ART_ORDER: readonly string[] = ['face', 'skin', 'torso', 'head', 'back', 'arms', 'hands', 'legs', 'feet', 'hair'];

/** 这一身的立绘：先看脸，再看躯体、身体，然后按部位顺序，第一件带立绘的。都没有返回 undefined */
export function itemsArt(items: readonly EquipItem[]): string | undefined {
  // BOSS 的外观常常借现成的脸、发型，那件装备带的立绘画的是原来的角色：穿着 BOSS 装备时只认 BOSS 装备自己带的立绘，
  // 没有就不用立绘（头像改用骨骼和装备画）。以后加的 BOSS 都自动这样
  const boss = items.some(isBossItem);
  for (const slot of ART_ORDER) {
    const it = items.find((x) => x.slot === slot);
    if (it?.art && (!boss || isBossItem(it))) return it.art;
  }
  return undefined;
}

/** 这一身的角色简介：和立绘同一个找法，第一件带简介的 */
export function itemsBio(items: readonly EquipItem[]): ItemBio | undefined {
  for (const slot of ART_ORDER) {
    const bio = items.find((it) => it.slot === slot)?.bio;
    if (bio) return bio;
  }
  return undefined;
}

/** 配装里的外观（发型、身体外观）：爬塔时装备用塔里的，样子还是玩家自己的 */
export function cosmeticItems(l: Loadout): EquipItem[] {
  return loadoutItems(l).filter((it) => COSMETIC_SLOTS.has(it.slot));
}

export function loadoutStats(l: Loadout, body?: string): Stats {
  return itemsStats(loadoutItems(l), body);
}

/** 装备「助力」最多减其他装备多少 % 的重量 */
export const CARRY_MAX = 50;

/**
 * 助力减掉的重量：带助力（carry）最大的那件，按 % 减全身其他装备的正重量合计（向零取整）。
 * 没有带助力的装备 = 0
 */
export function carryRelief(items: readonly EquipItem[]): number {
  const gear = items.filter((it) => !COSMETIC_SLOTS.has(it.slot));
  let src: EquipItem | undefined;
  for (const it of gear) if ((it.carry ?? 0) > (src?.carry ?? 0)) src = it;
  if (!src) return 0;
  const pct = Math.min(CARRY_MAX, Math.trunc(src.carry!));
  const others = gear.reduce((n, it) => (it === src ? n : n + Math.max(0, Math.trunc(it.stats.wgt))), 0);
  return Math.trunc((others * pct) / 100);
}

/** 总属性 = 角色本身 + 体型的修正 + 全身装备 − 助力减掉的重量。body 不传 = 标准体型 */
export function itemsStats(items: readonly EquipItem[], body?: string): Stats {
  // 外观部位（发型、身体外观）不带属性：就算数据里写了也不算
  const s = addStats(BASE_STATS, bodyStats(body), ...items.filter((it) => !COSMETIC_SLOTS.has(it.slot)).map((it) => it.stats));
  s.wgt -= carryRelief(items);
  return s;
}

/**
 * 装备 → 技能。customs 为参与判定的自定义招式：本地对战用本机招式库，联机时用该玩家自己带来的。
 * 自定义规则排在内置规则前面，替换同一按键位置时优先生效。
 * stance：站姿 id，和装备一样参与解锁（不传 = 没有站姿）。
 * 脚本技能（data/scriptSkills.ts）只跟着本机招式库走：customs 不传才带上，排在最前面；
 * 明确传了招式列表的（联机用对方带来的、爬塔和横板过关传空的）都不带。
 */
export function itemsSkills(
  items: readonly EquipItem[],
  customs?: readonly CustomMove[],
  stance?: string,
  body?: string,
  broken?: readonly string[],
  prefs?: SkillPrefs,
): ReturnType<typeof evaluateSkills> {
  return skillsOf(stanceGear(items, stance), customs ?? activeCustomMoves(), customs === undefined ? activeScriptRules() : [], stance, body, broken, prefs);
}

function skillsOf(
  items: readonly EquipItem[],
  customs: readonly CustomMove[],
  scripts: readonly SkillRule[],
  stance?: string,
  body?: string,
  broken?: readonly string[],
  prefs?: SkillPrefs,
): ReturnType<typeof evaluateSkills> {
  return evaluateSkills(
    { stats: itemsStats(items, body), items: items.filter((it) => !COSMETIC_SLOTS.has(it.slot)).map((it) => ({ slot: it.slot, tags: it.tags })), stance, ...(broken?.length ? { broken } : {}), ...(hasPrefs(prefs) ? { prefs } : {}) },
    [...scripts, ...customs.map(customRule), ...SKILL_RULES],
  );
}

/** 由装备列表算出战斗参数（联机时双方都用这个函数，从同一份装备与招式数据得到相同结果） */
export function itemsBuild(
  items: readonly EquipItem[],
  customs?: readonly CustomMove[],
  quick?: readonly string[],
  stance?: string,
  body?: string,
  /** 玩家的技能取舍（喜好 / 放弃，logic/skills.ts）；电脑、爬塔敌人不传 */
  prefs?: SkillPrefs,
): FighterBuild {
  // 站姿不让穿的装备（剑客低架背上不是剑）当没穿
  items = stanceGear(items, stance);
  const { size, girth } = bodyById(body);
  const stats = itemsStats(items, body);
  const cs = customs ?? activeCustomMoves();
  const scripts = customs === undefined ? activeScriptRules() : [];
  const base = skillsOf(items, cs, scripts, stance, body, undefined, prefs);
  const frame = { size, girth, ...(stance !== undefined ? { stance } : {}) };
  const build = computeBuild(stats, base.skills, quick, frame);
  // 装备耐久：每个穿了装备的部位一个上限
  const max = GEAR_SLOTS.map((slot) => {
    const it = items.find((x) => x.slot === slot);
    return it ? gearDurability(slot, it.stats) : 0;
  });
  if (max.every((v) => v === 0)) return build;
  // 带绑定技能的部位：有条件满足的规则是按这个部位判断的。这些部位坏了会丢招（不限个数）。
  // 坏了之后的构成不预先算，存下算它要的输入，真坏了再现算（logic/gear.ts 的 brokenBuild）
  const bound = GEAR_SLOTS.filter((slot, i) => max[i] > 0 && base.report.some((r) => r.ok && !r.rule.unbreakable && r.rule.requires.slotTags && Object.hasOwn(r.rule.requires.slotTags, slot)));
  const inputs: GearInputs = {
    stats,
    items: items.filter((it) => !COSMETIC_SLOTS.has(it.slot)).map((it) => ({ slot: it.slot, tags: it.tags })),
    ...(stance !== undefined ? { stance } : {}),
    customs: [...cs],
    ...(scripts.length ? { scripts: scripts.map((r) => r.id) } : {}),
    ...(quick ? { quick: [...quick] } : {}),
    ...(hasPrefs(prefs) ? { prefs: cleanPrefs(prefs) } : {}),
    frame,
  };
  build.gear = { max, bound, inputs: JSON.stringify(inputs) };
  return build;
}

/** 这套装备实际用上的自定义招式（联机时只需把这些发给对方） */
export function usedCustomMoves(items: readonly EquipItem[], customs: readonly CustomMove[] = activeCustomMoves()): CustomMove[] {
  const { report } = itemsSkills(items, customs);
  return customs.filter((c) => report.some((r) => r.rule.id === c.id && r.ok && !r.shadowedBy));
}

// ---------------------------------------------------------------- 自定义招式库

export function getCustomMoves(): CustomMove[] {
  const raw = readJson<unknown[]>(MOVES_KEY, []);
  return (Array.isArray(raw) ? raw : []).map(sanitizeCustomMove).filter((c): c is CustomMove => !!c);
}

/** 参与解锁判定的（未停用的）自定义招式 */
export function activeCustomMoves(): CustomMove[] {
  return getCustomMoves().filter((c) => !c.disabled);
}

export function saveCustomMove(c: CustomMove): void {
  const clean = sanitizeCustomMove(c);
  if (!clean) return;
  const list = getCustomMoves();
  const i = list.findIndex((x) => x.id === clean.id);
  if (i >= 0) list[i] = clean;
  else list.push(clean);
  writeJson(MOVES_KEY, list);
}

export function deleteCustomMove(id: string): void {
  writeJson(MOVES_KEY, getCustomMoves().filter((c) => c.id !== id));
}

export function loadoutSkills(l: Loadout, stance?: string, body?: string, prefs?: SkillPrefs): ReturnType<typeof evaluateSkills> {
  return itemsSkills(loadoutItems(l), undefined, stance, body, undefined, prefs);
}

export function loadoutBuild(l: Loadout, quick?: readonly string[], stance?: string, body?: string, prefs?: SkillPrefs): FighterBuild {
  return itemsBuild(loadoutItems(l), undefined, quick, stance, body, prefs);
}

const SAFE_IMAGE = /^(data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+|\/equipment\/[\w-]+\.(svg|png)|\/gear-assets\/[a-z][a-z0-9_]*\/(side|quarter)\.(svg|png|webp)|\/api\/assets\/[a-z][a-z0-9_]*\/(side|quarter)\.(png|webp)(\?v=\d+)?)$/;
const VALID_SLOTS = new Set(['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet', 'face', 'hair', 'skin']);

/**
 * 处理来自对方的装备数据：规范化字段、每个部位最多一件、
 * 图片只允许内置路径或内嵌 data URL（不允许让本机去加载任意外部地址）。
 * 幂等：对结果再处理一次得到相同数据。
 */
export function sanitizeRemoteItems(raw: unknown): EquipItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: EquipItem[] = [];
  for (const r of raw.slice(0, 16)) {
    if (!r || typeof r !== 'object') continue;
    const it = sanitizeItem(r as EquipItem);
    if (!VALID_SLOTS.has(it.slot) || seen.has(it.slot)) continue;
    seen.add(it.slot);
    out.push({
      id: it.id.slice(0, 64),
      name: it.name.slice(0, 32),
      slot: it.slot,
      stats: it.stats,
      tags: it.tags.slice(0, 12).map((t) => t.slice(0, 24)),
      parts: it.parts.filter((p) => SAFE_IMAGE.test(p.image)).map(safe45).slice(0, 12),
      ...(it.wield ? { wield: it.wield.filter((p) => SAFE_IMAGE.test(p.image)).map(safe45).slice(0, 4) } : {}),
      ...(it.sounds ? { sounds: it.sounds } : {}),
      ...(it.art && SAFE_IMAGE.test(it.art) ? { art: it.art } : {}),
    });
  }
  return out;
}

/** 对方发来的 45 度图同样只允许内置路径或内嵌图片，不合格就去掉（退回用侧面图） */
function safe45(part: EquipPart): EquipPart {
  let p = part;
  if (p.faces) {
    // 表情图也一样：不合格的那张去掉（那个表情退回用平时的图）
    const ok = Object.fromEntries(Object.entries(p.faces).filter(([, url]) => SAFE_IMAGE.test(url)));
    const { faces: _faces, ...rest } = p;
    p = Object.keys(ok).length ? { ...rest, faces: ok } : rest;
  }
  if (p.faces45) {
    const ok = Object.fromEntries(Object.entries(p.faces45).filter(([, url]) => SAFE_IMAGE.test(url)));
    const { faces45: _faces45, ...rest } = p;
    p = Object.keys(ok).length ? { ...rest, faces45: ok } : rest;
  }
  // 轮廓图（裁躯体用）：不合格的去掉（躯体就不裁了）
  if (p.cover && !SAFE_IMAGE.test(p.cover)) {
    const { cover: _cover, coverAll: _all, ...rest } = p;
    p = rest;
  }
  // 内侧图：不合格的去掉（退回两侧都用外侧图）
  if ((p.imageIn && !SAFE_IMAGE.test(p.imageIn)) || (p.image45In && !SAFE_IMAGE.test(p.image45In))) {
    const { imageIn: _in, image45In: _in45, ...rest } = p;
    p = rest;
  }
  if (p.shapes) {
    // 造型图也一样：侧面图不合格的整个造型去掉，45 度图不合格的只去掉那一张
    const ok = Object.fromEntries(
      Object.entries(p.shapes)
        .filter(([, v]) => SAFE_IMAGE.test(v.image))
        .map(([k, v]) => [k, [v.image45, v.imageIn, v.image45In].some((u) => u && !SAFE_IMAGE.test(u)) ? { image: v.image } : v]),
    );
    const { shapes: _shapes, ...rest } = p;
    p = Object.keys(ok).length ? { ...rest, shapes: ok } : rest;
  }
  // 破损图 / 崩坏图：不合格的去掉（退回游戏自己啃出来的）
  for (const k of ['damaged', 'broken'] as const) {
    if (p[k] && !SAFE_IMAGE.test(p[k]!)) {
      const { [k]: _drop, ...rest } = p;
      p = rest as EquipPart;
    }
  }
  if (p.frames) {
    // 动图的每一帧也一样：有一帧不合格就整个不要（缺帧的动图会跳）
    if (!p.frames.every((url) => SAFE_IMAGE.test(url))) {
      const { frames: _frames, fps: _fps, ...rest } = p;
      p = rest;
    }
  }
  if (!p.image45 || SAFE_IMAGE.test(p.image45)) return p;
  const { image45: _drop, pivot45: _pivot, ...rest } = p;
  return rest;
}

export const DEFAULT_LOADOUTS: [Loadout, Loadout] = [
  { ...STARTER_LOADOUT },
  { torso: 'chest_iron', head: 'helm_iron', legs: 'greaves_iron', back: 'sword_back' },
];

export function loadLoadouts(allowBoss = false): [Loadout, Loadout] {
  const v = readJson<[Loadout, Loadout] | null>(LOADOUT_KEY, null);
  if (!Array.isArray(v) || v.length !== 2) return structuredClone(DEFAULT_LOADOUTS);
  // 管理员调试时、训练场里（allowBoss）可以穿 BOSS 装备；别的模式下存档里的一律去掉
  if (isAdmin() || allowBoss) return v;
  return [withoutBossGear(replaceMissing(v[0] ?? {}, findItem)), withoutBossGear(replaceMissing(v[1] ?? {}, findItem))];
}

export function saveLoadouts(l: [Loadout, Loadout]): void {
  writeJson(LOADOUT_KEY, l);
}

export function mirrorSlot(slot: string): string | null {
  if (slot.endsWith('_R')) return slot.slice(0, -2) + '_L';
  if (slot.endsWith('_L')) return slot.slice(0, -2) + '_R';
  return null;
}

/**
 * 把装备展开为「骨骼插槽 → 图片列表」，对称部件复制到另一侧。
 * 给出 wieldHand 时，有手持形态的装备改用 wield 部件，slot 'hand' 换成这只手。
 */
export function buildEquipView(items: readonly EquipItem[], wieldHand?: WieldHand, form?: string): EquipView {
  const view: EquipView = {};
  const add = (slot: string, p: EquipPart) => {
    (view[slot] ??= { behind: [], under: [], body: [], over: [], front: [] })[p.layer].push({ ...p, slot });
  };
  // 同一个图层里先躯体、再脸、再发型、最后装备：帽子、头冠才盖得住头发
  const rank = (it: EquipItem) => (it.slot === 'skin' ? 0 : it.slot === 'face' ? 1 : it.slot === 'hair' ? 2 : 3);
  // 另外选了脸：躯体自带的头（老的方案包里头和身体是一件）就不画了
  const hasFace = items.some((it) => it.slot === 'face' && it.parts.some((p) => p.slot === 'head' && p.layer === 'body'));
  for (const it of [...items].sort((a, b) => rank(a) - rank(b))) {
    const held = (form && it.forms?.[form]) || it.wield;
    const base = wieldHand && held ? held.map((p) => (p.slot === 'hand' ? { ...p, slot: wieldHand } : p)) : it.parts;
    const src = hasFace && it.slot === 'skin' ? base.filter((p) => !(p.slot === 'head' && p.layer === 'body')) : base;
    // 发型的部件标上 hair：戴了罩住整个头的头盔时 rig 不画它们
    // 装备按主属性标上描边的颜色（外观不描）
    const rim = COSMETIC_SLOTS.has(it.slot) ? undefined : rimColor(it.stats);
    // 装备的部件标上属于哪个部位（部位破坏用）；有主属性的再标上描边颜色
    const parts = it.slot === 'hair' ? src.map((p) => ({ ...p, hair: true })) : COSMETIC_SLOTS.has(it.slot) ? src : src.map((p) => ({ ...p, gear: it.slot, ...(rim ? { rim } : {}) }));
    for (const p of parts) {
      add(p.slot, p);
      const m = p.symmetric ? mirrorSlot(p.slot) : null;
      if (m) add(m, p);
    }
  }
  return view;
}

/** 玩家能选的这个部位的装备（BOSS 装备不列；管理员调试用，也列出来） */
export function slotItems(slot: EquipSlot, admin = isAdmin()): EquipItem[] {
  return getAllItems().filter((it) => it.slot === slot && (admin || !isBossItem(it)));
}

/** 去掉配装里的 BOSS 装备：玩家的配装（存档、分享来的）不能穿 */
export function withoutBossGear(l: Loadout): Loadout {
  return Object.fromEntries(Object.entries(l).filter(([, id]) => !isBossItem(findItem(id) ?? { tags: [] }))) as Loadout;
}

/** stance 给了就按站姿处理背部（stanceLook）：剑客低架背上不是剑的不画，空着画一把没有属性的剑 */
export function buildEquipViews(items: readonly EquipItem[], stance?: string): EquipViews {
  if (stance !== undefined) items = stanceLook(items, stance);
  const forms = [...new Set(items.flatMap((it) => Object.keys(it.forms ?? {})))];
  return {
    equip: buildEquipView(items),
    wield: { hand_R: buildEquipView(items, 'hand_R'), hand_L: buildEquipView(items, 'hand_L') },
    ...(forms.length
      ? { forms: Object.fromEntries(forms.map((f) => [f, { hand_R: buildEquipView(items, 'hand_R', f), hand_L: buildEquipView(items, 'hand_L', f) }])) }
      : {}),
  };
}
