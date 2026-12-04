import { MOVE_TABLE } from '../data/moves';
import { moveOf, type FighterBuild } from './build';
import { tr } from '../i18n/lang';

// 战力分：把一套构成（属性 + 解锁的招式）折成一个整数，方便比较两套配装「谁的家底厚」、给联机房间设上限。
// 只是家底的估算，不是胜率——同样的分数，会不会用差得远。全部整数，双方算出来一定一样。

/** 光着身子的标准角色正好是这么多分 */
export const POWER_BASE = 1000;

/** 每样东西值多少分 */
export const POWER_WEIGHTS = {
  /** 每 10 点体力 */
  hp10: 4,
  /** 伤害倍率每 1% */
  dmg: 3,
  /** 移动速度倍率每 1% */
  speed: 3,
  /** 会魔法招式时，魔法伤害倍率超过 100% 的部分每 1% */
  magic: 2,
  /** 必杀技（搓招） */
  special: 40,
  /** 超必杀：每耗 1 格能量 */
  super: 70,
  /** 特殊技（方向 + 按键） */
  command: 20,
  /** 连携小技（顶肘、垫步踢、崩掌这类） */
  chain: 8,
  /** 衍生技 */
  followUp: 15,
  /** 防反 */
  guard: 25,
  /** 被动 */
  passive: 30,
  /** 换掉的普通技（每个键位） */
  normal: 5,
  /** 一键技能槽 */
  quick: 10,
} as const;

export interface PowerPart {
  /** 这一项叫什么（界面上显示） */
  label: string;
  score: number;
}

export interface Power {
  total: number;
  /** 分项：体、攻、速、招 */
  parts: PowerPart[];
}

/** 一套构成的战力分和分项 */
export function powerOf(b: FighterBuild): Power {
  const W = POWER_WEIGHTS;
  const body = Math.trunc((b.maxHp * W.hp10) / 10);
  const hasMagic = [...b.specials, ...b.commands, ...b.followUps, ...b.guards].some((id) => moveOf(b, id)?.magic);
  const attack = b.dmgPct * W.dmg + (hasMagic ? Math.max(0, b.magPct - 100) * W.magic : 0);
  const speed = b.speedPct * W.speed;
  let skill = 0;
  for (const id of b.specials) {
    const m = moveOf(b, id);
    skill += m?.super ? W.super * m.super : W.special;
  }
  for (const id of b.commands) skill += moveOf(b, id)?.chain ? W.chain : W.command;
  skill += b.followUps.length * W.followUp + b.guards.length * W.guard + b.passives.length * W.passive + b.quickSlots * W.quick;
  for (const st of Object.keys(MOVE_TABLE) as (keyof typeof MOVE_TABLE)[]) {
    for (const [btn, id] of Object.entries(MOVE_TABLE[st])) if (b.normals[st]?.[btn as keyof (typeof MOVE_TABLE)[typeof st]] !== id) skill += W.normal;
  }
  return {
    total: body + attack + speed + skill,
    parts: [
      { label: tr('体', 'HP'), score: body },
      { label: tr('攻', 'ATK'), score: attack },
      { label: tr('速', 'SPD'), score: speed },
      { label: tr('招', 'SKL'), score: skill },
    ],
  };
}

/** 只要总分 */
export function powerScore(b: FighterBuild): number {
  return powerOf(b).total;
}

/** 联机房间可选的战力上限（0 = 不限） */
export const POWER_CAPS: readonly number[] = [0, 1500, 1700, 1900, 2100, 2300];

/** 两边各自想要的上限合起来：都不限 = 不限，否则取设了的里面更严的那个 */
export function mergeCaps(a: number, b: number): number {
  const x = cleanCap(a);
  const y = cleanCap(b);
  return x && y ? Math.min(x, y) : x || y;
}

/** 上限只认非负整数，别的当不限 */
export function cleanCap(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(99999, Math.trunc(v)) : 0;
}

/** 鼠标悬停时的说明 */
export function powerTip(p: Power): string {
  return tr(
    `战力 ${p.total}：${p.parts.map((x) => `${x.label} ${x.score}`).join('，')}。体 = 体力，攻 = 伤害（会魔法招式的再加魔法），速 = 移动速度，招 = 解锁的招式和被动。光着身子的标准角色是 ${POWER_BASE}。只是家底的估算，不是胜率`,
    `Power ${p.total}: ${p.parts.map((x) => `${x.label} ${x.score}`).join(', ')}. HP = health, ATK = damage (plus MAG for magic moves), SPD = movement speed, SKL = unlocked moves and passives. A standard fighter with no gear scores ${POWER_BASE}. A rough measure of what you bring, not a win rate`,
  );
}
