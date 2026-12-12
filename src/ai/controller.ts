import { IN } from '../logic/input';
import type { GameState } from '../logic/types';
import { CpuController } from './cpu';
import { makePersonality, type AiConfig } from './personality';
import { dirBits } from './dirs';
import { Rng } from './rng';
import { tr } from '../i18n/lang';

// 控制器：把局面变成这一帧的按键位掩码，和人按键盘得到的东西完全一样。
// 控制器只读局面、只输出按键，不改游戏状态，所以配装、招式规则对电脑和人一视同仁；
// 想换 AI 就换一个控制器（规则 AI、乱按、以后接外部机器人都实现同一个接口）。

export interface Controller {
  /** 每帧调用一次（顿帧、暂停时也照常调用），返回 me 这一帧的按键 */
  decide(s: GameState, me: 0 | 1): number;
}


/** 乱按：随机方向和按键，每几帧换一次。主要用来示范「控制器可替换」，也能当练习对象 */
export class MashController implements Controller {
  private rng: Rng;
  private held = 0;
  private left = 0;

  constructor(seed: string) {
    this.rng = new Rng(`mash:${seed}`);
  }

  decide(s: GameState, me: 0 | 1): number {
    if (s.phase !== 'fight') return 0;
    if (--this.left <= 0) {
      this.left = this.rng.int(3, 12);
      const dir = this.rng.int(1, 9);
      const btn = this.rng.chance(0.4) ? [IN.LP, IN.HP, IN.LK, IN.HK][this.rng.int(0, 3)] : 0;
      this.held = dirBits(dir, s.fighters[me].facing) | btn;
      return this.held;
    }
    // 按键只在第一帧按下，之后松开，下一次才算新的按键
    return this.held & (IN.UP | IN.DOWN | IN.LEFT | IN.RIGHT);
  }
}

export type ControllerKind = 'cpu' | 'mash';

export const CONTROLLER_KINDS: Record<ControllerKind, string> = { cpu: tr('电脑（性格 AI）', 'CPU (Personality AI)'), mash: tr('乱按', 'Button Masher') };

export function createController(kind: ControllerKind, cfg: AiConfig): Controller {
  if (kind === 'mash') return new MashController(cfg.seed);
  return new CpuController(makePersonality(cfg));
}
