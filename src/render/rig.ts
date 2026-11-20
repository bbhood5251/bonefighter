import type { EquipPart, EquipView } from '../equipment/types';
import { getImage, getShadedImage } from './images';
import { SLOTS, SLOTS_TURNED, type Attachment, type BoneWorld, type Paint, type SolvedSkeleton } from './skeleton';

// 角色绘制（游戏与装备编辑器共用）：
// 先画所有 behind 装备，再按插槽顺序画「装备 under → 身体部件 → 装备 over」，最后画所有 front 装备。
// 身体风格：末世废土 + 义体改造。肢体是带明暗的锥形段；义体肢是金属外壳 + 关节盘 + 液压杆 + 霓虹灯条。
// 霓虹发光一律用「宽而透明的描边 + 细而亮的描边」叠出来，不用 ctx.filter / shadowBlur（每笔都模糊一遍，很卡）。

export const OUTLINE = '#0b0a10';
const RAD = Math.PI / 180;

export interface Palette extends Record<Paint, string> {
  hair: string;
  /** 霓虹色：义眼、灯条、胸口能源核 */
  neon: string;
  metal: string;
  metalDark: string;
  /** 哪只手臂 / 哪条小腿是义体（R = 靠镜头的一侧） */
  cyberArm: 'R' | 'L' | null;
  cyberLeg: 'R' | 'L' | null;
}

export const PALETTES: [Palette, Palette] = [
  // 锈刃：锈色皮夹克、军绿工装裤、红莫西干、琥珀色霓虹，右臂义体
  {
    gi: '#8a4a2b', pants: '#4d5238', skin: '#c48c68', glove: '#26242a', shoe: '#3b2f27', belt: '#241e1b',
    hair: '#e5432c', neon: '#ff9a1f', metal: '#8f969e', metalDark: '#4a4f57', cyberArm: 'R', cyberLeg: null,
  },
  // 霓虹幽灵：深灰风衣、黑裤、白发、青色霓虹，左臂和右小腿是镀铬义体
  {
    gi: '#3c4b60', pants: '#2b3342', skin: '#b88d7a', glove: '#15181e', shoe: '#1b1e25', belt: '#13151a',
    hair: '#e6f2ff', neon: '#1fe4ff', metal: '#c2cbd5', metalDark: '#5a6574', cyberArm: 'L', cyberLeg: 'R',
  },
];

const FAR_SHADE = 0.68;

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export interface RigOptions {
  /** 编辑器中高亮的骨骼插槽 */
  highlight?: string;
  /** 只画装备，不画身体（调试用） */
  hideBody?: boolean;
  /** 推进器火焰强度 0~1（喷射跳时由渲染器给出），带 thrusters 的装备部件会从喷口往下喷火 */
  thrust?: number;
  /** 转身角度（度，姿势里的 yaw）：横向压缩表现转动，转过身时翻面并对调前后层 */
  yaw?: number;
}

/** 转身时身体最窄压到原来的多少（正对/背对镜头的那一瞬间） */
const YAW_MIN_WIDTH = 0.3;

/** 调用前 ctx 原点应位于骨盆、已按朝向镜像 */
export function drawRig(
  ctx: CanvasRenderingContext2D,
  sk: SolvedSkeleton,
  pal: Palette,
  equip: EquipView | null,
  opts: RigOptions = {},
): void {
  const c = Math.cos((opts.yaw ?? 0) * RAD);
  const squash = Math.abs(c) < 0.9999;
  // 转过身：整个人镜像，左右肢体对调前后层，装备的 behind / front 层也对调
  const turned = c < 0;
  const slots = turned ? SLOTS_TURNED : SLOTS;
  if (squash) {
    ctx.save();
    ctx.scale((turned ? -1 : 1) * Math.max(Math.abs(c), YAW_MIN_WIDTH), 1);
  }
  const whole = (layer: 'behind' | 'front') => {
    if (!equip) return;
    for (const slot of slots) for (const p of equip[slot.name]?.[layer] ?? []) drawPart(ctx, sk[slot.bone], p, slot.far, opts.thrust);
  };
  whole(turned ? 'front' : 'behind');
  // 戴着罩住整个头的头盔时不画头发
  const head = equip?.head;
  const noHair = !!head && (['behind', 'under', 'over', 'front'] as const).some((l) => head[l].some((p) => p.hidesHair));
  for (const slot of slots) {
    const b = sk[slot.bone];
    const eq = equip?.[slot.name];
    if (eq) for (const p of eq.under) drawPart(ctx, b, p, slot.far, opts.thrust);
    if (slot.attachment && !opts.hideBody) drawAttachment(ctx, b, slot.name, slot.attachment, pal, slot.far, noHair);
    if (eq) for (const p of eq.over) drawPart(ctx, b, p, slot.far, opts.thrust);
  }
  whole(turned ? 'behind' : 'front');
  if (opts.highlight) {
    const slot = SLOTS.find((s) => s.name === opts.highlight);
    if (slot) drawBoneHighlight(ctx, sk[slot.bone]);
  }
  if (squash) ctx.restore();
}

export function drawPart(ctx: CanvasRenderingContext2D, b: BoneWorld, p: EquipPart, far: boolean, thrust = 0): void {
  const img = getImage(p.image);
  if (!img) return;
  const src = far ? getShadedImage(p.image, FAR_SHADE) : img;
  if (!src) return;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle * RAD);
  ctx.translate(p.offset[0], p.offset[1]);
  ctx.rotate(p.rotation * RAD);
  ctx.scale(p.scale, p.scale);
  // 火焰在装备后面（先画），从喷口沿图片的 +y（背包朝下）喷出
  if (thrust > 0 && p.thrusters) for (const [tx, ty] of p.thrusters) drawFlame(ctx, tx - p.pivot[0], ty - p.pivot[1], thrust, far);
  ctx.drawImage(src, -p.pivot[0], -p.pivot[1], img.naturalWidth, img.naturalHeight);
  ctx.restore();
}

/** 推进器火焰：宽而透明的外焰 + 细亮的内芯（不用 shadowBlur）。k = 强度 0~1，长度随强度和一点闪烁变化 */
function drawFlame(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, far: boolean): void {
  const flick = 0.85 + 0.3 * Math.random();
  const len = (14 + 34 * k) * flick;
  const w = 4.5 + 2 * k;
  const cone = (half: number, l: number, fill: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.moveTo(x - half, y - 1);
    ctx.quadraticCurveTo(x - half * 0.9, y + l * 0.55, x, y + l);
    ctx.quadraticCurveTo(x + half * 0.9, y + l * 0.55, x + half, y - 1);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  ctx.save();
  if (far) ctx.globalAlpha = 0.7;
  const outer = ctx.createLinearGradient(0, y, 0, y + len * 1.15);
  outer.addColorStop(0, 'rgba(255,178,31,0.75)');
  outer.addColorStop(0.6, 'rgba(255,90,31,0.4)');
  outer.addColorStop(1, 'rgba(255,60,20,0)');
  cone(w * 1.6, len * 1.15, outer);
  const inner = ctx.createLinearGradient(0, y, 0, y + len * 0.7);
  inner.addColorStop(0, 'rgba(255,255,255,0.95)');
  inner.addColorStop(0.5, 'rgba(255,236,160,0.8)');
  inner.addColorStop(1, 'rgba(255,200,80,0)');
  cone(w * 0.65, len * 0.7, inner);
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

// ---------------------------------------------------------------- 画笔

/** 一个部件的画笔：远侧肢体整体压暗 */
interface Pen {
  ctx: CanvasRenderingContext2D;
  pal: Palette;
  tint(c: string): string;
  far: boolean;
}

/** 锥形段（骨骼局部：沿 +x，起点粗 w0、终点粗 w1，两端圆头） */
function segPath(ctx: CanvasRenderingContext2D, len: number, w0: number, w1: number): void {
  const r0 = w0 / 2;
  const r1 = w1 / 2;
  ctx.beginPath();
  ctx.arc(0, 0, r0, Math.PI / 2, Math.PI * 1.5);
  ctx.lineTo(len, -r1);
  ctx.arc(len, 0, r1, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
}

/** 带明暗的实心段：底色 + 背光一侧（-y）压暗 + 受光一侧（+y）一道高光 */
function shadedSeg(p: Pen, len: number, w0: number, w1: number, color: string): void {
  const { ctx } = p;
  segPath(ctx, len, w0, w1);
  ctx.fillStyle = p.tint(color);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(-w0, -w0, len + w0 * 2, w0 * 0.9);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, w0 / 2 - 2.5);
  ctx.lineTo(len, w1 / 2 - 2.5);
  ctx.stroke();
  ctx.restore();
  segPath(ctx, len, w0, w1);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

/** 霓虹线：先画宽而透明的光晕，再画细而亮的芯 */
function neonLine(p: Pen, draw: () => void, width = 2): void {
  const { ctx } = p;
  const c = p.far ? shade(p.pal.neon, 0.8) : p.pal.neon;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = alpha(p.pal.neon, p.far ? 0.12 : 0.22);
  ctx.lineWidth = width + 6;
  ctx.beginPath();
  draw();
  ctx.stroke();
  ctx.strokeStyle = c;
  ctx.lineWidth = width;
  ctx.beginPath();
  draw();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = Math.max(0.8, width / 3);
  ctx.beginPath();
  draw();
  ctx.stroke();
  ctx.restore();
}

function neonDot(p: Pen, x: number, y: number, r: number): void {
  const { ctx } = p;
  ctx.fillStyle = alpha(p.pal.neon, p.far ? 0.15 : 0.3);
  ctx.beginPath();
  ctx.arc(x, y, r + 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = p.far ? shade(p.pal.neon, 0.8) : p.pal.neon;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
}

/** 关节盘（义体的肩/肘/膝）：金属圆盘 + 中心霓虹点 */
function jointDisc(p: Pen, r: number): void {
  const { ctx, pal } = p;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = p.tint(pal.metalDark);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.5, Math.PI * 0.9, Math.PI * 1.9);
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  neonDot(p, 0, 0, Math.max(1.5, r * 0.32));
}

/** 金属外壳段：分段装甲板 + 接缝 + 铆钉 */
function metalSeg(p: Pen, len: number, w0: number, w1: number): void {
  const { ctx, pal } = p;
  shadedSeg(p, len, w0, w1, pal.metal);
  ctx.save();
  segPath(ctx, len, w0, w1);
  ctx.clip();
  ctx.strokeStyle = alpha(OUTLINE, 0.7);
  ctx.lineWidth = 1.5;
  for (const t of [0.38, 0.7]) {
    ctx.beginPath();
    ctx.moveTo(len * t, -w0);
    ctx.lineTo(len * t - 3, w0);
    ctx.stroke();
  }
  ctx.fillStyle = p.tint(pal.metalDark);
  for (const t of [0.2, 0.55, 0.86]) {
    ctx.beginPath();
    ctx.arc(len * t, w0 * 0.22, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function isCyberArm(slot: string, pal: Palette): boolean {
  return !!pal.cyberArm && (slot === `upper_arm_${pal.cyberArm}` || slot === `forearm_${pal.cyberArm}` || slot === `hand_${pal.cyberArm}`);
}

function isCyberLeg(slot: string, pal: Palette): boolean {
  return !!pal.cyberLeg && (slot === `shin_${pal.cyberLeg}` || slot === `foot_${pal.cyberLeg}`);
}

// ---------------------------------------------------------------- 身体部件

function drawAttachment(ctx: CanvasRenderingContext2D, b: BoneWorld, slot: string, a: Attachment, pal: Palette, far: boolean, noHair = false): void {
  const p: Pen = { ctx, pal, far, tint: (c: string) => (far ? shade(c, FAR_SHADE) : c) };
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle * RAD);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const len = b.length;

  switch (a.kind) {
    case 'limb':
      if (len > 0) drawLimb(p, slot, len, a.width, a.paint);
      break;
    case 'torso':
      drawTorso(p, len, a.bottom, a.top);
      break;
    case 'hips':
      drawHips(p, a.width, a.height);
      break;
    case 'head':
      drawHead(p, len, a.radius, noHair);
      break;
    case 'hand':
      drawHand(p, slot, len, a.radius);
      break;
    case 'foot':
      drawFoot(p, slot, len, a.height);
      break;
  }
  ctx.restore();
}

function drawLimb(p: Pen, slot: string, len: number, width: number, paint: Paint): void {
  const { ctx, pal } = p;
  const upperArm = slot.startsWith('upper_arm');
  const forearm = slot.startsWith('forearm');
  const thigh = slot.startsWith('thigh');
  const shin = slot.startsWith('shin');

  // 义体手臂
  if (isCyberArm(slot, pal) && (upperArm || forearm)) {
    if (upperArm) {
      metalSeg(p, len, width + 2, width - 1);
      // 肩甲
      ctx.beginPath();
      ctx.moveTo(-7, -width / 2 - 3);
      ctx.quadraticCurveTo(6, -width / 2 - 8, 14, -width / 2 - 1);
      ctx.lineTo(12, width / 2 + 2);
      ctx.quadraticCurveTo(2, width / 2 + 5, -7, width / 2 + 2);
      ctx.closePath();
      ctx.fillStyle = p.tint(pal.metalDark);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      neonLine(p, () => {
        ctx.moveTo(-2, width / 2 - 0.5);
        ctx.lineTo(9, width / 2 - 1);
      }, 1.6);
    } else {
      // 前臂：细骨架 + 液压杆 + 灯条
      shadedSeg(p, len, width - 1, width - 3, pal.metalDark);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(2, -width / 2 - 2);
      ctx.lineTo(len - 3, -width / 2 + 1);
      ctx.stroke();
      ctx.strokeStyle = p.tint(pal.metal);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      metalSeg(p, len * 0.62, width + 1, width - 1);
      neonLine(p, () => {
        ctx.moveTo(4, width / 2 - 1.5);
        ctx.lineTo(len * 0.55, width / 2 - 2);
      }, 1.6);
    }
    jointDisc(p, upperArm ? 6.5 : 5);
    return;
  }

  // 义体小腿
  if (isCyberLeg(slot, pal) && shin) {
    shadedSeg(p, len, width - 2, width - 5, pal.metalDark);
    metalSeg(p, len * 0.8, width + 1, width - 2);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(len * 0.25, -width / 2 - 2);
    ctx.lineTo(len - 2, -width / 2 + 1);
    ctx.stroke();
    ctx.strokeStyle = p.tint(pal.metal);
    ctx.lineWidth = 1.8;
    ctx.stroke();
    neonLine(p, () => {
      ctx.moveTo(6, width / 2 - 2);
      ctx.lineTo(len * 0.7, width / 2 - 2.5);
    }, 1.6);
    jointDisc(p, 6.5);
    return;
  }

  if (upperArm) {
    // 撕裂的夹克袖子：袖口参差，露出一截胳膊
    shadedSeg(p, len, width, width - 2, pal.skin);
    const sleeve = len * 0.62;
    ctx.beginPath();
    ctx.moveTo(-width / 2, -width / 2 - 1);
    ctx.lineTo(sleeve, -width / 2 - 1);
    ctx.lineTo(sleeve - 3, -width / 4);
    ctx.lineTo(sleeve + 2, 0);
    ctx.lineTo(sleeve - 2, width / 4);
    ctx.lineTo(sleeve + 1, width / 2 + 1);
    ctx.lineTo(-width / 2, width / 2 + 1);
    ctx.arc(0, 0, width / 2 + 1, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();
    ctx.fillStyle = p.tint(pal[paint]);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-width / 2, -width / 2, sleeve, width * 0.4);
    return;
  }
  if (forearm) {
    // 胳膊 + 缠了几圈的绷带
    shadedSeg(p, len, width, width - 2, pal.skin);
    ctx.strokeStyle = p.tint('#cfc4ae');
    ctx.lineWidth = 3;
    ctx.lineCap = 'butt';
    for (const t of [0.58, 0.7, 0.82]) {
      ctx.beginPath();
      ctx.moveTo(len * t, -width / 2 + 0.5);
      ctx.lineTo(len * t + 3, width / 2 - 0.5);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    // 小臂上的义体接口（发光的细缝）
    neonLine(p, () => {
      ctx.moveTo(len * 0.18, width / 2 - 2.5);
      ctx.lineTo(len * 0.38, width / 2 - 2.5);
    }, 1.2);
    return;
  }
  if (thigh) {
    // 工装裤：侧袋
    shadedSeg(p, len, width + 2, width, pal[paint]);
    ctx.beginPath();
    ctx.roundRect(len * 0.32, width / 2 - 8, len * 0.36, 7, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    return;
  }
  if (shin) {
    // 裤腿 + 护膝 + 绑带
    shadedSeg(p, len, width + 1, width + 3, pal[paint]);
    ctx.strokeStyle = p.tint('#2a2622');
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'butt';
    for (const t of [0.62, 0.8]) {
      ctx.beginPath();
      ctx.moveTo(len * t, -width / 2 - 1);
      ctx.lineTo(len * t, width / 2 + 1);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(1, 1, 8.5, width / 2 + 2, 0, 0, Math.PI * 2);
    ctx.fillStyle = p.tint(pal.metalDark);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(1, 1, 5, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
    return;
  }
  // 脖子：带两个接口灯
  shadedSeg(p, len, width, width, pal.skin);
  ctx.fillStyle = p.tint(pal.metalDark);
  ctx.fillRect(1, -width / 2 + 1, len - 2, 2.5);
  neonDot(p, len * 0.5, width / 2 - 2.5, 1.2);
}

function drawTorso(p: Pen, len: number, bottom: number, top: number): void {
  const { ctx, pal } = p;
  const hb = bottom / 2;
  const ht = top / 2;
  // 里面的背心（肤色在领口露出）
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(-4, -hb);
    ctx.lineTo(len - 4, -ht);
    ctx.lineTo(len + 3, -ht + 6);
    ctx.lineTo(len + 3, ht - 6);
    ctx.lineTo(len - 4, ht);
    ctx.lineTo(-4, hb);
    ctx.closePath();
  };
  shape();
  ctx.fillStyle = p.tint('#2a2b2f');
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // 夹克：背后一片 + 胸前敞开（+y 是正面）
  ctx.save();
  shape();
  ctx.clip();
  ctx.fillStyle = p.tint(pal.gi);
  ctx.beginPath();
  ctx.moveTo(-6, -hb - 2);
  ctx.lineTo(len + 4, -ht - 2);
  ctx.lineTo(len + 4, ht * 0.15);
  ctx.lineTo(len - 12, ht * 0.05);
  ctx.lineTo(10, hb * 0.35);
  // 下摆参差
  ctx.lineTo(4, hb * 0.2);
  ctx.lineTo(1, hb * 0.5);
  ctx.lineTo(-6, hb * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // 背光一侧压暗
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-6, -hb - 2, len + 12, hb * 0.55);
  // 领口露出皮肤与胸甲
  ctx.fillStyle = p.tint(pal.skin);
  ctx.beginPath();
  ctx.moveTo(len + 4, ht * 0.25);
  ctx.lineTo(len - 10, ht * 0.55);
  ctx.lineTo(len + 4, ht);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 胸前的护板 + 能源核
  const cx = len * 0.62;
  const cy = ht * 0.55;
  ctx.beginPath();
  ctx.roundRect(cx - 8, cy - 7, 16, 12, 3);
  ctx.fillStyle = p.tint(pal.metalDark);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  neonDot(p, cx, cy - 1, 2.6);

  // 斜挎背带 + 扣子
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(len + 1, -ht + 4);
  ctx.lineTo(2, hb - 3);
  ctx.stroke();
  ctx.strokeStyle = p.tint('#3d3229');
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.fillStyle = p.tint(pal.metal);
  ctx.fillRect(len * 0.42 - 2.5, -1.5, 5, 5);
  // 霓虹接缝（夹克边缘）
  neonLine(p, () => {
    ctx.moveTo(len - 2, ht * 0.08);
    ctx.lineTo(len * 0.25, hb * 0.3);
  }, 1.3);
}

function drawHips(p: Pen, width: number, height: number): void {
  const { ctx, pal } = p;
  ctx.beginPath();
  ctx.roundRect(-width / 2, -height / 2 - 4, width, height, 5);
  ctx.fillStyle = p.tint(pal.pants);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // 腰带 + 带扣（霓虹）+ 腰包
  ctx.fillStyle = p.tint(pal.belt);
  ctx.fillRect(-width / 2 + 1, -height / 2 - 4, width - 2, 7);
  ctx.fillStyle = p.tint(pal.metal);
  ctx.fillRect(width / 2 - 12, -height / 2 - 4.5, 7, 8);
  neonLine(p, () => {
    ctx.moveTo(width / 2 - 10, -height / 2 - 0.5);
    ctx.lineTo(width / 2 - 7, -height / 2 - 0.5);
  }, 1.4);
  ctx.beginPath();
  ctx.roundRect(-width / 2 - 3, -height / 2 + 2, 11, 11, 2);
  ctx.fillStyle = p.tint('#3d3229');
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawHead(p: Pen, len: number, r: number, noHair = false): void {
  const { ctx, pal } = p;
  const cx = len * 0.5;
  // 局部坐标：+x = 头顶，+y = 脸朝的方向，-x = 下巴
  // 头：略长的颅骨形
  ctx.beginPath();
  ctx.ellipse(cx, 0, r + 1, r - 0.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = p.tint(pal.skin);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // 剃掉的两侧（发青）和后脑阴影
  ctx.fillStyle = 'rgba(30,30,40,0.28)';
  ctx.fillRect(cx - r, -r - 2, r * 2 + 2, r * 0.9);
  // 脸颊上的疤
  ctx.strokeStyle = 'rgba(120,40,40,0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 2, r - 3);
  ctx.lineTo(cx - 8, r - 7);
  ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(cx, 0, r + 1, r - 0.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // 莫西干：沿头顶一排尖刺（从后脑到前额）。戴全罩头盔时不画
  ctx.beginPath();
  const spikes = noHair ? -1 : 6;
  for (let i = 0; i <= spikes; i++) {
    const t = (-115 + (i / spikes) * 135) * RAD;
    const tip = r + 7 + (i % 2 ? 2 : 5) - (i === spikes ? 4 : 0);
    const base = r - 1;
    const half = 9 * RAD;
    ctx.lineTo(cx + Math.cos(t - half) * base, Math.sin(t - half) * base);
    ctx.lineTo(cx + Math.cos(t + 4 * RAD) * tip, Math.sin(t + 4 * RAD) * tip);
    ctx.lineTo(cx + Math.cos(t + half) * base, Math.sin(t + half) * base);
  }
  ctx.closePath();
  ctx.fillStyle = p.tint(pal.hair);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();

  // 金属下颌
  ctx.beginPath();
  ctx.arc(cx, 0, r + 1.5, 112 * RAD, 168 * RAD);
  ctx.arc(cx, 0, r - 4, 168 * RAD, 112 * RAD, true);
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
    ctx.moveTo(cx + Math.cos(d * RAD) * (r - 3), Math.sin(d * RAD) * (r - 3));
    ctx.lineTo(cx + Math.cos(d * RAD) * (r + 0.5), Math.sin(d * RAD) * (r + 0.5));
    ctx.stroke();
  }

  // 义眼护目镜：横在眼睛位置的一条霓虹
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.arc(cx, 0, r - 1, 62 * RAD, 104 * RAD);
  ctx.stroke();
  neonLine(p, () => ctx.arc(cx, 0, r - 1, 64 * RAD, 102 * RAD), 3);
  // 太阳穴上的接口
  ctx.fillStyle = p.tint(pal.metalDark);
  ctx.beginPath();
  ctx.arc(cx + 1, 2, 3, 0, Math.PI * 2);
  ctx.fill();
  neonDot(p, cx + 1, 2, 1.1);
}

function drawHand(p: Pen, slot: string, len: number, radius: number): void {
  const { ctx, pal } = p;
  const x = len * 0.5;
  if (isCyberArm(slot, pal)) {
    // 机械手：方形掌 + 三根指节
    ctx.beginPath();
    ctx.roundRect(x - radius, -radius, radius * 2, radius * 2, 2.5);
    ctx.fillStyle = p.tint(pal.metal);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.strokeStyle = p.tint(pal.metalDark);
    ctx.lineWidth = 1.4;
    for (const dy of [-radius / 2, 0, radius / 2]) {
      ctx.beginPath();
      ctx.moveTo(x + 1, dy);
      ctx.lineTo(x + radius - 1, dy);
      ctx.stroke();
    }
    neonDot(p, x - radius / 2, 0, 1.3);
    return;
  }
  // 露指手套
  ctx.beginPath();
  ctx.arc(x, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = p.tint(pal.skin);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = p.tint(pal.glove);
  ctx.fillRect(x - radius - 1, -radius - 1, radius * 1.5, radius * 2 + 2);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

function drawFoot(p: Pen, slot: string, len: number, height: number): void {
  const { ctx, pal } = p;
  const cyber = isCyberLeg(slot, pal);
  // 厚底战靴（义体腿是金属脚掌）
  ctx.beginPath();
  ctx.roundRect(-4, -height / 2 - 1, len + 5, height + 1, [5, 6, 3, 3]);
  ctx.fillStyle = p.tint(cyber ? pal.metal : pal.shoe);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // 鞋底（局部 -y 是脚底那一侧）
  ctx.fillStyle = p.tint('#141216');
  ctx.fillRect(-4, -height / 2 - 1, len + 5, 3.5);
  // 鞋头钢片 / 鞋带
  ctx.fillStyle = p.tint(pal.metalDark);
  ctx.fillRect(len - 4, -height / 2 + 2, 4, height - 2);
  if (cyber) neonDot(p, len * 0.4, height / 2 - 2.5, 1.2);
  else {
    ctx.strokeStyle = p.tint('#a89a84');
    ctx.lineWidth = 1.2;
    for (const t of [0.2, 0.42]) {
      ctx.beginPath();
      ctx.moveTo(len * t, height / 2 - 1);
      ctx.lineTo(len * t + 3, height / 2 - 4);
      ctx.stroke();
    }
  }
}
