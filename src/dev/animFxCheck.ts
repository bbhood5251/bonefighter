import { bodyById } from '../data/bodies';
import { KITS } from '../data/kits';
import { MOVES } from '../data/moves';
import { buildEquipViews, loadoutBuild, loadoutItems } from '../equipment/registry';
import { createGame } from '../logic/sim';
import { CLIPS, CLIP_META, REF_POSES, type Limb } from '../render/animations';
import { bakeClip, smearGhosts, smearPose, tipSpeed, type FxClip } from '../render/animFx';
import { paletteFor } from '../render/colors';
import { drawFighter } from '../render/fighterView';
import { poseFighter } from '../render/fighterPose';
import { RIM_REST } from '../render/light';
import { drawRig } from '../render/rig';
import { installFighter3d } from '../render/rig3d';
import { LIMB_CHAINS } from '../render/ik';
import { solvePose, type Pose, type SolvedSkeleton } from '../render/skeleton';
import { stanceById } from '../render/stances';
import { handShapes } from '../render/shapes';

// 开发用的对比页（animfx.html，不进正式构建）：同一招「改前」和「改后」上下摆着看。
// 改后 = 插值方式 + 伸缩 + 纵深角 + 涂抹帧，可以在页面上分别开关。伸缩、纵深角写在姿势里（骨骼名_len / 骨骼名_dep）。
// 每一招左边一格循环播，右边是出招前后几帧的定格；左边格子底下的线是出招那只手 / 脚的末端离起点多远（越陡越快）。
// 参数：?kit=exorcist&clip=s_hp,s_hk&zoom=1.2&3d=1&yaw=40（yaw = 整个人再多转这么多度，看纵深角用）&stance=gunner（不写用这套配装自己的站姿）

const q = new URLSearchParams(location.search);
const kit0 = KITS.find((k) => k.id === (q.get('kit') ?? 'exorcist'))!;
// ?wear=skin:gc_base,face:gc_base_face,head:（空 = 脱掉）：在这套配装上换几件，看别的躯体 / 装备
const wear = Object.fromEntries((q.get('wear') ?? '').split(',').filter(Boolean).map((p) => p.split(':')));
const kit = { ...kit0, loadout: Object.fromEntries(Object.entries({ ...kit0.loadout, ...wear }).filter(([, v]) => v)) as typeof kit0.loadout };
const K = Number(q.get('zoom') ?? 1.2);
const THREE = q.get('3d') === '1';
const YAW = Number(q.get('yaw') ?? 0);

const GUARD = REF_POSES.stand;
const hp = CLIPS.s_hp.keys.map((k) => k.pose);
const hk = CLIPS.s_hk.keys.map((k) => k.pose);
const wv = CLIPS.sp_wave_sword.keys.map((k) => k.pose);

/** 样品关键帧：判定生效的那一帧（站重拳 7、站重脚 9、波动剑 19）姿势照旧到位，改的是怎么过去、过去之后怎么停 */
const SAMPLES: Record<string, { name: string; limb: Limb; hit: number; wield?: boolean; strip: number[]; fx: FxClip }> = {
  s_hp: {
    name: '站重拳', limb: 'arm_L', hit: 7, strip: [3, 5, 6, 7, 8, 9, 12, 18],
    fx: {
      length: 27, loop: false, keys: [
        { f: 0, pose: GUARD },
        // 蓄力：一下收到位，身体压一压
        { f: 3, pose: { ...hp[1], torso: -92, rootX: -6, torso_len: 0.93, upper_arm_L_dep: -30 }, ease: 'out' },
        { f: 5, pose: { ...hp[1], torso: -94, upper_arm_L: 180, rootX: -7, torso_len: 0.92, upper_arm_L_dep: -40, forearm_R_dep: 25 }, ease: 'linear' },
        // 出拳：最后一帧猛地到位，冲过头一点，手臂拉长
        { f: 7, pose: { ...hp[2], torso: -58, rootX: 17, upper_arm_L_len: 1.1, forearm_L_len: 1.2, torso_len: 1.05 }, ease: 'in' },
        { f: 9, pose: hp[2], ease: 'out' },
        { f: 12, pose: { ...hp[2], torso: -64, rootX: 13 } },
        { f: 27, pose: GUARD },
      ],
    },
  },
  s_hk: {
    name: '站重脚', limb: 'leg_R', hit: 9, strip: [4, 7, 8, 9, 10, 11, 14, 20],
    fx: {
      length: 31, loop: false, keys: [
        { f: 0, pose: GUARD },
        { f: 4, pose: { ...hk[1], thigh_R: -36, torso: -92, torso_len: 0.94, thigh_R_dep: 30 }, ease: 'out' },
        { f: 7, pose: { ...hk[1], thigh_R: -42, shin_R: 108, torso: -90, torso_len: 0.93, thigh_R_dep: 38 }, ease: 'linear' },
        { f: 9, pose: { ...hk[2], thigh_R: -46, torso: -122, thigh_R_len: 1.06, shin_R_len: 1.2, foot_R_len: 1.1, torso_len: 1.04 }, ease: 'in' },
        { f: 11, pose: hk[2], ease: 'out' },
        { f: 13, pose: hk[2] },
        { f: 20, pose: hk[4], ease: 'out' },
        { f: 31, pose: GUARD },
      ],
    },
  },
  sp_wave_sword: {
    name: '波动剑', limb: 'arm_R', hit: 19, wield: true, strip: [8, 13, 16, 17, 18, 19, 20, 22],
    fx: {
      length: 50, loop: false, keys: [
        { f: 0, pose: GUARD },
        { f: 4, pose: wv[1], ease: 'out' },
        // 举剑：举过头一点，身体往上拔
        { f: 8, pose: { ...wv[2], upper_arm_R: -30, torso: -98, torso_len: 1.06, upper_arm_R_len: 1.05 }, ease: 'out' },
        // 停一下，往下沉着蓄力
        { f: 13, pose: { ...wv[2], upper_arm_R: -16, torso_len: 0.96, upper_arm_R_dep: 28, forearm_R_dep: 15 } },
        { f: 16, pose: { ...wv[2], torso: -90, upper_arm_R: -4, forearm_R: -24, rootX: 0 }, ease: 'linear' },
        // 劈：最后一帧砸到底，身体压下去，手臂拉长
        { f: 19, pose: { ...wv[5], torso: -58, upper_arm_R: 92, rootY: -9, upper_arm_R_len: 1.06, forearm_R_len: 1.14, torso_len: 0.93 }, ease: 'in' },
        { f: 22, pose: wv[5], ease: 'out' },
        { f: 34, pose: wv[6] },
        { f: 50, pose: GUARD },
      ],
    },
  },
};

/**
 * 只看定格：?strip=片段名:帧.帧.帧,片段名:帧.帧 —— 每个片段一行，照游戏里现在的关键帧画，不分改前改后。
 * 重做某一招的关键帧时，改之前、改之后各截一张来对比
 */
const STRIP = q.get('strip');
if (STRIP) {
  for (const k of Object.keys(SAMPLES)) delete SAMPLES[k];
  for (const part of STRIP.split(',')) {
    const [name, frames] = part.split(':');
    if (!CLIPS[name]) continue;
    const limb = CLIP_META[name]?.strike ?? 'arm_R';
    SAMPLES[name] = { name, limb, hit: -1, wield: true, strip: (frames ?? '0').split('.').map(Number), fx: CLIPS[name] };
  }
}
const ids = STRIP ? Object.keys(SAMPLES) : (q.get('clip') ?? 's_hp,s_hk,sp_wave_sword').split(',').filter((c) => SAMPLES[c]);

const stance = stanceById(q.get('stance') ?? kit.stance ?? 'karate');
const BODY = q.get('body') ?? kit.body;
const build = loadoutBuild(kit.loadout, undefined, stance.id, BODY);
const views = buildEquipViews(loadoutItems(kit.loadout), stance.id);
const pal = paletteFor(0, kit.colors);
const body = bodyById(BODY ?? 'standard').shape;
const fighter = { ...createGame().fighters[0], x: 0, facing: 1 as const };
if (THREE) installFighter3d();

// 页面上的开关
const on = (id: string): boolean => (document.getElementById(id) as HTMLInputElement).checked;
const speed = (): number => Number((document.querySelector('input[name=speed]:checked') as HTMLInputElement).value);

/** 改后的片段换成普通片段登记进去（名字前面加 fx:），站姿叠加照常走。插值方式关掉时就是「只有新关键帧、照旧缓入缓出」 */
function register(): void {
  for (const id of ids) {
    const fx = SAMPLES[id].fx;
    const keep = (k: string): boolean => (k.endsWith('_len') ? on('stretch') : k.endsWith('_dep') ? on('depth') : true);
    CLIPS[`fx:${id}`] = bakeClip({
      ...fx,
      keys: fx.keys.map((k) => ({ f: k.f, ease: on('ease') ? k.ease : undefined, pose: Object.fromEntries(Object.entries(k.pose).filter(([n]) => keep(n))) })),
    });
    CLIP_META[`fx:${id}`] = { ...CLIP_META[id] };
  }
}
register();
for (const id of ['ease', 'stretch', 'depth', 'smear']) document.getElementById(id)!.addEventListener('change', register);

const CELL_W = 150 * K;
const CELL_H = 250 * K;
const LIVE_W = 210 * K;
const STRIP_N = Math.max(...ids.map((id) => SAMPLES[id].strip.length));
const canvas = document.getElementById('c') as HTMLCanvasElement;
// 风：默认轻轻往后吹；?wind=x,y 可以改（看头发、披风弯到头的样子）
const WIND = ((): [number, number] => {
  const v = (new URLSearchParams(location.search).get('wind') ?? '').split(',').map(Number);
  return v.length === 2 && v.every(Number.isFinite) ? [v[0], v[1]] : [-0.2, 0];
})();
const dpr = Math.min(window.devicePixelRatio || 1, 2);
const W = LIVE_W + STRIP_N * CELL_W;
const ROWS = STRIP ? 1 : 2;
canvas.width = W * dpr;
canvas.height = ids.length * ROWS * CELL_H * dpr;
canvas.style.width = `${W}px`;
const ctx = canvas.getContext('2d')!;
// 残影先画到这张画布上，再整张半透明贴过去（直接半透明画的话，关节重叠的地方会更深）
const ghost = document.createElement('canvas');
ghost.width = LIVE_W * dpr;
ghost.height = CELL_H * dpr;
const gctx = ghost.getContext('2d')!;

interface Posed {
  pose: Pose;
  sk: SolvedSkeleton;
  px: number;
  py: number;
  yaw: number;
}

function posed(id: string, after: boolean, frame: number): Posed {
  const p = poseFighter(fighter, build, stance, { clip: after ? `fx:${id}` : id, frame });
  // 空中的招（片段没有地面可踩）抬到跳跃的高度看
  const air = MOVES[id]?.stance === 'air' ? 70 : 0;
  return { pose: p.pose, sk: p.sk, px: p.px, py: p.py + air, yaw: p.yaw + YAW };
}

let tick = 0;

function figure(c: CanvasRenderingContext2D, id: string, p: Posed, x: number, ground: number): void {
  // 变形枪：招式点名了手持形态就用那一套
  const form = MOVES[id]?.wieldForm;
  const held = (form && views.forms?.[form]) || views.wield;
  const equip = SAMPLES[id].wield ? held[SAMPLES[id].limb === 'arm_L' ? 'hand_L' : 'hand_R'] : views.equip;
  const hand = SAMPLES[id].limb === 'arm_L' ? ('hand_L' as const) : ('hand_R' as const);
  const shapes = handShapes({ moveId: id, wieldHand: SAMPLES[id].wield ? hand : undefined, stanceHands: stance.hands });
  const opts = { yaw: p.yaw, body, rim: RIM_REST, tick, wind: WIND, shapes };
  c.save();
  c.translate(x, ground);
  c.scale(K, K);
  c.translate(p.px, -p.py);
  if (THREE) drawFighter(c, p.sk, pal, equip, opts);
  else drawRig(c, p.sk, pal, equip, opts);
  c.restore();
}

/** 画一格：改后的在挥得快的那几帧先补残影 */
function cell(id: string, after: boolean, frame: number, left: number, top: number, w: number): void {
  const x = left + w * 0.42;
  const ground = top + CELL_H - 22 * K;
  const now = posed(id, after, frame);
  // 只在出招到打中的那一段补残影（收招不补）
  if (after && on('smear') && frame >= 1 && frame <= SAMPLES[id].hit) {
    const limb = SAMPLES[id].limb;
    const prev = posed(id, true, frame - 1);
    for (const g of smearGhosts(tipSpeed(prev.sk, now.sk, limb, now.px - prev.px, prev.py - now.py))) {
      const early = posed(id, true, frame - g.back);
      const sk = solvePose(smearPose(now.pose, now.sk, early.pose, early.sk, limb));
      gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      gctx.clearRect(0, 0, LIVE_W, CELL_H);
      figure(gctx, id, { ...now, sk }, w * 0.42, CELL_H - 22 * K);
      ctx.save();
      ctx.globalAlpha = g.alpha;
      ctx.drawImage(ghost, 0, 0, ghost.width, ghost.height, left, top, LIVE_W, CELL_H);
      ctx.restore();
    }
  }
  figure(ctx, id, now, x, ground);
}

/** 出招那只手 / 脚的末端离第 0 帧的位置有多远，逐帧 */
function travel(id: string, after: boolean): number[] {
  const bone = LIMB_CHAINS[SAMPLES[id].limb].end;
  const at = (f: number): [number, number] => {
    const p = posed(id, after, f);
    const b = p.sk[bone];
    const a = (b.angle * Math.PI) / 180;
    return [b.x + Math.cos(a) * b.length + p.px, b.y + Math.sin(a) * b.length - p.py];
  };
  const o = at(0);
  const out: number[] = [];
  for (let f = 0; f <= SAMPLES[id].fx.length; f++) {
    const t = at(f);
    out.push(Math.hypot(t[0] - o[0], t[1] - o[1]));
  }
  return out;
}

function graph(id: string, after: boolean, frame: number, left: number, top: number): void {
  const d = travel(id, after);
  const max = Math.max(...travel(id, false), ...travel(id, true), 1);
  const gw = LIVE_W - 20;
  const gh = 34 * K;
  const gy = top + 24 + gh;
  ctx.strokeStyle = after ? '#ffd35a' : '#8fa0bd';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  d.forEach((v, f) => {
    const px = left + 10 + (f / (d.length - 1)) * gw;
    const py = gy - (v / max) * gh;
    if (f) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  });
  ctx.stroke();
  const f = Math.min(frame, d.length - 1);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(left + 10 + (f / (d.length - 1)) * gw, gy - (d[f] / max) * gh, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
}

/** 播完以后停在站姿的帧数，再从头播 */
const REST = 24;

function render(): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#2a3040';
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.font = '12px system-ui';
  ids.forEach((id, i) => {
    const s = SAMPLES[id];
    const live = Math.min(s.fx.length, Math.floor(tick / speed()) % (s.fx.length + REST));
    for (const after of STRIP ? [false] : [false, true]) {
      const top = (i * ROWS + (after ? 1 : 0)) * CELL_H;
      ctx.fillStyle = after ? '#2f3648' : '#2a3040';
      ctx.fillRect(0, top, W, CELL_H);
      ctx.strokeStyle = '#3c4458';
      ctx.strokeRect(0.5, top + 0.5, LIVE_W, CELL_H);
      cell(id, after, live, 0, top, LIVE_W);
      graph(id, after, live, 0, top);
      ctx.fillStyle = after ? '#ffd35a' : '#cfd6e4';
      ctx.fillText(STRIP ? `${s.name}  #${live}` : `${s.name}  ${after ? '改后' : '改前'}  #${live}`, 8, top + 16);
      s.strip.forEach((f, n) => {
        const left = LIVE_W + n * CELL_W;
        ctx.strokeStyle = '#3c4458';
        ctx.strokeRect(left + 0.5, top + 0.5, CELL_W, CELL_H);
        cell(id, after, f, left, top, CELL_W);
        ctx.fillStyle = '#9aa5ba';
        ctx.fillText(`#${f}`, left + 8, top + 16);
      });
    }
  });
}

function draw(): void {
  tick++;
  render();
  requestAnimationFrame(draw);
}
draw();
// 页面在后台时浏览器不跑动画：截图前手动画一遍（window.animfxRender(第几拍)）
(window as unknown as { animfxRender?: (t?: number) => void }).animfxRender = (t) => {
  if (t !== undefined) tick = t;
  render();
};
