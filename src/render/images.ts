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
