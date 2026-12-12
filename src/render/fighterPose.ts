import { CHAR } from '../data/character';
import { hitboxesAt } from '../data/moves';
import { moveOf, type FighterBuild } from '../logic/build';
import { SUB } from '../logic/fixed';
import type { Fighter } from '../logic/types';
import { CLIPS, angleDiff, clipMeta, strikeLimb } from './animations';
import { animate, type AnimRates } from './animator';
import { LIMB_CHAINS, limbTip, reachTip, type Point } from './ik';
import { lowestPoint, solvePose, type Pose, type SolvedSkeleton } from './skeleton';
import { stancePose, stanceTurn, walkClip, type Stance } from './stances';

// 角色最终姿势 = 站姿 + 动作增量 → 贴地 → 出招肢体 IK 对准判定框。
// 坐标约定：骨盆坐标系 x 向前、y 向下；「局部坐标」x 向前、y 为离脚底的高度（与判定框一致）。

/** 空中姿势时骨盆离逻辑 y 的高度 */
export const AIR_HIP = 72;
/** IK 把末端拉进判定框时，离框边留的余量（像素） */
const BOX_MARGIN = 4;

export interface FighterPose {
  pose: Pose;
  sk: SolvedSkeleton;
  /** 骨盆相对脚底原点的前向偏移 */
  px: number;
  /** 骨盆离脚底的高度 */
  py: number;
  /** 转身角度（度），画的时候交给 drawRig */
  yaw: number;
}

/** force：不看逻辑状态，直接播这个片段（胜利动作用） */
export function poseFighter(f: Fighter, build: FighterBuild, st: Stance, force?: { clip: string; frame: number }): FighterPose {
  const a = force && CLIPS[force.clip] ? { ...force, grounded: true, move: false } : animate(f, walkRates(st, build), build, st.clips, st.jump, walkClip(st));
  let pose = stancePose(st, a.clip, a.frame);
  let sk = solvePose(pose);
  const px = pose.rootX ?? 0;
  const py = (a.grounded ? lowestPoint(sk) : AIR_HIP) - (pose.rootY ?? 0);
  // 实际的转身角度：站姿平时就朝镜头转开一点，再加上片段自己的
  const yaw = stanceTurn(st, a.clip, a.frame, pose.yaw ?? 0);

  if (a.clip === walkClip(st) && (f.state === 'walkF' || f.state === 'walkB')) {
    pose = plantFoot(f, build, st, pose, sk);
    sk = solvePose(pose);
  }

  const strike = strikeLimb(clipMeta(a.clip), a.frame);
  if (strike && f.move && a.move) {
    const m = moveOf(build, f.move.id);
    const box = hitboxesAt(m, f.move.frame)[0];
    // IK 在没转身的姿势上算。转开 45° 以内照常对准判定框（站姿平时就斜着），再往后逐渐减弱，背对时不硬拉
    const w = strikeWeight(f.move.frame, m.startup, m.active) * Math.min(1, Math.max(0, Math.cos((yaw * Math.PI) / 180) * 1.42));
    if (box && w > 0) {
      const tip = limbTip(sk, strike);
      // 转到局部坐标，夹进判定框，再转回骨盆坐标。
      // 手持武器时对准的是武器尖端（手沿 weaponDir 的方向延伸 weapon 像素；不写方向就是水平朝前），手本身停在框外
      const reach = m.weapon ?? 0;
      const dir = ((m.weaponDir ?? 0) * Math.PI) / 180;
      const rx = reach * Math.cos(dir);
      // 往下指：剑尖比手低
      const ry = reach * Math.sin(dir);
      const lx = tip.x + px + rx;
      const ly = py - tip.y - ry;
      const mx = Math.min(BOX_MARGIN, box.w / 2 - 1);
      const my = Math.min(BOX_MARGIN, box.h / 2 - 1);
      const tx = Math.min(box.x + box.w - mx, Math.max(box.x + mx, lx));
      const ty = Math.min(box.y + box.h - my, Math.max(box.y + my, ly));
      if (tx !== lx || ty !== ly) {
        const target: Point = { x: tx - rx - px, y: py - (ty + ry) };
        pose = reachTip(pose, strike, target, w);
        sk = solvePose(pose);
      }
      if (reach > 0) {
        // 武器沿手的方向伸出：把手转到武器该指的方向（默认放平指向前方），剑尖才真的落在「手 + weapon」处
        const end = LIMB_CHAINS[strike].end;
        pose = { ...pose, [end]: (pose[end] ?? 0) + w * angleDiff(sk[end].angle, m.weaponDir ?? 0) };
        sk = solvePose(pose);
      }
    }
  }
  // 撑头翻越（扑袭打中后）：翻到上面那几帧，双手按在对手头顶（翻越开始时记下的那一点）
  const v = f.move?.vault;
  if (v && !force) {
    const w = vaultGrip(v.t);
    if (w > 0) {
      const k = 100 / build.sizePct;
      const lx = (((v.hx - f.x) * f.facing) / SUB) * k;
      const ly = ((v.hy - f.y) / SUB) * k;
      for (const limb of ['arm_R', 'arm_L'] as const) pose = reachTip(pose, limb, { x: lx - px, y: py - ly }, w);
      sk = solvePose(pose);
    }
  }
  return { pose, sk, px, py, yaw };
}

/** 撑头翻越时双手按头的权重：第 4~6 帧伸手按上去，按到第 11 帧，13 帧前松开 */
export function vaultGrip(t: number): number {
  if (t <= 4 || t >= 13) return 0;
  if (t < 6) return (t - 4) / 2;
  if (t <= 11) return 1;
  return (13 - t) / 2;
}

/** 判定生效前 3 帧逐渐对准，生效期间完全对准，收招后 4 帧内放开 */
export function strikeWeight(frame: number, startup: number, active: number): number {
  const s0 = startup - 1;
  const s1 = s0 + active;
  if (frame < s0) return Math.max(0, 1 - (s0 - frame) / 3);
  if (frame < s1) return 1;
  return Math.max(0, 1 - (frame - s1 + 1) / 4);
}

// ---------------------------------------------------------------- 走路与步幅同步

const strideCache = new Map<string, number>();

/** 站姿下走路动画「着地脚」每帧相对骨盆后移的距离（像素/动画帧） */
export function walkStride(st: Stance): number {
  const hit = strideCache.get(st.id);
  if (hit !== undefined) return hit;
  const L = CLIPS[walkClip(st)].length;
  let sum = 0;
  let n = 0;
  let prev: { foot: string; x: number } | null = null;
  for (let t = 0; t <= L; t++) {
    const planted = plantedFoot(solvePose(stancePose(st, walkClip(st), t)));
    if (prev && prev.foot === planted.foot) {
      sum += Math.abs(planted.x - prev.x);
      n++;
    }
    prev = planted;
  }
  const v = n ? sum / n : 1;
  strideCache.set(st.id, v);
  return v;
}

/** 两只脚中较低（踩地）的那只，返回它在骨盆坐标系的水平位置 */
export function plantedFoot(sk: SolvedSkeleton): { foot: string; x: number; y: number } {
  const pick = (name: string) => {
    const b = sk[name];
    const tipY = b.y + Math.sin((b.angle * Math.PI) / 180) * b.length;
    const tipX = b.x + Math.cos((b.angle * Math.PI) / 180) * b.length;
    return { foot: name, x: (b.x + tipX) / 2, y: Math.max(b.y, tipY) };
  };
  const r = pick('foot_R');
  const l = pick('foot_L');
  return r.y >= l.y ? r : l;
}

function walkRates(st: Stance, b: FighterBuild): AnimRates {
  const stride = walkStride(st);
  return {
    fwd: b.walkFwd / SUB / stride,
    back: b.walkBack / SUB / stride,
    // 跑得快，摆腿就快；后跳动画拉伸到实际的后跳帧数
    run: b.runSpeed / CHAR.runSpeed,
    backdash: CLIPS.backdash.length / b.backdashFrames,
  };
}

// ---------------------------------------------------------------- 踩地脚锁定

const TABLE_STEP = 0.25;
const tableCache = new Map<string, { foot: string[]; x: number[] }>();

/** 预先采样一个走路循环：每个时刻哪只脚着地、它在骨盆坐标系的水平位置 */
function walkTable(st: Stance): { foot: string[]; x: number[] } {
  let t = tableCache.get(st.id);
  if (t) return t;
  t = { foot: [], x: [] };
  for (let tau = 0; tau < CLIPS[walkClip(st)].length; tau += TABLE_STEP) {
    const p = plantedFoot(solvePose(stancePose(st, walkClip(st), tau)));
    t.foot.push(p.foot);
    t.x.push(p.x);
  }
  tableCache.set(st.id, t);
  return t;
}

function sampleTable(t: { foot: string[]; x: number[] }, tau: number): { foot: string; x: number } {
  const L = t.foot.length * TABLE_STEP;
  const i = Math.round((((tau % L) + L) % L) / TABLE_STEP) % t.foot.length;
  return { foot: t.foot[i], x: t.x[i] };
}

/**
 * 走路时把着地脚钉在地面上：找到这只脚落地的时刻，算出从那时起角色移动的距离，
 * 用 IK 把脚放回落地点（骨盆坐标系里它应随角色前进而等速后移）。只依赖 stateFrame，无需额外状态。
 */
function plantFoot(f: Fighter, b: FighterBuild, st: Stance, pose: Pose, sk: SolvedSkeleton): Pose {
  const fwd = f.state === 'walkF';
  const rates = walkRates(st, b);
  const rate = fwd ? rates.fwd : rates.back;
  const dir = fwd ? 1 : -1;
  const speed = (fwd ? b.walkFwd : -b.walkBack) / SUB;
  const table = walkTable(st);
  const s = f.stateFrame;
  const cur = sampleTable(table, dir * s * rate);

  // 往回找这只脚开始着地的时刻（真实帧）
  const ds = TABLE_STEP / rate;
  const maxBack = CLIPS[walkClip(st)].length / rate;
  let s0 = s;
  while (s0 - ds >= 0 && s - (s0 - ds) < maxBack && sampleTable(table, dir * (s0 - ds) * rate).foot === cur.foot) s0 -= ds;

  const landX = sampleTable(table, dir * s0 * rate).x;
  const targetX = landX - speed * (s - s0);
  const now = plantedFoot(sk);
  if (now.foot !== cur.foot) return pose;
  const limb = cur.foot === 'foot_R' ? 'leg_R' : 'leg_L';
  const tip = limbTip(sk, limb);
  return reachTip(pose, limb, { x: tip.x + (targetX - now.x), y: tip.y }, 1);
}
