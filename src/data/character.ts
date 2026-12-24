/** 判定框，单位像素：x 以面朝方向为正，y 从脚底向上 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 基础角色参数（速度单位：子像素/帧）。M2 起由装备属性在此基础上修正。 */
export const CHAR = {
  maxHp: 1000,
  walkFwd: 350,
  walkBack: 280,
  jumpVy: 1650,
  jumpVx: 400,
  gravity: 75,
  jumpSquat: 4,
  /** 小跳：起跳准备的最后一帧没按着上（轻点一下上）就是小跳，初速是普通跳的这么多 %（跳得低、落得快，压制用） */
  hopPct: 70,
  /** 被动「御风」（忍者站姿 + 披风）：空中按着左右，每帧往那边挪这么多（子像素），落点微调 */
  airDrift: 60,
  /** 奔跑速度（前前 + 按住） */
  runSpeed: 800,
  /** 松开前进后的刹车帧数 */
  runStop: 5,
  /** 后跳（后后）：总帧数、距离（像素）、最后几帧落地不再移动、起手无敌帧 */
  backdashFrames: 20,
  backdashDist: 110,
  backdashLand: 4,
  backdashInvuln: 6,
  /** 两次点按方向的最大间隔（帧） */
  dashWindow: 14,
  /** 喷射冲刺（空中前前 / 后后）：悬空平飞的帧数、速度（奔跑速度的 %）、后冲相对前冲的 % */
  jetDashFrames: 14,
  jetDashPct: 160,
  jetBackPct: 75,
  landing: 3,
  /** 转身（对手跑到身后、翻面）画几帧：渲染的转身过场和「落地先转身再出招」（空旋刃落地的下重脚）都按它 */
  turnFrames: 4,
  pushHalfWidth: 24,
  pushHeight: 140,
  knockdownLie: 40,
  getup: 24,
  /** 起身（倒地起身、受身翻滚）后这么多帧无敌（打击、飞行道具、投都不中）；期间出投技以外的招就没了，所以起身投不会被压制的轻拳打断 */
  wakeInvuln: 8,
  /** 受身翻滚：总帧数（全程无敌）、滚多远（像素，最后 rollLand 帧不动） */
  techRoll: 20,
  techRollDist: 70,
  techRollLand: 5,
  airHitVy: 900,
  airHitVx: 350,
  sweepVy: 500,
  /** 浮空受击时连击数达到此值后不再可被追打 */
  maxJuggle: 4,
  /** 投技：抓住后被投方可以拆投的帧数（期间双方定住） */
  throwTech: 8,
  /** 被当身弹开后的硬直 */
  parryStun: 26,
  /** 空中的招被当身化解：被弹落时往后 / 往上的初速（子像素/帧），之后照常下落、落地倒地 */
  parryAirVx: 250,
  parryAirVy: 400,
  /** 被动「风舞」：一跳能出几次空中攻击 */
  airDanceActs: 4,
  /** 风舞的空中连段打中空中的对手：双方往前飘的速度（对手的竖直速度和自己一样，一起落下） */
  airDanceLaunchVx: 200,
  /** 闪避成功攒的能量 */
  evadeMeter: 120,
  /** 精准格挡：开始按后之后这么多帧内挡住才算 */
  justGuardWindow: 6,
  /** 精准格挡成功攒的能量 */
  justGuardMeter: 80,
  /** 能量条：一格多少点，最多几格 */
  meterBar: 1000,
  meterBars: 2,
  /** 放超必杀时全场定格的帧数（画面变暗、亮一下） */
  superFreeze: 32,
  /** 投技输入：轻拳 + 轻脚，两键先后相差不超过这么多帧都算同时按 */
  throwLeniency: 3,
  /** 抓住时把被投方拉到离投方多远（像素） */
  throwHold: 52,
  /** 拆投后双方弹开的硬直帧数（相同，互不占优）与弹开速度 */
  techStun: 14,
  techPush: 900,
};

export const HURT: Record<'stand' | 'crouch' | 'air', Box[]> = {
  stand: [
    { x: -24, y: 0, w: 48, h: 118 },
    { x: -14, y: 118, w: 32, h: 38 },
  ],
  crouch: [{ x: -28, y: 0, w: 58, h: 104 }],
  air: [{ x: -22, y: 28, w: 44, h: 134 }],
};

/**
 * 各站姿自己的受击框和推挤盒（站着 / 蹲着；空中大家一样）。照着每个站姿实际站 / 蹲的样子量出来的：
 * 拳击手站得直、两脚收得窄——高而窄；重装敞着架子——矮一点、宽；剑客、忍者、铁舞压低重心、上身前探——矮，但头往前伸。
 * 每个站姿两个框：身体一个（脚底到下巴）、头一个（跟着头实际的位置，前探的站姿头框就靠前）。
 * 蹲着也是两个框：蹲下去头还露在外面，够高的上段照样打得到头，只是要打得更准。
 * 不认识的站姿、没给站姿的用通用的 HURT。
 */
export interface StanceFrame {
  stand: Box[];
  crouch: Box[];
  pushHalfWidth: number;
  pushHeight: number;
}

export const STANCE_FRAMES: Record<string, StanceFrame> = {
  karate: {
    stand: [{ x: -20, y: 0, w: 44, h: 129 }, { x: -3, y: 129, w: 26, h: 33 }],
    crouch: [{ x: -22, y: 0, w: 60, h: 92 }, { x: 18, y: 92, w: 26, h: 27 }],
    pushHalfWidth: 24, pushHeight: 140,
  },
  boxing: {
    stand: [{ x: -18, y: 0, w: 38, h: 133 }, { x: -8, y: 133, w: 25, h: 33 }],
    crouch: [{ x: -22, y: 0, w: 57, h: 104 }, { x: 15, y: 104, w: 22, h: 28 }],
    pushHalfWidth: 22, pushHeight: 144,
  },
  heavy: {
    stand: [{ x: -24, y: 0, w: 54, h: 125 }, { x: -10, y: 125, w: 25, h: 33 }],
    crouch: [{ x: -26, y: 0, w: 59, h: 91 }, { x: 13, y: 91, w: 24, h: 27 }],
    pushHalfWidth: 27, pushHeight: 137,
  },
  ironwaltz: {
    stand: [{ x: -20, y: 0, w: 48, h: 120 }, { x: 3, y: 120, w: 25, h: 33 }],
    crouch: [{ x: -22, y: 0, w: 65, h: 81 }, { x: 23, y: 81, w: 25, h: 28 }],
    pushHalfWidth: 24, pushHeight: 132,
  },
  ninja: {
    stand: [{ x: -20, y: 0, w: 50, h: 119 }, { x: 6, y: 119, w: 27, h: 33 }],
    crouch: [{ x: -22, y: 0, w: 58, h: 93 }, { x: 16, y: 93, w: 23, h: 28 }],
    pushHalfWidth: 24, pushHeight: 131,
  },
  sword: {
    stand: [{ x: -22, y: 0, w: 52, h: 118 }, { x: 4, y: 118, w: 27, h: 33 }],
    crouch: [{ x: -22, y: 0, w: 67, h: 82 }, { x: 25, y: 82, w: 25, h: 27 }],
    pushHalfWidth: 25, pushHeight: 130,
  },
  // 机甲：立直、宽胯，框只比重装窄一点（巨像靠体格放大）
  mech: {
    stand: [{ x: -25, y: 0, w: 52, h: 130 }, { x: -12, y: 130, w: 28, h: 32 }],
    crouch: [{ x: -26, y: 0, w: 60, h: 92 }, { x: 14, y: 92, w: 28, h: 28 }],
    pushHalfWidth: 26, pushHeight: 142,
  },
  // 枪斗术：立身侧站，比空手道略高略窄，头在正上方
  gunner: {
    stand: [{ x: -19, y: 0, w: 42, h: 132 }, { x: -9, y: 132, w: 25, h: 33 }],
    crouch: [{ x: -22, y: 0, w: 60, h: 96 }, { x: 14, y: 96, w: 25, h: 28 }],
    pushHalfWidth: 23, pushHeight: 143,
  },
  // 太极：身子立得直、头不前探，和空手道差不多高，头框在正上方
  taichi: {
    stand: [{ x: -20, y: 0, w: 44, h: 131 }, { x: -12, y: 131, w: 25, h: 33 }],
    crouch: [{ x: -22, y: 0, w: 60, h: 98 }, { x: 12, y: 98, w: 24, h: 29 }],
    pushHalfWidth: 24, pushHeight: 142,
  },
};
