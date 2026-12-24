import { bodyById } from '../data/bodies';
import { RIM_REST } from './light';
import { buildEquipViews, itemsArt, loadoutBuild, loadoutItems } from '../equipment/registry';
import type { Loadout } from '../equipment/types';
import { createGame } from '../logic/sim';
import { poseFighter } from './fighterPose';
import { getImage, preloadImages } from './images';
import { paletteFor } from './colors';
import { drawFighter } from './fighterView';
import { stanceById } from './stances';

// 头像：用游戏本身的骨骼和装备画法，把角色的头和肩画大，给选人界面用。
// 和对战里的样子一致（同一套装备图、站姿、体型），装备图片还没加载完时先画一遍，加载完再画一遍。

export interface PortraitSpec {
  loadout: Loadout;
  stance: string;
  body: string;
  /** 配色规格（不写 = 这一侧默认的） */
  colors?: string;
  /** 0 = P1 配色、面朝右；1 = P2 配色、面朝左 */
  side: 0 | 1;
}

/** 在 canvas 上画头像（会清空原来的内容）。返回的 Promise 在装备图片加载完、重画之后完成 */
export function drawPortrait(canvas: HTMLCanvasElement, spec: PortraitSpec): Promise<void> {
  const items = loadoutItems(spec.loadout);
  const paint = () => paintPortrait(canvas, spec);
  paint();
  const art = itemsArt(items);
  const srcs = [...items.flatMap((it) => [...it.parts, ...(it.wield ?? []), ...Object.values(it.forms ?? {}).flat()].map((p) => p.image)), ...(art ? [art] : [])];
  return preloadImages(srcs).then(paint, paint);
}

function paintPortrait(canvas: HTMLCanvasElement, { loadout, stance, body, side, colors }: PortraitSpec): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const pal = paletteFor(side, colors);

  // 背景：深色底 + 一道这位玩家霓虹色的斜光
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1b1626');
  bg.addColorStop(1, '#0b0a10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.38, 4, W * 0.5, H * 0.38, W * 0.62);
  glow.addColorStop(0, hexA(pal.neon, 0.35));
  glow.addColorStop(1, hexA(pal.neon, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 这一身带了立绘（已经加载好）：直接铺满，不用游戏里的画法。2P 那一侧左右翻过来，两边面对面
  const art = itemsArt(loadoutItems(loadout));
  const artImg = art ? getImage(art) : null;
  if (artImg) {
    const k = Math.max(W / artImg.naturalWidth, H / artImg.naturalHeight);
    const dw = artImg.naturalWidth * k;
    const dh = artImg.naturalHeight * k;
    ctx.save();
    if (side === 1) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }
    // 竖着多出来的部分从上面对齐（脸一般在上半张）
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(artImg, (W - dw) / 2, 0, dw, dh);
    ctx.restore();
    const shade = ctx.createLinearGradient(0, H * 0.7, 0, H);
    shade.addColorStop(0, 'rgba(8,9,14,0)');
    shade.addColorStop(1, 'rgba(8,9,14,0.85)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
    return;
  }

  // 站着不动的第一帧（待机）
  const build = loadoutBuild(loadout, undefined, stance, body);
  const f = { ...createGame().fighters[0], x: 0, facing: (side === 0 ? 1 : -1) as 1 | -1 };
  const st = stanceById(stance);
  const { sk, yaw } = poseFighter(f, build, st, { clip: 'idle', frame: 0 });
  const equip = buildEquipViews(loadoutItems(loadout), stance).equip;

  // 以头为中心放大：头在画面上方三分之一处，肩膀和胸口露在下面
  const head = sk.head;
  const rad = (head.angle * Math.PI) / 180;
  const hx = head.x + (Math.cos(rad) * head.length) / 2;
  const hy = head.y + (Math.sin(rad) * head.length) / 2;
  const scale = (H / 100) * 1.12;
  ctx.save();
  ctx.translate(W / 2, H * 0.46);
  ctx.scale(scale * f.facing, scale);
  ctx.translate(-hx, -hy);
  drawFighter(ctx, sk, pal, equip, { yaw, body: bodyById(body).shape, rim: RIM_REST });
  ctx.restore();

  // 底部压暗，给名字留位置
  const fade = ctx.createLinearGradient(0, H * 0.62, 0, H);
  fade.addColorStop(0, 'rgba(8,9,14,0)');
  fade.addColorStop(1, 'rgba(8,9,14,0.92)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
}

function hexA(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(255,255,255,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
