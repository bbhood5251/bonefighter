import { CLIPS, REF_POSES, TAICHI_GUARD, angleDiff, clipMeta, legs, lerpAngle, sampleClip, strikeLimb } from './animations';
import { limitJoints } from './ik';
import { BONES, isShapeKey, type Pose } from './skeleton';
import { tr } from '../i18n/lang';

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
   * 现在各站姿的站立普通技都是独立的招式（data/skills.ts 按站姿替换，招式自己写 anim），这里目前没有站姿在用；
   * 替换片段照着原招式的帧数据写，并在 CLIP_META 里用 timing 注明是哪一招
   */
  clips?: Partial<Record<string, string>>;
  /** 平时的手型：open = 两只手张着（掌），不写 = 握拳。有造型图的手才看得出来（EquipPart.shapes） */
  hands?: 'open';
  /** 起跳的动作片段（不写 = 默认的收腿跳）。从离地那一帧播起，播完停在最后一帧。纯外观 */
  jump?: string;
  /**
   * 走路的片段（不写 = 通用的 walk）。通用的走路是按空手道的腿写的增量，腿的前后和空手道差很多的站姿
   * （太极）叠上去两只脚不会轮流着地，就给它一个自己的片段。纯外观，片段长度要和 walk 一样
   */
  walk?: string;
}

/** 这个站姿走路播哪个片段 */
export function walkClip(st: Stance): string {
  return st.walk ?? 'walk';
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
    id: 'karate', name: tr('空手道', 'Karate'), desc: tr('中架，前手护脸（默认）', 'Mid guard, lead hand covering the face (default)'),
    guard: G, crouch: REF_POSES.crouch, idleRate: 1, idleAmp: 1, yaw: 22,
  }),
  stance({
    id: 'boxing', name: tr('拳击', 'Boxing'), desc: tr('高架双拳护头，小碎步弹跳', 'High guard, both fists up, bouncing on light feet'),
    guard: {
      ...G, torso: -84, neck: -8,
      upper_arm_R: 150, forearm_R: -150, upper_arm_L: 160, forearm_L: -160,
      ...legs(75, 25, 105, 15),
    },
    idleRate: 1.7, idleAmp: 1.8, yaw: 28,
  }),
  stance({
    // 居合架势：剑在腰间鞘里，不拿在手上。后手握住刀柄随时拔刀，前手攥拳压在鞘口、肘贴肋下，直接就能打出去
    id: 'sword', name: tr('剑客低架', 'Swordsman low guard'),
    desc: tr('居合架势：宽步低重心，后手按住腰间刀柄，前手握拳护在鞘口随时出拳', 'Iaido stance: wide and low, rear hand on the hilt at the hip, lead fist guarding the scabbard mouth, ready to strike'),
    guard: {
      ...G, torso: -70, neck: -15,
      upper_arm_R: 194, forearm_R: -112, hand_R: -10, upper_arm_L: 205, forearm_L: -88, hand_L: -20,
      ...legs(40, 50, 110, 30),
    },
    idleRate: 0.7, idleAmp: 0.6, yaw: 14,
  }),
  stance({
    // 低身侧立：重心压在后腿，前手立掌探在身前，后手收在腰后（原来那种趴着、双手甩在身后的姿势很别扭）
    id: 'ninja', name: tr('忍者', 'Ninja'), desc: tr('低身侧立，前手立掌探出，后手收在腰后', 'Low and side-on, lead palm out, rear hand tucked behind the waist'),
    guard: {
      ...G, torso: -68, neck: -16,
      upper_arm_R: 104, forearm_R: -64, hand_R: -12, upper_arm_L: 184, forearm_L: -80,
      ...legs(44, 52, 112, 18),
    },
    // 蹲下：标准的蹲姿腿，上身压低，手的架势不变
    crouch: { ...REF_POSES.crouch, torso: -58, neck: -22, upper_arm_R: 104, forearm_R: -64, hand_R: -12, upper_arm_L: 184, forearm_L: -80 },
    idleRate: 1.2, idleAmp: 1, yaw: 24,
    // 起跳翻一个筋斗（和羽翼二段跳的前空翻一样的转法，只是动作，不多跳一次）
    jump: 'jump_flip',
  }),
  stance({
    id: 'heavy', name: tr('重装', 'Heavy'), desc: tr('宽站姿、沉肩，呼吸起伏慢而大', 'Wide stance, shoulders sunk, slow heavy breathing'),
    guard: {
      ...G, torso: -88, neck: 0,
      upper_arm_R: 155, forearm_R: -100, upper_arm_L: 165, forearm_L: -110,
      ...legs(50, 30, 115, 10),
    },
    idleRate: 0.6, idleAmp: 1.4, yaw: 32,
  }),
  stance({
    id: 'ironwaltz', name: tr('铁舞', 'Iron Waltz'), desc: tr('轻身前倾、膝盖微曲像在滑行，前手张掌探出读招，后手护颌', 'Light and leaning forward, knees bent as if gliding, lead palm out to read attacks, rear hand guarding the jaw'),
    guard: {
      ...G, torso: -72, neck: -14,
      upper_arm_R: 108, forearm_R: -48, hand_R: -25, upper_arm_L: 158, forearm_L: -142,
      ...legs(45, 55, 115, 15),
    },
    idleRate: 1.5, idleAmp: 0.8, yaw: 24,
  }),
  stance({
    // 太极：身子立直、膝盖微屈，前手平伸在身前、掌心斜朝下，后手护在胸前，两只手一前一后都伸在身前（BOSS 大师马的站姿）
    id: 'taichi', name: tr('太极', 'Tai Chi'), hands: 'open',
    desc: tr('立身松胯，前手平伸探在身前，后手护在胸前，呼吸又慢又匀', 'Upright and relaxed, lead hand reaching out in front, rear hand guarding the chest, slow even breathing'),
    guard: {
      // pose 编辑器给的关键帧（数值在 animations.ts 的 TAICHI_GUARD）。近手原本是小臂 159°（超出手肘活动范围），用 IK 换成手放在同一个位置的合法角度；
      // 腿：关键帧里是远侧的腿在前；所有通用招式都按近侧的腿在前写，所以左右对调。
      // 近侧的膝盖比关键帧弯一点（小腿 10 → 26）：走路片段叠上去不会顶到膝盖的活动范围，不然后退时那只脚被卡住不动
      ...TAICHI_GUARD,
    },
    // 蹲下：和空手道一样蹲到底（站姿的腿比空手道直，按增量算会蹲不下去），上身比空手道立一点，双手还伸在身前
    crouch: { ...REF_POSES.crouch, torso: -60, neck: -16, upper_arm_R: 104, forearm_R: -52, hand_R: -28, upper_arm_L: 128, forearm_L: -84, hand_L: -24 },
    idleRate: 0.45, idleAmp: 0.7, yaw: 34, jump: 'jump_taichi', walk: 'walk_taichi',
  }),
  stance({
    // 机甲：巨型机甲 BOSS「巨像」的站姿。身子笔直、两脚分得很开、膝盖几乎不弯（重得跳不起来），
    // 两条粗手臂垂在身前、小臂端平像两门炮；待机是液压那种又慢又小的起伏
    id: 'mech', name: tr('机甲', 'Mech'),
    desc: tr('笔直宽站、膝盖锁死，两条粗臂端在身前，液压呼吸又慢又沉', 'Upright and wide with locked knees, heavy arms held level in front, slow hydraulic breathing'),
    guard: {
      ...G, torso: -90, neck: 0,
      upper_arm_R: 130, forearm_R: -60, hand_R: 0, upper_arm_L: 140, forearm_L: -70, hand_L: 0,
      // 两条腿左右对称地斜撑开、膝盖几乎不弯（两只脚一样高）
      ...legs(58, 4, 118, 4),
    },
    // 蹲下：和空手道一样蹲，两条胳膊还端在身前
    crouch: { ...REF_POSES.crouch, upper_arm_R: 125, forearm_R: -60, upper_arm_L: 135, forearm_L: -70 },
    idleRate: 0.4, idleAmp: 0.5, yaw: 30,
  }),
  stance({
    // 枪斗术：枪收在大腿枪套里，平时空着手。立身侧站，近侧的手垂在枪套旁边随时拔枪，远侧的手立掌护在身前；
    // 放枪技时才拔枪（equipment/registry.ts 的 stanceLook 给这个站姿挂上变形枪）
    id: 'gunner', name: tr('枪斗术', 'Gun Kata'),
    desc: tr('立身侧站，枪收在大腿枪套里，手悬在枪套旁，放技能才拔枪', 'Upright and side-on, gun holstered on the thigh, hand hovering by it; drawn only for skills'),
    guard: {
      // 摆姿势工具里调的关键帧：两只手都收在身后一侧，前臂、远侧的手缩短一些（原来的手臂显得过长）
      ...G, torso: -86, neck: -4, head: 0,
      upper_arm_R: -157, forearm_R: -73, hand_R: 10, upper_arm_L: -173, forearm_L: -112, hand_L: 0,
      thigh_R: 66, shin_R: 22, foot_R: -88, thigh_L: 108, shin_L: 12, foot_L: -120,
      forearm_R_len: 0.74, forearm_L_len: 0.74, hand_L_len: 0.84,
    },
    idleRate: 1.1, idleAmp: 0.7, yaw: 26,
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
  return limitJoints(additive(st, raw, meta.ref, amp, meta.override, ow, strikeLimb(meta, t)));
}

/** ow：override 骨骼直接取值的权重（0 = 和其他骨骼一样做增量） */
function additive(st: Stance, raw: Pose, ref: 'stand' | 'crouch', amp: number, override?: readonly string[], ow = 1, strike?: string): Pose {
  const base = ref === 'stand' ? st.guard : st.crouch;
  const refPose = REF_POSES[ref];
  const out: Pose = { rootX: (raw.rootX ?? 0) * amp, rootY: (raw.rootY ?? 0) * amp };
  // 转身角度和站姿无关，直接取片段值
  if (raw.yaw !== undefined) out.yaw = raw.yaw;
  // 伸缩、纵深角也和站姿无关（站姿不写这两样）：直接取片段值，只跟着幅度缩放
  for (const k in raw) if (isShapeKey(k)) out[k] = k.endsWith('_len') ? 1 + (raw[k] - 1) * amp : raw[k] * amp;
  for (const n of BONE_NAMES) {
    const r = raw[n];
    if (r === undefined) {
      if (base[n] !== undefined) out[n] = base[n];
      continue;
    }
    const add = (base[n] ?? 0) + amp * angleDiff(refPose[n] ?? 0, r);
    out[n] = override?.includes(n) ? (ow >= 1 ? r : lerpAngle(add, r, ow)) : add;
  }
  // 站姿自己写的骨骼长度（枪斗术把前臂缩短）：乘到片段的伸缩上；片段直接取值的骨骼（枪技的整身姿势）按权重淡出，
  // 所以枪技里手臂还是片段写的长度（枪口位置对得上弹道）。出招的那只手 / 脚也用原长（够得着判定框）
  const side = strike?.slice(-2);
  const limb = strike?.startsWith('arm') ? ['upper_arm', 'forearm', 'hand'] : ['thigh', 'shin', 'foot'];
  for (const k in st.guard) {
    if (!k.endsWith('_len')) continue;
    const bone = k.slice(0, -4);
    if (side && bone.endsWith(side) && limb.includes(bone.slice(0, -2))) continue;
    const w = override?.includes(bone) ? ow : 0;
    out[k] = (out[k] ?? 1) * (1 + (st.guard[k]! - 1) * (1 - w));
  }
  return out;
}
