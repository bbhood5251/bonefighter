import { MOVES, type MoveData } from '../data/moves';
import { moveOf, type FighterBuild } from '../logic/build';
import type { Fighter } from '../logic/types';
import { CLIPS, clipMeta } from './animations';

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
export function animate(f: Fighter, walkRate: AnimRates, build: FighterBuild, swaps?: ClipSwaps): AnimFrame {
  const g = (clip: string, frame: number): AnimFrame => ({ clip, frame, grounded: true });
  const a = (clip: string, frame: number): AnimFrame => ({ clip, frame, grounded: false });
  const mv = (grounded: boolean): AnimFrame => ({ ...moveAnim(moveOf(build, f.move!.id), f.move!.frame, swaps), grounded, move: true });

  switch (f.state) {
    case 'idle':
      return g('idle', f.stateFrame);
    case 'walkF':
      return g('walk', f.stateFrame * walkRate.fwd);
    case 'walkB':
      return g('walk', -f.stateFrame * walkRate.back);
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
      if (f.move) return mv(false);
      if (f.airJumped && build.passives.includes('jet_jump')) {
        if (f.jetDir && f.stateFrame < 18) return a(f.jetDir > 0 ? 'jet_dash' : 'jet_back', f.stateFrame);
        if (!f.jetDir && f.stateFrame < 16) return a('jump_jet', f.stateFrame);
      } else if (f.airJumped && f.stateFrame < 16) return a('jump2', f.stateFrame);
      return a('jump', 0);
    case 'attack':
      return mv(true);
    case 'hitstun':
      return g(f.crouching ? 'hit_crouch' : 'hit', f.stateFrame);
    case 'blockstun':
      return g(f.crouching ? 'block_crouch' : 'block', 0);
    case 'thrown':
      return g('thrown', f.stateFrame);
    case 'airHit':
      return a('fall', 0);
    case 'knockdown':
      return g('down', 0);
    case 'getup':
      return g('getup', f.stateFrame);
    case 'ko':
      return f.y === 0 && f.vy === 0 ? g('down', 0) : a('fall', 0);
  }
}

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

function retime(frame: number, m: MoveData, ref: MoveData): number {
  const [a0, a1, a2] = [m.startup - 1, m.active, m.recovery];
  const [b0, b1, b2] = [ref.startup - 1, ref.active, ref.recovery];
  if (frame < a0) return (frame * b0) / a0;
  if (frame < a0 + a1) return b0 + ((frame - a0) * b1) / a1;
  return b0 + b1 + ((frame - a0 - a1) * b2) / a2;
}
