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
