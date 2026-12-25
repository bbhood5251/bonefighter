import { bodyById } from '../data/bodies';
import { KITS, type Kit } from '../data/kits';
import { buildEquipViews, loadoutBuild, loadoutItems } from '../equipment/registry';
import type { FighterBuild } from '../logic/build';
import { SUB } from '../logic/fixed';
import { IN } from '../logic/input';
import { createGame, step } from '../logic/sim';
import type { Fighter } from '../logic/types';
import { paletteFor } from '../render/colors';
import { poseFighter } from '../render/fighterPose';
import { RIM_REST } from '../render/light';
import { Ragdoll, blendBody, type HitStyle } from '../render/ragdoll';
import { drawRig, type RigOptions } from '../render/rig';
import { handShapes } from '../render/shapes';
import type { SolvedSkeleton } from '../render/skeleton';
import { stanceById } from '../render/stances';

// 开发用的对比页（ragdoll.html，不进正式构建）：跑真的对局（logic/sim.ts），同一场里挨打的人按两种画法画。
// 参数：?kit=ninja（挨打的穿哪套）。截图用：window.ragdollRender(第几帧, 种子)

const { RIGHT: R, DOWN: D, HP, HK } = IN;
const kitOf = (id: string): Kit => KITS.find((k) => k.id === id)!;

interface Case { name: string; by: string; style: HitStyle; gap: number; keys: number[]; ko?: boolean }
const CASES: Case[] = [
  { name: '扫腿', by: 'flame', style: 'low', gap: 70, keys: [D, D, D | HK, D] },
  { name: '升龙（上勾拳）', by: 'flame', style: 'up', gap: 50, keys: [R, D, D | R | HP] },
  { name: '飞身蹬（重击）', by: 'juggernaut', style: 'mid', gap: 120, keys: [R, D, D | R | HK] },
  { name: '重拳 KO', by: 'flame', style: 'mid', gap: 60, keys: [HP], ko: true },
];

function outfit(k: Kit) {
  const stance = stanceById(k.stance ?? 'karate');
  const build = loadoutBuild(k.loadout, undefined, stance.id, k.body);
  return { stance, build, views: buildEquipViews(loadoutItems(k.loadout), stance.id), pal: paletteFor(0, k.colors), shape: bodyById(k.body ?? 'standard').shape };
}
type Outfit = ReturnType<typeof outfit>;

interface Drawn { sk: SolvedSkeleton; hip: { x: number; y: number }; yaw: number }
interface Frame { a: Fighter; b: Fighter; now: Drawn }
interface Take { frames: Frame[]; hit: number; att: Outfit; hitY: number; impact: number }

const START = 200;
const TAIL_KO = 110;

function posed(f: Fighter, build: FighterBuild, o: Outfit): Drawn {
  const p = poseFighter(f, build, o.stance);
  return { sk: p.sk, hip: { x: p.px, y: -p.py }, yaw: p.yaw };
}

/** 跑一场：记下每一帧两个人的状态 */
function record(c: Case, vic: Outfit): Take {
  const att = outfit(kitOf(c.by));
  const s = createGame([att.build, vic.build]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = START * SUB;
  s.fighters[1].x = (START + c.gap) * SUB;
  if (c.ko) s.fighters[1].hp = 1;
  const frames: Frame[] = [];
  let hit = -1;
  let hitY = 80;
  let up = 0;
  for (let t = 0; t < 260; t++) {
    step(s, [c.keys[t - 6] ?? 0, 0]);
    const [a, b] = s.fighters;
    const e = s.events.find((x) => x.kind === 'hit' && x.attacker === 0);
    if (e && hit < 0) {
      hit = t;
      hitY = e.y;
    }
    frames.push({ a: structuredClone(a), b: structuredClone(b), now: posed(b, s.builds[1], vic) });
    // 起身站好再多停一会儿；KO 不起来，躺一会儿
    if (hit >= 0 && (c.ko ? t > hit + TAIL_KO : b.state === 'idle' && ++up > 24)) break;
  }
  return { frames, hit, att, hitY, impact: frames.findIndex((f, i) => i > hit && f.b.y === 0 && f.b.vy === 0 && (f.b.state === 'knockdown' || f.b.state === 'ko')) };
}

const FLYING = new Set(['airHit', 'knockdown', 'ko']);
/** 起身前几帧收回到照旧的倒地姿势，接上起身动作 */
const RETURN = 14;

/** 照着记下来的对局，算挨打的人半物理的样子 */
function simulate(c: Case, take: Take, vic: Outfit, seed: number): Drawn[] {
  const size = vic.build.sizePct / 100;
  let rag: Ragdoll | null = null;
  let x0 = 0;
  let dir = 1;
  let yaw = 0;
  return take.frames.map((f, i) => {
    const b = f.b;
    if (!FLYING.has(b.state)) {
      rag = null;
      return f.now;
    }
    const local = (): number => ((b.x / SUB - x0) * dir) / size;
    if (!rag) {
      const prev = take.frames[i - 1];
      x0 = b.x / SUB;
      dir = b.facing;
      yaw = prev.now.yaw;
      rag = new Ragdoll({
        sk: prev.now.sk, hip: prev.now.hip, style: c.style, ko: !!c.ko, seed,
        vx: (b.vx / SUB) * dir / size, vy: b.vy / SUB / size, gravity: vic.build.gravity / SUB / size,
        hitY: take.hitY / size, weight: vic.build.stats.wgt,
      });
    }
    if (b.hitstop <= 0) rag.step({ x: local(), y: b.y / SUB / size, vy: b.vy, grounded: b.y === 0 && b.vy === 0 && b.state !== 'airHit' });
    const k = b.state === 'knockdown' ? Math.min(1, Math.max(0, 1 - (b.stun - 1) / RETURN)) : 0;
    const e = k * k * (3 - 2 * k);
    // 骨骼的位置是以刚被打中时的脚底为原点算的，换回现在的脚底
    const v = blendBody(rag.body(), { sk: f.now.sk, hip: { x: f.now.hip.x + local(), y: f.now.hip.y } }, e);
    return { sk: v.sk, hip: { x: v.hip.x - local(), y: v.hip.y }, yaw: yaw + (f.now.yaw - yaw) * e };
  });
}

// ---------------------------------------------------------------- 画

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const dpr = Math.min(window.devicePixelRatio || 1, 2);
const K = 0.8;
const CW = 370;
const CH = 205;
const LIE_W = 170;
const LIES = 3;
const W = CW * 2 + LIE_W * LIES;
canvas.width = W * dpr;
canvas.height = CASES.length * CH * dpr;
canvas.style.width = `${W}px`;

function figure(f: Fighter, d: Drawn, o: Outfit, x: number, ground: number, tick: number): void {
  const mood = f.state === 'knockdown' || f.state === 'ko' ? 'down' : f.state === 'airHit' || f.state === 'hitstun' ? 'hurt' : undefined;
  const shapes = handShapes({ mood, moveId: f.move?.id, stanceHands: o.stance.hands });
  const size = o.build.sizePct / 100;
  // 躺着时压在身下的披风、背包会画到地面以下：和对战里一样裁掉
  const lying = mood === 'down' && f.y === 0 && f.vy === 0;
  const opts: RigOptions = { yaw: d.yaw, body: o.shape, rim: RIM_REST, tick, wind: [-0.1, 0], shapes, mood };
  ctx.save();
  if (lying) {
    ctx.beginPath();
    ctx.rect(x - 400, ground - 600, 800, 604);
    ctx.clip();
  }
  ctx.translate(x, ground - (f.y / SUB) * K);
  ctx.scale(f.facing * size * K, size * K);
  ctx.translate(d.hip.x, d.hip.y);
  drawRig(ctx, d.sk, o.pal, o.views.equip, opts);
  ctx.restore();
}

const pick = document.getElementById('kit') as HTMLSelectElement;
pick.innerHTML = KITS.map((k) => `<option value="${k.id}">${k.name}</option>`).join('');
pick.value = new URLSearchParams(location.search).get('kit') ?? 'ninja';

let vic: Outfit;
let takes: Take[];
let rags: Drawn[][];
let lies: Drawn[][];
let seed = 1;
function reseed(): void {
  rags = CASES.map((c, i) => simulate(c, takes[i], vic, seed + i * 101));
  // 躺稳了、还没开始收回去的那一帧
  lies = CASES.map((c, i) => Array.from({ length: LIES }, (_, n) => simulate(c, takes[i], vic, seed + i * 101 + n + 1)[lieFrame(i)]));
}
function lieFrame(i: number): number {
  const t = takes[i];
  if (CASES[i].ko) return t.frames.length - 1;
  const up = t.frames.findIndex((f, k) => k > t.hit && f.b.state === 'getup');
  return up - RETURN - 2;
}
function rebuild(): void {
  vic = outfit(kitOf(pick.value));
  takes = CASES.map((c) => record(c, vic));
  reseed();
}
rebuild();

const LONG = (): number => Math.max(...takes.map((t) => t.frames.length)) + 20;
let frame = 0;

let sheet: { every: number; phys: boolean; from: number } | null = null;
function renderSheet(o: { every: number; phys: boolean; from: number }): void {
  const n = 12;
  const w = W / n;
  CASES.forEach((_, i) => {
    const t = takes[i];
    const ground = (i + 1) * CH - 22;
    ctx.fillStyle = '#2a3040';
    ctx.fillRect(0, i * CH, W, CH);
    for (let c = 0; c < n; c++) {
      const k = Math.min(t.frames.length - 1, t.hit + o.from + c * o.every);
      ctx.save();
      ctx.beginPath();
      ctx.rect(c * w, i * CH, w, CH);
      ctx.clip();
      ctx.strokeStyle = '#444d63';
      ctx.strokeRect(c * w + 0.5, i * CH + 0.5, w, CH);
      ctx.fillStyle = '#20242f';
      ctx.fillRect(c * w, ground, w, 22);
      figure(t.frames[k].b, o.phys ? rags[i][k] : t.frames[k].now, vic, c * w + w / 2, ground, 0);
      ctx.fillStyle = '#cfd6e4';
      ctx.fillText(`+${k - t.hit} ${t.frames[k].b.state}`, c * w + 5, i * CH + 14);
      ctx.restore();
    }
  });
}

function render(): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = '12px system-ui';
  if (sheet) return renderSheet(sheet);
  CASES.forEach((c, i) => {
    const t = takes[i];
    const n = Math.min(frame, t.frames.length - 1);
    const f = t.frames[n];
    const top = i * CH;
    const ground = top + CH - 22;
    for (let col = 0; col < 2 + LIES; col++) {
      const left = col < 2 ? col * CW : CW * 2 + (col - 2) * LIE_W;
      const w = col < 2 ? CW : LIE_W;
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, w, CH);
      ctx.clip();
      ctx.fillStyle = col === 1 ? '#323a50' : '#2a3040';
      ctx.fillRect(left, top, w, CH);
      ctx.fillStyle = '#20242f';
      ctx.fillRect(left, ground, w, 22);
      ctx.strokeStyle = '#444d63';
      ctx.strokeRect(left + 0.5, top + 0.5, w, CH);
      if (col < 2) {
        const at = (x: number): number => left + 70 + (x / SUB - START) * K;
        figure(f.a, posed(f.a, t.att.build, t.att), t.att, at(f.a.x), ground, frame);
        figure(f.b, col ? rags[i][n] : f.now, vic, at(f.b.x), ground, frame);
      } else {
        const lf = t.frames[lieFrame(i)];
        // 按头和脚的中点居中
        const d = lies[i][col - 2];
        const mid = (d.sk.head.x + (d.sk.foot_R.x + d.sk.foot_L.x) / 2) / 2 + d.hip.x;
        figure(lf.b, d, vic, left + w / 2 - mid * lf.b.facing * K * (vic.build.sizePct / 100), ground, 0);
      }
      ctx.fillStyle = col === 1 ? '#ffd35a' : '#cfd6e4';
      ctx.fillText(col === 0 ? `${c.name} · 现在` : col === 1 ? `${c.name} · 半物理` : `再打一次 ${col - 1}`, left + 8, top + 16);
      ctx.restore();
    }
  });
}

const speed = (): number => Number((document.querySelector('input[name=speed]:checked') as HTMLInputElement).value);
const auto = document.getElementById('auto') as HTMLInputElement;
let paused = false;
let clock = 0;
let last = performance.now();
function advance(): void {
  if (++frame >= LONG()) {
    frame = 0;
    if (auto.checked) {
      seed += 7;
      reseed();
    }
  }
}
function loop(now: number): void {
  clock += Math.min(100, now - last);
  last = now;
  const per = (1000 / 60) * speed();
  while (clock >= per) {
    clock -= per;
    if (!paused) advance();
  }
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

pick.addEventListener('change', () => { frame = 0; rebuild(); });
document.getElementById('next')!.addEventListener('click', () => { seed += 7; frame = 0; reseed(); });
document.getElementById('pause')!.addEventListener('click', (e) => { paused = !paused; (e.target as HTMLElement).textContent = paused ? '继续' : '暂停'; });
document.getElementById('step')!.addEventListener('click', () => { paused = true; document.getElementById('pause')!.textContent = '继续'; advance(); });

// 页面在后台时浏览器不跑动画：截图前手动画一帧
Object.assign(window, {
  /** 连续帧总览：每招一行，从挨打前一帧起每隔 every 帧一格；phys = 画半物理的还是现在的 */
  ragdollSheet(s: number, every = 5, phys = true, from = -1) {
    paused = true;
    seed = s;
    reseed();
    sheet = { every, phys, from };
    render();
  },
  ragdollRender(f: number, s?: number) {
    paused = true;
    sheet = null;
    frame = f;
    if (s !== undefined) { seed = s; reseed(); }
    render();
    return takes.map((t, i) => ({ name: CASES[i].name, hit: t.hit, impact: t.impact, end: t.frames.length, state: t.frames[Math.min(f, t.frames.length - 1)].b.state, hipY: Math.round(rags[i][Math.min(f, t.frames.length - 1)].hip.y) }));
  },
});
