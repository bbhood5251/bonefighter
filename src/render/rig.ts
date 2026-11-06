import type { EquipPart, EquipView } from '../equipment/types';
import { getImage } from './images';
import { SLOTS, type Attachment, type BoneWorld, type Paint, type SolvedSkeleton } from './skeleton';

// 角色绘制（游戏与装备编辑器共用）：
// 先画所有 behind 装备，再按插槽顺序画「装备 under → 身体部件 → 装备 over」，最后画所有 front 装备。

export const OUTLINE = '#15151c';
const RAD = Math.PI / 180;

export interface Palette extends Record<Paint, string> {
  band: string;
  hair: string;
}

export const PALETTES: [Palette, Palette] = [
  { gi: '#ece6d8', pants: '#ece6d8', skin: '#e6b48a', glove: '#c0392b', shoe: '#6b4a2f', belt: '#1f1f24', band: '#d63031', hair: '#2b1a10' },
  { gi: '#2f5597', pants: '#2f5597', skin: '#d9a273', glove: '#f1c40f', shoe: '#2b2b2b', belt: '#f1c40f', band: '#f1c40f', hair: '#e8e2d0' },
];

const FAR_SHADE = 0.72;

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export interface RigOptions {
  /** 编辑器中高亮的骨骼插槽 */
  highlight?: string;
  /** 只画装备，不画身体（调试用） */
  hideBody?: boolean;
}

/** 调用前 ctx 原点应位于骨盆、已按朝向镜像 */
export function drawRig(
  ctx: CanvasRenderingContext2D,
  sk: SolvedSkeleton,
  pal: Palette,
  equip: EquipView | null,
  opts: RigOptions = {},
): void {
  const whole = (layer: 'behind' | 'front') => {
    if (!equip) return;
    for (const slot of SLOTS) for (const p of equip[slot.name]?.[layer] ?? []) drawPart(ctx, sk[slot.bone], p, slot.far);
  };
  whole('behind');
  for (const slot of SLOTS) {
    const b = sk[slot.bone];
    const eq = equip?.[slot.name];
    if (eq) for (const p of eq.under) drawPart(ctx, b, p, slot.far);
    if (slot.attachment && !opts.hideBody) drawAttachment(ctx, b, slot.attachment, pal, slot.far);
    if (eq) for (const p of eq.over) drawPart(ctx, b, p, slot.far);
  }
  whole('front');
  if (opts.highlight) {
    const slot = SLOTS.find((s) => s.name === opts.highlight);
    if (slot) drawBoneHighlight(ctx, sk[slot.bone]);
  }
}

export function drawPart(ctx: CanvasRenderingContext2D, b: BoneWorld, p: EquipPart, far: boolean): void {
  const img = getImage(p.image);
  if (!img) return;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle * RAD);
  ctx.translate(p.offset[0], p.offset[1]);
  ctx.rotate(p.rotation * RAD);
  ctx.scale(p.scale, p.scale);
  if (far) ctx.filter = `brightness(${FAR_SHADE * 100}%)`;
  ctx.drawImage(img, -p.pivot[0], -p.pivot[1]);
  ctx.restore();
}

function drawBoneHighlight(ctx: CanvasRenderingContext2D, b: BoneWorld): void {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle * RAD);
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.max(b.length, 10), 0);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#00e5ff';
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawAttachment(ctx: CanvasRenderingContext2D, b: BoneWorld, a: Attachment, pal: Palette, far: boolean): void {
  const tint = (c: string) => (far ? shade(c, FAR_SHADE) : c);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle * RAD);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const len = b.length;

  switch (a.kind) {
    case 'limb': {
      if (len <= 0) break;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = a.width + 4;
      ctx.stroke();
      ctx.strokeStyle = tint(pal[a.paint]);
      ctx.lineWidth = a.width;
      ctx.stroke();
      break;
    }
    case 'torso': {
      ctx.beginPath();
      ctx.moveTo(-4, -a.bottom / 2);
      ctx.lineTo(len + 3, -a.top / 2);
      ctx.lineTo(len + 3, a.top / 2);
      ctx.lineTo(-4, a.bottom / 2);
      ctx.closePath();
      ctx.fillStyle = tint(pal[a.paint]);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
      // 衣领（局部 +y 为身体正面）
      ctx.beginPath();
      ctx.moveTo(len + 2, 2);
      ctx.lineTo(len - 14, 10);
      ctx.lineTo(len + 2, 16);
      ctx.fillStyle = tint(pal.skin);
      ctx.fill();
      break;
    }
    case 'hips': {
      ctx.beginPath();
      ctx.roundRect(-a.width / 2, -a.height / 2 - 4, a.width, a.height, 6);
      ctx.fillStyle = tint(pal.pants);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = tint(pal[a.paint]);
      ctx.fillRect(-a.width / 2 + 1, -a.height / 2 - 4, a.width - 2, 7);
      break;
    }
    case 'head': {
      const cx = len * 0.5;
      const r = a.radius;
      ctx.beginPath();
      ctx.arc(cx, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = tint(pal.skin);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
      // 头发（后脑与头顶）
      ctx.beginPath();
      ctx.arc(cx, 0, r, Math.PI * 1.05, Math.PI * 2.25);
      ctx.closePath();
      ctx.fillStyle = tint(pal.hair);
      ctx.fill();
      // 头带与飘带
      ctx.strokeStyle = tint(pal.band);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx + 4, -r + 1);
      ctx.lineTo(cx + 4, r - 1);
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + 4, -r + 2);
      ctx.quadraticCurveTo(cx - 2, -r - 10, cx - 10, -r - 16);
      ctx.moveTo(cx + 4, -r + 2);
      ctx.quadraticCurveTo(cx + 6, -r - 12, cx + 4, -r - 20);
      ctx.stroke();
      // 眼睛
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(cx + 1, r - 7, 4, 3);
      break;
    }
    case 'hand': {
      ctx.beginPath();
      ctx.arc(len * 0.5, 0, a.radius, 0, Math.PI * 2);
      ctx.fillStyle = tint(pal[a.paint]);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'foot': {
      ctx.beginPath();
      ctx.roundRect(-3, -a.height / 2, len + 3, a.height, 4);
      ctx.fillStyle = tint(pal[a.paint]);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}
