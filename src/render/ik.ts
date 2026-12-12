import { angleDiff, lerpAngle, type Limb } from './animations';
import { solvePose, type Pose, type SolvedSkeleton } from './skeleton';

// 两骨解析 IK：已知肩/胯位置和目标点，直接算出上下两段的角度。
// 末端骨骼（手/脚）保持原来相对下段的角度，当作下段的刚性延伸。

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export const LIMB_CHAINS: Record<Limb, { upper: string; lower: string; end: string }> = {
  arm_R: { upper: 'upper_arm_R', lower: 'forearm_R', end: 'hand_R' },
  arm_L: { upper: 'upper_arm_L', lower: 'forearm_L', end: 'hand_L' },
  leg_R: { upper: 'thigh_R', lower: 'shin_R', end: 'foot_R' },
  leg_L: { upper: 'thigh_L', lower: 'shin_L', end: 'foot_L' },
};

/**
 * 关节活动范围（局部角度，度）：膝盖只能往前弯（小腿角为正），手肘只能往一个方向弯（前臂角为负）。
 * 站姿基准 + 动作增量叠出来的姿势可能超出这个范围（例如站姿本来就伸直的腿再叠加踢腿的伸展），
 * 不夹住的话关节会反折，IK 也会顺着反折的方向去解。
 */
export const JOINT_LIMITS: Record<string, readonly [number, number]> = {
  // 留一点余量（膝 5°、肘 8°，看不出来）：手脚要伸直才够得着判定框时，IK 的解会在 0 附近正负抖动
  shin_R: [-5, 170],
  shin_L: [-5, 170],
  forearm_R: [-170, 8],
  forearm_L: [-170, 8],
};

/** 各肢体关节自然的弯曲方向（下段局部角度的正负） */
const BEND: Record<Limb, 1 | -1> = { arm_R: -1, arm_L: -1, leg_R: 1, leg_L: 1 };

/** 把姿势里的膝、肘夹到活动范围内 */
export function limitJoints(pose: Pose): Pose {
  let out: Pose | null = null;
  for (const [bone, [lo, hi]] of Object.entries(JOINT_LIMITS)) {
    const v = pose[bone];
    if (v === undefined) continue;
    const a = angleDiff(0, v);
    const c = Math.min(hi, Math.max(lo, a));
    if (c !== v) (out ??= { ...pose })[bone] = c;
  }
  return out ?? pose;
}

export interface Point {
  x: number;
  y: number;
}

/** 肢体末端（手/脚尖）在骨盆坐标系中的位置 */
export function limbTip(sk: SolvedSkeleton, limb: Limb): Point {
  const e = sk[LIMB_CHAINS[limb].end];
  return { x: e.x + Math.cos(e.angle * RAD) * e.length, y: e.y + Math.sin(e.angle * RAD) * e.length };
}

/**
 * 让肢体末端到达 target（骨盆坐标系），weight 为 0–1 的混合权重。
 * 关节弯曲方向与原姿势保持一致（膝盖不会反折）。够不到时尽量伸直指向目标。
 */
export function reachTip(pose: Pose, limb: Limb, target: Point, weight: number): Pose {
  if (weight <= 0) return pose;
  const { upper, lower, end } = LIMB_CHAINS[limb];
  const sk = solvePose(pose);
  const u = sk[upper];
  const l = sk[lower];
  const e = sk[end];

  const parentAngle = u.angle - (pose[upper] ?? 0);
  // 下段 + 末端合成的「第二段」，在下段局部坐标系中
  const endLocal = (pose[end] ?? 0) * RAD;
  const vx = l.length + Math.cos(endLocal) * e.length;
  const vy = Math.sin(endLocal) * e.length;
  const L1 = u.length;
  const L2 = Math.hypot(vx, vy);
  const phi = Math.atan2(vy, vx) * DEG;

  const dx = target.x - u.x;
  const dy = target.y - u.y;
  const d = Math.min(L1 + L2 - 1e-3, Math.max(Math.abs(L1 - L2) + 1e-3, Math.hypot(dx, dy)));
  const base = Math.atan2(dy, dx) * DEG;
  const a = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)) * DEG;

  const solve = (sign: 1 | -1) => {
    const upperWorld = base + sign * a;
    const ex = u.x + Math.cos(upperWorld * RAD) * L1;
    const ey = u.y + Math.sin(upperWorld * RAD) * L1;
    const secondWorld = Math.atan2(target.y - ey, target.x - ex) * DEG;
    const lowerWorld = secondWorld - phi;
    return { upperLocal: upperWorld - parentAngle, lowerLocal: angleDiff(upperWorld, lowerWorld) };
  };
  // 选关节自然弯曲方向的解（不看原姿势的正负：伸直的腿角度在 0 附近，正负随站姿乱跳）
  const bend = BEND[limb];
  const s1 = solve(1);
  const s2 = solve(-1);
  const pick = Math.sign(s1.lowerLocal) === bend ? s1 : s2;

  return limitJoints({
    ...pose,
    [upper]: lerpAngle(pose[upper] ?? 0, pick.upperLocal, weight),
    [lower]: lerpAngle(pose[lower] ?? 0, pick.lowerLocal, weight),
  });
}
