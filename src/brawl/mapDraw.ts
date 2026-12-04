import { getImage } from '../render/images';
import { MAP_VIEW, spriteFrame, type BrawlMap, type MapLayer, type MapObstacle, type MapPart } from './map';

// 把地图画出来：背景层（跟着卷、能动）和障碍（几块图拼的）。游戏里（brawl/render.ts）和地图编辑器用的是同一份。

/** 这一层现在这一帧的图和它在画面上的大小、最左边那一张的位置 */
export function layerBox(l: MapLayer, scroll: number, frame: number): { img: HTMLImageElement; x: number; y: number; w: number; h: number } | null {
  const src = spriteFrame(l.sprite, frame);
  const img = src ? getImage(src) : null;
  if (!img) return null;
  const w = img.naturalWidth * l.scale;
  const h = img.naturalHeight * l.scale;
  if (w < 2 || h < 2) return null;
  let x = l.x - scroll * l.parallax;
  if (l.repeat) x = (((x % w) + w) % w) - w;
  return { img, x, y: l.y, w, h };
}

/** 画背景层：front = false 画人后面的那些，true 画人前面的 */
export function drawLayers(ctx: CanvasRenderingContext2D, map: BrawlMap, scroll: number, frame: number, front: boolean): void {
  for (const l of map.layers) {
    if (l.front !== front || l.alpha <= 0) continue;
    const b = layerBox(l, scroll, frame);
    if (!b) continue;
    ctx.save();
    ctx.globalAlpha *= l.alpha;
    if (l.repeat) for (let x = b.x; x < MAP_VIEW.w + 60; x += b.w) ctx.drawImage(b.img, x, b.y, b.w + 0.5, b.h);
    else if (b.x < MAP_VIEW.w + 60 && b.x + b.w > -60) ctx.drawImage(b.img, b.x, b.y, b.w, b.h);
    ctx.restore();
  }
}

/** 障碍身上一块图在画面上占哪（sx, sy = 障碍脚底中心在画面上的位置） */
export function partBox(p: MapPart, sx: number, sy: number, frame: number): { img: HTMLImageElement; x: number; y: number; w: number; h: number } | null {
  const src = spriteFrame(p.sprite, frame);
  const img = src ? getImage(src) : null;
  if (!img) return null;
  const w = img.naturalWidth * p.scale;
  const h = img.naturalHeight * p.scale;
  return { img, x: sx + p.dx - w / 2, y: sy - p.dy - h, w, h };
}

/** 画一个障碍。没放图的先画一个木箱子占着位置。flash = 刚挨打，闪白 */
export function drawObstacle(ctx: CanvasRenderingContext2D, o: MapObstacle, sx: number, sy: number, frame: number, flash = false): void {
  // 脚下的影子
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 2, o.w * 0.56, Math.max(5, o.d * 0.3), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  let drawn = 0;
  for (const p of o.parts) {
    const b = partBox(p, sx, sy, frame);
    if (!b) continue;
    drawn++;
    ctx.save();
    if (flash) ctx.filter = 'brightness(2.2)';
    if (p.flip) {
      ctx.translate(b.x + b.w / 2, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(b.img, -b.w / 2, b.y, b.w, b.h);
    } else ctx.drawImage(b.img, b.x, b.y, b.w, b.h);
    ctx.restore();
  }
  if (drawn) return;
  const h = Math.max(24, o.h);
  const x = sx - o.w / 2;
  const y = sy - h;
  ctx.save();
  ctx.fillStyle = flash ? '#fff2d0' : '#8a5a34';
  ctx.strokeStyle = '#2c1a0c';
  ctx.lineWidth = 3;
  ctx.fillRect(x, y, o.w, h);
  ctx.strokeRect(x, y, o.w, h);
  ctx.strokeStyle = flash ? '#c9a070' : '#5d3a1f';
  ctx.beginPath();
  ctx.moveTo(x + 4, y + 4);
  ctx.lineTo(x + o.w - 4, y + h - 4);
  ctx.moveTo(x + o.w - 4, y + 4);
  ctx.lineTo(x + 4, y + h - 4);
  ctx.stroke();
  ctx.restore();
}

/** 地图里用到的所有图（先加载好，免得开打了才一张张冒出来） */
export function mapImages(m: BrawlMap): string[] {
  return [...m.layers.flatMap((l) => l.sprite.frames), ...m.obstacles.flatMap((o) => o.parts.flatMap((p) => p.sprite.frames))];
}
