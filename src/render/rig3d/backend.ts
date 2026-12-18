import {
  BackSide, BufferAttribute, Color, CustomBlending, FrontSide, MaxEquation, OneFactor, Group, Matrix4, Mesh, OrthographicCamera, Scene, ShaderMaterial, Vector3, WebGLRenderer,
  type BufferGeometry, type Material, type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { EquipPart, EquipView, Mood } from '../../equipment/types';
import type { FighterBackend } from '../fighterView';
import type { Palette, RigOptions } from '../rig';
import type { SolvedSkeleton } from '../skeleton';
import { liftBones, type LiftRules } from './lift';
import { ALL_SLOTS, BODY_URL, headModeled, outfitKey, outfitUrls, placeBones, planOutfit, slotFit } from './layout';

// 3D 人物画法（three.js）。这个文件连同 three.js 是按需加载的（见 ./index.ts），不进首屏包。
// 做法：一张离屏 WebGL 画布，所有角色共用；每画一个人：按 sk 摆好每根骨骼上的模型 → 正交相机从侧面渲染 → drawImage 贴到 2D 画布的骨盆位置。
// 模型是分段硬表面：每根骨骼一个（或几个）网格，不蒙皮。约定见 docs/fighter-3d-handoff.md。

const RAD = Math.PI / 180;
/** 画幅：以骨盆为中心的正方形（游戏像素）。人高约 190，举着大剑时剑尖离骨盆 200 出头 */
const FRAME = 520;
const HALF = FRAME / 2;
/** 离屏画布每个游戏像素最多渲染几个像素（跟着 2D 画布当时的缩放走，封顶） */
const MAX_RES = 3;
/** 描边宽度（游戏像素），颜色和 2D 的描边一样 */
const OUTLINE_W = 1.35;
/** 属性色描边：轮廓外面再泛一圈光，比描边宽这么多 */
const GLOW_W = 2.7;
const OUTLINE = new Color('#0b0a10');
/** 软部件（披风）最多偏多少度，和 2D 的 SWAY_MAX 一样 */
const SWAY_MAX = 62;

// ---------------------------------------------------------------- 着色：卡通三阶明暗 + 金属高光带

const VERT = /* glsl */ `
varying vec3 vN;
void main() {
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// 颜色全程按 sRGB 数值算（不走 three 的线性工作流）：和 2D 画布上的颜色直接对得上
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uMetal;
uniform float uTint;
uniform float uFlat;
uniform float uSoft;
uniform vec3 uLight;
varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  float l = dot(n, uLight);
  float band = l > 0.28 ? 1.0 : (l > -0.22 ? 0.8 : 0.6);
  if (uSoft > 0.5) band = l > 0.28 ? 1.0 : (l > -0.22 ? 0.93 : 0.85);
  if (uFlat > 0.5) band = 1.0;
  vec3 c = uColor * band;
  if (uMetal > 0.5) {
    // 金属：暗部更深，迎光的一条亮带
    c = uColor * (l > 0.28 ? 1.0 : (l > -0.22 ? 0.66 : 0.4));
    float h = dot(n, normalize(uLight + vec3(0.0, 0.0, 1.0)));
    if (h > 0.93) c = mix(c, vec3(1.0), 0.7);
  }
  c = c * uTint + uEmissive;
  gl_FragColor = vec4(c, 1.0);
}`;

const OUTLINE_VERT = /* glsl */ `
attribute vec3 smoothNormal;
uniform float uWidth;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normalize(smoothNormal) * uWidth, 1.0);
}`;
const OUTLINE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
void main() { gl_FragColor = vec4(uColor * uAlpha, uAlpha); }`;

/** 光从镜头这边的斜上方照过来（视图坐标） */
const LIGHT = new Vector3(0.35, 0.62, 0.7).normalize();

/** 调色板上的颜色：材质名是 pal_<名字> 的跟着角色配色走 */
const PAL_KEYS = ['gi', 'pants', 'skin', 'glove', 'shoe', 'belt', 'hair', 'neon', 'metal', 'metalDark'] as const;
type PalKey = (typeof PAL_KEYS)[number];

interface Paint {
  mat: ShaderMaterial;
  /** 跟着配色走的颜色 */
  pal?: PalKey;
  /** 发光材质：崩坏的装备不再发光 */
  glow: Color | null;
  /** 属于哪个部件（基础身体 = null） */
  part: EquipPart | null;
}

/** 描边要沿「平滑法线」外扩：硬边的顶点按位置合并、法线取平均，否则外扩后棱上会裂开 */
function addSmoothNormals(g: BufferGeometry): void {
  if (g.getAttribute('smoothNormal')) return;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const sum = new Map<string, [number, number, number]>();
  const key = (i: number) => `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const s = sum.get(k) ?? [0, 0, 0];
    s[0] += nor.getX(i);
    s[1] += nor.getY(i);
    s[2] += nor.getZ(i);
    sum.set(k, s);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = sum.get(key(i))!;
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    out.set([s[0] / len, s[1] / len, s[2] / len], i * 3);
  }
  g.setAttribute('smoothNormal', new BufferAttribute(out, 3));
}

// ---------------------------------------------------------------- 模型文件

type Loaded = { state: 'loading' } | { state: 'ready'; scene: Object3D } | { state: 'error' };
const files = new Map<string, Loaded>();
const loader = new GLTFLoader();

function load(url: string): Loaded {
  let f = files.get(url);
  if (f) return f;
  f = { state: 'loading' };
  files.set(url, f);
  loader.load(
    url,
    (g) => files.set(url, { state: 'ready', scene: g.scene }),
    undefined,
    (e) => {
      // 坏的 / 下不到的模型：这一身一直用 2D
      files.set(url, { state: 'error' });
      console.warn('[rig3d] model failed to load', url, e);
    },
  );
  return f;
}

// ---------------------------------------------------------------- 装好的一副模型

interface PartNode {
  part: EquipPart | null;
  root: Object3D;
  /** 表情 / 状态的子节点（名字 mood_<状态>）；没有 = 这个部件不分状态 */
  moods: Map<string, Object3D> | null;
  /** 会飘的那一层（名字以 sway 开头的子节点，它的原点就是转轴）；没有 = 整个部件绕挂点转 */
  sway: Object3D;
}

interface Rig {
  root: Group;
  bones: Record<string, Group>;
  /** 每根骨骼里按体型缩放的那一层 */
  fits: Record<string, Group>;
  nodes: PartNode[];
  paints: Paint[];
  outlines: { mat: ShaderMaterial; part: EquipPart | null }[];
  /** 属性色的光圈（只有带属性色的装备部件有） */
  glows: { mat: ShaderMaterial; part: EquipPart; meshes: Mesh[] }[];
  used: number;
}

function buildRig(equip: EquipView | null): Rig {
  const root = new Group();
  const bones: Record<string, Group> = {};
  const fits: Record<string, Group> = {};
  const nodes: PartNode[] = [];
  const paints: Paint[] = [];
  const outlines: Rig['outlines'] = [];
  const glows: Rig['glows'] = [];
  for (const slot of ALL_SLOTS) {
    const bone = new Group();
    const fit = new Group();
    bone.add(fit);
    root.add(bone);
    bones[slot] = bone;
    fits[slot] = fit;
  }
  const add = (slot: string, url: string, node: string | undefined, part: EquipPart | null) => {
    const file = files.get(url);
    if (file?.state !== 'ready') throw new Error(`rig3d: model not loaded: ${url}`);
    const src = node ? file.scene.getObjectByName(node) : file.scene;
    if (!src) throw new Error(`rig3d: node "${node}" not in ${url}`);
    const obj = src.clone(true);
    // 文件里节点自己的位置不算（一整套放在一个文件里时各节点可以摆开），原点就是关节
    obj.position.set(0, 0, 0);
    obj.rotation.set(0, 0, 0);
    obj.scale.set(1, 1, 1);
    const outlineMat = new ShaderMaterial({ vertexShader: OUTLINE_VERT, fragmentShader: OUTLINE_FRAG, side: BackSide, uniforms: { uColor: { value: OUTLINE.clone() }, uAlpha: { value: 1 }, uWidth: { value: OUTLINE_W } } });
    outlines.push({ mat: outlineMat, part });
    // 属性色的光圈：再大一圈的外壳，半透明、不写深度，只有露在轮廓外面的那一圈看得见。用「取最大值」混合，几块外壳叠在一起不会越叠越亮
    const glow = part?.rim
      ? {
          part,
          meshes: [] as Mesh[],
          mat: new ShaderMaterial({
            vertexShader: OUTLINE_VERT, fragmentShader: OUTLINE_FRAG, side: BackSide, transparent: true, depthWrite: false,
            blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
            uniforms: { uColor: { value: new Color(part.rim) }, uAlpha: { value: 0 }, uWidth: { value: GLOW_W } },
          }),
        }
      : null;
    if (glow) glows.push(glow);
    const made = new Map<Material, ShaderMaterial>();
    const meshes: Mesh[] = [];
    obj.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh);
    });
    for (const mesh of meshes) {
      const srcMat = mesh.material as Material & { color?: Color; emissive?: Color; metalness?: number; roughness?: number };
      let mat = made.get(srcMat);
      if (!mat) {
        const pal = PAL_KEYS.find((k) => srcMat.name === `pal_${k}` || srcMat.name.startsWith(`pal_${k}.`));
        const color = (srcMat.color ?? new Color('#888888')).clone().convertLinearToSRGB();
        const em = srcMat.emissive && srcMat.emissive.getHex() ? srcMat.emissive.clone().convertLinearToSRGB() : null;
        mat = new ShaderMaterial({
          vertexShader: VERT,
          fragmentShader: FRAG,
          side: FrontSide,
          uniforms: {
            uColor: { value: color },
            uEmissive: { value: em ? em.clone() : new Color(0) },
            uMetal: { value: (srcMat.metalness ?? 0) > 0.5 ? 1 : 0 },
            uTint: { value: 1 },
            uSoft: { value: (srcMat.roughness ?? 0) > 0.95 ? 1 : 0 },
            uFlat: { value: srcMat.name.startsWith('flat_') ? 1 : 0 },
            uLight: { value: LIGHT },
          },
        });
        made.set(srcMat, mat);
        paints.push({ mat, pal, glow: em, part });
      }
      mesh.material = mat;
      addSmoothNormals(mesh.geometry);
      // 材质名 flat_ 开头的是贴在表面上的小片（五官）：不算明暗、不描边、不带光晕
      if (srcMat.name.startsWith('flat_')) continue;
      // 描边：同一个网格沿法线外扩一圈、只画背面
      const hull = new Mesh(mesh.geometry, outlineMat);
      mesh.add(hull);
      if (glow) {
        const halo = new Mesh(mesh.geometry, glow.mat);
        mesh.add(halo);
        glow.meshes.push(halo);
      }
    }
    // 约定的子节点：mood_<状态>（表情，只显示当前那一个）、sway…（会飘的那一层）。找到就不再往里找
    // （一个节点有几种材质时，加载器会把它拆成几个同名前缀的子网格）
    let moods: Map<string, Object3D> | null = null;
    let sway: Object3D = obj;
    const scan = (o: Object3D) => {
      for (const c of o.children) {
        if (c.name.startsWith('mood_')) (moods ??= new Map()).set(c.name.slice(5), c);
        else if (c.name.startsWith('sway')) sway = c;
        else scan(c);
      }
    };
    scan(obj);
    fits[slot].add(obj);
    nodes.push({ part, root: obj, moods, sway });
  };
  for (const plan of planOutfit(equip)) {
    if (plan.base) add(plan.slot, BODY_URL, plan.slot.replace(/_L$/, '_R'), null);
    for (const p of plan.parts) add(plan.slot, p.model!.url, p.model!.node, p);
  }
  return { root, bones, fits, nodes, paints, outlines, glows, used: 0 };
}

function disposeRig(rig: Rig): void {
  for (const p of rig.paints) p.mat.dispose();
  for (const o of rig.outlines) o.mat.dispose();
  for (const g of rig.glows) g.mat.dispose();
}

// ---------------------------------------------------------------- 画

/** 最多留几副装好的模型（两个角色各一副，加上换装、分身时的） */
const MAX_RIGS = 8;
/** 自测：连续这么多次画一个人的平均耗时超过上限，就认为这台设备撑不住，之后都用 2D */
const SLOW_SAMPLES = 120;
const SLOW_MS = 7;

export interface Rig3dStats {
  draws: number;
  /** 最近一段的平均耗时（毫秒 / 每画一个人） */
  avgMs: number;
  slow: boolean;
}

export function createBackend(): FighterBackend & { stats: Rig3dStats } {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  let lost = false;
  canvas.addEventListener('webglcontextlost', () => (lost = true));
  const scene = new Scene();
  const camera = new OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 2000);
  camera.position.set(0, 0, 1000);
  let res = 0;
  const rigs = new Map<string, Rig>();
  const keys = new WeakMap<EquipView, string>();
  let clock = 0;
  const stats: Rig3dStats = { draws: 0, avgMs: 0, slow: false };
  let acc = 0;
  let accN = 0;
  const tmp = new Color();
  const basis = new Matrix4();
  const vx = new Vector3();
  const vy = new Vector3();
  const vz = new Vector3();

  const keyOf = (equip: EquipView | null): string => {
    if (!equip) return outfitKey(null);
    let k = keys.get(equip);
    if (k === undefined) keys.set(equip, (k = outfitKey(equip)));
    return k;
  };

  const rigFor = (equip: EquipView | null): Rig => {
    const k = keyOf(equip);
    let rig = rigs.get(k);
    if (!rig) {
      rig = buildRig(equip);
      rigs.set(k, rig);
      if (rigs.size > MAX_RIGS) {
        const [oldK, old] = [...rigs].sort((a, b) => a[1].used - b[1].used)[0];
        rigs.delete(oldK);
        disposeRig(old);
      }
    }
    rig.used = ++clock;
    return rig;
  };

  const urlsReady = (equip: EquipView | null): boolean => {
    let ok = true;
    for (const url of outfitUrls(equip)) if (load(url).state !== 'ready') ok = false;
    return ok;
  };

  return {
    id: 'three',
    stats,
    ready(equip) {
      if (lost || stats.slow || !headModeled(equip)) return false;
      return urlsReady(equip);
    },
    prepare(equip) {
      if (headModeled(equip)) urlsReady(equip);
    },
    draw(ctx: CanvasRenderingContext2D, sk: SolvedSkeleton, pal: Palette, equip: EquipView | null, opts: RigOptions) {
      if (lost) throw new Error('rig3d: WebGL context lost');
      const t0 = performance.now();
      const rig = rigFor(equip);
      // 摆骨骼
      // 试验：opts.lift 给了就把 2D 姿势换算成立体的（lift.ts），只有对照页用
      const lift = (opts as RigOptions & { lift?: LiftRules }).lift;
      const place = placeBones(sk);
      const lifted = lift ? liftBones(sk, lift) : null;
      for (const slot of ALL_SLOTS) {
        const b = rig.bones[slot];
        const p = place[slot];
        const l = lifted?.[slot];
        if (l) {
          b.position.set(l.pos[0], l.pos[1], l.pos[2]);
          basis.makeBasis(vx.set(...l.x), vy.set(...l.y), vz.set(...l.z));
          b.quaternion.setFromRotationMatrix(basis);
        } else {
          b.position.set(p.x, p.y, p.z);
          // 先朝镜头倾（绕自己的 Y），再绕 Z 转到纸面里的角度
          b.rotation.set(0, -p.tilt, p.rot, 'ZYX');
        }
        const base = slotFit(slot, opts.body);
        const fit = p.stretch === 1 ? base : { ...base, along: base.along * p.stretch };
        // 胯这根骨骼朝前、长度 0：2D 只收它的宽（沿骨骼），3D 里前后、左右一起收
        rig.fits[slot].scale.set(fit.along, fit.across, (p.mirror ? -1 : 1) * (slot === 'pelvis' ? fit.along : fit.across));
      }
      rig.root.rotation.y = -(opts.yaw ?? 0) * RAD;
      // 部件：表情 / 状态、披风的飘动
      const mood: Mood | undefined = opts.mood;
      for (const n of rig.nodes) {
        if (n.moods) {
          const show = (mood && n.moods.has(mood) ? mood : 'default') as string;
          for (const [name, o] of n.moods) o.visible = name === show;
        }
        const sway = n.part?.sway;
        if (sway && n.part) {
          const w = opts.wind;
          let deg = 0;
          if (w && (w[0] || w[1])) {
            // 垂的方向 = 这根骨骼的方向；风和它的叉积越大偏得越多（同 2D 的 swayAngle）
            const a = sk[n.part.slot]?.angle ?? 90;
            const cross = Math.cos(a * RAD) * w[1] - Math.sin(a * RAD) * w[0];
            const max = SWAY_MAX * Math.min(1, sway);
            deg = Math.max(-max, Math.min(max, cross * max));
          }
          n.sway.rotation.z = -deg * RAD;
        }
      }
      // 颜色：配色、部位破坏（崩坏的压暗、不再发光）、属性色的光圈
      const rim = Math.max(0, Math.min(1, opts.rim ?? 0));
      for (const p of rig.paints) {
        const u = p.mat.uniforms;
        if (p.pal) (u.uColor.value as Color).set(pal[p.pal]);
        const stage = p.part?.gear && opts.wear ? (opts.wear[p.part.gear as keyof typeof opts.wear] ?? 0) : 0;
        u.uTint.value = stage === 2 ? 0.62 : stage === 1 ? 0.86 : 1;
        if (p.glow) (u.uEmissive.value as Color).copy(stage === 2 ? tmp.set(0) : p.glow);
        if (p.pal === 'neon') (u.uEmissive.value as Color).set(pal.neon).multiplyScalar(0.35);
      }
      for (const g of rig.glows) {
        const stage = g.part.gear && opts.wear ? (opts.wear[g.part.gear as keyof typeof opts.wear] ?? 0) : 0;
        const a = stage === 2 ? 0 : rim * 0.6;
        g.mat.uniforms.uAlpha.value = a;
        (g.mat.uniforms.uColor.value as Color).set(g.part.rim!);
        for (const m of g.meshes) m.visible = a > 0.01;
      }
      // 渲染分辨率跟着 2D 画布当时的缩放走
      const m = ctx.getTransform();
      const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
      const want = Math.min(MAX_RES, Math.max(1, Math.ceil(scale * 2) / 2));
      if (want !== res) {
        res = want;
        renderer.setPixelRatio(1);
        renderer.setSize(Math.round(FRAME * res), Math.round(FRAME * res), false);
      }
      scene.add(rig.root);
      renderer.render(scene, camera);
      scene.remove(rig.root);
      ctx.drawImage(canvas, -HALF, -HALF, FRAME, FRAME);
      // 自测耗时
      stats.draws++;
      acc += performance.now() - t0;
      if (++accN >= SLOW_SAMPLES) {
        stats.avgMs = acc / accN;
        // 头一段里有编译着色器、上传网格的开销，不算
        if (stats.draws > SLOW_SAMPLES && stats.avgMs > SLOW_MS) {
          stats.slow = true;
          console.info(`[rig3d] too slow on this device (${stats.avgMs.toFixed(1)} ms per fighter), using 2D`);
        }
        acc = 0;
        accN = 0;
      }
    },
  };
}
