// 图层舞台：用现成的图片素材一层一层拼出来的背景（像素风的那几套），外加几套 3D 舞台（render/glStage.ts）。
// 每一层有自己的「远近」：镜头左右移、拉近的时候，远的层动得少、放大得少，看起来就有纵深。
// 层里可以放动图（一串轮着放的图）、自己飘的东西（飞车、无人机）、一明一暗的光。
// 素材都是 CC0（公共领域），出处写在 public/stages/CREDITS.md。纯表现。

import { getImage } from './images';
import { renderGlStage, type GlKind } from './glStage';

export interface SceneLayer {
  /** 一张图，或者一串轮着放的图（public/stages/ 下的路径） */
  frames: string[];
  fps?: number;
  /** 远近：0 = 贴在天上不动，1 = 和地面一样 */
  p: number;
  scale: number;
  /** 图的底边在地面线下面多少（负数 = 悬在空中） */
  drop?: number;
  /** 这一层里的 x（不横着铺的时候用） */
  x?: number;
  /** 横着接起来铺满；gap = 两张之间空多少 */
  repeat?: boolean;
  gap?: number;
  /** 不铺满的：每隔多远再出现一次 */
  every?: number;
  /** 自己往右飘的速度（像素 / 秒，负数往左） */
  drift?: number;
  /** 上下浮动的幅度 */
  bob?: number;
  alpha?: number;
  /** 一明一暗：透明度在 alpha×(1-pulse) 和 alpha 之间来回 */
  pulse?: number;
  blend?: GlobalCompositeOperation;
  /** 拉满整个画面（天空） */
  cover?: boolean;
  /** 画在地面之后（压在地面上沿的草、路沿） */
  over?: boolean;
}

export interface SceneFloor {
  /** 从地面线到屏幕底的三段颜色 */
  colors: [string, string, string];
  /** 砖缝 / 纹理的颜色，和零星的亮点（r,g,b；null = 没有） */
  line: string;
  speck: string | null;
  /** 铺法：砖、木板一样的长条、没有缝的土地 */
  kind: 'tile' | 'plank' | 'soil';
  /** 地上的几摊反光（r,g,b） */
  glow?: string[];
}

export interface StageScene {
  /** 3D 舞台：整个背景交给着色器 */
  gl?: GlKind;
  /** 像素风：放大时不做平滑，一格一格的 */
  pixel?: boolean;
  /** 一个像素放大成几个（地面的格子按这个来） */
  px?: number;
  /** 图片还没盖到的地方的天色（从上到下） */
  sky?: string[];
  layers?: SceneLayer[];
  floor?: SceneFloor;
  /** 整个背景上压的一层暗色（rgba），背景太花的时候让人显出来 */
  dim?: string;
  /** 地面线上面罩的一层雾（r,g,b），让人从背景里站出来 */
  veil?: string;
  /** 额外的小效果：天上的星星、飘着的雾带、从上面打下来的光柱 */
  fx?: ('stars' | 'fog' | 'rays')[];
  fxColor?: string;
  /** 空中飘的东西（不写就用主题自己的） */
  air?: { kind: 'bubble' | 'firefly'; color: string };
}

export interface SceneView {
  /** 镜头中心在舞台上的 x（横板过关里可以一直往右走）、缩放、往上抬了多少 */
  x: number;
  z: number;
  lift: number;
  /** 地面线在画面上的 y */
  ground: number;
}

const BASE = `${import.meta.env?.BASE_URL ?? '/'}stages/`;
const url = (f: string): string => BASE + f;
const seq = (name: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${name}-${i + 1}.png`);

const MARGIN = 20;

// ---------------------------------------------------------------- 几套场景

/** 赛博都市的一栋楼宽（near-buildings-bg.png 放大 3 倍再加空隙），招牌按这个间隔跟着重复 */
const CITY_K = 2.6;
const CITY_SPAN = 493 * CITY_K + 240;

export const SCENES = {
  px_city: {
    pixel: true, px: 4,
    sky: ['#05030f', '#14082c', '#3a1050', '#7a1f6a'],
    fx: ['stars'], fxColor: '200,220,255',
    layers: [
      { frames: ['city/skyline-a.png'], p: 0.05, scale: 3, repeat: true, gap: 128 * 3, drop: 60, alpha: 0.9 },
      { frames: ['city/skyline-b.png'], p: 0.05, scale: 3, repeat: true, gap: 128 * 3, x: 128 * 3, drop: 60, alpha: 0.9 },
      { frames: ['city/buildings-bg.png'], p: 0.16, scale: 4, repeat: true, drop: 0 },
      { frames: ['city/v-truck.png'], p: 0.24, scale: 2, x: 200, every: 3400, drift: -70, drop: -330 },
      { frames: ['city/v-red.png'], p: 0.3, scale: 2, x: 900, every: 2300, drift: 150, drop: -250, bob: 6 },
      { frames: ['city/v-yellow.png'], p: 0.3, scale: 2, x: 1700, every: 2900, drift: 110, drop: -400, bob: 5 },
      { frames: ['city/near-buildings-bg.png'], p: 0.5, scale: CITY_K, repeat: true, gap: 240, drop: 0 },
      { frames: seq('city/banner-big', 4), fps: 6, p: 0.5, scale: CITY_K, x: 192, every: CITY_SPAN, drop: -182 },
      { frames: seq('city/banner-neon', 4), fps: 8, p: 0.5, scale: CITY_K, x: 468, every: CITY_SPAN, drop: -286 },
      { frames: seq('city/banner-side', 4), fps: 5, p: 0.5, scale: CITY_K, x: 884, every: CITY_SPAN, drop: -147 },
      { frames: seq('city/banner-coke', 3), fps: 4, p: 0.5, scale: CITY_K, x: 1071, every: CITY_SPAN, drop: -104 },
      { frames: seq('city/banner-scroll', 4), fps: 8, p: 0.5, scale: CITY_K, x: 754, every: CITY_SPAN, drop: -52 },
      { frames: seq('city/banner-sushi', 3), fps: 3, p: 0.5, scale: CITY_K, x: 329, every: CITY_SPAN, drop: -35 },
      { frames: seq('city/monitor-face', 4), fps: 6, p: 0.5, scale: CITY_K, x: 962, every: CITY_SPAN, drop: -17 },
      { frames: ['city/v-police.png'], p: 0.72, scale: 2.5, x: 500, every: 4200, drift: 260, drop: -430, bob: 8 },
      { frames: seq('city/drone', 4), fps: 10, p: 0.85, scale: 2, x: 300, every: 2100, drift: -45, drop: -360, bob: 14 },
    ],
    floor: { colors: ['#2a2440', '#171428', '#0a0914'], line: 'rgba(120,90,200,0.22)', speck: '255,80,200', kind: 'tile', glow: ['255,60,190', '40,220,255', '160,110,255'] },
    veil: '40,20,90', dim: 'rgba(8,4,30,0.4)',
  },
  px_dusk: {
    pixel: true, px: 4,
    sky: ['#1b1030', '#4a2346', '#b0484a', '#f09058'],
    layers: [
      { frames: ['dusk/sky.png'], p: 0, scale: 4, cover: true },
      { frames: ['dusk/far.png'], p: 0.04, scale: 4, repeat: true, drop: 40 },
      { frames: ['dusk/mountains.png'], p: 0.12, scale: 4, repeat: true, drop: 30 },
      { frames: ['dusk/trees.png'], p: 0.3, scale: 4, repeat: true, drop: 0 },
      { frames: ['dusk/fg.png'], p: 0.62, scale: 4.5, repeat: true, drop: 6 },
    ],
    floor: { colors: ['#3a1f2e', '#241320', '#120a12'], line: 'rgba(255,170,130,0.10)', speck: '255,150,110', kind: 'soil' },
    veil: '200,90,70',
    fx: ['fog'], fxColor: '255,170,130',
  },
  px_forest: {
    pixel: true, px: 4,
    sky: ['#2a1c10', '#6a4418', '#b87a24', '#d99a3a'],
    layers: [
      { frames: ['forest/back.png'], p: 0.14, scale: 4.25, repeat: true, drop: 20 },
      { frames: ['forest/lights.png'], p: 0.2, scale: 4.25, repeat: true, drop: 20, blend: 'screen', alpha: 0.95, pulse: 0.45 },
      { frames: ['forest/middle.png'], p: 0.38, scale: 4.25, repeat: true, drop: 20 },
      { frames: ['forest/front.png'], p: 1, scale: 4.25, repeat: true, drop: 84, over: true },
    ],
    floor: { colors: ['#5a3d24', '#33261c', '#171210'], line: 'rgba(20,14,10,0.35)', speck: '230,180,90', kind: 'soil' },
    veil: '70,45,20',
    fx: ['rays', 'fog'], fxColor: '255,225,150',
    air: { kind: 'firefly', color: '255,240,150' },
  },
  px_factory: {
    pixel: true, px: 4,
    sky: ['#0c1614', '#12221f', '#1c3630', '#2a5246'],
    layers: [
      { frames: ['factory/sky.png'], p: 0, scale: 4, cover: true },
      { frames: ['factory/far.png'], p: 0.08, scale: 4, repeat: true, drop: 10 },
      { frames: ['factory/buildings.png'], p: 0.22, scale: 4, repeat: true, drop: 0 },
      { frames: ['factory/fg.png'], p: 0.55, scale: 4.5, repeat: true, drop: 0 },
    ],
    floor: { colors: ['#1d302b', '#12201d', '#08100f'], line: 'rgba(120,220,180,0.12)', speck: '120,255,200', kind: 'tile', glow: ['90,255,190', '90,255,190'] },
    veil: '40,110,90',
    fx: ['fog'], fxColor: '120,220,180',
  },
  px_deep: {
    pixel: true, px: 4,
    sky: ['#06222e', '#0a3442', '#0f4a58', '#125866'],
    layers: [
      { frames: ['deep/background.png'], p: 0.08, scale: 3, repeat: true, drop: 130 },
      { frames: ['deep/midground.png'], p: 0.42, scale: 2, repeat: true, drop: 250 },
    ],
    floor: { colors: ['#1c4a50', '#12333c', '#081c24'], line: 'rgba(160,240,230,0.10)', speck: '170,255,235', kind: 'soil' },
    veil: '20,90,110',
    fx: ['rays'], fxColor: '150,240,255',
    air: { kind: 'bubble', color: '190,245,255' },
  },
  gl_grid: { gl: 'grid' },
  gl_hall: { gl: 'hall' },
  gl_orbit: { gl: 'orbit' },
} satisfies Record<string, StageScene>;

// ---------------------------------------------------------------- 画

/** 这个场景用到的图是不是都加载好了（没好之前调用的一方先画手绘的舞台顶着） */
export function sceneReady(s: StageScene): boolean {
  let ok = true;
  for (const l of s.layers ?? []) for (const f of l.frames) if (!getImage(url(f))) ok = false;
  return ok;
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const floors = new Map<string, HTMLCanvasElement>();

/** 地面的贴图：按像素的大小画一张小图（放大了就是一格一格的），横着能接上 */
function floorTexture(f: SceneFloor, w: number, h: number, px: number): HTMLCanvasElement {
  const key = `${JSON.stringify(f)}|${w}|${h}|${px}`;
  const hit = floors.get(key);
  if (hit) return hit;
  const tw = Math.round(w / px);
  const th = Math.max(4, Math.ceil(h / px));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const g = c.getContext('2d')!;
  const rnd = lcg(977 + tw + th);
  const grad = g.createLinearGradient(0, 0, 0, th);
  grad.addColorStop(0, f.colors[0]);
  grad.addColorStop(0.4, f.colors[1]);
  grad.addColorStop(1, f.colors[2]);
  g.fillStyle = grad;
  g.fillRect(0, 0, tw, th);
  // 一排一排：越靠近镜头越高、越宽（每排的砖宽都能整除贴图的宽，横着才接得上）
  const widths = [8, 10, 16, 20, 32, 40, 64, 80].filter((n) => tw % n === 0);
  let y = 0;
  let row = 0;
  while (y < th) {
    const rh = Math.max(2, Math.round(2 + row * 1.6));
    const bw = widths[Math.min(widths.length - 1, row + (f.kind === 'plank' ? 3 : 1))] ?? tw;
    if (f.kind !== 'soil') {
      g.fillStyle = f.line;
      g.fillRect(0, y, tw, 1);
      const off = row % 2 ? Math.round(bw / 2) : 0;
      for (let x = off; x < tw; x += bw) g.fillRect(x, y, 1, rh);
      // 每排里随机几块颜色深一点 / 浅一点
      for (let x = off - bw; x < tw; x += bw) {
        const r = rnd();
        if (r < 0.3) {
          g.fillStyle = r < 0.15 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.045)';
          g.fillRect(x + 1, y + 1, bw - 1, rh - 1);
          if (x < 0) g.fillRect(x + tw + 1, y + 1, bw - 1, rh - 1);
          g.fillStyle = f.line;
        }
      }
    } else {
      // 土地：横着的短纹和小石子
      for (let i = 0; i < tw / 6; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.2)' : f.line;
        g.fillRect(Math.floor(rnd() * tw), y + Math.floor(rnd() * rh), 1 + Math.floor(rnd() * (2 + row)), 1);
      }
    }
    if (f.speck) {
      for (let i = 0; i < 3; i++) {
        if (rnd() < 0.55) continue;
        g.fillStyle = `rgba(${f.speck},${0.25 + rnd() * 0.35})`;
        g.fillRect(Math.floor(rnd() * tw), y + Math.floor(rnd() * rh), 1, 1);
      }
    }
    y += rh;
    row++;
  }
  // 最上面一条亮边
  g.fillStyle = 'rgba(255,255,255,0.14)';
  g.fillRect(0, 0, tw, 1);
  floors.set(key, c);
  return c;
}

export class SceneStage {
  constructor(
    private w: number,
    private h: number,
  ) {}

  /**
   * 画背景和地面。ctx 这时候是「画面坐标」（没有套镜头）；镜头在 view 里，每一层按自己的远近去套。
   * 返回 false = 这一帧画不了（3D 舞台没有 WebGL2），调用的一方改画手绘的
   */
  draw(ctx: CanvasRenderingContext2D, s: StageScene, now: number, view: SceneView): boolean {
    if (s.gl) {
      const img = renderGlStage(s.gl, this.w, this.h, MARGIN, view, now);
      if (!img) return false;
      const smooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, -MARGIN, -MARGIN, this.w + MARGIN * 2, this.h + MARGIN * 2);
      ctx.imageSmoothingEnabled = smooth;
      return true;
    }
    const { w, h } = this;
    const G = view.ground;
    const t = now / 1000;
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = !s.pixel;

    // 天色垫底
    const sky = s.sky ?? ['#101018', '#202030'];
    const sg = ctx.createLinearGradient(0, -MARGIN, 0, G + view.lift * view.z);
    sky.forEach((c, i) => sg.addColorStop(sky.length > 1 ? i / (sky.length - 1) : 0, c));
    ctx.fillStyle = sg;
    ctx.fillRect(-MARGIN, -MARGIN, w + MARGIN * 2, h + MARGIN * 2);
    if (s.fx?.includes('stars')) this.stars(ctx, t, G, s.fxColor ?? '255,255,255');

    const layers = s.layers ?? [];
    for (const l of layers) if (!l.over) this.layer(ctx, l, t, view);
    if (s.dim) {
      ctx.fillStyle = s.dim;
      ctx.fillRect(-MARGIN, -MARGIN, w + MARGIN * 2, h + MARGIN * 2);
    }
    if (s.fx?.includes('rays')) this.rays(ctx, t, view, s.fxColor ?? '255,255,255');
    if (s.fx?.includes('fog')) this.fog(ctx, t, view, s.fxColor ?? '255,255,255');

    // 地面线上面的一层雾 + 地面（都跟着地面走：p = 1）
    this.world(ctx, view, 1, () => {
      const x0 = view.x - w / 2 - MARGIN - 2;
      const span = w + MARGIN * 2 + 4;
      if (s.veil) {
        const v = ctx.createLinearGradient(0, G - 240, 0, G);
        v.addColorStop(0, `rgba(${s.veil},0)`);
        v.addColorStop(0.65, `rgba(${s.veil},0.22)`);
        v.addColorStop(1, `rgba(${s.veil},0.42)`);
        ctx.fillStyle = v;
        ctx.fillRect(x0, G - 240, span, 240);
      }
      if (s.floor) this.floor(ctx, s.floor, s.px ?? 4, x0, span, G, t);
    });
    for (const l of layers) if (l.over) this.layer(ctx, l, t, view);
    ctx.imageSmoothingEnabled = smooth;
    return true;
  }

  /** 套上「远近为 p 的那一层」的镜头，再画 */
  private world(ctx: CanvasRenderingContext2D, view: SceneView, p: number, fn: () => void): void {
    const zp = 1 + (view.z - 1) * p;
    const cx = this.w / 2 + (view.x - this.w / 2) * p;
    ctx.save();
    ctx.translate(this.w / 2, view.ground);
    ctx.scale(zp, zp);
    // 往上抬的时候每一层的底边都还贴着地面线（不然远的层和地面之间会露出一条缝）
    ctx.translate(-cx, -(view.ground - (view.lift * view.z) / zp));
    fn();
    ctx.restore();
  }

  private layer(ctx: CanvasRenderingContext2D, l: SceneLayer, t: number, view: SceneView): void {
    const n = l.frames.length;
    const img = getImage(url(l.frames[n > 1 ? Math.floor(t * (l.fps ?? 8)) % n : 0]));
    if (!img) return;
    let alpha = l.alpha ?? 1;
    if (l.pulse) alpha *= 1 - l.pulse * (0.5 + 0.5 * Math.sin(t * 0.9));
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (l.blend) ctx.globalCompositeOperation = l.blend;
    if (l.cover) {
      ctx.drawImage(img, -MARGIN, -MARGIN, this.w + MARGIN * 2, view.ground + view.lift * view.z + MARGIN + 2);
      ctx.restore();
      return;
    }
    const iw = img.naturalWidth * l.scale;
    const ih = img.naturalHeight * l.scale;
    const zp = 1 + (view.z - 1) * l.p;
    const cx = this.w / 2 + (view.x - this.w / 2) * l.p;
    // 这一层里现在看得见的范围
    const left = cx - this.w / 2 / zp - MARGIN - 2;
    const right = cx + this.w / 2 / zp + MARGIN + 2;
    const y = view.ground + (l.drop ?? 0) - ih + (l.bob ? Math.sin(t * 1.7 + (l.x ?? 0)) * l.bob : 0);
    const period = l.repeat ? iw + (l.gap ?? 0) : (l.every ?? 0);
    let x = (l.x ?? 0) + (l.drift ?? 0) * t;
    this.world(ctx, view, l.p, () => {
      if (period > 0) {
        // 从刚好露出来的第一张开始，一张一张铺到右边
        for (let xx = x + (Math.floor((left - iw - x) / period) + 1) * period; xx < right; xx += period) ctx.drawImage(img, Math.round(xx), y, iw, ih);
      } else if (x < right && x + iw > left) ctx.drawImage(img, x, y, iw, ih);
    });
    ctx.restore();
  }

  private floor(ctx: CanvasRenderingContext2D, f: SceneFloor, px: number, x0: number, span: number, G: number, t: number): void {
    const fh = this.h - G + MARGIN + 60;
    const tex = floorTexture(f, this.w, fh, px);
    const tw = this.w;
    for (let x = Math.floor(x0 / tw) * tw; x < x0 + span; x += tw) ctx.drawImage(tex, x, G, tw + 0.5, tex.height * px);
    // 地上的反光：一摊一摊的，轻轻晃
    (f.glow ?? []).forEach((rgb, i) => {
      const gap = 520;
      for (let k = Math.floor((x0 - 200) / gap); k * gap < x0 + span + 200; k++) {
        if ((((k % 3) + 3) % 3) !== i % 3) continue;
        const x = k * gap + 140;
        const y = G + 30 + ((k * 37) % 50 + 50) % 50;
        const rw = 90 + (((k * 53) % 60) + 60) % 60;
        ctx.fillStyle = 'rgba(6,6,12,0.45)';
        ctx.fillRect(x - rw, y - 4, rw * 2, 8);
        for (let j = 0; j < 3; j++) {
          const wob = Math.round(Math.sin(t * 2 + j * 1.7 + k) * 6 / px) * px;
          ctx.fillStyle = `rgba(${rgb},${0.3 - j * 0.08})`;
          ctx.fillRect(x - rw * 0.6 + wob, y - 4 + j * px, rw * (0.8 - j * 0.16), px / 2);
        }
      }
    });
  }

  private stars(ctx: CanvasRenderingContext2D, t: number, G: number, rgb: string): void {
    for (let i = 0; i < 70; i++) {
      const x = (i * 197.3) % this.w;
      const y = ((i * 89.7) % (G * 0.6));
      const a = 0.25 + 0.6 * Math.abs(Math.sin(t * (0.5 + (i % 5) * 0.3) + i));
      ctx.fillStyle = `rgba(${rgb},${a.toFixed(2)})`;
      const r = i % 9 === 0 ? 3 : 2;
      ctx.fillRect(Math.round(x), Math.round(y), r, r);
    }
  }

  /** 从上面斜着打下来的几道光，慢慢摆、一明一暗 */
  private rays(ctx: CanvasRenderingContext2D, t: number, view: SceneView, rgb: string): void {
    const p = 0.3;
    const cx = this.w / 2 + (view.x - this.w / 2) * p;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const gap = 300;
    this.world(ctx, view, p, () => {
      for (let k = Math.floor((cx - this.w) / gap); k * gap < cx + this.w; k++) {
        const x = k * gap + Math.sin(t * 0.3 + k * 2.1) * 30;
        const wd = 50 + ((((k * 41) % 70) + 70) % 70);
        const a = 0.05 + 0.07 * (0.5 + 0.5 * Math.sin(t * 0.7 + k * 1.3));
        const g = ctx.createLinearGradient(0, -40, 0, view.ground);
        g.addColorStop(0, `rgba(${rgb},${a * 2})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, -40);
        ctx.lineTo(x + wd, -40);
        ctx.lineTo(x + wd - 190, view.ground);
        ctx.lineTo(x - 260, view.ground);
        ctx.closePath();
        ctx.fill();
      }
    });
    ctx.restore();
  }

  /** 贴着地面慢慢飘的几条雾带 */
  private fog(ctx: CanvasRenderingContext2D, t: number, view: SceneView, rgb: string): void {
    const p = 0.7;
    const cx = this.w / 2 + (view.x - this.w / 2) * p;
    const gap = 460;
    this.world(ctx, view, p, () => {
      for (let k = Math.floor((cx - this.w + t * 14) / gap) - 1; k * gap - t * 14 < cx + this.w; k++) {
        const x = k * gap - t * 14;
        const y = view.ground - 30 - ((((k * 67) % 90) + 90) % 90);
        const rw = 260 + ((((k * 29) % 140) + 140) % 140);
        const g = ctx.createRadialGradient(x, y, 4, x, y, rw);
        g.addColorStop(0, `rgba(${rgb},0.12)`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.save();
        ctx.translate(0, y);
        ctx.scale(1, 0.16);
        ctx.translate(0, -y);
        ctx.fillStyle = g;
        ctx.fillRect(x - rw, y - rw, rw * 2, rw * 2);
        ctx.restore();
      }
    });
  }

  /** 空中飘的东西（地面坐标里画，和主题自己的沙尘 / 雨雪一样）：气泡往上冒、萤火虫乱飞 */
  drawAir(ctx: CanvasRenderingContext2D, air: NonNullable<StageScene['air']>, now: number, ground: number): void {
    const t = now / 1000;
    if (air.kind === 'bubble') {
      const span = ground + 20;
      for (let i = 0; i < 34; i++) {
        const speed = 34 + (i % 6) * 13;
        const y = ground + 10 - ((i * 61 + t * speed) % span);
        const x = ((i * 131) % (this.w + 80)) - 40 + Math.sin(t * 1.4 + i * 1.9) * 10;
        const r = 2 + (i % 4);
        ctx.strokeStyle = `rgba(${air.color},0.55)`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(Math.round(x), Math.round(y), r * 2, r * 2);
        ctx.fillStyle = `rgba(${air.color},0.8)`;
        ctx.fillRect(Math.round(x) + 1, Math.round(y) + 1, 2, 2);
      }
      return;
    }
    for (let i = 0; i < 26; i++) {
      const x = ((i * 173 + Math.sin(t * 0.5 + i * 2.3) * 60 + t * (6 + (i % 4) * 3)) % (this.w + 80)) - 40;
      const y = ground - 40 - ((i * 47) % 300) + Math.sin(t * 0.8 + i * 1.3) * 26;
      const a = Math.max(0, Math.sin(t * (1.2 + (i % 5) * 0.25) + i * 3.1));
      ctx.fillStyle = `rgba(${air.color},${(a * 0.22).toFixed(2)})`;
      ctx.fillRect(x - 5, y - 5, 13, 13);
      ctx.fillStyle = `rgba(${air.color},${(a * 0.95).toFixed(2)})`;
      ctx.fillRect(x, y, 3, 3);
    }
  }
}
