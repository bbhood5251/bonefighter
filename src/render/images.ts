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
