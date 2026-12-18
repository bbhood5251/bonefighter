import type { FighterBuild } from '../logic/build';
import { moveOf } from '../logic/build';
import { IN, backBit, forwardBit } from '../logic/input';
import { AUTO, canUseMove, isActionable, radarBroken, radarPeriod } from '../logic/sim';
import type { GameState } from '../logic/types';

// 观战者技能：观战（电脑 vs 电脑）时，看的人可以按键让某一边使出它一键技能槽里的招。
// 只是「指挥」：走位、防御、普通出招还是电脑自己来；这里做的事是在电脑这一帧的按键上盖一下技能键，
// 和人按键盘走同一条路，所以模拟逻辑不用改，招式的规则（能量、飞行道具只能一发、伤害 ×80%）也都照旧。
// 限制和周期类自动技能（sim.ts 的 AUTO）一样：每个槽各自攒，攒够一个雷达周期才能用；
// 头部装备被打坏 / 没戴 = 周期拉长到 60 秒；这一帧放不出来（挨打、倒地、出招中）先留着，能动了马上放。

export const SPECTATOR = {
  /** 指令最多留这么多帧，还放不出来就作废（冷却不扣） */
  hold: 120,
  /** 开局各槽错开这么多帧，不能一开场四连发 */
  stagger: AUTO.stagger,
} as const;

/** 四个攻击键对应四个技能槽：轻拳、重拳、轻脚、重脚 */
export const SPECTATOR_KEYS = [IN.LP, IN.HP, IN.LK, IN.HK] as const;

interface Side {
  /** 各槽攒了多少帧（攒到雷达周期就能用） */
  t: number[];
  /** 等着放的槽（-1 = 没有）和已经等了几帧 */
  pending: number;
  wait: number;
}

export interface SpectatorSlotView {
  /** 招式名（'' = 这个槽是空的） */
  name: string;
  /** 攒了多少（0 ~ 1） */
  frac: number;
  /** 冷却好了 */
  ready: boolean;
  /** 冷却好了、现在也放得出来（能量够、自己的飞行道具不在场上） */
  usable: boolean;
  /** 已经按了，等角色能动 */
  pending: boolean;
}

export interface SpectatorView {
  slots: SpectatorSlotView[];
  /** 雷达没了（头被打坏 / 没戴头）：周期拉长 */
  broken: boolean;
}

function slotMove(b: FighterBuild, k: number): string {
  return b.quick[k] ?? '';
}

/** 槽 k 的技能键输入：0 不按方向、1 前、2 下、3 后（sim.ts 的 quickSlotOf 反过来） */
function slotBits(k: number, facing: 1 | -1): number {
  return IN.SP | (k === 1 ? forwardBit(facing) : k === 2 ? IN.DOWN : k === 3 ? backBit(facing) : 0);
}

export class Spectator {
  private sides: [Side, Side] | null = null;
  private round = -1;
  private frame = -1;
  /** 观战者上一次读到按着的键、还没处理的「刚按下」（每边一份） */
  private prev: [number, number] = [0, 0];
  private queued: [number, number] = [0, 0];

  /**
   * 记下观战者按的键（只认刚按下）。每个画面帧调用：对局放慢到十分之一速时两个模拟帧之间隔很久，
   * 只在模拟帧读键会漏掉短按
   */
  note(raw: readonly [number, number]): void {
    for (const i of [0, 1] as const) {
      this.queued[i] |= raw[i] & ~this.prev[i];
      this.prev[i] = raw[i];
    }
  }

  /** 换回合 / 重开（帧号往回跳、回合数变了）：冷却重新算，开局各槽错开 */
  private sync(s: GameState): [Side, Side] {
    if (!this.sides || s.round !== this.round || s.frame < this.frame) {
      const side = (i: 0 | 1): Side => {
        const period = radarPeriod(s, i);
        return { t: SPECTATOR_KEYS.map((_, k) => period - k * SPECTATOR.stagger), pending: -1, wait: 0 };
      };
      this.sides = [side(0), side(1)];
      this.round = s.round;
    }
    this.frame = s.frame;
    return this.sides;
  }

  /**
   * 每个模拟帧调用一次（在 step 之前）：raw = 观战者这一帧按着的键（两组键位各管一边，轻拳 / 重拳 / 轻脚 / 重脚 = 四个槽），
   * inputs = 电脑这一帧的按键。返回实际送进模拟的按键
   */
  apply(s: GameState, raw: readonly [number, number], inputs: readonly [number, number]): [number, number] {
    this.note(raw);
    const sides = this.sync(s);
    const out: [number, number] = [inputs[0], inputs[1]];
    for (const i of [0, 1] as const) {
      const side = sides[i];
      const pressed = this.queued[i];
      this.queued[i] = 0;
      const f = s.fighters[i];
      const b = s.builds[i];
      if (s.phase !== 'fight' || f.hp <= 0) {
        side.pending = -1;
        continue;
      }
      const period = radarPeriod(s, i);
      side.t.forEach((v, k) => (side.t[k] = Math.min(period, v + 1)));

      // 上一帧按出去的技能键生效了：这个槽开始冷却
      if (side.pending >= 0 && f.move?.quick && f.move.id === slotMove(b, side.pending) && f.move.frame <= 1) {
        side.t[side.pending] = 0;
        side.pending = -1;
      }
      if (side.pending < 0) {
        const k = SPECTATOR_KEYS.findIndex((bit, n) => pressed & bit && !!slotMove(b, n) && side.t[n] >= period);
        if (k >= 0) {
          side.pending = k;
          side.wait = 0;
        }
      }
      if (side.pending < 0) continue;
      if (++side.wait > SPECTATOR.hold) {
        side.pending = -1;
        continue;
      }
      const id = slotMove(b, side.pending);
      const air = moveOf(b, id).stance === 'air';
      const free = air ? f.state === 'air' && !f.move : isActionable(f);
      if (!free || !canUseMove(s, i, id)) continue;
      // 技能键只认刚按下：上一帧已经按着（电脑自己按的、或者上一帧盖的没出来）就先松一帧
      out[i] = f.inputs[0] & IN.SP ? out[i] & ~IN.SP : slotBits(side.pending, f.facing);
    }
    return out;
  }

  /** 画 HUD 用：这一边四个槽现在的样子 */
  view(s: GameState, i: 0 | 1): SpectatorView {
    const side = this.sync(s)[i];
    const b = s.builds[i];
    const period = radarPeriod(s, i);
    return {
      broken: radarBroken(s, i),
      slots: SPECTATOR_KEYS.map((_, k) => {
        const id = slotMove(b, k);
        const ready = !!id && side.t[k] >= period;
        return {
          name: id ? moveOf(b, id).name : '',
          frac: id ? Math.max(0, Math.min(1, side.t[k] / period)) : 0,
          ready,
          usable: ready && canUseMove(s, i, id),
          pending: side.pending === k,
        };
      }),
    };
  }
}
