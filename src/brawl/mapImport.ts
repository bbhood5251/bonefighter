// 地图编辑器收图片：普通图片缩到合适大小存成 data URL；GIF 拆成一帧一帧（浏览器支持 ImageDecoder 的话）；
// 一张横排 / 多行的序列图可以按格子切成帧。只在编辑器页面里用（要 DOM）。

export interface Imported {
  frames: string[];
  /** GIF 自己的播放速度（每秒几帧），别的图没有 */
  fps?: number;
}

export interface Limit {
  /** 宽、高最多多少像素，超过就等比缩小 */
  w: number;
  h: number;
}

/** 背景层的图：够铺两三屏宽 */
export const LAYER_LIMIT: Limit = { w: 4096, h: 1440 };
/** 障碍的图 */
export const PART_LIMIT: Limit = { w: 768, h: 768 };
/** 一张动图最多拆多少帧 */
const GIF_FRAMES = 32;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

function readDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsDataURL(file);
  });
}

/** 画到画布上再存：webp（带透明、体积小），浏览器不会存 webp 就退回 png */
function encode(src: CanvasImageSource, sw: number, sh: number, lim: Limit, sx = 0, sy = 0, cw = sw, ch = sh): string {
  const k = Math.min(1, lim.w / cw, lim.h / ch);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(cw * k));
  c.height = Math.max(1, Math.round(ch * k));
  c.getContext('2d')!.drawImage(src, sx, sy, cw, ch, 0, 0, c.width, c.height);
  const webp = c.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
}

interface DecodedFrame {
  image: CanvasImageSource & { displayWidth: number; displayHeight: number; duration: number | null; close(): void };
}
interface Decoder {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
  decode(o: { frameIndex: number }): Promise<DecodedFrame>;
  close(): void;
}
type DecoderCtor = new (o: { data: ArrayBuffer; type: string }) => Decoder;

async function gifFrames(file: File, lim: Limit): Promise<Imported | null> {
  const Ctor = (globalThis as { ImageDecoder?: DecoderCtor }).ImageDecoder;
  if (!Ctor) return null;
  try {
    const dec = new Ctor({ data: await file.arrayBuffer(), type: file.type || 'image/gif' });
    await dec.tracks.ready;
    const total = dec.tracks.selectedTrack?.frameCount ?? 1;
    if (total <= 1) return null;
    // 帧太多就隔几帧取一帧
    const skip = Math.ceil(total / GIF_FRAMES);
    const frames: string[] = [];
    let micros = 0;
    for (let i = 0; i < total; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      micros += image.duration ?? 100_000;
      if (i % skip === 0) frames.push(encode(image, image.displayWidth, image.displayHeight, lim));
      image.close();
    }
    dec.close();
    const fps = Math.max(1, Math.min(30, Math.round((frames.length * 1_000_000) / Math.max(1, micros))));
    return { frames, fps };
  } catch {
    return null;
  }
}

/** 读一个图片文件。GIF / 动的 WebP / APNG 拆成帧，拆不了就只取第一帧 */
export async function importImage(file: File, lim: Limit): Promise<Imported> {
  if (/^image\/(gif|webp|apng)$/.test(file.type)) {
    const anim = await gifFrames(file, lim);
    if (anim) return anim;
  }
  const url = await readDataUrl(file);
  const img = await loadImage(url);
  // 本来就不大的原样留着（SVG 也留着，放大不糊）
  if (file.type === 'image/svg+xml' || (img.naturalWidth <= lim.w && img.naturalHeight <= lim.h && file.size < 300_000)) return { frames: [url] };
  return { frames: [encode(img, img.naturalWidth, img.naturalHeight, lim)] };
}

/** 一次选了好几个文件：按文件名排好，接成一串帧 */
export async function importImages(files: readonly File[], lim: Limit): Promise<Imported> {
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const out: Imported = { frames: [] };
  for (const f of sorted) {
    const one = await importImage(f, lim);
    out.frames.push(...one.frames);
    if (one.fps && sorted.length === 1) out.fps = one.fps;
  }
  return out;
}

/** 把一张序列图按 cols × rows 的格子切成帧（从左到右、从上到下） */
export async function splitSheet(src: string, cols: number, rows: number, lim: Limit): Promise<string[]> {
  const img = await loadImage(src);
  const cw = Math.floor(img.naturalWidth / cols);
  const ch = Math.floor(img.naturalHeight / rows);
  if (cw < 1 || ch < 1) return [src];
  const frames: string[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) frames.push(encode(img, img.naturalWidth, img.naturalHeight, lim, c * cw, r * ch, cw, ch));
  return frames;
}

export function imageSize(src: string): Promise<{ w: number; h: number }> {
  return loadImage(src).then((i) => ({ w: i.naturalWidth, h: i.naturalHeight }));
}
