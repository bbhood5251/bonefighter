import type { BodyShape } from '../data/bodies';
import { OUTLINE, neonDot, neonLine, shadedSeg, type Pen } from './rig';
import type { Attachment, YawView } from './skeleton';

// 女性体型的身体画法（体型见 data/bodies.ts）。骨骼和标准体型完全一样，只是画出来不同：
// 细一些的四肢、收腰的躯干、圆一些的胯、小一点的头，高马尾或短发，没有金属下颌和义体手臂。
// 仍然是这个游戏的赛博废土味：贴身的作战服、霓虹缝线、眼角的植入灯。
// 调用时 ctx 已经平移旋转到骨骼局部坐标（+x 沿骨骼方向），和 rig.ts 里的各个 draw 函数一样。

const RAD = Math.PI / 180;

/** 角度 t（度，从头顶 +x 往脸 +y 转）在半径 r 上的点 */
const at = (cx: number, t: number, r: number): [number, number] => [cx + Math.cos(t * RAD) * r, Math.sin(t * RAD) * r];

export function drawFemalePart(p: Pen, slot: string, a: Attachment, len: number, view: YawView, noHair: boolean, body: BodyShape): void {
  switch (a.kind) {
    case 'limb':
      if (len > 0) limb(p, slot, len, a.width * body.limb);
      break;
    case 'torso':
      if (view.quarter) torsoQuarter(p, len, view.back);
      else torso(p, len);
      break;
    case 'hips':
      hips(p);
      break;
    case 'head':
      head(p, len, a.radius - 1, noHair, body, view.quarter ? (view.back ? 'back' : 'quarter') : 'side');
      break;
    case 'hand':
      hand(p, len, a.radius * 0.78);
      break;
    case 'foot':
      foot(p, len, a.height);
      break;
  }
}

// ---------------------------------------------------------------- 四肢

function limb(p: Pen, slot: string, len: number, w: number): void {
  const { ctx, pal } = p;
  if (slot.startsWith('upper_arm')) {
    // 露着的上臂，肩头一截短袖
    shadedSeg(p, len, w, w - 1.5, pal.skin);
    const sleeve = len * 0.38;
    ctx.beginPath();
    ctx.moveTo(-w / 2, -w / 2 - 1);
    ctx.lineTo(sleeve, -w / 2 - 1);
    ctx.lineTo(sleeve + 2, w / 2 + 1);
    ctx.lineTo(-w / 2, w / 2 + 1);
    ctx.arc(0, 0, w / 2 + 1, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();
    ctx.fillStyle = p.tint(pal.gi);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    neonLine(p, () => {
      ctx.moveTo(sleeve - 1, -w / 2 + 1);
      ctx.lineTo(sleeve + 1, w / 2 - 1);
    }, 1.1);
    return;
  }
  if (slot.startsWith('forearm')) {
    // 小臂：手腕缠着护腕，上面一道灯
    shadedSeg(p, len, w - 0.5, w - 2, pal.skin);
    ctx.fillStyle = p.tint(pal.glove);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(len * 0.56, -w / 2 - 0.5, len * 0.4, w, 2);
    ctx.fill();
    ctx.stroke();
    neonLine(p, () => {
      ctx.moveTo(len * 0.62, w / 2 - 2.2);
      ctx.lineTo(len * 0.9, w / 2 - 2.6);
    }, 1.1);
    return;
  }
  if (slot.startsWith('thigh')) {
    // 贴身的作战裤，外侧一道霓虹缝线
    shadedSeg(p, len, w + 2.5, w - 0.5, pal.pants);
    neonLine(p, () => {
      ctx.moveTo(4, w / 2 - 1.2);
      ctx.lineTo(len - 4, w / 2 - 2.6);
    }, 1);
    return;
  }
  if (slot.startsWith('shin')) {
    // 小腿上半截是裤腿，下半截是长靴的靴筒
    shadedSeg(p, len, w, w - 1.5, pal.pants);
    ctx.save();
    ctx.translate(len * 0.34, 0);
    shadedSeg(p, len * 0.66, w + 1, w - 0.5, pal.shoe);
    ctx.restore();
    ctx.strokeStyle = p.tint(pal.metal);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(len * 0.36, -w / 2 - 0.5);
    ctx.lineTo(len * 0.36, w / 2 + 0.5);
    ctx.stroke();
    return;
  }
  // 脖子
  shadedSeg(p, len, w, w, pal.skin);
  ctx.fillStyle = p.tint(pal.belt);
  ctx.fillRect(0.5, -w / 2 + 0.8, 3, w - 1.6);
}

function hand(p: Pen, len: number, r: number): void {
  const { ctx, pal } = p;
  const x = len * 0.5;
  ctx.beginPath();
  ctx.arc(x, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = p.tint(pal.skin);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = p.tint(pal.glove);
  ctx.fillRect(x - r - 1, -r - 1, r * 1.3, r * 2 + 2);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, 0, r, 0, Math.PI * 2);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
}

function foot(p: Pen, len: number, height: number): void {
  const { ctx, pal } = p;
  // 长靴的脚面：比标准体型的战靴秀气，鞋头尖一点，带一点跟
  ctx.beginPath();
  ctx.moveTo(-3.5, -height / 2 - 1);
  ctx.lineTo(len - 2, -height / 2 - 1);
  ctx.quadraticCurveTo(len + 2.5, -height / 2 + 1, len + 1, height / 2 - 2.5);
  ctx.lineTo(4, height / 2);
  ctx.lineTo(-3.5, height / 2);
  ctx.closePath();
  ctx.fillStyle = p.tint(pal.shoe);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // 鞋底和跟（局部 -y 是脚底那一侧）
  ctx.fillStyle = p.tint('#141216');
  ctx.fillRect(-3.5, -height / 2 - 1, len + 3, 2.6);
  ctx.fillRect(-3.5, -height / 2 - 2.6, 5, 2.2);
  neonDot(p, len * 0.3, height / 2 - 3, 1);
}

// ---------------------------------------------------------------- 躯干和胯

/** 侧面：胸口在 +y，背在 -y；x 从腰（0）到肩（len）。腰细、肩窄、胸前一道弧 */
function torsoShape(p: Pen, len: number): void {
  const { ctx } = p;
  ctx.beginPath();
  ctx.moveTo(-3, -10);
  ctx.quadraticCurveTo(len * 0.45, -12.5, len - 5, -13.5);
  ctx.lineTo(len + 2, -8);
  ctx.lineTo(len + 2, 7);
  ctx.quadraticCurveTo(len - 4, 17, len - 13, 16);
  ctx.quadraticCurveTo(len - 24, 13.5, len * 0.3, 10);
  ctx.quadraticCurveTo(4, 10, -3, 11.5);
  ctx.closePath();
}

function torso(p: Pen, len: number): void {
  const { ctx, pal } = p;
  torsoShape(p, len);
  ctx.fillStyle = p.tint(pal.gi);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // 背光的后背压暗；领口露出一点皮肤
  ctx.fillStyle = 'rgba(0,0,0,0.26)';
  ctx.fillRect(-6, -16, len + 12, 9);
  ctx.fillStyle = p.tint(pal.skin);
  ctx.beginPath();
  ctx.moveTo(len + 3, -2);
  ctx.lineTo(len - 6, 4);
  ctx.lineTo(len + 3, 9);
  ctx.closePath();
  ctx.fill();
  // 腰封
  ctx.fillStyle = p.tint(pal.belt);
  ctx.fillRect(-4, -14, 9, 30);
  ctx.restore();
  torsoShape(p, len);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // 沿着身前的霓虹缝线 + 锁骨下的一颗小能源核
  neonLine(p, () => {
    ctx.moveTo(len - 9, 12.5);
    ctx.quadraticCurveTo(len * 0.45, 9.5, 7, 7.5);
  }, 1.2);
  neonDot(p, len - 7, 6.5, 1.7);
}

/** 斜前方 / 背面：左右对称一些，比侧面宽一点 */
function torsoQuarterShape(p: Pen, len: number): void {
  const { ctx } = p;
  ctx.beginPath();
  ctx.moveTo(-3, -11);
  ctx.quadraticCurveTo(len * 0.4, -10, len - 13, -15);
  ctx.quadraticCurveTo(len - 4, -16.5, len + 2, -9);
  ctx.lineTo(len + 2, 9);
  ctx.quadraticCurveTo(len - 4, 16.5, len - 13, 15);
  ctx.quadraticCurveTo(len * 0.4, 10, -3, 11);
  ctx.closePath();
}

function torsoQuarter(p: Pen, len: number, back: boolean): void {
  const { ctx, pal } = p;
  torsoQuarterShape(p, len);
  ctx.fillStyle = p.tint(pal.gi);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.24)';
  ctx.fillRect(-6, -18, len + 12, back ? 11 : 8);
  if (!back) {
    // 领口
    ctx.fillStyle = p.tint(pal.skin);
    ctx.beginPath();
    ctx.moveTo(len + 3, -6);
    ctx.lineTo(len - 7, 1.5);
    ctx.lineTo(len + 3, 9);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = p.tint(pal.belt);
  ctx.fillRect(-4, -15, 9, 30);
  ctx.restore();
  torsoQuarterShape(p, len);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  if (back) {
    // 后背：一道脊线，肩胛之间一个接口灯
    ctx.strokeStyle = 'rgba(11,10,16,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(len - 2, 0);
    ctx.stroke();
    neonDot(p, len - 9, 0, 1.4);
    return;
  }
  // 胸前的轮廓线和正中的霓虹拉链
  ctx.strokeStyle = 'rgba(11,10,16,0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(len - 20, -9);
  ctx.quadraticCurveTo(len - 12, -3, len - 20, 1.5);
  ctx.quadraticCurveTo(len - 12, 6.5, len - 20, 11);
  ctx.stroke();
  neonLine(p, () => {
    ctx.moveTo(len - 8, 1.5);
    ctx.lineTo(7, 1.2);
  }, 1.2);
  neonDot(p, len - 7, 1.5, 1.7);
}

function hips(p: Pen): void {
  const { ctx, pal } = p;
  // 圆一些的胯：一个扁圆，上面一条细腰带
  ctx.beginPath();
  ctx.ellipse(0, 1, 16.5, 10, 0, 0, Math.PI * 2);
  ctx.fillStyle = p.tint(pal.pants);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = p.tint(pal.belt);
  ctx.fillRect(-15, -8.5, 30, 4.5);
  ctx.fillStyle = p.tint(pal.metal);
  ctx.fillRect(9, -9.2, 5, 6);
  neonDot(p, 11.5, -6.2, 1);
}

// ---------------------------------------------------------------- 头

/**
 * 头的局部坐标：+x 是头顶，+y 是脸朝的方向，-x 是下巴，-y 是后脑。
 * side = 侧脸；quarter = 斜前方（两只眼都看得到）；back = 后脑勺
 */
function head(p: Pen, len: number, r: number, noHair: boolean, body: BodyShape, mode: 'side' | 'quarter' | 'back'): void {
  const { ctx, pal } = p;
  const cx = len * 0.5;
  const hairColor = p.tint(pal.hair);
  const fillHair = (): void => {
    ctx.fillStyle = hairColor;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  // 头后面的头发（先画，被头挡住一部分）
  if (!noHair) {
    if (body.hair === 'ponytail') {
      // 高马尾：从后脑偏上扎起，甩到身后往下垂。背面看在正中间
      const [tx, ty] = mode === 'back' ? [cx + 8, 0] : at(cx, -62, r + 1);
      const sway = mode === 'back' ? 0 : -1;
      ctx.beginPath();
      ctx.moveTo(tx + 3, ty + (mode === 'back' ? -4 : -2));
      ctx.quadraticCurveTo(tx - 6, ty + sway * 20 - (mode === 'back' ? 9 : 0), tx - 40, ty + sway * 12 - (mode === 'back' ? 3 : 0));
      ctx.lineTo(tx - 43, ty + sway * 3 + (mode === 'back' ? 2 : 0));
      ctx.quadraticCurveTo(tx - 12, ty + sway * 8 + (mode === 'back' ? 8 : 0), tx - 2, ty + (mode === 'back' ? 4 : 5));
      ctx.closePath();
      fillHair();
    } else {
      // 短发：后脑一片，垂到下巴的高度
      ctx.beginPath();
      ctx.ellipse(cx - 3, mode === 'back' ? 0 : -3.5, r + 4.5, r + (mode === 'back' ? 3 : 1.5), 0, 0, Math.PI * 2);
      fillHair();
    }
  }

  // 脸：比标准体型的头小一圈、下巴收一点
  ctx.beginPath();
  ctx.ellipse(cx, 0, r + 1, r - 0.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = p.tint(pal.skin);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  if (mode === 'back') {
    if (!noHair) {
      // 后脑勺整个是头发
      ctx.beginPath();
      ctx.ellipse(cx + 0.5, 0, r + 2, r + 1, 0, 0, Math.PI * 2);
      fillHair();
      // 扎马尾的发绳
      if (body.hair === 'ponytail') neonDot(p, cx + 8, 0, 1.6);
    }
    return;
  }

  // 五官
  const eye = (t: number, rad: number, size: number): void => {
    const [ex, ey] = at(cx, t, rad);
    ctx.beginPath();
    ctx.ellipse(ex, ey, size * 0.8, size * 1.35, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#17131c';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + size * 0.35, ey + size * 0.35, size * 0.38, 0, Math.PI * 2);
    ctx.fill();
    // 眼线往后上方挑一点
    ctx.strokeStyle = '#17131c';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(ex + size * 1.1, ey - size * 1.2);
    ctx.lineTo(ex + size * 1.7, ey - size * 2.4);
    ctx.stroke();
  };
  if (mode === 'side') {
    eye(74, r - 5.2, 1.9);
  } else {
    eye(58, r - 5, 1.9);
    eye(100, r - 4.6, 1.6);
  }
  // 眼角下面的植入灯（这个世界的人多少都带点义体）
  const [lx, ly] = at(cx, mode === 'side' ? 100 : 78, r - 3.4);
  neonLine(p, () => {
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx - 3.4, ly - 0.6);
  }, 1);
  // 嘴
  const [mx, my] = at(cx, mode === 'side' ? 128 : 122, r - 2.6);
  ctx.strokeStyle = 'rgba(120,40,50,0.8)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(mx, my);
  ctx.lineTo(mx + 0.6, my - 2.6);
  ctx.stroke();

  if (noHair) return;
  // 头顶和后脑的头发：发际线从额头斜着划到后颈，线后面整片都是头发
  const from = mode === 'side' ? 50 : 40;
  ctx.beginPath();
  ctx.arc(cx, 0, r + 2.4, from * RAD, -152 * RAD, true);
  ctx.quadraticCurveTo(cx - 1, mode === 'side' ? 1 : 4, ...at(cx, from, r + 2.4));
  ctx.closePath();
  fillHair();
  // 刘海：两三撮从发际线搭到额头上；斜着看多一撮、铺得更开
  ctx.lineWidth = 1.4;
  for (const t of mode === 'side' ? [34, 52] : [26, 46, 68]) {
    ctx.beginPath();
    ctx.moveTo(...at(cx, t - 12, r + 1.5));
    ctx.quadraticCurveTo(...at(cx, t + 2, r + 2.5), ...at(cx, t + 14, r - 6.5));
    ctx.quadraticCurveTo(...at(cx, t + 2, r - 3), ...at(cx, t - 12, r - 4));
    ctx.closePath();
    ctx.fillStyle = hairColor;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.stroke();
  }
  // 耳边的发绳 / 耳钉
  neonDot(p, ...at(cx, mode === 'side' ? -40 : -30, body.hair === 'ponytail' ? r + 1 : r - 6), 1.3);
}
