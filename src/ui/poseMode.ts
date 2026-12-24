import { CLIPS, REF_POSES, angleDiff, sampleClip, type Clip, type Ease } from '../render/animations';
import { BONES, MAX_DEPTH, depKey, isShapeKey, lenKey, lowestPoint, projectSkeleton, solvePose, yawView, type Pose, type SolvedSkeleton } from '../render/skeleton';
import { stancePose, stanceTurn, type Stance } from '../render/stances';
import { tr } from '../i18n/lang';

// 临时的「摆姿势」模式（自定义角色面板里打开）：把预览角色定住放大，手动调每根骨骼的角度、在画布上拖关节，
// 截图当技能关键帧的参考，并能把姿势按动画代码的格式（骨骼名 → 局部角度）复制出来。纯外观，不碰 src/logic。
// 角度约定同 render/skeleton.ts：0 = 朝前，正数往下转，子骨骼角度 = 父骨骼 + 局部角度。_R = 靠镜头一侧。
// 「动作序列」：把摆好的姿势一个个存成关键帧（帧号 + 怎么走到这一帧），在画面上循环预览、拖着看每一帧，
// 再按 animations.ts 里 clip(...) 的写法整段复制出来。
// 选中的骨骼还能调「伸缩」（长度乘多少）和「纵深角」（朝镜头倾斜多少度），存在姿势里的 骨骼名_len / 骨骼名_dep。

/** 能调的骨骼（back 是挂背后装备用的，不摆） */
const POSE_BONES = ['pelvis', 'torso', 'neck', 'head', 'upper_arm_R', 'forearm_R', 'hand_R', 'upper_arm_L', 'forearm_L', 'hand_L', 'thigh_R', 'shin_R', 'foot_R', 'thigh_L', 'shin_L', 'foot_L'] as const;
/** 画布上能拖的关节：骨骼末端（骨盆没有长度，不能拖） */
const DRAG_BONES = POSE_BONES.filter((b) => b !== 'pelvis');

const PARENT: Record<string, string | null> = Object.fromEntries(BONES.map((b) => [b.name, b.parent]));

const BONE_NAMES: Record<string, () => string> = {
  pelvis: () => tr('整体倾斜', 'Whole body'),
  torso: () => tr('躯干', 'Torso'),
  neck: () => tr('脖子', 'Neck'),
  head: () => tr('头', 'Head'),
  upper_arm_R: () => tr('近手·上臂', 'Near upper arm'),
  forearm_R: () => tr('近手·小臂', 'Near forearm'),
  hand_R: () => tr('近手·手掌', 'Near hand'),
  upper_arm_L: () => tr('远手·上臂', 'Far upper arm'),
  forearm_L: () => tr('远手·小臂', 'Far forearm'),
  hand_L: () => tr('远手·手掌', 'Far hand'),
  thigh_R: () => tr('近腿·大腿', 'Near thigh'),
  shin_R: () => tr('近腿·小腿', 'Near shin'),
  foot_R: () => tr('近腿·脚', 'Near foot'),
  thigh_L: () => tr('远腿·大腿', 'Far thigh'),
  shin_L: () => tr('远腿·小腿', 'Far shin'),
  foot_L: () => tr('远腿·脚', 'Far foot'),
};

/** 姿势之外的三个值：转身（片段自己的 yaw，叠在站姿角度上）、根节点前后 / 上下偏移 */
const EXTRAS = [
  { key: 'yaw', name: () => tr('转身', 'Turn'), min: -180, max: 180 },
  { key: 'rootX', name: () => tr('前后移', 'Shift X'), min: -80, max: 80 },
  { key: 'rootY', name: () => tr('离地', 'Lift'), min: -150, max: 40 },
] as const;

export type PoseBg = 'scene' | 'dark' | 'light' | 'green';
const BGS: { id: PoseBg; name: () => string }[] = [
  { id: 'scene', name: () => tr('场景', 'Scene') },
  { id: 'dark', name: () => tr('纯黑', 'Black') },
  { id: 'light', name: () => tr('纯白', 'White') },
  { id: 'green', name: () => tr('绿幕', 'Green') },
];
export const BG_FILL: Record<Exclude<PoseBg, 'scene'>, string> = { dark: '#101014', light: '#f4f4f6', green: '#00b140' };

/** 伸缩滑条的范围（百分比）。骨盆没有长度，这两样对它没用 */
const LEN_MIN = 50;
const LEN_MAX = 160;
/** 这根骨骼写了伸缩或者纵深角 */
const shaped = (pose: Pose, bone: string): boolean => (pose[lenKey(bone)] ?? 1) !== 1 || (pose[depKey(bone)] ?? 0) !== 0;

const STORE_KEY = 'bf.poseMode';

/** 动作序列里的一个关键帧：姿势是这个站姿下的绝对角度（和正在摆的姿势一样） */
export interface PoseKey {
  f: number;
  pose: Pose;
  ease?: Ease;
}

/** 怎么走到这一帧（同 animations.ts 的 Ease） */
const EASES: { id: Ease; name: () => string }[] = [
  { id: 'smooth', name: () => tr('缓入缓出（默认）', 'Ease in-out (default)') },
  { id: 'linear', name: () => tr('匀速', 'Linear') },
  { id: 'in', name: () => tr('慢起，最后猛地到位（出招）', 'Slow start, snaps in at the end (strikes)') },
  { id: 'out', name: () => tr('一下出去，慢慢停住（蓄力、收招）', 'Fast start, settles (wind-up, recovery)') },
  { id: 'hold', name: () => tr('停在上一个姿势，到这一帧直接跳', 'Hold the previous pose, jump on this frame') },
  { id: 'over', name: () => tr('冲过头一点再弹回来', 'Overshoot and spring back') },
];
const isEase = (v: unknown): v is Ease => EASES.some((e) => e.id === v);
/** 序列最长到第几帧 */
const MAX_FRAME = 600;
/** 预览播完以后停多少帧再从头播 */
const PREVIEW_REST = 24;

/** 关键帧序列当成一个片段（长度 = 最后一个关键帧的帧号） */
export function keysClip(keys: readonly PoseKey[]): Clip {
  return { length: keys.length ? keys[keys.length - 1].f : 0, loop: false, keys: keys.map((k) => ({ ...k })) };
}

/** 整段按 animations.ts 的写法输出：clip(长度, false, [[帧号, 姿势, 走法], ...])。conv = 每个姿势先怎么换算（换成空手道基准的增量） */
export function clipCode(keys: readonly PoseKey[], conv: (p: Pose) => Pose = (p) => p): string {
  const rows = keys.map((k) => `  [${k.f}, ${poseJson(conv(k.pose))}${k.ease && k.ease !== 'smooth' ? `, '${k.ease}'` : ''}],`);
  return `clip(${keys.length ? keys[keys.length - 1].f : 0}, false, [\n${rows.join('\n')}\n]),`;
}

interface Saved {
  keys?: PoseKey[];
  pose: Pose;
  sel: string;
  gear: boolean;
  bg: PoseBg;
  joints: boolean;
}

function load(): Partial<Saved> {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

const norm = (v: number): number => angleDiff(0, v);
const round = (v: number): number => Math.round(v * 10) / 10;

/** 按动画代码的写法输出：骨骼顺序同 BONES，角度归到 (-180, 180]，转身 / 偏移不为 0 才写；伸缩不是 1、纵深角不是 0 的骨骼跟在后面写 */
export function poseJson(pose: Pose): string {
  const out: Record<string, number> = {};
  for (const b of POSE_BONES) {
    const v = pose[b];
    if (v === undefined || (b === 'pelvis' && !v)) continue;
    out[b] = Math.round(norm(v));
  }
  for (const e of EXTRAS) if (pose[e.key]) out[e.key] = Math.round(pose[e.key]);
  for (const b of POSE_BONES) {
    const len = Math.round((pose[lenKey(b)] ?? 1) * 100) / 100;
    const dep = Math.round(pose[depKey(b)] ?? 0);
    if (len !== 1) out[lenKey(b)] = len;
    if (dep) out[depKey(b)] = dep;
  }
  return JSON.stringify(out).replace(/,"/g, ', "').replace(/"(\w+)":/g, '$1: ').replace(/^\{/, '{ ').replace(/\}$/, ' }');
}

/** 换算成增量片段的关键帧（以空手道站姿为基准）：片段帧 = 空手道基准 + (这个姿势 − 现在站姿的基准) */
export function toKarateFrame(pose: Pose, st: Stance): Pose {
  const out: Pose = { ...pose };
  for (const b of POSE_BONES) {
    if (pose[b] === undefined) continue;
    out[b] = (REF_POSES.stand[b] ?? 0) + angleDiff(st.guard[b] ?? 0, pose[b]);
  }
  return out;
}

/** 左右对调（近侧 ↔ 远侧） */
export function mirrorPose(pose: Pose): Pose {
  const out: Pose = { ...pose };
  for (const b of POSE_BONES) {
    if (!b.endsWith('_R')) continue;
    const l = b.replace(/_R$/, '_L');
    out[b] = pose[l];
    out[l] = pose[b];
    for (const key of [lenKey, depKey]) {
      const r = pose[key(b)];
      const lv = pose[key(l)];
      delete out[key(b)];
      delete out[key(l)];
      if (lv !== undefined) out[key(b)] = lv;
      if (r !== undefined) out[key(l)] = r;
    }
  }
  return out;
}

/**
 * 在投影后的骨架上把某根骨骼的末端拖到 target（骨盆坐标系，已经转过身的屏幕方向），返回新姿势。
 * 投影只把 x 乘 cos(yaw)，所以把方向的 x 除回去就是侧面骨架里的世界角度，再减父骨骼的世界角度得到局部角度
 */
export function dragBone(pose: Pose, sk: SolvedSkeleton, bone: string, yaw: number, target: { x: number; y: number }): Pose {
  const view = yawView(yaw);
  const pb = projectSkeleton(sk, view)[bone];
  const dx = target.x - pb.x;
  const dy = target.y - pb.y;
  if (Math.hypot(dx, dy) < 1) return pose;
  const c = Math.abs(view.cos) < 0.2 ? Math.sign(view.cos || 1) * 0.2 : view.cos;
  const world = (Math.atan2(dy, dx / c) * 180) / Math.PI;
  const parent = PARENT[bone];
  const local = norm(world - (parent ? sk[parent].angle : 0));
  return { ...pose, [bone]: round(local) };
}

/** 画布上关节的位置（投影后的骨盆坐标系）：每根能拖的骨骼的末端 */
export function jointPoints(sk: SolvedSkeleton, yaw: number): { bone: string; x: number; y: number }[] {
  const pb = projectSkeleton(sk, yawView(yaw));
  return DRAG_BONES.map((bone) => {
    const b = pb[bone];
    const a = (b.angle * Math.PI) / 180;
    return { bone, x: b.x + Math.cos(a) * b.length, y: b.y + Math.sin(a) * b.length };
  });
}

export interface PoseView {
  pose: Pose;
  sk: SolvedSkeleton;
  /** 骨盆相对脚底原点的前向偏移 */
  px: number;
  /** 骨盆离脚底的高度（贴地） */
  py: number;
  /** 画的时候用的转身角度（站姿平时的角度 + 姿势自己的） */
  yaw: number;
}

export interface PoseMode {
  /** 面板内容：自定义角色面板摆姿势时整个换成它 */
  el: HTMLElement;
  readonly active: boolean;
  readonly gear: boolean;
  readonly bg: PoseBg;
  readonly joints: boolean;
  readonly selected: string;
  open(st: Stance): void;
  close(): void;
  view(): PoseView;
  /** 画布上按下 / 拖动 / 松开，坐标在投影后的骨盆坐标系；hit = 按中关节的半径（同一坐标系）。返回 true = 吃掉了这次按下 */
  pointer(kind: 'down' | 'move' | 'up', x: number, y: number, hit: number): boolean;
  /** 正按在关节上拖着 */
  readonly dragging: boolean;
}

const STYLE = `
#look .ps-group { color: #9aa0b4; font-size: 12px; margin: 10px 0 2px; }
#look .ps-bone { display: flex; align-items: center; gap: 6px; margin: 2px 0; padding: 1px 4px; border-radius: 6px; }
#look .ps-bone.sel { background: rgba(200, 83, 46, 0.25); }
#look .ps-bone > span { width: 84px; flex: none; color: #c7cad6; cursor: pointer; font-size: 12px; }
#look .ps-bone input[type=number] { width: 56px; flex: none; background: #1c1e29; color: #fff; border: 1px solid #454a5c; border-radius: 6px; padding: 2px 4px; }
#look .ps-json { width: 100%; box-sizing: border-box; height: 92px; resize: vertical; background: #12131a; color: #9ee7ff; border: 1px solid #343849; border-radius: 8px; font: 12px/1.5 Consolas, monospace; padding: 6px 8px; }
#look .ps-bone.shaped > span::after { content: ' ●'; color: #ffd35a; font-size: 9px; }
#look .ps-shape { border: 1px solid #343849; border-radius: 8px; padding: 4px 6px 6px; margin: 6px 0; }
#look .ps-shape b { color: #ffd35a; font-weight: 600; }
#look .ps-keys { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; min-height: 26px; }
#look .ps-keys .ps-key { display: inline-flex; border: 1px solid #454a5c; border-radius: 6px; overflow: hidden; }
#look .ps-keys .ps-key.on { border-color: #ffd35a; }
#look .ps-keys button { border: 0; border-radius: 0; margin: 0; padding: 2px 7px; background: #1c1e29; color: #e6e8f0; font-size: 12px; cursor: pointer; }
#look .ps-keys .ps-key.on button[data-kf] { background: rgba(255, 211, 90, 0.2); }
#look .ps-keys button[data-kf-del] { color: #9aa0b4; padding: 2px 5px; border-left: 1px solid #343849; }
#look .ps-keys i { color: #7d8398; font-style: normal; font-size: 12px; align-self: center; }
#look .ps-ease { flex: 1; min-width: 0; background: #1c1e29; color: #fff; border: 1px solid #454a5c; border-radius: 6px; padding: 2px 4px; }
#look .ps-scrub { flex: 1; }
#look .ps-msg { color: #7ee2a0; font-size: 12px; margin-left: 6px; }
body.posing #now { display: none; }
#look .ps-frame { width: 56px; flex: none; background: #1c1e29; color: #fff; border: 1px solid #454a5c; border-radius: 6px; padding: 2px 4px; }
`;

export function createPoseMode(onChange: () => void): PoseMode {
  if (!document.getElementById('pose-mode-style')) {
    const s = document.createElement('style');
    s.id = 'pose-mode-style';
    s.textContent = STYLE;
    document.head.append(s);
  }
  const saved = load();
  const el = document.createElement('div');
  let active = false;
  let stance: Stance | null = null;
  let pose: Pose = saved.pose && typeof saved.pose === 'object' ? { ...saved.pose } : {};
  let sel = typeof saved.sel === 'string' && (POSE_BONES as readonly string[]).includes(saved.sel) ? saved.sel : 'upper_arm_R';
  let gear = saved.gear !== false;
  let bg: PoseBg = BGS.some((b) => b.id === saved.bg) ? saved.bg! : 'scene';
  let joints = saved.joints !== false;
  let drag: string | null = null;
  let clipName = 'idle';
  let clipFrame = 0;
  // 动作序列
  let keys: PoseKey[] = (Array.isArray(saved.keys) ? saved.keys : [])
    .filter((k) => k && Number.isFinite(k.f) && k.pose && typeof k.pose === 'object')
    .map((k) => ({ f: k.f, pose: { ...k.pose }, ...(isEase(k.ease) && k.ease !== 'smooth' ? { ease: k.ease } : {}) }))
    .sort((a, b) => a.f - b.f);
  /** 「存为关键帧」要存到第几帧、怎么走到这一帧 */
  let kfFrame = 0;
  let kfEase: Ease = 'smooth';
  /** 预览：循环播（从什么时候开始、放慢几倍），或者拖到某一帧定住。都没有 = 画正在摆的姿势 */
  let playFrom: number | null = null;
  let playSlow = 1;
  let scrub: number | null = null;

  const save = (): void => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ pose, sel, gear, bg, joints, keys } satisfies Saved));
    } catch {
      /* 存不了就算了 */
    }
  };
  /** keepPreview：这次改的是预览本身（播放、拖帧）；别的改动一律回到正在摆的姿势 */
  const changed = (keepPreview = false): void => {
    if (!keepPreview) {
      playFrom = null;
      scrub = null;
    }
    save();
    sync();
    onChange();
  };

  const fromStance = (p: Pose): Pose => {
    const out: Pose = {};
    for (const b of POSE_BONES) out[b] = norm(p[b] ?? BONES.find((x) => x.name === b)!.rest);
    for (const e of EXTRAS) out[e.key] = p[e.key] ?? 0;
    // 动作帧自己带的伸缩、纵深角也带过来（站姿的架势没有这两样）
    for (const k in p) if (isShapeKey(k)) out[k] = p[k];
    return out;
  };

  const clipNames = Object.keys(CLIPS).sort();

  function build(): void {
    const row = (key: string, name: string, min: number, max: number) =>
      `<div class="ps-bone" data-row="${key}"><span data-sel="${key}">${name}</span><input type="range" data-v="${key}" min="${min}" max="${max}" step="1"><input type="number" data-n="${key}" min="${min}" max="${max}" step="1"></div>`;
    const group = (title: string, bones: readonly string[]) =>
      `<div class="ps-group">${title}</div>${bones.map((b) => row(b, BONE_NAMES[b](), -180, 180)).join('')}`;
    el.innerHTML = `
      <p class="lk-tip">${tr('临时工具：把角色定住放大，手动摆姿势截图，给技能关键帧当参考。拖画布上的圆点转动骨骼，或者用下面的滑条；选中一根骨骼后可以按 ← → 微调（Shift 一次 5°）。不存进账户，只在这台设备记住上一次的姿势。', 'A temporary tool: freeze the fighter, pose it by hand and take screenshots as keyframe references for skills. Drag the dots on the canvas to rotate bones, or use the sliders; with a bone selected, ← → nudge it (Shift = 5°). Not saved to your account; this device remembers the last pose.')}</p>
      <h3>${tr('起始姿势', 'Start from')}</h3>
      <div class="lk-row"><span>${tr('站姿', 'Stance')}</span><div class="lk-chips"><button data-preset="guard">${tr('站立架势', 'Guard')}</button><button data-preset="crouch">${tr('下蹲', 'Crouch')}</button><button data-mirror>${tr('左右对调', 'Mirror L/R')}</button></div></div>
      <div class="lk-row"><span>${tr('动作帧', 'Clip frame')}</span><select data-clip>${clipNames.map((c) => `<option value="${c}"${c === clipName ? ' selected' : ''}>${c}</option>`).join('')}</select><input class="ps-frame" type="number" data-frame min="0" step="1" value="${clipFrame}"><button data-apply>${tr('套用', 'Apply')}</button></div>
      <h3>${tr('显示', 'Display')}</h3>
      <div class="lk-row"><span>${tr('背景', 'Background')}</span><div class="lk-chips">${BGS.map((b) => `<button data-bg="${b.id}">${b.name()}</button>`).join('')}</div></div>
      <div class="lk-row"><span>${tr('选项', 'Options')}</span><div class="lk-chips"><button data-gear>${tr('显示装备', 'Show gear')}</button><button data-joints>${tr('显示关节点', 'Show joints')}</button></div></div>
      <h3>${tr('骨骼角度', 'Bone angles')}<small>${tr('局部角度，0 = 朝前，正数往下转', 'Local angle, 0 = forward, positive turns down')}</small><button data-reset>${tr('重置', 'Reset')}</button></h3>
      <div class="ps-shape">
        <div class="ps-group">${tr('选中的骨骼：', 'Selected bone: ')}<b data-shape-name></b><button data-shape-clear title="${tr('所有骨骼的伸缩回到 100%、纵深角回到 0', 'Reset every bone to 100% length and 0 depth')}">${tr('全部清除', 'Clear all')}</button></div>
        <div class="ps-bone"><span title="${tr('长度乘多少：出拳那一帧拉长一点，蓄力时压短一点', 'Length multiplier: stretch on the hit frame, squash while winding up')}">${tr('伸缩 %', 'Length %')}</span><input type="range" data-shape="len" min="${LEN_MIN}" max="${LEN_MAX}" step="1"><input type="number" data-shape-n="len" min="${LEN_MIN}" max="${LEN_MAX}" step="1"></div>
        <div class="ps-bone"><span title="${tr('朝镜头倾斜多少度：正 = 朝镜头，负 = 离开镜头。侧面看骨骼会变短，转身后才看得出往前 / 往后伸', 'Tilt toward the camera in degrees: positive = toward it, negative = away. From the side the bone gets shorter; turn the fighter to see it reach forward / back')}">${tr('纵深角 °', 'Depth °')}</span><input type="range" data-shape="dep" min="${-MAX_DEPTH}" max="${MAX_DEPTH}" step="1"><input type="number" data-shape-n="dep" min="${-MAX_DEPTH}" max="${MAX_DEPTH}" step="1"></div>
      </div>
      ${group(tr('身体', 'Body'), ['pelvis', 'torso', 'neck', 'head'])}
      ${group(tr('近侧手（_R，靠镜头）', 'Near arm (_R, camera side)'), ['upper_arm_R', 'forearm_R', 'hand_R'])}
      ${group(tr('远侧手（_L）', 'Far arm (_L)'), ['upper_arm_L', 'forearm_L', 'hand_L'])}
      ${group(tr('近侧腿（_R）', 'Near leg (_R)'), ['thigh_R', 'shin_R', 'foot_R'])}
      ${group(tr('远侧腿（_L）', 'Far leg (_L)'), ['thigh_L', 'shin_L', 'foot_L'])}
      <div class="ps-group">${tr('整体', 'Whole')}</div>
      ${EXTRAS.map((e) => row(e.key, e.name(), e.min, e.max)).join('')}
      <h3>${tr('动作序列', 'Sequence')}<small>${tr('把摆好的姿势存成关键帧，预览整个动作', 'Store poses as keyframes and preview the whole move')}</small></h3>
      <div class="lk-row"><span>${tr('帧号', 'Frame')}</span><input class="ps-frame" type="number" data-kf-frame min="0" max="${MAX_FRAME}" step="1"><button data-kf-store title="${tr('把现在的姿势存成这一帧的关键帧（这一帧已经有了就替换）', 'Store the current pose as the keyframe on this frame (replaces one already there)')}">${tr('存为关键帧', 'Store keyframe')}</button></div>
      <div class="lk-row"><span title="${tr('从上一个关键帧到这一帧怎么走', 'How the motion gets from the previous keyframe to this one')}">${tr('走法', 'Easing')}</span><select class="ps-ease" data-kf-ease>${EASES.map((e) => `<option value="${e.id}">${e.name()}</option>`).join('')}</select></div>
      <div class="ps-keys" data-kf-list></div>
      <div class="lk-row"><span>${tr('预览', 'Preview')}</span><div class="lk-chips"><button data-kf-play="1">${tr('原速', '1×')}</button><button data-kf-play="2">1/2</button><button data-kf-play="4">1/4</button><button data-kf-play="12">1/12</button><button data-kf-stop>${tr('停', 'Stop')}</button></div></div>
      <div class="lk-row"><span>${tr('拖着看', 'Scrub')}</span><input class="ps-scrub" type="range" data-kf-scrub min="0" max="0" step="1" value="0"><span data-kf-at style="width:auto"></span></div>
      <div class="lk-chips"><button data-kf-load title="${tr('把上面「动作帧」里选的片段的所有关键帧载入进来（会替换现在的序列）', 'Load every keyframe of the clip chosen under “Clip frame” above (replaces the current sequence)')}">${tr('载入选中的片段', 'Load the chosen clip')}</button><button data-kf-copy="karate" title="${tr('整段按 animations.ts 的 clip(...) 写法复制，姿势换算成空手道基准的增量（大多数片段的写法）', 'Copy the whole sequence as clip(...) code for animations.ts, poses converted to Karate-based (how most clips are written)')}">${tr('复制片段代码（空手道基准）', 'Copy clip code (Karate-based)')}</button><button data-kf-copy="abs" title="${tr('姿势用这个站姿下的绝对角度（片段标了直接取值的骨骼用这个）', 'Poses as absolute angles in this stance (for bones a clip overrides directly)')}">${tr('复制片段代码（绝对角度）', 'Copy clip code (absolute)')}</button><button data-kf-clear>${tr('清空序列', 'Clear sequence')}</button></div>
      <h3>${tr('复制姿势', 'Copy pose')}<span class="ps-msg" data-msg></span></h3>
      <div class="lk-chips"><button data-copy="abs" title="${tr('这个站姿下的绝对局部角度', 'Absolute local angles in this stance')}">${tr('复制姿势 JSON', 'Copy pose JSON')}</button><button data-copy="karate" title="${tr('换算成以空手道站姿为基准的增量片段关键帧（animations.ts 里大多数片段的写法）', 'Converted to a keyframe for additive clips, relative to the Karate guard (how most clips in animations.ts are written)')}">${tr('复制为片段关键帧（空手道基准）', 'Copy as clip keyframe (Karate-based)')}</button></div>
      <textarea class="ps-json" data-json readonly></textarea>
      <p class="lk-tip">${tr('对战里膝盖、手肘会被夹在活动范围内（小腿 -5~170°，小臂 -170~8°），摆出范围外的角度时游戏里会被拉回来。', 'In fights, knees and elbows are clamped to their range (shin −5…170°, forearm −170…8°); angles outside it get pulled back in game.')}</p>
    `;
    el.querySelectorAll<HTMLInputElement>('input[data-v], input[data-n]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const key = inp.dataset.v ?? inp.dataset.n!;
        const v = Number(inp.value);
        if (!Number.isFinite(v)) return;
        pose = { ...pose, [key]: v };
        if ((POSE_BONES as readonly string[]).includes(key)) sel = key;
        changed();
      }),
    );
    el.querySelectorAll<HTMLInputElement>('input[data-shape], input[data-shape-n]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const kind = inp.dataset.shape ?? inp.dataset.shapeN!;
        const v = Number(inp.value);
        if (!Number.isFinite(v) || sel === 'pelvis') return;
        const next: Pose = { ...pose };
        // 回到「没有」就把键删掉，复制出来的姿势里不留多余的字段
        if (kind === 'len') {
          const len = Math.min(LEN_MAX, Math.max(LEN_MIN, v)) / 100;
          if (len === 1) delete next[lenKey(sel)];
          else next[lenKey(sel)] = len;
        } else {
          const dep = Math.min(MAX_DEPTH, Math.max(-MAX_DEPTH, v));
          if (dep === 0) delete next[depKey(sel)];
          else next[depKey(sel)] = dep;
        }
        pose = next;
        changed();
      }),
    );
    // ---- 动作序列
    const kfFrameInp = el.querySelector<HTMLInputElement>('[data-kf-frame]')!;
    kfFrameInp.addEventListener('input', () => {
      const v = Math.round(Number(kfFrameInp.value));
      if (Number.isFinite(v)) kfFrame = Math.min(MAX_FRAME, Math.max(0, v));
      sync();
    });
    const kfEaseSel = el.querySelector<HTMLSelectElement>('[data-kf-ease]')!;
    kfEaseSel.addEventListener('change', () => {
      if (!isEase(kfEaseSel.value)) return;
      kfEase = kfEaseSel.value;
      // 这一帧已经是关键帧：直接改它的走法，不用再点一次「存」
      const at = keys.find((k) => k.f === kfFrame);
      if (at) {
        if (kfEase === 'smooth') delete at.ease;
        else at.ease = kfEase;
      }
      changed(true);
    });
    el.querySelector('[data-kf-store]')!.addEventListener('click', () => {
      const key: PoseKey = { f: kfFrame, pose: { ...pose }, ...(kfEase !== 'smooth' ? { ease: kfEase } : {}) };
      keys = [...keys.filter((k) => k.f !== kfFrame), key].sort((a, b) => a.f - b.f);
      changed();
    });
    el.querySelector<HTMLElement>('[data-kf-list]')!.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-kf], [data-kf-del]');
      if (!t) return;
      if (t.dataset.kfDel !== undefined) {
        keys = keys.filter((_, i) => i !== Number(t.dataset.kfDel));
      } else {
        // 点一个关键帧：把它的姿势拿出来接着摆，帧号和走法也跟过来
        const k = keys[Number(t.dataset.kf)];
        if (!k) return;
        pose = { ...k.pose };
        kfFrame = k.f;
        kfEase = k.ease ?? 'smooth';
      }
      changed();
    });
    el.querySelectorAll<HTMLElement>('[data-kf-play]').forEach((b) =>
      b.addEventListener('click', () => {
        if (keys.length < 2) return;
        playSlow = Number(b.dataset.kfPlay) || 1;
        playFrom = performance.now();
        scrub = null;
        changed(true);
      }),
    );
    el.querySelector('[data-kf-stop]')!.addEventListener('click', () => changed());
    const scrubInp = el.querySelector<HTMLInputElement>('[data-kf-scrub]')!;
    scrubInp.addEventListener('input', () => {
      if (keys.length < 2) return;
      scrub = Number(scrubInp.value);
      playFrom = null;
      changed(true);
    });
    el.querySelector('[data-kf-load]')!.addEventListener('click', () => {
      const name = el.querySelector<HTMLSelectElement>('[data-clip]')!.value;
      const c = CLIPS[name];
      if (!stance || !c) return;
      const st = stance;
      keys = c.keys.map((k) => ({ f: k.f, pose: fromStance(stancePose(st, name, k.f)), ...(k.ease && k.ease !== 'smooth' ? { ease: k.ease } : {}) }));
      if (keys[0]) {
        pose = { ...keys[0].pose };
        kfFrame = keys[0].f;
        kfEase = keys[0].ease ?? 'smooth';
      }
      changed();
    });
    el.querySelector('[data-kf-clear]')!.addEventListener('click', () => {
      keys = [];
      changed();
    });
    el.querySelector('[data-shape-clear]')!.addEventListener('click', () => {
      pose = Object.fromEntries(Object.entries(pose).filter(([k]) => !isShapeKey(k)));
      changed();
    });
    el.querySelectorAll<HTMLElement>('[data-sel]').forEach((s) =>
      s.addEventListener('click', () => {
        sel = s.dataset.sel!;
        if (!(POSE_BONES as readonly string[]).includes(sel)) sel = 'torso';
        changed();
      }),
    );
    el.querySelectorAll<HTMLElement>('[data-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!stance) return;
        pose = fromStance(b.dataset.preset === 'crouch' ? stance.crouch : stance.guard);
        changed();
      }),
    );
    el.querySelector('[data-reset]')!.addEventListener('click', () => {
      if (stance) pose = fromStance(stance.guard);
      changed();
    });
    el.querySelector('[data-mirror]')!.addEventListener('click', () => {
      pose = mirrorPose(pose);
      changed();
    });
    const clipSel = el.querySelector<HTMLSelectElement>('[data-clip]')!;
    const frameInp = el.querySelector<HTMLInputElement>('[data-frame]')!;
    const syncFrameMax = () => (frameInp.max = String(CLIPS[clipSel.value]?.length ?? 0));
    syncFrameMax();
    clipSel.addEventListener('change', () => {
      clipName = clipSel.value;
      syncFrameMax();
    });
    const apply = (): void => {
      if (!stance || !CLIPS[clipSel.value]) return;
      clipName = clipSel.value;
      clipFrame = Math.max(0, Math.min(CLIPS[clipName].length, Math.round(Number(frameInp.value) || 0)));
      frameInp.value = String(clipFrame);
      pose = fromStance(stancePose(stance, clipName, clipFrame));
      changed();
    };
    el.querySelector('[data-apply]')!.addEventListener('click', apply);
    frameInp.addEventListener('change', apply);
    el.querySelectorAll<HTMLElement>('[data-bg]').forEach((b) =>
      b.addEventListener('click', () => {
        bg = b.dataset.bg as PoseBg;
        changed();
      }),
    );
    el.querySelector('[data-gear]')!.addEventListener('click', () => {
      gear = !gear;
      changed();
    });
    el.querySelector('[data-joints]')!.addEventListener('click', () => {
      joints = !joints;
      changed();
    });
    const msg = el.querySelector<HTMLElement>('[data-msg]')!;
    el.querySelectorAll<HTMLElement>('[data-copy], [data-kf-copy]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!stance) return;
        const st = stance;
        const whole = b.dataset.kfCopy !== undefined;
        if (whole && !keys.length) return;
        const absolute = (b.dataset.copy ?? b.dataset.kfCopy) === 'abs';
        const conv = (p: Pose): Pose => (absolute ? p : toKarateFrame(p, st));
        const text = whole ? clipCode(keys, conv) : poseJson(conv(pose));
        const done = (ok: boolean) => {
          msg.textContent = ok ? tr('已复制', 'Copied') : tr('复制不了，请在下面的框里手动复制', 'Copy failed; copy it from the box below');
          setTimeout(() => (msg.textContent = ''), 1800);
        };
        const ta = el.querySelector<HTMLTextAreaElement>('[data-json]')!;
        ta.value = text;
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => fallback());
        else fallback();
        function fallback(): void {
          ta.select();
          let ok = false;
          try {
            ok = document.execCommand('copy');
          } catch {
            ok = false;
          }
          done(ok);
        }
      }),
    );
  }

  /** 只把值填回控件，不重建（拖滑条时不打断） */
  function sync(): void {
    if (!el.childElementCount) return;
    for (const inp of el.querySelectorAll<HTMLInputElement>('input[data-v], input[data-n]')) {
      if (document.activeElement === inp) continue;
      const key = inp.dataset.v ?? inp.dataset.n!;
      const v = pose[key] ?? 0;
      inp.value = String((POSE_BONES as readonly string[]).includes(key) ? Math.round(norm(v)) : Math.round(v));
    }
    for (const inp of el.querySelectorAll<HTMLInputElement>('input[data-shape], input[data-shape-n]')) {
      inp.disabled = sel === 'pelvis';
      if (document.activeElement === inp) continue;
      const kind = inp.dataset.shape ?? inp.dataset.shapeN!;
      inp.value = String(kind === 'len' ? Math.round((pose[lenKey(sel)] ?? 1) * 100) : Math.round(pose[depKey(sel)] ?? 0));
    }
    const shapeName = el.querySelector<HTMLElement>('[data-shape-name]');
    if (shapeName) shapeName.textContent = BONE_NAMES[sel]?.() ?? sel;
    el.querySelectorAll<HTMLElement>('[data-row]').forEach((r) => {
      r.classList.toggle('sel', r.dataset.row === sel);
      r.classList.toggle('shaped', shaped(pose, r.dataset.row!));
    });
    el.querySelectorAll<HTMLElement>('[data-bg]').forEach((b) => b.classList.toggle('on', b.dataset.bg === bg));
    el.querySelector('[data-gear]')?.classList.toggle('on', gear);
    el.querySelector('[data-joints]')?.classList.toggle('on', joints);
    // 动作序列
    const kfFrameInp = el.querySelector<HTMLInputElement>('[data-kf-frame]');
    if (kfFrameInp && document.activeElement !== kfFrameInp) kfFrameInp.value = String(kfFrame);
    const kfEaseSel = el.querySelector<HTMLSelectElement>('[data-kf-ease]');
    if (kfEaseSel) kfEaseSel.value = kfEase;
    const list = el.querySelector<HTMLElement>('[data-kf-list]');
    if (list) {
      list.innerHTML = keys.length
        ? keys.map((k, i) => `<span class="ps-key${k.f === kfFrame ? ' on' : ''}"><button data-kf="${i}" title="${EASES.find((e) => e.id === (k.ease ?? 'smooth'))!.name()}">#${k.f}${k.ease && k.ease !== 'smooth' ? ` ${k.ease}` : ''}</button><button data-kf-del="${i}" title="${tr('删掉这个关键帧', 'Delete this keyframe')}">×</button></span>`).join('')
        : `<i>${tr('还没有关键帧：摆好姿势，填帧号，点「存为关键帧」', 'No keyframes yet: pose the fighter, set a frame, press “Store keyframe”')}</i>`;
    }
    const last = keys.length ? keys[keys.length - 1].f : 0;
    const scrubInp = el.querySelector<HTMLInputElement>('[data-kf-scrub]');
    if (scrubInp) {
      scrubInp.max = String(last);
      scrubInp.disabled = keys.length < 2;
      if (document.activeElement !== scrubInp || scrub === null) scrubInp.value = String(scrub ?? Math.min(kfFrame, last));
    }
    const at = el.querySelector<HTMLElement>('[data-kf-at]');
    if (at) at.textContent = scrub !== null ? `#${scrub}` : playFrom !== null ? tr('播放中', 'Playing') : '';
    el.querySelectorAll<HTMLElement>('[data-kf-play]').forEach((b) => b.classList.toggle('on', playFrom !== null && Number(b.dataset.kfPlay) === playSlow));
    const ta = el.querySelector<HTMLTextAreaElement>('[data-json]');
    // 框里显示的是绝对角度；刚按过「复制为片段关键帧」时显示的是换算后的，改了姿势再换回来
    if (ta) ta.value = poseJson(pose);
  }

  const onKey = (e: KeyboardEvent): void => {
    if (!active || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    e.preventDefault();
    const step = (e.shiftKey ? 5 : 1) * (e.key === 'ArrowRight' ? 1 : -1);
    pose = { ...pose, [sel]: norm((pose[sel] ?? 0) + step) };
    changed();
  };
  window.addEventListener('keydown', onKey);

  /** 画面上现在该画哪个姿势：预览着就是序列里那一帧，不然是正在摆的 */
  const shown = (): Pose => {
    if (keys.length < 2 || (playFrom === null && scrub === null)) return pose;
    const c = keysClip(keys);
    const t = scrub ?? Math.min(c.length, (((performance.now() - playFrom!) * 0.06) / playSlow) % (c.length + PREVIEW_REST));
    return sampleClip(c, t);
  };

  const view = (): PoseView => {
    const pose = shown();
    const sk = solvePose(pose);
    const st = stance;
    return {
      pose,
      sk,
      px: pose.rootX ?? 0,
      py: lowestPoint(sk) - (pose.rootY ?? 0),
      yaw: st ? stanceTurn(st, 'idle', 0, pose.yaw ?? 0) : (pose.yaw ?? 0),
    };
  };

  return {
    el,
    get active() {
      return active;
    },
    get gear() {
      return gear;
    },
    get bg() {
      return bg;
    },
    get joints() {
      return joints;
    },
    get selected() {
      return sel;
    },
    get dragging() {
      return drag !== null;
    },
    open(st: Stance): void {
      stance = st;
      active = true;
      document.body.classList.add('posing');
      // 没记过姿势（或者记的不全）：从这个站姿的架势开始
      if (!POSE_BONES.every((b) => typeof pose[b] === 'number')) pose = fromStance(st.guard);
      build();
      sync();
      onChange();
    },
    close(): void {
      active = false;
      drag = null;
      document.body.classList.remove('posing');
      onChange();
    },
    view,
    pointer(kind, x, y, hit): boolean {
      if (!active) return false;
      if (kind === 'down') {
        if (!joints) return false;
        const v = view();
        const pts = jointPoints(v.sk, v.yaw);
        // 叠在一起时先选已经选中的那根
        const near = pts.filter((p) => Math.hypot(p.x - x, p.y - y) <= hit);
        if (!near.length) return false;
        const pick = near.find((p) => p.bone === sel) ?? near.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b));
        drag = pick.bone;
        sel = pick.bone;
        changed();
        return true;
      }
      if (kind === 'move') {
        if (!drag) return false;
        const v = view();
        pose = dragBone(pose, v.sk, drag, v.yaw, { x, y });
        changed();
        return true;
      }
      const was = drag !== null;
      drag = null;
      return was;
    },
  };
}
