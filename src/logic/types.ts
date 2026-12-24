import type { HitLevel } from '../data/moves';
import type { FighterBuild } from './build';

export type StateKind =
  | 'idle'
  | 'walkF'
  | 'walkB'
  | 'run'
  | 'runStop'
  | 'backdash'
  | 'crouch'
  | 'jumpSquat'
  | 'air'
  | 'land'
  | 'attack'
  | 'hitstun'
  | 'blockstun'
  | 'airHit'
  | 'knockdown'
  | 'getup'
  | 'ko'
  /** 被抓住，等待拆投窗口结束 */
  | 'thrown';

export interface MoveInstance {
  id: string;
  /** 从 0 开始计数的招式帧 */
  frame: number;
  /** 本招是否已经命中或被防（每招只判定一次，也是取消的前提） */
  contact: boolean;
  /** 本招打中了（不算被防、霸体、当身）。衍生技默认要求前一招打中 */
  hit: boolean;
  /** 霸体是否已经吃过一击 */
  armored: boolean;
  /** 闪避成功（闪避帧内躲开了攻击）：剩下的帧可以取消出任何招 */
  evaded?: boolean;
  /** 这一招被对手闪避掉了：剩下的判定帧不再生效（不会等闪避结束再打中） */
  dodged?: boolean;
  /** 用技能键一键使出的（伤害打折，见 QUICK_DMG_PCT） */
  quick?: boolean;
  /** 蓄力招（MoveData.charge）已经蓄了多少帧 */
  charge?: number;
  /** 一键连招（连按重拳）接出来的：1 = 中间的小技，2 = 收尾（后面不再自动接） */
  auto?: number;
  /** 多段招式（MoveData.multi）：已经打出了几段、下一段最早在招式的第几帧出、这一招锁定的连击伤害修正 % */
  hitN?: number;
  nextHit?: number;
  scale?: number;
  /** 穿身（MoveData.slipBehind）：打中后正往对手身后穿，往哪个方向（世界方向）；穿到了就清掉 */
  slip?: 1 | -1;
  /** 贴近（MoveData.closeIn）：打中后正往对手那边靠，往哪个方向；靠到了就清掉 */
  close?: 1 | -1;
  /** 倒地追击打中后：招式改到这一帧结束（和对手同时起身），不按招式总帧数 */
  until?: number;
  /** 回受（MoveData.absorb）：已经吸收了几下（打击和飞行道具都算） */
  absorbed?: number;
  /**
   * 撑头翻越（MoveData.vault）：打中后走的路线（子像素，二次贝塞尔：起点 → 控制点 → 落点，落点在地上），
   * t = 已经走了几帧，走满 MoveData.vault.frames 帧落地。hx / hy = 对手头顶那一点（画的时候双手按在这里，纯表现）
   */
  vault?: { t: number; x0: number; y0: number; x1: number; y1: number; x2: number; hx: number; hy: number };
}

export interface Fighter {
  /** 子像素；x 为脚底中心，y 为离地高度（向上为正） */
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  state: StateKind;
  /** 进入当前状态后经过的帧数 */
  stateFrame: number;
  /** 硬直/倒地剩余帧 */
  stun: number;
  /** 受击/防御硬直是否为蹲姿 */
  crouching: boolean;
  move: MoveInstance | null;
  airActionUsed: boolean;
  /** 这一跳已经出了几次空中攻击 / 空中必杀技（被动「风舞」能出好几次） */
  airActs?: number;
  /** 这一跳用过的空中招（风舞：同一招一跳只能出一次） */
  airUsed?: string[];
  /** 这一跳是小跳（轻点上） */
  hop?: boolean;
  /** 本次跳跃是否已用过二段跳 */
  airJumped: boolean;
  /** 这一跳已经喷射了几次（喷射跳可以按 jetCharges 连着喷） */
  jetsUsed?: number;
  /** 落地后要接着出的招（landInto），对手在身后时先转身、转完（CHAR.turnFrames）再出 */
  landNext?: string;
  /** 喷射冲刺剩余帧（期间悬空平飞，不受重力） */
  jetDash?: number;
  /** 喷射跳的方向：1 = 向前冲，-1 = 向后冲，0 = 向上 */
  jetDir?: 0 | 1 | -1;
  /** 被击退的水平速度（世界方向），每帧衰减 */
  slide: number;
  hitstop: number;
  /** 作为受击方的当前连击数 */
  combo: number;
  /** 这一轮连段里已经吃过长硬直的招（MoveData.repeatKnockdown，四鞭）：同一连段再中就击倒 */
  longStun?: string[];
  /** 最近的输入，下标 0 为本帧 */
  inputs: number[];
  /** 最后一次被消耗的按键所在的全局帧号，防止缓冲重复触发 */
  consumed: number;
  roundWins: number;
  /** 距上次受伤的帧数 */
  calm: number;
  /** 能量（0 ~ CHAR.meterBar × CHAR.meterBars），跨回合保留；放超必杀消耗 */
  meter: number;
  /** 周期类自动技能（sim.ts 的 AUTO_SKILLS，按那个顺序）各自攒了多少帧，攒够一个雷达周期就放。没有自动技能的角色没有这一项；换回合重新计 */
  auto?: number[];
  /** 周期招式（MoveData.cycle）各自攒了多少帧（招式 id → 帧数），攒够周期就自己出招；没有周期招式的角色没有这一项。换回合重新计 */
  cycle?: Record<string, number>;
  /** 周期招式各放了几次（招式 id → 次数）：带 alt 的单数次放 alt 那一招 */
  cycleN?: Record<string, number>;
  /** 限时霸体剩余帧（MoveData.ironBody）：期间出招中挨打硬吃，每一招吃一下 */
  ironBody?: number;
  /** 装甲机体（被动 mech_armor）的破甲槽：霸体硬吃的伤害攒在这里，每帧回落 1，攒满 ARMOR_BREAK_DMG 就破甲 */
  armorDmg?: number;
  /** 破甲剩余帧：期间没有霸体、受伤加成、能被投 */
  armorBreak?: number;
  /** 护盾还能挨几下（MoveData.shield.hits）；没有 = 一下就碎 */
  shieldHits?: number;
  /** 护盾挨满碎掉时自己硬直几帧（MoveData.shield.breakStun） */
  shieldBreak?: number;
  /** 魔法护盾剩余帧：期间挨的第一下打击被护盾吃掉（只掉一点血、不进硬直），然后护盾碎掉。投技和超必杀不管它 */
  shield?: number;
  /** 过载剩余帧（MoveData.overload）：期间移动速度按 overloadPct% 的重量算（build.ts withOverload），到 0 换回来 */
  overload?: number;
  overloadPct?: number;
  /** 磁力牵引（MoveData.magnet）剩余帧：期间每帧把对手往自己这边拉 magnetVx 子像素 */
  magnet?: number;
  magnetVx?: number;
  /** 过载结束时各部位回复满耐久的百分之几（MoveData.overload.repair） */
  overloadRepair?: number;
  /** 变身（MoveData.awaken，誓言觉醒）剩余帧：期间招式少花 awakenCut 能量，普通技按 awakenMove 那一招的 normals 换 */
  awaken?: number;
  awakenCut?: number;
  awakenMove?: string;
  /** 变身带的移动速度加成 %（MoveData.awaken.speedPct，雷附） */
  haste?: number;
  /** 变身带的雷电伤害加成 %（MoveData.awaken.dmgPct，雷附）：打中时伤害多这么多，冒电火花 */
  zap?: number;
  /** 起身无敌剩余帧（CHAR.wakeInvuln）：起身后这几帧打不到也投不到；期间出投技以外的招就没了 */
  wakeInv?: number;
  /** 受身（被动 air_tech）：被打飞、落地前按了键，落地时翻滚起身 */
  ukemi?: boolean;
  /** 正在受身翻滚（getup 状态里）：往哪边滚（世界方向 ±1） */
  techRoll?: 1 | -1;
  /** 当前这段防御硬直防住的攻击是哪个段位（防反看它；拆投的硬直没有） */
  blockedLevel?: HitLevel;
  /** 正在放的脚本招式（logic/scripts.ts）：id 和上一次回调时的帧，用来判断开始 / 每帧 / 结束 */
  sk?: { id: string; frame: number };
  /** 脚本技能自己的变量（数字）。换回合清空 */
  vars?: Record<string, number>;
}

export type Phase = 'intro' | 'fight' | 'roundEnd' | 'matchEnd';

/** 飞行道具；x 为中心，y 为底边（子像素），尺寸取自招式数据 */
export interface Projectile {
  owner: 0 | 1;
  moveId: string;
  x: number;
  y: number;
  vx: number;
  /** 竖直速度（斜着飞的飞行道具），没有就是平飞 */
  vy?: number;
  /** 连投（projectile.volley）里的第几枚，从 0 数 */
  n?: number;
  life: number;
  /** 被对手闪避过：穿过去，不再打中他 */
  dodged?: boolean;
  /** 由一键技能放出 */
  quick?: boolean;
  /** 被反射过（刃反）：招式数据在这一方的构成里（owner 已换成反射的人） */
  src?: 0 | 1;
  /** 多段的飞行道具（projectile.hits）已经打了几下 */
  hit?: number;
  /** 多段的飞行道具：还要等几帧才判定下一下 */
  cd?: number;
  /** 多段的飞行道具缠住了对手（projectile.hits.lift）：跟着对手走、把人一路托高 */
  latch?: boolean;
  /** 多段的飞行道具：第一下打中时的连击修正（%），后面几下照用 */
  scale?: number;
  /** 伤害加成 %（回受：每吸收一下 +absorb.bonus%），不写 = 0 */
  boost?: number;
  /** 飞出去再飞回来的（projectile.back）：已经调头往回飞了 */
  ret?: boolean;
  /** 蓄满了才放出来的（charge.aim，重狙）：这一发不能防御 */
  charged?: boolean;
}

/** 本帧发生的事件，供表现层生成特效/音效；坐标为像素 */
export interface HitEvent {
  kind: 'hit' | 'block' | 'clash' | 'armor' | 'parry' | 'grab' | 'tech' | 'super' | 'evade' | 'justguard' | 'guardcancel' | 'break' | 'repair' | 'ukemi' | 'auto' | 'finish';
  /** kind = 'finish'：超级破坏（最后一击把对手这一段的装备整件打飞，slot 是 high / mid / low / all；纯演出）。kind = 'break'：被打坏的是哪个部位的装备（attacker 是打坏它的人）。kind = 'repair'：修好了装备（过载结束、自动修复；attacker 是自己）。kind = 'auto'：周期类自动技能放了一次（slot 是被动 id，attacker 是自己） */
  slot?: string;
  /** 造成这个事件的招式（打中 / 被防 / 霸体），表现层据此选声音 */
  move?: string;
  attacker: 0 | 1;
  x: number;
  y: number;
  heavy: boolean;
  combo: number;
  damage: number;
  /** kind = 'hit'：打的人身上带雷（雷附），伤害里含雷电加成，表现层冒电火花 */
  zap?: boolean;
}

/** 训练用：测量一次命中/被防后的帧优势 */
export interface AdvantageTracker {
  on: boolean;
  attacker: 0 | 1;
  kind: 'hit' | 'block';
  t: number;
  aFree: number;
  dFree: number;
  result: number | null;
  resultKind: 'hit' | 'block';
}

/**
 * 替身 / 分身（logic/decoys.ts）：长得和主人一样的东西，不是角色。
 * sub = 替身：往前大跳，落地或被打中就变成树枝（被打中还会炸开，炸到对手）。
 * clone = 分身：往对手那边走，够得着就一直乱拳，持续 life 帧；被打中就变成树枝消失
 */
export interface Decoy {
  owner: 0 | 1;
  kind: 'sub' | 'clone';
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  /** 出现了多少帧 */
  t: number;
  /** 分身还剩几帧 */
  life: number;
  /** 分身下一拳最早在第几帧（t） */
  nextHit?: number;
  /** 分身这一帧在出拳（画乱拳的动作） */
  punching?: boolean;
  /** 变成树枝了：还要画几帧（画完就删掉）。炸开的 = blast */
  log?: number;
  blast?: boolean;
}

export interface GameState {
  /** 全局帧号，跨回合单调递增 */
  frame: number;
  phase: Phase;
  phaseFrame: number;
  round: number;
  timer: number;
  /** 本回合胜者，-1 为平局/未定 */
  winner: -1 | 0 | 1;
  fighters: [Fighter, Fighter];
  /** 由装备算出的战斗参数。装备被打坏、丢了绑定的技能时会换成少了那些招的构成（logic/gear.ts） */
  builds: [FighterBuild, FighterBuild];
  /** 双方各部位装备剩下的耐久（按 GEAR_SLOTS 的顺序）。整场比赛不恢复，换回合也带着 */
  gear: [number[], number[]];
  projectiles: Projectile[];
  /** 替身 / 分身（老存档、测试造的局面可能没有） */
  decoys?: Decoy[];
  adv: AdvantageTracker;
  training: { p2AutoBlock: boolean; fullMeter?: boolean };
  /** 这一局的特别规则（不写 = 标准）。dmgPct = 所有伤害再乘这么多 %（观战模式的「攻击力增幅」） */
  rules?: { dmgPct?: number };
  /** 超必杀定格剩余帧：期间只记录输入，其他都不动 */
  freeze: number;
  events: HitEvent[];
}
