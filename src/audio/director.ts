import type { MoveData } from '../data/moves';
import { moveOf, type FighterBuild } from '../logic/build';
import { SUB } from '../logic/fixed';
import { projMove } from '../logic/sim';
import type { GameState, HitEvent } from '../logic/types';
import { clipMeta } from '../render/animations';
import { moveAnim } from '../render/animator';
import type { SoundCue, SoundId } from './presets';
import { resolveSound, type Limb, type SoundItem } from './resolve';
import type { PlayOptions } from './synth';

// 音效导演：把对局里发生的事（命中/防御/投/拆投等事件，以及出招、起跳、落地、倒地、KO 等状态变化）变成声音。
// 只在表现层，不影响逻辑。联机回滚重算同一帧时不会重复发声（按「事件发生的帧 + 内容」去重）。

export interface SoundPlayer {
  play(id: SoundId, o?: PlayOptions): void;
}

const STAGE_W = 1280;

export class SoundDirector {
  private played = new Set<string>();
  private order: string[] = [];
  private items: [readonly SoundItem[], readonly SoundItem[]] = [[], []];

  constructor(private player: SoundPlayer) {}

  /** 双方当前的装备（决定声音的材质） */
  setItems(items: [readonly SoundItem[], readonly SoundItem[]]): void {
    this.items = items;
  }

  /** 新一局：允许同样的帧号重新发声 */
  reset(): void {
    this.played.clear();
    this.order = [];
  }

  /** 逻辑帧 frame 产生的事件 */
  ingest(frame: number, events: readonly HitEvent[], s: GameState): void {
    events.forEach((e, n) => {
      if (!this.once(`e:${frame}:${n}:${e.kind}:${e.attacker}`)) return;
      const a = e.attacker;
      const d = a === 0 ? 1 : 0;
      const pan = panOf(e.x);
      const m = e.move ? moveOf(s.builds[a], e.move) : undefined;
      switch (e.kind) {
        case 'hit': {
          const cue: SoundCue = 'hit';
          this.cue(a, cue, { move: m, limb: limbOf(m), heavy: e.heavy }, { pan, heavy: e.heavy });
          // 挨打的一方穿着金属甲：再叠一声铿锵
          const hurt = resolveSound('hurt', this.items[d], { heavy: e.heavy });
          if (hurt.id) this.player.play(hurt.id, { pan, volume: 0.6 });
          break;
        }
        case 'block':
          this.cue(d, 'block', { heavy: e.heavy }, { pan, heavy: e.heavy });
          break;
        case 'armor':
          this.player.play('armor', { pan });
          break;
        case 'break':
          // 装备被打坏：一声金属碎裂
          this.player.play('clash', { pan });
          break;
        case 'ukemi':
          this.player.play('evade', { pan });
          break;
        case 'auto':
          // 周期类自动技能（飞弹自己带发射声）
          if (e.slot !== 'auto_missile') this.player.play('parry', { pan, volume: 0.4 });
          break;
        case 'repair':
          this.player.play('parry', { pan, volume: 0.6 });
          break;
        case 'clash':
          this.player.play('clash', { pan });
          break;
        case 'parry':
          this.player.play('parry', { pan });
          break;
        case 'super':
          this.player.play('super', { pan });
          break;
        case 'evade':
          this.player.play('evade', { pan });
          break;
        case 'justguard':
          this.player.play('justguard', { pan });
          break;
        case 'guardcancel':
          this.player.play('armor', { pan });
          break;
        case 'grab':
          this.player.play('grab', { pan });
          break;
        case 'tech':
          this.player.play('tech', { pan });
          break;
      }
    });
  }

  /** 每次画面更新时看一眼当前状态，找出刚发生的动作 */
  observe(s: GameState): void {
    if (s.phase === 'fight' && s.phaseFrame <= 3 && this.once(`fight:${s.round}:${s.frame - s.phaseFrame}`)) {
      this.player.play('round_fight', { volume: 0.7 });
    }
    s.fighters.forEach((f, i) => {
      const b = s.builds[i];
      const pan = panOf(f.x / SUB);
      // 出招：在判定生效前一两帧挥动
      if (f.move) {
        const m = moveOf(b, f.move.id);
        const start = s.frame - f.move.frame;
        const at = Math.max(0, m.startup - 3);
        if (f.move.frame >= at && f.move.frame <= at + 3 && !m.projectile && this.once(`swing:${i}:${start}:${f.move.id}`)) {
          const heavy = m.hitstop >= 10;
          this.cue(i, 'swing', { move: m, limb: limbOf(m), heavy }, { pan, volume: 0.7, heavy });
        }
      }
      // 状态刚切换（看 stateFrame，帧号去重；联机一次画面可能推进多帧，所以留几帧余量）
      const entered = s.frame - f.stateFrame;
      if (f.stateFrame <= 3) {
        if (f.state === 'air' && (f.vy > 0 || f.jetDash) && this.once(`jump:${i}:${entered}`)) this.cue(i, 'jump', {}, { pan, volume: 0.6 });
        if (f.state === 'land' && this.once(`land:${i}:${entered}`)) this.cue(i, 'land', {}, { pan, volume: 0.6 });
        if (f.state === 'knockdown' && this.once(`down:${i}:${entered}`)) this.player.play('knockdown', { pan });
      }
      if (f.state === 'ko' && this.once(`ko:${i}:${s.round}`)) this.player.play('ko', { pan });
    });
    // 飞行道具：刚生成的时候
    for (const p of s.projectiles) {
      const m = projMove(s, p);
      const age = (m.projectile?.life ?? p.life) - p.life;
      if (age <= 3 && this.once(`proj:${p.owner}:${s.frame - age}`)) {
        this.cue(p.owner, 'projectile', { move: m }, { pan: panOf(p.x / SUB), heavy: true });
      }
    }
  }

  private cue(who: number, cue: SoundCue, ctx: { move?: MoveData; limb?: Limb; heavy?: boolean }, o: PlayOptions): void {
    const r = resolveSound(cue, this.items[who] ?? [], ctx);
    if (r.id) this.player.play(r.id, o);
  }

  private once(key: string): boolean {
    if (this.played.has(key)) return false;
    this.played.add(key);
    this.order.push(key);
    if (this.order.length > 400) this.played.delete(this.order.shift()!);
    return true;
  }
}

/** 招式用哪条肢体：动画里的出招肢体；没有时（放波、旋风腿）按按键猜 */
export function limbOf(m: MoveData | undefined): Limb | undefined {
  if (!m) return undefined;
  const strike = clipMeta(moveAnim(m, 0).clip).strike;
  if (strike) return strike.startsWith('leg') ? 'leg' : 'arm';
  if (m.motion) return m.motion.button === 'K' ? 'leg' : 'arm';
  if (m.command) return m.command.button.endsWith('K') ? 'leg' : 'arm';
  return 'arm';
}

function panOf(x: number): number {
  return ((x / STAGE_W) * 2 - 1) * 0.7;
}

/** 给装备编辑器 / 测试用：某套装备在某个时机会发出什么声音 */
export function previewCue(items: readonly SoundItem[], cue: SoundCue, move?: MoveData, b?: FighterBuild): ReturnType<typeof resolveSound> {
  const m = move && b ? moveOf(b, move.id) : move;
  return resolveSound(cue, items, { move: m, limb: limbOf(m), heavy: (m?.hitstop ?? 0) >= 10 });
}
