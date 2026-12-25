import type { EquipPart, EquipView, Mood, PartShape } from '../equipment/types';
import { defaultFace, drawFace, type Face } from './face';
import type { BodyShape } from '../data/bodies';
import { drawFemalePart } from './bodyFemale';
import { getClippedImage, getImage, getRimImage, getShadedImage, getWornImage, type ClipMask } from './images';
import type { WearMap } from './wear';
import { SLOTS, SLOTS_TURNED, projectSkeleton, yawView, type Attachment, type BoneView, type BoneWorld, type Paint, type SolvedSkeleton, type YawView } from './skeleton';

// 角色绘制（游戏与装备编辑器共用）：
// 先画所有 behind 装备，再按插槽顺序画「装备 under → 身体部件 → 装备 over」，最后画所有 front 装备。
// 身体风格：末世废土 + 义体改造。肢体是带明暗的锥形段；义体肢是金属外壳 + 关节盘 + 液压杆 + 霓虹灯条。
// 霓虹发光一律用「宽而透明的描边 + 细而亮的描边」叠出来，不用 ctx.filter / shadowBlur（每笔都模糊一遍，很卡）。

export const OUTLINE = '#0b0a10';
const RAD = Math.PI / 180;

export interface Palette extends Record<Paint, string> {
  /** 自定义的脸（render/face.ts）；没有 = 用体型原来的头 */
  face?: Face;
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
  /**
   * 转身角度（度，姿势里的 yaw）：骨架按这个角度投影（肩胯左右分开、朝镜头的肢体缩短、转过去的翻面并对调前后层），
   * 偏离侧面较多时躯干、头和装备换成 45 度 / 背面的画法
   */
  yaw?: number;
  /** 体型的身体画法（data/bodies.ts），不写 = 标准体型 */
  body?: BodyShape;
  /** 表情：部件写了这个表情的图就换上（见 EquipPart.faces） */
  mood?: Mood;
  /**
   * 「风」：角色身上软的部件（EquipPart.sway）往哪边飘、飘多少。骨架自己的坐标系（+x 面朝的方向、+y 朝下），
   * 长度 1 左右算是跑起来那么大的风。渲染器按角色的移动算出来（带一点回弹），不给 = 不飘
   */
  wind?: readonly [number, number];
  /**
   * 属性色描边的亮度（0~1）：装备部件的轮廓外面泛一圈它主属性颜色的光（EquipPart.rim）。
   * 渲染器给：平时淡淡的一圈，出招打中的那几帧、能量攒满时亮起来。不给 / 0 = 不描
   */
  rim?: number;
  /** 翅膀扇动的角度（度，正 = 往后扇）：带 flap 的部件绕挂点转这么多。不给 = 不扇 */
  flap?: number;
  /** 现在是第几帧（60 帧 / 秒）：带动图的部件（EquipPart.frames）按它播。渲染器给模拟帧号，不给 = 停在第一帧 */
  tick?: number;
  /** 部位破坏：每个部位的装备坏到哪一步（render/wear.ts）。破损的换成有裂纹缺角的图，崩坏的缺一大块、不再发光。不给 = 都完好 */
  wear?: Partial<WearMap>;
  /**
   * 造型：哪个骨骼插槽（hand_R / hand_L / foot_R / foot_L）上的部件现在用哪个造型（EquipPart.shapes）。
   * 手由渲染器按动作给（render/shapes.ts）；脚不给就按脚踝的角度自己定（绷直了用 point）
   */
  shapes?: Partial<Record<string, PartShape>>;
}

/** 脚相对小腿从平踩（垂直）往绷直转了这么多度以上，就算绷直 */
const FOOT_POINT_DEG = 38;

/** 这只脚是不是绷直了：脚和小腿的夹角离「垂直」够远 */
export function footPointed(sk: SolvedSkeleton, side: 'R' | 'L'): boolean {
  const foot = sk[`foot_${side}`];
  const shin = sk[`shin_${side}`];
  if (!foot || !shin) return false;
  // 平踩时脚比小腿少 90 度；差值往 0 靠就是脚背在绷直
  const d = ((((foot.angle - shin.angle + 90) % 360) + 540) % 360) - 180;
  return d > FOOT_POINT_DEG;
}

/**
 * 脚踝能弯到哪儿（度，0 = 平踩、和小腿垂直，90 = 绷直、和小腿成一条线）。动作是按矢量的小短脚写的，
 * 有的会把脚往后折过小腿的延长线、或者脚尖勾得贴上小腿；画成写实的脚（位图素体）就像折断了。
 * 所以超出这个范围的部分只转 ANKLE_GIVE 那么多：弯得越狠收得越多，范围以内的一点不动。只管画，不进模拟。
 */
const ANKLE_MIN = -28;
const ANKLE_MAX = 80;
const ANKLE_GIVE = 0.15;

/** 脚相对小腿该画成多少度（输入、输出都是上面那个量） */
export function ankleEase(d: number): number {
  if (d > ANKLE_MAX) return ANKLE_MAX + (d - ANKLE_MAX) * ANKLE_GIVE;
  if (d < ANKLE_MIN) return ANKLE_MIN + (d - ANKLE_MIN) * ANKLE_GIVE;
  return d;
}

/** 穿着位图躯体的脚：把弯过头的脚踝收回来（返回新的骨架，原来的不动；没有要收的就原样返回） */
function easeAnkles(sk: SolvedSkeleton, equip: EquipView | null): SolvedSkeleton {
  let out = sk;
  for (const side of ['R', 'L'] as const) {
    const foot = sk[`foot_${side}`];
    const shin = sk[`shin_${side}`];
    if (!foot || !shin || !equip?.[`foot_${side}`]?.body.some((p) => p.scale < 1)) continue;
    const d = ((((foot.angle - shin.angle + 90) % 360) + 540) % 360) - 180;
    const e = ankleEase(d);
    if (e === d) continue;
    if (out === sk) out = { ...sk };
    out[`foot_${side}`] = { ...foot, angle: foot.angle + e - d };
  }
  return out;
}

/** 女性体型原来的脸（高马尾 / 短发） */
const FEMALE_FACES = { ponytail: defaultFace(true, 'ponytail'), bob: defaultFace(true, 'bob') };

/** 描边有多宽（游戏里的像素；装备图自己有缩放时按缩放换算回图片像素） */
export const RIM_WIDTH = 1.3;

/** 调用前 ctx 原点应位于骨盆、已按朝向镜像 */
export function drawRig(
  ctx: CanvasRenderingContext2D,
  sk: SolvedSkeleton,
  pal: Palette,
  equip: EquipView | null,
  opts: RigOptions = {},
): void {
  const view = yawView(opts.yaw);
  sk = easeAnkles(sk, equip);
  const bones = projectSkeleton(sk, view);
  // 转过身：左右肢体对调前后层，装备的 behind / front 层也对调
  const turned = view.turned;
  const slots = turned ? SLOTS_TURNED : SLOTS;
  // 头发：戴着罩住整个头的头盔时，角色自带的头发和发型部位的部件都不画；穿了发型就不画自带的头发
  const head = equip?.head;
  const headParts = head ? ALL_LAYERS.flatMap((l) => head[l]) : [];
  const helmet = headParts.some((p) => p.hidesHair && !p.hair);
  const noHair = helmet || headParts.some((p) => p.hair);
  const shapes: Partial<Record<string, PartShape>> = {
    ...(footPointed(sk, 'R') ? { foot_R: 'point' as const } : {}),
    ...(footPointed(sk, 'L') ? { foot_L: 'point' as const } : {}),
    ...opts.shapes,
  };
  // 跟着大腿摆的部件（裙片、腰带）：先记下来，画完靠镜头那条腿再画
  const late: (() => void)[] = [];
  const lateAfter = SLOTS.findIndex((s) => s.name === 'foot_R');
  const thighs = [bones.thigh_R.angle, bones.thigh_L.angle];
  const part = (b: BoneWorld | BoneView, p: EquipPart, far: boolean, fit: GearFit, at: string, deferred = false, covers?: EquipPart[]) => {
    if (p.hair && helmet) return;
    if (p.follow && at === 'pelvis' && !deferred && (p.layer === 'body' || p.layer === 'over' || p.layer === 'under')) {
      late.push(() => part(b, p, far, fit, at, true));
      return;
    }
    const swing = p.follow && at === 'pelvis' ? followAngle(p.follow, thighs, turned) : 0;
    const stage = p.gear && opts.wear ? (opts.wear[p.gear as keyof WearMap] ?? 0) : 0;
    drawPart(ctx, b, p, far, opts.thrust, view.quarter, fit, opts.mood, opts.wind, opts.rim, opts.tick, stage, opts.flap, p.shapes ? shapes[at] : undefined, swing, covers);
  };
  const whole = (layer: 'behind' | 'front') => {
    if (!equip) return;
    for (const slot of slots) for (const p of equip[slot.name]?.[layer] ?? []) part(bones[slot.bone], p, slot.far, gearFit(slot.name, opts.body), slot.name);
  };
  whole(turned ? 'front' : 'behind');
  // 外观给了躯干的图时，脖子也不用代码画了（躯干 / 头的图自己带着脖子）
  const skinTorso = !!equip?.torso?.body.length;
  for (let si = 0; si < slots.length; si++) {
    const slot = slots[si];
    const b = bones[slot.bone];
    const eq = equip?.[slot.name];
    const slim = gearFit(slot.name, opts.body);
    if (eq) for (const p of eq.under) part(b, p, slot.far, slim, slot.name);
    // 外观（图层 body）：这一段身体画图，不用代码画
    if (eq?.body.length) {
      // 带轮廓图的衣服：这一段躯体裁到轮廓以内，不从衣服边上胖出来
      // 脚：穿了鞋就整只裁到鞋的轮廓以内（鞋自己的图当轮廓）——躯体的脚按光脚画，比鞋长，不裁脚趾会从鞋头伸出来
      const shod = slot.name.startsWith('foot_');
      const covers = [...eq.under, ...eq.over].filter((p) => p.cover || shod);
      for (const p of eq.body) part(b, p, slot.far, skinFit(slot.name, opts.body), slot.name, false, covers.length ? covers : undefined);
    }
    else if (slot.attachment && !opts.hideBody && !(slot.name === 'neck' && skinTorso)) drawAttachment(ctx, b, slot.name, slot.attachment, pal, slot.far, noHair, view, opts.body, opts.mood);
    if (eq) for (const p of eq.over) part(b, p, slot.far, slim, slot.name);
    if (si === lateAfter) for (const draw of late.splice(0)) draw();
  }
  for (const draw of late) draw();
  whole(turned ? 'behind' : 'front');
  if (opts.highlight) {
    const slot = SLOTS.find((s) => s.name === opts.highlight);
    if (slot) drawBoneHighlight(ctx, bones[slot.bone]);
  }
}

const ALL_LAYERS = ['behind', 'under', 'body', 'over', 'front'] as const;

/**
 * 躯体、脸（身体本身的图）怎么贴合体型：和装备一样——跟着体型收细（女性体型四肢细、收腰）、跟着体格变宽。
 * 图都按标准身材画，所以同一套躯体配哪种体型都对得上，穿在上面的装备也总是一样粗
 */
export function skinFit(slot: string, body?: BodyShape): GearFit {
  return gearFit(slot, body);
}

/**
 * 细的体型穿装备也要跟着细：装备图在垂直于骨骼的方向按这个倍率压窄（长度不变，关节还是对得上）。
 * 四肢跟着体型的 limb 走，手脚只收一半（不然拳套、靴子显得太小），躯干和胯按女性身体的宽度收，头不变（头一样大）
 */
export function gearSlim(slot: string, body?: BodyShape): number {
  if (!body || (body.limb === 1 && !body.female)) return 1;
  if (/^(upper_arm|forearm|thigh|shin)_/.test(slot)) return body.limb;
  if (/^(hand|foot)_/.test(slot)) return (1 + body.limb) / 2;
  if (!body.female) return 1;
  if (slot === 'torso') return 0.78;
  if (slot === 'pelvis') return 0.9;
  if (slot === 'back') return 0.9;
  return 1;
}

/** 装备图怎么贴合体型：across = 垂直于骨骼方向的倍率，along = 沿骨骼方向的；waist = 躯干，按高度收出腰线（见 waistScale） */
export interface GearFit {
  along: number;
  across: number;
  waist?: boolean;
  /** 收腰时另外乘的胖瘦倍率 */
  girth?: number;
}

const NO_FIT: GearFit = { along: 1, across: 1 };

/**
 * 体格的胖瘦落到每个部位上是多少倍（垂直骨骼方向）：四肢、躯干、胯跟着走，手脚和后背只走一半，头和脖子不变。
 * 身体和装备用同一个倍率，所以穿什么都一起变宽
 */
export function girthOf(slot: string, body?: BodyShape): number {
  const g = body?.girth ?? 1;
  if (g === 1) return 1;
  if (/^(upper_arm|forearm|thigh|shin)_/.test(slot) || slot === 'torso' || slot === 'pelvis') return g;
  if (/^(hand|foot)_/.test(slot) || slot === 'back') return (1 + g) / 2;
  return 1;
}

export function gearFit(slot: string, body?: BodyShape): GearFit {
  const g = girthOf(slot, body);
  const k = gearSlim(slot, body) * g;
  if (k === 1) return NO_FIT;
  // 胯这根骨骼是横着的（长度 0、朝前），宽度在「沿骨骼」方向
  if (slot === 'pelvis') return { along: k, across: 1 };
  // 收腰只给女性体型的躯干用（waistScale 是按她的身体配的），胖瘦在收腰的基础上再乘
  if (slot === 'torso' && body?.female) return { along: 1, across: k, waist: true, girth: g };
  return { along: 1, across: k, waist: false };
}

/**
 * 女性体型的躯干装备：不是整件等比收窄，而是腰最细、往上到胸口放宽一点、往下到下摆又放开（盖住胯）。
 * d = 离腰（挂点）的距离，往肩膀为正，像素
 */
function waistScale(d: number): number {
  if (d < 0) return 0.72 + Math.min(1, -d / 10) * 0.18;
  return 0.72 + Math.min(1, d / 34) * 0.1;
}

/**
 * quarter：角色斜对着镜头，有 45 度图的部件改用 45 度图（还没加载完就先用侧面图）。fit：见 gearFit。
 * mood：部件有这个表情的图就用它（侧面和 45 度都用这一张；还没加载完先用平时的图）。
 * rim：属性色描边的亮度（部件带 rim 颜色时，先在图的下面画一圈描边；远侧的肢体暗一半）。
 * tick：第几帧，带动图的部件按它选播到哪一张。
 * wear：这个部件坏到哪一步（1 破损、2 崩坏）：有自己的破损图 / 崩坏图就用，没有就用游戏啃出来的；崩坏的不描边。
 * flap：扇动角度（度），带 flap 的部件（翅膀）绕挂点转。
 * shape：造型，部件有这个造型的图就把它当平时的图用（还没加载完先用平时的图）。
 * 远侧的肢体（far）有内侧图就用内侧图（EquipPart.imageIn）
 */
export function drawPart(ctx: CanvasRenderingContext2D, b: BoneWorld | BoneView, p: EquipPart, far: boolean, thrust = 0, quarter = false, fit: GearFit = NO_FIT, mood?: Mood, wind?: readonly [number, number], rim = 0, tick = 0, wear: 0 | 1 | 2 = 0, flap = 0, shape?: PartShape, swing = 0, covers?: readonly EquipPart[]): void {
  // 造型图都提前加载；换造型就是把那一组图当成平时的图
  if (p.shapes) {
    for (const s of Object.values(p.shapes)) {
      getImage(s.image);
      if (s.image45) getImage(s.image45);
    }
    const s = shape ? p.shapes[shape] : undefined;
    if (s && getImage(s.image)) p = { ...p, image: s.image, image45: s.image45 ?? s.image, imageIn: s.imageIn, image45In: s.image45In };
  }
  // 内侧图：提前加载；远侧的肢体露出来的是内侧
  if (p.imageIn) {
    const inQ = p.image45In ?? p.imageIn;
    const ready = !!getImage(p.imageIn) && !!getImage(inQ);
    if (far && ready) p = { ...p, image: p.imageIn, image45: inQ };
  }
  // 有 45 度图就提前开始加载，转身那一刻才不会缺图
  const q = p.image45 ? getImage(p.image45) : null;
  // 表情图也都提前加载，换表情那一刻才不会闪一下
  let face: string | undefined;
  if (p.faces) {
    for (const url of Object.values(p.faces)) getImage(url);
    const want = mood ? p.faces[mood] : undefined;
    if (want && getImage(want)) face = want;
  }
  // 表情的 45 度图：斜对镜头、这个表情有 45 度版时用它
  let face45: string | undefined;
  if (p.faces45) {
    for (const url of Object.values(p.faces45)) getImage(url);
    const want = mood ? p.faces45[mood] : undefined;
    if (face && want && getImage(want)) face45 = want;
  }
  const use45 = quarter && (face ? !!face45 : !!q);
  if (face && use45) face = face45;
  // 动图：所有帧提前加载；侧面（或者没有 45 度图）时按时间轮着播，哪一帧还没加载完就先用第一张
  let anim: string | undefined;
  if (p.frames?.length) {
    for (const url of p.frames) getImage(url);
    const i = frameAt(tick, p.frames.length + 1, p.fps);
    if (!face && !use45 && i > 0 && getImage(p.frames[i - 1])) anim = p.frames[i - 1];
  }
  // 自己画的破损图 / 崩坏图：提前加载；坏了就用它（只有崩坏图没有破损图时，破损阶段用游戏啃出来的）
  if (p.damaged) getImage(p.damaged);
  if (p.broken) getImage(p.broken);
  const own = wear === 2 ? (p.broken ?? p.damaged) : wear === 1 ? p.damaged : undefined;
  const ownOk = own && getImage(own) ? own : undefined;
  const image = ownOk ?? face ?? anim ?? (use45 ? p.image45! : p.image);
  const pivot = use45 && !ownOk ? (p.pivot45 ?? p.pivot) : p.pivot;
  const img = ownOk || face || anim ? getImage(image) : use45 ? q : getImage(p.image);
  if (!img) return;
  // 没有自己的破损图：在当前这张图上啃出裂纹缺口（远侧的顺便压暗）
  // 被衣服盖着的躯体：裁到衣服轮廓以内（轮廓图还没加载完先画没裁的）
  const cut = covers && !wear ? getClippedImage(image, covers.map((c) => clipMask(p, pivot, c)), far ? FAR_SHADE : 1) : null;
  const src: (CanvasImageSource & { width: number }) | null = cut ?? (wear && !ownOk ? getWornImage(image, wear, far ? FAR_SHADE : 1) : far ? getShadedImage(image, FAR_SHADE) : img);
  if (!src) return;
  ctx.save();
  ctx.translate(b.x, b.y);
  // 跟着大腿摆：绕骨骼的起点（胯关节）在屏幕上转
  if (swing) ctx.rotate(swing * RAD);
  ctx.rotate(b.angle * RAD);
  // 鞋朝镜头转过来：不整只压扁，分层缩（见 footTaper）。记下骨骼坐标系，画的时候一层层来
  const taper = 'along' in b && b.along < 1 && /^foot_/.test(p.slot) && typeof ctx.getTransform === 'function' && typeof DOMMatrix !== 'undefined';
  if (taper) ctx.scale(1, (b as BoneView).lateral);
  const boneM = taper ? ctx.getTransform() : null;
  if (!taper && 'along' in b && (b.along !== 1 || b.lateral !== 1)) ctx.scale(b.along, b.lateral);
  // 竖着画的躯干图（旋转 ±90°）按行收腰；别的摆法就整件等比收
  const waist = !!fit.waist && Math.abs(Math.abs(p.rotation) - 90) < 1;
  if (!waist && fit !== NO_FIT) ctx.scale(fit.along, fit.across);
  ctx.translate(p.offset[0], p.offset[1]);
  // 扇翅膀：在骨头的坐标系里绕挂点转（正 = 往后，骨头坐标 +x 朝前）
  if (flap && p.flap) ctx.rotate(-flap * p.flap * RAD);
  ctx.rotate(p.rotation * RAD);
  ctx.scale(p.scale, p.scale);
  // 火焰在装备后面（先画），从喷口沿图片的 +y（背包朝下）喷出
  if (thrust > 0 && p.thrusters) {
    for (const [tx, ty] of p.thrusters) {
      if (!p.thrustDir) {
        drawFlame(ctx, tx - pivot[0], ty - pivot[1], thrust, far);
        continue;
      }
      // 喷口朝别的方向（腿上的）：转过去再画
      ctx.save();
      ctx.translate(tx - pivot[0], ty - pivot[1]);
      ctx.rotate(p.thrustDir * RAD);
      drawFlame(ctx, 0, 0, thrust, far);
      ctx.restore();
    }
  }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // 飘动：算出这张图在骨架坐标系里往哪边垂，风把它往自己的方向吹弯
  let bend: number | null = null;
  if (!waist && p.sway && wind && (wind[0] || wind[1])) {
    const along = 'along' in b ? b.along : 1;
    const lateral = 'lateral' in b ? b.lateral : 1;
    bend = swayAngle(hangAxis(w, h, pivot), p.rotation, along * fit.along, lateral * fit.across, b.angle, wind, p.sway);
  }
  // 画一张和这个部件对齐的图：sw × sh 是它的大小（图片像素），pv 是它的挂点。描边图比原图四周多一圈，所以单独给
  const blit = (s: CanvasImageSource & { width: number }, sw: number, sh: number, pv: readonly [number, number]) => {
    if (boneM) {
      // 从骨骼坐标系到图片坐标系的那一段变换；每一层：回到骨骼坐标系 → 只留这一层 → 沿脚的方向缩 → 接着画图
      const rest = boneM.inverse().multiply(ctx.getTransform());
      const along = (b as BoneView).along;
      for (const [y0, y1] of FOOT_BANDS) {
        ctx.save();
        ctx.setTransform(boneM);
        ctx.beginPath();
        ctx.rect(-400, y0, 800, y1 - y0 + 0.2);
        ctx.clip();
        ctx.scale(footTaper((Math.max(y0, FOOT_TOP_Y) + Math.min(y1, FOOT_SOLE_Y)) / 2, along), 1);
        ctx.transform(rest.a, rest.b, rest.c, rest.d, rest.e, rest.f);
        ctx.drawImage(s, -pv[0], -pv[1], sw, sh);
        ctx.restore();
      }
    } else if (waist) {
      // 图上 y 小的是肩、挂点那一行是腰。每 2 行一条，各自绕挂点的 x 收窄；多画半个像素盖住接缝
      const up = p.rotation > 0 ? 1 : -1;
      const res = ('naturalWidth' in s ? (s as HTMLImageElement).naturalWidth : s.width) / sw;
      for (let y = 0; y < sh; y += 2) {
        const rows = Math.min(2, sh - y);
        const k = waistScale((pv[1] - (y + rows / 2)) * up * p.scale) * (fit.girth ?? 1);
        // 高清位图（scale < 1）每条往下多画约一个游戏像素（下一条会盖住它）：只多半个图片像素的话，条和条之间会透出一道道细缝。矢量图照旧
        const pad = p.scale < 1 ? Math.max(0, Math.min(sh - y - rows, Math.ceil(1 / p.scale))) : 0;
        ctx.drawImage(s, 0, y * res, sw * res, (rows + pad) * res, -pv[0] * k, y - pv[1], sw * k, rows + pad + (pad ? 0 : 0.5));
      }
    } else if (bend !== null) drawBent(ctx, s, sw, sh, pv, bend);
    else ctx.drawImage(s, -pv[0], -pv[1], sw, sh);
  };
  // 崩坏的装备不再发光；破损的暗一些
  if (rim > 0 && p.rim && wear < 2 && !cut) {
    if (wear) rim *= 0.6;
    const r = getRimImage(image, p.rim, RIM_WIDTH / (p.scale || 1));
    if (r) {
      const a = ctx.globalAlpha;
      ctx.globalAlpha = a * Math.min(1, rim) * (far ? 0.5 : 1);
      blit(r.canvas, w + r.pad * 2, h + r.pad * 2, [pivot[0] + r.pad, pivot[1] + r.pad]);
      ctx.globalAlpha = a;
    }
  }
  blit(src, w, h, pivot);
  ctx.restore();
}

/**
 * 衣服 c 的轮廓图（没有轮廓图的用它自己的图，整段都裁）摆到躯体图 p 上的变换。两张图挂在同一根骨头上：骨头坐标 = 偏移 + 旋转 × 缩放 ×（像素 − 挂点），
 * 所以从轮廓图的像素到躯体图的像素是固定的，和姿势无关
 */
export function clipMask(p: EquipPart, pivot: readonly [number, number], c: EquipPart): ClipMask {
  const rb = -p.rotation * RAD;
  const rm = c.rotation * RAD;
  const kb = 1 / (p.scale || 1);
  const m = [kb * Math.cos(rb), kb * Math.sin(rb), -kb * Math.sin(rb), kb * Math.cos(rb), pivot[0], pivot[1]];
  const mul = (a: number, b: number, cc: number, d: number, e: number, f: number) => {
    const [A, B, C, D, E, F] = m;
    m[0] = A * a + C * b; m[1] = B * a + D * b; m[2] = A * cc + C * d; m[3] = B * cc + D * d; m[4] = A * e + C * f + E; m[5] = B * e + D * f + F;
  };
  mul(1, 0, 0, 1, c.offset[0] - p.offset[0], c.offset[1] - p.offset[1]);
  mul(Math.cos(rm) * c.scale, Math.sin(rm) * c.scale, -Math.sin(rm) * c.scale, Math.cos(rm) * c.scale, 0, 0);
  mul(1, 0, 0, 1, -c.pivot[0], -c.pivot[1]);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { image: c.cover ?? c.image, m: [r(m[0]), r(m[1]), r(m[2]), r(m[3]), r(m[4]), r(m[5])], rows: Math.abs(Math.abs(p.rotation) - 90) < 45, all: !!c.coverAll || !c.cover };
}

/**
 * 鞋朝镜头转过来时不能整只一起压扁（会成一根细条）：鞋筒套在脚踝上，是个圆筒，从哪边看都一样宽；
 * 变短的是往前伸的鞋底和鞋头。所以按高度分层：脚踝以上不缩，越往鞋底缩得越多，鞋底最短缩到 FOOT_SOLE_MIN（一只鞋正面的宽度）。
 * y 是骨骼坐标里垂直于脚的方向（负 = 往小腿那边），along 是这根骨骼整体该缩多少。
 */
const FOOT_TOP_Y = -5;
const FOOT_SOLE_Y = 5;
const FOOT_SOLE_MIN = 0.45;
export function footTaper(y: number, along: number): number {
  if (along >= 1) return along;
  const sole = Math.max(along, FOOT_SOLE_MIN);
  const t = Math.min(1, Math.max(0, (y - FOOT_TOP_Y) / (FOOT_SOLE_Y - FOOT_TOP_Y)));
  return 1 + (sole - 1) * t;
}
/** 分层画的每一层：[y0, y1]，上下两头各一大块，中间半个单位一层 */
const FOOT_BANDS: readonly (readonly [number, number])[] = [[-400, FOOT_TOP_Y], ...Array.from({ length: (FOOT_SOLE_Y - FOOT_TOP_Y) * 2 }, (_, i) => [FOOT_TOP_Y + i / 2, FOOT_TOP_Y + (i + 1) / 2] as const), [FOOT_SOLE_Y, 400]];

/** 动图不写 fps 时每秒几帧 */
export const DEFAULT_FPS = 8;

/** 动图现在播到第几张（0 = image 本身）：count 张轮着来，每秒 fps 张，tick 是 60 帧 / 秒的帧号 */
export function frameAt(tick: number, count: number, fps: number = DEFAULT_FPS): number {
  if (count <= 1) return 0;
  const rate = Math.max(1, Math.min(30, fps || DEFAULT_FPS));
  return Math.floor((Math.max(0, tick) * rate) / 60) % count;
}

/** 一张图从挂点往哪边伸得最远：0 左、1 右、2 上、3 下（图片坐标）。软的部件就沿这个方向垂着 */
export function hangAxis(w: number, h: number, pivot: readonly [number, number]): 0 | 1 | 2 | 3 {
  const ext = [pivot[0], w - pivot[0], pivot[1], h - pivot[1]];
  return ext.indexOf(Math.max(...ext)) as 0 | 1 | 2 | 3;
}

const AXIS_DIR: readonly (readonly [number, number])[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
/** 最多弯多少度（sway = 1 时） */
const SWAY_MAX = 62;

/**
 * 软的部件该弯多少度（图片自己的坐标系里的角度，正 = 画布的顺时针）。
 * 先把「垂的方向」换到骨架坐标系（过部件的旋转、骨骼的缩放 / 翻面、骨骼的角度），再看风从哪边吹：
 * 垂的方向和风的叉积越大弯得越多；垂的方向已经顺着风就不弯。骨骼翻了面（转身）时本地的转向要反过来
 */
export function swayAngle(axis: 0 | 1 | 2 | 3, partRot: number, sx: number, sy: number, boneAngle: number, wind: readonly [number, number], sway: number): number {
  const [ux, uy] = AXIS_DIR[axis];
  const r1 = partRot * RAD;
  const x1 = (ux * Math.cos(r1) - uy * Math.sin(r1)) * sx;
  const y1 = (ux * Math.sin(r1) + uy * Math.cos(r1)) * sy;
  const r2 = boneAngle * RAD;
  const dx = x1 * Math.cos(r2) - y1 * Math.sin(r2);
  const dy = x1 * Math.sin(r2) + y1 * Math.cos(r2);
  const len = Math.hypot(dx, dy) || 1;
  const cross = (dx * wind[1] - dy * wind[0]) / len;
  const max = SWAY_MAX * Math.min(1, Math.max(0, sway));
  const world = Math.max(-max, Math.min(max, cross * max));
  return sx * sy < 0 ? -world : world;
}

/**
 * 跟着大腿摆的部件（EquipPart.follow）该绕胯关节转多少度（画布的角度，正 = 顺时针）。
 * thighs = 两条大腿在屏幕上的角度（朝下是 90）。前片跟往屏幕前方抬得最高的那条，后片跟往后摆得最远的那条；
 * 转过身（turned）以后「前」在屏幕的另一边
 */
export function followAngle(follow: { side: 'front' | 'back'; k: number }, thighs: readonly number[], turned = false): number {
  // 每条大腿偏离朝下多少：正 = 往屏幕右边（没转身时的前方）抬
  const dev = thighs.map((a) => {
    const d = (((90 - a) % 360) + 540) % 360 - 180;
    return d;
  });
  const right = (follow.side === 'front') !== turned;
  const d = right ? Math.max(0, ...dev) : Math.min(0, ...dev);
  return -d * Math.max(0, Math.min(1, follow.k));
}

/** 每条最多比前一条多转几度：条越多，弯得越顺、条与条之间张开的口子越小 */
const BEND_STEP_DEG = 3;
const BEND_MAX_STRIPS = 24;

/** 一张图弯 deg 度要切成几条 */
export function bendStrips(deg: number): number {
  return Math.max(6, Math.min(BEND_MAX_STRIPS, Math.ceil(Math.abs(deg) / BEND_STEP_DEG)));
}

/**
 * 相邻两条差 stepDeg 度时，后一条要往回多画多少才能盖住张开的口子：
 * 两条绕同一个点转开，离这个点越远口子越宽（宽的图——披风、大片的头发——最明显），最宽处是 reach × tan(角度)
 */
export function bendOverlap(reach: number, stepDeg: number): number {
  return Math.abs(reach) * Math.tan(Math.min(45, Math.abs(stepDeg)) * RAD) + 0.6;
}

/**
 * 把一张图从挂点往外逐段弯过去（一共弯 deg 度）：靠挂点的两成不动，剩下的切成几条，每条比前一条多转一点。
 * 每条都往回多画一截（bendOverlap），盖住弯的外侧张开的楔形口子
 */
function drawBent(ctx: CanvasRenderingContext2D, src: CanvasImageSource & { width: number }, w: number, h: number, pivot: readonly [number, number], deg: number): void {
  const k = ('naturalWidth' in src ? (src as HTMLImageElement).naturalWidth : src.width) / w;
  const axis = hangAxis(w, h, pivot);
  const vertical = axis >= 2;
  const sign = axis % 2 === 1 ? 1 : -1;
  const origin = vertical ? pivot[1] : pivot[0];
  const size = vertical ? h : w;
  const len = [pivot[0], w - pivot[0], pivot[1], h - pivot[1]][axis];
  const N = bendStrips(deg);
  const start = len * 0.2;
  const step = (len - start) / N;
  const dr = (deg / N) * RAD;
  // 垂直于垂的方向上，图离挂点最远有多远（挂点可以在图外面）
  const reach = vertical ? Math.max(Math.abs(pivot[0]), Math.abs(w - pivot[0])) : Math.max(Math.abs(pivot[1]), Math.abs(h - pivot[1]));
  const back = bendOverlap(reach, deg / N);
  // a0..a1：沿垂的方向离挂点多远的那一条
  const slice = (a0: number, a1: number) => {
    const lo = Math.max(0, Math.min(origin + sign * a0, origin + sign * a1));
    const hi = Math.min(size, Math.max(origin + sign * a0, origin + sign * a1));
    if (hi <= lo) return;
    if (vertical) ctx.drawImage(src, 0, lo * k, w * k, (hi - lo) * k, 0, lo, w, hi - lo);
    else ctx.drawImage(src, lo * k, 0, (hi - lo) * k, h * k, lo, 0, hi - lo, h);
  };
  ctx.save();
  ctx.translate(-pivot[0], -pivot[1]);
  // 挂点另一侧的全部 + 靠挂点的两成：不动
  slice(-size, start + 0.5);
  for (let i = 0; i < N; i++) {
    const a = start + i * step;
    const cx = vertical ? pivot[0] : origin + sign * a;
    const cy = vertical ? origin + sign * a : pivot[1];
    ctx.translate(cx, cy);
    ctx.rotate(dr);
    ctx.translate(-cx, -cy);
    slice(Math.max(0, a - back), a + step);
  }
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
export interface Pen {
  ctx: CanvasRenderingContext2D;
  pal: Palette;
  tint(c: string): string;
  far: boolean;
  /** 表情（自定义的脸会跟着变） */
  mood?: Mood;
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
export function shadedSeg(p: Pen, len: number, w0: number, w1: number, color: string): void {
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
export function neonLine(p: Pen, draw: () => void, width = 2): void {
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

export function neonDot(p: Pen, x: number, y: number, r: number): void {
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

function drawAttachment(ctx: CanvasRenderingContext2D, b: BoneView, slot: string, a: Attachment, pal: Palette, far: boolean, noHair: boolean, view: YawView, body?: BodyShape, mood?: Mood): void {
  const p: Pen = { ctx, pal, far, mood, tint: (c: string) => (far ? shade(c, FAR_SHADE) : c) };
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle * RAD);
  // 肢体的长度已经按投影缩短了（b.length），这里只管垂直骨骼方向：翻面，以及有厚度的部位的宽度
  if (b.lateral !== 1 || (a.kind === 'hips' && b.along !== 1)) ctx.scale(a.kind === 'hips' ? b.along : 1, b.lateral);
  // 体格的胖瘦：身体各段在垂直骨骼方向变宽 / 变窄（胯是横着的骨骼，宽度在沿骨骼方向）
  const girth = girthOf(slot, body);
  if (girth !== 1) ctx.scale(a.kind === 'hips' ? girth : 1, a.kind === 'hips' ? 1 : girth);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const len = b.length;
  // 自定义了脸：头用 face.ts 的画法（女性体型的头小一圈）。女性体型没自定义时也走这里，用它原来那张脸的搭法
  const face = a.kind === 'head' ? (pal.face ?? (body?.female ? FEMALE_FACES[body.hair] : undefined)) : undefined;
  if (a.kind === 'head' && face) {
    drawFace(p, len, a.radius - (body?.female ? 1 : 0), noHair, view.quarter ? (view.back ? 'back' : 'quarter') : 'side', face, mood);
    ctx.restore();
    return;
  }
  // 女性体型：整套身体换一种画法
  if (body?.female) {
    drawFemalePart(p, slot, a, len, view, noHair, body);
    ctx.restore();
    return;
  }

  switch (a.kind) {
    case 'limb':
      if (len > 0) drawLimb(p, slot, len, a.width, a.paint);
      break;
    case 'torso':
      if (view.quarter) drawTorsoQuarter(p, len, a.bottom, a.top, view.back);
      else drawTorso(p, len, a.bottom, a.top);
      break;
    case 'hips':
      drawHips(p, a.width, a.height);
      break;
    case 'head':
      if (view.quarter) drawHeadQuarter(p, len, a.radius, noHair, view.back);
      else drawHead(p, len, a.radius, noHair);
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

  drawMohawk(p, cx, r, noHair);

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

/** 莫西干：沿头顶一排尖刺（从后脑到前额）。戴全罩头盔时不画 */
function drawMohawk(p: Pen, cx: number, r: number, noHair: boolean): void {
  const { ctx, pal } = p;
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
}

// ---------------------------------------------------------------- 斜向 / 背面的画法（转身时用）

/**
 * 躯干的 45 度画法：比侧面宽一点（露出肩宽）。斜前方能看到敞开的夹克两片衣襟、中间的背心和胸口能源核；
 * back = 背朝镜头，只有夹克的后背和一道脊线
 */
function drawTorsoQuarter(p: Pen, len: number, bottom: number, top: number, back: boolean): void {
  const { ctx, pal } = p;
  const hb = bottom / 2 + 1;
  const ht = top / 2 + 1;
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(-4, -hb);
    ctx.lineTo(len - 4, -ht);
    ctx.lineTo(len + 3, -ht + 7);
    ctx.lineTo(len + 3, ht - 7);
    ctx.lineTo(len - 4, ht);
    ctx.lineTo(-4, hb);
    ctx.closePath();
  };
  shape();
  ctx.fillStyle = p.tint('#2a2b2f');
  ctx.fill();
  ctx.save();
  shape();
  ctx.clip();
  ctx.fillStyle = p.tint(pal.gi);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  if (back) {
    ctx.fillRect(-6, -hb - 4, len + 12, hb * 2 + 8);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(-6, -hb - 4, len + 12, hb * 0.7);
    // 脊线和下摆
    ctx.strokeStyle = alpha(OUTLINE, 0.55);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(len, 0);
    ctx.moveTo(4, -hb);
    ctx.lineTo(1, -hb * 0.4);
    ctx.lineTo(5, 0);
    ctx.lineTo(1, hb * 0.5);
    ctx.lineTo(4, hb);
    ctx.stroke();
  } else {
    // 远侧的那片夹克
    ctx.beginPath();
    ctx.moveTo(-6, -hb - 2);
    ctx.lineTo(len + 4, -ht - 2);
    ctx.lineTo(len + 4, -ht * 0.3);
    ctx.lineTo(len - 11, -ht * 0.32);
    ctx.lineTo(9, -hb * 0.22);
    ctx.lineTo(4, -hb * 0.4);
    ctx.lineTo(-6, -hb * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-6, -hb - 2, len + 12, hb * 0.6);
    // 近侧的衣襟
    ctx.fillStyle = p.tint(pal.gi);
    ctx.beginPath();
    ctx.moveTo(-6, hb + 2);
    ctx.lineTo(len + 4, ht + 2);
    ctx.lineTo(len + 4, ht * 0.6);
    ctx.lineTo(len - 12, ht * 0.5);
    ctx.lineTo(9, hb * 0.62);
    ctx.lineTo(3, hb * 0.5);
    ctx.lineTo(-6, hb * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 领口露出的皮肤
    ctx.fillStyle = p.tint(pal.skin);
    ctx.beginPath();
    ctx.moveTo(len + 4, -ht * 0.25);
    ctx.lineTo(len - 9, ht * 0.1);
    ctx.lineTo(len + 4, ht * 0.55);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  if (!back) {
    // 胸口的护板 + 能源核（斜前方看在胸口中间偏前）
    const cx = len * 0.6;
    const cy = ht * 0.12;
    ctx.beginPath();
    ctx.roundRect(cx - 8, cy - 7, 16, 13, 3);
    ctx.fillStyle = p.tint(pal.metalDark);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    neonDot(p, cx, cy - 0.5, 2.8);
    neonLine(p, () => {
      ctx.moveTo(len - 3, ht * 0.52);
      ctx.lineTo(len * 0.3, hb * 0.6);
    }, 1.3);
  }
  // 斜挎背带
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(len + 1, -ht + 5);
  ctx.lineTo(2, hb - 3);
  ctx.stroke();
  ctx.strokeStyle = p.tint('#3d3229');
  ctx.lineWidth = 3.5;
  ctx.stroke();
  shape();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

/** 头的 45 度画法：护目镜绕过半张脸、能看到另一只眼的镜片；back = 后脑勺，只有头发和一块接口板 */
function drawHeadQuarter(p: Pen, len: number, r: number, noHair: boolean, back: boolean): void {
  const { ctx, pal } = p;
  const cx = len * 0.5;
  ctx.beginPath();
  ctx.ellipse(cx, 0, r + 1, r, 0, 0, Math.PI * 2);
  ctx.fillStyle = p.tint(pal.skin);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(30,30,40,0.28)';
  ctx.fillRect(cx - r, -r - 2, r * 2 + 2, back ? r * 1.3 : r * 0.6);
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(cx, 0, r + 1, r, 0, 0, Math.PI * 2);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  drawMohawk(p, cx, r, noHair);

  if (back) {
    // 后脑的接口板
    ctx.beginPath();
    ctx.roundRect(cx - 6, -4, 10, 8, 2);
    ctx.fillStyle = p.tint(pal.metalDark);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    neonDot(p, cx - 1, 0, 1.2);
    return;
  }
  // 金属下颌（绕得更开）
  ctx.beginPath();
  ctx.arc(cx, 0, r + 1.5, 98 * RAD, 172 * RAD);
  ctx.arc(cx, 0, r - 4, 172 * RAD, 98 * RAD, true);
  ctx.closePath();
  ctx.fillStyle = p.tint(pal.metal);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // 护目镜：从近侧太阳穴绕到另一边
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, 0, r - 1, 40 * RAD, 106 * RAD);
  ctx.stroke();
  neonLine(p, () => ctx.arc(cx, 0, r - 1, 43 * RAD, 103 * RAD), 3);
  // 另一只眼的镜片
  neonDot(p, cx + Math.cos(72 * RAD) * (r - 7), Math.sin(72 * RAD) * (r - 7), 1.4);
  ctx.fillStyle = p.tint(pal.metalDark);
  ctx.beginPath();
  ctx.arc(cx + 3, -2, 3, 0, Math.PI * 2);
  ctx.fill();
  neonDot(p, cx + 3, -2, 1.1);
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
