import type { EquipItem } from '../equipment/types';
import { tr } from '../i18n/lang';

// 图片脸：玩家自己传一张图（照片、表情包、随手画的）当角色的头。做出来是一件普通的「脸」外观装备
// （头的图，layer: body，代替用代码画的头），所以存盘、同步、联机都走装备原来那条路。
// 这里管两件事：把图裁成头的大小（缩放、拖动、翻转、圆形 / 原样），以及把结果包成装备。

/** 这件装备的 id（每台设备一张，重新传就盖掉） */
export const PHOTO_FACE_ID = 'custom_face_photo';

/** 输出图片的边长（像素） */
export const PHOTO_PX = 192;
/** 图片里头占的那个圆的半径（像素）：四周留一圈，原样模式下图可以超出头一点 */
export const PHOTO_HEAD_R = 80;
/** 游戏里头骨的半径和脖子关节到头心的距离（游戏像素，见 data/gearSlots.json 的 head） */
const SKULL_R = 15;
const NECK_DROP = 12;
/** 头的大小能调的范围（1 = 和原来的头一样大） */
export const PHOTO_SIZE: readonly [number, number] = [0.8, 2.2];

/** 一张 1×1 的透明图 */
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/**
 * 把一张裁好的图（PHOTO_PX 见方、头心在正中）包成「脸」外观装备。size = 头放大多少；
 * top = 画在整个角色最前面（盖住头盔、头发这些头上的装备，恶搞图一般要这样），否则只代替头本身、头上的装备照常盖着
 */
export function photoFaceItem(image: string, size = 1, top = true): EquipItem {
  const s = Math.min(PHOTO_SIZE[1], Math.max(PHOTO_SIZE[0], Number.isFinite(size) ? size : 1));
  // 图片像素 → 游戏像素：图里半径 PHOTO_HEAD_R 的圆对上半径 SKULL_R 的头骨，再乘大小
  const scale = Math.round(((SKULL_R / PHOTO_HEAD_R) * s) * 10000) / 10000;
  const pivot: [number, number] = [PHOTO_PX / 2, Math.round(PHOTO_PX / 2 + (NECK_DROP * PHOTO_HEAD_R) / SKULL_R)];
  return {
    id: PHOTO_FACE_ID,
    name: tr('图片脸', 'Photo Face'),
    slot: 'face',
    stats: { str: 0, agi: 0, end: 0, wgt: 0 },
    tags: [],
    // 挂点是脖子关节：在头心下面 NECK_DROP（按没放大的头算），所以头是从脖子往上长大的
    parts: top
      ? [
          // 头本身换成一张空图（不画代码头），图片画在最前面一层
          { slot: 'head', image: BLANK, pivot: [0, 0], offset: [0, 0], rotation: 90, scale: 1, layer: 'body' },
          { slot: 'head', image, pivot, offset: [0, 0], rotation: 90, scale, layer: 'front' },
        ]
      : [{ slot: 'head', image, pivot, offset: [0, 0], rotation: 90, scale, layer: 'body' }],
  };
}

export interface PhotoCrop {
  /** 相对「刚好盖满头」的放大倍数 */
  zoom: number;
  /** 图往右 / 往下挪多少（输出图片的像素） */
  x: number;
  y: number;
  flip: boolean;
  /** circle = 裁成圆头；free = 原样（透明底的贴纸、想让图超出头一点时用） */
  shape: 'circle' | 'free';
}

/** 按裁剪参数把图画到一张 PHOTO_PX 见方的画布上（会先清空） */
export function paintPhoto(ctx: CanvasRenderingContext2D, img: CanvasImageSource, w: number, h: number, c: PhotoCrop): void {
  const P = PHOTO_PX;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, P, P);
  if (!w || !h) return;
  ctx.save();
  if (c.shape === 'circle') {
    ctx.beginPath();
    ctx.arc(P / 2, P / 2, PHOTO_HEAD_R, 0, Math.PI * 2);
    ctx.clip();
  }
  // zoom = 1 时短边刚好盖满头的圆
  const k = ((PHOTO_HEAD_R * 2) / Math.min(w, h)) * c.zoom;
  ctx.translate(P / 2 + c.x, P / 2 + c.y);
  ctx.scale(c.flip ? -k : k, k);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
  if (c.shape === 'circle') {
    // 和游戏里别的部件一样描一圈深色边
    ctx.beginPath();
    ctx.arc(P / 2, P / 2, PHOTO_HEAD_R - 2, 0, Math.PI * 2);
    ctx.strokeStyle = '#0b0a10';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
}

export interface PhotoResult {
  image: string;
  size: number;
  top: boolean;
}

/**
 * 在 host 里放一个裁剪器：选图 → 拖动 / 缩放 / 翻转 / 选形状 / 调头的大小，每次松手就 onApply 一次
 * （外面当场存成装备，主界面的角色跟着变）。返回 open：点「上传图片」时调它弹出选文件
 */
export function mountFacePhoto(host: HTMLElement, onApply: (r: PhotoResult) => void): { open(): void } {
  const crop: PhotoCrop = { zoom: 1, x: 0, y: 0, flip: false, shape: 'circle' };
  let size = 1.3;
  let top = true;
  let img: HTMLImageElement | null = null;

  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.style.display = 'none';
  host.append(file);
  const box = document.createElement('div');
  box.className = 'lk-photo';
  box.hidden = true;
  host.append(box);
  box.innerHTML = `
    <canvas width="${PHOTO_PX}" height="${PHOTO_PX}" title="${tr('按住拖动，把脸对到圈里', 'Drag to line the face up with the circle')}"></canvas>
    <div class="lk-photo-ctl">
      <label><span>${tr('缩放', 'Zoom')}</span><input type="range" data-k="zoom" min="0.4" max="4" step="0.02" value="1"></label>
      <label><span>${tr('头的大小', 'Head size')}</span><input type="range" data-k="size" min="${PHOTO_SIZE[0]}" max="${PHOTO_SIZE[1]}" step="0.05" value="${size}"></label>
      <div class="lk-chips">
        <button data-shape="circle" class="on">${tr('圆头', 'Round')}</button>
        <button data-shape="free" title="${tr('不裁，透明底的贴纸原样用，图可以比头大一圈', 'No crop: stickers with transparency are used as they are')}">${tr('原样', 'As is')}</button>
        <button data-flip title="${tr('角色面朝右，脸朝反了就翻一下', 'The fighter faces right; flip if the face looks the wrong way')}">${tr('左右翻转', 'Flip')}</button>
        <button data-top class="on" title="${tr('画在最前面，盖住头盔、头发这些头上的装备；关掉就只代替头本身', 'Drawn in front of helmets and hair; turn off to replace just the head itself')}">${tr('盖在头饰上面', 'Over headgear')}</button>
        <button data-pick>${tr('换一张', 'Another')}</button>
      </div>
    </div>`;
  const canvas = box.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;

  const paint = (): void => {
    if (!img) return;
    paintPhoto(ctx, img, img.naturalWidth, img.naturalHeight, crop);
    if (crop.shape === 'free') {
      // 原样模式：画一圈虚线标出头在哪（只在裁剪器里看得到，不进图）
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(PHOTO_PX / 2, PHOTO_PX / 2, PHOTO_HEAD_R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };
  const apply = (): void => {
    if (!img) return;
    // 输出时不带那圈虚线
    const out = document.createElement('canvas');
    out.width = out.height = PHOTO_PX;
    paintPhoto(out.getContext('2d')!, img, img.naturalWidth, img.naturalHeight, crop);
    let url = out.toDataURL('image/webp', 0.9);
    if (!url.startsWith('data:image/webp')) url = out.toDataURL('image/png');
    onApply({ image: url, size, top });
  };

  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      img = im;
      Object.assign(crop, { zoom: 1, x: 0, y: 0 });
      box.querySelector<HTMLInputElement>('[data-k="zoom"]')!.value = '1';
      box.hidden = false;
      paint();
      apply();
    };
    im.onerror = () => URL.revokeObjectURL(url);
    im.src = url;
  });

  // 拖动
  let drag: { id: number; px: number; py: number; x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { id: e.pointerId, px: e.clientX, py: e.clientY, x: crop.x, y: crop.y };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const k = PHOTO_PX / canvas.getBoundingClientRect().width;
    crop.x = drag.x + (e.clientX - drag.px) * k;
    crop.y = drag.y + (e.clientY - drag.py) * k;
    paint();
  });
  const drop = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    apply();
  };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    crop.zoom = Math.min(4, Math.max(0.4, crop.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
    box.querySelector<HTMLInputElement>('[data-k="zoom"]')!.value = String(crop.zoom);
    paint();
    apply();
  }, { passive: false });

  box.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((inp) => {
    inp.addEventListener('input', () => {
      if (inp.dataset.k === 'zoom') crop.zoom = Number(inp.value);
      else size = Number(inp.value);
      paint();
    });
    inp.addEventListener('change', apply);
  });
  box.querySelectorAll<HTMLElement>('[data-shape]').forEach((b) =>
    b.addEventListener('click', () => {
      crop.shape = b.dataset.shape as PhotoCrop['shape'];
      box.querySelectorAll<HTMLElement>('[data-shape]').forEach((o) => o.classList.toggle('on', o === b));
      paint();
      apply();
    }),
  );
  box.querySelector<HTMLElement>('[data-flip]')!.addEventListener('click', (e) => {
    crop.flip = !crop.flip;
    (e.currentTarget as HTMLElement).classList.toggle('on', crop.flip);
    paint();
    apply();
  });
  box.querySelector<HTMLElement>('[data-top]')!.addEventListener('click', (e) => {
    top = !top;
    (e.currentTarget as HTMLElement).classList.toggle('on', top);
    apply();
  });
  box.querySelector('[data-pick]')!.addEventListener('click', () => file.click());

  return { open: () => file.click() };
}
