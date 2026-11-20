import { restAngle, type Pose } from './skeleton';

// 关键帧动画。招式动画的帧号与 data/moves.ts 的帧数据一一对应：
// 例如 s_lp 的 startup = 4，则关键帧 f3 就是第一个出判定的姿势。

export interface Clip {
  length: number;
  loop: boolean;
  keys: { f: number; pose: Pose }[];
}

function clip(length: number, loop: boolean, keys: [number, Pose][]): Clip {
  return { length, loop, keys: keys.map(([f, pose]) => ({ f, pose })) };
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

const DOWN: Pose = {
  pelvis: 0, torso: 180, neck: -5, head: -5, rootX: 0,
  upper_arm_R: -170, forearm_R: 10, hand_R: 0,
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

const walkKey = (tR: number, sR: number, tL: number, sL: number): Pose => ({
  ...GUARD, torso: -78, ...legs(tR, sR, tL, sL),
});

/** 跑步：上身前倾、大步幅、手臂与腿反向摆动（前手 R 对应前腿 R 向后摆） */
const runKey = (tR: number, sR: number, tL: number, sL: number, armR: number, armL: number, rootY = 0): Pose => ({
  ...GUARD, torso: -58, neck: -22,
  upper_arm_R: armR, forearm_R: -95, upper_arm_L: armL, forearm_L: -95,
  ...legs(tR, sR, tL, sL), rootY,
});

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
    [3, { ...GUARD, torso: -76, upper_arm_R: 80, forearm_R: -2, upper_arm_L: 155, rootX: 4 }],
    [5, { ...GUARD, torso: -76, upper_arm_R: 80, forearm_R: -2, upper_arm_L: 155, rootX: 4 }],
    [13, GUARD],
  ]),
  s_hp: clip(27, false, [
    [0, GUARD],
    [4, { ...GUARD, torso: -88, upper_arm_L: 175, forearm_L: -150, upper_arm_R: 140, forearm_R: -110, rootX: -4 }],
    [7, {
      ...GUARD, torso: -62, neck: -20, upper_arm_L: 58, forearm_L: 0,
      upper_arm_R: 150, forearm_R: -140, ...legs(45, 50, 118, 10), rootX: 14,
    }],
    [10, {
      ...GUARD, torso: -62, neck: -20, upper_arm_L: 58, forearm_L: 0,
      upper_arm_R: 150, forearm_R: -140, ...legs(45, 50, 118, 10), rootX: 14,
    }],
    [27, GUARD],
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
      upper_arm_R: 150, forearm_R: -60, upper_arm_L: 190, forearm_L: -40, ...legsBack(95, 5),
    }],
    [12, {
      ...GUARD, torso: -118, neck: 15, thigh_R: -40, shin_R: 0, foot_R: 10,
      upper_arm_R: 150, forearm_R: -60, upper_arm_L: 190, forearm_L: -40, ...legsBack(95, 5),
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

  // ---------------- 特殊技 / 必杀技
  cmd_overhead: clip(36, false, [
    [0, GUARD],
    [12, {
      ...GUARD, torso: -105, upper_arm_R: -40, forearm_R: -30, upper_arm_L: -30, forearm_L: -30,
      ...legs(50, 30, 110, 20), rootY: -14,
    }],
    [19, {
      ...GUARD, torso: -50, neck: -20, upper_arm_R: 100, forearm_R: 0, upper_arm_L: 105, forearm_L: 0,
      ...legs(40, 50, 125, 5), rootX: 10, rootY: 0,
    }],
    [22, {
      ...GUARD, torso: -50, neck: -20, upper_arm_R: 100, forearm_R: 0, upper_arm_L: 105, forearm_L: 0,
      ...legs(40, 50, 125, 5), rootX: 10, rootY: 0,
    }],
    [36, GUARD],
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

  /** 投技：双手前伸抓 → 抓住（拆投窗口里定在这一帧）→ 拧身甩出 → 收回。打空时同样播完，破绽一目了然 */
  throw_f: clip(29, false, [
    [0, GUARD],
    [3, { ...GUARD, torso: -68, neck: -20, upper_arm_R: 78, forearm_R: -8, upper_arm_L: 88, forearm_L: -10, rootX: 6 }],
    [7, { ...GUARD, torso: -66, neck: -20, upper_arm_R: 82, forearm_R: -30, upper_arm_L: 92, forearm_L: -35, rootX: 8 }],
    [12, { ...GUARD, torso: -108, neck: 15, upper_arm_R: 190, forearm_R: -60, upper_arm_L: 205, forearm_L: -50, ...legs(40, 30, 115, 20), rootX: -2 }],
    [20, { ...GUARD, torso: -96, upper_arm_R: 165, upper_arm_L: 185 }],
    [29, GUARD],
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
      upper_arm_L: 215, forearm_L: -20, ...legs(48, 35, 110, 10), rootX: -6,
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

/** 旋风腿：踢出的腿在前后两侧交替，经过头顶，看起来像在原地旋转 */
function spinKeys(): [number, Pose][] {
  const air = { ...GUARD, torso: -90, neck: 0, upper_arm_R: 170, forearm_R: 0, upper_arm_L: 0, forearm_L: 0, thigh_L: 100, shin_L: 60, foot_L: -160, rootY: -38 };
  const front: Pose = { ...air, thigh_R: -5, shin_R: 0, foot_R: 0 };
  const back: Pose = { ...air, thigh_R: 185, shin_R: 0, foot_R: 0, upper_arm_R: 0, upper_arm_L: 170 };
  return [
    [0, GUARD],
    [5, { ...GUARD, torso: -90, thigh_R: -10, shin_R: 100, foot_R: -60, rootY: -20 }],
    [7, front], [11, back], [15, front], [19, back], [22, front],
    [28, { ...SQUAT, rootY: 0 }],
    [35, GUARD],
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
  /** 出招的肢体：生效帧前后用 IK 把它的末端拉进攻击判定框 */
  strike?: Limb;
}

const ARMS = ['upper_arm_R', 'forearm_R', 'hand_R', 'upper_arm_L', 'forearm_L', 'hand_L'] as const;

export const CLIP_META: Record<string, ClipMeta> = {
  crouch: { ref: 'crouch' },
  jump2: { ref: 'stand', override: ['pelvis'] },
  dg_roll: { ref: 'absolute' },
  pr_deflect: { ref: 'stand', override: ARMS },
  s_lp: { ref: 'stand', strike: 'arm_R' },
  s_hp: { ref: 'stand', strike: 'arm_L' },
  s_lk: { ref: 'stand', strike: 'leg_R' },
  s_hk: { ref: 'stand', strike: 'leg_R' },
  c_lp: { ref: 'crouch', strike: 'arm_R' },
  c_hp: { ref: 'crouch', strike: 'arm_R' },
  c_lk: { ref: 'crouch', strike: 'leg_R' },
  c_hk: { ref: 'crouch', strike: 'leg_R' },
  c_lp_claw: { ref: 'crouch', strike: 'arm_R' },
  s_lk_low: { ref: 'stand', strike: 'leg_R' },
  j_lk: { ref: 'stand', strike: 'leg_R' },
  j_hp: { ref: 'stand', strike: 'arm_R' },
  cmd_overhead: { ref: 'stand', strike: 'arm_R' },
  throw_f: { ref: 'stand', override: ARMS },
  thrown: { ref: 'stand', override: ARMS },
  sp_fireball: { ref: 'stand', override: ARMS },
  sp_uppercut: { ref: 'stand', strike: 'arm_R' },
  sp_spinkick: { ref: 'stand', override: ARMS },
  sp_clawrush: { ref: 'stand', strike: 'arm_R' },
  sp_parry: { ref: 'stand', override: ARMS },
  hit_crouch: { ref: 'crouch' },
  block: { ref: 'stand', override: ARMS },
  block_crouch: { ref: 'crouch', override: ARMS },
  fall: { ref: 'absolute' },
  down: { ref: 'absolute' },
  getup: { ref: 'absolute', stanceIn: [10, 24] },
};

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
  const e = u * u * (3 - 2 * u);
  const out: Pose = {};
  const names = new Set([...Object.keys(k0.pose), ...Object.keys(k1.pose)]);
  for (const n of names) {
    if (n === 'rootX' || n === 'rootY') {
      out[n] = (k0.pose[n] ?? 0) + ((k1.pose[n] ?? 0) - (k0.pose[n] ?? 0)) * e;
    } else {
      out[n] = lerpAngle(k0.pose[n] ?? restAngle(n), k1.pose[n] ?? restAngle(n), e);
    }
  }
  return out;
}
