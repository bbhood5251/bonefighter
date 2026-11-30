import { hashText, seeded } from './wear';

// 图片缓存：首次请求时开始加载，加载完成前返回 null（该帧不画这张图）。

const cache = new Map<string, HTMLImageElement>();

export function getImage(src: string): HTMLImageElement | null {
  let img = cache.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    cache.set(src, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** 预加载一组图片，全部完成（或失败）后 resolve */
export function preloadImages(srcs: readonly string[]): Promise<void> {
  return Promise.all(
    srcs.map((src) => {
      getImage(src);
      const img = cache.get(src)!;
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    }),
  ).then(() => undefined);
}

export interface RimImage {
  canvas: HTMLCanvasElement;
  /** 四周比原图多出来多少（图片像素） */
  pad: number;
}

const rims = new Map<string, RimImage>();

/**
 * 描边图：这张图的轮廓往外扩一圈、染成 color 的副本（中间挖空），画在原图下面就是一圈彩色的边。
 * width = 边有多宽（图片像素）。和变暗的副本一样只生成一次，之后每帧只多一次 drawImage
 */
export function getRimImage(src: string, color: string, width: number): RimImage | null {
  const wd = Math.max(1, Math.min(12, Math.round(width * 2) / 2));
  const key = `${src}|${color}|${wd}`;
  const hit = rims.get(key);
  if (hit) return hit;
  const img = getImage(src);
  if (!img) return null;
  // 大的位图（方案包里的图）本来就够细，不用再放大
  const res = Math.max(img.naturalWidth, img.naturalHeight) > 160 ? 1 : SHADE_RES;
  const pad = Math.ceil(wd) + 1;
  const w = Math.ceil((img.naturalWidth + pad * 2) * res);
  const h = Math.ceil((img.naturalHeight + pad * 2) * res);
  // 先做一张纯色的剪影
  const sil = document.createElement('canvas');
  sil.width = w;
  sil.height = h;
  const sg = sil.getContext('2d')!;
  sg.drawImage(img, pad * res, pad * res, img.naturalWidth * res, img.naturalHeight * res);
  sg.globalCompositeOperation = 'source-in';
  sg.fillStyle = color;
  sg.fillRect(0, 0, w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  // 朝 12 个方向各挪一个边宽叠起来 = 往外扩一圈
  const r = wd * res;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    g.drawImage(sil, Math.cos(a) * r, Math.sin(a) * r);
  }
  // 中间挖掉：半透明的装备（光晕、纱）不会被染色
  g.globalCompositeOperation = 'destination-out';
  g.drawImage(sil, 0, 0);
  const out = { canvas: c, pad };
  rims.set(key, out);
  return out;
}

const worn = new Map<string, HTMLCanvasElement>();

/**
 * 破损的图片副本：在原图上啃出裂纹和缺角（stage 1），或者缺一大块、整体熏黑（stage 2）。
 * 缺在哪儿由图片地址算出来的种子决定，所以同一件装备每次坏的样子一样。shade < 1 时顺便压暗（远侧肢体）。
 * 和别的副本一样只生成一次
 */
export function getWornImage(src: string, stage: 1 | 2, shade = 1): HTMLCanvasElement | null {
  const key = `${src}|${stage}|${shade}`;
  const hit = worn.get(key);
  if (hit) return hit;
  const img = getImage(src);
  if (!img) return null;
  const res = Math.max(img.naturalWidth, img.naturalHeight) > 160 ? 1 : SHADE_RES;
  const w = Math.ceil(img.naturalWidth * res);
  const h = Math.ceil(img.naturalHeight * res);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, w, h);
  const rnd = seeded(hashText(src) + stage * 7919);
  const dim = Math.min(w, h);
  /** 图片边框上的一个点（缺口、裂纹都从边上开始） */
  const edge = (): [number, number] => {
    const t = rnd();
    const side = Math.floor(rnd() * 4);
    return side === 0 ? [t * w, 0] : side === 1 ? [w, t * h] : side === 2 ? [t * w, h] : [0, t * h];
  };
  // 熏黑：只盖在不透明的地方
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgba(12,8,6,${stage === 2 ? 0.4 : 0.2})`;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < (stage === 2 ? 4 : 2); i++) {
    const r = dim * (0.18 + rnd() * 0.2);
    const x = rnd() * w;
    const y = rnd() * h;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(8,5,4,0.5)');
    grad.addColorStop(1, 'rgba(8,5,4,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.lineJoin = 'miter';
  /** 先在不透明的地方描一道（露出来的茬口 / 裂纹的黑边），再把里面挖掉 */
  const cut = (path: () => void, edgeColor: string, edgeWidth: number, fill: boolean, width = 1) => {
    g.globalCompositeOperation = 'source-atop';
    g.strokeStyle = edgeColor;
    g.lineWidth = edgeWidth;
    path();
    g.stroke();
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.strokeStyle = '#000';
    g.lineWidth = width;
    path();
    if (fill) g.fill();
    else g.stroke();
  };
  // 缺口：从边上往里挪一点的一个锯齿多边形，茬口一圈发白
  const bite = (radius: number) => {
    const [ex, ey] = edge();
    const cx = ex + (w / 2 - ex) * 0.3;
    const cy = ey + (h / 2 - ey) * 0.3;
    const n = 7 + Math.floor(rnd() * 4);
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = radius * (0.55 + rnd() * 0.6);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    cut(() => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    }, 'rgba(232,236,244,0.85)', Math.max(2, dim * 0.07), true);
  };
  // 裂纹：从边上往里折几下的细线，两边一道黑
  const crack = (len: number, width: number) => {
    let [x, y] = edge();
    let a = Math.atan2(h / 2 - y, w / 2 - x) + (rnd() - 0.5) * 0.9;
    const pts: [number, number][] = [[x, y]];
    const steps = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < steps; i++) {
      a += (rnd() - 0.5) * 1.3;
      x += (Math.cos(a) * len) / steps;
      y += (Math.sin(a) * len) / steps;
      pts.push([x, y]);
    }
    cut(() => {
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    }, 'rgba(6,4,4,0.8)', width * 2.6, false, width);
  };
  if (stage === 1) {
    for (let i = 0; i < 3; i++) bite(dim * 0.19);
    for (let i = 0; i < 4; i++) crack(dim * 0.6, Math.max(1.5, dim * 0.05));
  } else {
    for (let i = 0; i < 3; i++) bite(dim * (0.3 + rnd() * 0.12));
    for (let i = 0; i < 2; i++) bite(dim * 0.14);
    for (let i = 0; i < 5; i++) crack(dim * 0.7, Math.max(1, dim * 0.045));
  }
  if (shade < 1) {
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = `rgba(0,0,0,${1 - shade})`;
    g.fillRect(0, 0, w, h);
  }
  worn.set(key, c);
  return c;
}

const shaded = new Map<string, HTMLCanvasElement>();
const SHADE_RES = 3; // 离屏副本的分辨率倍数，保证高 DPI 下仍清晰

/**
 * 变暗的图片副本（远侧肢体上的装备用）。只在第一次用到时生成一次，
 * 避免每帧每件装备都设置 ctx.filter（滤镜每次绘制都很贵）。
 */
export function getShadedImage(src: string, k: number): HTMLCanvasElement | null {
  const key = `${src}|${k}`;
  const hit = shaded.get(key);
  if (hit) return hit;
  const img = getImage(src);
  if (!img) return null;
  const c = document.createElement('canvas');
  c.width = Math.ceil(img.naturalWidth * SHADE_RES);
  c.height = Math.ceil(img.naturalHeight * SHADE_RES);
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, c.width, c.height);
  // 只在不透明像素上叠一层黑色，等效于 brightness(k)
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgba(0,0,0,${1 - k})`;
  g.fillRect(0, 0, c.width, c.height);
  shaded.set(key, c);
  return c;
}
