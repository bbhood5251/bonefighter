import { isShapeKey, poseRest, restAngle, type Pose } from './skeleton';

// 关键帧动画。招式动画的帧号与 data/moves.ts 的帧数据一一对应：
// 例如 s_lp 的 startup = 4，则关键帧 f3 就是第一个出判定的姿势。

/**
 * 从上一个关键帧到这一个怎么走（不写 = smooth）：
 * smooth = 缓入缓出；linear = 匀速；in = 慢起、最后一下猛地到位（出招）；
 * out = 一下出去、慢慢停住（蓄力、收招）；hold = 停在上一个姿势，到这一帧直接跳过来；
 * over = 冲过头一点再弹回来
 */
export type Ease = 'smooth' | 'linear' | 'in' | 'out' | 'hold' | 'over';

const OVER = 1.70158;

export function easeOf(e: Ease | undefined, u: number): number {
  switch (e) {
    case 'linear':
      return u;
    case 'in':
      return u * u * u;
    case 'out':
      return 1 - (1 - u) ** 3;
    case 'hold':
      return u >= 1 ? 1 : 0;
    case 'over':
      return 1 + (OVER + 1) * (u - 1) ** 3 + OVER * (u - 1) ** 2;
    default:
      return u * u * (3 - 2 * u);
  }
}

export interface Clip {
  length: number;
  loop: boolean;
  keys: { f: number; pose: Pose; ease?: Ease }[];
}

/** 关键帧写成 [帧号, 姿势] 或 [帧号, 姿势, 怎么走到这一帧] */
function clip(length: number, loop: boolean, keys: ([number, Pose] | [number, Pose, Ease])[]): Clip {
  return { length, loop, keys: keys.map(([f, pose, ease]) => (ease ? { f, pose, ease } : { f, pose })) };
}

/** 腿部角度快捷写法，脚掌自动放平 */
function legs(tR: number, sR: number, tL: number, sL: number): Pose {
  return {
    thigh_R: tR, shin_R: sR, foot_R: -(tR + sR),
    thigh_L: tL, shin_L: sL, foot_L: -(tL + sL),
  };
}

const GUARD: Pose = {
  pelvis: 0, torso: -80, neck: -5, head: 0, rootX: 0,
  upper_arm_R: 135, forearm_R: -110, hand_R: 0,
  upper_arm_L: 150, forearm_L: -140, hand_L: 0,
  ...legs(60, 35, 112, 8),
};

const CROUCH: Pose = {
  ...GUARD, torso: -55, neck: -20,
  upper_arm_R: 110, forearm_R: -110, upper_arm_L: 125, forearm_L: -140,
  thigh_R: 5, shin_R: 85, foot_R: -90,
  thigh_L: 115, shin_L: 55, foot_L: 10,
};

const SQUAT: Pose = { ...GUARD, torso: -72, ...legs(35, 65, 100, 45) };

const JUMP: Pose = {
  ...GUARD, torso: -82,
  thigh_R: -15, shin_R: 115, foot_R: -100,
  thigh_L: 35, shin_L: 100, foot_L: -135,
};

// 枪斗术枪技的几个基本姿势（片段在 CLIPS 里的 sp_gun_* / su_gun_laser）
/** 拔枪：近侧的手从枪套提到腰前，小臂朝镜头收着 */
const GUN_DRAW: Pose = {
  ...GUARD, torso: -80, neck: -6,
  upper_arm_R: 138, forearm_R: -64, hand_R: 6, forearm_R_dep: 30,
  upper_arm_L: 150, forearm_L: -96, hand_L: -10,
  ...legs(62, 28, 110, 14), yaw: 8,
};
/** 单手平举：压低重心、身子再转开一些，持枪的手臂送出去（拉长），另一只手甩到身后 */
const GUN_LEVEL: Pose = {
  ...GUARD, torso: -88, neck: -2, torso_len: 1.04,
  upper_arm_R: 113, forearm_R: -25, hand_R: 0, upper_arm_R_len: 1.08, forearm_R_len: 1.14,
  upper_arm_L: 206, forearm_L: -46, hand_L: 0, upper_arm_L_dep: -40,
  ...legs(44, 46, 122, 22), yaw: 18,
};
/** 平举开火的后坐：手腕往上跳、手臂缩一点 */
const GUN_KICK: Pose = { ...GUN_LEVEL, torso: -91, upper_arm_R: 110, forearm_R: -28, hand_R: -10, upper_arm_R_len: 1.02, forearm_R_len: 1.02, rootX: -2 };
/** 单膝蹲伏端长狙：枪口斜向上约 20 度 */
const GUN_KNEEL: Pose = {
  ...GUARD, torso: -62, neck: -26, torso_len: 0.92,
  upper_arm_R: 62, forearm_R: -20, hand_R: 0, forearm_R_dep: 20,
  upper_arm_L: 100, forearm_L: -86, hand_L: -10, upper_arm_L_dep: -25,
  thigh_R: 4, shin_R: 86, foot_R: -90, thigh_L: 116, shin_L: 56, foot_L: 8, yaw: 4,
};
/** 重狙不蓄力：单膝蹲着、上身直起来一些，枪口斜向上约 38 度（对空） */
const SNIPE_UP: Pose = { ...GUN_KNEEL, torso: -72, neck: -34, upper_arm_R: 56, forearm_R: -22, upper_arm_L: 96, forearm_L: -92 };
/** 重狙蓄满：身子压到枪上、手臂送出去，枪口放平 */
const SNIPE_FLAT: Pose = {
  ...GUN_KNEEL, torso: -56, neck: -22, torso_len: 0.88,
  upper_arm_R: 74, forearm_R: -18, upper_arm_R_len: 1.04, forearm_R_len: 1.06, upper_arm_L: 104, forearm_L: -80,
};
/** 重狙的整套关键帧：aim = 瞄准的姿势（斜向上 / 放平，两套帧号一样，蓄力时在两套之间按蓄了多少混，见 CHARGE_STEPS）。第 13 帧开火 */
function snipeKeys(aim: Pose): ([number, Pose] | [number, Pose, Ease])[] {
  return [
    [0, GUARD],
    [5, { ...GUN_DRAW, torso: -70, ...legs(30, 60, 112, 40) }, 'out'],
    [10, aim, 'out'],
    [13, aim],
    [15, {
      ...aim, torso: (aim.torso ?? 0) - 12, rootX: -10, torso_len: 1.02, thigh_R: 12, shin_R: 80,
      upper_arm_R: (aim.upper_arm_R ?? 0) + 4, forearm_R: (aim.forearm_R ?? 0) - 6, hand_R: -4, upper_arm_R_len: 0.88, forearm_R_len: 0.88, yaw: -4,
    }, 'in'],
    [23, { ...aim, rootX: -6 }, 'out'],
    [37, { ...GUN_DRAW, torso: -76, ...legs(40, 50, 112, 30) }],
    [48, GUARD],
  ];
}
/** 甩弹匣：持枪的手不动，另一只手在枪下退出弹匣（3）→ 朝身前的地上甩出去（6 脱手）→ 回腰后掏新弹匣（18）→ 拍进枪里（27~31） */
const MAG_GRAB: Pose = { ...GUN_DRAW, upper_arm_L: 146, forearm_L: -124, hand_L: -10, yaw: 10 };
const MAG_THROW: Pose = {
  ...GUN_DRAW, torso: -68, neck: 4, upper_arm_L: 92, forearm_L: 8, hand_L: 10, upper_arm_L_len: 1.1, forearm_L_len: 1.14,
  ...legs(46, 46, 120, 18), yaw: -8,
};
const MAG_REACH: Pose = { ...GUN_DRAW, torso: -84, upper_arm_L: 206, forearm_L: -28, hand_L: -20, upper_arm_R: 132, forearm_R: -84, hand_R: -14, yaw: 14 };
const MAG_LOAD: Pose = { ...GUN_DRAW, torso: -80, neck: 8, upper_arm_R: 132, forearm_R: -88, hand_R: -16, upper_arm_L: 140, forearm_L: -104, hand_L: -10, yaw: 12 };

/** 空中前屈：上身压过膝盖，枪斜向下约 40 度，腿收在身下 */
const GUN_DIVE: Pose = {
  ...GUARD, torso: -46, neck: 30, torso_len: 0.94,
  upper_arm_R: 82, forearm_R: 6, hand_R: 0, upper_arm_R_len: 1.06, forearm_R_len: 1.12,
  upper_arm_L: 200, forearm_L: -50, hand_L: 0, upper_arm_L_dep: 30,
  thigh_R: 22, shin_R: 104, foot_R: -50, thigh_R_dep: 25,
  thigh_L: 78, shin_L: 74, foot_L: -40, thigh_L_dep: -20, yaw: 8,
};
const GUN_DIVE_KICK: Pose = { ...GUN_DIVE, torso: -50, upper_arm_R: 76, forearm_R: 2, hand_R: -8, upper_arm_R_len: 1, forearm_R_len: 1.02 };
/** 端炮：炮在腰前，身子半转向镜头、压低，后腿撑长 */
const GUN_BRACE: Pose = {
  ...GUARD, torso: -78, neck: -8, torso_len: 0.9,
  upper_arm_R: 110, forearm_R: -32, hand_R: 0, forearm_R_dep: 15,
  upper_arm_L: 150, forearm_L: -100, hand_L: -8, upper_arm_L_dep: -30,
  ...legs(34, 56, 130, 20), thigh_L_len: 1.08, shin_L_len: 1.1, thigh_R_dep: 20, yaw: 10,
};

const DOWN: Pose = {
  pelvis: 0, torso: 180, neck: -5, head: -5, rootX: 0,
  // 近侧的手臂平放在身边（不能往下垂：整个人按最低点贴地，手垂下去身体和腿就悬空了）
  upper_arm_R: -179, forearm_R: 2, hand_R: 0,
  upper_arm_L: 170, forearm_L: -10, hand_L: 0,
  thigh_R: -8, shin_R: 20, foot_R: -102,
  thigh_L: 0, shin_L: 6, foot_L: -96,
};

/** 翻滚抱团：四肢收紧 */
const TUCK: Pose = {
  ...JUMP, torso: -40, neck: -40, head: -10,
  upper_arm_R: 100, forearm_R: -140, upper_arm_L: 110, forearm_L: -140,
  thigh_R: -60, shin_R: 150, foot_R: -90, thigh_L: -50, shin_L: 150, foot_L: -100,
};

/** 天地摔：双臂伸直把人举过头顶、腿并拢伸直（推进器往下喷） */
const SKYFALL_LIFT: Pose = {
  ...GUARD, torso: -90, neck: 0, upper_arm_R: 4, forearm_R: -8, upper_arm_L: 12, forearm_L: -8, ...legs(86, 6, 96, 8),
};
/** 天地摔扑上去抓（开始前倾 / 双手伸到位） */
const SKYFALL_REACH0: Pose = { ...GUARD, torso: -62, neck: -20, upper_arm_R: 84, forearm_R: -6, upper_arm_L: 92, forearm_L: -10, ...legs(36, 44, 124, 14), rootX: 10 };
const SKYFALL_REACH: Pose = { ...GUARD, torso: -60, neck: -22, upper_arm_R: 88, forearm_R: -10, upper_arm_L: 96, forearm_L: -14, ...legs(34, 42, 126, 12), rootX: 16 };
/** 天地摔扔出去：上身往前压，双臂往前下方甩直 */
const SKYFALL_THROW: Pose = {
  ...GUARD, torso: -55, neck: -18, upper_arm_R: 62, forearm_R: -4, upper_arm_L: 70, forearm_L: -6, ...legs(70, 20, 110, 30),
};
/** 天地摔落地：单膝半蹲，双手往前下压 */
const SKYFALL_LAND: Pose = {
  ...CROUCH, torso: -50, neck: -16, upper_arm_R: 70, forearm_R: -10, upper_arm_L: 80, forearm_L: -14,
};

/** 拳击的架势（腕炮直拳用；和拳击站姿的 guard 一样） */
const BOX_GUARD: Pose = {
  ...GUARD, torso: -84, neck: -8,
  upper_arm_R: 150, forearm_R: -150, upper_arm_L: 160, forearm_L: -160,
  ...legs(75, 25, 105, 15),
};

const walkKey = (tR: number, sR: number, tL: number, sL: number): Pose => ({
  ...GUARD, torso: -78, ...legs(tR, sR, tL, sL),
});

/** 跑步：上身前倾、大步幅、手臂与腿反向摆动（前手 R 对应前腿 R 向后摆） */
const runKey = (tR: number, sR: number, tL: number, sL: number, armR: number, armL: number, rootY = 0): Pose => ({
  ...GUARD, torso: -58, neck: -22,
  upper_arm_R: armR, forearm_R: -95, upper_arm_L: armL, forearm_L: -95,
  ...legs(tR, sR, tL, sL), rootY,
});

// ---- 专属动作里要保持好几帧的出招姿势

/** 盾牌冲锋：上身前压，前臂竖在身前顶着盾，后手收在腰边；腿是跑步的腿 */
const rushKey = (tR: number, sR: number, tL: number, sL: number, rootY = 0): Pose => ({
  ...GUARD, torso: -60, neck: -18, upper_arm_R: 48, forearm_R: -88, hand_R: -10, upper_arm_L: 130, forearm_L: -100,
  ...legs(tR, sR, tL, sL), rootY,
});
/** 举盾防御：前臂竖起把盾立在身前，后手扶着 */
const SHIELD_BLOCK: Pose = {
  ...GUARD, torso: -84, neck: 2, upper_arm_R: 58, forearm_R: -92, hand_R: -15, upper_arm_L: 120, forearm_L: -115,
  ...legs(48, 42, 122, 18), rootX: -2,
};

/** 防反的撞击：上身前压，前臂竖在身前 */
const SHOVE: Pose = {
  ...GUARD, torso: -52, neck: -28, upper_arm_R: 95, forearm_R: -100, upper_arm_L: 175, forearm_L: -60,
  ...legs(35, 55, 128, 5), rootX: 14,
};
/** 铁山靠的撞击：沉肩前压，前手折起来贴在胸前 */
const BARGE: Pose = {
  ...GUARD, torso: -55, neck: -30, head: 10, upper_arm_R: 150, forearm_R: -150, upper_arm_L: 200, forearm_L: -40,
  ...legs(30, 60, 130, 5), rootX: 12,
};
/** 铁山崩的撞击：弓步冲到底，双臂一起架在身前 */
const QUAKE: Pose = {
  ...GUARD, torso: -40, neck: -35, head: 10, upper_arm_R: 100, forearm_R: -95, upper_arm_L: 120, forearm_L: -90,
  ...legs(20, 60, 145, 5), rootX: 18,
};
/** 疾轮突的侧踹：支撑腿深屈，上身后仰，踢出的腿贴着地面伸直 */
const SIDEKICK: Pose = {
  ...GUARD, torso: -132, neck: 30, head: 10, upper_arm_R: 130, forearm_R: -70, upper_arm_L: 215, forearm_L: -30,
  thigh_R: 8, shin_R: 0, foot_R: -55, thigh_L: 130, shin_L: 40, foot_L: -170, rootX: 6,
};
/** 落雷踵的下劈：一条腿笔直朝下，另一条腿收起 */
const AXE: Pose = {
  ...JUMP, torso: -78, neck: -18, upper_arm_R: 200, forearm_R: -30, upper_arm_L: 215, forearm_L: -30,
  thigh_R: 72, shin_R: 0, foot_R: -50, thigh_L: 15, shin_L: 125, foot_L: -120,
};
/** 残影步的滑行 */
const GLIDE: Pose = {
  ...CROUCH, torso: -30, neck: -45, upper_arm_R: 200, forearm_R: -20, upper_arm_L: 215, forearm_L: -15,
  thigh_R: 20, shin_R: 95, foot_R: -115, thigh_L: 140, shin_L: 35, foot_L: -25, rootX: 4,
};

/** 飞身蹬：躯干朝后上方躺平，双腿并拢朝前伸直（上下错开一点，两只脚都看得见），脚掌立起来 */
const DROPKICK: Pose = {
  ...GUARD, torso: -160, neck: 32, head: 20, upper_arm_R: 85, forearm_R: -25, upper_arm_L: 105, forearm_L: -35,
  thigh_R: 4, shin_R: 0, foot_R: -80, thigh_L: -8, shin_L: 0, foot_L: -80, rootX: 8, rootY: -66, yaw: 35,
};
/** 撑地回旋：上身后仰，后手笔直撑到地面，前手抬起保持平衡；后腿收在身下，前腿贴地伸直 */
const HANDSPIN: Pose = {
  ...GUARD, torso: -120, neck: 22, head: 15, upper_arm_R: 80, forearm_R: -30, upper_arm_L: 215, forearm_L: 0, hand_L: 0,
  thigh_R: 8, shin_R: 0, foot_R: -40, thigh_L: -30, shin_L: 140, foot_L: -110, rootX: 0,
};
/** 太极站姿的手（和 render/stances.ts 里太极的 guard 一样）：前手平伸、后手护胸 */
const TAICHI_ARMS: Pose = { upper_arm_R: 126, forearm_R: -154, hand_R: -10, upper_arm_L: 101, forearm_L: -17, hand_L: 0 };
/**
 * 太极站姿换成 pose 编辑器的关键帧以后腿的角度变了，按旧站姿写的出招中间帧用它保持原来的腿：
 * 增量片段 = 新站姿 + (帧 − 空手道)，所以帧上加「旧站姿 − 新站姿」就和以前一样
 */
function tcOld(p: Pose): Pose {
  const d: Pose = { thigh_R: 28, foot_R: -42, thigh_L: -4, foot_L: 25 };
  const out: Pose = { ...p };
  for (const k of Object.keys(d)) out[k] = (p[k] ?? 0) + d[k];
  return out;
}
/** 太极在空中的双手（照 pose 编辑器给的跳重脚关键帧）：近侧的手高举、远侧的手往后下方伸直。直接取值 */
const TAICHI_AIR_ARMS: Pose = { upper_arm_R: -79, forearm_R: 8, hand_R: -10, upper_arm_L: 66, forearm_L: 8, hand_L: 0 };
/** 太极在空中（直接取值）：腿照旧站姿的收腿跳，双手是 TAICHI_AIR_ARMS */
const TAICHI_JUMP: Pose = {
  pelvis: 0, torso: -88, neck: -6, head: 0, rootX: 0, rootY: 0, ...TAICHI_AIR_ARMS,
  thigh_R: -11, shin_R: 108, foot_R: -97, thigh_L: 33, shin_L: 102, foot_L: -135,
};
/** 半蹲（接化发画圈的时候）：腿在站姿和蹲姿中间 */
const HALF_SQUAT: Pose = Object.fromEntries(
  ['thigh_R', 'shin_R', 'foot_R', 'thigh_L', 'shin_L', 'foot_L'].map((b) => [b, GUARD[b] + angleDiff(GUARD[b], CROUCH[b]) * 0.5]),
);

/** 鞭风：连鞭的判定框比手多够到这么远（像素），画面上月牙也甩到这里 */
export const WHIP_REACH = 20;

/** 太极站姿（和 render/stances.ts 的 taichi.guard 一样，那边引用这里） */
export const TAICHI_GUARD: Pose = {
  pelvis: 0, torso: -86, neck: -6, head: 0, rootX: 0,
  upper_arm_R: 126, forearm_R: -154, hand_R: -10, upper_arm_L: 101, forearm_L: -17, hand_L: 0,
  thigh_R: 36, shin_R: 26, foot_R: -50, thigh_L: 114, shin_L: 28, foot_L: -145,
};
/**
 * 空手道基准的关键帧（pose 编辑器「复制为片段关键帧」、太极站姿下摆的）换算成太极站姿下的直接取值：
 * 太极 + (帧 − 空手道)，手肘、膝盖夹在活动范围里。大师马的必杀技都用它写、片段 override 整身，所以哪个站姿播都是这个样子
 */
function tk(k: Pose): Pose {
  const out: Pose = { ...TAICHI_GUARD };
  for (const [b, v] of Object.entries(k)) {
    if (b === 'rootX' || b === 'rootY' || b === 'yaw' || b === 'pelvis') {
      out[b] = v;
      continue;
    }
    const raw = (TAICHI_GUARD[b] ?? 0) + angleDiff(GUARD[b] ?? 0, v);
    // 手肘、膝盖夹在活动范围里（和 ik.ts 的 JOINT_LIMITS 一样）：太极的前手本来就伸直了，按空手道的增量再伸会超出去
    const lim = b.startsWith('forearm') ? [-170, 8] : b.startsWith('shin') ? [-5, 170] : null;
    out[b] = lim ? Math.min(lim[1], Math.max(lim[0], raw)) : angleDiff(0, raw);
  }
  return out;
}
/** 单鞭（四鞭、五鞭打出去的那一刻，pose 编辑器给的关键帧）：远侧的手往前推掌，近侧的手往身后伸直 */
const WHIP_PUSH = tk({ torso: -80, neck: -5, head: 0, upper_arm_R: -110, forearm_R: 47, hand_R: 8, upper_arm_L: 160, forearm_L: -140, hand_L: 0, thigh_R: 134, shin_R: 31, foot_R: -174, thigh_L: 47, shin_L: 22, foot_L: -65 });
/** 连鞭的第一下（上段，pose 编辑器给的关键帧）：远侧的手甩到头前，近侧的手甩到身后。近侧小臂原本 131 超出手肘范围，用 IK 换成手在同一个位置 */
/** 四鞭转身后出鞭的那一下：和 WHIP_PUSH 一样，只是 yaw 已经转了一整圈（之后的关键帧都要带着 360，否则会倒着转回去） */
const WHIP_PUSH_TURNED: Pose = { ...WHIP_PUSH, yaw: 360 };
const WHIP_HIGH = { ...tk({ torso: -66, neck: -5, head: -8, upper_arm_R: -128, forearm_R: 131, hand_R: 0, upper_arm_L: 114, forearm_L: -140, hand_L: 0, thigh_R: 123, shin_R: 35, foot_R: -163, thigh_L: 58, shin_L: 13, foot_L: -63, yaw: -4 }), upper_arm_R: -41, forearm_R: -82 };
/** 连鞭的第二下（中段）：远侧的手往下甩到胸口高度 */
const WHIP_MID = { ...WHIP_HIGH, torso: -82, neck: -4, head: 0, upper_arm_L: WHIP_PUSH.upper_arm_L + 10, forearm_L: -10, hand_L: 10, yaw: 4 };

/** 通臂劈的起手（pose 编辑器给的，直接取值）：沉身蹲下，后手收在胸前，前手伸着 */
const TONGBI_LOAD: Pose = {
  pelvis: 0, torso: -86, neck: -6, head: 0, rootX: 0,
  upper_arm_R: 126, forearm_R: -154, hand_R: -10, upper_arm_L: 88, forearm_L: -17, hand_L: 0,
  thigh_R: 14, shin_R: 55, foot_R: -68, thigh_L: 97, shin_L: 70, foot_L: -166,
};
/**
 * 通臂劈劈完（pose 编辑器给的，直接取值）：前手抡完一整圈劈到身前，后手甩到身后，身子前倾成弓步。
 * 前手写 85 + 360、后手写 -152 + 360 = 208：和编辑器给的是同一个角度，只是让插值往对的方向转
 */
const TONGBI_CUT: Pose = {
  pelvis: 0, torso: -59, neck: -22, head: 0, rootX: 0,
  upper_arm_R: 208, forearm_R: -144, hand_R: -10, upper_arm_L: 445, forearm_L: -6, hand_L: 0,
  thigh_R: 38, shin_R: 91, foot_R: -126, thigh_L: 123, shin_L: 22, foot_L: -146,
};
/** 太极 · 腾空蹬脚打出去的那一刻（pose 编辑器给的关键帧，直接取值）：远侧的腿朝前蹬直，近侧的腿收着，仰头 */
const TAICHI_JHK: Pose = {
  pelvis: 0, torso: -67, neck: 29, head: -30, rootX: 0, rootY: 0,
  upper_arm_R: -79, forearm_R: 8, hand_R: -10, upper_arm_L: 66, forearm_L: 8, hand_L: 0,
  thigh_R: -37, shin_R: 130, foot_R: -77, thigh_L: -12, shin_L: 3, foot_L: -21, yaw: 0,
};
/** 太极仆步：后腿折到底坐低，前腿贴着地面伸直、脚尖翘起；前手顺着前腿探出，后手勾在身后 */
const TAICHI_CREEP: Pose = {
  ...CROUCH, torso: -48, neck: -24, upper_arm_R: 72, forearm_R: -6, hand_R: -20, upper_arm_L: 248, forearm_L: 6, hand_L: 70,
  thigh_R: 29, shin_R: 0, foot_R: -89, thigh_L: 40, shin_L: 120, foot_L: -160, rootX: 6,
};
/** 太极托天掌推到位：站起来一半，前手朝前上方 45° 伸直、掌根推出去，后手收在胸前 */
const TAICHI_LIFT: Pose = {
  ...GUARD, torso: -96, neck: -2, head: 4,
  // 近侧的手笔直举过头顶、手掌翻平托着（上）；远侧的手平着推到胸前、立掌（中）
  upper_arm_R: 14, forearm_R: -6, hand_R: 95, upper_arm_L: 98, forearm_L: -4, hand_L: -70,
  // 后腿站直，前腿提膝、小腿垂下脚尖勾着
  thigh_R: -18, shin_R: 118, foot_R: -60, thigh_L: 92, shin_L: 2, foot_L: -94, rootX: 2,
};
/** 站姿专属下重脚用到的姿势 */
/** 忍者下重脚换腿时的过渡：后腿（左）收起来贴着身子，免得从后往前摆的时候把人顶高 */
const NINJA_TUCK: Pose = { ...CROUCH, thigh_L: 70, shin_L: 110, foot_L: -60 };
/** 第一下：右腿折到底坐在脚跟上，后脚（左）贴着地往前踢 */
const NINJA_NEAR: Pose = {
  ...CROUCH, torso: -62, neck: -18, thigh_R: 20, shin_R: 150, foot_R: -170, thigh_L: 12, shin_L: 8, foot_L: -25,
  upper_arm_R: 100, forearm_R: -75, upper_arm_L: 150, forearm_L: -125, rootX: -14,
};
/** 第二下：左脚落在身前撑住，身子往前送，右脚伸直扫到更远的地方 */
const NINJA_FAR: Pose = {
  ...CROUCH, torso: -72, neck: -14, thigh_L: -10, shin_L: 100, foot_L: -90, thigh_R: 26, shin_R: 0, foot_R: -20,
  upper_arm_R: 100, forearm_R: -75, upper_arm_L: 150, forearm_L: -125, rootX: 12, yaw: 12,
};
const BOX_SWING: Pose = {
  ...CROUCH, torso: -16, neck: -55, head: -10, upper_arm_R: 40, forearm_R: -15, hand_R: 0,
  upper_arm_L: 150, forearm_L: -130, rootX: 8, yaw: 10,
};
/** 重装撑地横踢：身体几乎横平，后手撑在身后的地上，前手收在胸前护着，前腿直直踹出去 */
const HEAVY_PLANT: Pose = { ...HANDSPIN, upper_arm_L: 240, forearm_L: -20, upper_arm_R: 220, forearm_R: -110 };
const HEAVY_KICK: Pose = { ...HEAVY_PLANT, torso: -160, neck: 30, thigh_R: 0, shin_R: 0, foot_R: -10 };
const WALTZ_SWEEP: Pose = {
  ...CROUCH, torso: -42, neck: -30, thigh_R: 20, shin_R: 0, foot_R: -15, thigh_L: 150, shin_L: 30, foot_L: 0,
  upper_arm_R: 130, forearm_R: -40, upper_arm_L: 140, forearm_L: -40, rootX: 4,
};
/** 胜利动作的基础站姿：并步站直，身体放松 */
const WIN_STAND: Pose = { ...GUARD, torso: -90, neck: -4, head: 0, ...legs(80, 12, 98, 8), rootX: 0 };
/** 爆裂拳的连打：前手打出去 / 后手打出去 */
const FLURRY_R: Pose = {
  ...GUARD, torso: -66, neck: -16, upper_arm_R: 80, forearm_R: -2, upper_arm_L: 165, forearm_L: -150,
  ...legs(42, 52, 122, 8), rootX: 10,
};
const FLURRY_L: Pose = {
  ...GUARD, torso: -70, neck: -14, upper_arm_R: 160, forearm_R: -150, upper_arm_L: 62, forearm_L: -2,
  ...legs(42, 52, 122, 8), rootX: 10,
};
const AIRKICK: Pose = {
  ...JUMP, torso: -105, neck: 12, upper_arm_R: 150, forearm_R: -60, upper_arm_L: 200, forearm_L: -40,
  thigh_R: 16, shin_R: 0, foot_R: -20, thigh_L: 100, shin_L: 80, foot_L: -150,
};
const ELBOW: Pose = {
  ...GUARD, torso: -62, neck: -18, upper_arm_R: 100, forearm_R: -120, upper_arm_L: 160, forearm_L: -140,
  ...legs(45, 50, 120, 8), rootX: 12,
};
const STEPKICK: Pose = {
  ...GUARD, torso: -102, neck: 10, upper_arm_R: 140, forearm_R: -90, upper_arm_L: 185, forearm_L: -70,
  thigh_R: 2, shin_R: 0, foot_R: -30, ...legsBack(104, 8), rootX: 10,
};
const PALM: Pose = {
  ...GUARD, torso: -58, neck: -22, upper_arm_L: 62, forearm_L: -4, hand_L: -50, upper_arm_R: 160, forearm_R: -130,
  ...legs(38, 55, 125, 5), rootX: 16,
};
const JAB: Pose = { ...GUARD, torso: -74, neck: -10, upper_arm_R: 76, forearm_R: 0, upper_arm_L: 152, forearm_L: -145, rootX: 6 };
const PUSHKICK: Pose = {
  ...GUARD, torso: -92, neck: 4, thigh_R: 32, shin_R: 0, foot_R: -50, ...legsBack(102, 8), rootX: 2,
};
const THRUSTP: Pose = {
  ...GUARD, torso: -62, neck: -18, upper_arm_R: 64, forearm_R: 0, hand_R: 0, upper_arm_L: 185, forearm_L: -50,
  ...legs(35, 55, 128, 5), rootX: 12,
};
const SLIDEKICK: Pose = {
  ...GUARD, torso: -100, neck: 10, upper_arm_R: 120, forearm_R: -60, thigh_R: 42, shin_R: 0, foot_R: -30,
  ...legsBack(118, 30), rootX: 4,
};
const CHOP: Pose = {
  ...GUARD, torso: -72, neck: -12, upper_arm_R: 78, forearm_R: -6, hand_R: -30, upper_arm_L: 200, forearm_L: -30, rootX: 6,
};
const HAMMER: Pose = {
  ...GUARD, torso: -70, neck: -14, upper_arm_R: 90, forearm_R: -20, hand_R: 20, upper_arm_L: 165, forearm_L: -100,
  ...legs(50, 45, 116, 8), rootX: 8,
};
const STAMP: Pose = {
  ...GUARD, torso: -84, thigh_R: 36, shin_R: 0, foot_R: -60, ...legsBack(110, 6), rootX: 6,
};
const OPENPALM: Pose = {
  ...GUARD, torso: -70, neck: -12, upper_arm_R: 74, forearm_R: -4, hand_R: -70, upper_arm_L: 160, forearm_L: -142, rootX: 6,
};
const FLICK: Pose = {
  ...GUARD, torso: -112, neck: 16, upper_arm_R: 140, forearm_R: -70, upper_arm_L: 200, forearm_L: -60,
  thigh_R: 28, shin_R: 0, foot_R: 0, ...legsBack(110, 20), rootX: 8,
};
const HOOK: Pose = {
  ...GUARD, torso: -68, neck: -15, upper_arm_L: 95, forearm_L: -100, upper_arm_R: 150, forearm_R: -140,
  ...legs(48, 48, 118, 10), rootX: 12,
};
const UPPER: Pose = {
  ...GUARD, torso: -92, neck: 5, upper_arm_R: 30, forearm_R: -50, upper_arm_L: 165, forearm_L: -140,
  ...legs(55, 35, 108, 10), rootX: 6, rootY: -8,
};
const LOWSPIN: Pose = {
  ...GUARD, torso: -95, neck: 8, upper_arm_R: 150, forearm_R: -70, upper_arm_L: 200, forearm_L: -50,
  thigh_R: 30, shin_R: 0, foot_R: -15, ...legsBack(108, 20), rootX: 4, yaw: 360,
};
/** 圣痕突：拉剑蓄势。右手收在腰后、剑横着剑尖朝前，左手往前探着瞄 */
const SWORD_COIL: Pose = {
  ...GUARD, torso: -68, neck: -15, upper_arm_R: 215, forearm_R: -150, hand_R: -4, upper_arm_L: 100, forearm_L: -20,
  ...legs(55, 55, 128, 12), rootX: -6, rootY: 10, yaw: -20,
};
/** 问天：双手握剑朝前上方 45 度笔直刺出去（手臂和剑连成一条直线），前腿弓步 */
const WENTIAN_THRUST: Pose = {
  ...GUARD, torso: -78, neck: -12, upper_arm_R: 33, forearm_R: 0, hand_R: 0, upper_arm_L: 38, forearm_L: -6, hand_L: 0,
  ...legs(30, 30, 140, 15), rootX: 6,
};
/** 问天把人甩到身后的那一下：后仰，双手把剑抡到身后下方 */
const WENTIAN_FLUNG: Pose = {
  ...GUARD, torso: -100, neck: 12, upper_arm_R: -70, forearm_R: -10, hand_R: 0, upper_arm_L: -64, forearm_L: -14, hand_L: 0,
  ...legs(45, 30, 125, 20), rootX: -4,
};
/** 刃反：双手把大剑平端在身前（剑身水平朝外），扎稳马步转圈 */
const BLADE_SPIN: Pose = {
  ...GUARD, torso: -84, neck: -5, upper_arm_R: 82, forearm_R: -4, hand_R: 0, upper_arm_L: 88, forearm_L: -14, hand_L: 0,
  ...legs(42, 38, 132, 16),
};
/** 圣痕突：弓步突刺，右手连剑笔直往前，左手甩到身后 */
const SWORD_LUNGE: Pose = {
  ...GUARD, torso: -70, neck: -20, upper_arm_R: 60, forearm_R: 0, hand_R: 0, upper_arm_L: 200, forearm_L: -20,
  ...legs(20, 35, 145, 5), rootX: 14, yaw: 360,
};
/** 波动剑：剑高高举过头顶，剑尖朝后 */
const WAVE_RAISE: Pose = {
  ...GUARD, torso: -96, neck: 6, upper_arm_R: -24, forearm_R: -30, hand_R: -20, upper_arm_L: 10, forearm_L: -70,
  ...legs(48, 40, 120, 10), rootX: -4, rootY: 2,
};
/** 波动剑：劈到底，剑尖朝前下方压着，弓步 */
const WAVE_CUT: Pose = {
  ...GUARD, torso: -62, neck: -18, upper_arm_R: 96, forearm_R: -6, hand_R: 8, upper_arm_L: 190, forearm_L: -40,
  ...legs(32, 58, 130, 6), rootX: 12, rootY: -8,
};
/** 誓言觉醒：剑竖在面前，剑尖朝天 */
const OATH: Pose = {
  ...GUARD, torso: -92, neck: 4, upper_arm_R: 120, forearm_R: -120, hand_R: 30, upper_arm_L: 150, forearm_L: -150,
  ...legs(30, 20, 105, 5),
};
const DRAW: Pose = {
  ...GUARD, torso: -72, neck: -12, upper_arm_L: 70, forearm_L: -5, upper_arm_R: 185, forearm_R: -30,
  ...legs(42, 52, 122, 8), rootX: 14,
};
const THRUST: Pose = {
  ...GUARD, torso: -112, neck: 14, upper_arm_R: 150, forearm_R: -70, upper_arm_L: 195, forearm_L: -50,
  thigh_R: -28, shin_R: 0, foot_R: -40, ...legsBack(95, 5), rootX: 4,
};
const STOMP: Pose = {
  ...GUARD, torso: -68, neck: -15, upper_arm_R: 165, forearm_R: -80, upper_arm_L: 180, forearm_L: -90,
  thigh_R: 55, shin_R: 40, foot_R: -95, ...legsBack(120, 10), rootX: 10,
};
const HIGHSPIN: Pose = {
  ...GUARD, torso: -116, neck: 15, upper_arm_R: 150, forearm_R: -50, upper_arm_L: 215, forearm_L: -30,
  thigh_R: -35, shin_R: 0, foot_R: 8, ...legsBack(96, 6), rootX: 6, yaw: 360,
};
const RAKE: Pose = { ...GUARD, torso: -68, neck: -12, upper_arm_R: 88, forearm_R: -12, hand_R: 25, upper_arm_L: 160, rootX: 6 };

/** 铁舞 · 直踢：支撑腿站稳，上身微微后仰，踢出的腿平着蹬直，脚掌立起来 */
const FRONTKICK: Pose = {
  ...GUARD, torso: -106, neck: 12, upper_arm_R: 140, forearm_R: -95, upper_arm_L: 185, forearm_L: -75,
  thigh_R: -12, shin_R: 0, foot_R: -70, ...legsBack(98, 5), rootX: 6,
};
/** 铁舞 · 冲天踢：一条腿笔直踢过头顶（一字马），支撑腿伸直，双手一前一后保持平衡 */
const HIGHKICK: Pose = {
  ...GUARD, torso: -102, neck: 8, upper_arm_R: 165, forearm_R: -70, upper_arm_L: 205, forearm_L: -40,
  thigh_R: -84, shin_R: 0, foot_R: -20, thigh_L: 96, shin_L: 4, foot_L: -100, rootX: 2,
};
/** 空手道 · 侧身飞踢：身子往后倒成一条线，踢出的腿横着蹬直、脚刀朝前，另一条腿折在身下 */
const FLYKICK: Pose = {
  ...JUMP, torso: -148, neck: 30, head: 12, upper_arm_R: 125, forearm_R: -70, upper_arm_L: 205, forearm_L: -30,
  thigh_R: 8, shin_R: 0, foot_R: -80, thigh_L: 62, shin_L: 125, foot_L: -120,
};
/**
 * 骨头踢（照参考图）：身体朝镜头转开一点（yaw 15，再叠上站姿平时的角度，空手道一共 37°），
 * 上身和跳重脚（侧身飞踢）差不多往后倒（-140）；远侧那条腿（左腿）笔直朝前上方蹬出去，
 * 近侧的右腿收起来：膝盖提到胸前、小腿自然垂下，脚收到踢出那条腿底下（空手道飞踢的收腿；膝盖不能反折，所以靠提膝把脚带到前面）；左臂朝前上、右臂朝后张开（手臂的朝向按世界方向算，不跟着上身倒）。
 * 骨骼只在侧面这个平面里转，身体转得越正，朝前朝后的手脚画出来越短，所以只转一点
 */
const BONEKICK: Pose = {
  pelvis: 0, torso: -140, neck: 28, head: 10, rootX: 0, rootY: 0,
  upper_arm_L: 112, forearm_L: -8, hand_L: 0, upper_arm_R: -25, forearm_R: 8, hand_R: 0,
  thigh_L: -22, shin_L: 0, foot_L: -55, thigh_R: -60, shin_R: 140, foot_R: -60, yaw: 15,
};
/**
 * 空手道 · 后腿扫（扫出去的那一刻）：整个人压得很低、上身往后倒，两只手撑在身后的地上，
 * 前腿折在身下当轴，后面那条腿贴着地面笔直地扫到身前
 */
const REARSWEEP: Pose = {
  ...CROUCH, torso: -132, neck: 26, head: 12, upper_arm_R: 205, forearm_R: -8, hand_R: 0, upper_arm_L: 224, forearm_L: 0, hand_L: 0,
  thigh_R: -28, shin_R: 142, foot_R: -110, thigh_L: 8, shin_L: 0, foot_L: -40, rootX: -4,
};
/** 后腿扫转身的时候：身子团着压低，手往地上够，两条腿都收着 */
const SWEEP_COIL: Pose = {
  ...CROUCH, torso: -34, neck: -30, upper_arm_R: 150, forearm_R: -40, upper_arm_L: 170, forearm_L: -30,
  thigh_R: -10, shin_R: 130, foot_R: -110, thigh_L: 60, shin_L: 120, foot_L: -90,
};
/** 剑技 · 下砍（砍到位）：蹲着上身前压，后手（握剑的手）朝前伸直 */
const SWORD_CHOP: Pose = {
  ...CROUCH, torso: -42, neck: -28, upper_arm_L: 46, forearm_L: -6, hand_L: 22, upper_arm_R: 150, forearm_R: -120, rootX: 8,
};
/** 剑技 · 空中下劈（劈到位）：上身前倾，握剑的手朝斜下方伸直，前手收在胸前 */
const SWORD_DIVE: Pose = {
  ...JUMP, torso: -52, neck: -26, upper_arm_L: 96, forearm_L: -4, hand_L: 10, upper_arm_R: 150, forearm_R: -135,
  thigh_R: 20, shin_R: 110, foot_R: -100, thigh_L: 70, shin_L: 100, foot_L: -130,
};
/** 压制：空中双手握剑朝前下方劈到底（剑尖朝下前方），腿收着 */
const SUPPRESS_CHOP: Pose = {
  ...SWORD_DIVE, upper_arm_R: 100, forearm_R: -4, hand_R: 6, upper_arm_L: 96, forearm_L: -4, hand_L: 10,
};
/** 剑技 · 下扫（扫到位）：蹲得更低，握剑的手贴着地面朝前伸直 */
const SWORD_LOW: Pose = {
  ...CROUCH, torso: -36, neck: -32, upper_arm_L: 96, forearm_L: -8, hand_L: -44, upper_arm_R: 140, forearm_R: -120, rootX: 6,
};
/** 忍者 · 下劈：整个人缩成一团往前歪，两个膝盖收到胸前，只有劈下去的那只手笔直朝下——拳头是全身最低的地方 */
const AIRCHOP: Pose = {
  ...JUMP, torso: -34, neck: -40, head: 6, upper_arm_R: 124, forearm_R: 0, hand_R: 0, upper_arm_L: 112, forearm_L: -155,
  thigh_R: -78, shin_R: 162, foot_R: -70, thigh_L: -62, shin_L: 160, foot_L: -80,
};
/** 忍者 · 斜掌：整个人头朝下斜着扎下去，出掌的手臂顺着身子伸得笔直，另一只手和两条腿都收拢 */
const DIVEPALM: Pose = {
  ...JUMP, torso: 18, neck: -42, head: 8, upper_arm_R: 22, forearm_R: 0, hand_R: -30, upper_arm_L: 150, forearm_L: -150,
  thigh_R: 150, shin_R: 112, foot_R: -60, thigh_L: 172, shin_L: 122, foot_L: -60,
};
/** 剑客 · 推掌：前手平平地推出去，手腕往上翘、掌心朝前 */
const PUSHPALM: Pose = {
  ...JUMP, torso: -70, neck: -20, upper_arm_R: 80, forearm_R: 0, hand_R: -40, upper_arm_L: 175, forearm_L: -120, rootX: 8,
};
/** 拳击 · 扑爪：比斜掌扎得更朝下，出爪的手臂几乎朝着脚下伸直，另一只手和两条腿收拢 */
const CLAWDIVE: Pose = {
  ...JUMP, torso: 34, neck: -48, head: 8, upper_arm_R: 26, forearm_R: 0, hand_R: -20, upper_arm_L: 150, forearm_L: -150,
  thigh_R: 150, shin_R: 112, foot_R: -60, thigh_L: 172, shin_L: 122, foot_L: -60,
};
/** 血杀 / 扑袭：整个人压低朝前扑出去，两只爪子张开在身前 */
/** 扑袭蓄力：悬在空中，身子挺直、双爪收到身后、两腿蜷起 */
const PULL: Pose = {
  ...GUARD, torso: -88, neck: -14, upper_arm_R: 160, forearm_R: -55, hand_R: -20, upper_arm_L: 170, forearm_L: -45, hand_L: -20,
  ...legs(55, 110, 85, 105),
};
/** 扇翅膀的间隙：身子微微后仰、爪子稍稍抬起 */
const PULL_UP: Pose = { ...PULL, torso: -94, neck: -8, upper_arm_R: 150, upper_arm_L: 160, ...legs(48, 100, 78, 95) };
const POUNCE: Pose = {
  ...GUARD, torso: -22, neck: -52, upper_arm_R: 20, forearm_R: -10, hand_R: -25, upper_arm_L: 32, forearm_L: -12, hand_L: -25,
  ...legs(14, 40, 162, 10), rootX: 12,
};
/** 血杀按住对手：弓着身子压在对手身上 */
const MAUL: Pose = { ...GUARD, torso: -52, neck: -26, ...legs(40, 52, 126, 16), rootX: 8 };
const MAUL_RAISE_R: Pose = { ...MAUL, upper_arm_R: 205, forearm_R: -60, hand_R: -10, upper_arm_L: 82, forearm_L: -20 };
const MAUL_HIT_R: Pose = { ...MAUL, torso: -42, upper_arm_R: 62, forearm_R: 0, hand_R: 25, upper_arm_L: 82, forearm_L: -20 };
const MAUL_RAISE_L: Pose = { ...MAUL, upper_arm_L: 212, forearm_L: -60, hand_L: -10, upper_arm_R: 82, forearm_R: -20 };
const MAUL_HIT_L: Pose = { ...MAUL, torso: -42, upper_arm_L: 66, forearm_L: 0, hand_L: 25, upper_arm_R: 82, forearm_R: -20 };
/** 忍者 · 飞膝：前腿提膝、小腿折到底，膝盖顶在身前；另一条腿收在身下，双手收在胸前 */
const AIRKNEE: Pose = {
  ...JUMP, torso: -70, neck: -14, upper_arm_R: 150, forearm_R: -125, upper_arm_L: 162, forearm_L: -135,
  thigh_R: -26, shin_R: 142, foot_R: -60, thigh_L: 96, shin_L: 104, foot_L: -140,
};
/** 忍者起跳的筋斗：抱成一团 */
const FLIP_TUCK: Pose = { ...TUCK, torso: -50, neck: -30 };
/** 重装 · 双腿蹬：身子往后躺，两条腿并拢朝前蹬直（上下错开一点），脚掌立起来 */
const AIRSTOMP: Pose = {
  ...JUMP, torso: -150, neck: 30, head: 15, upper_arm_R: 95, forearm_R: -30, upper_arm_L: 115, forearm_L: -40,
  thigh_R: 6, shin_R: 0, foot_R: -80, thigh_L: -6, shin_L: 0, foot_L: -80,
};
/** 铁舞 · 翻身双踢：两条腿并拢、朝斜下方蹬直（上下错开一点，两只脚都看得见），身子往后仰和腿成一条斜线，双手举过头顶顺着身子伸出去 */
const TWINSTOMP: Pose = {
  ...JUMP, torso: -138, neck: 22, head: 10, upper_arm_R: 14, forearm_R: -8, upper_arm_L: 32, forearm_L: -14,
  thigh_R: 42, shin_R: 0, foot_R: -40, thigh_L: 51, shin_L: 0, foot_L: -40,
};
/** 翻身双踢起手：收腿准备翻 */
const STOMP_TUCK: Pose = { ...TUCK, torso: -46, neck: -34 };
/**
 * 翻身双踢翻到一半（骨盆转了 180° = 倒立）：身子和两条腿伸成一条直线，脚朝天。
 * 这里写的是没转之前的角度（腿朝下、上身朝上），骨盆一转就倒过来了
 */
const STOMP_UP: Pose = {
  ...JUMP, torso: -92, neck: -6, head: 0, upper_arm_R: 30, forearm_R: -20, upper_arm_L: 45, forearm_L: -25,
  thigh_R: 86, shin_R: 0, foot_R: -40, thigh_L: 95, shin_L: 0, foot_L: -40,
};
/** 翻到四分之三（骨盆 270°）：身子躺平，两条腿朝正前方 */
const STOMP_FRONT: Pose = {
  ...JUMP, torso: -102, neck: 10, head: 6, upper_arm_R: 20, forearm_R: -12, upper_arm_L: 36, forearm_L: -18,
  thigh_R: 88, shin_R: 0, foot_R: -40, thigh_L: 97, shin_L: 0, foot_L: -40,
};
/**
 * 铁舞 · 回天掌：和忍者的斜掌一样头朝下斜着扎、手臂伸直，up = 整个身子逆时针往上扬了多少度（0 → 45），
 * 腿收着跟身子一起转
 */
const risePalm = (up: number): Pose => ({
  ...JUMP, torso: 18 - up, neck: -42 + up / 3, head: 8, upper_arm_R: 22, forearm_R: 0, hand_R: -30, upper_arm_L: 150, forearm_L: -150,
  thigh_R: 150 - up, shin_R: 112, foot_R: -60, thigh_L: 172 - up, shin_L: 122, foot_L: -60,
});
/** 铁舞 · 二连踢：踢出的那条腿斜着往下蹬直，另一条腿折着 */
const TWINKICK_R: Pose = { ...JUMP, torso: -90, thigh_R: 34, shin_R: 0, foot_R: -10, thigh_L: 30, shin_L: 115, foot_L: -140 };
const TWINKICK_L: Pose = { ...JUMP, torso: -90, thigh_L: 34, shin_L: 0, foot_L: -10, thigh_R: 30, shin_R: 115, foot_R: -140 };

/** 扑袭打中后撑头翻越的关键帧（扑袭、回旋掌共用） */
const POUNCE_VAULT: [number, Pose][] = [
    [0, { ...POUNCE, pelvis: 0, torso: -26, ...legs(-20, 125, 150, 75) }],
    [5, { ...JUMP, pelvis: 70, torso: -90, neck: -10, head: -10, upper_arm_R: 4, forearm_R: 0, hand_R: 20, upper_arm_L: -4, forearm_L: 0, hand_L: 20, ...legs(40, 70, 70, 80) }],
    [9, { ...JUMP, pelvis: 180, torso: -90, neck: -20, head: -10, upper_arm_R: 6, forearm_R: 0, hand_R: 30, upper_arm_L: -6, forearm_L: 0, hand_L: 30, ...legs(80, 6, 100, 10) }],
    [13, { ...JUMP, pelvis: 270, torso: -90, neck: 0, upper_arm_R: 20, forearm_R: -10, upper_arm_L: 10, forearm_L: -10, ...legs(30, 100, 50, 110) }],
    [18, { ...JUMP, pelvis: 360 }],
];

export const CLIPS: Record<string, Clip> = {
  idle: clip(48, true, [
    [0, GUARD],
    [24, { ...GUARD, torso: -78, upper_arm_R: 138, upper_arm_L: 153, ...legs(64, 43, 114, 14) }],
    [48, GUARD],
  ]),
  walk: clip(32, true, [
    [0, walkKey(50, 45, 115, 5)],
    [8, walkKey(75, 20, 90, 55)],
    [16, walkKey(110, 10, 55, 40)],
    [24, walkKey(85, 55, 80, 20)],
    [32, walkKey(50, 45, 115, 5)],
  ]),
  /** 太极走路：腿直接照空手道的走路取值（两只脚轮流着地），上身和双手还是太极的架势 */
  walk_taichi: clip(32, true, [
    [0, walkKey(50, 45, 115, 5)],
    [8, walkKey(75, 20, 90, 55)],
    [16, walkKey(110, 10, 55, 40)],
    [24, walkKey(85, 55, 80, 20)],
    [32, walkKey(50, 45, 115, 5)],
  ]),
  run: clip(20, true, [
    [0, runKey(45, 30, 135, 40, 175, 85)],
    [5, runKey(85, 25, 80, 115, 130, 130, -5)],
    [10, runKey(135, 40, 45, 30, 85, 175)],
    [15, runKey(80, 115, 85, 25, 130, 130, -5)],
    [20, runKey(45, 30, 135, 40, 175, 85)],
  ]),
  /** 刹车：上身后仰，前腿撑地 */
  runStop: clip(1, false, [[0, { ...GUARD, torso: -98, neck: 10, upper_arm_R: 150, upper_arm_L: 175, ...legs(35, 10, 118, 35) }]]),
  /** 后跳：屈膝蹬地 → 收腿腾空后仰 → 落地屈膝 */
  backdash: clip(20, false, [
    [0, GUARD],
    [2, { ...SQUAT, torso: -85 }],
    [5, { ...GUARD, torso: -100, neck: 12, upper_arm_R: 150, upper_arm_L: 170, ...legs(55, 80, 95, 70), rootY: -22 }],
    [12, { ...GUARD, torso: -96, neck: 8, ...legs(65, 60, 100, 50), rootY: -16 }],
    [16, { ...SQUAT, torso: -80 }],
    [20, GUARD],
  ]),
  crouch: clip(4, false, [[0, SQUAT], [4, CROUCH]]),
  squat: clip(1, false, [[0, SQUAT]]),
  jump: clip(1, false, [[0, JUMP]]),

  s_lp: clip(13, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -76, upper_arm_R: 80, forearm_R: -2, upper_arm_L: 155, rootX: 4, yaw: -8 }],
    [5, { ...GUARD, torso: -76, upper_arm_R: 80, forearm_R: -2, upper_arm_L: 155, rootX: 4, yaw: -8 }],
    [13, GUARD],
  ]),
  s_hp: clip(27, false, [
    [0, GUARD],
    [4, { ...GUARD, torso: -88, upper_arm_L: 175, forearm_L: -150, upper_arm_R: 140, forearm_R: -110, rootX: -4, yaw: 14 }],
    [7, {
      ...GUARD, torso: -62, neck: -20, upper_arm_L: 58, forearm_L: 0,
      upper_arm_R: 150, forearm_R: -140, ...legs(45, 50, 118, 10), rootX: 14, yaw: -12,
    }],
    [10, {
      ...GUARD, torso: -62, neck: -20, upper_arm_L: 58, forearm_L: 0,
      upper_arm_R: 150, forearm_R: -140, ...legs(45, 50, 118, 10), rootX: 14, yaw: -12,
    }],
    [27, GUARD],
  ]),
  /** 腕炮直拳：拳击的后手直拳（高架双拳护头 → 后撤蓄一下 → 踏步拧身把拳打直），整身直接取值，所有站姿一样 */
  s_hp_wrist: clip(30, false, [
    [0, BOX_GUARD],
    [5, { ...BOX_GUARD, torso: -90, upper_arm_L: 178, forearm_L: -152, upper_arm_R: 146, forearm_R: -140, rootX: -6, yaw: 16 }],
    [9, {
      ...BOX_GUARD, torso: -60, neck: -20, upper_arm_L: 58, forearm_L: 0,
      upper_arm_R: 150, forearm_R: -144, ...legs(40, 52, 122, 8), rootX: 18, yaw: -14,
    }],
    [14, {
      ...BOX_GUARD, torso: -60, neck: -20, upper_arm_L: 58, forearm_L: 0,
      upper_arm_R: 150, forearm_R: -144, ...legs(40, 52, 122, 8), rootX: 18, yaw: -14,
    }],
    [30, BOX_GUARD],
  ]),
  s_lk: clip(17, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -88, thigh_R: 0, shin_R: 100, foot_R: -60, ...legsBack(100, 5) }],
    [4, {
      ...GUARD, torso: -100, neck: 10, upper_arm_R: 120, forearm_R: -100,
      thigh_R: 15, shin_R: 0, foot_R: 0, ...legsBack(100, 5),
    }],
    [6, {
      ...GUARD, torso: -100, neck: 10, upper_arm_R: 120, forearm_R: -100,
      thigh_R: 15, shin_R: 0, foot_R: 0, ...legsBack(100, 5),
    }],
    [10, { ...GUARD, torso: -88, thigh_R: 0, shin_R: 100, foot_R: -60, ...legsBack(100, 5) }],
    [17, GUARD],
  ]),
  s_hk: clip(31, false, [
    [0, GUARD],
    [5, { ...GUARD, torso: -95, thigh_R: -30, shin_R: 100, foot_R: -60, ...legsBack(100, 5) }],
    [9, {
      ...GUARD, torso: -118, neck: 15, thigh_R: -40, shin_R: 0, foot_R: 10,
      upper_arm_R: 150, forearm_R: -60, upper_arm_L: 190, forearm_L: -40, ...legsBack(95, 5), yaw: 12,
    }],
    [12, {
      ...GUARD, torso: -118, neck: 15, thigh_R: -40, shin_R: 0, foot_R: 10,
      upper_arm_R: 150, forearm_R: -60, upper_arm_L: 190, forearm_L: -40, ...legsBack(95, 5), yaw: 12,
    }],
    [20, { ...GUARD, torso: -95, thigh_R: -30, shin_R: 100, foot_R: -60, ...legsBack(100, 5) }],
    [31, GUARD],
  ]),

  c_lp: clip(12, false, [
    [0, CROUCH],
    [3, { ...CROUCH, torso: -52, upper_arm_R: 52, forearm_R: 0, rootX: 2 }],
    [4, { ...CROUCH, torso: -52, upper_arm_R: 52, forearm_R: 0, rootX: 2 }],
    [12, CROUCH],
  ]),
  // 装备替换进来的普通技
  c_lp_claw: clip(16, false, [
    [0, CROUCH],
    [2, { ...CROUCH, torso: -60, upper_arm_R: 160, forearm_R: -120 }],
    [4, { ...CROUCH, torso: -25, neck: -40, upper_arm_R: 85, forearm_R: -5, hand_R: -20, rootX: 4 }],
    [6, { ...CROUCH, torso: -25, neck: -40, upper_arm_R: 90, forearm_R: 0, hand_R: -20, rootX: 4 }],
    [16, CROUCH],
  ]),
  s_lk_low: clip(20, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -86, thigh_R: 20, shin_R: 80, foot_R: -60, ...legsBack(108, 5) }],
    [5, { ...GUARD, torso: -96, neck: 8, thigh_R: 50, shin_R: 0, foot_R: -25, ...legsBack(108, 5), rootX: 4 }],
    [7, { ...GUARD, torso: -96, neck: 8, thigh_R: 52, shin_R: 0, foot_R: -25, ...legsBack(108, 5), rootX: 4 }],
    [12, { ...GUARD, torso: -86, thigh_R: 20, shin_R: 80, foot_R: -60, ...legsBack(108, 5) }],
    [20, GUARD],
  ]),
  c_hp: clip(28, false, [
    [0, CROUCH],
    [2, { ...CROUCH, torso: -50, upper_arm_R: 90, forearm_R: -120 }],
    [5, {
      ...GUARD, torso: -85, neck: 0, upper_arm_R: -5, forearm_R: -10,
      upper_arm_L: 160, forearm_L: -140, ...legs(50, 45, 105, 15), rootX: 6,
    }],
    [9, {
      ...GUARD, torso: -85, neck: 0, upper_arm_R: -5, forearm_R: -10,
      upper_arm_L: 160, forearm_L: -140, ...legs(50, 45, 105, 15), rootX: 6,
    }],
    [28, CROUCH],
  ]),
  c_lk: clip(15, false, [
    [0, CROUCH],
    [4, { ...CROUCH, torso: -50, thigh_R: 30, shin_R: 0, foot_R: -10 }],
    [6, { ...CROUCH, torso: -50, thigh_R: 30, shin_R: 0, foot_R: -10 }],
    [15, CROUCH],
  ]),
  c_hk: clip(34, false, [
    [0, CROUCH],
    [8, {
      ...CROUCH, torso: -38, neck: -35, thigh_R: 22, shin_R: 0, foot_R: -20,
      thigh_L: 150, shin_L: 30, foot_L: 0, upper_arm_R: 120, forearm_R: -20,
      upper_arm_L: 130, forearm_L: -30, rootX: 6,
    }],
    [11, {
      ...CROUCH, torso: -38, neck: -35, thigh_R: 22, shin_R: 0, foot_R: -20,
      thigh_L: 150, shin_L: 30, foot_L: 0, upper_arm_R: 120, forearm_R: -20,
      upper_arm_L: 130, forearm_L: -30, rootX: 6,
    }],
    [34, CROUCH],
  ]),

  /** 忍者 · 双段扫：先用左脚贴地近踢一下，左脚落下撑住，再换右脚伸直扫到更远处（第二下带一点拧身） */
  c_hk_ninja: clip(36, false, [
    [0, CROUCH],
    [3, NINJA_TUCK],
    [6, NINJA_NEAR],
    [9, NINJA_NEAR],
    [11, { ...NINJA_NEAR, thigh_L: 0, shin_L: 95, foot_L: -90, thigh_R: 12, shin_R: 120, foot_R: -120, rootX: 0 }],
    [12, NINJA_FAR],
    [18, NINJA_FAR],
    [27, { ...NINJA_TUCK, thigh_R: 10, shin_R: 60 }],
    [36, CROUCH],
  ]),
  /** 拳击 · 下潜扫拳：拧身蓄力，整个上身压下去，前手贴着地面往对手脚下抡 */
  c_hk_boxing: clip(27, false, [
    [0, CROUCH],
    [4, { ...CROUCH, torso: -44, neck: -28, upper_arm_R: 150, forearm_R: -95, rootX: -2, yaw: -15 }],
    [6, BOX_SWING],
    [9, BOX_SWING],
    [27, CROUCH],
  ]),
  /** 重装 · 撑地横踢：后手撑地、身体往后仰到快躺平，前腿蜷起再直直踹出去 */
  c_hk_heavy: clip(46, false, [
    [0, CROUCH],
    [6, { ...HEAVY_PLANT, torso: -140, thigh_R: 50, shin_R: 100, foot_R: -60 }],
    [11, HEAVY_KICK],
    [15, HEAVY_KICK],
    [34, { ...HEAVY_PLANT, torso: -136, thigh_R: 45, shin_R: 95, foot_R: -60 }],
    [46, CROUCH],
  ]),
  /** 铁舞 · 回旋扫腿：贴地转一圈，转回正面时腿正好伸直扫出去 */
  c_hk_waltz: clip(27, false, [
    [0, CROUCH],
    [3, { ...CROUCH, torso: -58, thigh_R: 60, shin_R: 60, foot_R: -40, yaw: 180 }],
    [6, { ...WALTZ_SWEEP, yaw: 330 }],
    [7, { ...WALTZ_SWEEP, yaw: 360 }],
    [11, { ...WALTZ_SWEEP, yaw: 360 }],
    [27, { ...CROUCH, yaw: 360 }],
  ]),
  j_lk: clip(18, false, [
    [0, JUMP],
    [4, { ...JUMP, torso: -88, thigh_R: 35, shin_R: 0, foot_R: -10, thigh_L: 30, shin_L: 110, foot_L: -140 }],
    [13, { ...JUMP, torso: -88, thigh_R: 35, shin_R: 0, foot_R: -10, thigh_L: 30, shin_L: 110, foot_L: -140 }],
    [18, JUMP],
  ]),
  j_hp: clip(18, false, [
    [0, JUMP],
    [4, { ...JUMP, torso: -95, upper_arm_R: 180, forearm_R: -120 }],
    [7, { ...JUMP, torso: -62, upper_arm_R: 118, forearm_R: -8, upper_arm_L: 150, forearm_L: -130 }],
    [11, { ...JUMP, torso: -62, upper_arm_R: 118, forearm_R: -8, upper_arm_L: 150, forearm_L: -130 }],
    [18, JUMP],
  ]),
  /** 跳轻拳：前手斜着往下戳 */
  j_lp: clip(15, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -70, neck: -15, upper_arm_R: 95, forearm_R: -10, upper_arm_L: 160, forearm_L: -140 }],
    [10, { ...JUMP, torso: -70, neck: -15, upper_arm_R: 97, forearm_R: -8, upper_arm_L: 160, forearm_L: -140 }],
    [15, JUMP],
  ]),
  /** 跳重脚：收膝蓄力，整条腿横着蹬出去（飞踢），另一条腿折在身后 */
  j_hk: clip(19, false, [
    [0, JUMP],
    [4, { ...JUMP, torso: -95, thigh_R: -20, shin_R: 110, foot_R: -60, thigh_L: 60, shin_L: 90, foot_L: -140 }],
    [8, AIRKICK],
    [12, AIRKICK],
    [19, JUMP],
  ]),

  // ---------------- 剑技：握剑的是后手（左），剑沿手的方向伸出。举剑的那几帧把手往上 / 往后翻（hand_L），砍下来时由对准判定框的那一步把剑摆到位
  /** 下砍：蹲着把剑举过头顶（剑尖朝后上方），砍下来 */
  c_hp_sword: clip(33, false, [
    [0, CROUCH],
    [3, { ...CROUCH, torso: -62, upper_arm_L: 30, forearm_L: -70, hand_L: -40, upper_arm_R: 130, forearm_R: -120 }, 'out'],
    // 举到顶：身子往上拔一点，握剑的手往身后收（离镜头）
    [6, { ...CROUCH, torso: -70, neck: -8, upper_arm_L: 4, forearm_L: -30, hand_L: -60, upper_arm_R: 140, forearm_R: -120, rootX: -3, torso_len: 1.06, upper_arm_L_dep: -22 }, 'out'],
    [7, { ...CROUCH, torso: -70, neck: -8, upper_arm_L: 0, forearm_L: -34, hand_L: -62, upper_arm_R: 140, forearm_R: -120, rootX: -3, torso_len: 1.05, upper_arm_L_dep: -22 }],
    // 砍：一帧砸到底，身子压下去，手臂拉长
    [8, { ...SWORD_CHOP, torso: -38, rootX: 10, torso_len: 0.92, upper_arm_L_len: 1.1, forearm_L_len: 1.16 }],
    [10, SWORD_CHOP, 'out'],
    [11, SWORD_CHOP],
    [20, { ...CROUCH, torso: -50, upper_arm_L: 100, forearm_L: -60, hand_L: 30 }],
    [33, CROUCH],
  ]),
  /** 空中下劈：剑举过头顶，朝斜下方劈下去 */
  j_hp_sword: clip(19, false, [
    [0, JUMP],
    [4, { ...JUMP, torso: -90, neck: 0, upper_arm_L: 6, forearm_L: -40, hand_L: -70, upper_arm_R: 140, forearm_R: -130, torso_len: 1.06, upper_arm_L_dep: -20 }, 'out'],
    [6, { ...JUMP, torso: -92, neck: 2, upper_arm_L: 0, forearm_L: -44, hand_L: -72, upper_arm_R: 140, forearm_R: -130, torso_len: 1.05, upper_arm_L_dep: -20 }],
    [7, { ...SWORD_DIVE, torso: -48, torso_len: 0.93, upper_arm_L_len: 1.1, forearm_L_len: 1.16 }],
    [9, SWORD_DIVE, 'out'],
    [12, SWORD_DIVE],
    [19, JUMP],
  ]),
  /** 下扫：剑收到身侧（剑尖朝后），贴着地面扫到身前 */
  c_lp_sword: clip(18, false, [
    [0, CROUCH],
    // 剑收到身侧：手往身后带（离镜头），最后一帧才扫出来
    [3, { ...CROUCH, torso: -50, upper_arm_L: 156, forearm_L: -30, hand_L: 60, upper_arm_R: 130, forearm_R: -120, rootX: -2, upper_arm_L_dep: -28 }, 'out'],
    [4, { ...CROUCH, torso: -50, upper_arm_L: 158, forearm_L: -32, hand_L: 60, upper_arm_R: 130, forearm_R: -120, rootX: -2, upper_arm_L_dep: -28 }],
    [5, { ...SWORD_LOW, torso: -33, rootX: 8, upper_arm_L_len: 1.08, forearm_L_len: 1.15 }],
    [7, SWORD_LOW, 'out'],
    [18, CROUCH],
  ]),
  // ---------------- 铁舞的直踢和冲天踢
  /** 直踢：提膝，把脚平着蹬出去 */
  s_hp_waltz: clip(24, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -92, thigh_R: -38, shin_R: 115, foot_R: -60, ...legsBack(100, 5) }],
    [7, FRONTKICK],
    [10, FRONTKICK],
    [16, { ...GUARD, torso: -92, thigh_R: -30, shin_R: 105, foot_R: -60, ...legsBack(100, 5) }],
    [24, GUARD],
  ]),
  /** 冲天踢：从蹲姿起身，一条腿笔直踢过头顶 */
  c_hp_waltz: clip(26, false, [
    [0, CROUCH],
    [2, { ...CROUCH, torso: -66, thigh_R: -20, shin_R: 125, foot_R: -60, thigh_L: 105, shin_L: 30, foot_L: -135 }],
    [5, HIGHKICK],
    [9, HIGHKICK],
    [17, { ...GUARD, torso: -88, thigh_R: -10, shin_R: 100, foot_R: -60, ...legsBack(100, 6) }],
    [26, CROUCH],
  ]),
  // ---------------- 空手道
  /**
   * 后腿扫：蹲着把手往地上一撑，背过身去转一整圈（yaw 0 → -360，先把后背转给镜头），
   * 转回来的那一刻后腿贴着地面扫出去，人压得很低；扫完坐起来回到蹲姿
   */
  c_hk_karate: clip(35, false, [
    [0, { ...CROUCH, yaw: 0 }],
    [3, { ...SWEEP_COIL, yaw: -110 }],
    // 转到背对镜头：还是团着，上身开始往后倒，手往身后的地上放
    [6, { ...SWEEP_COIL, torso: -92, neck: 4, upper_arm_R: 195, forearm_R: -20, upper_arm_L: 216, forearm_L: -10, yaw: -250 }],
    // 快转回来了：手已经撑住，后腿提着膝盖收在身前，下一帧蹬直（腿一直折着，人才不会被顶高）
    [8, { ...REARSWEEP, thigh_L: -16, shin_L: 104, foot_L: -60, yaw: -332 }],
    [9, { ...REARSWEEP, yaw: -360 }],
    [12, { ...REARSWEEP, yaw: -360 }],
    // 收腿：先把膝盖折回来，手还撑着
    [18, { ...REARSWEEP, torso: -112, neck: 14, thigh_L: -8, shin_L: 122, foot_L: -70, yaw: -360 }],
    [27, { ...CROUCH, torso: -66, upper_arm_R: 150, forearm_R: -70, upper_arm_L: 170, forearm_L: -80, yaw: -360 }],
    [35, { ...CROUCH, yaw: -360 }],
  ]),
  /** 侧身飞踢：收膝，身子往后一倒，脚刀横着蹬出去 */
  j_hk_karate: clip(20, false, [
    [0, JUMP],
    [5, { ...JUMP, torso: -110, neck: 10, thigh_R: -25, shin_R: 120, foot_R: -70, thigh_L: 55, shin_L: 110, foot_L: -130 }],
    [9, FLYKICK],
    [13, FLYKICK],
    [20, JUMP],
  ]),
  /** 剑客 · 推掌：身子立起来，前手平推出去、掌心朝前（腕子往上翘），一直推着；后手收在腰边 */
  j_lp_sword: clip(21, false, [
    [0, JUMP],
    [2, { ...JUMP, torso: -86, neck: -8, upper_arm_R: 150, forearm_R: -110, hand_R: -40, upper_arm_L: 150, forearm_L: -140 }],
    [4, PUSHPALM],
    [17, { ...PUSHPALM, upper_arm_R: 78, rootX: 10 }],
    [21, JUMP],
  ]),
  // ---------------- 忍者的空中三招
  /** 下劈：手举过头顶，身子一缩，劈到正下方 */
  j_lp_ninja: clip(16, false, [
    [0, JUMP],
    [2, { ...JUMP, torso: -70, upper_arm_R: 30, forearm_R: -40, thigh_R: -30, shin_R: 130, thigh_L: -10, shin_L: 130 }],
    [3, AIRCHOP],
    [11, AIRCHOP],
    [16, JUMP],
  ]),
  /** 斜掌：收手、身子翻下来，斜着往下出掌 */
  j_hp_ninja: clip(19, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -30, neck: -30, upper_arm_R: 120, forearm_R: -140, upper_arm_L: 150, forearm_L: -150, thigh_R: 90, shin_R: 120, thigh_L: 110, shin_L: 120 }],
    [6, DIVEPALM],
    [13, DIVEPALM],
    [19, JUMP],
  ]),
  /** 拳击 · 扑爪：收手翻身，头朝下往斜下方扎下去，一直扎到落地（落地就切回落地动作） */
  j_hp_boxing: clip(56, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -20, neck: -30, upper_arm_R: 130, forearm_R: -140, upper_arm_L: 150, forearm_L: -150, thigh_R: 90, shin_R: 120, thigh_L: 110, shin_L: 120 }],
    [7, CLAWDIVE],
    [51, CLAWDIVE],
    [56, JUMP],
  ]),
  /** 飞膝：提膝撞出去，一直顶着 */
  j_hk_ninja: clip(21, false, [
    [0, JUMP],
    [2, { ...JUMP, torso: -78, thigh_R: 10, shin_R: 130, foot_R: -60, thigh_L: 90, shin_L: 100, foot_L: -140 }],
    [4, AIRKNEE],
    [15, AIRKNEE],
    [21, JUMP],
  ]),
  /** 忍者起跳的筋斗：抱成一团往前翻一整圈（骨盆转 360°，每段 120° 保证插值方向一致），翻完展开 */
  jump_flip: clip(30, false, [
    [0, { ...JUMP, pelvis: 0 }],
    [4, { ...FLIP_TUCK, pelvis: 0 }],
    [10, { ...FLIP_TUCK, pelvis: 120 }],
    [16, { ...FLIP_TUCK, pelvis: 240 }],
    [22, { ...FLIP_TUCK, pelvis: 360 }],
    [30, { ...JUMP, pelvis: 360 }],
  ]),
  /** 向后跳的筋斗：同一团身，往后翻（骨盆转 -360°） */
  /** 太极起跳：腿照常收起，双手保持跳重脚那样（近侧的手高举、远侧的手往后下方伸） */
  jump_taichi: clip(1, false, [[0, TAICHI_JUMP]]),
  jump_flip_back: clip(30, false, [
    [0, { ...JUMP, pelvis: 0 }],
    [4, { ...FLIP_TUCK, pelvis: 0 }],
    [10, { ...FLIP_TUCK, pelvis: -120 }],
    [16, { ...FLIP_TUCK, pelvis: -240 }],
    [22, { ...FLIP_TUCK, pelvis: -360 }],
    [30, { ...JUMP, pelvis: -360 }],
  ]),
  // ---------------- 重装的跳重脚
  /** 双腿蹬：两个膝盖一起收到胸前，再并拢蹬直，一直保持到快落地 */
  j_hk_heavy: clip(31, false, [
    [0, JUMP],
    [5, { ...JUMP, torso: -120, neck: 15, thigh_R: -45, shin_R: 125, foot_R: -80, thigh_L: -55, shin_L: 130, foot_L: -80 }],
    [9, AIRSTOMP],
    [26, AIRSTOMP],
    [31, JUMP],
  ]),
  // ---------------- 铁舞的空中三招
  /**
   * 翻身双踢：往前翻一整圈（骨盆转 360°，每段不超过 120° 保证方向一致）。翻到倒立时腿已经朝上蹬直（开始有判定），
   * 腿跟着身子转到正前方、再到斜下方，然后一直保持到落地
   */
  j_hk_waltz: clip(56, false, [
    [0, { ...JUMP, pelvis: 0 }],
    [2, { ...STOMP_TUCK, pelvis: 80 }],
    [4, { ...STOMP_UP, pelvis: 180 }],
    [6, { ...STOMP_FRONT, pelvis: 270 }],
    [8, { ...TWINSTOMP, pelvis: 360 }],
    [51, { ...TWINSTOMP, pelvis: 360 }],
    [56, { ...JUMP, pelvis: 360 }],
  ]),
  /** 回天掌：收手、身子翻下来斜着出掌，再整个身子往上扬 */
  j_hp_waltz: clip(21, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -30, neck: -30, upper_arm_R: 120, forearm_R: -140, upper_arm_L: 150, forearm_L: -150, thigh_R: 90, shin_R: 120, thigh_L: 110, shin_L: 120 }],
    [6, risePalm(0)],
    [9, risePalm(0)],
    [12, risePalm(24)],
    [15, risePalm(45)],
    [21, JUMP],
  ]),
  /** 二连踢：前腿踢一下收回来，后腿再踢一下 */
  j_lk_waltz: clip(16, false, [
    [0, JUMP],
    [3, TWINKICK_R],
    [6, TWINKICK_R],
    [8, TWINKICK_L],
    [11, TWINKICK_L],
    [16, JUMP],
  ]),

  // ---------------- 连携小技
  /** 顶肘：踏半步，折着的前臂用肘尖顶出去 */
  cmd_elbow: clip(21, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -84, upper_arm_R: 170, forearm_R: -150, rootX: 2 }],
    [5, ELBOW],
    [8, ELBOW],
    [21, GUARD],
  ]),
  /** 垫步踢：后脚垫一步跟上，前脚平着蹬出去 */
  cmd_stepkick: clip(27, false, [
    [0, GUARD],
    [4, { ...GUARD, torso: -80, thigh_R: 20, shin_R: 95, foot_R: -60, ...legsBack(100, 20), rootX: 4, rootY: -6 }],
    [8, STEPKICK],
    [11, STEPKICK],
    [18, { ...GUARD, torso: -90, thigh_R: 15, shin_R: 85, foot_R: -60, ...legsBack(102, 10), rootX: 6 }],
    [27, GUARD],
  ]),
  /** 崩掌：后手拉到腰后，蹬地整个人送出去，掌根打在胸口 */
  cmd_palm: clip(31, false, [
    [0, GUARD],
    [6, { ...GUARD, torso: -92, upper_arm_L: 190, forearm_L: -120, upper_arm_R: 120, forearm_R: -100, ...legs(60, 40, 108, 15), rootX: -4 }],
    [10, PALM],
    [13, PALM],
    [20, { ...GUARD, torso: -70, neck: -10, upper_arm_L: 100, forearm_L: -60, ...legs(45, 50, 120, 8), rootX: 10 }],
    [31, GUARD],
  ]),

  // ---------------- 各站姿的轻拳 / 轻脚（帧号照着 s_lp 4/3/7、s_lk 5/3/10 写）
  /** 拳击 · 刺拳：前手直直弹出去马上收回，后手一直贴着下巴，肩膀送一下 */
  s_lp_jab: clip(13, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -80, upper_arm_R: 110, forearm_R: -60, rootX: 2 }],
    [3, JAB],
    [5, JAB],
    [8, { ...GUARD, torso: -82, upper_arm_R: 120, forearm_R: -90, rootX: 2 }],
    [13, GUARD],
  ]),
  /** 拳击 · 蹬腿：拳手不怎么踢，架子不动，前脚短促地往前一蹬 */
  s_lk_push: clip(17, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -86, thigh_R: 25, shin_R: 85, foot_R: -70, ...legsBack(104, 10) }],
    [4, PUSHKICK],
    [6, PUSHKICK],
    [10, { ...GUARD, torso: -86, thigh_R: 30, shin_R: 70, foot_R: -70, ...legsBack(104, 10) }],
    [17, GUARD],
  ]),
  /** 剑客 · 突刺：弓步往前一送，前手像握着短刃一样平刺 */
  s_lp_thrust: clip(13, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -74, upper_arm_R: 140, forearm_R: -90, ...legs(55, 40, 114, 10) }],
    [3, THRUSTP],
    [5, THRUSTP],
    [13, GUARD],
  ]),
  /** 剑客 · 踏足踢：重心压在后腿，前脚贴着地面滑出去踢小腿 */
  s_lk_slide: clip(17, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -92, thigh_R: 55, shin_R: 40, foot_R: -80, ...legsBack(112, 25) }],
    [4, SLIDEKICK],
    [6, SLIDEKICK],
    [10, { ...GUARD, torso: -90, thigh_R: 50, shin_R: 45, foot_R: -85, ...legsBack(110, 20) }],
    [17, GUARD],
  ]),
  /** 忍者 · 手刀：手从身后甩上来，反手横着切出去 */
  s_lp_chop: clip(13, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -84, upper_arm_R: 200, forearm_R: -100, hand_R: 20 }],
    [3, CHOP],
    [5, { ...CHOP, upper_arm_R: 84, hand_R: -25 }],
    [13, GUARD],
  ]),
  /** 重装 · 砸拳：前臂举起来像锤子一样往下砸，整个上身压过去 */
  s_lp_hammer: clip(13, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -88, upper_arm_R: 30, forearm_R: -80, rootX: 0 }],
    [3, HAMMER],
    [5, { ...HAMMER, torso: -66, upper_arm_R: 96 }],
    [13, GUARD],
  ]),
  /** 重装 · 踩踏踢：腿抬得不高，直挺挺地往前下方踩出去，上身几乎不动 */
  s_lk_stamp: clip(17, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -82, thigh_R: 10, shin_R: 100, foot_R: -80, ...legsBack(112, 8) }],
    [4, STAMP],
    [6, STAMP],
    [10, { ...GUARD, torso: -80, thigh_R: 40, shin_R: 60, foot_R: -90, ...legsBack(112, 8), rootX: 4 }],
    [17, GUARD],
  ]),
  /** 铁舞 · 探掌：本来就探在前面的手掌往前一推，手腕立起来 */
  s_lp_palm: clip(13, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -80, upper_arm_R: 125, forearm_R: -95, hand_R: -40 }],
    [3, OPENPALM],
    [5, OPENPALM],
    [13, GUARD],
  ]),
  /** 铁舞 · 滑踢：上身往后一仰，支撑脚滑着，前脚弹出去马上收回 */
  s_lk_flick: clip(17, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -100, thigh_R: 20, shin_R: 100, foot_R: -50, ...legsBack(108, 18), rootX: 2 }],
    [4, FLICK],
    [6, FLICK],
    [9, { ...GUARD, torso: -100, thigh_R: 20, shin_R: 100, foot_R: -50, ...legsBack(108, 18), rootX: 4 }],
    [17, GUARD],
  ]),

  // ---------------- 太极的站立普通技和下重脚（BOSS 大师马）。手臂一律直接取值（override ARMS），首尾淡回站姿
  /** 太极 · 探掌：前手往里画个小圈，再立掌往前推，后手收回胸前（判定帧 4~6） */
  s_lp_taichi: clip(15, false, [
    [0, { ...GUARD, ...TAICHI_ARMS }],
    [2, { ...GUARD, torso: -90, upper_arm_R: 132, forearm_R: -74, hand_R: -40, upper_arm_L: 140, forearm_L: -80, hand_L: -24, yaw: 8 }],
    [4, { ...GUARD, torso: -84, upper_arm_R: 90, forearm_R: -6, hand_R: -55, upper_arm_L: 150, forearm_L: -112, hand_L: -30, rootX: 4, yaw: -8 }],
    [6, { ...GUARD, torso: -84, upper_arm_R: 90, forearm_R: -6, hand_R: -55, upper_arm_L: 150, forearm_L: -112, hand_L: -30, rootX: 4, yaw: -8 }],
    [15, { ...GUARD, ...TAICHI_ARMS }],
  ]),
  /** 太极 · 双按掌：坐身、双手收到胸前掌心朝前，跟上半步双掌一起按出去（判定帧 9~12） */
  s_hp_taichi: clip(29, false, [
    [0, { ...GUARD, ...TAICHI_ARMS }],
    [5, tcOld({
      ...GUARD, torso: -94, neck: -2, upper_arm_R: 150, forearm_R: -122, hand_R: -45, upper_arm_L: 158, forearm_L: -126, hand_L: -45,
      ...legs(66, 40, 118, 24), rootX: -4, rootY: 3, yaw: 10,
    })],
    [9, tcOld({
      ...GUARD, torso: -78, neck: -10, upper_arm_R: 98, forearm_R: -14, hand_R: -62, upper_arm_L: 104, forearm_L: -18, hand_L: -62,
      ...legs(40, 40, 128, 4), rootX: 8, yaw: -10,
    })],
    [12, tcOld({
      ...GUARD, torso: -78, neck: -10, upper_arm_R: 98, forearm_R: -14, hand_R: -62, upper_arm_L: 104, forearm_L: -18, hand_L: -62,
      ...legs(40, 40, 128, 4), rootX: 8, yaw: -10,
    })],
    [20, tcOld({ ...GUARD, torso: -84, upper_arm_R: 110, forearm_R: -40, hand_R: -40, upper_arm_L: 125, forearm_L: -60, hand_L: -30, ...legs(48, 34, 122, 10), rootX: 4 })],
    [29, { ...GUARD, ...TAICHI_ARMS }],
  ]),
  /** 太极 · 金鸡独立：前膝提到腰上顶出去，前手护到脸边，后手往下按在胯旁（判定帧 4~6） */
  s_lk_taichi: clip(18, false, [
    [0, { ...GUARD, ...TAICHI_ARMS }],
    [2, tcOld({ ...GUARD, torso: -90, thigh_R: 10, shin_R: 90, foot_R: -60, ...legsBack(96, 4), upper_arm_R: 140, forearm_R: -100, hand_R: -20, upper_arm_L: 160, forearm_L: -40, hand_L: -50 })],
    [4, tcOld({ ...GUARD, torso: -94, neck: -4, thigh_R: -32, shin_R: 122, foot_R: -40, ...legsBack(94, 2), upper_arm_R: 150, forearm_R: -132, hand_R: -10, upper_arm_L: 178, forearm_L: -12, hand_L: -80, rootX: 3 })],
    [6, tcOld({ ...GUARD, torso: -94, neck: -4, thigh_R: -32, shin_R: 122, foot_R: -40, ...legsBack(94, 2), upper_arm_R: 150, forearm_R: -132, hand_R: -10, upper_arm_L: 178, forearm_L: -12, hand_L: -80, rootX: 3 })],
    [10, tcOld({ ...GUARD, torso: -90, thigh_R: 20, shin_R: 80, foot_R: -70, ...legsBack(100, 6), upper_arm_R: 130, forearm_R: -80, hand_R: -20, upper_arm_L: 160, forearm_L: -50, hand_L: -40 })],
    [18, { ...GUARD, ...TAICHI_ARMS }],
  ]),
  /** 太极 · 白鹤分脚：双手在胸前十字交叉、提膝，再双手一前一后分开、前脚蹬出去（判定帧 10~13） */
  s_hk_taichi: clip(32, false, [
    [0, { ...GUARD, ...TAICHI_ARMS }],
    [5, tcOld({
      ...GUARD, torso: -90, neck: -4, upper_arm_R: 122, forearm_R: -118, hand_R: -20, upper_arm_L: 116, forearm_L: -126, hand_L: -20,
      thigh_R: -40, shin_R: 120, foot_R: -60, ...legsBack(94, 4),
    })],
    [10, tcOld({
      ...GUARD, torso: -98, neck: 4, upper_arm_R: 66, forearm_R: -10, hand_R: -50, upper_arm_L: 290, forearm_L: 8, hand_L: -40,
      thigh_R: -12, shin_R: 4, foot_R: -82, ...legsBack(96, 2), rootX: 2,
    })],
    [13, tcOld({
      ...GUARD, torso: -98, neck: 4, upper_arm_R: 66, forearm_R: -10, hand_R: -50, upper_arm_L: 290, forearm_L: 8, hand_L: -40,
      thigh_R: -12, shin_R: 4, foot_R: -82, ...legsBack(96, 2), rootX: 2,
    })],
    [20, tcOld({
      ...GUARD, torso: -92, upper_arm_R: 80, forearm_R: -30, hand_R: -40, upper_arm_L: 250, forearm_L: 0, hand_L: -30,
      thigh_R: -30, shin_R: 112, foot_R: -60, ...legsBack(98, 6),
    })],
    [32, { ...GUARD, ...TAICHI_ARMS }],
  ]),
  /** 太极 · 托天掌：从蹲姿往上站，前手掌心朝前上方斜着推出去（45°），后手收在胸前（判定帧 6~10） */
  c_hp_taichi: clip(29, false, [
    [0, { ...CROUCH, ...TAICHI_ARMS }],
    [3, { ...CROUCH, torso: -66, neck: -14, upper_arm_R: 140, forearm_R: -110, hand_R: -50, upper_arm_L: 140, forearm_L: -100, hand_L: -20 }],
    [6, TAICHI_LIFT],
    [10, { ...TAICHI_LIFT, rootY: -6 }],
    [20, { ...CROUCH, torso: -70, upper_arm_R: 110, forearm_R: -50, hand_R: -30, upper_arm_L: 135, forearm_L: -90, hand_L: -10 }],
    [29, { ...CROUCH, ...TAICHI_ARMS }],
  ]),
  /** 太极 · 腾空蹬脚：照 pose 编辑器给的关键帧——远侧的腿朝前蹬直、近侧的腿收在身下，近手高举、远手往后伸（判定帧 8~15） */
  j_hk_taichi: clip(22, false, [
    [0, TAICHI_JUMP],
    [4, { ...TAICHI_JHK, torso: -78, neck: 14, head: -14, thigh_L: -30, shin_L: 110, foot_L: -60, thigh_R: -20, shin_R: 140 }],
    [8, TAICHI_JHK],
    [15, TAICHI_JHK],
    [22, TAICHI_JUMP],
  ]),
  /** 接化发：沉成半蹲，前手在身前慢慢画圈（第 1~60 帧吸收），收到胸前，双掌往前推出白色气浪，再站起来 */
  sp_jiehuafa: clip(96, false, [
    [0, tk(GUARD)],
    [15, tk({ ...GUARD, ...HALF_SQUAT, upper_arm_R: 105, forearm_R: -70, hand_R: -30, upper_arm_L: 165, forearm_L: -125 })],
    [30, tk({ ...GUARD, ...HALF_SQUAT, upper_arm_R: 140, forearm_R: -50, hand_R: -40, upper_arm_L: 140, forearm_L: -150 })],
    [45, tk({ ...GUARD, ...HALF_SQUAT, upper_arm_R: 168, forearm_R: -105, hand_R: -10, upper_arm_L: 125, forearm_L: -105 })],
    [58, tk({ ...GUARD, ...HALF_SQUAT, torso: -84, upper_arm_R: 125, forearm_R: -120, hand_R: -20, upper_arm_L: 158, forearm_L: -130 })],
    [62, tk({ ...GUARD, ...HALF_SQUAT, torso: -90, upper_arm_R: 165, forearm_R: -160, hand_R: -40, upper_arm_L: 170, forearm_L: -160, hand_L: -40 })],
    [66, tk({ ...GUARD, ...HALF_SQUAT, torso: -76, upper_arm_R: 122, forearm_R: -10, hand_R: -90, upper_arm_L: 130, forearm_L: -10, hand_L: -90, rootX: 6 })],
    [76, tk({ ...GUARD, ...HALF_SQUAT, torso: -76, upper_arm_R: 122, forearm_R: -10, hand_R: -90, upper_arm_L: 130, forearm_L: -10, hand_L: -90, rootX: 6 })],
    [96, tk(GUARD)],
  ]),
  /** 五鞭：张开双臂旋身往前转一整圈（0~22 帧，往前两个身位），转回正面打出单鞭（判定 23~27） */
  sp_wubian: clip(50, false, [
    [0, tk(GUARD)],
    [3, tk({ ...GUARD, torso: -92, upper_arm_R: 60, forearm_R: -10, upper_arm_L: 210, forearm_L: -20, rootY: 4 })],
    [8, tk({ ...GUARD, torso: -88, upper_arm_R: 40, forearm_R: -6, upper_arm_L: 220, forearm_L: -8, yaw: 110 })],
    [14, tk({ ...GUARD, torso: -88, upper_arm_R: 40, forearm_R: -6, upper_arm_L: 220, forearm_L: -8, yaw: 220 })],
    [19, tk({ ...GUARD, torso: -88, upper_arm_R: 40, forearm_R: -6, upper_arm_L: 220, forearm_L: -8, yaw: 320, rootY: 3 })],
    [23, { ...WHIP_PUSH, yaw: 360 }],
    [28, { ...WHIP_PUSH, yaw: 360 }],
    [50, { ...tk(GUARD), yaw: 360 }],
  ]),
  /**
   * 通臂劈（pose 编辑器给的起手、收招两个关键帧，直接取值）：沉身蹲下（第 4 帧），前手伸直往下、往后、
   * 过头顶抡一整圈（upper_arm_L 88 → 445，就是 85 + 360），从头顶劈到身前（第 7~14 帧，判定生效）；
   * 后手同时往下、往后甩开（126 → 208，就是 -152）。落成收招的弓步，再回架势。
   * 角度是线性插值、不取最短路径：转完以后的关键帧都要带着 +360 的值，否则会倒着转回去
   */
  sp_tongbi: clip(39, false, [
    [0, TAICHI_GUARD],
    [4, TONGBI_LOAD],
    [5, { ...TONGBI_LOAD, upper_arm_L: 180, forearm_L: -10, upper_arm_R: 150 }],
    [7, { ...TONGBI_LOAD, torso: -80, upper_arm_L: 300, forearm_L: -8, upper_arm_R: 175, forearm_R: -150, thigh_R: 24, shin_R: 70, foot_R: -95, thigh_L: 108, shin_L: 48, foot_L: -155 }],
    [9, { ...TONGBI_CUT, torso: -74, neck: -12, upper_arm_L: 350, forearm_L: -6, upper_arm_R: 195, forearm_R: -146 }],
    [11, { ...TONGBI_CUT, torso: -66, neck: -18, upper_arm_L: 395, forearm_L: -6, upper_arm_R: 204 }],
    [14, { ...TONGBI_CUT, upper_arm_L: 430 }],
    [18, TONGBI_CUT],
    [30, TONGBI_CUT],
    [38, { ...TAICHI_GUARD, upper_arm_L: TAICHI_GUARD.upper_arm_L + 360 }],
  ]),
  /** 雷附：沉成半蹲、双手收到胸前聚气（0~6），站起来双手往上一托（第 13 帧冒电光），托着停一下再收回架势 */
  su_leifu: clip(32, false, [
    [0, tk(GUARD)],
    [6, tk({ ...GUARD, ...HALF_SQUAT, torso: -92, neck: 4, upper_arm_R: 150, forearm_R: -150, hand_R: -20, upper_arm_L: 155, forearm_L: -150, hand_L: -20 })],
    [13, tk({ ...GUARD, torso: -86, neck: -10, head: -16, upper_arm_R: 245, forearm_R: -25, hand_R: -60, upper_arm_L: 240, forearm_L: -25, hand_L: -60, rootY: -2 })],
    [21, tk({ ...GUARD, torso: -86, neck: -10, head: -16, upper_arm_R: 242, forearm_R: -30, hand_R: -60, upper_arm_L: 238, forearm_L: -30, hand_L: -60, rootY: -2 })],
    [32, tk(GUARD)],
  ]),
  /** 四鞭：转身蓄力——沉身拧腰，背朝对手（yaw 150），远侧的手裹到胸前、近侧的手举到身后（停在第 8 帧蓄，最多 30 帧）；
   *  松手时一边往前跨一大步一边转回来（150 → 360，背对镜头那一面转过去），转正的一刻甩出单鞭（判定 15~18），
   *  鞭打出去以后身子还往前多拧一点再回正，收招时手慢慢放下，不是一下子僵回架势 */
  sp_sibian: clip(32, false, [
    [0, tk(GUARD)],
    [4, tk({ ...GUARD, torso: -90, upper_arm_R: 190, forearm_R: -60, upper_arm_L: 175, forearm_L: -145, hand_L: -20, thigh_R: 70, shin_R: 50, foot_R: -130, thigh_L: 110, shin_L: 40, foot_L: -160, rootY: 4, yaw: 70 })],
    [8, tk({ ...GUARD, torso: -98, neck: -6, upper_arm_R: 210, forearm_R: -35, upper_arm_L: 190, forearm_L: -160, hand_L: -35, thigh_R: 50, shin_R: 70, foot_R: -120, thigh_L: 122, shin_L: 50, foot_L: -172, rootY: 10, yaw: 150 })],
    [11, tk({ ...GUARD, torso: -92, neck: -4, upper_arm_R: 160, forearm_R: -80, upper_arm_L: 200, forearm_L: -120, hand_L: -30, thigh_R: 100, shin_R: 40, foot_R: -150, thigh_L: 70, shin_L: 50, foot_L: -100, rootY: 2, yaw: 270 })],
    [14, WHIP_PUSH_TURNED],
    [18, WHIP_PUSH_TURNED],
    [22, { ...WHIP_PUSH_TURNED, torso: WHIP_PUSH_TURNED.torso - 4, forearm_L: WHIP_PUSH_TURNED.forearm_L - 15, yaw: 372 }],
    [27, { ...tk({ ...GUARD, torso: -86, upper_arm_L: 150, forearm_L: -120 }), yaw: 364 }],
    [32, { ...tk(GUARD), yaw: 360 }],
  ]),
  /** 三鞭：往前小跳，远侧的手举过头顶，落下来单手下劈（判定 13~16） */
  sp_sanbian: clip(40, false, [
    [0, tk(GUARD)],
    [3, tk({ ...GUARD, torso: -84, thigh_R: 50, shin_R: 70, foot_R: -120, thigh_L: 122, shin_L: 50, foot_L: -172, rootY: 8 })],
    [8, tk({ ...GUARD, torso: -98, upper_arm_R: 110, forearm_R: -70, upper_arm_L: 245, forearm_L: -30, hand_L: -20, thigh_R: 20, shin_R: 100, foot_R: -110, thigh_L: 90, shin_L: 80, foot_L: -160, rootY: -18 })],
    [13, tk({ ...GUARD, torso: -68, neck: -10, upper_arm_R: 160, forearm_R: -120, upper_arm_L: 112, forearm_L: 0, hand_L: 25, rootY: 2, rootX: 4 })],
    [17, tk({ ...GUARD, torso: -68, neck: -10, upper_arm_R: 160, forearm_R: -120, upper_arm_L: 112, forearm_L: 0, hand_L: 25, rootY: 2, rootX: 4 })],
    [40, tk(GUARD)],
  ]),
  /** 连鞭（太极站重拳）：远侧的手往后一拉，甩出去先打上段（判定 7~9）、再往下甩打中段（判定 13~15） */
  s_hp_lianbian: clip(44, false, [
    [0, tk(GUARD)],
    [4, tk({ ...GUARD, torso: -90, upper_arm_R: 110, forearm_R: -60, upper_arm_L: 195, forearm_L: -110 })],
    [7, WHIP_HIGH],
    [10, WHIP_HIGH],
    [13, WHIP_MID],
    [16, WHIP_MID],
    [44, tk(GUARD)],
  ]),
  /** 太极 · 仆步下势：后腿蹲到底，前腿贴着地面伸直铲出去，前手顺着前腿探出，后手勾在身后（判定帧 9~12） */
  c_hk_taichi: clip(34, false, [
    [0, { ...CROUCH, ...TAICHI_ARMS }],
    [5, {
      ...CROUCH, torso: -60, neck: -20, upper_arm_R: 100, forearm_R: -30, hand_R: -30, upper_arm_L: 220, forearm_L: 4, hand_L: 60,
      thigh_R: 45, shin_R: 20, foot_R: -95, thigh_L: 60, shin_L: 110, foot_L: -170,
    }],
    [9, TAICHI_CREEP],
    [12, TAICHI_CREEP],
    [24, {
      ...CROUCH, torso: -58, neck: -18, upper_arm_R: 100, forearm_R: -40, hand_R: -30, upper_arm_L: 200, forearm_L: 0, hand_L: 40,
      thigh_R: 30, shin_R: 50, foot_R: -90, thigh_L: 80, shin_L: 90, foot_L: -170,
    }],
    [34, { ...CROUCH, ...TAICHI_ARMS }],
  ]),

  // ---------------- 特殊技 / 必杀技
  /**
   * 摆锤：上身前倾、拳头甩到身后（第 7 帧）→ 像钟摆一样从身体下面荡过来（第 11 帧最低）→
   * 第 13 帧从身前往上锤出去，人跟着挺起来（判定帧 13~16）→ 拳举过头顶，慢慢收回
   */
  cmd_overhead: clip(39, false, [
    [0, GUARD],
    [7, {
      ...GUARD, torso: -64, neck: -18, upper_arm_R: 205, forearm_R: -10, hand_R: 0, upper_arm_L: 120, forearm_L: -110,
      ...legs(50, 60, 130, 30), rootY: 6,
    }],
    [11, {
      ...GUARD, torso: -70, neck: -14, upper_arm_R: 150, forearm_R: -6, hand_R: 0, upper_arm_L: 140, forearm_L: -120,
      ...legs(45, 55, 128, 25), rootX: 4, rootY: 4,
    }],
    [13, {
      ...GUARD, torso: -92, neck: 2, upper_arm_R: 40, forearm_R: -24, hand_R: -10, upper_arm_L: 160, forearm_L: -120,
      ...legs(30, 25, 140, 10), rootX: 8, rootY: -6,
    }],
    [16, {
      ...GUARD, torso: -96, neck: 6, upper_arm_R: 20, forearm_R: -30, hand_R: -10, upper_arm_L: 165, forearm_L: -120,
      ...legs(30, 25, 140, 10), rootX: 8, rootY: -6,
    }],
    [24, { ...GUARD, torso: -98, neck: 8, upper_arm_R: -10, forearm_R: -30, upper_arm_L: 160, forearm_L: -120, ...legs(35, 30, 135, 15), rootX: 6 }],
    [39, GUARD],
  ]),
  /** 忍者 · 突掌：后手收到腰间蓄一下，往前蹿一步拧身，后手立掌直直推出去，前手拉回胸前（判定帧 6~8） */
  s_hp_palm: clip(22, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -88, neck: -8, upper_arm_R: 120, forearm_R: -110, hand_R: -20, upper_arm_L: 175, forearm_L: -120, hand_L: -30, ...legs(52, 45, 114, 10), rootX: -4, yaw: 12 }],
    [6, { ...GUARD, torso: -64, neck: -20, upper_arm_R: 150, forearm_R: -140, hand_R: -10, upper_arm_L: 80, forearm_L: -44, hand_L: 0, ...legs(36, 48, 124, 4), rootX: 3, yaw: -12 }],
    [9, { ...GUARD, torso: -66, neck: -20, upper_arm_R: 150, forearm_R: -140, hand_R: -10, upper_arm_L: 82, forearm_L: -46, hand_L: 0, ...legs(38, 48, 122, 5), rootX: 3, yaw: -10 }],
    [22, GUARD],
  ]),
  /** 忍者 · 回旋踢：拧身转一整圈，转回正面时后仰、前脚高高扫到头的高度（转完之前不出判定；判定帧 7~10） */
  s_hk_whirl: clip(25, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -86, upper_arm_R: 120, forearm_R: -100, upper_arm_L: 200, forearm_L: -60, thigh_R: 40, shin_R: 100, foot_R: -60, ...legsBack(98, 10), yaw: 150 }],
    [6, { ...GUARD, torso: -100, neck: 6, upper_arm_R: 150, forearm_R: -60, upper_arm_L: 215, forearm_L: -30, thigh_R: -5, shin_R: 70, foot_R: -40, ...legsBack(100, 8), yaw: 330 }],
    [7, { ...GUARD, torso: -112, neck: 12, upper_arm_R: 160, forearm_R: -40, upper_arm_L: 225, forearm_L: -20, thigh_R: -38, shin_R: 6, foot_R: -10, ...legsBack(100, 6), rootX: 2, yaw: 360 }],
    [10, { ...GUARD, torso: -112, neck: 12, upper_arm_R: 160, forearm_R: -40, upper_arm_L: 225, forearm_L: -20, thigh_R: -34, shin_R: 10, foot_R: -10, ...legsBack(100, 6), rootX: 2, yaw: 360 }],
    [15, { ...GUARD, torso: -92, thigh_R: 40, shin_R: 95, foot_R: -60, ...legsBack(104, 10), yaw: 360 }],
    [25, { ...GUARD, yaw: 360 }],
  ]),
  /** 风魔手里剑：两手轮流甩，一共五枚（第 9、14、19、24、29 帧出手），最后一枚整个人拧过去用力甩 */
  su_shuriken: clip(42, false, [
    [0, GUARD],
    [6, { ...GUARD, torso: -96, upper_arm_R: 215, forearm_R: -75, hand_R: -40, upper_arm_L: 200, forearm_L: -80, yaw: 12, rootX: -3 }],
    [9, { ...GUARD, torso: -74, upper_arm_R: 75, forearm_R: -5, hand_R: -20, upper_arm_L: 210, forearm_L: -80, yaw: -8, rootX: 4 }],
    [11, { ...GUARD, torso: -80, upper_arm_R: 120, forearm_R: -60, upper_arm_L: 215, forearm_L: -75, yaw: 4, rootX: 3 }],
    [14, { ...GUARD, torso: -74, upper_arm_R: 150, forearm_R: -90, upper_arm_L: 85, forearm_L: -5, hand_L: -20, yaw: -12, rootX: 5 }],
    [16, { ...GUARD, torso: -82, upper_arm_R: 215, forearm_R: -75, upper_arm_L: 140, forearm_L: -70, yaw: 6, rootX: 4 }],
    [19, { ...GUARD, torso: -74, upper_arm_R: 75, forearm_R: -5, hand_R: -20, upper_arm_L: 200, forearm_L: -80, yaw: -8, rootX: 5 }],
    [21, { ...GUARD, torso: -80, upper_arm_R: 120, forearm_R: -60, upper_arm_L: 215, forearm_L: -75, yaw: 4, rootX: 4 }],
    [24, { ...GUARD, torso: -74, upper_arm_R: 150, forearm_R: -90, upper_arm_L: 85, forearm_L: -5, hand_L: -20, yaw: -12, rootX: 6 }],
    [27, { ...GUARD, torso: -100, upper_arm_R: 225, forearm_R: -70, hand_R: -40, upper_arm_L: 140, forearm_L: -70, yaw: 20, rootX: 2 }],
    [29, { ...GUARD, torso: -66, upper_arm_R: 65, forearm_R: 0, hand_R: -20, upper_arm_L: 190, forearm_L: -110, ...legs(34, 48, 126, 4), yaw: -16, rootX: 10 }],
    [34, { ...GUARD, torso: -68, upper_arm_R: 70, forearm_R: -5, hand_R: -20, upper_arm_L: 190, forearm_L: -110, ...legs(36, 48, 124, 5), yaw: -12, rootX: 9 }],
    [42, GUARD],
  ]),
  /**
   * 背刺（空中）：一出手朝向就反过来了，所以从背对着（yaw 180）开始，边转回来边把手抡过头顶，
   * 转正（yaw 360）的那一帧锤下去，一直压着到判定结束（判定帧 5~10）
   */
  sp_backstab: clip(19, false, [
    [0, { ...JUMP, yaw: 180 }],
    [2, { ...JUMP, torso: -98, neck: 5, upper_arm_R: -10, forearm_R: -30, hand_R: 0, upper_arm_L: 150, forearm_L: -120, thigh_R: -30, shin_R: 130, yaw: 360 }],
    [3, { ...JUMP, torso: -90, neck: 0, upper_arm_R: 30, forearm_R: -20, hand_R: 0, upper_arm_L: 160, forearm_L: -125, thigh_R: -10, shin_R: 125, yaw: 360 }],
    [5, { ...JUMP, torso: -58, neck: -20, upper_arm_R: 112, forearm_R: -4, hand_R: 10, upper_arm_L: 170, forearm_L: -130, thigh_R: 10, shin_R: 120, thigh_L: 50, shin_L: 110, yaw: 360 }],
    [10, { ...JUMP, torso: -60, neck: -20, upper_arm_R: 114, forearm_R: -6, hand_R: 10, upper_arm_L: 170, forearm_L: -130, thigh_R: 10, shin_R: 120, thigh_L: 50, shin_L: 110, yaw: 360 }],
    [19, { ...JUMP, yaw: 360 }],
  ]),
  /** 回身踢（空中）：身子往前一伏，后腿往身后斜下方蹬直（骡子踢），两手往前撑着平衡（判定帧 5~12） */
  sp_backkick: clip(21, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -62, neck: 10, upper_arm_R: 80, forearm_R: -60, upper_arm_L: 90, forearm_L: -70, thigh_R: 40, shin_R: 120, foot_R: -100, thigh_L: 120, shin_L: 130, foot_L: -60 }],
    [5, { ...JUMP, torso: -52, neck: 34, head: 12, upper_arm_R: 60, forearm_R: -50, upper_arm_L: 75, forearm_L: -60, thigh_R: 55, shin_R: 105, foot_R: -110, thigh_L: 134, shin_L: 0, foot_L: 70 }],
    [13, { ...JUMP, torso: -55, neck: 32, head: 12, upper_arm_R: 62, forearm_R: -52, upper_arm_L: 78, forearm_L: -62, thigh_R: 55, shin_R: 105, foot_R: -110, thigh_L: 132, shin_L: 4, foot_L: 68 }],
    [21, JUMP],
  ]),
  /**
   * 穿影投：前手往前一探扣住（第 3 帧起，定住的时候一直扣着），松手后压低身子贴地滑过对手身边（滑步姿势），最后站起来。
   * 片段长度 = 招式总帧数 37
   */
  su_phase: clip(37, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -66, neck: -18, upper_arm_R: 82, forearm_R: -18, hand_R: 10, upper_arm_L: 150, forearm_L: -110, ...legs(36, 48, 124, 6), rootX: 10 }],
    [8, { ...GUARD, torso: -70, neck: -16, upper_arm_R: 100, forearm_R: -60, hand_R: 10, upper_arm_L: 150, forearm_L: -110, ...legs(40, 48, 122, 6), rootX: 6 }],
    [12, { ...GLIDE, rootX: 0 }],
    [26, { ...GLIDE, torso: -40, rootX: 0 }],
    [37, GUARD],
  ]),
  /** 手里剑：后手抬到耳边，拧身甩出去，手停在前面（判定帧 7 出手） */
  // ---- 枪斗术的枪技：整身直接取值（和站姿无关），多用转身（yaw）、伸缩（_len）、纵深（_dep） ----
  /** 连射：拔枪 → 身子转开、单手平举，每发打完手腕往上跳一下（第 11、17、23 帧出弹） */
  sp_gun_burst: clip(42, false, [
    [0, GUARD],
    [4, GUN_DRAW, 'out'],
    [9, GUN_LEVEL, 'in'],
    [11, GUN_LEVEL], [13, GUN_KICK], [15, GUN_LEVEL], [17, GUN_LEVEL], [19, GUN_KICK], [21, GUN_LEVEL], [23, GUN_LEVEL], [25, GUN_KICK], [28, GUN_LEVEL],
    [34, GUN_DRAW],
    [42, GUARD],
  ]),
  /** 重狙（不蓄力）：单膝蹲下、长狙斜向上打（第 13 帧开火），后坐把上身顶起来、手臂缩回去 */
  sp_gun_snipe: clip(48, false, snipeKeys(SNIPE_UP)),
  /** 重狙（蓄满）：枪口压平。蓄了一部分的是这两套按比例混出来的 sp_gun_snipe_c1 ~ c12 */
  sp_gun_snipe_flat: clip(48, false, snipeKeys(SNIPE_FLAT)),
  /** 甩弹匣：第 6 帧弹匣脱手，之后掏新弹匣装上 */
  sp_gun_mag: clip(47, false, [
    [0, GUARD],
    [3, MAG_GRAB, 'out'],
    [6, MAG_THROW, 'in'],
    [10, { ...MAG_THROW, upper_arm_L: 78, torso: -66 }, 'out'],
    [18, MAG_REACH],
    [27, MAG_LOAD, 'out'],
    [29, { ...MAG_LOAD, forearm_L: -92, hand_L: 0 }],
    [31, { ...MAG_LOAD, forearm_L: -112, rootY: 1, forearm_R: -92 }, 'in'],
    [38, GUN_DRAW],
    [47, GUARD],
  ]),
  /** 跳跃连射：空中身体前屈、收腿，越过膝盖斜向下打（第 7、12、17 帧出弹） */
  sp_gun_air: clip(28, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -70, upper_arm_R: 138, forearm_R: -64, hand_R: 6, upper_arm_L: 150, forearm_L: -96 }, 'out'],
    [7, GUN_DIVE, 'in'],
    [9, GUN_DIVE_KICK], [12, GUN_DIVE], [14, GUN_DIVE_KICK], [17, GUN_DIVE], [19, GUN_DIVE_KICK],
    [23, GUN_DIVE],
    [28, JUMP],
  ]),
  /** 聚能激光炮：炮端在腰间，身子半转向镜头、后腿撑长顶住后坐；第 25~48 帧出光束，之后垂着炮散热 */
  su_gun_laser: clip(99, false, [
    [0, GUARD],
    [6, GUN_DRAW, 'out'],
    [14, GUN_BRACE, 'out'],
    [24, { ...GUN_BRACE, torso: -74, torso_len: 0.85 }],
    [26, { ...GUN_BRACE, torso: -86, rootX: -6, torso_len: 0.95, upper_arm_R_len: 0.9, forearm_R_len: 0.92 }, 'in'],
    [48, { ...GUN_BRACE, torso: -84, rootX: -8, torso_len: 0.95, upper_arm_R_len: 0.92, forearm_R_len: 0.94 }],
    [60, { ...GUN_BRACE, torso: -64, neck: 8, upper_arm_R: 128, forearm_R: -30, torso_len: 0.96, yaw: 4 }, 'out'],
    [88, { ...GUN_BRACE, torso: -66, neck: 8, upper_arm_R: 130, forearm_R: -30, torso_len: 0.96, yaw: 2 }],
    [99, GUARD],
  ]),
  sp_shuriken: clip(28, false, [
    [0, GUARD],
    [5, { ...GUARD, torso: -96, upper_arm_R: 215, forearm_R: -75, hand_R: -40, upper_arm_L: 125, forearm_L: -60, yaw: 12, rootX: -3 }],
    [8, { ...GUARD, torso: -72, upper_arm_R: 75, forearm_R: -5, hand_R: -20, upper_arm_L: 175, forearm_L: -100, yaw: -10, rootX: 6 }],
    [16, { ...GUARD, torso: -74, upper_arm_R: 80, forearm_R: -10, hand_R: -20, upper_arm_L: 175, forearm_L: -100, yaw: -8, rootX: 5 }],
    [28, GUARD],
  ]),
  /** 空中手里剑：空中抬手，往斜下方甩出去（判定帧 5 出手） */
  sp_shuriken_air: clip(20, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -96, upper_arm_R: 210, forearm_R: -70, hand_R: -40, upper_arm_L: 130, forearm_L: -60 }],
    [6, { ...JUMP, torso: -62, upper_arm_R: 50, forearm_R: 5, hand_R: -15, upper_arm_L: 170, forearm_L: -100 }],
    [13, { ...JUMP, torso: -66, upper_arm_R: 55, forearm_R: 0, hand_R: -15, upper_arm_L: 170, forearm_L: -100 }],
    [20, JUMP],
  ]),
  sp_fireball: clip(42, false, [
    [0, GUARD],
    [6, {
      ...GUARD, torso: -95, upper_arm_R: 170, forearm_R: -120, upper_arm_L: 175, forearm_L: -130,
      ...legs(55, 40, 118, 10), rootX: -4,
    }],
    [11, {
      ...GUARD, torso: -70, upper_arm_R: 70, forearm_R: 0, hand_R: -60, upper_arm_L: 75, forearm_L: 0, hand_L: -60,
      ...legs(40, 50, 120, 10), rootX: 10,
    }],
    [30, {
      ...GUARD, torso: -70, upper_arm_R: 70, forearm_R: 0, hand_R: -60, upper_arm_L: 75, forearm_L: 0, hand_L: -60,
      ...legs(40, 50, 120, 10), rootX: 10,
    }],
    [42, GUARD],
  ]),
  /** 肩炮：两脚分开扎稳、肩膀顶向前；第 13 帧发射，上身被后坐力顶得往后一仰，再慢慢收回 */
  sp_shoulder_cannon: clip(40, false, [
    [0, GUARD],
    [8, {
      ...GUARD, torso: -78, neck: -8, upper_arm_R: 62, forearm_R: -105, hand_R: -20,
      upper_arm_L: 120, forearm_L: -125, ...legs(62, 48, 112, 18), rootY: -8,
    }],
    [12, {
      ...GUARD, torso: -76, neck: -10, upper_arm_R: 62, forearm_R: -105, hand_R: -20,
      upper_arm_L: 120, forearm_L: -125, ...legs(62, 48, 112, 18), rootY: -8,
    }],
    [16, {
      ...GUARD, torso: -100, neck: 8, upper_arm_R: 75, forearm_R: -110, hand_R: -20,
      upper_arm_L: 135, forearm_L: -130, ...legs(58, 42, 116, 16), rootX: -8, rootY: -6,
    }],
    [26, {
      ...GUARD, torso: -92, neck: 4, upper_arm_R: 70, forearm_R: -108, hand_R: -20,
      upper_arm_L: 130, forearm_L: -128, ...legs(58, 44, 116, 16), rootX: -6, rootY: -6,
    }],
    [40, GUARD],
  ]),
  sp_uppercut: clip(39, false, [
    [0, CROUCH],
    [3, {
      ...GUARD, torso: -80, upper_arm_R: 60, forearm_R: -80, upper_arm_L: 150, forearm_L: -140,
      ...legs(40, 60, 110, 20), rootY: -10,
    }],
    [7, {
      ...GUARD, torso: -95, neck: 5, upper_arm_R: 22, forearm_R: -8, hand_R: 0, upper_arm_L: 150, forearm_L: -140,
      thigh_R: -20, shin_R: 100, foot_R: -60, thigh_L: 95, shin_L: 5, foot_L: -80, rootY: -30,
    }],
    [14, {
      ...GUARD, torso: -95, neck: 5, upper_arm_R: 22, forearm_R: -8, hand_R: 0, upper_arm_L: 150, forearm_L: -140,
      thigh_R: -20, shin_R: 100, foot_R: -60, thigh_L: 95, shin_L: 5, foot_L: -80, rootY: -36,
    }],
    [26, { ...JUMP, torso: -85, upper_arm_R: 120, forearm_R: -80, rootY: -12 }],
    [31, { ...SQUAT, rootY: 0 }],
    [39, GUARD],
  ]),
  sp_spinkick: clip(35, false, spinKeys()),
  /** 回旋刃踢：发生的 4 帧里贴地旋身一圈（每帧 90°），腿由低扫到平，生效期间继续往上挑 */
  fu_wheelspin: clip(30, false, [
    [0, GUARD],
    [2, {
      ...GUARD, torso: -84, upper_arm_R: 150, forearm_R: -50, upper_arm_L: 215, forearm_L: -40,
      thigh_R: 70, shin_R: 20, foot_R: -60, ...legsBack(100, 12), yaw: 180,
    }],
    [4, {
      ...GUARD, torso: -100, neck: 10, upper_arm_R: 125, forearm_R: -40, upper_arm_L: 235, forearm_L: -30,
      thigh_R: 5, shin_R: 0, foot_R: -5, ...legsBack(98, 6), rootX: 4, yaw: 360,
    }],
    [9, {
      ...GUARD, torso: -114, neck: 16, upper_arm_R: 140, forearm_R: -40, upper_arm_L: 250, forearm_L: -25,
      thigh_R: -38, shin_R: 0, foot_R: 5, ...legsBack(95, 5), rootX: 6, yaw: 360,
    }],
    [17, { ...GUARD, torso: -92, thigh_R: 20, shin_R: 80, foot_R: -60, ...legsBack(100, 5), yaw: 360 }],
    [30, { ...GUARD, yaw: 360 }],
  ]),
  su_thousand: clip(47, false, thousandKeys()),
  /** 爆裂拳：冲上去左右手轮流连打四拳（每 3 帧一拳，肩膀跟着拧），第五拳整个人送出去 */
  su_burst: clip(44, false, [
    [0, GUARD],
    [3, { ...FLURRY_R, torso: -76, rootX: 4, yaw: 0 }],
    [4, { ...FLURRY_R, yaw: -12 }],
    [7, { ...FLURRY_L, yaw: 14 }],
    [10, { ...FLURRY_R, rootX: 12, yaw: -12 }],
    [13, { ...FLURRY_L, rootX: 14, yaw: 14 }],
    [15, { ...FLURRY_L, torso: -84, upper_arm_R: 175, forearm_R: -140, rootX: 12, yaw: 22 }],
    [16, { ...FLURRY_R, torso: -54, neck: -24, upper_arm_R: 74, ...legs(34, 56, 130, 4), rootX: 20, yaw: -18 }],
    [22, { ...FLURRY_R, torso: -56, neck: -22, upper_arm_R: 78, ...legs(34, 56, 130, 4), rootX: 20, yaw: -14 }],
    [44, GUARD],
  ]),
  /**
   * 飞身蹬：助跑下蹲 → 腾空收腿 → 整个人横过来、双脚并拢蹬出去（身体半转向镜头，yaw 35，能看到胸口和两条腿）
   * → 摔坐在地上 → 爬起来。整身姿势和站姿无关（override + overrideIn）
   */
  sp_dropkick: clip(44, false, [
    [0, GUARD],
    [5, { ...SQUAT, torso: -58, neck: -15, upper_arm_R: 170, forearm_R: -70, upper_arm_L: 190, forearm_L: -60, rootX: 4, yaw: 0 }],
    [9, {
      ...GUARD, torso: -125, neck: 25, head: 15, upper_arm_R: 120, forearm_R: -60, upper_arm_L: 140, forearm_L: -60,
      thigh_R: -45, shin_R: 125, foot_R: -80, thigh_L: -55, shin_L: 130, foot_L: -80, rootX: 6, rootY: -52, yaw: 20,
    }],
    [12, DROPKICK],
    [17, { ...DROPKICK, torso: -164, rootY: -62 }],
    [25, {
      ...GUARD, torso: -122, neck: 22, head: 12, upper_arm_R: 215, forearm_R: -10, upper_arm_L: 230, forearm_L: -10,
      thigh_R: 12, shin_R: 30, foot_R: -100, thigh_L: 0, shin_L: 45, foot_L: -100, rootX: 4, rootY: 0, yaw: 25,
    }],
    [34, { ...CROUCH, yaw: 0 }],
    [44, GUARD],
  ]),
  /**
   * 撑地回旋：后手撑住地面，屁股几乎贴地，一条腿收着、一条腿贴地伸直，整个人绕着撑地的手转两圈（yaw 0 → 720）。
   * 伸直的腿随着转身扫过身前身后
   */
  sp_handspin: clip(38, false, [
    [0, CROUCH],
    [5, { ...HANDSPIN, yaw: 0 }],
    [12, { ...HANDSPIN, torso: -126, thigh_R: 5, yaw: 336 }],
    [20, { ...HANDSPIN, yaw: 720 }],
    [29, { ...CROUCH, torso: -70, yaw: 720 }],
    [38, { ...CROUCH, yaw: 720 }],
  ]),
  /** 防反：从防御姿势猛地前冲，竖起的前臂连肩一起撞出去 */
  gc_repel: clip(31, false, [
    [0, { ...GUARD, torso: -88, neck: 5, upper_arm_R: 115, forearm_R: -125, upper_arm_L: 120, forearm_L: -120, rootX: -2 }],
    [2, { ...GUARD, torso: -70, neck: -15, upper_arm_R: 120, forearm_R: -120, upper_arm_L: 150, forearm_L: -130, ...legs(45, 55, 118, 10), rootX: 4 }],
    [3, SHOVE],
    [7, SHOVE],
    [16, { ...GUARD, torso: -70, rootX: 6 }],
    [31, GUARD],
  ]),
  /** 铁山靠：先侧身蓄力（yaw 60），判定帧拧回正面，沉肩、手臂贴身撞进去 */
  cmd_shoulder: clip(34, false, [
    [0, GUARD],
    [6, {
      ...GUARD, torso: -92, neck: 0, upper_arm_R: 150, forearm_R: -130, upper_arm_L: 170, forearm_L: -120,
      ...legs(65, 45, 105, 25), rootX: -4, yaw: 60,
    }],
    [11, {
      ...GUARD, torso: -86, neck: -5, upper_arm_R: 155, forearm_R: -140, upper_arm_L: 175, forearm_L: -120,
      ...legs(50, 60, 110, 30), rootX: 0, yaw: 60,
    }],
    [13, BARGE],
    [17, BARGE],
    [24, { ...GUARD, torso: -72, rootX: 6 }],
    [34, GUARD],
  ]),
  /** 铁山崩：铁山靠的全力版。蹲得更深、转得更开（yaw 80），整个人弹出去，双臂一起撞 */
  su_quake: clip(45, false, [
    [0, GUARD],
    [3, {
      ...GUARD, torso: -98, neck: 5, upper_arm_R: 170, forearm_R: -120, upper_arm_L: 190, forearm_L: -100,
      ...legs(55, 60, 105, 45), rootX: -6, yaw: 80,
    }],
    [5, QUAKE],
    [10, QUAKE],
    [22, { ...GUARD, torso: -65, neck: -15, ...legs(45, 50, 120, 10), rootX: 8 }],
    [45, GUARD],
  ]),
  /** 疾轮突：身体后仰压低，贴地滑行中一记伸得很长的侧踹 */
  sp_wheelrush: clip(32, false, [
    [0, GUARD],
    [3, {
      ...GUARD, torso: -108, neck: 15, upper_arm_R: 150, forearm_R: -90, upper_arm_L: 200, forearm_L: -60,
      thigh_R: 5, shin_R: 105, foot_R: -60, thigh_L: 120, shin_L: 40, foot_L: -160,
    }],
    [6, SIDEKICK],
    [13, SIDEKICK],
    [20, {
      ...GUARD, torso: -100, neck: 8, thigh_R: 20, shin_R: 90, foot_R: -60, thigh_L: 115, shin_L: 30, foot_L: -145,
    }],
    [32, GUARD],
  ]),
  /** 落雷踵：空中把腿高抬过头，然后笔直往下劈，劈下去的姿势一直保持到落地 */
  sp_heeldrop: clip(48, false, [
    [0, JUMP],
    [2, {
      ...JUMP, torso: -104, neck: 12, upper_arm_R: 160, forearm_R: -60, upper_arm_L: 200, forearm_L: -40,
      thigh_R: -75, shin_R: 8, foot_R: -40, thigh_L: 60, shin_L: 80, foot_L: -120,
    }],
    [4, AXE],
    [44, AXE],
    [48, JUMP],
  ]),
  /**
   * 地旋刃：蹲一下，往后翻一个跟头（骨盆逆时针转一整圈，每段不超过 120°），踢出的右腿伸直、比身子先转：
   * 从身前低处挑到正上方再到头顶后上方，脚刀划一道弧；翻过来收腿落地
   */
  sp_flipblade: clip(37, false, [
    [0, GUARD],
    [3, { ...SQUAT, torso: -96, neck: -10, upper_arm_R: 205, forearm_R: -20, upper_arm_L: 215, forearm_L: -20, pelvis: 0 }],
    [5, {
      ...GUARD, pelvis: -30, torso: -110, neck: 10, head: 5, upper_arm_R: 20, forearm_R: -10, upper_arm_L: 35, forearm_L: -10,
      thigh_R: -10, shin_R: 0, foot_R: -40, thigh_L: 100, shin_L: 20, foot_L: -120, rootY: -8,
    }],
    [7, {
      ...GUARD, pelvis: -80, torso: -105, neck: 12, head: 5, upper_arm_R: 20, forearm_R: -10, upper_arm_L: 35, forearm_L: -10,
      thigh_R: -10, shin_R: 0, foot_R: -40, thigh_L: 60, shin_L: 100, foot_L: -120, rootY: -72,
    }],
    [10, {
      ...GUARD, pelvis: -150, torso: -100, neck: 14, head: 5, upper_arm_R: 30, forearm_R: -20, upper_arm_L: 45, forearm_L: -20,
      thigh_R: 40, shin_R: 0, foot_R: -40, thigh_L: 10, shin_L: 130, foot_L: -100, rootY: -104,
    }],
    [13, { ...TUCK, pelvis: -220, torso: -100, neck: -20, rootY: -92 }],
    [18, { ...TUCK, pelvis: -300, torso: -90, neck: -25, rootY: -46 }],
    [23, { ...SQUAT, pelvis: -360, torso: -82, upper_arm_R: 150, forearm_R: -60, upper_arm_L: 165, forearm_L: -60, rootY: 0 }],
    [30, { ...GUARD, pelvis: -360 }],
    [37, { ...GUARD, pelvis: -360 }],
  ]),
  /** 空旋刃：收腿抱成一个球，往前滚着转（骨盆顺时针一直转），转到落地 */
  sp_spinball: clip(69, false, spinBallKeys()),
  // ---------------- 站姿专属动作（stances.ts 的 clips 替换表）和装备只换动画的修正（MoveMod.anim）。
  // 帧号按 CLIP_META 里 timing 指的那一招写，判定框也是那一招的
  /** 拳击 · 站重拳 → 后手勾拳：拧身蓄力（yaw），判定帧拧回来，屈着肘横着抡进去 */
  s_hp_hook: clip(27, false, [
    [0, GUARD],
    [4, { ...GUARD, torso: -90, upper_arm_L: 200, forearm_L: -110, upper_arm_R: 140, forearm_R: -120, rootX: -3, yaw: 35 }],
    [7, HOOK],
    [10, { ...HOOK, torso: -64, upper_arm_L: 88 }],
    [16, { ...HOOK, torso: -62, upper_arm_L: 60, forearm_L: -115, rootX: 10 }],
    [27, GUARD],
  ]),
  /** 拳击 · 蹲重拳 → 上勾拳：先往下沉，蹬地带着屈臂的拳头往上顶，脚离地一点 */
  c_hp_upper: clip(28, false, [
    [0, CROUCH],
    [2, { ...CROUCH, torso: -45, neck: -25, upper_arm_R: 100, forearm_R: -130 }],
    [5, UPPER],
    [9, { ...UPPER, rootY: -10 }],
    [28, CROUCH],
  ]),
  /** 忍者 · 站轻脚 → 低回旋踢：发生帧里旋身一圈（每帧 90°），腿贴着地面扫出去 */
  s_lk_spin: clip(17, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -72, thigh_R: 60, shin_R: 30, foot_R: -70, ...legsBack(105, 25), yaw: 180 }],
    [4, LOWSPIN],
    [6, LOWSPIN],
    [10, { ...GUARD, torso: -84, thigh_R: 30, shin_R: 70, foot_R: -60, ...legsBack(104, 12), yaw: 360 }],
    [17, { ...GUARD, yaw: 360 }],
  ]),
  /** 剑客 · 站重拳 → 拔刀式：压低身子、双手收在腰间，一步踏出横着拔出去 */
  s_hp_draw: clip(27, false, [
    [0, GUARD],
    [4, {
      ...GUARD, torso: -60, neck: -20, upper_arm_L: 170, forearm_L: -60, upper_arm_R: 160, forearm_R: -80,
      ...legs(40, 60, 115, 25), rootX: -2, yaw: 30,
    }],
    [7, DRAW],
    [10, { ...DRAW, upper_arm_L: 62 }],
    [18, { ...DRAW, torso: -80, neck: -5, upper_arm_L: 35, forearm_L: -10, rootX: 10 }],
    [27, GUARD],
  ]),
  /** 重装 · 站重脚 → 踏步蹬踹：膝盖提到胸口，脚跟直直蹬出去，收招时重重跺回地面 */
  s_hk_stomp: clip(31, false, [
    [0, GUARD],
    [5, {
      ...GUARD, torso: -92, upper_arm_R: 150, forearm_R: -90, upper_arm_L: 185, forearm_L: -80,
      thigh_R: -50, shin_R: 120, foot_R: -50, ...legsBack(98, 8),
    }],
    [9, THRUST],
    [12, THRUST],
    [17, STOMP],
    [22, { ...STOMP, torso: -74 }],
    [31, GUARD],
  ]),
  /** 铁舞 · 站重脚 → 滑步旋踢：先滑一小步，旋身一圈（yaw 0 → 360），腿借着转劲甩到头的高度 */
  s_hk_glide: clip(31, false, [
    [0, GUARD],
    [4, { ...GUARD, torso: -78, ...legs(40, 60, 120, 20), rootX: -2, yaw: 0 }],
    [7, { ...GUARD, torso: -90, thigh_R: 20, shin_R: 90, foot_R: -60, ...legsBack(100, 10), yaw: 216 }],
    [9, HIGHSPIN],
    [12, HIGHSPIN],
    [20, { ...GUARD, torso: -95, thigh_R: -20, shin_R: 100, foot_R: -60, ...legsBack(100, 5), yaw: 360 }],
    [31, { ...GUARD, yaw: 360 }],
  ]),
  /** 钢爪 · 站轻拳 → 爪挥：手举过头，从上往下斜着挠下来 */
  s_lp_claw: clip(13, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -84, upper_arm_R: 20, forearm_R: -60, hand_R: -20 }],
    [3, RAKE],
    [5, { ...RAKE, upper_arm_R: 100, forearm_R: -8, hand_R: 30 }],
    [13, GUARD],
  ]),
  /** 残影步：压低身子、双臂甩到身后，前腿屈膝、后腿拖着贴地滑过去（不出腿） */
  dg_afterimage: clip(22, false, [
    [0, CROUCH],
    [2, GLIDE],
    [13, { ...GLIDE, torso: -26, thigh_R: 16 }],
    [22, CROUCH],
  ]),
  sp_clawrush: clip(34, false, [
    [0, GUARD],
    [4, {
      ...GUARD, torso: -45, neck: -30, upper_arm_R: 200, forearm_R: -30, upper_arm_L: 210, forearm_L: -20,
      ...legs(30, 70, 140, 20),
    }],
    [8, {
      ...GUARD, torso: -30, neck: -45, upper_arm_R: 28, forearm_R: 0, hand_R: 0, upper_arm_L: 40, forearm_L: 0,
      ...legs(20, 60, 150, 10), rootX: 8,
    }],
    [14, {
      ...GUARD, torso: -30, neck: -45, upper_arm_R: 28, forearm_R: 0, hand_R: 0, upper_arm_L: 40, forearm_L: 0,
      ...legs(20, 60, 150, 10), rootX: 8,
    }],
    [34, GUARD],
  ]),
  /**
   * 破魔升斩：沉身把剑拖在身后脚边 → 往前下方抡出 → 一路往上抡过头顶（人也跟着拔起来）→ 落回蹲姿，收招很长。
   * 剑拿在右手（wield），手臂角度直接取片段的值（override），不同站姿抡出来的弧线一样
   */
  sp_sword_rise: clip(50, false, [
    [0, GUARD],
    // 沉身：一下蹲到底，身子压短，剑拖在身后（握剑的手离镜头）
    [3, {
      ...GUARD, torso: -55, neck: -25, upper_arm_R: 175, forearm_R: 0, hand_R: 25, upper_arm_L: 160, forearm_L: -120,
      ...legs(55, 75, 125, 35), rootY: 8, torso_len: 0.9, upper_arm_R_dep: -25,
    }, 'out'],
    [5, {
      ...GUARD, torso: -52, neck: -27, upper_arm_R: 180, forearm_R: 0, hand_R: 27, upper_arm_L: 160, forearm_L: -120,
      ...legs(55, 78, 125, 37), rootY: 10, torso_len: 0.9, upper_arm_R_dep: -25,
    }],
    // 抡出：一帧甩到身前，手臂拉长
    [6, {
      ...GUARD, torso: -78, neck: -5, upper_arm_R: 100, forearm_R: -10, hand_R: -10, upper_arm_L: 130, forearm_L: -110,
      ...legs(25, 45, 115, 20), rootX: 6, rootY: -8, upper_arm_R_len: 1.1, forearm_R_len: 1.16,
    }],
    // 往上抡：前半段快，人整个拔长
    [10, {
      ...GUARD, torso: -97, neck: 5, upper_arm_R: 34, forearm_R: -10, hand_R: -5, upper_arm_L: 150, forearm_L: -130,
      thigh_R: -15, shin_R: 95, foot_R: -60, thigh_L: 95, shin_L: 10, foot_L: -80, rootX: 8, rootY: -42,
      torso_len: 1.1, upper_arm_R_len: 1.08, forearm_R_len: 1.1, thigh_L_len: 1.06, shin_L_len: 1.06,
    }, 'out'],
    [15, {
      ...GUARD, torso: -105, neck: 10, upper_arm_R: 10, forearm_R: -5, hand_R: 0, upper_arm_L: 150, forearm_L: -130,
      thigh_R: -15, shin_R: 95, foot_R: -60, thigh_L: 95, shin_L: 10, foot_L: -80, rootX: 8, rootY: -52, torso_len: 1.04,
    }, 'out'],
    [24, { ...JUMP, torso: -95, upper_arm_R: -15, forearm_R: -15, hand_R: -10, upper_arm_L: 150, forearm_L: -130, rootY: -30 }],
    // 落地：砸下来压一下，再弹回蹲姿
    [33, { ...SQUAT, torso: -66, upper_arm_R: 74, forearm_R: -20, hand_R: 0, rootY: 4, torso_len: 0.9 }, 'in'],
    [37, { ...SQUAT, upper_arm_R: 70, forearm_R: -20, hand_R: 0 }, 'out'],
    [50, GUARD],
  ]),
  /**
   * 波动剑：右手拔剑、一路举过头顶（剑尖朝后）→ 停一下 → 慢慢往前下方劈（第 12~20 帧），
   * 劈到身前偏下时放出剑气（第 19 帧）→ 剑尖压在身前地面上停住，收招长
   */
  sp_wave_sword: clip(50, false, [
    [0, GUARD],
    [4, { ...GUARD, torso: -86, neck: -8, upper_arm_R: 150, forearm_R: -40, hand_R: 20, upper_arm_L: 150, forearm_L: -130, ...legs(55, 40, 118, 10) }, 'out'],
    // 举剑：举过头一点，身体往上拔
    [8, { ...WAVE_RAISE, upper_arm_R: -30, torso: -98, torso_len: 1.06, upper_arm_R_len: 1.05 }, 'out'],
    // 停一下，往下沉着蓄力，握剑的手朝镜头这边带
    [13, { ...WAVE_RAISE, upper_arm_R: -16, torso_len: 0.96, upper_arm_R_dep: 28, forearm_R_dep: 15 }],
    [16, { ...WAVE_RAISE, torso: -90, upper_arm_R: -4, forearm_R: -24, rootX: 0 }, 'linear'],
    // 劈：最后一帧砸到底（第 19 帧放出剑气），身体压下去，手臂拉长
    [19, { ...WAVE_CUT, torso: -58, upper_arm_R: 92, rootY: -9, upper_arm_R_len: 1.06, forearm_R_len: 1.14, torso_len: 0.93 }, 'in'],
    [22, WAVE_CUT, 'out'],
    [34, { ...WAVE_CUT, upper_arm_R: 102 }],
    [50, GUARD],
  ]),
  /** 誓言觉醒：右手把剑竖起来举在面前（剑尖朝天），左手按在胸口；起誓的那一下（第 15 帧）身子挺直 */
  su_oath: clip(32, false, [
    [0, GUARD],
    // 先沉一下，剑还没竖直
    [5, { ...OATH, torso: -80, neck: -4, upper_arm_R: 104, forearm_R: -96, hand_R: 18, rootY: 5, torso_len: 0.93 }, 'out'],
    [12, { ...OATH, torso: -84, upper_arm_R: 112, forearm_R: -110, hand_R: 24, rootY: 3, torso_len: 0.95, forearm_L_dep: 20 }],
    // 起誓：一下挺直，整个人往上拔；左手按在胸口（朝镜头这边）
    [15, { ...OATH, torso: -95, neck: 8, rootY: -7, torso_len: 1.08, neck_len: 1.1, forearm_L_dep: 35, forearm_R_dep: 18 }, 'in'],
    [18, { ...OATH, forearm_L_dep: 35, forearm_R_dep: 18 }, 'out'],
    [26, { ...OATH, forearm_L_dep: 35, forearm_R_dep: 18 }],
    [32, GUARD],
  ]),
  /**
   * 圣痕突：第 6 帧拉剑蓄势（剑横在腰边、剑尖朝前，蓄力时就停在这个姿势）→ 冲出去的途中整个人旋一圈 →
   * 转回正面时右手把剑笔直刺出去。生效帧 yaw 是 360，IK 照常把剑尖对准判定框
   */
  sp_sword_thrust: clip(43, false, [
    [0, GUARD],
    // 拉剑蓄势：一下收到位，身子压短（蓄力时就停在这个姿势），握剑的手往身后带
    [6, { ...SWORD_COIL, torso_len: 0.93, upper_arm_R_dep: -20 }, 'out'],
    [8, { ...SWORD_COIL, torso: -66, rootX: -8, torso_len: 0.91, upper_arm_R_dep: -20 }],
    [10, { ...SWORD_COIL, torso: -55, rootY: 4, yaw: 160, torso_len: 0.95 }],
    // 转回来时剑还收在腰边，下一帧才刺出去
    [12, { ...SWORD_LUNGE, upper_arm_R: 150, forearm_R: -100, rootX: 6, yaw: 310 }],
    [13, { ...SWORD_LUNGE, torso_len: 1.05, upper_arm_R_len: 1.12, forearm_R_len: 1.2 }],
    [15, SWORD_LUNGE, 'out'],
    [18, SWORD_LUNGE],
    [28, { ...SWORD_LUNGE, torso: -70, neck: -15, upper_arm_R: 80, ...legs(35, 45, 135, 10), rootX: 6, rootY: 0 }],
    [43, { ...GUARD, yaw: 360 }],
  ]),
  /**
   * 刃反：往后拧身蓄势 → 双手把大剑平端在身前，原地转两圈（yaw 0 → 720，第 9~58 帧）→
   * 剑尖拖到地上、弯腰喘口气（收招硬直）。整身姿势和站姿无关（override WHOLE）
   */
  sp_blade_reflect: clip(85, false, [
    [0, GUARD],
    [7, { ...BLADE_SPIN, torso: -72, upper_arm_R: 125, forearm_R: -30, upper_arm_L: 130, forearm_L: -40, ...legs(55, 55, 128, 20), yaw: -40 }],
    [9, { ...BLADE_SPIN, yaw: 0 }],
    [34, { ...BLADE_SPIN, upper_arm_R: 78, upper_arm_L: 82, yaw: 360 }],
    [58, { ...BLADE_SPIN, yaw: 720 }],
    [66, {
      ...GUARD, torso: -60, neck: -22, upper_arm_R: 118, forearm_R: -8, hand_R: 18, upper_arm_L: 128, forearm_L: -30,
      ...legs(55, 70, 125, 35), yaw: 720,
    }],
    [76, {
      ...GUARD, torso: -64, neck: -20, upper_arm_R: 120, forearm_R: -10, hand_R: 18, upper_arm_L: 130, forearm_L: -35,
      ...legs(55, 70, 125, 35), yaw: 720,
    }],
    [85, { ...GUARD, yaw: 720 }],
  ]),
  /**
   * 盾牌冲锋：第 0~7 帧沉身把盾挂上前臂，之后顶着盾跑（跑步的腿每 10 帧一个循环），收招刹住脚、盾放低
   */
  sp_shield_charge: clip(77, false, [
    [0, GUARD],
    [6, { ...SHIELD_BLOCK, torso: -70, ...legs(50, 60, 125, 25) }],
    ...[8, 18, 28, 38, 48].flatMap((f): [number, Pose][] => [
      [f, rushKey(45, 30, 135, 40)],
      [f + 3, rushKey(85, 25, 80, 115, -4)],
      [f + 5, rushKey(135, 40, 45, 30)],
      [f + 8, rushKey(80, 115, 85, 25, -4)],
    ]),
    [58, rushKey(45, 30, 135, 40)],
    [62, { ...SHIELD_BLOCK, torso: -96, neck: 10, ...legs(30, 10, 118, 35) }],
    [77, GUARD],
  ]),
  /**
   * 盾牌跃击：蹬地跳起（第 4~12 帧往上），盾举过头顶 → 第 15 帧从上往下砸到身前，落地蹲住。
   * 整身姿势和站姿无关（override WHOLE）
   */
  fu_shield_leap: clip(39, false, [
    [0, rushKey(80, 115, 85, 25)],
    [4, { ...SQUAT, torso: -70, upper_arm_R: 70, forearm_R: -110, upper_arm_L: 140, forearm_L: -100 }],
    [9, { ...JUMP, torso: -98, neck: 10, upper_arm_R: -10, forearm_R: -60, hand_R: -10, upper_arm_L: 150, forearm_L: -110, rootY: -50 }],
    [13, { ...JUMP, torso: -92, neck: 5, upper_arm_R: -25, forearm_R: -40, hand_R: -10, upper_arm_L: 150, forearm_L: -110, rootY: -58 }],
    [15, { ...JUMP, torso: -55, neck: -25, upper_arm_R: 55, forearm_R: -30, hand_R: 0, upper_arm_L: 120, forearm_L: -90, rootY: -24 }],
    [19, { ...SQUAT, torso: -48, neck: -28, upper_arm_R: 70, forearm_R: -25, hand_R: 0, upper_arm_L: 120, forearm_L: -90 }],
    [28, { ...SQUAT, torso: -58, neck: -20, upper_arm_R: 80, forearm_R: -40, upper_arm_L: 125, forearm_L: -100 }],
    [39, GUARD],
  ]),
  /**
   * 碾压：转向倒地的对手 → 沉身蹬地跳起、盾举过头顶（第 5~10 帧）→ 第 13 帧用盾往下砸到地上，单膝跪住压着 →
   * 慢慢站起来（收招长，和对手同时起身）。整身姿势和站姿无关（override WHOLE）
   */
  fu_crush: clip(57, false, [
    [0, GUARD],
    [4, { ...SQUAT, torso: -70, upper_arm_R: 70, forearm_R: -100, upper_arm_L: 140, forearm_L: -100 }],
    [9, { ...JUMP, torso: -100, neck: 12, upper_arm_R: -15, forearm_R: -55, hand_R: -10, upper_arm_L: 150, forearm_L: -110, rootY: -46 }],
    [11, { ...JUMP, torso: -88, neck: 5, upper_arm_R: -30, forearm_R: -40, hand_R: -10, upper_arm_L: 150, forearm_L: -110, rootY: -40 }],
    [13, {
      ...GUARD, torso: -32, neck: -40, upper_arm_R: 60, forearm_R: 10, hand_R: 0, upper_arm_L: 100, forearm_L: -60,
      ...legs(70, 105, 155, 25), rootY: 6,
    }],
    [30, {
      ...GUARD, torso: -36, neck: -38, upper_arm_R: 62, forearm_R: 8, hand_R: 0, upper_arm_L: 100, forearm_L: -60,
      ...legs(70, 105, 155, 25), rootY: 6,
    }],
    [44, { ...SQUAT, torso: -62, upper_arm_R: 80, forearm_R: -60, upper_arm_L: 130, forearm_L: -100 }],
    [57, GUARD],
  ]),
  /** 问天：沉身把剑拖到身后下方蓄势 → 第 6 帧双手朝前上方 45 度刺出去，停住 → 收招慢慢放下 */
  sp_wentian: clip(39, false, [
    [0, GUARD],
    [4, { ...GUARD, torso: -70, neck: -10, upper_arm_R: 175, forearm_R: -10, hand_R: 0, upper_arm_L: 170, forearm_L: -14, ...legs(55, 70, 125, 35), rootY: 8 }],
    [6, WENTIAN_THRUST],
    [12, WENTIAN_THRUST],
    [24, { ...WENTIAN_THRUST, torso: -76, upper_arm_R: 60, upper_arm_L: 66, forearm_L: -20 }],
    [39, GUARD],
  ]),
  /** 问天挑住人（22 帧）：剑尖挑着人从前上方抡过头顶（第 8 帧竖直朝上），甩到身后 */
  sp_wentian_hold: clip(22, false, [
    [0, WENTIAN_THRUST],
    [8, { ...WENTIAN_THRUST, torso: -84, neck: 0, upper_arm_R: -6, upper_arm_L: -2, forearm_L: -8, ...legs(40, 30, 130, 15), rootX: 2 }],
    [15, { ...WENTIAN_FLUNG, upper_arm_R: -50, upper_arm_L: -46 }],
    [22, WENTIAN_FLUNG],
  ]),
  /** 问天甩出去之后：从后仰、剑在身后的姿势慢慢收回来（片段的前段不播，从判定结束那一帧接上） */
  sp_wentian_back: clip(39, false, [
    [0, WENTIAN_FLUNG],
    [11, WENTIAN_FLUNG],
    [24, { ...GUARD, torso: -86, upper_arm_R: 160, forearm_R: -60, upper_arm_L: 165, forearm_L: -70 }],
    [39, GUARD],
  ]),
  /** 压制：空中把剑举过头顶（第 3 帧）→ 第 6 帧双手劈到前下方，就这样一路砸到落地 */
  sp_suppress: clip(49, false, [
    [0, JUMP],
    [3, { ...JUMP, torso: -96, neck: 8, upper_arm_R: -10, forearm_R: -30, hand_R: -10, upper_arm_L: -6, forearm_L: -34, hand_L: -10 }],
    [6, SUPPRESS_CHOP],
    [49, SUPPRESS_CHOP],
  ]),
  /** 压制·砸地：落地单膝跪下，双手把剑扎进身前的地里，停一下再站起来 */
  fx_suppress_quake: clip(20, false, [
    [0, {
      ...GUARD, torso: -42, neck: -30, upper_arm_R: 112, forearm_R: 0, hand_R: 0, upper_arm_L: 108, forearm_L: -4, hand_L: 0,
      ...legs(70, 105, 155, 25), rootY: 8,
    }],
    [8, {
      ...GUARD, torso: -44, neck: -28, upper_arm_R: 112, forearm_R: 0, hand_R: 0, upper_arm_L: 108, forearm_L: -4, hand_L: 0,
      ...legs(70, 105, 155, 25), rootY: 8,
    }],
    [20, GUARD],
  ]),
  /** 铁壁（当身）：前臂竖起架在身前，沉腰；架势帧（1~16）保持不动 */
  sp_parry: clip(35, false, [
    [0, GUARD],
    [2, {
      ...GUARD, torso: -86, neck: 0, upper_arm_R: 60, forearm_R: -95, hand_R: -20,
      upper_arm_L: 140, forearm_L: -130, ...legs(55, 45, 120, 20), rootY: -6,
    }],
    [16, {
      ...GUARD, torso: -86, neck: 0, upper_arm_R: 62, forearm_R: -95, hand_R: -20,
      upper_arm_L: 140, forearm_L: -130, ...legs(55, 45, 120, 20), rootY: -6,
    }],
    [35, GUARD],
  ]),
  /** 闪身：上身后仰、重心后移，像躲过一拳 */
  dg_sidestep: clip(23, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -112, neck: 20, head: 10, upper_arm_R: 160, forearm_R: -130, upper_arm_L: 175, forearm_L: -140, ...legs(40, 30, 125, 25), rootX: -12, rootY: 4 }],
    [12, { ...GUARD, torso: -115, neck: 22, head: 10, upper_arm_R: 160, forearm_R: -130, upper_arm_L: 175, forearm_L: -140, ...legs(40, 30, 125, 25), rootX: -14, rootY: 4 }],
    [23, GUARD],
  ]),
  /** 翻滚：抱团、骨盆转一整圈，每段 120° 保证插值方向一致 */
  dg_roll: clip(28, false, [
    [0, CROUCH],
    [2, { ...TUCK, pelvis: 0, rootY: 40 }],
    [7, { ...TUCK, pelvis: 120, rootY: 52 }],
    [12, { ...TUCK, pelvis: 240, rootY: 52 }],
    [17, { ...TUCK, pelvis: 360, rootY: 40 }],
    [22, { ...CROUCH, pelvis: 360 }],
    [28, { ...GUARD, pelvis: 360 }],
  ]),
  /** 受身翻滚（落地不倒，抱团滚一圈起身）：后滚（顺着被打飞的方向，背朝那边）。和 CHAR.techRoll 一样 20 帧 */
  tech_roll_b: clip(20, false, [
    [0, { ...TUCK, pelvis: 0, rootY: 30 }],
    [4, { ...TUCK, pelvis: -120, rootY: 50 }],
    [8, { ...TUCK, pelvis: -240, rootY: 52 }],
    [12, { ...TUCK, pelvis: -360, rootY: 40 }],
    [16, { ...CROUCH, pelvis: -360 }],
    [20, { ...GUARD, pelvis: -360 }],
  ]),
  /** 受身翻滚：往前滚（被打得往自己面朝的方向飞，也就是背后挨打的时候） */
  tech_roll_f: clip(20, false, [
    [0, { ...TUCK, pelvis: 0, rootY: 30 }],
    [4, { ...TUCK, pelvis: 120, rootY: 50 }],
    [8, { ...TUCK, pelvis: 240, rootY: 52 }],
    [12, { ...TUCK, pelvis: 360, rootY: 40 }],
    [16, { ...CROUCH, pelvis: 360 }],
    [20, { ...GUARD, pelvis: 360 }],
  ]),
  /** 化劲：前手张开往外拨，后手护脸；架势帧保持 */
  pr_deflect: clip(33, false, [
    [0, GUARD],
    [2, { ...GUARD, torso: -88, upper_arm_R: 75, forearm_R: -60, hand_R: -40, upper_arm_L: 140, forearm_L: -135, ...legs(55, 40, 120, 15), rootY: -4 }],
    [13, { ...GUARD, torso: -88, upper_arm_R: 78, forearm_R: -58, hand_R: -40, upper_arm_L: 140, forearm_L: -135, ...legs(55, 40, 120, 15), rootY: -4 }],
    [33, GUARD],
  ]),
  /** 喷射跳：身体挺直、双腿并拢微屈（推进器在背后往下喷），双臂略张开稳住 */
  jump_jet: clip(16, false, [
    [0, JUMP],
    [3, {
      ...JUMP, torso: -90, neck: 2, head: -4,
      upper_arm_R: 130, forearm_R: -40, upper_arm_L: 150, forearm_L: -35,
      thigh_R: 70, shin_R: 30, foot_R: -100, thigh_L: 80, shin_L: 35, foot_L: -115, rootY: -6,
    }],
    [12, {
      ...JUMP, torso: -90, neck: 2, head: -4,
      upper_arm_R: 132, forearm_R: -45, upper_arm_L: 152, forearm_L: -40,
      thigh_R: 66, shin_R: 36, foot_R: -102, thigh_L: 76, shin_L: 40, foot_L: -116, rootY: -6,
    }],
    [16, JUMP],
  ]),
  /** 喷射前冲：上身前倾、双腿拖在后面、双臂往后收（推进器朝斜后方喷） */
  jet_dash: clip(18, false, [
    [0, JUMP],
    [3, {
      ...JUMP, torso: -45, neck: -35, head: -5,
      upper_arm_R: 175, forearm_R: -60, upper_arm_L: 190, forearm_L: -50,
      thigh_R: 120, shin_R: 25, foot_R: -60, thigh_L: 135, shin_L: 35, foot_L: -70, rootY: -4,
    }],
    [14, {
      ...JUMP, torso: -48, neck: -32, head: -5,
      upper_arm_R: 172, forearm_R: -65, upper_arm_L: 188, forearm_L: -55,
      thigh_R: 116, shin_R: 30, foot_R: -62, thigh_L: 130, shin_L: 40, foot_L: -72, rootY: -4,
    }],
    [18, JUMP],
  ]),
  /** 喷射后撤：上身后仰、双腿往前收、双臂护在身前 */
  jet_back: clip(18, false, [
    [0, JUMP],
    [3, {
      ...JUMP, torso: -112, neck: 18, head: 5,
      upper_arm_R: 110, forearm_R: -100, upper_arm_L: 125, forearm_L: -110,
      thigh_R: 30, shin_R: 60, foot_R: -95, thigh_L: 45, shin_L: 55, foot_L: -105, rootY: -4,
    }],
    [14, {
      ...JUMP, torso: -110, neck: 16, head: 5,
      upper_arm_R: 112, forearm_R: -102, upper_arm_L: 127, forearm_L: -112,
      thigh_R: 33, shin_R: 58, foot_R: -95, thigh_L: 48, shin_L: 52, foot_L: -105, rootY: -4,
    }],
    [18, JUMP],
  ]),
  /** 二段跳前空翻：骨盆转一整圈，每段 120° 保证插值方向一致 */
  jump2: clip(16, false, [
    [0, { ...JUMP, pelvis: 0 }],
    [5, { ...JUMP, pelvis: 120 }],
    [10, { ...JUMP, pelvis: 240 }],
    [16, { ...JUMP, pelvis: 360 }],
  ]),
  /** 往后的二段跳：后空翻 */
  jump2_back: clip(16, false, [
    [0, { ...JUMP, pelvis: 0 }],
    [5, { ...JUMP, pelvis: -120 }],
    [10, { ...JUMP, pelvis: -240 }],
    [16, { ...JUMP, pelvis: -360 }],
  ]),

  // ---------------- 胜利动作（render/victory.ts）：播到最后一帧停住。都从站姿开始，转向镜头或者背过去
  /** 举拳：转向镜头，前手一拳举过头顶，另一只手叉腰 */
  win_fist: clip(40, false, [
    [0, GUARD],
    [8, { ...GUARD, torso: -86, neck: 0, upper_arm_R: 150, forearm_R: -120, upper_arm_L: 165, forearm_L: -100, ...legs(70, 22, 108, 6), yaw: 30 }],
    [16, { ...WIN_STAND, upper_arm_R: 352, forearm_R: -18, hand_R: 0, upper_arm_L: 200, forearm_L: -95, yaw: 50 }],
    [22, { ...WIN_STAND, upper_arm_R: 358, forearm_R: -8, hand_R: 0, upper_arm_L: 200, forearm_L: -95, rootY: -4, yaw: 50 }],
    [40, { ...WIN_STAND, upper_arm_R: 355, forearm_R: -12, hand_R: 0, upper_arm_L: 200, forearm_L: -95, yaw: 50 }],
  ]),
  /** 抱臂：背过身去（转到斜后方），双臂抱在胸前，头扭回来看一眼 */
  win_cross: clip(44, false, [
    [0, GUARD],
    [14, { ...WIN_STAND, upper_arm_R: 150, forearm_R: -110, upper_arm_L: 160, forearm_L: -120, yaw: 110 }],
    [26, { ...WIN_STAND, torso: -92, neck: 6, head: 0, upper_arm_R: 128, forearm_R: -128, upper_arm_L: 138, forearm_L: -132, yaw: 190 }],
    [44, { ...WIN_STAND, torso: -93, neck: -10, head: -12, upper_arm_R: 128, forearm_R: -128, upper_arm_L: 138, forearm_L: -132, yaw: 190 }],
  ]),
  /** 抱拳：收势并步站直，双手在胸前一拳一掌合上，躬身一礼再直起来 */
  win_bow: clip(54, false, [
    [0, GUARD],
    [10, { ...WIN_STAND, upper_arm_R: 110, forearm_R: -95, upper_arm_L: 118, forearm_L: -105, yaw: 20 }],
    [18, { ...WIN_STAND, torso: -88, upper_arm_R: 96, forearm_R: -84, hand_R: -20, upper_arm_L: 104, forearm_L: -96, hand_L: -20, yaw: 20 }],
    [30, { ...WIN_STAND, torso: -62, neck: -20, head: -8, upper_arm_R: 84, forearm_R: -80, hand_R: -20, upper_arm_L: 92, forearm_L: -92, hand_L: -20, yaw: 20 }],
    [40, { ...WIN_STAND, torso: -62, neck: -20, head: -8, upper_arm_R: 84, forearm_R: -80, hand_R: -20, upper_arm_L: 92, forearm_L: -92, hand_L: -20, yaw: 20 }],
    [54, { ...WIN_STAND, torso: -88, upper_arm_R: 96, forearm_R: -84, hand_R: -20, upper_arm_L: 104, forearm_L: -96, hand_L: -20, yaw: 20 }],
  ]),
  /** 振臂：转向镜头，双臂高高举成 V 字，跳一小下再站定 */
  win_flex: clip(40, false, [
    [0, GUARD],
    [8, { ...WIN_STAND, upper_arm_R: 150, forearm_R: -90, upper_arm_L: 170, forearm_L: -90, ...legs(70, 30, 104, 20), rootY: 4, yaw: 30 }],
    [16, { ...WIN_STAND, torso: -92, neck: 8, upper_arm_R: 22, forearm_R: -6, upper_arm_L: -24, forearm_L: -6, ...legs(84, 6, 96, 6), rootY: -14, yaw: 48 }],
    [24, { ...WIN_STAND, torso: -91, neck: 8, upper_arm_R: 26, forearm_R: -10, upper_arm_L: -20, forearm_L: -10, yaw: 48 }],
    [40, { ...WIN_STAND, torso: -91, neck: 6, upper_arm_R: 24, forearm_R: -8, upper_arm_L: -22, forearm_L: -8, yaw: 48 }],
  ]),
  /** 转身指天：原地转一整圈（yaw 0 → 360 再停在斜对镜头），前手一指指向天上 */
  win_spin: clip(46, false, [
    [0, GUARD],
    [6, { ...GUARD, torso: -84, upper_arm_R: 160, forearm_R: -110, upper_arm_L: 175, forearm_L: -110, ...legs(72, 30, 104, 16), yaw: 30 }],
    [20, { ...WIN_STAND, upper_arm_R: 170, forearm_R: -90, upper_arm_L: 185, forearm_L: -90, rootY: -5, yaw: 360 }],
    [28, { ...WIN_STAND, torso: -96, neck: 12, head: 6, upper_arm_R: 350, forearm_R: -4, hand_R: 0, upper_arm_L: 205, forearm_L: -70, yaw: 395 }],
    [46, { ...WIN_STAND, torso: -95, neck: 12, head: 6, upper_arm_R: 352, forearm_R: -2, hand_R: 0, upper_arm_L: 205, forearm_L: -70, yaw: 395 }],
  ]),

  // ---------------- 主界面的待机小动作（render/menuIdle.ts）：从站姿开始、回到站姿结束，夹在站姿自己的呼吸之间播
  /**
   * 整备：收势站直、转向镜头，抬起前臂低头看一眼，后手过来把护手拽紧两下，
   * 然后一拳砸进掌心，抬头，回到架势
   */
  menu_gear: clip(156, false, [
    [0, GUARD],
    [14, { ...WIN_STAND, upper_arm_R: 172, forearm_R: -24, upper_arm_L: 186, forearm_L: -22, yaw: 26 }],
    [30, { ...WIN_STAND, torso: -86, neck: -16, head: -10, upper_arm_R: 150, forearm_R: -128, hand_R: -8, upper_arm_L: 150, forearm_L: -84, yaw: 34 }],
    [38, { ...WIN_STAND, torso: -86, neck: -18, head: -12, upper_arm_R: 148, forearm_R: -126, hand_R: -8, upper_arm_L: 136, forearm_L: -96, hand_L: -20, yaw: 34 }],
    // 拽两下：后手往回带，前臂跟着晃
    [44, { ...WIN_STAND, torso: -88, neck: -18, head: -12, upper_arm_R: 154, forearm_R: -136, hand_R: -8, upper_arm_L: 146, forearm_L: -108, hand_L: -20, rootY: 1, yaw: 36 }],
    [50, { ...WIN_STAND, torso: -86, neck: -18, head: -12, upper_arm_R: 148, forearm_R: -126, hand_R: -8, upper_arm_L: 136, forearm_L: -96, hand_L: -20, yaw: 34 }],
    [56, { ...WIN_STAND, torso: -88, neck: -18, head: -12, upper_arm_R: 154, forearm_R: -136, hand_R: -8, upper_arm_L: 146, forearm_L: -108, hand_L: -20, rootY: 1, yaw: 36 }],
    [64, { ...WIN_STAND, torso: -87, neck: -14, head: -8, upper_arm_R: 150, forearm_R: -124, hand_R: 14, upper_arm_L: 150, forearm_L: -90, yaw: 34 }],
    // 转转手腕，握拳
    [74, { ...WIN_STAND, torso: -88, neck: -10, head: -6, upper_arm_R: 152, forearm_R: -120, hand_R: -22, upper_arm_L: 168, forearm_L: -70, yaw: 32 }],
    // 拳头拉开 → 砸进掌心（身子沉一下）
    [86, { ...WIN_STAND, torso: -92, neck: -4, upper_arm_R: 178, forearm_R: -112, upper_arm_L: 132, forearm_L: -70, hand_L: -30, yaw: 30 }],
    [91, { ...WIN_STAND, torso: -84, neck: -8, upper_arm_R: 134, forearm_R: -92, upper_arm_L: 128, forearm_L: -82, hand_L: -30, ...legs(76, 20, 100, 14), rootY: 3, yaw: 28 }],
    [96, { ...WIN_STAND, torso: -86, neck: -6, upper_arm_R: 136, forearm_R: -96, upper_arm_L: 130, forearm_L: -86, hand_L: -30, yaw: 28 }],
    [116, { ...WIN_STAND, torso: -92, neck: 6, head: 4, upper_arm_R: 138, forearm_R: -98, upper_arm_L: 132, forearm_L: -88, hand_L: -30, yaw: 28 }],
    [136, { ...GUARD, torso: -84, neck: -2, ...legs(68, 26, 108, 8), yaw: 10 }],
    [156, GUARD],
  ]),
  /**
   * 热身：垫着脚原地轻跳三下、甩松双手，低头仰头活动一下脖子，
   * 朝前空打一记刺拳接一记后手直拳，呼一口气，回到架势
   */
  menu_warmup: clip(176, false, [
    [0, GUARD],
    [10, { ...WIN_STAND, upper_arm_R: 170, forearm_R: -40, upper_arm_L: 184, forearm_L: -36, ...legs(72, 28, 104, 18), rootY: 4, yaw: 20 }],
    [16, { ...WIN_STAND, torso: -91, upper_arm_R: 176, forearm_R: -14, hand_R: 20, upper_arm_L: 190, forearm_L: -12, hand_L: 20, ...legs(84, 6, 96, 6), rootY: -12, yaw: 20 }],
    [22, { ...WIN_STAND, upper_arm_R: 168, forearm_R: -44, hand_R: -20, upper_arm_L: 182, forearm_L: -40, hand_L: -20, ...legs(72, 26, 104, 18), rootY: 3, yaw: 20 }],
    [28, { ...WIN_STAND, torso: -91, upper_arm_R: 176, forearm_R: -14, hand_R: 20, upper_arm_L: 190, forearm_L: -12, hand_L: 20, ...legs(84, 6, 96, 6), rootY: -12, yaw: 20 }],
    [34, { ...WIN_STAND, upper_arm_R: 168, forearm_R: -44, hand_R: -20, upper_arm_L: 182, forearm_L: -40, hand_L: -20, ...legs(72, 26, 104, 18), rootY: 3, yaw: 20 }],
    [40, { ...WIN_STAND, torso: -91, upper_arm_R: 176, forearm_R: -14, hand_R: 20, upper_arm_L: 190, forearm_L: -12, hand_L: 20, ...legs(84, 6, 96, 6), rootY: -9, yaw: 20 }],
    [47, { ...WIN_STAND, upper_arm_R: 172, forearm_R: -30, upper_arm_L: 186, forearm_L: -28, ...legs(74, 24, 102, 16), rootY: 3, yaw: 20 }],
    [56, { ...WIN_STAND, upper_arm_R: 176, forearm_R: -18, upper_arm_L: 188, forearm_L: -16, yaw: 22 }],
    // 活动脖子：低头 → 仰头 → 回正
    [68, { ...WIN_STAND, torso: -88, neck: -30, head: -18, upper_arm_R: 176, forearm_R: -18, upper_arm_L: 188, forearm_L: -16, yaw: 22 }],
    [82, { ...WIN_STAND, torso: -93, neck: 20, head: 14, upper_arm_R: 178, forearm_R: -14, upper_arm_L: 190, forearm_L: -12, yaw: 22 }],
    [92, { ...WIN_STAND, upper_arm_R: 176, forearm_R: -18, upper_arm_L: 188, forearm_L: -16, yaw: 20 }],
    // 抬手成架势，空打刺拳 + 后手直拳
    [102, { ...GUARD, torso: -82, upper_arm_R: 138, forearm_R: -118, upper_arm_L: 152, forearm_L: -142, yaw: 0 }],
    [106, { ...GUARD, torso: -76, upper_arm_R: 80, forearm_R: -2, upper_arm_L: 155, forearm_L: -142, rootX: 4, yaw: -8 }],
    [111, { ...GUARD, torso: -80, upper_arm_R: 132, forearm_R: -112, upper_arm_L: 160, forearm_L: -130, rootX: 2, yaw: 6 }],
    [116, { ...GUARD, torso: -66, neck: -14, upper_arm_R: 160, forearm_R: -130, upper_arm_L: 72, forearm_L: -4, ...legs(48, 44, 124, 6), rootX: 9, yaw: -24 }],
    [121, { ...GUARD, torso: -66, neck: -14, upper_arm_R: 160, forearm_R: -130, upper_arm_L: 74, forearm_L: -6, ...legs(48, 44, 124, 6), rootX: 9, yaw: -24 }],
    [132, { ...GUARD, torso: -82, upper_arm_R: 140, forearm_R: -114, upper_arm_L: 154, forearm_L: -136, yaw: 0 }],
    // 呼气：肩膀松下来再提起
    [148, { ...GUARD, torso: -86, neck: -8, upper_arm_R: 150, forearm_R: -84, upper_arm_L: 164, forearm_L: -100, ...legs(64, 40, 114, 12), rootY: 2, yaw: 6 }],
    [176, GUARD],
  ]),

  /** 投技：双手前伸抓 → 抓住（拆投窗口里定在这一帧）→ 拧身甩出 → 收回。打空时同样播完，破绽一目了然 */
  throw_f: clip(29, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -68, neck: -20, upper_arm_R: 78, forearm_R: -8, upper_arm_L: 88, forearm_L: -10, rootX: 6 }],
    [7, { ...GUARD, torso: -66, neck: -20, upper_arm_R: 82, forearm_R: -30, upper_arm_L: 92, forearm_L: -35, rootX: 8 }],
    [12, { ...GUARD, torso: -108, neck: 15, upper_arm_R: 190, forearm_R: -60, upper_arm_L: 205, forearm_L: -50, ...legs(40, 30, 115, 20), rootX: -2 }],
    [20, { ...GUARD, torso: -96, upper_arm_R: 165, upper_arm_L: 185 }],
    [29, GUARD],
  ]),
  /**
   * 后投抓住的那几帧（拆投窗口，帧数 = CHAR.throwTech）：把人往怀里一带、举过头顶，拧身转到背后那一边，
   * 转完正好是投出去的那一刻。被投方跟着从身前经头顶抡到身后（CLIP_META.throw_f 的 backHold.carry）。
   * 转到 140° 而不是 180°：站姿平时就朝镜头转开二十来度，翻面之后的站姿正好接得上
   */
  throw_b_hold: clip(8, false, [
    [0, { ...GUARD, torso: -66, neck: -20, upper_arm_R: 82, forearm_R: -30, upper_arm_L: 92, forearm_L: -35, rootX: 8, yaw: 0 }],
    [3, { ...GUARD, torso: -92, neck: 0, upper_arm_R: 20, forearm_R: -50, upper_arm_L: 30, forearm_L: -55, ...legs(55, 40, 110, 20), rootX: 2, yaw: 70 }],
    [6, { ...GUARD, torso: -70, neck: -12, upper_arm_R: 55, forearm_R: -20, upper_arm_L: 66, forearm_L: -24, ...legs(45, 46, 118, 12), rootX: 4, yaw: 130 }],
    [8, { ...GUARD, torso: -62, neck: -18, upper_arm_R: 70, forearm_R: -6, upper_arm_L: 82, forearm_L: -8, ...legs(42, 48, 120, 10), rootX: 4, yaw: 140 }],
  ]),
  /**
   * 后投投出去之后（只播判定结束以后的那一段，前面几帧用不到，照着 throw_f 写）：已经转过身了，
   * 双手朝新的前方甩直，然后收回来，就朝着那边站定——招式结束逻辑上正好翻面，不再转回来
   */
  throw_b: clip(29, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -68, neck: -20, upper_arm_R: 78, forearm_R: -8, upper_arm_L: 88, forearm_L: -10, rootX: 6 }],
    [6, { ...GUARD, torso: -66, neck: -20, upper_arm_R: 82, forearm_R: -30, upper_arm_L: 92, forearm_L: -35, rootX: 8, yaw: 0 }],
    [7, { ...GUARD, torso: -62, neck: -18, upper_arm_R: 70, forearm_R: -6, upper_arm_L: 82, forearm_L: -8, ...legs(42, 48, 120, 10), rootX: 4, yaw: 140 }],
    [12, { ...GUARD, torso: -58, neck: -20, upper_arm_R: 78, forearm_R: -4, upper_arm_L: 90, forearm_L: -6, ...legs(40, 50, 122, 8), rootX: 6, yaw: 140 }],
    [20, { ...GUARD, torso: -76, upper_arm_R: 120, forearm_R: -80, upper_arm_L: 140, forearm_L: -100, yaw: 140 }],
    [29, { ...GUARD, yaw: 140 }],
  ]),
  // ---------------- 指令投：出手 / 抓住期间（_hold，帧数 = grab.hold）/ 投出去之后。抓住期间投方顿帧，
  // 招式帧停在抓到的那一帧，所以招式片段从「发生」那一帧往后画的是投出去之后的动作

  /** 炎缚：侧身探出一只手（慢），抓到后引爆时手掌往前一推 */
  sp_flamegrab: clip(45, false, [
    [0, GUARD],
    [6, { ...GUARD, torso: -92, upper_arm_R: 170, forearm_R: -60, rootX: -4, yaw: 20 }],
    [12, { ...GUARD, torso: -70, neck: -12, upper_arm_R: 62, forearm_R: -6, hand_R: -30, upper_arm_L: 165, forearm_L: -90, ...legs(48, 30, 116, 12), rootX: 10 }],
    [15, { ...GUARD, torso: -74, neck: -10, upper_arm_R: 40, forearm_R: -4, hand_R: -40, upper_arm_L: 165, forearm_L: -90, ...legs(48, 30, 116, 12), rootX: 10 }],
    [19, { ...GUARD, torso: -62, neck: -18, upper_arm_R: 78, forearm_R: 0, hand_R: -60, upper_arm_L: 175, forearm_L: -60, ...legs(42, 30, 120, 14), rootX: 16 }],
    [30, { ...GUARD, torso: -70, upper_arm_R: 95, forearm_R: -30, rootX: 8 }],
    [45, GUARD],
  ]),
  /** 炎缚抓住的半秒：单手把人拎离地面，手臂绷直举高 */
  sp_flamegrab_hold: clip(30, false, [
    [0, { ...GUARD, torso: -70, neck: -12, upper_arm_R: 62, forearm_R: -6, hand_R: -30, upper_arm_L: 165, forearm_L: -90, ...legs(48, 30, 116, 12), rootX: 10 }],
    [8, { ...GUARD, torso: -78, neck: -6, upper_arm_R: 36, forearm_R: -4, hand_R: -40, upper_arm_L: 170, forearm_L: -95, ...legs(52, 26, 114, 10), rootX: 10 }],
    [30, { ...GUARD, torso: -76, neck: -8, upper_arm_R: 40, forearm_R: -4, hand_R: -40, upper_arm_L: 165, forearm_L: -90, ...legs(48, 30, 116, 12), rootX: 10 }],
  ]),
  /** 抱摔：压低扑上去拦腰抱住；摔完是向后弓着身子的桥，再翻起来 */
  sp_suplex: clip(44, false, [
    [0, GUARD],
    [5, { ...GUARD, torso: -52, neck: -28, upper_arm_R: 96, forearm_R: -20, upper_arm_L: 104, forearm_L: -30, ...legs(38, 50, 122, 18), rootX: 14 }],
    [8, { ...GUARD, torso: -150, neck: 30, upper_arm_R: 330, forearm_R: -20, upper_arm_L: 340, forearm_L: -20, ...legs(70, 60, 100, 50), rootX: -4 }],
    [18, { ...GUARD, torso: -146, neck: 26, upper_arm_R: 320, forearm_R: -30, upper_arm_L: 330, forearm_L: -30, ...legs(70, 60, 100, 50), rootX: -4 }],
    [30, { ...GUARD, torso: -96, neck: 0, upper_arm_R: 160, forearm_R: -70, upper_arm_L: 170, forearm_L: -80, ...legs(56, 50, 112, 20) }],
    [44, GUARD],
  ]),
  /** 抱摔抓住期间：抱紧 → 挺腰把人拔起来 → 向后弓身 */
  sp_suplex_hold: clip(20, false, [
    [0, { ...GUARD, torso: -52, neck: -28, upper_arm_R: 96, forearm_R: -20, upper_arm_L: 104, forearm_L: -30, ...legs(38, 50, 122, 18), rootX: 14 }],
    [5, { ...GUARD, torso: -58, neck: -24, upper_arm_R: 100, forearm_R: -70, upper_arm_L: 110, forearm_L: -80, ...legs(36, 60, 124, 26), rootX: 16 }],
    [12, { ...GUARD, torso: -100, neck: 6, upper_arm_R: 60, forearm_R: -80, upper_arm_L: 70, forearm_L: -90, ...legs(60, 30, 108, 16), rootX: 6 }],
    [20, { ...GUARD, torso: -150, neck: 30, upper_arm_R: 330, forearm_R: -20, upper_arm_L: 340, forearm_L: -20, ...legs(70, 60, 100, 50), rootX: -4 }],
  ]),
  /** 血杀：缩身蓄力 → 压低扑出去（判定期间一直张着爪）；抓到后（投出去之后）是最后一爪掀出去、收回来 */
  su_bloodkill: clip(57, false, [
    [0, GUARD],
    [5, { ...GUARD, torso: -56, neck: -24, upper_arm_R: 200, forearm_R: -30, upper_arm_L: 210, forearm_L: -20, ...legs(30, 70, 140, 20) }],
    [9, POUNCE],
    [22, POUNCE],
    [25, { ...MAUL, torso: -46, upper_arm_R: 40, forearm_R: 0, hand_R: 30, upper_arm_L: 50, forearm_L: 0, hand_L: 30 }],
    [40, { ...MAUL, torso: -66 }],
    [57, GUARD],
  ]),
  /** 血杀按住对手连抓：右、左、右、左，最后双爪举起来（接着投出去的那一爪） */
  su_bloodkill_hold: clip(44, false, [
    [0, POUNCE],
    [5, MAUL_RAISE_R],
    [9, MAUL_HIT_R],
    [14, MAUL_RAISE_L],
    [18, MAUL_HIT_L],
    [23, MAUL_RAISE_R],
    [27, MAUL_HIT_R],
    [32, MAUL_RAISE_L],
    [36, MAUL_HIT_L],
    [42, { ...MAUL, torso: -70, upper_arm_R: 210, forearm_R: -50, upper_arm_L: 218, forearm_L: -50 }],
    [44, { ...MAUL, torso: -70, upper_arm_R: 210, forearm_R: -50, upper_arm_L: 218, forearm_L: -50 }],
  ]),
  /**
   * 回受：双手在身前一上一下交替画圈（第 5~60 帧是吸收的架势，慢慢画一个完整的上下周期，往下画到大腿边），
   * 第 60 帧双手收到腰边蓄力，第 64 帧（放出大波动的前一帧）双掌并排往前推出去、掌心朝前，停一会儿再收回架势。
   * 吸满两下时招式直接跳到第 60 帧，所以动作也是从收手蓄力接下去
   */
  sp_mawashi: clip(90, false, [
    [0, GUARD],
    // 一个完整的上下周期：前手从上往下画到大腿边、后手从下往上，再各自画回来
    [5, { ...GUARD, torso: -84, upper_arm_R: 25, forearm_R: -75, hand_R: -30, upper_arm_L: 160, forearm_L: -20, hand_L: -10 }],
    [30, { ...GUARD, torso: -84, upper_arm_R: 160, forearm_R: -20, hand_R: -10, upper_arm_L: 25, forearm_L: -75, hand_L: -30 }],
    [54, { ...GUARD, torso: -84, upper_arm_R: 25, forearm_R: -75, hand_R: -30, upper_arm_L: 160, forearm_L: -20, hand_L: -10 }],
    [57, { ...GUARD, torso: -84, upper_arm_R: 60, forearm_R: -60, hand_R: -30, upper_arm_L: 80, forearm_L: -60, hand_L: -30 }],
    [61, {
      ...GUARD, torso: -96, upper_arm_R: 170, forearm_R: -120, upper_arm_L: 175, forearm_L: -130,
      ...legs(55, 40, 118, 10), rootX: -6,
    }],
    [64, {
      ...GUARD, torso: -68, upper_arm_R: 72, forearm_R: 0, hand_R: -70, upper_arm_L: 78, forearm_L: 0, hand_L: -70,
      ...legs(36, 54, 122, 8), rootX: 12,
    }],
    [80, {
      ...GUARD, torso: -68, upper_arm_R: 72, forearm_R: 0, hand_R: -70, upper_arm_L: 78, forearm_L: 0, hand_L: -70,
      ...legs(36, 54, 122, 8), rootX: 12,
    }],
    [90, GUARD],
  ]),
  /**
   * 骨头踢：蹲一下蹬地跳起来，身体转向镜头，前腿朝前上方抬起蹬出去、后腿折在身下，双臂朝两边张开（照参考图）；
   * 第 0~9 帧蹲下蓄力，第 10 帧离地，判定从第 13 帧一直到落地，姿势一直保持。高度由模拟决定（leap）
   */
  sp_bonekick: clip(51, false, [
    [0, GUARD],
    // 起跳前蹲下蓄力：沉得很低、双手往后收
    [4, { ...SQUAT, torso: -64, neck: -10, ...legs(20, 95, 95, 70), upper_arm_R: 175, forearm_R: -70, upper_arm_L: 200, forearm_L: -50 }],
    [9, { ...SQUAT, torso: -64, neck: -10, ...legs(20, 95, 95, 70), upper_arm_R: 175, forearm_R: -70, upper_arm_L: 200, forearm_L: -50 }],
    // 蹬地：后腿先伸直，再在空中反折收到前腿底下
    [11, { ...BONEKICK, torso: -110, thigh_R: 80, shin_R: 0, foot_R: 0 }],
    [13, BONEKICK],
    [46, BONEKICK],
    [51, { ...JUMP, yaw: 0 }],
  ]),
  /**
   * 扑袭（空中必杀技）：第 0~29 帧悬在空中蓄力——身子挺直、双爪收到身后、两腿蜷起，跟着翅膀一下一下往后扇微微起伏
   * （翅膀本身的扇动由渲染器按 wingFlap 转）；第 30 帧弹出去，身子前倾、双爪朝前张开、两腿收起来扑下去。
   * 高度由模拟决定，这里只管姿势。打中后接撑头翻越（sp_pounce_vault），扑空就这么落地
   */
  sp_pounce: clip(79, false, [
    [0, JUMP],
    [4, PULL],
    [9, PULL_UP],
    [14, PULL],
    [19, PULL_UP],
    [24, PULL],
    [29, { ...PULL, torso: -96, upper_arm_R: 175, upper_arm_L: 185 }],
    [32, { ...POUNCE, torso: -26, ...legs(-20, 125, 150, 75) }],
    [72, { ...POUNCE, torso: -26, ...legs(-20, 125, 150, 75) }],
    [79, JUMP],
  ]),
  /**
   * 扑袭打中后撑头翻越（帧数 = MoveData.vault.frames）：骨盆往前转一整圈。
   * 先探手按住头（转到 90°，身子横着），翻到倒立（180°，双臂笔直朝下撑在对手头顶，两腿朝天），
   * 再翻过去收腿（270°），转回来准备落地（360°）。手臂角度是相对躯干的，0 = 顺着躯干伸过头顶
   */
  sp_pounce_vault: clip(18, false, POUNCE_VAULT),
  fu_spinpalm_vault: clip(18, false, POUNCE_VAULT),
  /**
   * 回旋掌（疾轮突没打中后再按脚）：踢出去的右腿收回来往地上一踩、身子压低蓄力（f0~9），蹬直跳起（f10 离地），
   * 像忍者起跳那样抱成一团往前翻一整圈（骨盆 0 → 360，f14~28），展开双掌朝前扑下去（f30 起有判定），一直扑到落地
   */
  fu_spinpalm: clip(76, false, [
    [0, { ...SIDEKICK, pelvis: 0 }],
    [4, {
      ...GUARD, torso: -58, neck: -24, upper_arm_R: 205, forearm_R: -40, upper_arm_L: 220, forearm_L: -30,
      thigh_R: 30, shin_R: 85, foot_R: -115, thigh_L: 150, shin_L: 30, foot_L: -170, rootX: 10, pelvis: 0,
    }],
    [9, {
      ...GUARD, torso: -40, neck: -30, upper_arm_R: 215, forearm_R: -50, upper_arm_L: 230, forearm_L: -40,
      ...legs(95, 125, 120, 120), rootX: 12, pelvis: 0,
    }],
    [11, { ...JUMP, torso: -86, neck: -6, upper_arm_R: 250, forearm_R: -10, upper_arm_L: 265, forearm_L: -10, thigh_R: 100, shin_R: 0, foot_R: -10, thigh_L: 40, shin_L: 110, foot_L: -140, pelvis: 0 }],
    [14, { ...FLIP_TUCK, pelvis: 0 }],
    [19, { ...FLIP_TUCK, pelvis: 120 }],
    [24, { ...FLIP_TUCK, pelvis: 240 }],
    [28, { ...FLIP_TUCK, pelvis: 330 }],
    [31, { ...POUNCE, torso: -6, neck: -60, upper_arm_R: 30, forearm_R: -4, hand_R: -75, upper_arm_L: 40, forearm_L: -6, hand_L: -75, ...legs(-30, 130, 140, 85), pelvis: 360 }],
    [70, { ...POUNCE, torso: -6, neck: -60, upper_arm_R: 30, forearm_R: -4, hand_R: -75, upper_arm_L: 40, forearm_L: -6, hand_L: -75, ...legs(-30, 130, 140, 85), pelvis: 360 }],
    [76, { ...JUMP, pelvis: 360 }],
  ]),
  /** 重后仰（硬直 ≥ 28 帧的受击：扑袭、穿影投、回身踢……）：被打得整个上身往后仰、双手甩开，慢慢站回来 */
  hit_stagger: clip(40, false, [
    [0, GUARD],
    [4, {
      ...GUARD, torso: -128, neck: 32, head: 14, upper_arm_R: 230, forearm_R: -30,
      upper_arm_L: 245, forearm_L: -20, ...legs(40, 45, 112, 6), rootX: -10, yaw: 22,
    }],
    [24, {
      ...GUARD, torso: -122, neck: 26, head: 10, upper_arm_R: 215, forearm_R: -45,
      upper_arm_L: 232, forearm_L: -35, ...legs(42, 42, 112, 8), rootX: -8, yaw: 18,
    }],
    [40, GUARD],
  ]),
  /** 碎岳投：扑上去抓住；举过头顶之后跨步把人扔出去 */
  su_grave: clip(47, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -60, neck: -22, upper_arm_R: 88, forearm_R: -10, upper_arm_L: 96, forearm_L: -14, ...legs(40, 44, 120, 16), rootX: 12 }],
    [6, { ...GUARD, torso: -98, neck: 8, upper_arm_R: 6, forearm_R: -8, upper_arm_L: 14, forearm_L: -8, ...legs(56, 40, 116, 14), rootX: 0 }],
    [11, { ...GUARD, torso: -58, neck: -24, upper_arm_R: 84, forearm_R: 0, upper_arm_L: 92, forearm_L: 0, ...legs(34, 40, 130, 8), rootX: 22 }],
    [24, { ...GUARD, torso: -64, neck: -18, upper_arm_R: 110, forearm_R: -20, upper_arm_L: 118, forearm_L: -20, ...legs(36, 40, 128, 10), rootX: 20 }],
    [47, GUARD],
  ]),
  /** 碎岳投抓住期间：蹲下抄住 → 蹬腿挺身 → 双臂伸直把人举过头顶，稍微往后蓄一下 */
  su_grave_hold: clip(28, false, [
    [0, { ...GUARD, torso: -60, neck: -22, upper_arm_R: 88, forearm_R: -10, upper_arm_L: 96, forearm_L: -14, ...legs(40, 44, 120, 16), rootX: 12 }],
    [6, { ...GUARD, torso: -50, neck: -30, upper_arm_R: 110, forearm_R: -40, upper_arm_L: 118, forearm_L: -44, ...legs(30, 70, 128, 40), rootX: 14 }],
    [14, { ...GUARD, torso: -84, neck: 0, upper_arm_R: 40, forearm_R: -50, upper_arm_L: 48, forearm_L: -54, ...legs(52, 40, 116, 16), rootX: 4 }],
    [21, { ...GUARD, torso: -92, neck: 4, upper_arm_R: 2, forearm_R: -6, upper_arm_L: 10, forearm_L: -6, ...legs(58, 34, 114, 10), rootX: 0 }],
    [28, { ...GUARD, torso: -98, neck: 8, upper_arm_R: 6, forearm_R: -8, upper_arm_L: 14, forearm_L: -8, ...legs(56, 40, 116, 14), rootX: 0 }],
  ]),
  /** 天地摔：扑上去双手抓；没抓到就收回来 */
  su_skyfall: clip(50, false, [
    [0, GUARD],
    [4, SKYFALL_REACH0],
    [9, SKYFALL_REACH],
    [22, SKYFALL_REACH],
    [50, GUARD],
  ]),
  /** 天地摔抓到人、扔出去以后（帧号和 su_skyfall 一样）：从高处落下来，落地半蹲，再站起来 */
  su_skyfall_after: clip(50, false, [
    [0, GUARD],
    [4, SKYFALL_REACH0],
    [8, SKYFALL_REACH],
    [10, { ...SKYFALL_THROW, rootY: -250 }],
    [15, { ...SKYFALL_THROW, torso: -75, rootY: -215 }],
    [24, { ...JUMP, rootY: -60 }],
    [27, { ...SKYFALL_LAND }],
    [36, SKYFALL_LAND],
    [50, GUARD],
  ]),
  /** 天地摔抓住期间：蹲下抄住 → 推进器点火，双手把人举过头顶，原地转着圈往上冲（转四圈）→ 最高处往后一蓄，把人往前方扔出去 */
  su_skyfall_hold: clip(42, false, [
    [0, SKYFALL_REACH],
    [5, { ...GUARD, torso: -54, neck: -28, upper_arm_R: 100, forearm_R: -30, upper_arm_L: 108, forearm_L: -34, ...legs(30, 74, 124, 44), rootX: 10 }],
    [9, { ...SKYFALL_LIFT, rootY: -30 }],
    [33, { ...SKYFALL_LIFT, rootY: -250, yaw: 1440 }],
    [37, { ...SKYFALL_LIFT, torso: -102, neck: 10, upper_arm_R: -20, upper_arm_L: -12, rootY: -256, yaw: 1440 }],
    [42, { ...SKYFALL_THROW, rootY: -250, yaw: 1440 }],
  ]),
  /** 被抓住：失去平衡、身体被拽向对方 */
  thrown: clip(8, false, [
    [0, GUARD],
    [3, {
      ...GUARD, torso: -60, neck: -30, head: -10, upper_arm_R: 120, forearm_R: -60,
      upper_arm_L: 140, forearm_L: -70, ...legs(75, 40, 100, 30), rootX: -4, rootY: -4,
    }],
  ]),
  hit: clip(16, false, [
    [0, GUARD],
    [3, {
      ...GUARD, torso: -112, neck: 25, head: 10, upper_arm_R: 200, forearm_R: -40,
      upper_arm_L: 215, forearm_L: -20, ...legs(48, 35, 110, 10), rootX: -6, yaw: 18,
    }],
    [16, GUARD],
  ]),
  hit_crouch: clip(14, false, [
    [0, CROUCH],
    [3, { ...CROUCH, torso: -90, neck: 20, upper_arm_R: 170, forearm_R: -60, rootX: -4 }],
    [14, CROUCH],
  ]),
  block: clip(1, false, [
    [0, { ...GUARD, torso: -88, neck: 5, upper_arm_R: 115, forearm_R: -125, upper_arm_L: 120, forearm_L: -120, rootX: -2 }],
  ]),
  /** 被动「格挡」的防御：把盾立在身前 */
  block_shield: clip(1, false, [[0, SHIELD_BLOCK]]),
  block_shield_crouch: clip(1, false, [
    [0, { ...CROUCH, torso: -66, neck: 0, upper_arm_R: 52, forearm_R: -92, hand_R: -15, upper_arm_L: 110, forearm_L: -115 }],
  ]),
  block_crouch: clip(1, false, [
    [0, { ...CROUCH, torso: -62, upper_arm_R: 92, forearm_R: -125, upper_arm_L: 100, forearm_L: -120 }],
  ]),
  fall: clip(1, false, [
    [0, {
      ...GUARD, pelvis: -25, torso: -95, neck: 25, head: 10,
      upper_arm_R: 220, forearm_R: -20, upper_arm_L: 240, forearm_L: -10, ...legs(35, 40, 65, 30),
    }],
  ]),
  down: clip(1, false, [[0, DOWN]]),
  getup: clip(24, false, [
    [0, DOWN],
    [10, {
      ...DOWN, torso: -130, neck: -10, upper_arm_R: -110, forearm_R: 0, upper_arm_L: -100, forearm_L: 0,
      thigh_R: -25, shin_R: 120, foot_R: -95, thigh_L: -15, shin_L: 110, foot_L: -95,
    }],
    [18, CROUCH],
    [24, GUARD],
  ]),
};

/**
 * 旋风腿：腾空后身体前倾近水平、一条腿向后平伸，绕竖轴转两圈（yaw 0 → 720，每帧 36°）。
 * 转身只写 yaw，肢体姿势不用跟着变——画的时候按 yaw 横向压缩、翻面、对调前后层（rig.ts）。
 */
function spinKeys(): [number, Pose][] {
  const spin: Pose = {
    ...GUARD, torso: -25, neck: -25, head: -15,
    upper_arm_R: 20, forearm_R: -10, upper_arm_L: 150, forearm_L: -60,
    thigh_R: 178, shin_R: 0, foot_R: -15,
    thigh_L: 40, shin_L: 120, foot_L: -100, rootY: -70,
  };
  return [
    [0, GUARD],
    [4, { ...SQUAT, torso: -58, neck: -15, upper_arm_R: 150, forearm_R: -60, upper_arm_L: 170, forearm_L: -60, yaw: 0 }],
    [7, { ...spin, yaw: 108 }],
    [15, { ...spin, torso: -20, thigh_R: 182, rootY: -76, yaw: 396 }],
    [24, { ...spin, rootY: -62, yaw: 720 }],
    [29, { ...SQUAT, rootY: 0, yaw: 720 }],
    [35, { ...GUARD, yaw: 720 }],
  ];
}

/** 千刃舞：贴地滑行中伸直腿连转三圈（yaw 0 → 1080，每帧 72°），最后一圈把腿挑到头顶 */
/** 空旋刃：抱成球以后每 3 帧转 120°（每段不超过 120°，方向才不会反过来），一直转到第 65 帧（一般在这之前就落地或打满三下了） */
function spinBallKeys(): [number, Pose][] {
  const ball: Pose = {
    ...TUCK, torso: -30, neck: -45, head: -10, upper_arm_R: 95, forearm_R: -150, upper_arm_L: 105, forearm_L: -150,
    thigh_R: -70, shin_R: 160, foot_R: -90, thigh_L: -62, shin_L: 160, foot_L: -95,
  };
  const keys: [number, Pose][] = [[0, { ...JUMP, pelvis: 0 }], [3, { ...TUCK, pelvis: 60 }], [5, { ...ball, pelvis: 140 }]];
  let a = 140;
  for (let f = 8; f <= 65; f += 3) {
    a += 120;
    keys.push([f, { ...ball, pelvis: a }]);
  }
  keys.push([69, { ...ball, pelvis: a + 120 }]);
  return keys;
}

function thousandKeys(): [number, Pose][] {
  const whirl: Pose = {
    ...GUARD, torso: -98, neck: 8, upper_arm_R: 105, forearm_R: -15, upper_arm_L: 260, forearm_L: -20,
    thigh_R: 8, shin_R: 0, foot_R: -10, ...legsBack(96, 8), rootX: 4,
  };
  const high: Pose = { ...whirl, torso: -114, neck: 16, thigh_R: -48, foot_R: 5, rootX: 6, yaw: 1080 };
  return [
    [0, GUARD],
    [1, { ...GUARD, torso: -85, thigh_R: 40, shin_R: 70, foot_R: -60, ...legsBack(100, 10), yaw: 0 }],
    [3, { ...whirl, yaw: 144 }],
    [11, { ...whirl, thigh_R: 0, yaw: 720 }],
    [16, high],
    [20, high],
    [28, { ...GUARD, torso: -90, thigh_R: 20, shin_R: 80, foot_R: -60, ...legsBack(100, 5), yaw: 1080 }],
    [47, { ...GUARD, yaw: 1080 }],
  ];
}

function legsBack(t: number, s: number): Pose {
  return { thigh_L: t, shin_L: s, foot_L: -(t + s) };
}

/** b - a 的最短角度差，范围 [-180, 180) */
export function angleDiff(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

/** 两个角度之间走最短路径 */
export function lerpAngle(a: number, b: number, u: number): number {
  return a + angleDiff(a, b) * u;
}

// ---------------------------------------------------------------- 站姿叠加用的元数据

export type Limb = 'arm_R' | 'arm_L' | 'leg_R' | 'leg_L';

/** 蓄力姿势分几档（重狙：36 帧蓄满，每 3 帧一档） */
const CHARGE_STEPS = 12;

export interface ClipMeta {
  /**
   * stand / crouch：片段是「相对于空手道站姿 GUARD / CROUCH 的增量」，可叠加到任意站姿上；
   * absolute：整身绝对姿势（倒地等），不随站姿变化
   */
  ref: 'stand' | 'crouch' | 'absolute';
  /** 这些骨骼直接取片段里的值（不做增量），例如防御时手臂必须架在身前 */
  override?: readonly string[];
  /** absolute 片段在这段帧内逐渐过渡到站姿（起身结束时接回各自的站姿） */
  stanceIn?: readonly [number, number];
  /**
   * override 的淡入淡出（片段帧号）：[a, b] 内从增量过渡到直接取值，[c, d] 内再过渡回增量。
   * 片段首尾还是各自的站姿，中间（腾空、旋转）所有站姿都用同一个姿势。不写 = 全程直接取值
   */
  overrideIn?: readonly [number, number, number, number];
  /** 出招的肢体：生效帧前后用 IK 把它的末端拉进攻击判定框 */
  strike?: Limb;
  /**
   * 投技抓住期间（投方顿帧的那一段，见 MoveData.grab.hold）怎么演：
   * clip = 投方播的片段（帧数 = hold）；carry = 被投方的位置关键帧 [抓住后第几帧, x, y, 转多少度]，
   * x / y 是被投方脚底相对投方的位置（像素，x 朝投方面朝方向为正，y 向上），角度是绕骨盆转（正 = 头朝投方背后那边倒，90 = 横过来）。
   * 最后一个关键帧要和 grab.release 对上，投出去时才不跳。纯表现
   */
  grabHold?: { clip: string; carry: readonly (readonly [number, number, number, number])[]; burn?: boolean; jets?: readonly [number, number] };
  /** 中途换一只手 / 脚出招（多段招式）：从片段的第 from 帧起改用这个肢体 */
  strikeSteps?: readonly { from: number; limb: Limb }[];
  /** 后投（grab.back）抓到人、投出去之后改播这个片段（帧号一样）。没抓到照旧播自己 */
  backThrow?: string;
  /** 抓到人、投出去之后改播这个片段（帧号一样；天地摔投完从高处落下来）。没抓到照旧播自己 */
  afterGrab?: string;
  /** 后投（grab.back）抓住期间怎么演，格式和 grabHold 一样。没写就用 grabHold */
  backHold?: ClipMeta['grabHold'];
  /** 片段播完时人已经转过身去了（招式结束逻辑上正好翻面）：渲染器不再另外播翻面的转身过场 */
  turned?: boolean;
  /** 出招期间在身后画两道残影（表现层按前几帧的姿势再画一遍） */
  trail?: boolean;
  /**
   * 蓄力带着姿势走的招（重狙压枪）：蓄了多少，就换成 <片段>_c1 ~ _c<chargeSteps> 里对应的那一套
   *（<片段> 和 <片段>_flat 按比例混出来的，文件最后生成），松手以后也留在那一套
   */
  chargeSteps?: number;
  /** 判定生效时在出招的手前面甩出月牙形的鞭风（连鞭；判定框比手多够到 WHIP_REACH 像素） */
  whipWind?: boolean;
  /** 这只手抡过去时划出一道月牙形的手刀光（通臂劈）：从发生前 1 帧记到判定结束（头顶劈到身前那一段），之后几帧淡掉 */
  moonCut?: 'arm_R' | 'arm_L';
  /**
   * 片段名不是招式 id 时（站姿专属动作、装备换的动作）：帧号是照着哪一招的帧数据写的。
   * 实际出招的帧数不一样（被修正过、或别的招借用）时按它拉伸
   */
  timing?: string;
}

const ARMS = ['upper_arm_R', 'forearm_R', 'hand_R', 'upper_arm_L', 'forearm_L', 'hand_L'] as const;
const LEG_R = ['thigh_R', 'shin_R', 'foot_R'] as const;
const LEG_L = ['thigh_L', 'shin_L', 'foot_L'] as const;
const WHOLE = [...ARMS, ...LEG_R, ...LEG_L, 'torso', 'neck', 'head'] as const;

export const CLIP_META: Record<string, ClipMeta> = {
  crouch: { ref: 'crouch' },
  jump2: { ref: 'stand', override: ['pelvis'] },
  jump2_back: { ref: 'stand', override: ['pelvis'] },
  dg_roll: { ref: 'absolute' },
  tech_roll_b: { ref: 'absolute' },
  tech_roll_f: { ref: 'absolute' },
  pr_deflect: { ref: 'stand', override: ARMS },
  s_lp: { ref: 'stand', strike: 'arm_R' },
  s_hp: { ref: 'stand', strike: 'arm_L' },
  // 出拳期间整身直接取值（不受站姿影响），首尾过渡回各自的架势
  s_hp_wrist: { ref: 'stand', strike: 'arm_L', override: WHOLE, overrideIn: [0, 4, 22, 30] },
  s_lk: { ref: 'stand', strike: 'leg_R' },
  s_hk: { ref: 'stand', strike: 'leg_R' },
  c_lp: { ref: 'crouch', strike: 'arm_R' },
  c_hp: { ref: 'crouch', strike: 'arm_R' },
  c_lk: { ref: 'crouch', strike: 'leg_R' },
  c_hk: { ref: 'crouch', strike: 'leg_R' },
  // 第一下左脚，第 12 帧（判定框换成远的那个）起换右脚
  c_hk_ninja: { ref: 'crouch', strike: 'leg_L', strikeSteps: [{ from: 12, limb: 'leg_R' }] },
  c_hk_boxing: { ref: 'crouch', strike: 'arm_R' },
  // 身体横过来、手撑地：整身直接取值（所有站姿一样），首尾过渡回各自的蹲姿
  c_hk_heavy: { ref: 'crouch', strike: 'leg_R', override: WHOLE, overrideIn: [0, 6, 34, 46] },
  c_hk_waltz: { ref: 'crouch', strike: 'leg_R', trail: true },
  c_lp_claw: { ref: 'crouch', strike: 'arm_R' },
  s_lk_low: { ref: 'stand', strike: 'leg_R' },
  j_lk: { ref: 'stand', strike: 'leg_R' },
  j_hp: { ref: 'stand', strike: 'arm_R' },
  j_lp: { ref: 'stand', strike: 'arm_R' },
  j_hk: { ref: 'stand', strike: 'leg_R' },
  c_hp_sword: { ref: 'crouch', strike: 'arm_L', trail: true },
  j_hp_sword: { ref: 'stand', strike: 'arm_L', trail: true },
  c_lp_sword: { ref: 'crouch', strike: 'arm_L' },
  s_hp_waltz: { ref: 'stand', strike: 'leg_R' },
  c_hp_waltz: { ref: 'crouch', strike: 'leg_R' },
  c_hk_karate: { ref: 'crouch', strike: 'leg_L', trail: true },
  j_hk_karate: { ref: 'stand', strike: 'leg_R' },
  j_lp_ninja: { ref: 'stand', strike: 'arm_R' },
  j_hp_ninja: { ref: 'stand', strike: 'arm_R' },
  j_hp_boxing: { ref: 'stand', strike: 'arm_R' },
  j_lp_sword: { ref: 'stand', strike: 'arm_R' },
  // 没有判定框（剑气是飞行道具），手臂直接取片段的值，各站姿劈出来一样
  sp_wave_sword: { ref: 'stand', override: ARMS, trail: true },
  su_oath: { ref: 'stand', override: ARMS },
  // 飞膝用的是膝盖不是脚尖，不做对准（判定框就按动作里膝盖的位置定的）
  j_hk_ninja: { ref: 'stand' },
  jump_flip: { ref: 'stand', override: ['pelvis'] },
  jump_flip_back: { ref: 'stand', override: ['pelvis'] },
  jump_taichi: { ref: 'stand', override: WHOLE },
  sp_jiehuafa: { ref: 'stand', override: WHOLE },
  sp_wubian: { ref: 'stand', override: WHOLE, strike: 'arm_L' },
  sp_sibian: { ref: 'stand', override: WHOLE, strike: 'arm_L' },
  su_leifu: { ref: 'stand', override: WHOLE },
  sp_tongbi: { ref: 'stand', override: WHOLE, moonCut: 'arm_L' },
  sp_sanbian: { ref: 'stand', override: WHOLE, strike: 'arm_L' },
  s_hp_lianbian: { ref: 'stand', override: WHOLE, strike: 'arm_L', whipWind: true },
  walk_taichi: { ref: 'stand', override: [...LEG_R, ...LEG_L] },
  j_hk_heavy: { ref: 'stand', strike: 'leg_R' },
  j_hk_waltz: { ref: 'stand', strike: 'leg_R', override: ['pelvis'], trail: true },
  j_hp_waltz: { ref: 'stand', strike: 'arm_R', trail: true },
  j_lk_waltz: { ref: 'stand', strike: 'leg_R', strikeSteps: [{ from: 8, limb: 'leg_L' }] },
  cmd_elbow: { ref: 'stand', strike: 'arm_R' },
  cmd_stepkick: { ref: 'stand', strike: 'leg_R' },
  cmd_palm: { ref: 'stand', strike: 'arm_L' },
  s_lp_jab: { ref: 'stand', strike: 'arm_R', timing: 's_lp' },
  s_lk_push: { ref: 'stand', strike: 'leg_R', timing: 's_lk' },
  s_lp_thrust: { ref: 'stand', strike: 'arm_R', timing: 's_lp' },
  s_lk_slide: { ref: 'stand', strike: 'leg_R', timing: 's_lk' },
  s_lp_chop: { ref: 'stand', strike: 'arm_R', timing: 's_lp' },
  s_lp_hammer: { ref: 'stand', strike: 'arm_R', timing: 's_lp' },
  s_lk_stamp: { ref: 'stand', strike: 'leg_R', timing: 's_lk' },
  s_lp_palm: { ref: 'stand', strike: 'arm_R', timing: 's_lp' },
  s_lk_flick: { ref: 'stand', strike: 'leg_R', timing: 's_lk' },
  s_lp_taichi: { ref: 'stand', strike: 'arm_R', override: ARMS, overrideIn: [0, 2, 8, 15] },
  s_hp_taichi: { ref: 'stand', strike: 'arm_R', override: ARMS, overrideIn: [0, 3, 20, 29] },
  // 膝撞：出招的是膝盖不是脚尖，不写 strike（IK 拉的是脚尖）
  s_lk_taichi: { ref: 'stand', override: ARMS, overrideIn: [0, 2, 10, 18] },
  s_hk_taichi: { ref: 'stand', strike: 'leg_R', override: ARMS, overrideIn: [0, 3, 22, 32] },
  c_hk_taichi: { ref: 'crouch', strike: 'leg_R', override: ARMS, overrideIn: [0, 3, 26, 34] },
  c_hp_taichi: { ref: 'crouch', strike: 'arm_R', override: ARMS, overrideIn: [0, 2, 20, 29] },
  // 姿势和骨头踢一样整身取值（站姿不影响），蹬出去的是远侧那条腿
  j_hk_taichi: { ref: 'stand', strike: 'leg_L', override: WHOLE },
  cmd_overhead: { ref: 'stand', strike: 'arm_R' },
  throw_f: {
    ref: 'stand', override: ARMS, backThrow: 'throw_b',
    // 后投：抓住的那几帧拧身转过去，被投方从身前（+52）经头顶抡到身后（-52），和 landThrow 把人放到身后的位置对上
    backHold: { clip: 'throw_b_hold', carry: [[0, 52, 0, 0], [3, 26, 56, 70], [5, -16, 66, 130], [8, -52, 0, 170]] },
  },
  throw_b_hold: { ref: 'stand', override: ARMS, turned: true },
  throw_b: { ref: 'stand', override: ARMS, timing: 'throw_f', turned: true },
  sp_flamegrab: {
    ref: 'stand', override: ARMS,
    grabHold: { clip: 'sp_flamegrab_hold', carry: [[0, 52, 0, 0], [8, 76, 22, -10], [30, 76, 20, -8]], burn: true },
  },
  sp_flamegrab_hold: { ref: 'stand', override: ARMS },
  sp_suplex: {
    ref: 'stand', override: WHOLE, overrideIn: [0, 4, 34, 44],
    grabHold: { clip: 'sp_suplex_hold', carry: [[0, 52, 0, 0], [5, 40, 6, 0], [12, 24, 56, 50], [16, -10, 96, 110], [20, -62, 60, 165]] },
  },
  sp_suplex_hold: { ref: 'absolute' },
  su_grave: {
    ref: 'stand', override: WHOLE, overrideIn: [0, 3, 38, 47],
    grabHold: { clip: 'su_grave_hold', carry: [[0, 52, 0, 0], [6, 44, 4, 0], [14, 30, 70, 50], [21, 14, 146, 90], [28, 14, 150, 90]] },
  },
  su_grave_hold: { ref: 'absolute' },
  // 天地摔：对手被举过头顶跟着转圈往上冲，到最高处往前扔出去（最后一帧和 grab.release 对上）。抓到人之后改播 su_skyfall_after（从高处落下来）
  su_skyfall: {
    ref: 'stand', override: WHOLE, overrideIn: [0, 3, 40, 50], afterGrab: 'su_skyfall_after',
    grabHold: {
      clip: 'su_skyfall_hold',
      carry: [[0, 52, 0, 0], [5, 44, 6, 0], [9, 0, 180, 90], [13, 0, 217, 90], [17, 0, 253, 90], [21, 0, 290, 90], [25, 0, 327, 90], [29, 0, 363, 90], [33, 0, 400, 90], [37, -14, 410, 70], [42, 70, 330, 40]],
      jets: [7, 36],
    },
  },
  su_skyfall_after: { ref: 'stand', override: WHOLE, overrideIn: [0, 3, 40, 50] },
  su_skyfall_hold: { ref: 'absolute' },
  // 血杀：按住的时候对手被压得往后仰（头朝远离自己那边倒一点），最后一帧和 grab.release 对上
  su_bloodkill: {
    ref: 'stand', override: ARMS,
    grabHold: { clip: 'su_bloodkill_hold', carry: [[0, 52, 0, 0], [6, 58, 0, -14], [44, 58, 0, -16]] },
  },
  su_bloodkill_hold: { ref: 'stand', override: ARMS },
  sp_pounce: { ref: 'stand', override: ARMS },
  sp_mawashi: { ref: 'stand', override: ARMS },
  // 身体转向镜头：不走 IK，整身直接取值（所有站姿一样），首尾过渡回各自的架势。动作和判定框靠 karateAdvanced.test.ts 检查
  sp_bonekick: { ref: 'stand', override: WHOLE, overrideIn: [0, 4, 46, 51] },
  hit_stagger: { ref: 'stand' },
  sp_pounce_vault: { ref: 'stand', override: [...WHOLE, 'pelvis'] },
  // 回旋掌：身子转着跳起来，整身和站姿无关；打中后的撑头翻越和扑袭共用一个片段
  fu_spinpalm: { ref: 'stand', override: [...WHOLE, 'pelvis'], overrideIn: [0, 2, 70, 76], trail: true },
  fu_spinpalm_vault: { ref: 'stand', override: [...WHOLE, 'pelvis'] },
  thrown: { ref: 'stand', override: ARMS },
  sp_fireball: { ref: 'stand', override: ARMS },
  sp_shoulder_cannon: { ref: 'stand', override: ARMS },
  // 枪技：整身直接取值，起手和收招的几帧接回各自的站姿
  sp_gun_burst: { ref: 'stand', override: WHOLE, overrideIn: [0, 4, 34, 42] },
  sp_gun_snipe: { ref: 'stand', override: WHOLE, overrideIn: [0, 5, 37, 48], chargeSteps: CHARGE_STEPS },
  sp_gun_snipe_flat: { ref: 'stand', override: WHOLE, overrideIn: [0, 5, 37, 48], timing: 'sp_gun_snipe' },
  sp_gun_mag: { ref: 'stand', override: WHOLE, overrideIn: [0, 3, 38, 47] },
  sp_gun_air: { ref: 'stand', override: WHOLE, overrideIn: [0, 3, 23, 28] },
  su_gun_laser: { ref: 'stand', override: WHOLE, overrideIn: [0, 6, 88, 99] },
  sp_shuriken: { ref: 'stand', override: ARMS },
  s_hp_palm: { ref: 'stand', strike: 'arm_L', override: ARMS, overrideIn: [0, 2, 14, 22], timing: 's_hp_ninja' },
  s_hk_whirl: { ref: 'stand', strike: 'leg_R', timing: 's_hk_ninja' },
  su_shuriken: { ref: 'stand', override: ARMS },
  sp_backstab: { ref: 'stand', strike: 'arm_R', override: ARMS },
  sp_backkick: { ref: 'stand', override: [...ARMS, ...LEG_R, ...LEG_L, 'torso', 'neck', 'head'] },
  su_phase: { ref: 'stand', override: ARMS, overrideIn: [0, 1, 10, 14], trail: true },
  sp_shuriken_air: { ref: 'stand', override: ARMS },
  sp_uppercut: { ref: 'stand', strike: 'arm_R' },
  // 腾空旋转的姿势和站姿无关：整身直接取值，起跳和落地时淡入淡出
  sp_spinkick: { ref: 'stand', override: [...ARMS, ...LEG_R, ...LEG_L, 'torso', 'neck', 'head'], overrideIn: [0, 5, 29, 35] },
  fu_wheelspin: { ref: 'stand', strike: 'leg_R' },
  // 身体半转向镜头、或者一直在转：不写 strike（IK 在转身时不生效），整身直接取值，
  // 判定框对不对得上由 tests/facing.test.ts 单独检查
  sp_dropkick: { ref: 'stand', override: WHOLE, overrideIn: [0, 6, 34, 44] },
  sp_handspin: { ref: 'crouch', override: WHOLE, overrideIn: [0, 5, 29, 38] },
  su_thousand: { ref: 'stand', override: [...ARMS, ...LEG_R], overrideIn: [0, 3, 28, 40], trail: true },
  sp_clawrush: { ref: 'stand', strike: 'arm_R' },
  sp_sword_rise: { ref: 'stand', override: ARMS, trail: true },
  sp_blade_reflect: { ref: 'stand', override: WHOLE, overrideIn: [0, 6, 64, 82], trail: true },
  // 手臂直接取片段的值：拉剑蓄势时剑要横平，不能被站姿的手臂角度带歪
  sp_sword_thrust: { ref: 'stand', strike: 'arm_R', override: ARMS, overrideIn: [0, 4, 30, 42], trail: true },
  gc_repel: { ref: 'stand', strike: 'arm_R' },
  // 胜利动作：整身直接取值（所有站姿摆出来一样），开头几帧从各自的站姿过渡过去
  win_fist: { ref: 'stand', override: WHOLE, overrideIn: [0, 8, 9999, 10000] },
  win_cross: { ref: 'stand', override: WHOLE, overrideIn: [0, 10, 9999, 10000] },
  win_bow: { ref: 'stand', override: WHOLE, overrideIn: [0, 10, 9999, 10000] },
  win_flex: { ref: 'stand', override: WHOLE, overrideIn: [0, 10, 9999, 10000] },
  win_spin: { ref: 'stand', override: WHOLE, overrideIn: [0, 6, 9999, 10000] },
  // 主界面的待机小动作：中间整身直接取值（所有站姿做出来一样），首尾各十来帧接各自的站姿
  menu_gear: { ref: 'stand', override: WHOLE, overrideIn: [0, 12, 138, 156] },
  menu_warmup: { ref: 'stand', override: WHOLE, overrideIn: [0, 10, 150, 176] },
  // 连打时两只手轮流出，不能只让一只手对准判定框：双臂直接取值，不写 strike
  su_burst: { ref: 'stand', override: ARMS },
  // 肩撞：蓄力时侧身（yaw），判定帧转回正面，所以折在胸前的前手照常用 IK 对准判定框
  cmd_shoulder: { ref: 'stand', strike: 'arm_R' },
  su_quake: { ref: 'stand', strike: 'arm_R' },
  sp_wheelrush: { ref: 'stand', strike: 'leg_R' },
  sp_heeldrop: { ref: 'stand', strike: 'leg_R' },
  // 身子翻着转着出判定：整身和站姿无关（facing.test 检查判定帧脚在判定框里）
  sp_flipblade: { ref: 'stand', strike: 'leg_R', override: [...WHOLE, 'pelvis'], overrideIn: [0, 3, 30, 37], trail: true },
  sp_spinball: { ref: 'stand', override: [...WHOLE, 'pelvis'], overrideIn: [0, 3, 65, 69], trail: true },
  s_hp_hook: { ref: 'stand', strike: 'arm_L', timing: 's_hp' },
  c_hp_upper: { ref: 'crouch', strike: 'arm_R', timing: 'c_hp' },
  s_lk_spin: { ref: 'stand', strike: 'leg_R', timing: 's_lk' },
  s_hp_draw: { ref: 'stand', strike: 'arm_L', timing: 's_hp' },
  s_hk_stomp: { ref: 'stand', strike: 'leg_R', timing: 's_hk' },
  s_hk_glide: { ref: 'stand', strike: 'leg_R', timing: 's_hk' },
  s_lp_claw: { ref: 'stand', strike: 'arm_R', timing: 's_lp' },
  dg_afterimage: { ref: 'crouch', override: ARMS, overrideIn: [0, 2, 14, 22], trail: true },
  sp_parry: { ref: 'stand', override: ARMS },
  sp_shield_charge: { ref: 'stand', override: WHOLE, overrideIn: [0, 6, 60, 74] },
  fu_shield_leap: { ref: 'stand', override: WHOLE, overrideIn: [0, 2, 30, 38] },
  fu_crush: { ref: 'stand', override: WHOLE, overrideIn: [0, 3, 46, 56] },
  sp_wentian: {
    ref: 'stand', override: ARMS, trail: true, backThrow: 'sp_wentian_back',
    // 被挑住的人：在剑尖上（身前上方），跟着剑抡过头顶落到身后（和 impale.release 对上）
    grabHold: { clip: 'sp_wentian_hold', carry: [[0, 92, 128, -20], [8, 30, 205, 60], [15, -40, 185, 130], [22, -56, 130, 160]] },
  },
  sp_wentian_hold: { ref: 'stand', override: ARMS },
  sp_wentian_back: { ref: 'stand', override: ARMS },
  sp_suppress: { ref: 'stand', override: ARMS, trail: true },
  fx_suppress_quake: { ref: 'stand', override: WHOLE, overrideIn: [0, 1, 10, 19] },
  block_shield: { ref: 'stand', override: ARMS },
  block_shield_crouch: { ref: 'crouch', override: ARMS },
  hit_crouch: { ref: 'crouch' },
  block: { ref: 'stand', override: ARMS },
  block_crouch: { ref: 'crouch', override: ARMS },
  fall: { ref: 'absolute' },
  down: { ref: 'absolute' },
  getup: { ref: 'absolute', stanceIn: [10, 24] },
};

/** 片段在这一帧用哪个肢体出招（考虑 strikeSteps） */
export function strikeLimb(meta: ClipMeta, frame: number): Limb | undefined {
  let limb = meta.strike;
  for (const st of meta.strikeSteps ?? []) if (frame >= st.from) limb = st.limb;
  return limb;
}

export function clipMeta(name: string): ClipMeta {
  return CLIP_META[name] ?? { ref: 'stand' };
}

/** 增量片段的参照姿势（空手道站姿） */
export const REF_POSES: Record<'stand' | 'crouch', Pose> = { stand: GUARD, crouch: CROUCH };

export { legs };

export function sampleClip(c: Clip, frame: number): Pose {
  const t = c.loop ? ((frame % c.length) + c.length) % c.length : Math.min(Math.max(frame, 0), c.length);
  const keys = c.keys;
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].f <= t) i++;
  const k0 = keys[i];
  const k1 = keys[Math.min(i + 1, keys.length - 1)];
  if (k1 === k0 || k1.f === k0.f) return k0.pose;
  const u = (t - k0.f) / (k1.f - k0.f);
  const e = easeOf(k1.ease, u);
  const out: Pose = {};
  const names = new Set([...Object.keys(k0.pose), ...Object.keys(k1.pose)]);
  for (const n of names) {
    if (n === 'yaw') {
      // 转身角度：不取最短路径（转两圈就是 0 → 720），匀速，不做缓入缓出
      out[n] = (k0.pose[n] ?? 0) + ((k1.pose[n] ?? 0) - (k0.pose[n] ?? 0)) * u;
    } else if (n === 'rootX' || n === 'rootY') {
      out[n] = (k0.pose[n] ?? 0) + ((k1.pose[n] ?? 0) - (k0.pose[n] ?? 0)) * e;
    } else if (isShapeKey(n)) {
      // 伸缩、纵深角：不是角度，直接插值；没写的那一头是「没有」（伸缩 1、纵深 0）
      const a = k0.pose[n] ?? poseRest(n);
      out[n] = a + ((k1.pose[n] ?? poseRest(n)) - a) * e;
    } else {
      out[n] = lerpAngle(k0.pose[n] ?? restAngle(n), k1.pose[n] ?? restAngle(n), e);
    }
  }
  return out;
}

/** 两个姿势按 k（0 = a，1 = b）混：角度走最短路径，伸缩 / 纵深 / 位移直接插值，转身角度线性 */
function mixPose(a: Pose, b: Pose, k: number): Pose {
  const out: Pose = {};
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (n === 'yaw' || n === 'rootX' || n === 'rootY') out[n] = (a[n] ?? 0) + ((b[n] ?? 0) - (a[n] ?? 0)) * k;
    else if (isShapeKey(n)) out[n] = (a[n] ?? poseRest(n)) + ((b[n] ?? poseRest(n)) - (a[n] ?? poseRest(n))) * k;
    else out[n] = lerpAngle(a[n] ?? restAngle(n), b[n] ?? restAngle(n), k);
  }
  return out;
}

// 蓄力姿势：<片段> 和 <片段>_flat（关键帧的帧号一样）按档混出 _c1 ~ _cN，各自沿用原片段的设置
for (const [name, meta] of Object.entries(CLIP_META)) {
  const flat = CLIPS[`${name}_flat`];
  const base = CLIPS[name];
  if (!meta.chargeSteps || !flat || !base) continue;
  for (let i = 1; i <= meta.chargeSteps; i++) {
    const k = i / meta.chargeSteps;
    CLIPS[`${name}_c${i}`] = { ...base, keys: base.keys.map((key, j) => ({ ...key, pose: mixPose(key.pose, flat.keys[j].pose, k) })) };
    const { chargeSteps: _steps, ...rest } = meta;
    CLIP_META[`${name}_c${i}`] = { ...rest, timing: name };
  }
}
