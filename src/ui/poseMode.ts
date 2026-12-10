import { CLIPS, REF_POSES, angleDiff } from '../render/animations';
import { BONES, lowestPoint, projectSkeleton, solvePose, yawView, type Pose, type SolvedSkeleton } from '../render/skeleton';
import { stancePose, stanceTurn, type Stance } from '../render/stances';
import { tr } from '../i18n/lang';

// 临时的「摆姿势」模式（自定义角色面板里打开）：把预览角色定住放大，手动调每根骨骼的角度、在画布上拖关节，
// 截图当技能关键帧的参考，并能把姿势按动画代码的格式（骨骼名 → 局部角度）复制出来。纯外观，不碰 src/logic。
// 角度约定同 render/skeleton.ts：0 = 朝前，正数往下转，子骨骼角度 = 父骨骼 + 局部角度。_R = 靠镜头一侧。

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

const STORE_KEY = 'bf.poseMode';

interface Saved {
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

/** 按动画代码的写法输出：骨骼顺序同 BONES，角度归到 (-180, 180]，转身 / 偏移不为 0 才写 */
export function poseJson(pose: Pose): string {
  const out: Record<string, number> = {};
  for (const b of POSE_BONES) {
    const v = pose[b];
    if (v === undefined || (b === 'pelvis' && !v)) continue;
    out[b] = Math.round(norm(v));
  }
  for (const e of EXTRAS) if (pose[e.key]) out[e.key] = Math.round(pose[e.key]);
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

  const save = (): void => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ pose, sel, gear, bg, joints } satisfies Saved));
    } catch {
      /* 存不了就算了 */
    }
  };
  const changed = (): void => {
    save();
    sync();
    onChange();
  };

  const fromStance = (p: Pose): Pose => {
    const out: Pose = {};
    for (const b of POSE_BONES) out[b] = norm(p[b] ?? BONES.find((x) => x.name === b)!.rest);
    for (const e of EXTRAS) out[e.key] = p[e.key] ?? 0;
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
      ${group(tr('身体', 'Body'), ['pelvis', 'torso', 'neck', 'head'])}
      ${group(tr('近侧手（_R，靠镜头）', 'Near arm (_R, camera side)'), ['upper_arm_R', 'forearm_R', 'hand_R'])}
      ${group(tr('远侧手（_L）', 'Far arm (_L)'), ['upper_arm_L', 'forearm_L', 'hand_L'])}
      ${group(tr('近侧腿（_R）', 'Near leg (_R)'), ['thigh_R', 'shin_R', 'foot_R'])}
      ${group(tr('远侧腿（_L）', 'Far leg (_L)'), ['thigh_L', 'shin_L', 'foot_L'])}
      <div class="ps-group">${tr('整体', 'Whole')}</div>
      ${EXTRAS.map((e) => row(e.key, e.name(), e.min, e.max)).join('')}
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
    el.querySelectorAll<HTMLElement>('[data-copy]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!stance) return;
        const absolute = b.dataset.copy === 'abs';
        const text = poseJson(absolute ? pose : toKarateFrame(pose, stance));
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
    el.querySelectorAll<HTMLElement>('[data-row]').forEach((r) => r.classList.toggle('sel', r.dataset.row === sel));
    el.querySelectorAll<HTMLElement>('[data-bg]').forEach((b) => b.classList.toggle('on', b.dataset.bg === bg));
    el.querySelector('[data-gear]')?.classList.toggle('on', gear);
    el.querySelector('[data-joints]')?.classList.toggle('on', joints);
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

  const view = (): PoseView => {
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
