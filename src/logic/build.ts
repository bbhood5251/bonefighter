import { CHAR, HURT, STANCE_FRAMES, type Box } from '../data/character';
import { MOTIONS, MOVES, modifyMoves, normalTable, type MoveData, type NormalTable } from '../data/moves';
import { SUB } from './fixed';
import { NO_SKILLS, type Skills } from './skills';

// 构建层：装备属性 → 角色战斗参数。对局开始前算一次，对局中不变。
// 全部整数运算，结果放进 GameState，随快照一起保存（联机时也可用于校验双方配置一致）。

export interface Stats {
  /** 力：伤害 */
  str: number;
  /** 敏：移动/跳跃速度、普通技收招 */
  agi: number;
  /** 耐：体力 */
  end: number;
  /** 重量：变慢、跳得低落得快，但更难被击退/击飞 */
  wgt: number;
  /** 魔：魔法招式（MoveData.magic）的伤害；很多魔法技能的解锁门槛。装备不写就是 0 */
  mag?: number;
  /** 科技：高科技装备（动力甲）的属性，科技技能的解锁门槛（不影响数值）。角色本身是 0，装备不写就是 0 */
  tech?: number;
}

/** 一键技能槽最多几个（技能键 / → / ↓ / ← + 技能键） */
export const QUICK_MAX = 4;
/** 一键使出的技能伤害倍率 % */
export const QUICK_DMG_PCT = 80;

/** BOSS 被动「宗师气场」（boss_aura，穿满 4 件 boss 装备）：体力倍率 %、伤害加成（在属性算出来的伤害 % 上再加，不受 170 的上限管） */
export const BOSS_HP_PCT = 150;
export const BOSS_DMG_BONUS = 30;

/** 角色本身（无装备）的属性 */
export const BASE_STATS: Stats = { str: 10, agi: 10, end: 10, wgt: 10, mag: 10, tech: 0 };
/** 总重量超过此值后额外减速 */
export const WEIGHT_LIMIT = 50;

export interface FighterBuild {
  stats: Required<Stats>;
  maxHp: number;
  /** 造成伤害倍率 % */
  dmgPct: number;
  /** 魔法招式的伤害倍率 %（看魔，不看力） */
  magPct: number;
  /** 移动速度倍率 % */
  speedPct: number;
  /** 跳跃初速倍率 % */
  jumpPct: number;
  walkFwd: number;
  walkBack: number;
  /** 奔跑速度倍率 %（敏捷加、重量减） */
  runPct: number;
  runSpeed: number;
  /** 跑动中起跳的水平速度（比原地跳更远） */
  runJumpVx: number;
  /** 松开前进后刹车帧数（越重越长） */
  runStop: number;
  /** 后跳总帧数 / 距离（像素）/ 每帧位移 / 起手无敌帧 */
  backdashFrames: number;
  backdashDist: number;
  backdashVx: number;
  backdashInvuln: number;
  jumpVx: number;
  jumpVy: number;
  gravity: number;
  /** 普通技收招减少帧数 */
  recoveryCut: number;
  /** 打中对手攒能量的倍率 %（力量越高攒得越快） */
  meterPct: number;
  /** 受到的击退倍率 % */
  pushTakenPct: number;
  /** 受到的击飞高度倍率 % */
  launchTakenPct: number;
  /** 体格·大小 %：整个人等比缩放，攻击框、受击框、投技距离、飞行道具出手位置都按它算 */
  sizePct: number;
  /** 体格·胖瘦 %：只改受击框和推挤盒的宽度 */
  girthPct: number;
  /** 推挤盒的半宽 / 高（像素），已按体格算好 */
  pushHalf: number;
  pushHeight: number;
  /** 站 / 蹲 / 空中的受击框，已按体格算好 */
  hurt: Record<'stand' | 'crouch' | 'air', Box[]>;
  /** 由技能规则解锁的招式 id */
  moves: string[];
  /** 已解锁的必杀技（搓招），按指令优先级排序 */
  specials: string[];
  /** 已解锁的特殊技（方向 + 按键） */
  commands: string[];
  /** 已解锁的衍生技（按规则顺序，排在前面的优先） */
  followUps: string[];
  /** 已解锁的防反（只能在防御硬直里用的招） */
  guards: string[];
  /** 由技能规则解锁的被动 id */
  passives: string[];
  /** false = 一键连招收尾不挑超必杀（不写 = 能量够就放） */
  autoSuper?: boolean;
  /** 一键技能槽数（每条解锁的 quick_slot 规则 +1，最多 QUICK_MAX） */
  quickSlots: number;
  /** 一键技能：第 i 个槽放的招式 id（'' = 空）。下标 0 技能键、1 前、2 下、3 后 */
  quick: string[];
  /** 普通技表（默认表 + 装备替换） */
  normals: NormalTable;
  /** 自定义招式与被装备修正过的招式（招式 id → 实际数据），其余招式用 MOVES */
  moveData: Record<string, MoveData>;
  /** 装备耐久（logic/gear.ts）：由装备算出来（equipment/registry.ts 的 itemsBuild）；没有 = 这个角色的装备不会坏 */
  gear?: GearWear;
}

/** 会坏的装备部位 */
export type GearSlot = 'head' | 'torso' | 'back' | 'arms' | 'hands' | 'legs' | 'feet';

export interface GearWear {
  /** 各部位的耐久上限（按 GEAR_SLOTS 的顺序；0 = 这个部位没穿装备） */
  max: number[];
  /** 带绑定技能的部位：坏了会丢招（不限个数，七个部位都可以） */
  bound: GearSlot[];
  /**
   * 算构成用的输入（logic/gear.ts 的 GearInputs，存成 JSON 文本）：属性、各部位的标签、站姿、自定义招式、技能槽、体格。
   * 部位坏了的时候用它现算那种坏法的构成（gear.ts 的 brokenBuild，算过的会缓存）。
   * 存成文本是因为状态每帧都要整份复制（回滚快照），文本复制起来几乎不花时间
   */
  inputs: string;
}

/** 这个角色实际使用的招式数据 */
export function moveOf(b: FighterBuild, id: string): MoveData {
  return b.moveData[id] ?? MOVES[id];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function addStats(...list: Stats[]): Required<Stats> {
  const out = { str: 0, agi: 0, end: 0, wgt: 0, mag: 0, tech: 0 };
  for (const s of list) {
    out.mag += Math.trunc(s.mag ?? 0);
    out.tech += Math.trunc(s.tech ?? 0);
    out.str += Math.trunc(s.str);
    out.agi += Math.trunc(s.agi);
    out.end += Math.trunc(s.end);
    out.wgt += Math.trunc(s.wgt);
  }
  return out;
}

/** 能放进一键技能槽的招式：必杀技（含超必杀，普通的排前面）、特殊技。衍生技、防反、连携小技（本来就一个方向一个键）不行 */
export function quickCandidates(b: Pick<FighterBuild, 'specials' | 'commands' | 'moveData'>): string[] {
  const mv = (id: string) => b.moveData[id] ?? MOVES[id];
  const specials = b.specials.filter((id) => !mv(id).super);
  const supers = b.specials.filter((id) => mv(id).super);
  return [...specials, ...b.commands.filter((id) => !mv(id).chain), ...supers];
}

/**
 * 一键技能槽的实际内容：玩家指定的（必须已解锁、不重复）优先，
 * 没指定（'' 或 undefined）的槽按候选顺序自动补上；'-' = 故意留空。
 */
export function resolveQuick(slots: number, candidates: readonly string[], assign: readonly string[] = []): string[] {
  const out: string[] = [];
  const used = new Set<string>();
  for (let i = 0; i < slots; i++) {
    const a = assign[i];
    if (a && a !== '-' && candidates.includes(a) && !used.has(a)) {
      out[i] = a;
      used.add(a);
    } else out[i] = a === '-' ? '' : '?';
  }
  const rest = candidates.filter((id) => !used.has(id) && !assign.includes(id));
  for (let i = 0; i < slots; i++) if (out[i] === '?') out[i] = rest.shift() ?? '';
  return out;
}

/** 体格：大小 / 胖瘦，百分比整数（见 data/bodies.ts） */
export interface Frame {
  size: number;
  girth: number;
  /** 站姿 id：站着 / 蹲着的受击框和推挤盒用这个站姿自己的（data/character.ts 的 STANCE_FRAMES）。不写、不认识 = 基准（空手道） */
  stance?: string;
}

/** 按百分比缩放一个长度（整数，向零取整）。100% 原样返回 */
export function scalePx(v: number, pct: number): number {
  return pct === 100 ? v : Math.trunc((v * pct) / 100);
}

/** 判定框按体格缩放：高度和位置按大小，宽度再乘胖瘦（wide = false 时宽度只按大小，攻击框用） */
export function scaleBox(b: Box, sizePct: number, girthPct = 100): Box {
  if (sizePct === 100 && girthPct === 100) return b;
  const wPct = girthPct === 100 ? sizePct : Math.trunc((sizePct * girthPct) / 100);
  return { x: scalePx(b.x, wPct), y: scalePx(b.y, sizePct), w: scalePx(b.w, wPct), h: scalePx(b.h, sizePct) };
}

/** 体格 → 推挤盒和受击框 */
export function frameGeometry(frame?: Frame): Pick<FighterBuild, 'sizePct' | 'girthPct' | 'pushHalf' | 'pushHeight' | 'hurt'> {
  const sizePct = clamp(Math.trunc(frame?.size ?? 100) || 100, 50, 200);
  const girthPct = clamp(Math.trunc(frame?.girth ?? 100) || 100, 50, 200);
  const boxes = (list: Box[]) => list.map((b) => scaleBox(b, sizePct, girthPct));
  // 站姿自己的框（站 / 蹲），空中的大家一样
  const sf = frame?.stance !== undefined && Object.hasOwn(STANCE_FRAMES, frame.stance) ? STANCE_FRAMES[frame.stance] : null;
  const base = sf ? { stand: sf.stand, crouch: sf.crouch, air: HURT.air } : HURT;
  return {
    sizePct,
    girthPct,
    pushHalf: scalePx(scalePx(sf ? sf.pushHalfWidth : CHAR.pushHalfWidth, sizePct), girthPct),
    pushHeight: scalePx(sf ? sf.pushHeight : CHAR.pushHeight, sizePct),
    hurt: sizePct === 100 && girthPct === 100 ? base : { stand: boxes(base.stand), crouch: boxes(base.crouch), air: boxes(base.air) },
  };
}

/** 构成里跟着重量（和敏捷）走的那些参数：移动、跳跃、后跳、受击被推多远。过载（重量临时归零）时只重算这些 */
type WeightFields = Pick<
  FighterBuild,
  | 'speedPct' | 'jumpPct' | 'walkFwd' | 'walkBack' | 'runPct' | 'runSpeed' | 'runJumpVx' | 'runStop'
  | 'backdashFrames' | 'backdashDist' | 'backdashVx' | 'backdashInvuln' | 'jumpVx' | 'jumpVy' | 'gravity'
  | 'pushTakenPct' | 'launchTakenPct'
>;

function weightFields(agi: number, wgt: number): WeightFields {
  const dA = agi - BASE_STATS.agi;
  const dW = wgt - BASE_STATS.wgt;
  const over = Math.max(0, wgt - WEIGHT_LIMIT);
  const speedPct = clamp(100 + Math.trunc((dA * 3) / 2) - Math.trunc((dW * 2) / 3) - 2 * over, 60, 150);
  const jumpPct = clamp(100 + Math.trunc(dA / 2) - Math.trunc(dW / 2), 80, 115);
  const jumpVx = Math.trunc((CHAR.jumpVx * speedPct) / 100);
  const runPct = clamp(100 + 2 * dA - dW - 2 * over, 60, 160);
  const runSpeed = Math.trunc((CHAR.runSpeed * runPct) / 100);
  const backdashFrames = clamp(CHAR.backdashFrames + Math.trunc(dW / 5) - Math.trunc(dA / 5), 14, 28);
  const backdashDist = clamp(CHAR.backdashDist + 3 * dA - 2 * dW - 2 * over, 40, 180);
  return {
    speedPct,
    jumpPct,
    walkFwd: Math.trunc((CHAR.walkFwd * speedPct) / 100),
    walkBack: Math.trunc((CHAR.walkBack * speedPct) / 100),
    runPct,
    runSpeed,
    runJumpVx: Math.trunc((jumpVx + runSpeed) / 2),
    runStop: clamp(CHAR.runStop + Math.trunc(Math.max(0, dW) / 6), 3, 12),
    backdashFrames,
    backdashDist,
    backdashVx: Math.trunc((backdashDist * SUB) / (backdashFrames - CHAR.backdashLand)),
    backdashInvuln: clamp(CHAR.backdashInvuln + Math.trunc(dA / 4) - Math.trunc(Math.max(0, dW) / 8), 1, 10),
    jumpVx,
    jumpVy: Math.trunc((CHAR.jumpVy * jumpPct) / 100),
    gravity: CHAR.gravity + Math.trunc(Math.max(0, dW) / 5),
    pushTakenPct: clamp(100 - dW, 50, 130),
    launchTakenPct: clamp(100 - Math.trunc((dW * 2) / 3), 60, 120),
  };
}

/** 过载只换这些：移动速度（走、跑、后跳、跳跃的水平速度）。跳跃高度、重力、受击被推多远照旧 */
const MOVE_FIELDS = [
  'speedPct', 'walkFwd', 'walkBack', 'runPct', 'runSpeed', 'runJumpVx', 'runStop',
  'backdashFrames', 'backdashDist', 'backdashVx', 'backdashInvuln', 'jumpVx',
] as const;

/**
 * 过载：移动速度按 pct% 的重量重算（越重提速越多），其余按原重量。
 * 返回新对象，不改原来的；withWeight(b, b.stats.wgt) 换回原样
 */
export function withOverload(b: FighterBuild, pct: number): FighterBuild {
  const full = weightFields(b.stats.agi, b.stats.wgt);
  const light = weightFields(b.stats.agi, Math.trunc((b.stats.wgt * pct) / 100));
  const fast = Object.fromEntries(MOVE_FIELDS.map((k) => [k, light[k]])) as Partial<FighterBuild>;
  return { ...b, ...full, ...fast };
}

/**
 * 按另一个重量重算构成里跟重量走的参数（换回回合开始的样子、过载结束）。属性 stats 不动，所以 withWeight(b, b.stats.wgt) 就换回原样。
 * 返回新对象，不改原来的
 */
export function withWeight(b: FighterBuild, wgt: number): FighterBuild {
  return { ...b, ...weightFields(b.stats.agi, Math.trunc(wgt)) };
}

export function computeBuild(stats: Stats, skills: Skills = NO_SKILLS, quickAssign?: readonly string[], frame?: Frame): FighterBuild {
  // 自定义招式（招式编辑器做的）和内置招式放在一起，替换与修正对它们一视同仁
  const defs = skills.moveDefs ?? {};
  const base: Record<string, MoveData> = { ...MOVES, ...defs };
  const normals = normalTable(skills.normals, base);
  const moves = skills.moves.filter((id) => base[id]);
  const rank = (id: string) => MOTIONS.indexOf(base[id].motion!.input);
  const s = addStats(stats);
  const dS = s.str - BASE_STATS.str;
  const dA = s.agi - BASE_STATS.agi;
  const dE = s.end - BASE_STATS.end;
  const dM = s.mag - BASE_STATS.mag!;
  const specials = moves
    .filter((id) => base[id].motion && !base[id].followUp && !base[id].guardCancel && rank(id) >= 0)
    .sort((a, b) => rank(a) - rank(b));
  const commands = moves.filter((id) => base[id].command && !base[id].followUp && !base[id].guardCancel);
  const quickSlots = Math.min(QUICK_MAX, skills.passives.filter((p) => p === 'quick_slot').length);
  const quick = resolveQuick(quickSlots, quickCandidates({ specials, commands, moveData: base }), quickAssign);
  const boss = skills.passives.includes('boss_aura');
  const hp = Math.max(600, CHAR.maxHp + 10 * dE);
  const dmg = clamp(100 + Math.trunc((dS * 3) / 2), 70, 170);
  return {
    stats: s,
    maxHp: boss ? Math.trunc((hp * BOSS_HP_PCT) / 100) : hp,
    dmgPct: boss ? dmg + BOSS_DMG_BONUS : dmg,
    magPct: clamp(100 + 2 * dM, 70, 180),
    ...weightFields(s.agi, s.wgt),
    recoveryCut: clamp(Math.trunc(dA / 8), 0, 3),
    meterPct: clamp(100 + 4 * dS, 60, 200),
    ...frameGeometry(frame),
    moves,
    specials,
    commands,
    followUps: moves.filter((id) => base[id].followUp),
    guards: moves.filter((id) => base[id].guardCancel && (base[id].command || base[id].motion) && !base[id].followUp),
    passives: [...skills.passives],
    quickSlots,
    quick,
    normals,
    moveData: { ...defs, ...modifyMoves(normals, skills.mods ?? [], base) },
  };
}

export const BASE_BUILD: FighterBuild = computeBuild(BASE_STATS);
