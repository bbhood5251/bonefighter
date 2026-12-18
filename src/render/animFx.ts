import { lerpAngle, type Clip, type Limb } from './animations';
import { LIMB_CHAINS } from './ik';
import { isShapeKey, poseRest, restAngle, type Pose, type SolvedSkeleton } from './skeleton';

// 动作表现的三项加强（样品，只影响画面，不碰判定框和帧数据）：
// 1. 插值方式：每个关键帧可以写「从上一个关键帧到这里怎么走」，不写 = 原来的缓入缓出
// 2. 伸缩、纵深角：已经做进姿势数据本身（骨骼名_len / 骨骼名_dep，见 skeleton.ts 的 Pose），这里照普通的值插值
// 3. 涂抹帧：肢体挥得最快的那几帧，在它后面补几个半透明的残影（smearGhosts 给出该补在哪几个时刻）
// 对比页见 animfx.html（src/dev/animFxCheck.ts）。

/**
 * smooth = 缓入缓出（原来的）；linear = 匀速；in = 慢起、最后一下猛地到位（出招）；
 * out = 一下出去、慢慢停住（收招、蓄力）；hold = 停在上一个姿势，到这一帧直接跳过来；
 * over = 冲过头一点再弹回来
 */
export type Ease = 'smooth' | 'linear' | 'in' | 'out' | 'hold' | 'over';

export interface FxKey {
  f: number;
  pose: Pose;
  /** 从上一个关键帧到这一个怎么走 */
  ease?: Ease;
}

export interface FxClip {
  length: number;
  loop: boolean;
  keys: FxKey[];
}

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

function span(c: FxClip, frame: number): { k0: FxKey; k1: FxKey; u: number } {
  const t = c.loop ? ((frame % c.length) + c.length) % c.length : Math.min(Math.max(frame, 0), c.length);
  const keys = c.keys;
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].f <= t) i++;
  const k0 = keys[i];
  const k1 = keys[Math.min(i + 1, keys.length - 1)];
  return { k0, k1, u: k1.f === k0.f ? 0 : (t - k0.f) / (k1.f - k0.f) };
}

/** 和 sampleClip 一样取姿势，只是每段按关键帧写的方式走 */
export function sampleFx(c: FxClip, frame: number): Pose {
  const { k0, k1, u } = span(c, frame);
  if (k1 === k0 || k1.f === k0.f) return k0.pose;
  const e = easeOf(k1.ease, u);
  const out: Pose = {};
  for (const n of new Set([...Object.keys(k0.pose), ...Object.keys(k1.pose)])) {
    // 转身角度照旧匀速、不取最短路径
    if (n === 'yaw') out[n] = (k0.pose[n] ?? 0) + ((k1.pose[n] ?? 0) - (k0.pose[n] ?? 0)) * u;
    else if (n === 'rootX' || n === 'rootY') out[n] = (k0.pose[n] ?? 0) + ((k1.pose[n] ?? 0) - (k0.pose[n] ?? 0)) * e;
    else if (isShapeKey(n)) out[n] = (k0.pose[n] ?? poseRest(n)) + ((k1.pose[n] ?? poseRest(n)) - (k0.pose[n] ?? poseRest(n))) * e;
    else out[n] = lerpAngle(k0.pose[n] ?? restAngle(n), k1.pose[n] ?? restAngle(n), e);
  }
  return out;
}

/**
 * 换成普通片段：每一帧一个关键帧，整数帧上和 sampleFx 完全一样。
 * 这样站姿叠加（stancePose）那一套不用改就能播带插值方式的片段
 */
export function bakeClip(c: FxClip): Clip {
  const keys = [];
  for (let f = 0; f <= c.length; f++) keys.push({ f, pose: sampleFx(c, f) });
  return { length: c.length, loop: c.loop, keys };
}

const RAD = Math.PI / 180;

function tip(sk: SolvedSkeleton, bone: string): [number, number] {
  const b = sk[bone];
  return [b.x + Math.cos(b.angle * RAD) * b.length, b.y + Math.sin(b.angle * RAD) * b.length];
}

/** 两个姿势之间，出招那只手 / 脚的末端挪了多少像素（ox / oy = 骨盆自己挪了多少） */
export function tipSpeed(prev: SolvedSkeleton, now: SolvedSkeleton, limb: Limb, ox = 0, oy = 0): number {
  const a = tip(prev, LIMB_CHAINS[limb].end);
  const b = tip(now, LIMB_CHAINS[limb].end);
  return Math.hypot(b[0] - a[0] + ox, b[1] - a[1] + oy);
}

/**
 * 残影用的姿势：身体照现在的摆，只有出招的那条手臂 / 腿回到早一点的方向。
 * 这样残影的身体正好被本体盖住，露出来的只有那条肢体划过的几道影子
 */
export function smearPose(now: Pose, nowSk: SolvedSkeleton, early: Pose, earlySk: SolvedSkeleton, limb: Limb): Pose {
  const c = LIMB_CHAINS[limb];
  const parent = limb.startsWith('arm') ? 'torso' : 'pelvis';
  return { ...now, [c.upper]: earlySk[c.upper].angle - nowSk[parent].angle, [c.lower]: early[c.lower] ?? restAngle(c.lower), [c.end]: early[c.end] ?? restAngle(c.end) };
}

/** 一帧里手脚末端挪了超过这么多像素才补残影 */
export const SMEAR_SPEED = 30;

/**
 * 涂抹帧的残影：这一帧挥得够快时，返回要补画的几个时刻（往回退多少帧）和各自的不透明度；不够快 = 空。
 * 越早的越淡，画在本体后面
 */
export function smearGhosts(speed: number): { back: number; alpha: number }[] {
  if (speed < SMEAR_SPEED) return [];
  const k = Math.min(1, (speed - SMEAR_SPEED) / SMEAR_SPEED + 0.5);
  return [
    { back: 0.75, alpha: 0.16 * k },
    { back: 0.5, alpha: 0.26 * k },
    { back: 0.25, alpha: 0.4 * k },
  ];
}
