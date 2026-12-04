import type { Mood } from '../equipment/types';
import { tr } from '../i18n/lang';
import { OUTLINE, neonDot, neonLine, type Pen } from './rig';

// 自定义脸：头（用代码画的那个）拆成 6 个部件，每个部件有几种画法，随便搭。纯外观，不进模拟。
// 存在配色规格里（render/colors.ts）：'…,face:mohawk.visor.none.line.metal.scar'，所以和配色一样
// 本机保存、跟账户同步、联机时交换、套装也能绑。规格里没有 face = 用体型原来的头（rig.ts / bodyFemale.ts）。
// 换了「脸」外观（一张头的图）的角色不画代码头，自定义脸也就看不到。
// 头的局部坐标：+x 是头顶，+y 是脸朝的方向，-x 是下巴，-y 是后脑。

export type FacePart = 'hair' | 'eyes' | 'brow' | 'mouth' | 'jaw' | 'mark';

export interface FaceOption {
  id: string;
  name: string;
}

export const FACE_PARTS: readonly { id: FacePart; name: string; options: readonly FaceOption[] }[] = [
  {
    id: 'hair', name: tr('发型', 'Hair'),
    options: [
      { id: 'mohawk', name: tr('莫西干', 'Mohawk') },
      { id: 'spiky', name: tr('刺猬头', 'Spiky') },
      { id: 'ponytail', name: tr('高马尾', 'Ponytail') },
      { id: 'bob', name: tr('短发', 'Bob') },
      { id: 'bald', name: tr('光头', 'Bald') },
    ],
  },
  {
    id: 'eyes', name: tr('眼睛', 'Eyes'),
    options: [
      { id: 'visor', name: tr('义眼护目镜', 'Visor') },
      { id: 'round', name: tr('圆眼', 'Round') },
      { id: 'sharp', name: tr('细长眼', 'Sharp') },
      { id: 'closed', name: tr('眯眼', 'Squint') },
      { id: 'mono', name: tr('单片镜', 'Monocle Lens') },
    ],
  },
  {
    id: 'brow', name: tr('眉毛', 'Brows'),
    options: [
      { id: 'none', name: tr('无', 'None') },
      { id: 'flat', name: tr('平眉', 'Flat') },
      { id: 'angry', name: tr('怒眉', 'Angry') },
      { id: 'soft', name: tr('弯眉', 'Arched') },
      { id: 'thick', name: tr('粗眉', 'Thick') },
    ],
  },
  {
    id: 'mouth', name: tr('嘴', 'Mouth'),
    options: [
      { id: 'none', name: tr('无', 'None') },
      { id: 'line', name: tr('抿嘴', 'Neutral') },
      { id: 'smile', name: tr('微笑', 'Smile') },
      { id: 'frown', name: tr('撇嘴', 'Frown') },
      { id: 'grit', name: tr('咬牙', 'Gritted') },
    ],
  },
  {
    id: 'jaw', name: tr('下巴', 'Jaw'),
    options: [
      { id: 'plain', name: tr('无', 'Plain') },
      { id: 'metal', name: tr('金属下颌', 'Metal Jaw') },
      { id: 'beard', name: tr('络腮胡', 'Beard') },
      { id: 'mask', name: tr('面罩', 'Mask') },
    ],
  },
  {
    id: 'mark', name: tr('标记', 'Mark'),
    options: [
      { id: 'none', name: tr('无', 'None') },
      { id: 'scar', name: tr('疤', 'Scar') },
      { id: 'implant', name: tr('植入灯', 'Implant') },
      { id: 'paint', name: tr('战纹', 'War Paint') },
    ],
  },
];

export type Face = Record<FacePart, string>;

/** 规格里的写法 → 脸（部件按 FACE_PARTS 的顺序用 . 连起来）。段数不对、有不认识的画法 = 没有自定义脸 */
export function parseFace(v: unknown): Face | undefined {
  if (typeof v !== 'string') return undefined;
  const ids = v.split('.');
  if (ids.length !== FACE_PARTS.length) return undefined;
  const out = {} as Face;
  for (let i = 0; i < FACE_PARTS.length; i++) {
    if (!FACE_PARTS[i].options.some((o) => o.id === ids[i])) return undefined;
    out[FACE_PARTS[i].id] = ids[i];
  }
  return out;
}

export function faceText(f: Face): string {
  return FACE_PARTS.map((p) => f[p.id]).join('.');
}

/** 开始自定义时的起点：尽量像这个体型原来的头 */
export function defaultFace(female: boolean, hair: 'ponytail' | 'bob' = 'ponytail'): Face {
  return female
    ? { hair, eyes: 'round', brow: 'none', mouth: 'line', jaw: 'plain', mark: 'implant' }
    : { hair: 'mohawk', eyes: 'visor', brow: 'none', mouth: 'none', jaw: 'metal', mark: 'scar' };
}

// ---------------------------------------------------------------- 画

const RAD = Math.PI / 180;
const INK = '#17131c';
/** 角度 t（度，从头顶 +x 往脸 +y 转）在半径 r 上的点 */
const at = (cx: number, t: number, r: number): [number, number] => [cx + Math.cos(t * RAD) * r, Math.sin(t * RAD) * r];

export type HeadMode = 'side' | 'quarter' | 'back';

/**
 * 表情：出招时皱眉咬牙，挨打 / 倒地闭眼张嘴，赢了笑。护目镜、单片镜这些不是眼睛的不变；
 * 本来就没画嘴（「无」）的也不长出嘴来
 */
function withMood(f: Face, mood?: Mood): Face {
  if (!mood) return f;
  const lens = f.eyes === 'visor' || f.eyes === 'mono';
  const eyes = lens ? f.eyes : mood === 'hurt' || mood === 'down' ? 'shut' : mood === 'win' ? 'happy' : f.eyes;
  const brow = f.brow === 'none' ? 'none' : mood === 'attack' ? 'angry' : mood === 'hurt' || mood === 'down' ? 'soft' : f.brow;
  const mouth = f.mouth === 'none' ? 'none' : mood === 'attack' ? 'grit' : mood === 'win' ? 'smile' : 'open';
  return { ...f, eyes, brow, mouth };
}

/** 画一个自定义的头（代替体型原来的头）。r = 头的半径；noHair = 戴了罩住整个头的头盔，不画头发 */
export function drawFace(p: Pen, len: number, r: number, noHair: boolean, mode: HeadMode, face: Face, mood?: Mood): void {
  const { ctx, pal } = p;
  const cx = len * 0.5;
  const f = withMood(face, mood);
  const hair = noHair ? 'bald' : f.hair;
  const side = mode === 'side';
  const fillHair = (): void => {
    ctx.fillStyle = p.tint(pal.hair);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  // 头后面的头发（先画，被头挡住一部分）
  if (hair === 'ponytail') {
    const back = mode === 'back';
    const [tx, ty] = back ? [cx + 8, 0] : at(cx, -62, r + 1);
    const sway = back ? 0 : -1;
    ctx.beginPath();
    ctx.moveTo(tx + 3, ty + (back ? -4 : -2));
    ctx.quadraticCurveTo(tx - 6, ty + sway * 20 - (back ? 9 : 0), tx - 40, ty + sway * 12 - (back ? 3 : 0));
    ctx.lineTo(tx - 43, ty + sway * 3 + (back ? 2 : 0));
    ctx.quadraticCurveTo(tx - 12, ty + sway * 8 + (back ? 8 : 0), tx - 2, ty + (back ? 4 : 5));
    ctx.closePath();
    fillHair();
  } else if (hair === 'bob') {
    ctx.beginPath();
    ctx.ellipse(cx - 3, mode === 'back' ? 0 : -3.5, r + 4.5, r + (mode === 'back' ? 3 : 1.5), 0, 0, Math.PI * 2);
    fillHair();
  }

  // 头
  const skull = (): void => {
    ctx.beginPath();
    ctx.ellipse(cx, 0, r + 1, r - 0.5, 0, 0, Math.PI * 2);
  };
  skull();
  ctx.fillStyle = p.tint(pal.skin);
  ctx.fill();
  if (hair === 'mohawk' || hair === 'bald') {
    // 剃掉的两侧 / 光头：后脑一片发青的阴影
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(30,30,40,0.24)';
    ctx.fillRect(cx - r, -r - 2, r * 2 + 2, mode === 'back' ? r * 1.3 : r * 0.8);
    ctx.restore();
    skull();
  }
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  if (mode === 'back') {
    if (hair === 'mohawk') spikes(p, cx, r, 6, -115, 20, 9, false);
    else if (hair !== 'bald') {
      ctx.beginPath();
      ctx.ellipse(cx + 0.5, 0, r + 2, r + 1, 0, 0, Math.PI * 2);
      fillHair();
      if (hair === 'spiky') spikes(p, cx, r + 1, 8, -150, 150, 13, true);
      if (hair === 'ponytail') neonDot(p, cx + 8, 0, 1.6);
    }
    return;
  }

  // ---- 标记（画在皮肤上，在下巴和五官下面）
  if (f.mark === 'scar') {
    ctx.strokeStyle = 'rgba(140,40,40,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (side) {
      ctx.moveTo(...at(cx, 96, r - 1.5));
      ctx.lineTo(...at(cx, 116, r - 7.5));
    } else {
      ctx.moveTo(cx + 0.5, 0);
      ctx.lineTo(cx - 5.5, 4.5);
    }
    ctx.stroke();
  } else if (f.mark === 'paint') {
    ctx.strokeStyle = p.tint(pal.neon);
    ctx.lineWidth = 1.8;
    for (const d of [0, 11]) {
      ctx.beginPath();
      if (side) {
        ctx.moveTo(...at(cx, 100 + d, r - 1.8));
        ctx.lineTo(...at(cx, 106 + d, r - 7.5));
      } else {
        ctx.moveTo(cx + 0.2 - d * 0.22, -1);
        ctx.lineTo(cx - 0.6 - d * 0.22, 4.6);
      }
      ctx.stroke();
    }
  }

  // ---- 下巴
  const jawFrom = side ? 112 : 98;
  const jawTo = side ? 168 : 172;
  if (f.jaw === 'metal') {
    ctx.beginPath();
    ctx.arc(cx, 0, r + 1.5, jawFrom * RAD, jawTo * RAD);
    ctx.arc(cx, 0, r - 4, jawTo * RAD, jawFrom * RAD, true);
    ctx.closePath();
    ctx.fillStyle = p.tint(pal.metal);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = p.tint(pal.metalDark);
    ctx.lineWidth = 1.2;
    for (const d of [126, 140, 154]) {
      ctx.beginPath();
      ctx.moveTo(...at(cx, d, r - 3));
      ctx.lineTo(...at(cx, d, r + 0.5));
      ctx.stroke();
    }
  } else if (f.jaw === 'beard') {
    // 络腮胡：从鬓角沿着下颌一圈，嘴边厚一点
    ctx.beginPath();
    ctx.arc(cx, 0, r + 1.8, (jawFrom - 4) * RAD, 196 * RAD);
    ctx.arc(cx, 0, r - 3, 196 * RAD, 150 * RAD, true);
    ctx.arc(cx, 0, r - 6.5, 150 * RAD, (jawFrom - 4) * RAD, true);
    ctx.closePath();
    fillHair();
  } else if (f.jaw === 'mask') {
    // 面罩：遮住鼻子以下，一道霓虹缝线
    const a0 = side ? 94 : 80;
    ctx.beginPath();
    ctx.arc(cx, 0, r + 1.6, a0 * RAD, 178 * RAD);
    ctx.lineTo(...at(cx, 178, r - 10));
    ctx.quadraticCurveTo(cx - 2, r * 0.25, ...at(cx, a0, r - 9));
    ctx.closePath();
    ctx.fillStyle = p.tint('#2a2c38');
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    neonLine(p, () => {
      ctx.moveTo(...at(cx, a0 + 14, r - 2));
      ctx.lineTo(...at(cx, 160, r - 2));
    }, 1);
  }

  // ---- 嘴（戴面罩看不到）
  if (f.jaw !== 'mask' && f.mouth !== 'none') {
    // 侧脸：嘴在脸的边上，往里一小段。斜着看：嘴横在两只眼下面的正中，宽一倍
    const [mx, my] = side ? at(cx, 128, r - 2.6) : [cx - 6.6, 9.6];
    const k = side ? 1 : 2;
    ctx.strokeStyle = f.jaw === 'metal' ? INK : 'rgba(120,40,50,0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (f.mouth === 'line') {
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + 0.6, my - 2.8 * k);
      ctx.stroke();
    } else if (f.mouth === 'smile') {
      ctx.moveTo(mx - 0.4, my);
      ctx.quadraticCurveTo(mx - 1.1, my - 2 * k, mx + 1.7, my - 3.6 * k);
      ctx.stroke();
    } else if (f.mouth === 'frown') {
      ctx.moveTo(mx + 0.8, my);
      ctx.quadraticCurveTo(mx + 1.3, my - 2 * k, mx - 1.2, my - 3.4 * k);
      ctx.stroke();
    } else if (f.mouth === 'grit') {
      ctx.moveTo(mx + 1, my + 0.2);
      ctx.lineTo(mx + 1.5, my - 3.6 * k);
      ctx.lineTo(mx - 0.9, my - 3.8 * k);
      ctx.lineTo(mx - 1.2, my);
      ctx.closePath();
      ctx.fillStyle = '#f3f0ea';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(mx + 0.1, my + 0.1);
      ctx.lineTo(mx + 0.3, my - 3.7 * k);
      ctx.stroke();
    } else {
      // open：挨打时张着嘴
      ctx.ellipse(mx - 0.2, my - 1.9 * k, 1.5, 1.7 * k, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#3a1418';
      ctx.fill();
    }
  }

  // ---- 眼睛和眉毛。斜着看两只眼都看得到（远的那只小一点）
  // 每只眼：[x, y, 大小, 前后方向压扁多少, 眉心在哪边]。斜着看两只眼一样高、一前一后排开，
  // 靠脸边上那只（远的）小一点、窄一点
  const eyes: [number, number, number, number, 1 | -1][] = side
    ? [[...at(cx, 74, r - 5.2), 1.9, 1, 1]]
    : [[cx + 3.4, 2.4, 1.9, 1, 1], [cx + 3.4, 10, 1.6, 0.7, -1]];
  if (f.eyes === 'visor') {
    const [a, b] = side ? [62, 104] : [40, 106];
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = side ? 6.5 : 7;
    ctx.beginPath();
    ctx.arc(cx, 0, r - 1, a * RAD, b * RAD);
    ctx.stroke();
    neonLine(p, () => ctx.arc(cx, 0, r - 1, (a + 2.5) * RAD, (b - 2.5) * RAD), 3);
    if (!side) neonDot(p, ...at(cx, 72, r - 7), 1.4);
  } else {
    eyes.forEach(([ex, ey, size, w, inner], i) => {
      // 单片镜只罩近的那只眼（侧脸就是唯一那只），另一只是普通的圆眼
      const kind = f.eyes === 'mono' && i > 0 ? 'round' : f.eyes;
      eye(p, kind, ex, ey, size, w);
      if (kind !== 'mono') brow(p, f.brow, ex, ey, size, w, inner);
    });
  }
  if (f.mark === 'implant') {
    // 眼角下面的植入灯 + 太阳穴上的接口
    const [lx, ly] = side ? at(cx, 100, r - 3.4) : [cx + 0.4, 5];
    neonLine(p, () => {
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - 3.4, ly - 0.6);
    }, 1);
    neonDot(p, cx + (side ? 1 : 3), side ? 2 : -2, 1.1);
  }

  // ---- 头顶的头发
  if (hair === 'mohawk') spikes(p, cx, r, 6, -115, 20, 9, false);
  else if (hair !== 'bald') {
    // 发际线从额头划到后颈，线后面整片都是头发。侧脸是一条斜线；斜着看脸露得多，
    // 发际线先沿后脑往上、再横过额头，把两只眼让出来
    const from = side ? 50 : 40;
    ctx.beginPath();
    ctx.arc(cx, 0, r + 2.4, from * RAD, -152 * RAD, true);
    if (side) ctx.quadraticCurveTo(cx - 1, 1, ...at(cx, from, r + 2.4));
    else ctx.quadraticCurveTo(cx + 10, -9, ...at(cx, from, r + 2.4));
    ctx.closePath();
    fillHair();
    // 斜着看时前额的刺收短一些，别垂下来挡住眼睛
    if (hair === 'spiky') spikes(p, cx, r + 1.5, side ? 7 : 6, -140, side ? from - 8 : 6, 13, true);
    else {
      // 刘海：两三撮从发际线搭到额头上
      ctx.lineWidth = 1.4;
      const tip = side ? r - 6.5 : r - 4.5;
      for (const t of side ? [34, 52] : [20, 42]) {
        ctx.beginPath();
        ctx.moveTo(...at(cx, t - 12, r + 1.5));
        ctx.quadraticCurveTo(...at(cx, t + 2, r + 2.5), ...at(cx, t + 14, tip));
        ctx.quadraticCurveTo(...at(cx, t + 2, r - 3), ...at(cx, t - 12, r - 4));
        ctx.closePath();
        ctx.fillStyle = p.tint(pal.hair);
        ctx.fill();
        ctx.strokeStyle = OUTLINE;
        ctx.stroke();
      }
      neonDot(p, ...at(cx, side ? -40 : -30, hair === 'ponytail' ? r + 1 : r - 6), 1.3);
    }
  }
}

/** 一排尖刺（莫西干 / 刺猬头）：从角度 a0 到 a1 排 n+1 根，half = 每根根部半宽（度）；wide = 根部埋进头发里 */
function spikes(p: Pen, cx: number, r: number, n: number, a0: number, a1: number, half: number, wide: boolean): void {
  const { ctx, pal } = p;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const t = (a0 + (i / n) * (a1 - a0)) * RAD;
    const tip = r + (wide ? 5 : 7) + (i % 2 ? 2 : 5) - (i === n ? 4 : 0);
    const base = r - 1;
    const h = half * RAD;
    ctx.lineTo(cx + Math.cos(t - h) * base, Math.sin(t - h) * base);
    ctx.lineTo(cx + Math.cos(t + 4 * RAD) * tip, Math.sin(t + 4 * RAD) * tip);
    ctx.lineTo(cx + Math.cos(t + h) * base, Math.sin(t + h) * base);
  }
  ctx.closePath();
  ctx.fillStyle = p.tint(pal.hair);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (wide) {
    // 根部和头发连成一片：把里面那条描边盖掉
    ctx.beginPath();
    ctx.arc(cx, 0, r - 2.2, a0 * RAD, a1 * RAD);
    ctx.strokeStyle = p.tint(pal.hair);
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

/** 一只眼睛。局部坐标里 x 是上下（+x 朝头顶）、y 是前后 */
function eye(p: Pen, kind: string, ex: number, ey: number, s: number, w = 1): void {
  const { ctx } = p;
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = INK;
  if (kind === 'mono') {
    ctx.beginPath();
    ctx.arc(ex, ey, s * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = p.tint('#23252f');
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    neonDot(p, ex, ey, s * 0.95);
    return;
  }
  if (kind === 'closed' || kind === 'shut' || kind === 'happy') {
    // 一道弧线：眯眼往下弯，笑眼往上拱，挨打时紧闭成一条斜线
    const bend = kind === 'happy' ? 1.1 : kind === 'closed' ? -0.9 : 0;
    ctx.beginPath();
    ctx.moveTo(ex + (kind === 'shut' ? 0.8 : 0), ey - s * 1.4 * w);
    ctx.quadraticCurveTo(ex + bend * s, ey, ex - (kind === 'shut' ? 0.8 : 0), ey + s * 1.4 * w);
    ctx.stroke();
    return;
  }
  const sharp = kind === 'sharp';
  ctx.beginPath();
  ctx.ellipse(ex, ey, s * (sharp ? 0.5 : 0.8), s * (sharp ? 1.6 : 1.35) * w, 0, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(ex + s * (sharp ? 0.1 : 0.35), ey + s * 0.4 * w, s * (sharp ? 0.28 : 0.38), 0, Math.PI * 2);
  ctx.fill();
  if (sharp) {
    // 上眼线压下来，往后挑出去
    ctx.beginPath();
    ctx.moveTo(ex + s * 0.75, ey + s * 1.7 * w);
    ctx.lineTo(ex + s * 0.75, ey - s * 1.6 * w);
    ctx.lineTo(ex + s * 1.5, ey - s * 2.6 * w);
    ctx.stroke();
  }
}

/** 一条眉毛，画在眼睛上方。inner = 眉心在哪一边（+1 = 脸朝的方向那边） */
function brow(p: Pen, kind: string, ex: number, ey: number, sz: number, w: number, inner: 1 | -1): void {
  if (kind === 'none') return;
  const { ctx } = p;
  // 前后方向跟着眼睛一起压扁
  const s = sz;
  const sy = sz * w;
  const up = ex + s * 2.2;
  ctx.strokeStyle = INK;
  ctx.lineWidth = kind === 'thick' ? 2.6 : 1.5;
  ctx.beginPath();
  if (kind === 'angry') {
    ctx.moveTo(up + s * 0.7, ey - inner * sy * 1.7);
    ctx.lineTo(up - s * 0.75, ey + inner * sy * 1.7);
  } else if (kind === 'soft') {
    ctx.moveTo(up - s * 0.3, ey - sy * 1.8);
    ctx.quadraticCurveTo(up + s * 0.9, ey, up - s * 0.3, ey + sy * 1.8);
  } else {
    ctx.moveTo(up, ey - sy * 1.7);
    ctx.lineTo(up, ey + sy * 1.7);
  }
  ctx.stroke();
}
