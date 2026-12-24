import { CHAR } from '../data/character';
import { MOVES, holdSpec, type MoveData } from '../data/moves';
import { moveOf, type FighterBuild } from '../logic/build';
import type { Fighter } from '../logic/types';
import { CLIPS, clipMeta, type ClipMeta } from './animations';

export interface AnimFrame {
  clip: string;
  /** 片段内的帧号（可以是小数，走路按实际速度缩放播放） */
  frame: number;
  /** true：把骨架最低点贴到逻辑 y；false：骨盆固定在逻辑 y 上方（空中） */
  grounded: boolean;
  /** 正在播放招式动画（出招肢体要做 IK） */
  move?: boolean;
}

/** 移动类动画相对 stateFrame 的播放倍率 */
export interface AnimRates {
  /** 走路：由站姿步幅和实际移速决定，避免滑步 */
  fwd: number;
  back: number;
  run: number;
  backdash: number;
}

/** 站姿的片段替换表：默认片段名 → 这个站姿下改用的片段名 */
export type ClipSwaps = Partial<Record<string, string>>;

/** 逻辑状态 → 动画片段与帧号。只读 Fighter，表现层不会反向影响逻辑。 */
/** 往后跳（水平速度背着面朝方向）时换成往后翻的版本（片段名加 _back，有的话）。空中不会转身，所以整个跳跃里不会换来换去 */
function backFlip(clip: string, f: Fighter): string {
  return f.vx * f.facing < 0 && CLIPS[`${clip}_back`] ? `${clip}_back` : clip;
}

export function animate(f: Fighter, walkRate: AnimRates, build: FighterBuild, swaps?: ClipSwaps, jumpClip?: string, walkClip = 'walk'): AnimFrame {
  const g = (clip: string, frame: number): AnimFrame => ({ clip, frame, grounded: true });
  const a = (clip: string, frame: number): AnimFrame => ({ clip, frame, grounded: false });
  const mv = (grounded: boolean): AnimFrame => {
    const m = moveOf(build, f.move!.id);
    const a = moveAnim(m, f.move!.frame, swaps);
    // 蓄力带着姿势走的招（重狙压枪）：蓄了多少换成对应那一档的片段
    const steps = clipMeta(a.clip).chargeSteps;
    const n = f.move!.charge ?? 0;
    const k = steps && m.charge && n > 0 ? Math.round((Math.min(n, m.charge.full) * steps) / m.charge.full) : 0;
    return { ...a, ...(k > 0 ? { clip: `${a.clip}_c${k}` } : {}), grounded, move: true };
  };

  switch (f.state) {
    case 'idle':
      return g('idle', f.stateFrame);
    case 'walkF':
      return g(walkClip, f.stateFrame * walkRate.fwd);
    case 'walkB':
      return g(walkClip, -f.stateFrame * walkRate.back);
    case 'run':
      return g('run', f.stateFrame * walkRate.run);
    case 'runStop':
      return g('runStop', f.stateFrame);
    case 'backdash':
      return g('backdash', f.stateFrame * walkRate.backdash);
    case 'crouch':
      return g('crouch', f.stateFrame);
    case 'jumpSquat':
    case 'land':
      return g('squat', 0);
    case 'air':
      // 撑头翻越（扑袭打中后）：按翻越走了几帧播翻越片段
      if (f.move?.vault) {
        const vc = `${f.move.id}_vault`;
        if (CLIPS[vc]) return a(vc, f.move.vault.t);
      }
      if (f.move) return mv(false);
      if (f.airJumped && build.passives.includes('jet_jump')) {
        if (f.jetDir && f.stateFrame < 18) return a(f.jetDir > 0 ? 'jet_dash' : 'jet_back', f.stateFrame);
        if (!f.jetDir && f.stateFrame < 16) return a('jump_jet', f.stateFrame);
      } else if (f.airJumped && f.stateFrame < 16) return a(backFlip('jump2', f), f.stateFrame);
      // 站姿自己的起跳动作（忍者的筋斗）：只在这一跳还没出过招、没二段跳的时候播，出完招回到普通的收腿姿势
      if (jumpClip && CLIPS[jumpClip] && !f.airActionUsed && !f.airJumped) return a(backFlip(jumpClip, f), f.stateFrame);
      return a('jump', 0);
    case 'attack': {
      // 投技抓住了、还没投出去（投方顿帧）：播这一招的「抓住」片段
      const m = moveOf(build, f.move!.id);
      const spec = holdSpec(m);
      if (spec && f.move!.contact) {
        const hold = grabHoldOf(m, swaps);
        if (hold && CLIPS[hold.clip]) {
          const total = spec.hold ?? CHAR.throwTech;
          // 还没投出去：抓住片段按定住的进度播
          if (!f.move!.hit && f.hitstop > 0) return g(hold.clip, total - f.hitstop);
          // 投出去那一下的命中顿帧：停在抓住片段的最后一帧（这里再按 hitstop 算进度就会把后半段重播一遍）
          if (f.hitstop > 0) return g(hold.clip, total);
          // 之后接招式片段「判定结束之后」的部分。招式帧停在抓到的那一帧（还在判定帧里），
          // 直接照它播会先闪回扑上去的姿势、再把举 / 摔的动作做第二遍
          const r = mv(true);
          // 后投：抓住的时候已经转过身了，之后接转过身的那个片段（没抓到的走不到这里，照旧播朝前的）
          const back = spec.back ? clipMeta(r.clip).backThrow : clipMeta(r.clip).afterGrab;
          return { ...r, clip: back && CLIPS[back] ? back : r.clip, frame: Math.max(r.frame, m.startup + m.active - 1) };
        }
      }
      return mv(true);
    }
    case 'hitstun':
      // 硬直很长的一下（扑袭、穿影投……）：重重往后一仰
      if (f.stateFrame + f.stun >= STAGGER_STUN) return g('hit_stagger', f.stateFrame);
      return g(f.crouching ? 'hit_crouch' : 'hit', f.stateFrame);
    case 'blockstun':
      // 被动「格挡」：用盾挡
      if (build.passives.includes('shield_guard')) return g(f.crouching ? 'block_shield_crouch' : 'block_shield', 0);
      return g(f.crouching ? 'block_crouch' : 'block', 0);
    case 'thrown':
      return g('thrown', f.stateFrame);
    case 'airHit':
      return a('fall', 0);
    case 'knockdown':
      return g('down', 0);
    case 'getup':
      // 受身：落地翻滚起身（滚的方向和面朝的方向一样 = 前滚）
      if (f.techRoll) return g(f.techRoll === f.facing ? 'tech_roll_f' : 'tech_roll_b', f.stateFrame);
      return g('getup', f.stateFrame);
    case 'ko':
      return f.y === 0 && f.vy === 0 ? g('down', 0) : a('fall', 0);
  }
}

/** 受击硬直（进入时的帧数）有这么长就播重后仰 hit_stagger */
export const STAGGER_STUN = 28;

const FALLBACK_CLIP: Record<MoveData['stance'], string> = { stand: 's_lp', crouch: 'c_lp', air: 'j_lk' };

/**
 * 招式 → 动画片段与片段内帧号。片段默认与招式同名；借用别的招式的动画、或帧数被修正过时，
 * 按「发生 / 持续 / 收招」三段分别拉伸，让出招姿势正好落在实际的判定帧上。
 * swaps：当前站姿的替换表，先按招式自己解析出片段，再查这个站姿有没有专属动作
 */
export function moveAnim(m: MoveData, frame: number, swaps?: ClipSwaps): { clip: string; frame: number } {
  const own = m.anim && CLIPS[m.anim] ? m.anim : CLIPS[m.id] ? m.id : FALLBACK_CLIP[m.stance];
  const swap = swaps?.[own];
  const clip = swap && CLIPS[swap] ? swap : own;
  const ref = MOVES[clipMeta(clip).timing ?? clip];
  return { clip, frame: ref ? retime(frame, m, ref) : frame };
}

/** 这一招抓住期间怎么演（投方播的片段 + 被投方的轨迹）：后投用片段的 backHold，其余用 grabHold */
export function grabHoldOf(m: MoveData, swaps?: ClipSwaps): ClipMeta['grabHold'] {
  const meta = clipMeta(moveAnim(m, 0, swaps).clip);
  return (m.grab?.back ? meta.backHold : undefined) ?? meta.grabHold;
}

/** 投技抓住期间推进器喷不喷（grabHold.jets，天地摔）：在 jets 的帧范围里全开，返回火焰强度 0~1 */
export function holdThrust(f: Fighter, build: FighterBuild, swaps?: ClipSwaps): number {
  if (f.state !== 'attack' || !f.move?.contact || f.move.hit || f.hitstop <= 0) return 0;
  const m = moveOf(build, f.move.id);
  const jets = m.grab ? grabHoldOf(m, swaps)?.jets : undefined;
  if (!jets) return 0;
  const t = (m.grab!.hold ?? CHAR.throwTech) - f.hitstop;
  return t >= jets[0] && t <= jets[1] ? 1 : 0;
}

/** 一次往后扇多少帧、扇到多少度 */
const FLAP_BEAT = 10;
const FLAP_BACK = 55;
/** 弹出去那一下往前猛扇多少度、几帧回正 */
const FLAP_KICK = 35;
const FLAP_KICK_FRAMES = 8;

/**
 * 翅膀扇动的角度（度，正 = 往后）：空中悬着蓄力的招（leap.hover，扑袭）蓄力时一下一下往后扇，
 * 弹出去那一刻往前猛扇一下再回正。别的时候 0
 */
export function wingFlap(f: Fighter, build: FighterBuild): number {
  if (f.state !== 'air' || !f.move || f.move.vault) return 0;
  const leap = moveOf(build, f.move.id).leap;
  if (!leap?.hover) return 0;
  const t = f.move.frame;
  if (t < leap.frame) return (FLAP_BACK * (1 - Math.cos((2 * Math.PI * t) / FLAP_BEAT))) / 2;
  const k = t - leap.frame;
  return k < FLAP_KICK_FRAMES ? -FLAP_KICK * (1 - k / FLAP_KICK_FRAMES) : 0;
}

/**
 * 被抓住的一方现在该画在哪：投方这一招有 grabHold 时，按抓住后经过的帧数在 carry 关键帧之间插值。
 * 返回相对投方的位置（x 朝投方面朝方向为正）和绕骨盆转的角度；没有就是 null（照常站在身前）
 */
export function grabCarry(thrower: Fighter, victim: Fighter, build: FighterBuild, swaps?: ClipSwaps): { x: number; y: number; rot: number; burn: boolean } | null {
  if (!thrower.move) return null;
  // 刚投出去、命中顿帧还没过的那几帧也算：人还定在被举着的姿势上，顿帧结束才开始飞
  const released = (victim.state === 'airHit' || victim.state === 'ko') && victim.hitstop > 0 && thrower.move.hit && thrower.hitstop > 0;
  if (victim.state !== 'thrown' && !released) return null;
  const m = moveOf(build, thrower.move.id);
  // 投技（grab）和穿刺招（impale，问天）一样：按抓住 / 挑住后经过的帧数走 carry
  const spec = holdSpec(m);
  if (!spec) return null;
  const hold = grabHoldOf(m, swaps);
  if (!hold) return null;
  const t = released ? Infinity : (spec.hold ?? CHAR.throwTech) - victim.stun;
  const ks = hold.carry;
  let i = 0;
  while (i < ks.length - 2 && t >= ks[i + 1][0]) i++;
  const [a, b] = [ks[i], ks[Math.min(i + 1, ks.length - 1)]];
  const k = b[0] === a[0] ? 1 : Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  const e = k * k * (3 - 2 * k);
  return { x: a[1] + (b[1] - a[1]) * e, y: a[2] + (b[2] - a[2]) * e, rot: a[3] + (b[3] - a[3]) * e, burn: !!hold.burn };
}

function retime(frame: number, m: MoveData, ref: MoveData): number {
  const [a0, a1, a2] = [m.startup - 1, m.active, m.recovery];
  const [b0, b1, b2] = [ref.startup - 1, ref.active, ref.recovery];
  if (frame < a0) return (frame * b0) / a0;
  if (frame < a0 + a1) return b0 + ((frame - a0) * b1) / a1;
  return b0 + b1 + ((frame - a0 - a1) * b2) / a2;
}
