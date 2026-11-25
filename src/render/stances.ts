import { CLIPS, REF_POSES, angleDiff, clipMeta, legs, lerpAngle, sampleClip } from './animations';
import { limitJoints } from './ik';
import { BONES, type Pose } from './skeleton';

// 站姿模板：只需定义「站立」和「下蹲」两个基准姿势。
// 其他动作（走路、攻击、受击……）都是相对空手道基准的增量，叠加到这里定义的基准上，
// 所以新增一个站姿不用重写任何招式。出招时手脚对准判定框由 IK 负责（fighterPose.ts）。

export interface Stance {
  id: string;
  name: string;
  desc: string;
  guard: Pose;
  crouch: Pose;
  /** 待机动画播放速度倍率 */
  idleRate: number;
  /** 待机起伏幅度倍率 */
  idleAmp: number;
  /**
   * 平时身体朝镜头转开多少度（0 = 纯侧身）。格斗架势本来就不是纯侧面：拳击手几乎正对对手所以侧得多，
   * 重装敞着胸口，剑客最侧。所有站着 / 蹲着的动作都在这个角度上再叠加自己的转身
   */
  yaw: number;
  /**
   * 专属动作：这个站姿下用哪个片段代替默认片段（默认片段名 → 替换片段名）。纯外观，判定框和帧数据不变；
   * 替换片段照着原招式的帧数据写，并在 CLIP_META 里用 timing 注明是哪一招
   */
  clips?: Partial<Record<string, string>>;
}

const BONE_NAMES = BONES.map((b) => b.name);

/** base + (to - from)：把一段增量叠加到另一个基准上 */
function shift(base: Pose, from: Pose, to: Pose): Pose {
  const out: Pose = { ...base };
  for (const n of BONE_NAMES) {
    if (to[n] === undefined || from[n] === undefined) continue;
    out[n] = (base[n] ?? 0) + angleDiff(from[n], to[n]);
  }
  return out;
}

function stance(s: Omit<Stance, 'crouch'> & { crouch?: Pose }): Stance {
  // 没有单独定义下蹲时，把空手道的「站 → 蹲」变化套到这个站姿上
  return { ...s, crouch: s.crouch ?? shift(s.guard, REF_POSES.stand, REF_POSES.crouch) };
}

const G = REF_POSES.stand;

export const STANCES: readonly Stance[] = [
  stance({
    id: 'karate', name: '空手道', desc: '中架，前手护脸（默认）',
    guard: G, crouch: REF_POSES.crouch, idleRate: 1, idleAmp: 1, yaw: 22,
  }),
  stance({
    id: 'boxing', name: '拳击', desc: '高架双拳护头，小碎步弹跳',
    guard: {
      ...G, torso: -84, neck: -8,
      upper_arm_R: 150, forearm_R: -150, upper_arm_L: 160, forearm_L: -160,
      ...legs(75, 25, 105, 15),
    },
    idleRate: 1.7, idleAmp: 1.8, yaw: 28,
    clips: { s_lp: 's_lp_jab', s_lk: 's_lk_push', s_hp: 's_hp_hook', c_hp: 'c_hp_upper' },
  }),
  stance({
    // 居合架势：剑在腰间鞘里，不拿在手上。后手握住刀柄随时拔刀，前手攥拳压在鞘口、肘贴肋下，直接就能打出去
    id: 'sword', name: '剑客低架', desc: '居合架势：宽步低重心，后手按住腰间刀柄，前手握拳护在鞘口随时出拳',
    guard: {
      ...G, torso: -70, neck: -15,
      upper_arm_R: 194, forearm_R: -112, hand_R: -10, upper_arm_L: 205, forearm_L: -88, hand_L: -20,
      ...legs(40, 50, 110, 30),
    },
    idleRate: 0.7, idleAmp: 0.6, yaw: 14,
    clips: { s_lp: 's_lp_thrust', s_lk: 's_lk_slide', s_hp: 's_hp_draw' },
  }),
  stance({
    // 低身侧立：重心压在后腿，前手立掌探在身前，后手收在腰后（原来那种趴着、双手甩在身后的姿势很别扭）
    id: 'ninja', name: '忍者', desc: '低身侧立，前手立掌探出，后手收在腰后',
    guard: {
      ...G, torso: -68, neck: -16,
      upper_arm_R: 104, forearm_R: -64, hand_R: -12, upper_arm_L: 184, forearm_L: -80,
      ...legs(44, 52, 112, 18),
    },
    // 蹲下：标准的蹲姿腿，上身压低，手的架势不变
    crouch: { ...REF_POSES.crouch, torso: -58, neck: -22, upper_arm_R: 104, forearm_R: -64, hand_R: -12, upper_arm_L: 184, forearm_L: -80 },
    idleRate: 1.2, idleAmp: 1, yaw: 24,
    clips: { s_lp: 's_lp_chop', s_lk: 's_lk_spin' },
  }),
  stance({
    id: 'heavy', name: '重装', desc: '宽站姿、沉肩，呼吸起伏慢而大',
    guard: {
      ...G, torso: -88, neck: 0,
      upper_arm_R: 155, forearm_R: -100, upper_arm_L: 165, forearm_L: -110,
      ...legs(50, 30, 115, 10),
    },
    idleRate: 0.6, idleAmp: 1.4, yaw: 32,
    clips: { s_lp: 's_lp_hammer', s_lk: 's_lk_stamp', s_hk: 's_hk_stomp' },
  }),
  stance({
    id: 'ironwaltz', name: '铁舞', desc: '轻身前倾、膝盖微曲像在滑行，前手张掌探出读招，后手护颌',
    guard: {
      ...G, torso: -72, neck: -14,
      upper_arm_R: 108, forearm_R: -48, hand_R: -25, upper_arm_L: 158, forearm_L: -142,
      ...legs(45, 55, 115, 15),
    },
    idleRate: 1.5, idleAmp: 0.8, yaw: 24,
    clips: { s_lp: 's_lp_palm', s_lk: 's_lk_flick', s_hk: 's_hk_glide' },
  }),
];

export const DEFAULT_STANCE = 'karate';

export function stanceById(id: unknown): Stance {
  return STANCES.find((s) => s.id === id) ?? STANCES[0];
}

/** 小幅拧身时至少保持的角度：不让它转回纯侧面，免得画法在侧面和斜向之间来回跳 */
const MIN_STANCE_YAW = 10;

/**
 * 画的时候实际用的转身角度 = 站姿平时的角度 + 片段自己的 yaw。
 * 整身绝对姿势的片段（倒地、翻滚）不加站姿角度；起身片段在接回站姿的那几帧里逐渐转过去。
 */
export function stanceTurn(st: Stance, clipName: string, frame: number, clipYaw = 0): number {
  const meta = clipMeta(clipName);
  if (meta.ref === 'absolute') {
    if (!meta.stanceIn) return clipYaw;
    const [a, b] = meta.stanceIn;
    return clipYaw + st.yaw * Math.min(1, Math.max(0, (frame - a) / (b - a)));
  }
  const total = st.yaw + clipYaw;
  return Math.abs(clipYaw) < 60 ? Math.max(MIN_STANCE_YAW, total) : total;
}

/** 某个站姿下，动画片段在某一帧的姿势 */
export function stancePose(st: Stance, clipName: string, frame: number): Pose {
  const meta = clipMeta(clipName);
  let t = frame;
  let amp = 1;
  if (clipName === 'idle') {
    t = frame * st.idleRate;
    amp = st.idleAmp;
  }
  const raw = sampleClip(CLIPS[clipName], t);

  if (meta.ref === 'absolute') {
    if (!meta.stanceIn) return raw;
    const [a, b] = meta.stanceIn;
    const w = Math.min(1, Math.max(0, (t - a) / (b - a)));
    if (w <= 0) return raw;
    const add = additive(st, raw, 'stand', 1);
    const out: Pose = { ...raw };
    for (const n of BONE_NAMES) out[n] = lerpAngle(raw[n] ?? 0, add[n] ?? 0, w);
    return limitJoints(out);
  }
  let ow = 1;
  if (meta.overrideIn) {
    const [a, b, c, d] = meta.overrideIn;
    ow = Math.min(1, Math.max(0, (t - a) / (b - a)), Math.max(0, (d - t) / (d - c)));
  }
  return limitJoints(additive(st, raw, meta.ref, amp, meta.override, ow));
}

/** ow：override 骨骼直接取值的权重（0 = 和其他骨骼一样做增量） */
function additive(st: Stance, raw: Pose, ref: 'stand' | 'crouch', amp: number, override?: readonly string[], ow = 1): Pose {
  const base = ref === 'stand' ? st.guard : st.crouch;
  const refPose = REF_POSES[ref];
  const out: Pose = { rootX: (raw.rootX ?? 0) * amp, rootY: (raw.rootY ?? 0) * amp };
  // 转身角度和站姿无关，直接取片段值
  if (raw.yaw !== undefined) out.yaw = raw.yaw;
  for (const n of BONE_NAMES) {
    const r = raw[n];
    if (r === undefined) {
      if (base[n] !== undefined) out[n] = base[n];
      continue;
    }
    const add = (base[n] ?? 0) + amp * angleDiff(refPose[n] ?? 0, r);
    out[n] = override?.includes(n) ? (ow >= 1 ? r : lerpAngle(add, r, ow)) : add;
  }
  return out;
}
