import { bodyById } from '../data/bodies';
import { KITS } from '../data/kits';
import { buildEquipViews, loadoutBuild, loadoutItems } from '../equipment/registry';
import type { Mood } from '../equipment/types';
import { createGame } from '../logic/sim';
import { CLIPS } from '../render/animations';
import { paletteFor } from '../render/colors';
import { backendFor, drawFighter } from '../render/fighterView';
import { poseFighter } from '../render/fighterPose';
import { RIM_REST } from '../render/light';
import { drawRig } from '../render/rig';
import { installFighter3d, loadedBackend } from '../render/rig3d';
import { stanceById } from '../render/stances';

// 开发用的对照页（rig3d.html，不进正式构建）：同一个姿势分别用 2D 和 3D 画，再叠在一起看手脚对不对得上，
// 后面几格是 3D 转到正面 / 背面 / 另一侧的样子。说明见 docs/fighter-3d-handoff.md。

const q = new URLSearchParams(location.search);
const kit = KITS.find((k) => k.id === (q.get('kit') ?? 'exorcist'))!;
const clips = (q.get('clip') ?? 'idle,walk,run,jump,crouch').split(',').filter((c) => CLIPS[c]);
const frame0 = Number(q.get('frame') ?? 0);
const wield = q.get('wield') === '1';
const mood = (q.get('mood') ?? undefined) as Mood | undefined;
const face = q.get('face') === '-1' ? -1 : 1;
const K = Number(q.get('zoom') ?? 1.5);

const stance = stanceById(kit.stance ?? 'karate');
const build = loadoutBuild(kit.loadout, undefined, stance.id, kit.body);
const views = buildEquipViews(loadoutItems(kit.loadout), stance.id);
const equip = wield ? views.wield.hand_R : views.equip;
const pal = paletteFor(0, kit.colors);
const body = bodyById(kit.body ?? 'standard').shape;

const CELL_W = 230 * K;
const CELL_H = 260 * K;
const ALL_COLS = ['2D', '3D', '叠在一起', '3D 正面 90°', '3D 朝后 180°', '3D 背面 270°', '3D 侧面 0°', '3D 斜前 45°', '3D 斜后 225°',
  'IK', 'IK 叠在 2D 上', 'IK 正面 90°', 'IK 斜前 45°', 'IK 斜后 225°'];
/** IK 那几格（第 9 格起）：2D 姿势换算成立体的（render/rig3d/lift.ts）。?rules=depth / twist / 不写 = 都开 */
const RULES_Q = (q.get('rules') ?? 'depth,twist').split(',');
const RULES = { depth: RULES_Q.includes('depth'), twist: RULES_Q.includes('twist') };
const YAW_AT: Record<number, number> = { 3: 90, 4: 180, 5: 270, 6: 0, 7: 45, 8: 225, 11: 90, 12: 45, 13: 225 };
/** 只看其中几格：?cols=0,1,3 */
const PICK = (q.get('cols') ?? '0,1,2,3,4,5,6').split(',').map(Number).filter((n) => ALL_COLS[n]);
const COLS = PICK.map((n) => ALL_COLS[n]);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const dpr = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = COLS.length * CELL_W * dpr;
canvas.height = clips.length * CELL_H * dpr;
canvas.style.width = `${COLS.length * CELL_W}px`;
const ctx = canvas.getContext('2d')!;
// 不动画面设置：这台设备设成了「全部 2D」的话，3D 那几格也是 2D（标签里看得出来）
installFighter3d();

/**
 * 量耗时：?stress=40 = 每一格把人画 40 遍。画面跟不上刷新率以后，「两帧之间隔多久 ÷ 一帧画了几个人」就是画一个人的耗时
 * （显卡的活也算在里面）。结果在 window.rig3dGap：最近 120 帧的平均帧间隔（毫秒）和每帧画了几个人。
 * 2D 和 3D 分开量：?stress=40&cols=0 和 ?stress=40&cols=1
 */
const STRESS = Math.max(1, Number(q.get('stress') ?? 1));
const gaps: number[] = [];
let lastFrame = 0;

let tick = 0;
function draw(): void {
  tick++;
  const now = performance.now();
  if (lastFrame) gaps.push(now - lastFrame);
  lastFrame = now;
  if (gaps.length > 120) gaps.shift();
  (window as unknown as { rig3dGap?: unknown }).rig3dGap = { gapMs: gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length), perFrame: STRESS * clips.length * COLS.length };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#2a3040';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  clips.forEach((clip, row) => {
    const len = CLIPS[clip].length ?? 60;
    const frame = q.has('frame') ? frame0 : Math.floor(tick / 2) % Math.max(1, len);
    const f = { ...createGame().fighters[0], x: 0, facing: 1 as const };
    const { sk, px, py, yaw } = poseFighter(f, build, stance, { clip, frame });
    COLS.forEach((label, at) => {
      const col = PICK[at];
      const x = at * CELL_W + CELL_W / 2;
      const ground = row * CELL_H + CELL_H - 24 * K;
      ctx.strokeStyle = '#3c4458';
      ctx.strokeRect(at * CELL_W + 0.5, row * CELL_H + 0.5, CELL_W, CELL_H);
      ctx.beginPath();
      ctx.moveTo(at * CELL_W, ground);
      ctx.lineTo((at + 1) * CELL_W, ground);
      ctx.stroke();
      const opts = { yaw: YAW_AT[col] ?? yaw, lift: col >= 9 ? RULES : undefined, body, rim: RIM_REST, tick, mood, wind: [-0.2, 0] as [number, number] };
      const put = (three: boolean, alpha = 1, shift = 0) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x + shift, ground);
        ctx.scale(face * K, K);
        ctx.translate(px, -py);
        if (three) drawFighter(ctx, sk, pal, equip, opts);
        else drawRig(ctx, sk, pal, equip, opts);
        ctx.restore();
      };
      if (col === 2 || col === 10) {
        put(false);
        put(true, 0.55);
      } else for (let i = 0; i < STRESS; i++) put(col !== 0, 1, STRESS > 1 ? ((i % 10) - 5) * 8 * K : 0);
      ctx.fillStyle = '#cfd6e4';
      ctx.font = '12px system-ui';
      ctx.fillText(`${label}${col === 0 ? `  ${clip} #${frame}` : col === 1 ? `  (${backendFor(equip, opts)})` : ''}`, at * CELL_W + 8, row * CELL_H + 16);
    });
  });
  (window as unknown as { rig3dStats?: unknown }).rig3dStats = (loadedBackend() as { stats?: unknown } | null)?.stats;
  requestAnimationFrame(draw);
}
draw();
