import { createController, type Controller } from '../ai/controller';
import type { Difficulty } from '../ai/personality';
import { Rng } from '../ai/rng';
import { bodyById, bodySpec } from '../data/bodies';
import { BUILTIN_ITEMS } from '../data/equipment';
import { MOVES, type MoveData } from '../data/moves';
import { itemsSkills, itemsStats } from '../equipment/registry';
import { COSMETIC_SLOTS, type EquipItem } from '../equipment/types';
import { tr } from '../i18n/lang';
import { BASE_BUILD, QUICK_MAX, computeBuild, moveOf, quickCandidates, resolveQuick, type FighterBuild, type GearSlot } from '../logic/build';
import { SUB } from '../logic/fixed';
import { GEAR_SLOTS } from '../logic/gear';
import { IN, INPUT_HISTORY, backBit, cleanInput, forwardBit } from '../logic/input';
import type { SkillPrefs, Skills } from '../logic/skills';
import { SIM_PARTS, STAGE_WIDTH, activeHitboxes, hurtboxes, worldBox, type HitInfo } from '../logic/sim';
import type { Fighter, GameState, HitEvent, Projectile } from '../logic/types';
import { STANCES } from '../render/stances';
import { enemyOf, type NodeKind, type TowerNode, type TowerRun } from '../tower/run';
import type { BrawlMap, MapObstacle, WaveDef } from './map';

export type { WaveDef };

// 横板过关：一条往右走的街，敌人一波一波地来，每关最后一个头目。
// 场上不止两个人，还多了一条纵轴（z，往屏幕里外走）。做法：每个角色还是格斗模式里的那个 Fighter，
// 每一步拿「自己 + 一个对手」拼一个两人局面，在上面调格斗模拟自己的那几步（logic/sim.ts 的 SIM_PARTS）：
// 招式、连段、一键技能、投技、装备耐久全是同一套规则。这里只管纵轴、谁打得到谁、敌人轮流上、掉落和关卡流程。
// 只有纯逻辑，没有 DOM：画面在 brawl/render.ts，页面在 brawl/page.ts。

/** 画面宽（像素）：屏幕锁住时就是场地的左右边界 */
export const VIEW_W = STAGE_WIDTH;
/** 纵轴能走多深（像素）：0 = 最里面（靠墙），DEPTH = 最外面（靠镜头） */
export const DEPTH = 130;
/** 纵轴上差多少以内算在一条线上、打得到（像素） */
export const DEPTH_HIT = 26;
/** 同时在场的敌人最多几个，一波里其余的等有人倒下再进场 */
const MAX_ON = 4;
/** 开局几条命 */
export const LIVES = 3;
/** 掉在地上的东西多久消失（帧）；最后这么多帧一闪一闪 */
export const PICKUP_LIFE = 1200;
export const PICKUP_BLINK = 180;
/** 离掉落物多近能捡（像素） */
const PICK_X = 46;
const PICK_Z = 34;

export type EnemyKind = 'grunt' | 'elite' | 'boss';

export interface StageDef {
  /** 舞台主题（render/stage.ts） */
  theme: string;
  name: string;
  /** 小兵 / 头目按爬塔第几层的对手生成（层数越高装备越多、越强） */
  gruntFloor: number;
  bossFloor: number;
  gruntAi: Difficulty;
  bossAi: Difficulty;
  /** 同时上来打的敌人最多几个（其余在外圈等着） */
  engage: number;
  /** 敌人的攻击欲望 0~100：越低，打完一套之后退开歇得越久（100 = 一直压上来） */
  aggro: number;
  waves: WaveDef[];
  /** 地图编辑器做的地图：背景层和障碍从这里来 */
  map?: BrawlMap;
}

/** 拿一张自己做的地图当一关 */
export function stageOfMap(m: BrawlMap): StageDef {
  return { theme: m.theme, name: m.name, gruntFloor: m.gruntFloor, bossFloor: m.bossFloor, gruntAi: m.gruntAi, bossAi: m.bossAi, engage: m.engage, aggro: m.aggro, waves: m.waves, map: m };
}

export const STAGES: readonly StageDef[] = [
  {
    theme: 'dawn', name: tr('清晨街口', 'Dawn Crossing'), gruntFloor: 1, bossFloor: 4, gruntAi: 'easy', bossAi: 'normal', engage: 1, aggro: 30,
    waves: [{ at: 240, n: 2 }, { at: 800, n: 3 }, { at: 1400, n: 4 }, { at: 2000, n: 1, boss: 'elite' }],
  },
  {
    theme: 'neon', name: tr('霓虹雨夜', 'Neon Rain'), gruntFloor: 3, bossFloor: 9, gruntAi: 'easy', bossAi: 'normal', engage: 2, aggro: 50,
    waves: [{ at: 240, n: 3 }, { at: 800, n: 4 }, { at: 1400, n: 5 }, { at: 2000, n: 2, boss: 'elite' }],
  },
  {
    theme: 'forge', name: tr('熔炉', 'Forge'), gruntFloor: 5, bossFloor: 10, gruntAi: 'normal', bossAi: 'hard', engage: 2, aggro: 70,
    waves: [{ at: 240, n: 4 }, { at: 800, n: 5 }, { at: 1400, n: 5 }, { at: 2000, n: 2, boss: 'boss' }],
  },
];

/** 体力 / 伤害相对格斗模式的百分比：小兵一套连招就倒，最终头目比一对一时还硬 */
const TUNE: Record<EnemyKind, { hp: number; dmg: number; score: number }> = {
  grunt: { hp: 26, dmg: 45, score: 100 },
  elite: { hp: 90, dmg: 80, score: 800 },
  boss: { hp: 150, dmg: 100, score: 3000 },
};

export interface Actor {
  id: number;
  /** 0 = 玩家，1 = 敌人 */
  team: 0 | 1;
  kind: 'player' | EnemyKind;
  name: string;
  f: Fighter;
  /** 纵轴位置（子像素） */
  z: number;
  build: FighterBuild;
  /** 各部位有没有穿装备（按 GEAR_SLOTS，1 / 0）。横板模式的装备打不坏，没有耐久 */
  gear: number[];
  /** 身上的东西（装备 + 外观），画面和掉落用 */
  items: EquipItem[];
  /** items 换过几次（画面据此重建贴图） */
  look: number;
  stance: string;
  body: string;
  colors: string;
  /** 体力上限、伤害倍率 %（敌人按 TUNE 调过） */
  hpMax: number;
  dmgScale: number;
  ai?: Controller;
  /** 被谁抓着（投技）：那个人的 id */
  heldBy?: number;
  /** 只在纵轴上走的时候播走路动作用的计数 */
  walkT: number;
  /** 倒下（体力归零、落地）之后过了几帧 */
  dead: number;
  /** 敌人：轮到它上了；还能打多久（帧）换别人 */
  engaged?: boolean;
  turn?: number;
  /** 敌人：在外圈等的时候站在哪条线上（子像素）、离玩家多远（像素） */
  homeZ?: number;
  standoff?: number;
  /** 敌人：已经走进画面了（之后不能再出去） */
  entered?: boolean;
  /** 敌人：被障碍挡住了，先走到这条线上绕过去（子像素），还绕多久（帧） */
  detourZ?: number;
  detourT?: number;
  /** 敌人：打完一套了，先退开歇这么多帧（按这一关的攻击欲望） */
  rest?: number;
  /** 敌人：上一帧在出招 */
  wasAtk?: boolean;
}

/** 路上的一个障碍（地图里摆的） */
export interface Block {
  id: number;
  def: MapObstacle;
  /** 还能挨多少打（打不坏的是 Infinity） */
  hp: number;
  /** 刚挨打，闪几帧 */
  hitT: number;
  /** 上一次打中它的那一招（同一招只算一次） */
  by: object | null;
}

export interface Shot {
  p: Projectile;
  owner: Actor;
  /** 出手时的招式数据（主人后来丢了这招也照样飞完） */
  m: MoveData;
  z: number;
}

export interface Pickup {
  id: number;
  kind: 'gear' | 'heal';
  item?: EquipItem;
  /** 不会消失 */
  perm?: boolean;
  x: number;
  z: number;
  age: number;
}

/** 这一帧发生的事（给特效和声音）：attacker 换成了队伍（0 玩家 / 1 敌人），src 是真正出手的人 */
export interface BrawlEvent extends HitEvent {
  src: Actor;
  /** 发生在纵轴的哪里（像素） */
  z: number;
}

export interface Worn {
  item: EquipItem;
  /** 站姿绑定的那一件：换不掉 */
  perm: boolean;
}

export interface BrawlConfig {
  seed: string;
  /** 站姿；绑定的装备和技能跟着它来（STARTERS） */
  stance: string;
  /** 玩家自己的外观（脸、发型、躯体），不算装备 */
  cosmetics: EquipItem[];
  body: string;
  colors: string;
  /** 打自己做的地图（不给就是内置的三关） */
  map?: BrawlMap;
  /** 玩家的技能取舍（喜好 / 放弃）；放弃了的招，站姿自带也不给 */
  prefs?: SkillPrefs;
}

export type BrawlPhase = 'intro' | 'advance' | 'fight' | 'clear' | 'won' | 'lost';

export interface World {
  cfg: BrawlConfig;
  frame: number;
  rng: Rng;
  /** 这一局要打的几关 */
  stages: readonly StageDef[];
  /** 这一关路上的障碍 */
  blocks: Block[];
  /** actors[0] 永远是玩家 */
  actors: Actor[];
  shots: Shot[];
  pickups: Pickup[];
  /** 玩家身上的装备：部位 → 哪一件 */
  worn: Partial<Record<GearSlot, Worn>>;
  /** 一共往右走了多远（像素）；这一关是从哪里开始的 */
  scroll: number;
  stageStart: number;
  stage: number;
  wave: number;
  /** 这一波还没进场的：小兵几个、头目 */
  queue: number;
  bossQueue: WaveDef['boss'] | null;
  spawnWait: number;
  phase: BrawlPhase;
  phaseFrame: number;
  lives: number;
  score: number;
  kos: number;
  /** 超必杀定格剩余帧 */
  freeze: number;
  events: BrawlEvent[];
  /** 画面上的提示（捡到、打坏了什么），t = 还显示几帧 */
  notices: { text: string; t: number }[];
  /** 玩家最近打的那个敌人的 id（血条显示它） */
  focus: number;
  focusT: number;
  /** 玩家这一招锁定的对手（打中的 / 抓住的） */
  lock: number;
  /** 上一帧玩家的原始按键（找「刚按下」用） */
  prevRaw: number;
  nextId: number;
  /** 没有对手时拿来凑数的假人（站在很远的地方） */
  dummy: Actor;
}

// ---------------------------------------------------------------- 建人

const sp = SIM_PARTS;

/** 每个站姿绑定的一件装备（换不掉）和自带的技能（技能规则的 id，不看属性门槛直接会） */
export const STARTERS: Readonly<Record<string, { item: string; skills: readonly string[] }>> = {
  karate: { item: 'gauntlet_flame', skills: ['uppercut'] },
  // 裂空爪（组合拳的最后一下）平时还要敏捷够，这里直接给，三段能打完
  boxing: { item: 'claws', skills: ['clawrush', 'claw_chase', 'claw_rend', 'claw_low'] },
  sword: { item: 'ex_sword', skills: ['sword_rise'] },
  ninja: { item: 'cape_wind', skills: ['spinkick'] },
  heavy: { item: 'shield_back', skills: ['dropkick'] },
  ironwaltz: { item: 'mb_skates', skills: ['flipblade'] },
  // 太极：掌甲 + 见势掌（读招卸力、还一记震掌），借力打力
  taichi: { item: 'mb_knuckles', skills: ['readpalm'] },
  // 枪斗术：战术目镜 + 重狙（连射本来就人人都有），远处点人
  gunner: { item: 'tac_visor', skills: ['gun_snipe'] },
};

/** 横板过关能选的站姿：有绑定装备的那些。机甲（巨像 BOSS 的站姿）跳不起来、上不了平台，不放进来 */
export const BRAWL_STANCES = STANCES.filter((st) => Object.hasOwn(STARTERS, st.id));

const starterKey = (stance: string): string => (Object.hasOwn(STARTERS, stance) ? stance : 'karate');

/** 这个站姿绑定的装备 */
export function starterItem(stance: string): EquipItem {
  const id = STARTERS[starterKey(stance)].item;
  return BUILTIN_ITEMS.find((it) => it.id === id)!;
}

/**
 * 玩家的构成：身上的装备照常算属性和解锁的招，再加上站姿自带的技能；技能键四个方向都能用，槽里按候选顺序自动放上现在会的招。
 * 没有装备耐久（横板模式的装备打不坏）；一键连招收尾不放超必杀（能量留给技能键）
 */
/** 横板过关里不给的被动：格挡（盾牌减伤）、精准格挡 */
const DEFENSE_PASSIVES = new Set(['shield_guard', 'just_guard']);

/** 是不是防御 / 招架类的招：当身（化劲、铁壁、见势掌）、弹反（刃反）、防御中反击、魔法护盾 */
export function isDefenseMove(m: MoveData | undefined): boolean {
  return !!m && !!(m.parry || m.reflect || m.guardCancel || m.shield || m.absorb);
}

/**
 * 横板过关不要防御 / 招架类的技能（玩家和敌人都一样）：从解锁结果里拿掉这些招和被动。
 * 闪避类（闪身、翻滚、瞬身、替身）是走位，留着；敌人按住后的普通防御在 enemyInput 里关（noGuard）
 */
export function stripDefense(skills: Skills): Skills {
  const def = (id: string) => skills.moveDefs?.[id] ?? MOVES[id];
  skills.moves = skills.moves.filter((id) => !isDefenseMove(def(id)));
  skills.passives = skills.passives.filter((id) => !DEFENSE_PASSIVES.has(id));
  return skills;
}

/** 敌人的构成：和对战模式一样按装备、站姿、体型算，只是没有防御 / 招架类的技能，也不带装备耐久（横板模式的装备打不坏） */
export function enemyBuild(items: readonly EquipItem[], stance: string, body: string): FighterBuild {
  const { size, girth } = bodyById(body);
  return computeBuild(itemsStats(items, body), stripDefense(itemsSkills(items, [], stance, body).skills), [], { size, girth, stance });
}

/** 追击：玩家的击飞技（升龙这类往上打的招）把人打得多高、往外推多远。平时是 900 / 350：人落地时自己还没收招，接不上 */
export const JUGGLE_VY = 2000;
export const JUGGLE_VX = 40;
/** 敌人被打飞的系数下限（%）：平时重的角色飞得低（最低 60），横板模式里再重也按 100 算，谁都挑得起来 */
export const JUGGLE_MIN_PCT = 100;

/**
 * 横板模式里玩家的击飞技改成「挑空」：打得更高、几乎直上直下，人还在天上自己已经收招，可以走过去接着打。
 * 只改这一局玩家构成里的招式数据（moveData），对战、爬塔里的招不变；敌人的招也不变
 */
function juggleMoves(b: FighterBuild): void {
  const ids = new Set([...b.moves, ...Object.values(b.normals).flatMap((t) => Object.values(t))]);
  for (const id of ids) {
    const m = moveOf(b, id);
    if (!m?.launch) continue;
    const vx = m.launchVx ?? JUGGLE_VX;
    b.moveData[id] = { ...m, launchVy: Math.max(m.launchVy ?? 0, JUGGLE_VY), launchVx: Math.sign(vx) * Math.min(Math.abs(vx), JUGGLE_VX) };
  }
}

export function playerBuild(items: readonly EquipItem[], stance: string, body: string, prefs?: SkillPrefs): FighterBuild {
  const { size, girth } = bodyById(body);
  const { skills, report } = itemsSkills(items, [], stance, body, undefined, prefs);
  const own = new Set(STARTERS[starterKey(stance)].skills.filter((id) => !prefs?.ban?.includes(id)));
  // 自带的技能按规则原来的顺序插进去（同一个指令谁先谁后不变）
  skills.moves = report.filter((r) => (r.ok || own.has(r.rule.id)) && r.rule.kind === 'move' && r.rule.grants).map((r) => r.rule.grants!);
  for (const r of report) {
    if (r.ok || !own.has(r.rule.id) || !r.rule.grants) continue;
    if (r.rule.kind === 'normal' && r.rule.replaces) skills.normals[r.rule.replaces] = r.rule.grants;
    else if (r.rule.kind === 'passive') skills.passives.push(r.rule.grants);
  }
  // 跑动攻击保底：一招「前 + 键」的攻击都没有（重装站姿、或者被放弃了），补一招——重装是铁山靠，别的是崩掌
  const fwd = (id: string) => { const m = MOVES[id]; return m?.command?.dir === 6 && m.damage > 0 && !m.followUp && !isDefenseMove(m); };
  if (!skills.moves.some(fwd)) skills.moves.push(starterKey(stance) === 'heavy' ? 'cmd_shoulder' : 'cmd_palm');
  const b = computeBuild(itemsStats(items, body), stripDefense(skills), undefined, { size, girth, stance });
  b.quickSlots = QUICK_MAX;
  // 两组技能槽：技能键一组、脚键一组，各四个方向。会的招按候选顺序一边一个轮着放（第 1、3、5… 招在技能键，第 2、4、6… 招在脚键），
  // 会两招起脚键上就有技能，不用等技能键那组放满
  const cands = quickCandidates(b).slice(0, QUICK_MAX * 2);
  const groups: [string[], string[]] = [resolveQuick(QUICK_MAX, cands.filter((_, i) => i % 2 === 0)), resolveQuick(QUICK_MAX, cands.filter((_, i) => i % 2 === 1))];
  (b as BrawlBuild).quickGroups = groups;
  b.quick = groups[0];
  b.autoSuper = false;
  juggleMoves(b);
  return b;
}

/**
 * 玩家的两组技能槽（[技能键那组, 脚键那组]）。模拟只认一组四个（build.quick）：按哪个键，就先把 build.quick 换成哪一组再把技能键交给模拟。
 * 记在构成上，照抄一份的时候跟着走
 */
type BrawlBuild = FighterBuild & { quickGroups?: [string[], string[]] };
const NO_QUICK: string[] = [];
const quickGroup = (b: FighterBuild, g: number): string[] => (b as BrawlBuild).quickGroups?.[g] ?? (g === 0 ? b.quick : NO_QUICK);

/**
 * 跑起来按拳放的那一招：「前 + 键」的攻击。有前 + 轻拳的用它，没有就用前 + 脚的，再没有用前 + 重拳 / 重脚的。
 * 玩家的构成里一定有一招（playerBuild 保底）
 */
export function runMove(b: FighterBuild): string {
  const order = ['LP', 'LK', 'HK', 'HP'];
  const list = b.commands.filter((id) => { const m = moveOf(b, id); return m.command!.dir === 6 && m.damage > 0; });
  return list.sort((x, y) => order.indexOf(moveOf(b, x).command!.button) - order.indexOf(moveOf(b, y).command!.button))[0] ?? '';
}

/** 调过体力 / 伤害的构成带这个记号（照抄一份的时候记号跟着走，不会调两遍） */
type Tuned = FighterBuild & { brawlTuned?: true };

/** 构成被模拟换掉之后（装备坏了丢招、过载）把这个角色的体力上限和伤害倍率重新套上 */
function patch(a: Actor, b: FighterBuild): FighterBuild {
  // 敌人：被打飞的系数有下限，重的也挑得起来
  const launchTakenPct = a.team === 1 ? Math.max(b.launchTakenPct, JUGGLE_MIN_PCT) : b.launchTakenPct;
  if ((b as Tuned).brawlTuned || (b.maxHp === a.hpMax && a.dmgScale === 100 && launchTakenPct === b.launchTakenPct)) return b;
  const out: Tuned = {
    ...b,
    launchTakenPct,
    maxHp: a.hpMax,
    dmgPct: Math.max(1, Math.trunc((b.dmgPct * a.dmgScale) / 100)),
    magPct: Math.max(1, Math.trunc((b.magPct * a.dmgScale) / 100)),
    brawlTuned: true,
  };
  return out;
}

function gearMarks(items: readonly EquipItem[]): number[] {
  return GEAR_SLOTS.map((slot) => (items.some((it) => it.slot === slot) ? 1 : 0));
}

function wornItems(w: Pick<World, 'worn' | 'cfg'>): EquipItem[] {
  return [...GEAR_SLOTS.flatMap((s) => (w.worn[s] ? [w.worn[s]!.item] : [])), ...w.cfg.cosmetics];
}

function makeDummy(): Actor {
  return {
    id: -1, team: 1, kind: 'grunt', name: '', f: sp.newFighter(-9999, -1, 0, 1), z: 0, build: BASE_BUILD, gear: GEAR_SLOTS.map(() => 0),
    items: [], look: 0, stance: 'karate', body: 'standard', colors: '', hpMax: BASE_BUILD.maxHp, dmgScale: 100, walkT: 0, dead: 0,
  };
}

export function createWorld(cfg: BrawlConfig): World {
  const starter = starterItem(cfg.stance);
  const worn: World['worn'] = { [starter.slot as GearSlot]: { item: starter, perm: true } };
  const items = wornItems({ worn, cfg });
  const build = playerBuild(items, cfg.stance, cfg.body, cfg.prefs);
  const gear = gearMarks(items);
  const player: Actor = {
    id: 0, team: 0, kind: 'player', name: 'P1', f: sp.newFighter(220, 1, 0, build.maxHp), z: Math.trunc((DEPTH * SUB) / 2), build, gear,
    items, look: 0, stance: cfg.stance, body: cfg.body, colors: cfg.colors, hpMax: build.maxHp, dmgScale: 100, walkT: 0, dead: 0,
  };
  const stages = cfg.map ? [stageOfMap(cfg.map)] : STAGES;
  return {
    cfg, frame: 0, rng: new Rng(`brawl:${cfg.seed}`), stages, blocks: blocksOf(stages[0], 1), actors: [player], shots: [], pickups: [], worn,
    scroll: 0, stageStart: 0, stage: 0, wave: 0, queue: 0, bossQueue: null, spawnWait: 0,
    phase: 'intro', phaseFrame: 0, lives: LIVES, score: 0, kos: 0, freeze: 0, events: [], notices: [],
    focus: -1, focusT: 0, lock: -1, prevRaw: 0, nextId: 1, dummy: makeDummy(),
  };
}

function blocksOf(st: StageDef, id0: number): Block[] {
  return (st.map?.obstacles ?? []).map((def, i) => ({ id: id0 + i, def, hp: def.hp > 0 ? def.hp : Infinity, hitT: 0, by: null }));
}

function spawnEnemy(w: World, kind: EnemyKind): void {
  const st = w.stages[w.stage];
  const id = w.nextId++;
  const nodeKind: NodeKind = kind === 'grunt' ? 'fight' : kind === 'elite' ? 'elite' : 'lord';
  const node: TowerNode = { id: `${w.stage}-${w.wave}-${id}`, floor: kind === 'grunt' ? st.gruntFloor : st.bossFloor, kind: nodeKind, x: 0, next: [] };
  // 和爬塔同一套生成办法：小兵穿几件，头目穿整套强化过的，最终头目全身穿满
  const e = enemyOf({ seed: w.cfg.seed } as TowerRun, node);
  const r = w.rng;
  const stance = BRAWL_STANCES[r.int(0, BRAWL_STANCES.length - 1)].id;
  const body =
    kind === 'boss' ? bodySpec('standard', 120, 115) : kind === 'elite' ? bodySpec('standard', 110, 105) : bodySpec('standard', 90 + 5 * r.int(0, 3), 90 + 5 * r.int(0, 4));
  const items = [...e.items, ...e.looks];
  // 装备打不坏（不带耐久），没有防御 / 招架类的技能
  const raw: FighterBuild = enemyBuild(items, stance, body);
  const t = TUNE[kind];
  const side = kind === 'grunt' && r.chance(0.3) ? -1 : 1;
  const a: Actor = {
    id, team: 1, kind, name: e.name, f: sp.newFighter(side === 1 ? VIEW_W + 90 : -90, side === 1 ? -1 : 1, 0, 1), z: r.int(0, DEPTH) * SUB,
    build: raw, gear: gearMarks(items), items, look: 0, stance, body, colors: '',
    hpMax: Math.max(1, Math.trunc((raw.maxHp * t.hp) / 100)), dmgScale: t.dmg,
    ai: createController('cpu', { seed: e.seed, difficulty: kind === 'grunt' ? st.gruntAi : st.bossAi }),
    walkT: 0, dead: 0, homeZ: r.int(0, DEPTH) * SUB, standoff: 250 + 40 * r.int(0, 4), engaged: kind !== 'grunt',
  };
  if (a.engaged) a.rest = Math.trunc(restFrames(w, a) / 2);
  a.build = patch(a, raw);
  a.f.hp = a.hpMax;
  w.actors.push(a);
}

// ---------------------------------------------------------------- 两人局面

/** 拿两个角色拼一个格斗模式的局面（a 是 0 号，b 是 1 号；没有对手就用远处的假人）。角色本身是同一份，改了就是改了 */
export function viewOf(w: World, a: Actor, b: Actor | null): GameState {
  const o = b ?? w.dummy;
  return {
    frame: w.frame, phase: 'fight', phaseFrame: 100, round: 1, timer: 9999, winner: -1,
    fighters: [a.f, o.f], builds: [a.build, o.build], gear: [a.gear, o.gear],
    projectiles: w.shots.filter((s) => s.owner === a).map((s) => s.p), decoys: [],
    adv: { on: false, attacker: 0, kind: 'hit', t: 0, aFree: -1, dFree: -1, result: null, resultKind: 'hit' },
    training: { p2AutoBlock: false }, freeze: 0, events: [],
  };
}

/** 把在两人局面上算出来的东西收回来：换掉的构成、定格、这一帧的事件 */
function absorb(w: World, v: GameState, a: Actor, b: Actor | null): void {
  const o = b ?? w.dummy;
  if (v.builds[0] !== a.build) a.build = patch(a, v.builds[0]);
  if (v.builds[1] !== o.build) o.build = patch(o, v.builds[1]);
  if (v.freeze > w.freeze) w.freeze = v.freeze;
  for (const e of v.events) {
    const src = e.attacker === 0 ? a : o;
    const hurt = e.attacker === 0 ? o : a;
    w.events.push({ ...e, attacker: src.team, src, z: Math.trunc((e.kind === 'hit' || e.kind === 'block' ? hurt.z : src.z) / SUB) });
    if (src.team === 0 && hurt.team === 1 && (e.kind === 'hit' || e.kind === 'block' || e.kind === 'grab' || e.kind === 'armor')) {
      w.focus = hurt.id;
      w.focusT = 240;
    }
  }
}

function byId(w: World, id: number | undefined): Actor | null {
  return id === undefined || id < 0 ? null : (w.actors.find((a) => a.id === id) ?? null);
}

const alive = (a: Actor | null): a is Actor => !!a && a.f.hp > 0;
export const enemies = (w: World): Actor[] => w.actors.filter((a) => a.team === 1 && a.f.hp > 0);
const inLine = (a: Actor, b: Actor, pad = 0): boolean => Math.abs(a.z - b.z) <= (DEPTH_HIT + pad) * SUB;

/** 玩家这一步对着谁：被抓着就是抓他的人；出招中锁定打中的那个；否则同一条线上最近的（优先身前的） */
function playerFoe(w: World): Actor | null {
  const p = w.actors[0];
  if (p.f.state === 'thrown') return byId(w, p.heldBy);
  const locked = byId(w, w.lock);
  if (p.f.move && alive(locked)) return locked;
  w.lock = -1;
  let best: Actor | null = null;
  let score = Infinity;
  for (const e of enemies(w)) {
    if (!inLine(p, e, DEPTH_HIT)) continue;
    const dx = (e.f.x - p.f.x) * p.f.facing;
    const s = dx >= 0 ? dx : -dx * 3;
    if (s < score) {
      best = e;
      score = s;
    }
  }
  return best;
}

function partnerOf(w: World, a: Actor): Actor | null {
  return a.team === 0 ? playerFoe(w) : w.actors[0];
}

// ---------------------------------------------------------------- 按键

const TURNABLE: ReadonlySet<Fighter['state']> = new Set(['idle', 'walkF', 'walkB', 'run', 'crouch', 'jumpSquat', 'land']);
const WALKING: ReadonlySet<Fighter['state']> = new Set(['idle', 'walkF', 'walkB', 'run']);

/**
 * 横板模式的按键：方向（上下 = 纵轴）、拳 = IN.LP、脚 = IN.LK、跳 = IN.HK、技能 = IN.SP（或 IN.HP）。
 * 这里换成格斗模拟认的按键：
 * - 左右：能转身的时候直接转过去，所以按着的方向永远是「前」（没有后退，也就没有防御）；
 * - 拳 / 脚：没在出招就是轻拳 / 轻脚；这一招碰到人了再按，就接下去——能接重拳 / 重脚就接，不然交给一键连招收尾；
 * - 跳：模拟里的「上」；技能：技能键 + 方向挑槽（不按 / 前 / 下 / 上）。
 */
function playerInput(w: World, raw: number): number {
  const p = w.actors[0];
  const f = p.f;
  const b = p.build;
  const held = cleanInput(raw);
  const press = held & ~w.prevRaw;
  const lr = held & (IN.LEFT | IN.RIGHT);
  if (lr && (TURNABLE.has(f.state) || (f.state === 'air' && !f.move))) f.facing = lr === IN.RIGHT ? 1 : -1;
  let bits = lr;
  if (held & IN.HK) bits |= IN.UP;

  // 技能：技能键放第一组，脚键放第二组；按着的方向选槽（不按 / 左右 / 下 / 上）。地面只出地面招、空中只出空中招，选的那个槽放不了就换同组里能放的
  const skill = (g: number): boolean => {
    const q = quickGroup(b, g);
    const air = f.state === 'air';
    const usable = (k: number) => !!q[k] && (moveOf(b, q[k]).stance === 'air') === air;
    const want = lr ? 1 : held & IN.DOWN ? 2 : held & IN.UP ? 3 : 0;
    const k = usable(want) ? want : [0, 1, 2, 3].find(usable);
    if (k === undefined) return false;
    // 模拟只认 build.quick 这一组：换成这个键的那组（留着不换回去，缓冲里的这一下过几帧才出招也拿得到对的招）
    b.quick = q;
    bits = (bits & ~(IN.LEFT | IN.RIGHT | IN.DOWN)) | IN.SP;
    if (k === 1) bits |= forwardBit(f.facing);
    else if (k === 2) bits = (bits & ~IN.UP) | IN.DOWN;
    else if (k === 3) bits |= backBit(f.facing);
    return true;
  };

  const both = IN.LP | IN.LK;
  if ((held & both) === both && press & both) {
    // 拳 + 脚一起按 = 投（被抓住时是拆投）
    bits |= both;
  } else if (press & IN.LK && skill(1)) {
    // 脚键上放着技能：出技能（一招都没放的时候脚键还是踢）
    return bits;
  } else if (press & (IN.LP | IN.LK)) {
    const punch = !!(press & IN.LP);
    if (punch && tryPickup(w)) return bits;
    if (punch && f.state === 'run') {
      // 跑起来按拳 = 跑动攻击：前 + 轻拳的那招（崩掌这类），没有就是前 + 脚的（垫步踢、铁山靠）
      const id = runMove(b);
      return bits | forwardBit(f.facing) | (id ? IN[moveOf(b, id).command!.button] : IN.LP);
    }
    const cur = f.move ? moveOf(b, f.move.id) : null;
    let btn: 'LP' | 'HP' | 'LK' | 'HK' = punch ? 'LP' : 'LK';
    if (f.state === 'air') {
      // 空中连段（风舞）：这个键的招用过了就交给空中的一键连招
      if (f.airUsed?.includes(b.normals.air[btn])) btn = 'HP';
    } else if (f.state === 'attack' && cur && f.move!.contact) {
      const next = (punch ? (['HP', 'LP'] as const) : (['HK', 'LK'] as const)).find((k) => cur.cancelInto?.includes(`stand.${k}`) && b.normals.stand[k] !== cur.id);
      // 接不了普通技：这一招后面还能接东西（小技、必杀技收尾、衍生技）就交给一键连招
      const more = cur.specialCancel || cur.chain || b.followUps.some((id) => moveOf(b, id).followUp!.after.includes(cur.id));
      btn = next ?? (more ? 'HP' : btn);
    }
    // 走着 / 站着按轻拳：这一帧不带方向，不然「前 + 轻拳」的招会自己冒出来（那些招改成跑起来按拳）
    if (btn === 'LP' && f.state !== 'air') bits &= ~(IN.LEFT | IN.RIGHT);
    bits |= IN[btn];
  }

  if (press & (IN.SP | IN.HP)) skill(0);
  return bits;
}

/** 第 g 组（0 技能键 / 1 脚键）+ 这个方向（0 不按 / 1 前 / 2 下 / 3 上）现在放的是哪一招（画面上的提示用） */
export function quickAt(b: FighterBuild, k: number, g = 0): string {
  return quickGroup(b, g)[k] ?? '';
}

/** 歇着的时候离玩家多远（像素） */
const REST_GAP = 190;

/** 打完一套歇多少帧：攻击欲望 100 = 不歇，0 = 四秒上下；头目歇得短一半 */
function restFrames(w: World, a: Actor): number {
  const base = (100 - Math.max(0, Math.min(100, w.stages[w.stage].aggro))) * 24;
  const t = Math.trunc((base * w.rng.int(60, 140)) / 1000);
  return a.kind === 'grunt' ? t : Math.trunc(t / 2);
}

/** 敌人这一帧按什么：轮到的、和玩家站到一条线上了，就交给格斗模式的电脑；否则自己走位 */
function enemyInput(w: World, a: Actor): number {
  const p = w.actors[0];
  const f = a.f;
  if (!alive(p)) return 0;
  const dx = Math.trunc((p.f.x - f.x) / SUB);
  const dir = dx >= 0 ? IN.RIGHT : IN.LEFT;
  const away = dx >= 0 ? IN.LEFT : IN.RIGHT;
  if (!a.entered) return dir;
  if (a.engaged) {
    // 打完一套（出招结束）就退开歇一会儿：攻击欲望越低歇得越久
    if (f.state === 'attack') a.wasAtk = true;
    else if (a.wasAtk) {
      a.wasAtk = false;
      a.rest = restFrames(w, a);
    }
    // 敌人都不会防（头目也一样）：玩家出招的时候它按着后（防御）就当没按
    const noGuard = (bits: number) => (p.f.move ? bits & ~(backBit(f.facing) | IN.DOWN) : bits);
    if (a.rest && a.rest > 0 && f.state !== 'attack') {
      a.rest--;
      const gap = Math.abs(dx) - REST_GAP;
      return noGuard(gap > 50 ? dir : gap < -30 ? away : 0);
    }
    if (inLine(a, p, DEPTH_HIT)) return noGuard(a.ai!.decide(viewOf(w, a, p), 0));
    return Math.abs(dx) > 170 ? dir : 0;
  }
  // 外圈：隔着一段距离等着，太近了退开
  const gap = Math.abs(dx) - (a.standoff ?? 300);
  return gap > 30 ? dir : gap < -30 ? away : 0;
}

/** 轮流上：同时只有 engage 个小兵上来打，打一阵子换人；头目一直上 */
function assignTurns(w: World): void {
  const p = w.actors[0];
  const grunts = enemies(w).filter((a) => a.kind === 'grunt' && a.entered);
  for (const a of grunts) {
    if (a.engaged && --a.turn! <= 0 && grunts.length > w.stages[w.stage].engage && WALKING.has(a.f.state)) {
      a.engaged = false;
      a.homeZ = w.rng.int(0, DEPTH) * SUB;
    }
  }
  let free = w.stages[w.stage].engage - grunts.filter((a) => a.engaged).length;
  const waiting = grunts.filter((a) => !a.engaged).sort((x, y) => Math.abs(x.f.x - p.f.x) - Math.abs(y.f.x - p.f.x));
  for (const a of waiting) {
    if (free-- <= 0) break;
    a.engaged = true;
    a.turn = w.rng.int(240, 420);
    a.rest = Math.trunc(restFrames(w, a) / 2);
  }
}

// ---------------------------------------------------------------- 一帧

export function step(w: World, raw: number): void {
  w.frame++;
  w.events = [];
  for (const n of w.notices) n.t--;
  w.notices = w.notices.filter((n) => n.t > 0);
  if (w.focusT > 0 && --w.focusT === 0) w.focus = -1;
  const p = w.actors[0];
  const canAct = w.phase === 'advance' || w.phase === 'fight';

  if (canAct && w.frame % 15 === 0) assignTurns(w);
  // 这一帧各人的按键
  const dz = new Map<Actor, number>();
  for (const a of w.actors) {
    let bits = 0;
    if (canAct && a.f.hp > 0) {
      if (a.team === 0) {
        bits = cleanInput(playerInput(w, raw));
        const held = cleanInput(raw);
        dz.set(a, held & IN.UP ? -1 : held & IN.DOWN ? 1 : 0);
      } else {
        if (TURNABLE.has(a.f.state) && a.f.x !== p.f.x) a.f.facing = p.f.x > a.f.x ? 1 : -1;
        bits = cleanInput(enemyInput(w, a));
        if (a.detourT && --a.detourT <= 0) a.detourZ = undefined;
        const target = a.detourZ ?? (a.engaged ? p.z : (a.homeZ ?? a.z));
        dz.set(a, Math.abs(target - a.z) < 4 * SUB ? 0 : target > a.z ? 1 : -1);
      }
    }
    a.f.inputs.unshift(bits);
    a.f.inputs.length = INPUT_HISTORY;
  }
  w.prevRaw = cleanInput(raw);
  // 超必杀定格：只记按键
  if (w.freeze > 0) {
    w.freeze--;
    return;
  }

  const px0 = p.f.x;
  for (const a of [...w.actors]) {
    if (a.heldBy !== undefined) {
      // 投的人不在投了（放下了、被打断了）：松开
      const t = byId(w, a.heldBy);
      if (!t || !t.f.move || !moveOf(t.build, t.f.move.id).grab) a.heldBy = undefined;
    }
    const o = a.f.state === 'thrown' ? byId(w, a.heldBy) : partnerOf(w, a);
    const v = viewOf(w, a, o);
    sp.updateFighter(v, 0, canAct);
    absorb(w, v, a, o);
    syncShots(w, v, a);
    depthMove(a, dz.get(a) ?? 0);
    const t = viewOf(w, a, null);
    sp.regenerate(t);
    // 周期类自动技能放的飞弹
    syncShots(w, t, a);
    absorb(w, t, a, null);
  }

  bounds(w);
  stopAtEnemies(w, px0);
  separate(w);
  blocked(w);
  if (canAct) {
    resolveHits(w);
    hitBlocks(w);
  }
  updateShots(w, canAct);
  if (canAct) updatePickups(w);
  deaths(w);
  flow(w);
}

/** 纵轴上走一步：站着 / 走着 / 自己跳起来的时候能走。只在纵轴上走时也播走路的动作 */
function depthMove(a: Actor, dir: number): void {
  const f = a.f;
  const can = WALKING.has(f.state) || f.state === 'air' || f.state === 'jumpSquat';
  if (dir && can && f.hp > 0) {
    const v = Math.trunc((a.build.walkFwd * (a.team === 0 ? 60 : 50)) / 100);
    a.z = Math.max(0, Math.min(DEPTH * SUB, a.z + dir * v));
    if (f.state === 'idle') {
      f.state = 'walkF';
      f.stateFrame = ++a.walkT;
      return;
    }
  }
  a.walkT = f.state === 'walkF' ? f.stateFrame : 0;
}

function bounds(w: World): void {
  for (const a of w.actors) {
    const hw = a.build.pushHalf * SUB;
    const lo = hw;
    const hi = VIEW_W * SUB - hw;
    if (a.team === 1 && !a.entered) {
      if (a.f.x > lo + 40 * SUB && a.f.x < hi - 40 * SUB) a.entered = true;
      continue;
    }
    a.f.x = Math.max(lo, Math.min(hi, a.f.x));
  }
}

/**
 * 玩家往前冲的攻击（组合拳一式这类带突进的招）冲不过面前的敌人：顶到人就停在他跟前，后面的衍生技才打得到。
 * 穿身的闪避（翻滚、瞬身）和投技不管；敌人躺着、在天上、被抓着的时候也不挡。x0 = 这一帧动之前玩家在哪
 */
function stopAtEnemies(w: World, x0: number): void {
  const p = w.actors[0];
  const mv = p.f.move ? moveOf(p.build, p.f.move.id) : undefined;
  if (!mv?.advance || !mv.hitboxes.length || mv.grab || mv.evade?.through || p.f.y > 0) return;
  const dir = p.f.x > x0 ? 1 : p.f.x < x0 ? -1 : 0;
  if (!dir) return;
  for (const e of w.actors) {
    if (e.team === p.team || e.f.hp <= 0 || !e.entered || e.heldBy !== undefined) continue;
    if (e.f.state === 'thrown' || e.f.state === 'knockdown' || e.f.y > 0) continue;
    if (Math.abs(e.z - p.z) > 18 * SUB) continue;
    const gap = (p.build.pushHalf + e.build.pushHalf) * SUB;
    const stop = e.f.x - dir * gap;
    // 动之前在他这一侧（没越过停的位置太多），动之后越过去了：停在他跟前
    if ((e.f.x - x0) * dir > 0 && (p.f.x - stop) * dir > 0) p.f.x = (x0 - stop) * dir > 0 ? x0 : stop;
  }
}

/** 站在同一条线上的人互相挤开（每帧最多挤 6 像素，穿身的招冲得过去） */
function separate(w: World): void {
  const solid = (a: Actor) => a.f.hp > 0 && a.f.state !== 'thrown' && a.f.state !== 'knockdown' && a.heldBy === undefined;
  const list = w.actors.filter(solid);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (Math.abs(a.z - b.z) > 18 * SUB) continue;
      if (!(a.f.y < b.f.y + b.build.pushHeight * SUB && b.f.y < a.f.y + a.build.pushHeight * SUB)) continue;
      const grabbing = (x: Actor) => !!x.f.move && !!moveOf(x.build, x.f.move.id).grab && x.f.move.contact;
      if (grabbing(a) || grabbing(b)) continue;
      const both = (a.build.pushHalf + b.build.pushHalf) * SUB;
      const d = b.f.x - a.f.x;
      const ov = Math.min(both - Math.abs(d), 6 * SUB);
      if (ov <= 0) continue;
      const dir = d > 0 ? 1 : d < 0 ? -1 : a.id < b.id ? 1 : -1;
      const half = Math.trunc(ov / 2);
      a.f.x -= dir * half;
      b.f.x += dir * (ov - half);
    }
  }
}

/** 判定：先投后打。一招能同时打到一条线上的好几个人；先全部找出来再一起结算，同一帧互相打中照样相杀 */
function resolveHits(w: World): void {
  const pending: { a: Actor; d: Actor; h: HitInfo; mv: Fighter['move'] }[] = [];
  for (const a of w.actors) {
    if (!a.f.move || a.f.hp <= 0) continue;
    const targets = w.actors.filter((d) => d.team !== a.team && d.f.hp > 0 && inLine(a, d));
    let grabbed = false;
    for (const d of targets) {
      const v = viewOf(w, a, d);
      if (!sp.canGrab(v, 0)) continue;
      sp.startGrab(v, 0);
      absorb(w, v, a, d);
      d.heldBy = a.id;
      d.z = a.z;
      if (a.team === 0) w.lock = d.id;
      else a.engaged = true;
      grabbed = true;
      break;
    }
    if (grabbed) continue;
    for (const d of targets) {
      if (d.f.state === 'thrown') continue;
      const h = sp.findHit(viewOf(w, a, d), 0);
      if (h) pending.push({ a, d, h, mv: a.f.move });
    }
  }
  const snaps = new Map<Fighter['move'], { hitN?: number; nextHit?: number }>();
  for (const { a, d, h, mv } of pending) {
    // 多段招式：同一段打到几个人只算一段
    if (mv && a.f.move === mv) {
      const s = snaps.get(mv);
      if (s) Object.assign(mv, s);
      else snaps.set(mv, { hitN: mv.hitN, nextHit: mv.nextHit });
    }
    const v = viewOf(w, a, d);
    // 玩家的普通攻击不把人推开：一键连招从头到尾都够得着。必杀技、衍生技照常击退
    const flat = a.team === 0 && h.m.push && !h.m.special && !h.m.followUp;
    sp.applyHit(v, 0, flat ? { ...h, m: { ...h.m, push: 0 } } : h, false);
    absorb(w, v, a, d);
    if (a.team === 0) w.lock = d.id;
  }
}

// ---------------------------------------------------------------- 障碍

/** 障碍现在在画面上的 x（子像素） */
export const blockX = (w: World, b: Block): number => (b.def.x - stageScroll(w)) * SUB;

/** 障碍挨打的范围：矮的也算到一人高，站着出的拳脚才够得着 */
function blockBox(w: World, b: Block): { x0: number; x1: number; y0: number; y1: number } {
  const x = blockX(w, b);
  const hw = (b.def.w * SUB) / 2;
  return { x0: x - hw, x1: x + hw, y0: 0, y1: Math.max(130, b.def.h) * SUB };
}

/** 挡路：走不进障碍占的那块地，跳得比它高才过得去。敌人被挡住了就先沿纵轴绕开 */
function blocked(w: World): void {
  const gap = 16 * SUB;
  for (const b of w.blocks) {
    const o = b.def;
    if (!o.solid) continue;
    const bx = blockX(w, b);
    if (bx < -400 * SUB || bx > (VIEW_W + 400) * SUB) continue;
    const z0 = Math.trunc((o.z - o.d / 2) * SUB);
    const z1 = Math.trunc((o.z + o.d / 2) * SUB);
    // 纵轴上里外两头还剩多少能走的地方
    const roomIn = z0 >= gap;
    const roomOut = DEPTH * SUB - z1 >= gap;
    for (const a of w.actors) {
      if (a.f.state === 'thrown' || a.heldBy !== undefined) continue;
      if (a.f.y >= o.h * SUB) continue;
      // 整条路都堵死了：敌人不会跳，放它过去
      if (a.team === 1 && !roomIn && !roomOut) continue;
      const hx = Math.trunc((o.w / 2) * SUB) + a.build.pushHalf * SUB;
      const px = hx - Math.abs(a.f.x - bx);
      if (px <= 0 || a.z <= z0 || a.z >= z1) continue;
      // 往哪头绕：离哪头近走哪头，那头没地方就走另一头
      const inner = a.z - z0 < z1 - a.z;
      const side = inner ? (roomIn ? -1 : roomOut ? 1 : 0) : roomOut ? 1 : roomIn ? -1 : 0;
      const dz = side < 0 ? a.z - z0 : z1 - a.z;
      if (side && dz < px && a.f.y === 0) {
        a.z = side < 0 ? z0 : z1;
        continue;
      }
      a.f.x = a.f.x >= bx ? bx + hx : bx - hx;
      if (a.team === 1 && a.f.hp > 0 && side) {
        a.detourZ = side < 0 ? Math.max(0, z0 - 6 * SUB) : Math.min(DEPTH * SUB, z1 + 6 * SUB);
        a.detourT = 50;
      }
    }
  }
}

/** 障碍挨了一下：打坏了就掉东西 */
function damageBlock(w: World, b: Block, src: Actor, dmg: number, x: number, y: number): void {
  if (b.hp === Infinity) return;
  b.hp -= Math.max(1, dmg);
  b.hitT = 8;
  const broke = b.hp <= 0;
  w.events.push({ kind: 'hit', attacker: src.team, src, x, y, z: Math.round(b.def.z), heavy: broke, combo: 0, damage: dmg });
  if (!broke) return;
  w.blocks = w.blocks.filter((k) => k !== b);
  w.score += 50;
  const at = { x: blockX(w, b), z: Math.trunc(b.def.z * SUB) };
  if (b.def.drop === 'heal') w.pickups.push({ id: w.nextId++, kind: 'heal', ...at, age: 0 });
  if (b.def.drop === 'gear') {
    const st = w.stages[w.stage];
    const e = enemyOf({ seed: w.cfg.seed } as TowerRun, { id: `ob-${w.stage}-${b.id}`, floor: st.gruntFloor, kind: 'fight', x: 0, next: [] });
    const gear = e.items.filter((it) => !COSMETIC_SLOTS.has(it.slot) && !w.worn[it.slot as GearSlot]?.perm);
    if (gear.length) {
      const item = gear[w.rng.int(0, gear.length - 1)];
      w.pickups.push({ id: w.nextId++, kind: 'gear', item, ...at, age: 0 });
    } else w.pickups.push({ id: w.nextId++, kind: 'heal', ...at, age: 0 });
  }
}

/** 玩家的招打到打得坏的障碍 */
function hitBlocks(w: World): void {
  for (const b of w.blocks) if (b.hitT > 0) b.hitT--;
  const p = w.actors[0];
  const mv = p.f.move;
  if (!mv || p.f.hp <= 0) return;
  const hits = activeHitboxes(p.f, p.build);
  if (!hits.length) return;
  for (const b of [...w.blocks]) {
    if (b.hp === Infinity || b.by === mv) continue;
    if (Math.abs(p.z - b.def.z * SUB) > (DEPTH_HIT + b.def.d / 2) * SUB) continue;
    const box = blockBox(w, b);
    const o = hits.map((h) => sp.overlap(worldBox(p.f, h), box)).find((x) => !!x);
    if (!o) continue;
    b.by = mv;
    const c = sp.center(o);
    damageBlock(w, b, p, Math.trunc((moveOf(p.build, mv.id).damage * p.build.dmgPct) / 100), c.x, c.y);
  }
}

// ---------------------------------------------------------------- 飞行道具

/** 这个人刚放出来的飞行道具记下来；被他自己换掉的（重新埋的陷阱）删掉 */
function syncShots(w: World, v: GameState, a: Actor): void {
  const mine = w.shots.filter((s) => s.owner === a);
  if (mine.length === v.projectiles.length && mine.every((s, i) => s.p === v.projectiles[i])) return;
  w.shots = w.shots.filter((s) => s.owner !== a || v.projectiles.includes(s.p));
  for (const p of v.projectiles) {
    if (!mine.some((s) => s.p === p)) w.shots.push({ p, owner: a, m: moveOf(a.build, p.moveId), z: a.z });
  }
}

function updateShots(w: World, canHit: boolean): void {
  for (const s of w.shots) {
    const p = s.p;
    const pr = s.m.projectile!;
    if (pr.stop === undefined || pr.life - p.life < pr.stop) p.x += p.vx;
    if (p.cd) p.cd--;
    if (p.vy) {
      p.y += p.vy;
      if (p.y <= 0) p.life = 0;
    }
    p.life--;
    if (!canHit || p.life <= 0 || p.dodged || p.cd) continue;
    if (pr.trap && pr.life - p.life < (pr.arm ?? 0)) continue;
    const hw = (pr.w * SUB) / 2;
    const box = { x0: p.x - hw, x1: p.x + hw, y0: p.y, y1: p.y + pr.h * SUB };
    // 撞上挡路的障碍就没了（玩家的能把它打坏）
    const wall = pr.trap ? undefined : w.blocks.find((b) => b.def.solid && Math.abs(s.z - b.def.z * SUB) <= (b.def.d / 2 + 8) * SUB && !!sp.overlap(box, blockBox(w, b)));
    if (wall) {
      if (s.owner.team === 0) damageBlock(w, wall, s.owner, s.m.damage, p.x, p.y + (pr.h * SUB) / 2);
      p.life = 0;
      continue;
    }
    for (const d of w.actors) {
      if (d.team === s.owner.team || d.f.hp <= 0 || Math.abs(d.z - s.z) > DEPTH_HIT * SUB) continue;
      const o = hurtboxes(d.f, d.build).map((hu) => sp.overlap(box, worldBox(d.f, hu))).find((x) => !!x);
      if (!o) continue;
      const dir = p.vx > 0 || (p.vx === 0 && d.f.x >= s.owner.f.x) ? 1 : -1;
      const mh = pr.hits;
      const more = !!mh && (p.hit ?? 0) < mh.count - 1;
      const vol = pr.volley;
      const hm: MoveData =
        vol && (p.n ?? 0) < vol.count - 1
          ? { ...s.m, damage: vol.damage, hitstun: vol.hitstun, knockdown: false, launch: false, hitstop: Math.min(s.m.hitstop, 6) }
          : more
            ? { ...s.m, damage: mh!.damage, hitstun: mh!.hitstun, blockstun: mh!.hitstun - 4, knockdown: false, launch: false, hitstop: 5, push: 150 }
            : s.m;
      const v = viewOf(w, s.owner, d);
      sp.applyHit(v, 0, { m: hm, ...sp.center(o), dir, quick: p.quick }, true);
      absorb(w, v, s.owner, d);
      if (more) {
        p.hit = (p.hit ?? 0) + 1;
        p.cd = mh!.gap;
      } else if (pr.free) p.dodged = true;
      else p.life = 0;
      break;
    }
  }
  w.shots = w.shots.filter((s) => s.p.life > 0 && s.p.x > -120 * SUB && s.p.x < (VIEW_W + 120) * SUB);
}

// ---------------------------------------------------------------- 装备：打坏、掉落、捡

function note(w: World, text: string): void {
  w.notices.push({ text, t: 150 });
  if (w.notices.length > 4) w.notices.shift();
}

/** 按现在身上的东西重算玩家的构成 */
function rebuildPlayer(w: World): void {
  const p = w.actors[0];
  const was = p.hpMax;
  p.items = wornItems(w);
  p.look++;
  const b = playerBuild(p.items, p.stance, p.body, w.cfg.prefs);
  p.hpMax = b.maxHp;
  p.build = b;
  p.f.overload = 0;
  p.gear = gearMarks(p.items);
  // 体力上限涨了就把涨的那一截补上，掉了就封顶
  if (p.f.hp > 0) p.f.hp = Math.max(1, Math.min(b.maxHp, p.f.hp + Math.max(0, b.maxHp - was)));
}

/** 现在按拳能捡的那件（站在地上、能行动、够得着） */
export function nearPickup(w: World): Pickup | null {
  const p = w.actors[0];
  if (p.f.y !== 0 || !WALKING.has(p.f.state)) return null;
  let best: Pickup | null = null;
  for (const k of w.pickups) {
    if (k.kind !== 'gear' || !k.item || k.age < 20) continue;
    // 站姿绑定的那个部位换不了
    if (w.worn[k.item.slot as GearSlot]?.perm) continue;
    if (Math.abs(k.x - p.f.x) > PICK_X * SUB || Math.abs(k.z - p.z) > PICK_Z * SUB) continue;
    if (!best || Math.abs(k.x - p.f.x) < Math.abs(best.x - p.f.x)) best = k;
  }
  return best;
}

/** 捡起来穿上（一直穿着，打不坏）；这个部位原来穿着的那件掉在身后 */
function tryPickup(w: World): boolean {
  const k = nearPickup(w);
  if (!k?.item) return false;
  const p = w.actors[0];
  const slot = k.item.slot as GearSlot;
  const old = w.worn[slot];
  w.pickups = w.pickups.filter((x) => x !== k);
  if (old) {
    const x = Math.max(60 * SUB, Math.min((VIEW_W - 60) * SUB, p.f.x - p.f.facing * 80 * SUB));
    w.pickups.push({ id: w.nextId++, kind: 'gear', item: old.item, x, z: p.z, age: 0 });
  }
  w.worn[slot] = { item: k.item, perm: false };
  rebuildPlayer(w);
  note(w, tr(`装备 ${k.item.name}`, `Equipped ${k.item.name}`));
  return true;
}

function updatePickups(w: World): void {
  const p = w.actors[0];
  for (const k of w.pickups) {
    k.age++;
    // 回血的东西走上去就吃
    if (k.kind === 'heal' && p.f.hp > 0 && k.age > 20 && Math.abs(k.x - p.f.x) < 40 * SUB && Math.abs(k.z - p.z) < PICK_Z * SUB && p.f.y === 0) {
      p.f.hp = Math.min(p.hpMax, p.f.hp + Math.trunc((p.hpMax * 30) / 100));
      k.age = PICKUP_LIFE + 1;
      note(w, tr('体力回复', 'Health restored'));
    }
  }
  w.pickups = w.pickups.filter((k) => (k.perm || k.age <= PICKUP_LIFE) && k.x > -200 * SUB);
}

/** 敌人倒下掉东西：身上还没被打坏的装备里随便一件（小兵不一定掉），或者一份回血 */
function drop(w: World, a: Actor): void {
  const r = w.rng;
  const at = (dx: number) => Math.max(50 * SUB, Math.min((VIEW_W - 50) * SUB, a.f.x + dx * SUB));
  // 玩家站姿绑定的那个部位换不了，不掉那个部位的
  const gear = a.items.filter((it) => !COSMETIC_SLOTS.has(it.slot) && !w.worn[it.slot as GearSlot]?.perm);
  const boss = a.kind !== 'grunt';
  if (gear.length && (boss || r.chance(0.5))) {
    const item = gear[r.int(0, gear.length - 1)];
    w.pickups.push({ id: w.nextId++, kind: 'gear', item, x: at(0), z: a.z, age: 0 });
  }
  if (boss || r.chance(0.18)) w.pickups.push({ id: w.nextId++, kind: 'heal', x: at(boss ? 60 : 0), z: a.z, age: 0 });
}

// ---------------------------------------------------------------- 倒下、关卡流程

function deaths(w: World): void {
  for (const a of w.actors) {
    if (a.f.hp > 0 || !(a.f.y === 0 && a.f.vy === 0)) continue;
    a.dead++;
    if (a.team === 1 && a.dead === 1) {
      w.kos++;
      w.score += TUNE[a.kind as EnemyKind].score;
      drop(w, a);
    }
  }
  w.actors = w.actors.filter((a) => a.team === 0 || a.dead <= 70);
  const p = w.actors[0];
  if (p.dead === 100 && w.phase !== 'lost') {
    if (--w.lives <= 0) {
      w.phase = 'lost';
      w.phaseFrame = 0;
      return;
    }
    // 还有命：原地站起来，体力回满，先无敌两秒
    const f = sp.newFighter(Math.trunc(p.f.x / SUB), p.f.facing, 0, p.hpMax, p.f.meter);
    f.inputs = p.f.inputs;
    f.wakeInv = 120;
    p.f = f;
    p.dead = 0;
    p.heldBy = undefined;
  }
}

/** 这一关走到哪了（像素） */
export const stageScroll = (w: World): number => w.scroll - w.stageStart;

function flow(w: World): void {
  const st = w.stages[w.stage];
  const p = w.actors[0];
  w.phaseFrame++;
  switch (w.phase) {
    case 'intro':
      if (w.phaseFrame >= 100) setPhase(w, 'advance');
      break;
    case 'advance': {
      const next = st.waves[w.wave];
      // 走过画面中间镜头就跟着往右（不往回），到下一波的位置停住
      const over = Math.trunc(p.f.x / SUB) - 560;
      const move = Math.min(Math.max(0, over), 12, next.at - stageScroll(w));
      if (move > 0) scrollBy(w, move);
      if (stageScroll(w) >= next.at) {
        setPhase(w, 'fight');
        w.queue = next.n;
        w.bossQueue = next.boss ?? null;
        w.spawnWait = 20;
      }
      break;
    }
    case 'fight': {
      const on = enemies(w).length;
      if (w.spawnWait > 0) w.spawnWait--;
      if ((w.queue > 0 || w.bossQueue) && on < MAX_ON && w.spawnWait === 0) {
        if (w.bossQueue) {
          spawnEnemy(w, w.bossQueue);
          w.bossQueue = null;
        } else {
          spawnEnemy(w, 'grunt');
          w.queue--;
        }
        w.spawnWait = 45;
      }
      if (w.queue === 0 && !w.bossQueue && w.actors.length === 1) {
        w.wave++;
        setPhase(w, w.wave >= st.waves.length ? 'clear' : 'advance');
      }
      break;
    }
    case 'clear':
      if (w.phaseFrame < 200) break;
      if (w.stage + 1 >= w.stages.length) {
        setPhase(w, 'won');
        break;
      }
      w.stage++;
      w.wave = 0;
      w.stageStart = w.scroll;
      w.blocks = blocksOf(w.stages[w.stage], w.stage * 100 + 1);
      if (p.f.hp > 0) p.f.hp = Math.min(p.hpMax, p.f.hp + Math.trunc((p.hpMax * 40) / 100));
      setPhase(w, 'intro');
      break;
    default:
      break;
  }
}

function setPhase(w: World, ph: BrawlPhase): void {
  w.phase = ph;
  w.phaseFrame = 0;
}

/** 镜头往右挪 px 像素：场上的东西相对画面往左挪 */
function scrollBy(w: World, px: number): void {
  w.scroll += px;
  const d = px * SUB;
  for (const a of w.actors) a.f.x -= d;
  for (const s of w.shots) s.p.x -= d;
  for (const k of w.pickups) k.x -= d;
}
