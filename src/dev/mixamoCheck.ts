import {
  AmbientLight, AnimationClip, AnimationMixer, BackSide, Box3, Color, DataTexture, DirectionalLight, Group, Mesh, MeshBasicMaterial, MeshToonMaterial,
  NearestFilter, OrthographicCamera, RedFormat, Scene, SkinnedMesh, Vector3, WebGLRenderer, type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bodyById } from '../data/bodies';
import { KITS } from '../data/kits';
import { MOVES } from '../data/moves';
import { buildEquipViews, loadoutBuild, loadoutItems } from '../equipment/registry';
import { createGame } from '../logic/sim';
import { CLIPS } from '../render/animations';
import { paletteFor } from '../render/colors';
import { poseFighter } from '../render/fighterPose';
import { RIM_REST } from '../render/light';
import { drawRig } from '../render/rig';
import { stanceById } from '../render/stances';

// 开发用（mixamo.html，不进正式构建）：现成的 3D 动作放进这个游戏是什么样。
// 动作按帧数据拉伸：起手段拉到「打中的那一刻」，之后的段拉到收招结束；判定框不动。
// 根骨骼的水平位移去掉（游戏逻辑自己挪人），只留上下。

const q = new URLSearchParams(location.search);
const URL_GLB = '/local-proto/greatsword.glb';
const K = Number(q.get('zoom') ?? 1.3);
const CELL_W = Math.round(230 * K);
const CELL_H = Math.round(250 * K);
/** 人的身高（游戏像素）：标准体型从脚底到头顶大约这么高 */
const HEIGHT = 170;
const RAD = Math.PI / 180;

/**
 * 招式 → 动作片段。t0 / t1 = 截取片段的哪一段（秒），hit = 打中的那一刻（秒）；
 * loop = 循环的动作（待机、走、跑），按原速播。clip 不写 = 只看 2D
 */
interface Map3 { move: string; clip: string; t0?: number; t1?: number; hit?: number; loop?: boolean; label?: string; strike?: 'hand' | 'foot' }
const MAP: Map3[] = [
  { move: 'idle', clip: 'great sword idle', loop: true, label: '待机' },
  { move: 'walk', clip: 'great sword walk', loop: true, label: '前走' },
  { move: 'run', clip: 'great sword run', loop: true, label: '跑' },
  { move: 's_lp', clip: 'great sword attack', label: '站轻拳 → 剑柄撞击' },
  { move: 's_hp', clip: 'great sword slash', label: '站重拳 → 斩' },
  { move: 's_hk', clip: 'great sword kick', strike: 'foot', label: '站重脚 → 侧踢' },
  { move: 'c_hp_sword', clip: 'great sword slash (5)', label: '蹲重拳 → 蹲斩' },
  { move: 'sp_wave_sword', clip: 'great sword slash (3)', label: '波动剑 → 斩' },
  { move: 'hit', clip: 'great sword impact', label: '受击' },
  { move: 'block', clip: 'great sword blocking', label: '防御' },
];

// ---------------------------------------------------------------- 3D
const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(CELL_W, CELL_H, false);
const scene = new Scene();
const cam = new OrthographicCamera(-CELL_W / 2 / K, CELL_W / 2 / K, CELL_H / K - 24, -24, -1000, 1000);
cam.position.set(0, 0, 500);
scene.add(new AmbientLight(0xffffff, 1.4));
const sun = new DirectionalLight(0xffffff, 2.2);
sun.position.set(0.4, 0.7, 0.6);
scene.add(sun);

const grad = new DataTexture(new Uint8Array([90, 170, 255]), 3, 1, RedFormat);
grad.minFilter = grad.magFilter = NearestFilter;
grad.needsUpdate = true;

function outlineMat(w: number): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color: new Color('#0b0a10'), side: BackSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += normalize(normal) * ${w.toFixed(3)};`);
  };
  return m;
}

const gltf = await new GLTFLoader().loadAsync(URL_GLB);
const model = gltf.scene;
// 材质换成卡通的，再加一圈描边（同一套骨架的背面外扩）
const skinned: SkinnedMesh[] = [];
model.traverse((o) => {
  if ((o as SkinnedMesh).isSkinnedMesh) skinned.push(o as SkinnedMesh);
});
const box = new Box3().setFromObject(model);
const size = box.getSize(new Vector3());
const S = HEIGHT / size.y;
for (const m of skinned) {
  const joints = /joint/i.test(m.name);
  m.material = new MeshToonMaterial({ color: new Color(joints ? '#3a3f52' : '#c9d0db'), gradientMap: grad });
  const hull = new SkinnedMesh(m.geometry, outlineMat(1.1 / S));
  hull.bind(m.skeleton, m.bindMatrix);
  m.parent!.add(hull);
}
const holder = new Group();
holder.add(model);
model.scale.setScalar(S);
model.position.y = -box.min.y * S;
scene.add(holder);

// 去掉根骨骼的水平位移
const clips = new Map<string, AnimationClip>();
for (const c of gltf.animations) {
  for (const t of c.tracks) {
    if (/Hips\.position$/.test(t.name)) {
      // 骨架整体转过、缩放过：胯骨在父节点坐标里哪一轴是高度不一定，取第一帧绝对值最大的那一轴当高度，另外两轴抹平
      const v = t.values;
      const up = [0, 1, 2].reduce((m, i) => (Math.abs(v[i]) > Math.abs(v[m]) ? i : m), 0);
      for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) if (k !== up) v[i + k] = v[k];
    }
  }
  clips.set(c.name, c);
}
const mixer = new AnimationMixer(model);

// 剑：Mixamo 的包里没有道具，借驱魔士的手持大剑（握把中心在它自己的 x = 4）挂到右手骨上。
// ?sw=转 x,y,z（度，在手骨的坐标里）&so=偏移 x,y,z（厘米，手骨坐标；Mixamo 的手骨 +Y 指向手指）
const swordTip = new Group();
const ex = await new GLTFLoader().loadAsync('/equipment3d/exorcist.glb');
const swordSrc = ex.scene.getObjectByName('ex_sword_hand');
const handBone = model.getObjectByName('mixamorigRightHand') ?? model.getObjectByName('mixamorig:RightHand');
if (swordSrc && handBone) {
  const sw = swordSrc.clone(true);
  sw.position.set(-4, 0, 0);
  sw.rotation.set(0, 0, 0);
  sw.scale.setScalar(1);
  const meshes: Mesh[] = [];
  sw.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  for (const m of meshes) {
    const src = m.material as MeshToonMaterial;
    m.material = new MeshToonMaterial({ color: src.color, gradientMap: grad });
    m.add(new Mesh(m.geometry, outlineMat(1.1)));
  }
  const wrap = new Group();
  const [rx, ry, rz] = (q.get('sw') ?? '0,0,90').split(',').map(Number);
  const [ox, oy, oz] = (q.get('so') ?? '0,8,2').split(',').map(Number);
  wrap.rotation.set(rx * RAD, ry * RAD, rz * RAD);
  wrap.position.set(ox, oy, oz);
  wrap.add(sw);
  // 剑尖（握把中心往前 74）：找「打中的那一刻」用
  swordTip.position.set(74, 0, 0);
  wrap.add(swordTip);
  handBone.add(wrap);
  model.updateMatrixWorld(true);
  const ws = new Vector3();
  handBone.getWorldScale(ws);
  // 手骨的世界缩放（厘米 → 游戏像素）抵掉，剑按游戏像素的尺寸
  wrap.scale.setScalar(1 / ws.x);
}

/** 打中的那一刻：剑尖（或踢的那只脚）伸得最靠前的那一帧（人自己的前方 = Mixamo 的 +Z） */
const hitCache = new Map<string, number>();
function autoHit(clip: AnimationClip, strike: 'hand' | 'foot' = 'hand'): number {
  const key = `${clip.name}|${strike}`;
  const got = hitCache.get(key);
  if (got !== undefined) return got;
  const pts = strike === 'hand' ? [swordTip] : ['mixamorigRightFoot', 'mixamorigLeftFoot'].map((n) => model.getObjectByName(n)!);
  const p = new Vector3();
  let best = clip.duration / 2;
  let top = -Infinity;
  for (let t = 0; t <= clip.duration; t += 1 / 60) {
    pose3(clip, t);
    model.updateMatrixWorld(true);
    for (const o of pts) {
      model.worldToLocal(o.getWorldPosition(p));
      if (p.z > top) {
        top = p.z;
        best = t;
      }
    }
  }
  hitCache.set(key, best);
  return best;
}

function pose3(clip: AnimationClip, t: number): void {
  mixer.stopAllAction();
  const a = mixer.clipAction(clip);
  a.reset().play();
  a.time = Math.max(0, Math.min(clip.duration - 1e-4, t));
  mixer.update(0);
}

function render3(ctx: CanvasRenderingContext2D, x: number, y: number, yaw: number, face = 1): void {
  // Mixamo 的人面朝 +Z；游戏里面朝 +X（右），再按站姿转身
  holder.rotation.y = Math.PI / 2 - yaw * RAD;
  holder.scale.x = face;
  renderer.render(scene, cam);
  ctx.drawImage(renderer.domElement, x, y, CELL_W, CELL_H);
}

// ---------------------------------------------------------------- 页面
const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const info = document.getElementById('info')!;

if (q.has('atlas')) {
  const only = q.get('only')?.split(',');
  const list = [...clips.values()].filter((c) => !only || only.some((o) => c.name === o));
  const cols = 8;
  canvas.width = cols * CELL_W;
  canvas.height = Math.ceil(list.length / cols) * CELL_H;
  const frac = Number(q.get('t') ?? 0.5);
  ctx.fillStyle = '#2a3040';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  list.forEach((c, i) => {
    const x = (i % cols) * CELL_W;
    const y = Math.floor(i / cols) * CELL_H;
    pose3(c, c.duration * frac);
    render3(ctx, x, y, Number(q.get('yaw') ?? 20));
    ctx.strokeStyle = '#3c4458';
    ctx.strokeRect(x + 0.5, y + 0.5, CELL_W, CELL_H);
    ctx.fillStyle = '#cfd6e4';
    ctx.font = '12px system-ui';
    ctx.fillText(`${i} ${c.name}  ${c.duration.toFixed(2)}s`, x + 6, y + 14);
  });
  info.textContent = JSON.stringify(list.map((c, i) => [i, c.name, +c.duration.toFixed(2)]));
} else {
  const kit = KITS.find((k) => k.id === (q.get('kit') ?? 'exorcist'))!;
  const stance = stanceById(kit.stance ?? 'karate');
  const build = loadoutBuild(kit.loadout, undefined, stance.id, kit.body);
  const views = buildEquipViews(loadoutItems(kit.loadout), stance.id);
  const pal = paletteFor(0, kit.colors);
  const body = bodyById(kit.body ?? 'standard').shape;
  const pick = q.get('moves')?.split(',');
  const rows = MAP.filter((m) => !pick || pick.includes(m.move));
  const COLS = ['2D', 'Mixamo 动作（按帧数据拉伸）'];
  canvas.width = COLS.length * CELL_W;
  canvas.height = rows.length * CELL_H;
  // ?phase=hit = 每一行停在第一帧打得到的那一帧；?phase=0.3 = 停在这一招的 30% 处；不写 = 动起来
  const phase = q.get('phase');
  let tick = 0;
  const draw = () => {
    tick++;
    ctx.fillStyle = '#2a3040';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    rows.forEach((m, row) => {
      const mv = MOVES[m.move];
      const total = mv ? mv.startup - 1 + mv.active + mv.recovery : Math.max(1, CLIPS[m.move]?.length ?? 60);
      const frame = phase === null ? Math.floor(tick / 2) % total : phase === 'hit' ? (mv ? mv.startup - 1 : Math.floor(total / 2)) : Math.min(total - 1, Math.floor(Number(phase) * total));
      const f = { ...createGame().fighters[0], x: 0, facing: 1 as const };
      const { sk, px, py, yaw } = poseFighter(f, build, stance, { clip: m.move, frame });
      const y = row * CELL_H;
      const ground = y + CELL_H - 24 * K;
      // 2D
      ctx.save();
      ctx.translate(CELL_W / 2, ground);
      ctx.scale(K, K);
      ctx.translate(px, -py);
      drawRig(ctx, sk, pal, mv?.wield ? views.wield.hand_R : views.equip, { yaw, body, rim: RIM_REST, tick });
      ctx.restore();
      // 3D：帧号 → 片段里的时间
      const clip = clips.get(m.clip);
      if (clip) {
        let t: number;
        if (m.loop) t = ((phase === null ? Math.floor(tick / 2) : frame) / 60) % clip.duration;
        else if (!mv) t = (clip.duration * frame) / total;
        else {
          const t0 = m.t0 ?? 0;
          const t1 = m.t1 ?? clip.duration;
          const hit = m.hit ?? autoHit(clip, m.strike);
          const hf = mv.startup - 1;
          t = frame <= hf ? t0 + ((hit - t0) * frame) / hf : hit + ((t1 - hit) * (frame - hf)) / Math.max(1, total - hf);
        }
        pose3(clip, t);
        render3(ctx, CELL_W, y, yaw);
      }
      ctx.strokeStyle = '#3c4458';
      for (let c = 0; c < COLS.length; c++) ctx.strokeRect(c * CELL_W + 0.5, y + 0.5, CELL_W, CELL_H);
      ctx.fillStyle = mv && frame >= mv.startup - 1 && frame < mv.startup - 1 + mv.active ? '#ff7a6b' : '#cfd6e4';
      ctx.font = '12px system-ui';
      ctx.fillText(`${m.label ?? m.move}  #${frame}/${total}${mv ? `（第 ${mv.startup} 帧起打得到）` : ''}`, 6, y + 14);
      ctx.fillStyle = '#cfd6e4';
      ctx.fillText(m.clip, CELL_W + 6, y + 14);
    });
    // 停住的时候也接着画：2D 的装备图是异步加载的
    requestAnimationFrame(draw);
  };
  draw();
}

export type { Object3D, Mesh };
