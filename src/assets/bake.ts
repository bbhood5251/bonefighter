// 素材工作台里和画面无关的计算：图怎么摆到画布上、去底色。拆出来是为了能测。

/** 一张上传的图在画布上的摆法。x / y 是图的中心在画布上的位置（游戏像素），scale 是图上 1 像素 = 多少游戏像素 */
export interface Layout {
  x: number;
  y: number;
  scale: number;
  /** 顺时针转多少度 */
  rot: number;
  flip: boolean;
}

/** 把 w×h 像素的图缩放到刚好放进画布，居中 */
export function fitLayout(w: number, h: number, canvas: readonly [number, number]): Layout {
  return { x: canvas[0] / 2, y: canvas[1] / 2, scale: Math.min(canvas[0] / w, canvas[1] / h), rot: 0, flip: false };
}

/** 图本来就是按画布导出的（已有素材、照模板画的图）：铺满画布 */
export function exactLayout(w: number, canvas: readonly [number, number]): Layout {
  return { x: canvas[0] / 2, y: canvas[1] / 2, scale: canvas[0] / w, rot: 0, flip: false };
}

/** 比例和画布一样（差 2% 以内）= 照模板导出的图，直接铺满；否则缩放到放得进去 */
export function autoLayout(w: number, h: number, canvas: readonly [number, number]): Layout {
  return Math.abs(w / h - canvas[0] / canvas[1]) <= 0.02 ? exactLayout(w, canvas) : fitLayout(w, h, canvas);
}

/** 以画布上的 (cx, cy) 为中心缩放 k 倍（滚轮缩放：鼠标指着的地方不动） */
export function zoomAt(l: Layout, cx: number, cy: number, k: number): Layout {
  const scale = Math.min(50, Math.max(0.005, l.scale * k));
  const r = scale / l.scale;
  return { ...l, scale, x: cx + (l.x - cx) * r, y: cy + (l.y - cy) * r };
}

/**
 * 去底色：取四个角的平均色当底色，和它接近的像素变透明。tol = 容差（0~255 的颜色距离）；
 * 容差边上 tol/2 的一圈按距离渐变，免得留下一圈硬边。原地修改 RGBA 数组，返回变透明的像素数
 */
export function chromaKey(data: Uint8ClampedArray, w: number, h: number, tol: number): number {
  const at = (x: number, y: number) => (y * w + x) * 4;
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  // 角上本来就是透明的 = 这张图已经有透明底，不用抠
  if (corners.every((i) => data[i + 3] < 8)) return 0;
  let [r, g, b] = [0, 0, 0];
  for (const i of corners) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  r /= 4;
  g /= 4;
  b /= 4;
  const soft = Math.max(1, tol / 2);
  let cleared = 0;
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.hypot(data[i] - r, data[i + 1] - g, data[i + 2] - b);
    if (d <= tol) {
      data[i + 3] = 0;
      cleared++;
    } else if (d < tol + soft) data[i + 3] = Math.round(data[i + 3] * ((d - tol) / soft));
  }
  return cleared;
}

/** data URL 解码后大概多少字节 */
export function dataUrlBytes(url: string): number {
  const i = url.indexOf(',');
  return i < 0 ? 0 : Math.floor(((url.length - i - 1) * 3) / 4);
}

export const ASSET_ID = /^[a-z][a-z0-9_]{1,39}$/;

/** 从显示名猜一个合规的素材名（中文名猜不出来就给个带时间的） */
export function suggestId(name: string, bone: string, stamp: number): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '');
  const id = base.length >= 2 ? base : `${bone.replace(/_R$/, '')}_${stamp.toString(36)}`;
  return id.slice(0, 40);
}
