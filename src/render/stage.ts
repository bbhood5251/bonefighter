// 场景：末世废土城市。黄昏的污染天空、倒塌的高楼剪影（零星亮着窗）、电线、龟裂的柏油地和积水里的霓虹倒影。
// 同一套画法配几套「主题」（STAGES）：换天色、楼和地面的颜色、招牌、空中飘的东西（沙尘 / 雨 / 雪 / 火星），就是另一个舞台。纯表现。
// 不动的部分只画一次缓存成图（每帧贴一张图），每帧只画会动的：闪烁的霓虹招牌、飘的沙尘、地上的倒影。
// 发光同样用叠描边，不用 filter / shadowBlur。

import { tr } from '../i18n/lang';
import { SCENES, SceneStage, sceneReady, type SceneView, type StageScene } from './scenes';

const MARGIN = 20;

/** 固定种子的伪随机（每次打开场景都一样） */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 颜色写成 'r,g,b' 的，是要配不同透明度用的 */
export interface StageTheme {
  id: string;
  name: string;
  /** 天空从上到下的四段颜色 */
  sky: [string, string, string, string];
  /** 低垂的太阳 / 月亮：核心的颜色、光晕的颜色（r,g,b）、切过它的烟尘带的颜色；null = 没有 */
  sun: { core: string; glow: string; band: string } | null;
  /** 远处 / 近处楼的颜色；远处楼的窗户颜色（null = 用霓虹色） */
  far: string;
  farWindow: string | null;
  near: string;
  /** 楼上零星亮着的窗户颜色 */
  neon: string[];
  /** 薄雾、近景前的烟尘（r,g,b） */
  haze: string;
  smog: string;
  /** 地面从地平线到屏幕底的三段颜色 */
  floor: [string, string, string];
  /** 路面接缝、裂缝、沙堆（null = 没有）、地平线亮边的颜色 */
  seam: string;
  crack: string;
  sand: string | null;
  horizon: string;
  /** 霓虹招牌：大字、颜色（r,g,b）、小牌子的字和颜色；null = 没有招牌 */
  sign: { text: string; color: string; sub: string; subColor: string } | null;
  /** 地上三滩积水里倒影的颜色（r,g,b） */
  pools: [string, string, string];
  /** 空中飘的东西 */
  air: { kind: 'dust' | 'rain' | 'snow' | 'ember'; color: string };
  /**
   * 图层舞台 / 3D 舞台（render/scenes.ts）：有这个的主题，背景和地面改用图片素材或着色器画，
   * 上面那些颜色只在图还没加载好、或设备画不了 3D 的时候顶一下
   */
  scene?: StageScene;
}

export const STAGES: readonly StageTheme[] = [
  {
    id: 'wasteland', name: tr('废土黄昏', 'Wasteland Dusk'),
    sky: ['#0d0918', '#2c1230', '#7a2b2e', '#c4562c'],
    sun: { core: 'rgba(255,170,90,0.85)', glow: '255,120,60', band: '#7a2b2e' },
    far: '#2a1428', farWindow: 'rgba(255,170,90,0.22)', near: '#170c18',
    neon: ['rgba(255,60,170,0.7)', 'rgba(40,230,255,0.65)', 'rgba(255,170,60,0.7)'],
    haze: '196,86,44', smog: '150,62,48',
    floor: ['#3a2724', '#22171a', '#0e0a0d'],
    seam: 'rgba(255,200,160,0.06)', crack: 'rgba(0,0,0,0.55)', sand: 'rgba(150,95,60,0.18)', horizon: 'rgba(255,170,120,0.28)',
    sign: { text: '废土', color: '255,50,170', sub: '24H', subColor: '40,230,255' },
    pools: ['255,50,170', '40,230,255', '255,150,60'],
    air: { kind: 'dust', color: 'rgba(230,170,120,0.35)' },
  },
  {
    id: 'neon', name: tr('霓虹雨夜', 'Neon Rain'),
    sky: ['#04050d', '#0c1130', '#1c1a4a', '#3a2466'],
    sun: null,
    far: '#101538', farWindow: 'rgba(120,180,255,0.28)', near: '#070916',
    neon: ['rgba(255,60,170,0.8)', 'rgba(40,230,255,0.8)', 'rgba(150,120,255,0.8)'],
    haze: '70,60,170', smog: '50,60,140',
    floor: ['#182040', '#0d1226', '#05070f'],
    seam: 'rgba(160,200,255,0.08)', crack: 'rgba(0,0,0,0.5)', sand: null, horizon: 'rgba(120,200,255,0.35)',
    sign: { text: '夜市', color: '40,230,255', sub: 'OPEN', subColor: '255,50,170' },
    pools: ['40,230,255', '255,50,170', '150,120,255'],
    air: { kind: 'rain', color: 'rgba(170,205,255,0.4)' },
  },
  {
    id: 'snow', name: tr('雪原哨站', 'Snowfield Outpost'),
    sky: ['#0b1622', '#1f3a52', '#6f95ad', '#cfe3ee'],
    sun: { core: 'rgba(255,255,255,0.85)', glow: '225,240,255', band: '#6f95ad' },
    far: '#48627a', farWindow: 'rgba(255,220,150,0.35)', near: '#22323f',
    neon: ['rgba(255,190,90,0.8)', 'rgba(120,220,255,0.7)', 'rgba(255,255,255,0.7)'],
    haze: '207,227,238', smog: '160,190,212',
    floor: ['#aebfcb', '#8196a8', '#4f6276'],
    seam: 'rgba(255,255,255,0.14)', crack: 'rgba(40,60,80,0.4)', sand: 'rgba(255,255,255,0.4)', horizon: 'rgba(255,255,255,0.55)',
    sign: { text: '哨站', color: '255,170,60', sub: '-31°', subColor: '120,220,255' },
    pools: ['255,170,60', '120,220,255', '255,255,255'],
    air: { kind: 'snow', color: 'rgba(255,255,255,0.85)' },
  },
  {
    id: 'forge', name: tr('熔炉', 'Forge'),
    sky: ['#090403', '#2a0c06', '#6e1c08', '#e0520f'],
    sun: null,
    far: '#200b06', farWindow: 'rgba(255,120,40,0.4)', near: '#0e0605',
    neon: ['rgba(255,120,30,0.85)', 'rgba(255,60,20,0.8)', 'rgba(255,210,60,0.8)'],
    haze: '224,82,15', smog: '180,60,20',
    floor: ['#2c1610', '#170b09', '#080403'],
    seam: 'rgba(255,140,60,0.1)', crack: 'rgba(255,90,20,0.35)', sand: 'rgba(255,90,30,0.14)', horizon: 'rgba(255,170,70,0.5)',
    sign: { text: '熔炉', color: '255,120,30', sub: '危险', subColor: '255,220,60' },
    pools: ['255,120,30', '255,60,20', '255,200,60'],
    air: { kind: 'ember', color: 'rgba(255,180,70,0.85)' },
  },
  {
    id: 'dawn', name: tr('清晨街口', 'Dawn Crossing'),
    sky: ['#182744', '#46679a', '#e3b091', '#ffd9a8'],
    sun: { core: 'rgba(255,244,210,0.95)', glow: '255,214,150', band: '#e3b091' },
    far: '#5b6c8e', farWindow: null, near: '#2a3348',
    neon: ['rgba(255,200,120,0.6)', 'rgba(140,220,255,0.55)', 'rgba(255,150,170,0.55)'],
    haze: '255,217,168', smog: '225,175,150',
    floor: ['#5a5560', '#3a3640', '#201e26'],
    seam: 'rgba(255,240,220,0.08)', crack: 'rgba(0,0,0,0.45)', sand: 'rgba(255,220,180,0.14)', horizon: 'rgba(255,240,210,0.5)',
    sign: { text: '早市', color: '255,170,60', sub: '06:00', subColor: '120,220,255' },
    pools: ['255,170,60', '120,220,255', '255,150,170'],
    air: { kind: 'dust', color: 'rgba(255,240,215,0.4)' },
  },
  // ---- 下面几套是图层舞台 / 3D 舞台（scene），颜色是图没加载好时的替补
  {
    id: 'px_city', name: tr('像素 · 赛博都市', 'Pixel · Cyber City'),
    sky: ['#05030f', '#14082c', '#3a1050', '#7a1f6a'],
    sun: null,
    far: '#1a0f3a', farWindow: 'rgba(255,80,200,0.3)', near: '#0a0618',
    neon: ['rgba(255,60,190,0.8)', 'rgba(40,220,255,0.8)', 'rgba(160,110,255,0.8)'],
    haze: '90,40,150', smog: '60,30,110',
    floor: ['#2a2440', '#171428', '#0a0914'],
    seam: 'rgba(160,120,255,0.1)', crack: 'rgba(0,0,0,0.5)', sand: null, horizon: 'rgba(255,90,210,0.4)',
    sign: null,
    pools: ['255,60,190', '40,220,255', '160,110,255'],
    air: { kind: 'rain', color: 'rgba(190,170,255,0.32)' },
    scene: SCENES.px_city,
  },
  {
    id: 'px_dusk', name: tr('像素 · 暮色群山', 'Pixel · Dusk Peaks'),
    sky: ['#1b1030', '#4a2346', '#b0484a', '#f09058'],
    sun: { core: 'rgba(255,200,140,0.9)', glow: '255,140,90', band: '#b0484a' },
    far: '#3a1f3a', farWindow: null, near: '#1c0f1e',
    neon: ['rgba(255,170,110,0.6)', 'rgba(255,120,120,0.6)', 'rgba(255,210,150,0.6)'],
    haze: '240,144,88', smog: '200,90,70',
    floor: ['#3a1f2e', '#241320', '#120a12'],
    seam: 'rgba(255,170,130,0.07)', crack: 'rgba(0,0,0,0.5)', sand: 'rgba(200,110,80,0.16)', horizon: 'rgba(255,180,130,0.45)',
    sign: null,
    pools: ['255,150,110', '255,110,130', '255,200,140'],
    air: { kind: 'dust', color: 'rgba(255,200,160,0.4)' },
    scene: SCENES.px_dusk,
  },
  {
    id: 'px_forest', name: tr('像素 · 金色密林', 'Pixel · Golden Woods'),
    sky: ['#2a1c10', '#6a4418', '#b87a24', '#d99a3a'],
    sun: null,
    far: '#5a3a18', farWindow: null, near: '#22180f',
    neon: ['rgba(190,255,160,0.6)', 'rgba(150,240,220,0.6)', 'rgba(230,255,170,0.6)'],
    haze: '217,154,58', smog: '110,70,30',
    floor: ['#5a3d24', '#33261c', '#171210'],
    seam: 'rgba(200,255,200,0.05)', crack: 'rgba(0,0,0,0.45)', sand: 'rgba(120,160,90,0.14)', horizon: 'rgba(190,255,200,0.3)',
    sign: null,
    pools: ['190,255,160', '150,240,220', '230,255,170'],
    air: { kind: 'dust', color: 'rgba(210,255,190,0.35)' },
    scene: SCENES.px_forest,
  },
  {
    id: 'px_factory', name: tr('像素 · 废弃工厂', 'Pixel · Dead Factory'),
    sky: ['#0c1614', '#12221f', '#1c3630', '#2a5246'],
    sun: null,
    far: '#162a26', farWindow: 'rgba(120,255,200,0.3)', near: '#0a1412',
    neon: ['rgba(120,255,200,0.75)', 'rgba(90,220,255,0.7)', 'rgba(200,255,150,0.7)'],
    haze: '60,130,110', smog: '40,110,90',
    floor: ['#1d302b', '#12201d', '#08100f'],
    seam: 'rgba(120,220,180,0.08)', crack: 'rgba(0,0,0,0.5)', sand: null, horizon: 'rgba(120,255,200,0.35)',
    sign: null,
    pools: ['90,255,190', '90,220,255', '200,255,150'],
    air: { kind: 'ember', color: 'rgba(150,255,210,0.7)' },
    scene: SCENES.px_factory,
  },
  {
    id: 'px_deep', name: tr('像素 · 深海', 'Pixel · Abyss'),
    sky: ['#06222e', '#0a3442', '#0f4a58', '#125866'],
    sun: null,
    far: '#0e3a44', farWindow: null, near: '#07232b',
    neon: ['rgba(150,240,255,0.6)', 'rgba(120,255,220,0.6)', 'rgba(200,255,255,0.6)'],
    haze: '30,110,130', smog: '20,90,110',
    floor: ['#1c4a50', '#12333c', '#081c24'],
    seam: 'rgba(160,240,230,0.07)', crack: 'rgba(0,0,0,0.4)', sand: 'rgba(120,200,190,0.14)', horizon: 'rgba(160,240,255,0.35)',
    sign: null,
    pools: ['150,240,255', '120,255,220', '200,255,255'],
    air: { kind: 'snow', color: 'rgba(190,245,255,0.6)' },
    scene: SCENES.px_deep,
  },
  {
    id: 'gl_grid', name: tr('3D · 合成波落日', '3D · Synthwave Sunset'),
    sky: ['#0d0528', '#5c1475', '#c83a8a', '#fc5c85'],
    sun: { core: 'rgba(255,220,90,0.95)', glow: '255,90,140', band: '#c83a8a' },
    far: '#4d1260', farWindow: null, near: '#1a0833',
    neon: ['rgba(40,240,255,0.8)', 'rgba(255,50,220,0.8)', 'rgba(255,230,90,0.8)'],
    haze: '252,92,133', smog: '150,40,150',
    floor: ['#12052a', '#0a0320', '#050212'],
    seam: 'rgba(40,240,255,0.3)', crack: 'rgba(255,50,220,0.25)', sand: null, horizon: 'rgba(255,90,160,0.7)',
    sign: null,
    pools: ['40,240,255', '255,50,220', '255,230,90'],
    air: { kind: 'ember', color: 'rgba(255,120,220,0.6)' },
    scene: SCENES.gl_grid,
  },
  {
    id: 'gl_hall', name: tr('3D · 月下大殿', '3D · Moonlit Hall'),
    sky: ['#05070f', '#0c1226', '#1a2748', '#2c3f6a'],
    sun: { core: 'rgba(225,238,255,0.9)', glow: '170,200,255', band: '#1a2748' },
    far: '#141c34', farWindow: 'rgba(255,150,70,0.3)', near: '#080b16',
    neon: ['rgba(255,150,70,0.8)', 'rgba(150,190,255,0.7)', 'rgba(255,200,120,0.7)'],
    haze: '60,80,140', smog: '40,55,100',
    floor: ['#2a2830', '#18171e', '#0a0a0e'],
    seam: 'rgba(170,190,255,0.08)', crack: 'rgba(0,0,0,0.5)', sand: null, horizon: 'rgba(170,200,255,0.3)',
    sign: null,
    pools: ['255,150,70', '150,190,255', '255,200,120'],
    air: { kind: 'ember', color: 'rgba(255,170,80,0.75)' },
    scene: SCENES.gl_hall,
  },
  {
    id: 'gl_orbit', name: tr('3D · 轨道平台', '3D · Orbital Deck'),
    sky: ['#020308', '#070a1c', '#0d1838', '#1c3a6a'],
    sun: { core: 'rgba(255,240,210,0.95)', glow: '120,180,255', band: '#0d1838' },
    far: '#0c1430', farWindow: 'rgba(80,220,255,0.3)', near: '#05070f',
    neon: ['rgba(60,230,255,0.8)', 'rgba(255,120,40,0.75)', 'rgba(255,255,255,0.7)'],
    haze: '40,90,170', smog: '20,40,90',
    floor: ['#232830', '#14181e', '#08090d'],
    seam: 'rgba(120,200,255,0.1)', crack: 'rgba(0,0,0,0.5)', sand: null, horizon: 'rgba(80,220,255,0.45)',
    sign: null,
    pools: ['60,230,255', '255,120,40', '255,255,255'],
    air: { kind: 'dust', color: 'rgba(200,230,255,0.3)' },
    scene: SCENES.gl_orbit,
  },
];

export function stageById(id: unknown): StageTheme {
  return STAGES.find((s) => s.id === id) ?? STAGES[0];
}

/**
 * 「自动」时用哪个舞台：按双方的属性算出来（同一组对手总是同一个舞台）。
 * 联机双方手里的构成一样，所以两边看到的是同一个舞台
 */
export function autoStage(builds: readonly { maxHp: number; stats: { str: number; agi: number; end: number; wgt: number; mag: number } }[]): string {
  let n = 0;
  for (const b of builds) n += b.maxHp + b.stats.str * 3 + b.stats.agi * 5 + b.stats.end * 7 + b.stats.wgt * 11 + b.stats.mag * 13;
  return STAGES[Math.abs(Math.trunc(n)) % STAGES.length].id;
}

const STAGE_KEY = 'bf.stage';

/** 这台设备上选的舞台：'auto' 或者某个主题的 id */
export function loadStagePref(): string {
  try {
    const v = localStorage.getItem(STAGE_KEY);
    return v && STAGES.some((s) => s.id === v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveStagePref(id: string): void {
  try {
    localStorage.setItem(STAGE_KEY, STAGES.some((s) => s.id === id) ? id : 'auto');
  } catch {
    /* 存不了就算了 */
  }
}

export class Stage {
  private cache: HTMLCanvasElement | null = null;

  constructor(
    private w: number,
    private h: number,
    private ground: number,
    private dpr: number,
    private theme: StageTheme = STAGES[0],
  ) {}

  /** 换主题（不动的部分重新画一次） */
  setTheme(theme: StageTheme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.cache = null;
  }

  get themeId(): string {
    return this.theme.id;
  }

  private scenes: SceneStage | null = null;

  /**
   * 画舞台。ctx 这时候已经套好了镜头（舞台坐标）；cam = 那个镜头（没有镜头不用传），
   * 图层舞台 / 3D 舞台要靠它算每一层错开多少
   */
  draw(ctx: CanvasRenderingContext2D, now: number, cam?: { x: number; z: number; lift: number }): void {
    const T = this.theme;
    if (T.scene && sceneReady(T.scene)) {
      const view: SceneView = { x: cam?.x ?? this.w / 2, z: cam?.z ?? 1, lift: cam?.lift ?? 0, ground: this.ground };
      // 先把镜头退掉回到画面坐标，各层按自己的远近重新套
      ctx.save();
      ctx.translate(view.x, this.ground - view.lift);
      ctx.scale(1 / view.z, 1 / view.z);
      ctx.translate(-this.w / 2, -this.ground);
      const ok = (this.scenes ??= new SceneStage(this.w, this.h)).draw(ctx, T.scene, now, view);
      ctx.restore();
      if (ok) {
        if (T.scene.air) this.scenes.drawAir(ctx, T.scene.air, now, this.ground);
        else this.drawAir(ctx, now);
        return;
      }
    }
    this.drawPainted(ctx, now);
  }

  /**
   * 横板过关用：图层舞台 / 3D 舞台跟着一路往右卷（scroll = 走了多远），地面线在 ground。
   * ctx 是画面坐标。这个主题不是这类舞台（或者还画不了）返回 false，调用的一方照老办法画
   */
  drawScrolling(ctx: CanvasRenderingContext2D, now: number, scroll: number, ground: number): boolean {
    const T = this.theme;
    if (!T.scene || !sceneReady(T.scene)) return false;
    this.scenes ??= new SceneStage(this.w, this.h);
    if (!this.scenes.draw(ctx, T.scene, now, { x: this.w / 2 + scroll, z: 1, lift: 0, ground })) return false;
    if (T.scene.air) this.scenes.drawAir(ctx, T.scene.air, now, ground + 60);
    else {
      ctx.save();
      ctx.translate(0, ground - this.ground);
      this.drawAir(ctx, now);
      ctx.restore();
    }
    return true;
  }

  private drawPainted(ctx: CanvasRenderingContext2D, now: number): void {
    if (!this.cache) this.cache = this.bake();
    ctx.drawImage(this.cache, -MARGIN, -MARGIN, this.w + MARGIN * 2, this.h + MARGIN * 2);
    if (this.theme.sign) this.drawSign(ctx, now, this.theme.sign);
    this.drawReflections(ctx, now);
    this.drawAir(ctx, now);
  }

  // ---------------------------------------------------------------- 不动的部分

  private bake(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = (this.w + MARGIN * 2) * this.dpr;
    c.height = (this.h + MARGIN * 2) * this.dpr;
    const ctx = c.getContext('2d')!;
    ctx.scale(this.dpr, this.dpr);
    ctx.translate(MARGIN, MARGIN);
    const { w, ground: G, theme: T } = this;
    const rnd = lcg(20261106);

    // 天空：顶上发紫的夜色 → 地平线附近被烟尘染成橙红
    const sky = ctx.createLinearGradient(0, -MARGIN, 0, G);
    sky.addColorStop(0, T.sky[0]);
    sky.addColorStop(0.45, T.sky[1]);
    sky.addColorStop(0.78, T.sky[2]);
    sky.addColorStop(1, T.sky[3]);
    ctx.fillStyle = sky;
    ctx.fillRect(-MARGIN, -MARGIN, w + MARGIN * 2, G + MARGIN);

    // 低垂的大太阳：被横向切开几道（烟尘层）
    const sx = w * 0.62;
    const sy = G - 150;
    if (T.sun) {
      const sun = ctx.createRadialGradient(sx, sy, 10, sx, sy, 170);
      sun.addColorStop(0, `rgba(${T.sun.glow},0.95)`);
      sun.addColorStop(0.45, `rgba(${T.sun.glow},0.5)`);
      sun.addColorStop(1, `rgba(${T.sun.glow},0)`);
      ctx.fillStyle = sun;
      ctx.fillRect(sx - 180, sy - 180, 360, 360);
      ctx.fillStyle = T.sun.core;
      ctx.beginPath();
      ctx.arc(sx, sy, 72, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = T.sun.band;
      for (let i = 0; i < 6; i++) ctx.fillRect(sx - 80, sy + 8 + i * 11, 160, 2 + i * 1.3);
    }

    // 远处的高楼剪影（有的楼顶塌了一半）
    this.skyline(ctx, rnd, G - 70, 220, T.far, 0.35, T.farWindow);
    // 薄雾
    const haze = ctx.createLinearGradient(0, G - 260, 0, G);
    haze.addColorStop(0, `rgba(${T.haze},0)`);
    haze.addColorStop(1, `rgba(${T.haze},0.35)`);
    ctx.fillStyle = haze;
    ctx.fillRect(-MARGIN, G - 260, w + MARGIN * 2, 260);
    // 近处的废墟（更暗、更高、窗户偶尔亮着霓虹色）
    this.skyline(ctx, rnd, G, 330, T.near, 0.35, null);
    // 近景前面再罩一层烟尘：让角色（偏暗）在亮一点的背景前站得出来
    const smog = ctx.createLinearGradient(0, G - 230, 0, G);
    smog.addColorStop(0, `rgba(${T.smog},0)`);
    smog.addColorStop(0.6, `rgba(${T.smog},0.32)`);
    smog.addColorStop(1, `rgba(${T.smog},0.5)`);
    ctx.fillStyle = smog;
    ctx.fillRect(-MARGIN, G - 230, w + MARGIN * 2, 230);

    // 电线：在近处的楼之间垂下来
    ctx.strokeStyle = 'rgba(10,6,12,0.85)';
    ctx.lineWidth = 1.5;
    for (const [x0, y0, x1, y1, sag] of [
      [-20, 300, 260, 350, 50],
      [260, 350, 520, 290, 40],
      [760, 300, 1050, 330, 60],
      [1050, 330, 1300, 280, 35],
      [-20, 340, 300, 380, 30],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + sag, x1, y1);
      ctx.stroke();
    }

    // 地面：龟裂的柏油 + 沙
    const floor = ctx.createLinearGradient(0, G, 0, this.h + MARGIN);
    floor.addColorStop(0, T.floor[0]);
    floor.addColorStop(0.35, T.floor[1]);
    floor.addColorStop(1, T.floor[2]);
    ctx.fillStyle = floor;
    ctx.fillRect(-MARGIN, G, w + MARGIN * 2, this.h - G + MARGIN);
    // 透视的路面接缝
    ctx.strokeStyle = T.seam;
    ctx.lineWidth = 1;
    for (let x = -640; x <= w + 640; x += 80) {
      ctx.beginPath();
      ctx.moveTo(w / 2 + (x - w / 2) * 0.55, G);
      ctx.lineTo(x, this.h);
      ctx.stroke();
    }
    // 裂缝
    ctx.strokeStyle = T.crack;
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 14; i++) {
      let x = rnd() * w;
      let y = G + 8 + rnd() * (this.h - G - 10);
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (rnd() - 0.5) * 70;
        y += (rnd() - 0.3) * 14;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // 沙堆
    // 沙堆 / 雪堆（没有的主题也照样取随机数，后面的东西位置才不变）
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.ellipse(rnd() * w, G + 6 + rnd() * 50, 60 + rnd() * 90, 5 + rnd() * 6, 0, 0, Math.PI * 2);
      if (T.sand) {
        ctx.fillStyle = T.sand;
        ctx.fill();
      }
    }
    // 两侧的杂物：油桶、轮胎
    this.barrel(ctx, 28, G, '#5a2f22');
    this.barrel(ctx, 62, G + 6, '#3e3a2c');
    this.barrel(ctx, w - 40, G + 2, '#4a2a26');
    ctx.fillStyle = '#0d0a0d';
    ctx.beginPath();
    ctx.ellipse(w - 96, G + 14, 20, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22191b';
    ctx.beginPath();
    ctx.ellipse(w - 96, G + 13, 8, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 地平线的一道亮边
    ctx.strokeStyle = T.horizon;
    ctx.beginPath();
    ctx.moveTo(-MARGIN, G + 0.5);
    ctx.lineTo(w + MARGIN, G + 0.5);
    ctx.stroke();
    return c;
  }

  /** 一排楼：底在 base，最高 maxH；windows = 窗户亮的概率 */
  private skyline(ctx: CanvasRenderingContext2D, rnd: () => number, base: number, maxH: number, color: string, windows: number, warm: string | null): void {
    const NEON = this.theme.neon;
    let x = -MARGIN - rnd() * 40;
    while (x < this.w + MARGIN) {
      const bw = 50 + rnd() * 110;
      const bh = maxH * (0.35 + rnd() * 0.65);
      const top = base - bh;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.lineTo(x, top);
      // 塌掉一半的楼顶：锯齿
      if (rnd() < 0.5) {
        const n = 3 + Math.floor(rnd() * 4);
        for (let i = 1; i <= n; i++) ctx.lineTo(x + (bw * i) / n, top + rnd() * bh * 0.25);
      } else {
        ctx.lineTo(x + bw * 0.3, top);
        ctx.lineTo(x + bw * 0.3, top - 14 - rnd() * 20);
        ctx.lineTo(x + bw * 0.34, top - 14 - rnd() * 20);
        ctx.lineTo(x + bw * 0.34, top);
        ctx.lineTo(x + bw, top);
      }
      ctx.lineTo(x + bw, base);
      ctx.closePath();
      ctx.fill();
      // 窗户
      for (let wy = top + 14; wy < base - 10; wy += 13) {
        for (let wx = x + 7; wx < x + bw - 8; wx += 11) {
          if (rnd() > windows * 0.18) continue;
          ctx.fillStyle = warm ?? NEON[Math.floor(rnd() * NEON.length)];
          ctx.fillRect(wx, wy, 4, 6);
        }
      }
      x += bw + rnd() * 18;
    }
  }

  private barrel(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
    ctx.fillStyle = '#0b0a10';
    ctx.fillRect(x - 15, y - 44, 30, 44);
    ctx.fillStyle = color;
    ctx.fillRect(x - 13, y - 42, 26, 40);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 13, y - 30, 26, 3);
    ctx.fillRect(x - 13, y - 16, 26, 3);
    ctx.fillRect(x + 4, y - 42, 9, 40);
    ctx.fillStyle = 'rgba(255,160,90,0.18)';
    ctx.fillRect(x - 11, y - 42, 3, 40);
  }

  // ---------------------------------------------------------------- 会动的部分

  /** 斜挂在左边废楼上的霓虹招牌，偶尔闪一下 */
  private drawSign(ctx: CanvasRenderingContext2D, now: number, sign: NonNullable<StageTheme['sign']>): void {
    const t = now / 1000;
    // 大部分时间亮着，偶尔连闪两下
    const phase = t % 6.3;
    const on = !(phase > 5.6 && phase < 5.75) && !(phase > 5.85 && phase < 5.95);
    ctx.save();
    ctx.translate(178, 360);
    ctx.rotate(-0.06);
    ctx.fillStyle = 'rgba(8,5,10,0.9)';
    ctx.fillRect(-70, -26, 140, 46);
    ctx.strokeStyle = '#2a2230';
    ctx.lineWidth = 3;
    ctx.strokeRect(-70, -26, 140, 46);
    ctx.font = 'bold 30px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const glow = (color: string, text: string, x: number) => {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color.replace('1)', '0.18)');
      ctx.lineWidth = 9;
      ctx.strokeText(text, x, -2);
      ctx.strokeStyle = color.replace('1)', '0.45)');
      ctx.lineWidth = 4;
      ctx.strokeText(text, x, -2);
      ctx.fillStyle = '#fff4fb';
      ctx.fillText(text, x, -2);
    };
    if (on) glow(`rgba(${sign.color},1)`, sign.text, -20);
    else {
      ctx.fillStyle = `rgba(${sign.color},0.3)`;
      ctx.fillText(sign.text, -20, -2);
    }
    // 第二块小牌子不闪
    ctx.font = 'bold 15px Consolas, monospace';
    glow(`rgba(${sign.subColor},1)`, sign.sub, 42);
    ctx.restore();
  }

  /** 积水里的霓虹倒影：随时间轻微晃动 */
  private drawReflections(ctx: CanvasRenderingContext2D, now: number): void {
    const t = now / 1000;
    const G = this.ground;
    const P = this.theme.pools;
    const pools: [number, number, number, string][] = [
      [190, G + 34, 120, P[0]],
      [930, G + 52, 160, P[1]],
      [560, G + 70, 90, P[2]],
    ];
    for (const [x, y, rw, rgb] of pools) {
      ctx.fillStyle = 'rgba(10,8,14,0.55)';
      ctx.beginPath();
      ctx.ellipse(x, y, rw, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let k = 0; k < 3; k++) {
        const wob = Math.sin(t * 2 + k * 1.7 + x) * 6;
        ctx.fillStyle = `rgba(${rgb},${0.22 - k * 0.06})`;
        ctx.fillRect(x - rw * 0.55 + wob, y - 3 + k * 2.5, rw * (0.7 - k * 0.15), 1.6);
      }
    }
  }

  /** 空中飘的东西：沙尘横着吹、雨斜着下、雪慢慢落、火星往上飘。都按时间算位置，不存状态 */
  private drawAir(ctx: CanvasRenderingContext2D, now: number): void {
    const t = now / 1000;
    const { kind, color } = this.theme.air;
    const top = this.ground - 300;
    const span = this.ground + 20 - top;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (kind === 'rain') {
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 70; i++) {
        const speed = 520 + (i % 5) * 60;
        const y = top + ((i * 71 + t * speed) % span);
        const x = ((i * 131 - (y - top) * 0.25 + t * 40) % (this.w + 80)) - 40;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 4, y + 15);
      }
      ctx.stroke();
      return;
    }
    if (kind === 'snow') {
      for (let i = 0; i < 60; i++) {
        const speed = 22 + (i % 6) * 9;
        const y = top + ((i * 67 + t * speed) % span);
        const x = ((i * 113 + t * 12 + Math.sin(t * 0.9 + i) * 18) % (this.w + 80)) - 40;
        const r = 1 + (i % 3) * 0.6;
        ctx.fillRect(x, y, r, r);
      }
      return;
    }
    if (kind === 'ember') {
      for (let i = 0; i < 40; i++) {
        const speed = 30 + (i % 7) * 12;
        const y = this.ground + 10 - ((i * 59 + t * speed) % span);
        const x = ((i * 127 + Math.sin(t * 1.1 + i * 1.7) * 22) % (this.w + 80)) - 40;
        const r = 1 + (i % 3) * 0.5;
        ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 3 + i));
        ctx.fillRect(x, y, r, r);
      }
      ctx.globalAlpha = 1;
      return;
    }
    for (let i = 0; i < 26; i++) {
      const speed = 30 + (i % 7) * 14;
      const x = ((i * 97 + t * speed) % (this.w + 80)) - 40;
      const y = this.ground - 20 - ((i * 53) % 260) + Math.sin(t * 1.3 + i) * 8;
      const r = 0.8 + (i % 3) * 0.5;
      ctx.fillRect(x, y, r * 2, r);
    }
  }
}
