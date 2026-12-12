import type { Difficulty } from '../ai/personality';
import { DIFFICULTIES } from '../ai/personality';

// 横板过关的地图：几层背景图 + 路上的障碍 + 敌人在哪里出场。地图编辑器（brawl/mapEditor.ts）做出来的就是这个，
// 存在浏览器里（brawl/mapStore.ts），也能导出成一个 JSON 文件给别人。这里只有数据和检查，没有 DOM。

/** 画面尺寸和地面（和 brawl/world.ts、brawl/render.ts 对得上；写在这里免得互相引用） */
export const MAP_VIEW = { w: 1280, h: 720, floorY: 570, depth: 130 } as const;

/** 一张图，或者一串轮着放的图（动图） */
export interface MapSprite {
  /** 每一帧的图（data URL 或网址）。只有一张就是不动的 */
  frames: string[];
  /** 每秒放几帧 */
  fps: number;
}

export interface MapLayer {
  id: string;
  name: string;
  sprite: MapSprite;
  /** 往右走的时候这一层跟着卷多少：0 = 不动（天空），1 = 和地面一样，大于 1 = 比地面还快（贴着镜头的前景） */
  parallax: number;
  /** 图的左上角在画面上的位置（像素；x 是还没卷的时候） */
  x: number;
  y: number;
  scale: number;
  /** 横着接起来铺满 */
  repeat: boolean;
  /** 画在人的前面（前景） */
  front: boolean;
  alpha: number;
}

/** 障碍身上的一块图：位置相对障碍的脚底中心（dx 往右，dy 往上），图的底边中点对着这个位置 */
export interface MapPart {
  sprite: MapSprite;
  dx: number;
  dy: number;
  scale: number;
  flip: boolean;
}

export interface MapObstacle {
  id: string;
  name: string;
  /** 在地图上的位置（像素，从这张地图的起点算） */
  x: number;
  /** 纵轴上的位置（0 = 最里面） */
  z: number;
  /** 占地：宽、纵深；高（跳得比它高就过得去） */
  w: number;
  d: number;
  h: number;
  /** 挡路 */
  solid: boolean;
  /** 能挨多少打（0 = 打不坏） */
  hp: number;
  /** 打坏了掉什么 */
  drop: 'none' | 'heal' | 'gear';
  /** 由哪几块图拼起来（按顺序画，后面的盖前面的） */
  parts: MapPart[];
}

export interface WaveDef {
  /** 往右走了多远（像素）就锁屏开打 */
  at: number;
  /** 小兵几个 */
  n: number;
  /** 这一波带头目 */
  boss?: 'elite' | 'boss';
}

export interface BrawlMap {
  version: 1;
  id: string;
  name: string;
  /** 最底下垫哪个内置舞台（render/stage.ts 的 id）；'none' = 不垫，全靠自己的背景层 */
  theme: string;
  /** 小兵 / 头目按爬塔第几层的对手生成 */
  gruntFloor: number;
  bossFloor: number;
  gruntAi: Difficulty;
  bossAi: Difficulty;
  /** 同时上来打的小兵最多几个 */
  engage: number;
  /** 敌人的攻击欲望 0~100：越低，打完一套之后退开歇得越久（内置三关是 30 / 50 / 70） */
  aggro: number;
  waves: WaveDef[];
  layers: MapLayer[];
  obstacles: MapObstacle[];
}

let serial = 0;
export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${(serial++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function newMap(name: string): BrawlMap {
  return {
    version: 1, id: newId('map'), name, theme: 'dawn', gruntFloor: 1, bossFloor: 4, gruntAi: 'easy', bossAi: 'normal', engage: 2, aggro: 40,
    waves: [{ at: 240, n: 2 }, { at: 900, n: 3 }, { at: 1600, n: 1, boss: 'elite' }],
    layers: [], obstacles: [],
  };
}

export function newLayer(name: string, frames: string[] = []): MapLayer {
  return { id: newId('ly'), name, sprite: { frames, fps: 8 }, parallax: 1, x: 0, y: 0, scale: 1, repeat: true, front: false, alpha: 1 };
}

export function newObstacle(name: string, x: number, z: number): MapObstacle {
  return { id: newId('ob'), name, x, z, w: 70, d: 36, h: 80, solid: true, hp: 0, drop: 'none', parts: [] };
}

/** 这张地图有多长（像素）：最后一波锁屏的位置再加一屏 */
export function mapLength(m: Pick<BrawlMap, 'waves'>): number {
  return (m.waves.length ? Math.max(...m.waves.map((w) => w.at)) : 0) + MAP_VIEW.w;
}

/** 动图现在放到第几帧（frame = 模拟帧，60 帧一秒） */
export function spriteFrame(s: MapSprite, frame: number): string | undefined {
  const n = s.frames.length;
  if (n <= 1) return s.frames[0];
  return s.frames[Math.floor((Math.max(0, frame) * s.fps) / 60) % n];
}

// ---------------------------------------------------------------- 检查（导入别人的文件、读旧存档）

const num = (v: unknown, lo: number, hi: number, dflt: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const int = (v: unknown, lo: number, hi: number, dflt: number): number => Math.round(num(v, lo, hi, dflt));
const str = (v: unknown, dflt: string, max = 60): string => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : dflt);
const list = (v: unknown, max: number): Record<string, unknown>[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object').slice(0, max) as Record<string, unknown>[]) : [];

/** 只收图片：data:image/… 或本站 / http(s) 的地址 */
const okImage = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && /^(data:image\/(png|webp|jpeg|gif|svg\+xml);|https?:\/\/|\/)/.test(v);

/** 一张地图里图最多多少张（层 + 障碍的每一帧） */
export const MAX_FRAMES = 48;

function cleanSprite(raw: unknown): MapSprite {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { frames: (Array.isArray(r.frames) ? r.frames : []).filter(okImage).slice(0, MAX_FRAMES), fps: num(r.fps, 1, 30, 8) };
}

/** 把不知道哪来的东西整理成一张能用的地图（不认识的字段丢掉，数值夹回范围里）；根本不是地图就返回 null */
export function sanitizeMap(raw: unknown): BrawlMap | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.waves) && !Array.isArray(r.layers)) return null;
  const waves = list(r.waves, 12)
    .map((w): WaveDef => ({ at: int(w.at, 0, 20000, 240), n: int(w.n, 0, 12, 2), ...(w.boss === 'elite' || w.boss === 'boss' ? { boss: w.boss } : {}) }))
    .filter((w) => w.n > 0 || w.boss)
    .sort((a, b) => a.at - b.at);
  // 两波不能锁在同一个位置
  waves.forEach((w, i) => {
    if (i && w.at <= waves[i - 1].at) w.at = waves[i - 1].at + 40;
  });
  const ai = (v: unknown, d: Difficulty): Difficulty => (DIFFICULTIES.includes(v as Difficulty) ? (v as Difficulty) : d);
  return {
    version: 1,
    id: str(r.id, newId('map'), 40).replace(/[^\w-]/g, '_'),
    name: str(r.name, '地图'),
    theme: str(r.theme, 'dawn', 20),
    gruntFloor: int(r.gruntFloor, 1, 12, 1),
    bossFloor: int(r.bossFloor, 1, 15, 4),
    gruntAi: ai(r.gruntAi, 'easy'),
    bossAi: ai(r.bossAi, 'normal'),
    engage: int(r.engage, 1, 4, 2),
    aggro: int(r.aggro, 0, 100, 40),
    waves: waves.length ? waves : [{ at: 240, n: 2 }],
    layers: list(r.layers, 16).map((l): MapLayer => ({
      id: str(l.id, newId('ly'), 40),
      name: str(l.name, '背景'),
      sprite: cleanSprite(l.sprite),
      parallax: num(l.parallax, 0, 3, 1),
      x: num(l.x, -20000, 20000, 0),
      y: num(l.y, -2000, 2000, 0),
      scale: num(l.scale, 0.05, 10, 1),
      repeat: l.repeat !== false,
      front: l.front === true,
      alpha: num(l.alpha, 0, 1, 1),
    })),
    obstacles: list(r.obstacles, 80).map((o): MapObstacle => ({
      id: str(o.id, newId('ob'), 40),
      name: str(o.name, '障碍'),
      x: num(o.x, 0, 30000, 600),
      z: num(o.z, 0, MAP_VIEW.depth, MAP_VIEW.depth / 2),
      w: num(o.w, 10, 600, 70),
      d: num(o.d, 6, MAP_VIEW.depth, 36),
      h: num(o.h, 0, 400, 80),
      solid: o.solid !== false,
      hp: int(o.hp, 0, 9999, 0),
      drop: o.drop === 'heal' || o.drop === 'gear' ? o.drop : 'none',
      parts: list(o.parts, 8).map((p): MapPart => ({
        sprite: cleanSprite(p.sprite), dx: num(p.dx, -600, 600, 0), dy: num(p.dy, -300, 600, 0), scale: num(p.scale, 0.05, 10, 1), flip: p.flip === true,
      })),
    })),
  };
}
