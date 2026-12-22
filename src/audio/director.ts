import type { MoveData } from '../data/moves';
import { moveOf, type FighterBuild } from '../logic/build';
import { SUB } from '../logic/fixed';
import { projMove } from '../logic/sim';
import type { GameState, HitEvent } from '../logic/types';
import { clipMeta } from '../render/animations';
import { moveAnim } from '../render/animator';
import type { OwnVoice } from './clone';
import type { SoundCue, SoundId } from './presets';
import { resolveSound, type Limb, type SoundItem } from './resolve';
import type { PlayOptions } from './synth';
import { shoutFrames, voiceFor, voiceKey, type ShoutId, type Voice, type VoiceItem } from './voice';

// 音效导演：把对局里发生的事（命中/防御/投/拆投等事件，以及出招、起跳、落地、倒地、KO 等状态变化）变成声音。
// 只在表现层，不影响逻辑。联机回滚重算同一帧时不会重复发声（按「事件发生的帧 + 内容」去重）。

export interface SoundPlayer {
  play(id: SoundId, o?: PlayOptions): void;
  /** 角色喊声（没有实现的播放器就没有喊声） */
  shout?(who: number, voice: Voice, id: ShoutId, o?: PlayOptions): void;
  prepareVoice?(voice: Voice): void;
}

/** 喊声的轻重：正在喊的时候，只有更要紧的才能打断 */
const PRIO = { attack: 1, hurt: 2, scream: 3, super: 4, ko: 5 } as const;
/** 喊完一声歇多少帧：这期间出招、挨打都不出声，超必杀、KO 不受限 */
export const SHOUT_REST = 120;
/** 每 12 次喊几次（超必杀、KO 每次都喊）；scream = 被击倒 / 打飞的惨叫 */
const SHOUT_RATE = { special: 4, heavy: 2, light: 0, scream: 5, hurtHeavy: 3, hurtLight: 1 } as const;

const STAGE_W = 1280;

export class SoundDirector {
  private played = new Set<string>();
  private order: string[] = [];
  private items: [readonly SoundItem[], readonly SoundItem[]] = [[], []];

  private voices: [Voice?, Voice?] = [];
  /** 按角色算出来的音色（还没换成玩家自己的声音） */
  private base: [Voice?, Voice?] = [];
  private own: { who: 0 | 1; voice: OwnVoice } | null = null;
  /** 双方正在喊的：从第几帧喊到第几帧、多要紧 */
  private speaking: ({ from: number; until: number; prio: number } | undefined)[] = [];

  constructor(private player: SoundPlayer) {}

  /** 双方当前的装备（决定声音的材质）和体型规格（和装备一起决定喊声的音色；不传 = 不出喊声） */
  setItems(items: [readonly (SoundItem & VoiceItem)[], readonly (SoundItem & VoiceItem)[]], bodies?: readonly [string, string]): void {
    this.items = items;
    this.setVoices(bodies ? [voiceFor(bodies[0], items[0]), voiceFor(bodies[1], items[1])] : []);
  }

  /** 直接指定双方喊声的音色 */
  setVoices(v: [Voice?, Voice?]): void {
    this.base = v;
    const o = this.own;
    const [a, b] = v.map((x, i) => (x && o?.who === i ? { ...x, own: o.voice } : x)) as [Voice?, Voice?];
    // 两边一模一样（同角色内战）：P2 低一点，听得出是谁
    const old = this.voices;
    this.voices = a && b && voiceKey(a) === voiceKey(b) ? [a, { ...b, f0: Math.round(b.f0 * 0.9) }] : [a, b];
    // 换了人的那一边才重新算；闯关里换对手时玩家正喊着的不受影响
    this.speaking = this.speaking.map((sp, i) => (old[i] && this.voices[i] && voiceKey(old[i]!) === voiceKey(this.voices[i]!) ? sp : undefined));
    for (const x of this.voices) if (x) this.player.prepareVoice?.(x);
  }

  /** 哪一边用玩家自己的声音（只在本机听得到）；who = null 或没录过 / 关掉了 = 都用合成的 */
  setOwn(who: 0 | 1 | null, voice: OwnVoice | null): void {
    const next = who !== null && voice?.on ? { who, voice } : null;
    if (next?.who === this.own?.who && next?.voice === this.own?.voice) return;
    this.own = next;
    this.setVoices(this.base);
  }

  /** 新一局：允许同样的帧号重新发声 */
  reset(): void {
    this.played.clear();
    this.order = [];
    this.speaking = [];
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
          // 轻的闷哼，重的喊出来，击倒 / 击飞的惨叫
          const big = e.heavy && !!(m?.launch || m?.knockdown);
          if (big) {
            if (rolls(frame, d, SHOUT_RATE.scream)) this.shout(d, frame, 'scream', ['gua'], pan);
          } else if (rolls(frame, d, e.heavy ? SHOUT_RATE.hurtHeavy : SHOUT_RATE.hurtLight)) this.shout(d, frame, 'hurt', e.heavy ? ['a', 'gua'] : ['e', 'wu'], pan);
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
          this.shout(a, frame, 'super', ['ora'], pan);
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
        // 出招喊一声：必杀技三次喊一次，重的普通技偶尔喊，轻的不喊
        if (f.move.frame >= at && f.move.frame <= at + 3 && this.once(`shout:${i}:${start}:${f.move.id}`)) {
          const heavy = m.hitstop >= 10;
          if (rolls(start, i, m.special ? SHOUT_RATE.special : heavy ? SHOUT_RATE.heavy : SHOUT_RATE.light)) this.shout(i, s.frame, 'attack', m.special ? ['ya', 'ha', 'ora'] : ['ha', 'hei', 'he'], pan);
        }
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
      if (f.state === 'ko' && this.once(`ko:${i}:${s.round}`)) {
        this.player.play('ko', { pan });
        this.shout(i, s.frame, 'ko', ['ko1', 'ko2', 'ko3'], pan);
      }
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

  /** 第 who 个角色喊一声（从 ids 里挑一个，同一帧挑的总是同一个）。还在喊更要紧的就不出声 */
  private shout(who: number, frame: number, kind: keyof typeof PRIO, ids: readonly ShoutId[], pan: number): void {
    const voice = this.voices[who];
    if (!voice || !this.player.shout) return;
    const cur = this.speaking[who];
    const prio = PRIO[kind];
    // frame 比开始喊的时候还早很多：重开了一局，旧的不算
    if (cur && frame > cur.from - 30) {
      if (frame < cur.until && prio <= cur.prio) return;
      if (frame < cur.until + SHOUT_REST && prio <= PRIO.scream) return;
    }
    const id = ids[mix(frame, who) % ids.length];
    this.speaking[who] = { from: frame, until: frame + shoutFrames(id), prio };
    this.player.shout(who, voice, id, { pan });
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

/** 这一次喊不喊：每 12 次喊 rate 次 */
function rolls(frame: number, who: number, rate: number): boolean {
  return mix(frame, who + 2) % 12 < rate;
}

/** 帧号打散成一个数：挑哪一声、喊不喊都看它（联机重算同一帧结果一样） */
function mix(frame: number, who: number): number {
  return (Math.imul(frame + who * 7919 + 1, 2654435761) >>> 0) >>> 8;
}

function panOf(x: number): number {
  return ((x / STAGE_W) * 2 - 1) * 0.7;
}

/** 给装备编辑器 / 测试用：某套装备在某个时机会发出什么声音 */
export function previewCue(items: readonly SoundItem[], cue: SoundCue, move?: MoveData, b?: FighterBuild): ReturnType<typeof resolveSound> {
  const m = move && b ? moveOf(b, move.id) : move;
  return resolveSound(cue, items, { move: m, limb: limbOf(m), heavy: (m?.hitstop ?? 0) >= 10 });
}
