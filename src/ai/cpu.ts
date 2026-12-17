import { CHAR } from '../data/character';
import { MOVES, moveTotal, type MoveData, type NormalSlot } from '../data/moves';
import { moveOf, type FighterBuild } from '../logic/build';
import { SUB } from '../logic/fixed';
import { IN, type ButtonName } from '../logic/input';
import { STAGE_WIDTH, canAirAct, guardLevelOk, isActionable, meterCost, moveDuration, normalsOf } from '../logic/sim';
import type { Fighter, GameState, Projectile } from '../logic/types';
import type { Controller } from './controller';
import { dirBits } from './dirs';
import { actWeight, type Advice, type Candidate, type TacticId } from './llm/decision';
import { gapBand } from './llm/situation';
import type { HabitKey, Personality } from './personality';
import { Rng } from './rng';

// 性格 AI（第一期：效用打分）。分三层：
// 0. 被抓住：按拆投率在拆投窗口内按投技。
// 1. 反应层：看到 reactionFrames 帧之前的局面 —— 对手出招就防（按概率、上下段可能猜错）、
//    对手跳过来就对空、对手出招落空/被防就反打。每个事件只掷一次骰子，不会每帧重掷。
//    快招靠反应来不及，所以对手进入攻击距离时还会「预先防御」（像人一样按着后），频率看防守水平和攻击性。
// 2. 连段层：自己的招打中了（自己的状态是即时知道的），按概率取消接下一招。
// 3. 立回层：每隔 thinkEvery 帧给候选动作打分（靠近/后退/等/跑/后跳/跳入/各个招式），按分数加权随机选。
//    僵持太久、血量落后时会越来越急（再龟缩的性格也不会永远不进攻）。
//    对手越爱防（按着后、挡住自己的招），越想走近投他；自己的招被防后也会马上考虑投。
// 空中层：有空中下冲必杀技（鹰落踢）时，跳在空中推算「现在搓招会冲到哪里落地」，落点刚好在对手身前就出。
// 当身（铁壁）：反应层看到对手的打击或飞行道具时，按概率改用当身——估算判定到达的时间，落在架势窗口里才按。
//    快招靠反应架不住，所以会读节奏：记下对手在身前出招的间隔，算准下一招大概什么时候来，提前架。
// 招式的距离、发生、伤害、被防是否安全全部从角色构成里实时读取，所以装备、自定义招式不用适配。

const BTN: Record<ButtonName, number> = { LP: IN.LP, HP: IN.HP, LK: IN.LK, HK: IN.HK };
/** 对手受击框前沿离脚底中心的大概距离（像素） */
const BODY = 28;
const HISTORY = 40;
/** 内置投技的距离（像素，脚底中心之间） */
const THROW_RANGE = MOVES.throw_f.grab!.range;

/** 一帧要输出的东西：相对方向（小键盘）+ 按键 */
interface Step {
  d: number;
  b: number;
}

/** 一个可以出的招：怎么按、数据是什么 */
interface Option {
  id: string;
  habit: HabitKey;
  m: MoveData;
  steps: Step[];
}

interface Seen {
  frame: number;
  fighters: [Fighter, Fighter];
  projectiles: Projectile[];
}

export class CpuController implements Controller {
  readonly rng: Rng;
  private history: Seen[] = [];
  private queue: Step[] = [];
  /** 防御：保持「后（+下）」直到这一帧 */
  private guardUntil = -1;
  private guardLow = false;
  private nextThink = 0;
  private nextGuard = 0;
  private reachCache = new WeakMap<FighterBuild, number>();
  /** 已经掷过骰子的事件（对手某一招 / 某一跳 / 自己某一招的连段） */
  private rolled = new Map<string, boolean>();
  private lastFrame = -1;
  /** 上一次有人被打中的帧，用来衡量僵持了多久 */
  private lastContact = 0;
  /** 对手有多爱防御（0~1，滑动平均）：贴近时按着后、自己的招被挡住都会让它升高 */
  private guardiness = 0;
  /** 对手有多爱在够得着自己的距离出招（0~1，滑动平均） */
  private pokiness = 0;
  /** 对手在身前出招的节奏：上一招开始的帧、两招之间的平均间隔（-1 = 还不知道） */
  private lastPoke = -1;
  private pokeGap = -1;
  private wasBusy = false;
  /**
   * 小模型给的建议（ai/llm/advisor.ts 每帧塞进来）。只在立回层当权重用：乘各个候选动作的选中概率，
   * 外加调一点主动程度和预先防御的概率。null = 纯规则 AI（随机数的用法和没有这个字段时完全一样）
   */
  advice: Advice | null = null;

  constructor(readonly p: Personality) {
    this.rng = new Rng(`cpu:${p.seed}:${p.difficulty}`);
  }

  /** 规则 AI 统计出来的对手习惯（写进给小模型的局面文字里） */
  read(): { guardiness: number; pokiness: number } {
    return { guardiness: this.guardiness, pokiness: this.pokiness };
  }

  /** 这一刻立回层够得着 / 放得出的招（不掷骰子），给小模型当「选哪一招」的选项。按伤害从高到低 */
  candidates(s: GameState, me: 0 | 1): Candidate[] {
    const f = s.fighters[me];
    const o = s.fighters[me === 0 ? 1 : 0];
    const b = s.builds[me];
    const gap = effGap(Math.abs(o.x - f.x) / SUB, b, s.builds[me === 0 ? 1 : 0]);
    const seen = new Set<string>();
    return this.options(b, s, me, true)
      .filter((x) => {
        if (seen.has(x.id) || x.m.awaken || x.m.overload) return false;
        const ok = x.m.grab ? gap <= x.m.grab.range + 20 : x.m.projectile ? gap > 200 : reach(x.m) + BODY >= gap - 4;
        if (ok) seen.add(x.id);
        return ok;
      })
      .sort((a, c) => c.m.damage - a.m.damage)
      .map((x) => ({ id: x.id, m: x.m }));
  }

  decide(s: GameState, me: 0 | 1): number {
    if (s.frame !== this.lastFrame + 1) this.forget();
    this.lastFrame = s.frame;
    this.history.push({ frame: s.frame, fighters: structuredClone(s.fighters), projectiles: structuredClone(s.projectiles) });
    if (this.history.length > HISTORY) this.history.shift();
    // 只有真打中才算「有进展」：一直被挡住也会越来越急
    if (s.events.some((e) => e.kind === 'hit') || s.phase !== 'fight') this.lastContact = s.frame;
    this.watchGuard(s, me);
    const f = s.fighters[me];
    if (s.phase !== 'fight') {
      this.queue = [];
      return 0;
    }
    // 受身：被打飞、还没按过就按一下（隔帧按，保证是「按下」）
    if (f.state === 'airHit' && !f.ukemi && s.builds[me].passives.includes('air_tech')) return s.frame % 2 ? IN.LP : 0;
    return this.think(s, me) ?? this.out(f, { d: 5, b: 0 });
  }

  private forget(): void {
    this.history = [];
    this.queue = [];
    this.guardUntil = -1;
    this.rolled.clear();
    this.nextThink = 0;
    this.nextGuard = 0;
    this.lastContact = this.lastFrame + 1;
  }

  /** 统计对手爱不爱防：只看已经「看到」的东西（自己的招被防是即时知道的） */
  private watchGuard(s: GameState, me: 0 | 1): void {
    for (const e of s.events) {
      if (e.attacker !== me) continue;
      if (e.kind === 'block') this.guardiness = Math.min(1, this.guardiness + 0.25);
      if (e.kind === 'hit') this.guardiness *= 0.6;
    }
    const seen = this.history[Math.max(0, this.history.length - 1 - this.p.params.reactionFrames)];
    const so = seen.fighters[me === 0 ? 1 : 0];
    const f = seen.fighters[me];
    // 对手缩着不动（后退、蹲着、防御硬直）：离得近涨得快，远一点也慢慢涨
    const near = Math.abs(so.x - f.x) / SUB < 200;
    if (near && so.state === 'attack' && so.move?.frame === 0 && !MOVES[so.move.id]?.grab) {
      this.pokiness = Math.min(1, this.pokiness + 0.3);
      const gap = seen.frame - this.lastPoke;
      if (this.lastPoke >= 0 && gap < 240) this.pokeGap = this.pokeGap < 0 ? gap : Math.round(this.pokeGap * 0.6 + gap * 0.4);
      this.lastPoke = seen.frame;
    } else this.pokiness *= 0.996;
    if (so.state === 'walkB' || so.state === 'blockstun' || so.state === 'crouch') {
      const near = Math.abs(so.x - f.x) / SUB < 160;
      this.guardiness = Math.min(1, this.guardiness + (near ? 0.01 : 0.003));
    } else {
      this.guardiness *= 0.997;
    }
  }

  private out(f: Fighter, st: Step): number {
    return dirBits(st.d, f.facing) | st.b;
  }

  /** 每个事件只掷一次骰子 */
  private roll(key: string, p: number): boolean {
    let v = this.rolled.get(key);
    if (v === undefined) {
      v = this.rng.chance(p);
      this.rolled.set(key, v);
      if (this.rolled.size > 64) this.rolled.delete(this.rolled.keys().next().value!);
    }
    return v;
  }

  private think(s: GameState, me: 0 | 1): number | null {
    const P = this.p.params;
    const f = s.fighters[me];
    const o = s.fighters[me === 0 ? 1 : 0];
    const b = s.builds[me];
    const ob = s.builds[me === 0 ? 1 : 0];
    const seen = this.history[Math.max(0, this.history.length - 1 - P.reactionFrames)];
    const so = seen.fighters[me === 0 ? 1 : 0];
    const gap = effGap(Math.abs(o.x - f.x) / SUB, b, ob);

    // ---- 被抓住：拆投（像人一样靠预判，反应快的按得早）
    if (f.state === 'thrown') {
      this.queue = [];
      const key = `tech:${s.frame - f.stateFrame}`;
      const at = Math.min(CHAR.throwTech - 2, 1 + Math.trunc(P.reactionFrames / 4));
      return this.roll(key, P.techRate) && f.stateFrame === at ? IN.LP | IN.LK : 0;
    }

    // 自己的招刚收完（例如被防住后）：马上重新决策，不等下一个决策点（投、继续压、或退开）
    const busy = !isActionable(f);
    if (this.wasBusy && !busy && f.state !== 'crouch') this.nextThink = Math.min(this.nextThink, s.frame);
    this.wasBusy = busy;

    // ---- 连段：自己的招碰到对手了（命中或被防），按概率取消接下一招
    if (f.state === 'attack' && f.move?.contact && this.queue.length === 0) {
      const hit = o.state === 'hitstun' || o.state === 'airHit';
      const key = `combo:${f.move.id}:${s.frame - f.move.frame}`;
      if (this.roll(key, hit ? P.comboRate : P.comboRate * this.p.style.pressure * 0.6)) {
        // 衍生技优先：这是这一招设计好的后续
        const fu = this.derived(b, f);
        const next = fu ? null : this.followUp(b, moveOf(b, f.move.id), gap, hit, s, me);
        if (fu) this.queue = fu;
        else if (next) this.queue = this.press(next);
      }
    }

    // ---- 带时间窗的衍生技（盾牌冲锋跑起来以后的滑铲 / 跃击）：冲到跟前了就挑一个，对手蹲着防就跃击（中段）
    if (f.state === 'attack' && f.move && !f.move.contact && this.queue.length === 0 && gap < 140) {
      const mv = f.move;
      const opts = b.followUps
        .map((id) => moveOf(b, id).followUp!)
        .filter((fu) => fu.window && fu.after.includes(mv.id) && mv.frame >= fu.window[0] && mv.frame <= fu.window[1]);
      if (opts.length && this.roll(`window:${mv.id}:${s.frame - mv.frame}`, P.comboRate)) {
        const low = o.crouching && o.state !== 'attack';
        const fu = opts.find((x) => (x.dirs ?? []).includes(8) === low) ?? opts[this.rng.int(0, opts.length - 1)];
        const bit = fu.button === 'P' ? IN.LP : fu.button === 'K' ? IN.LK : IN[fu.button];
        const d = fu.dirs?.includes(8) ? 8 : fu.dirs?.includes(2) ? 2 : (fu.dir ?? 5);
        this.queue = [{ d, b: bit }, { d: 5, b: 0 }];
      }
    }

    // ---- 闪避成功：马上挑一招打回去（够得着、伤害高的）
    if (f.state === 'attack' && f.move?.evaded && this.queue.length === 0) {
      if (this.roll(`evaded:${s.frame - f.move.frame}`, P.punishRate)) {
        const opt = this.options(b, s, me, true)
          .filter((x) => reach(x.m) + BODY + 6 >= gap && !x.m.projectile)
          .sort((x, y) => y.m.damage - x.m.damage)[0];
        if (opt) this.queue = this.press(opt);
      }
    }

    // ---- 空中层：鹰落踢
    const dive = this.airDive(s, me, f, o, b);
    if (dive) {
      this.queue = dive;
      return this.out(f, this.queue.shift()!);
    }

    // ---- 空中层：风舞的空中连段、空中手里剑
    const airPlay = this.queue.length ? null : this.airPlay(s, me, f, o, b, gap);
    if (airPlay) this.queue = airPlay;

    if (this.queue.length) return this.out(f, this.queue.shift()!);

    // 防御硬直里：有防反和能量时按概率用（每次被压制只掷一次），否则一直按着后
    if (f.state === 'blockstun') {
      const gc = this.guards(b, f);
      // 装甲机体（巨像）的防反是它对付贴身压防御的主要手段：更常用
      const gcRate = this.parryRate() * (b.passives.includes('mech_armor') ? 1.2 : 0.5);
      if (gc && this.roll(`gc:${s.frame - f.stateFrame}`, Math.min(0.9, gcRate))) {
        this.queue = this.press(gc);
        return this.out(f, this.queue.shift()!);
      }
      return this.out(f, { d: this.guardLow ? 1 : 4, b: 0 });
    }
    if (!isActionable(f)) return null;

    // 读节奏架当身：对手出招很有规律时，算准下一招判定出来的时候架好（贴到投技距离就不架了，会被投）
    const parry = this.parries(b, s, me, 'mid');
    if (parry && this.pokeGap > 0 && this.pokiness > 0.3 && gap > THROW_RANGE && gap < this.maxReach(ob, s, me === 0 ? 1 : 0) + BODY + 25) {
      const next = this.lastPoke + this.pokeGap;
      // 估计对手的招大约 7 帧出判定；读得准不准看猜招水平
      const err = this.roll(`rhythm:${next}`, P.guessRate) ? 0 : this.rng.int(-8, 8);
      const lead = parry.steps.length - 1 + parry.m.parry![0];
      const until = next + 7 + err - s.frame;
      if (until >= lead + 3 && until <= lead + 5 && this.roll(`parry:rhythm:${next}`, this.parryRate())) {
        this.queue = this.press(parry);
        return this.out(f, this.queue.shift()!);
      }
    }

    // ---- 反应层（看的是 reactionFrames 帧之前的对手）
    // 对手跳过来：预判落点，对空招的发生正好赶上对手落到打击高度时按；来不及就防
    const jump = this.jumpIn(seen, so, ob, f);
    if (jump) {
      const aa = this.antiAir(b, s, me, gap);
      if (aa && this.roll(`aa:${jump.key}`, P.antiAirRate)) {
        const t = jump.framesTo(Math.min(150, top(aa.m) - 10)) - P.reactionFrames;
        if (t > aa.m.startup + 1) return this.out(f, { d: 5, b: 0 });
        if (t >= aa.m.startup - 3) {
          this.queue = this.press(aa);
          return this.out(f, this.queue.shift()!);
        }
      } else if (jump.framesTo(110) - P.reactionFrames > 6) {
        return this.out(f, { d: 5, b: 0 });
      }
    }
    const threat = jump ? { key: jump.key, level: 'high' as const, until: this.lastFrame + 24 } : this.threat(seen, so, ob, f, me, b);
    if (threat?.arrives !== undefined) {
      const dodge = this.dodges(b, s, me);
      if (dodge && this.roll(`evade:${threat.key}`, this.parryRate())) {
        const ev = dodge.m.evade!.frames;
        const t = threat.arrives - P.reactionFrames;
        const lead = dodge.steps.length - 1 + ev[0];
        if (t >= lead && t <= lead + ev[1] - ev[0] - 3) {
          this.queue = this.press(dodge);
          this.guardUntil = -1;
          return this.out(f, this.queue.shift()!);
        }
      }
      // 飞过来的飞行道具：有刃反就转剑打回去（反射帧一开就接得住，长得很，早一点出也行）
      const reflect = threat.key.startsWith('proj:') ? this.specials(b, s, me).find((x) => x.m.reflect) : undefined;
      if (reflect && this.roll(`reflect:${threat.key}`, this.parryRate())) {
        const t = threat.arrives - P.reactionFrames;
        const lead = reflect.steps.length - 1 + reflect.m.reflect![0];
        if (t >= lead && t <= lead + 20) {
          this.queue = this.press(reflect);
          this.guardUntil = -1;
          return this.out(f, this.queue.shift()!);
        }
      }
      // 飞过来的飞行道具：有回受就架起来吸掉（吸收帧长，早一点出也行），吸完自己推波动打回去
      const absorb = threat.key.startsWith('proj:') ? this.specials(b, s, me).find((x) => x.m.absorb) : undefined;
      if (absorb && this.roll(`absorb:${threat.key}`, this.parryRate())) {
        const t = threat.arrives - P.reactionFrames;
        const lead = absorb.steps.length - 1 + absorb.m.absorb!.frames[0];
        if (t >= lead && t <= lead + 30) {
          this.queue = this.press(absorb);
          this.guardUntil = -1;
          return this.out(f, this.queue.shift()!);
        }
      }
      const parry = this.parries(b, s, me, threat.level);
      if (parry && this.roll(`parry:${threat.key}`, this.parryRate())) {
        // 架势在按完指令后（steps - 1 帧）开始，parry 区间内被打到就算成功
        const t = threat.arrives - P.reactionFrames;
        const lead = parry.steps.length - 1 + parry.m.parry![0];
        if (t >= lead && t <= lead + parry.m.parry![1] - parry.m.parry![0] - 2) {
          this.queue = this.press(parry);
          this.guardUntil = -1;
          return this.out(f, this.queue.shift()!);
        }
        // 还早：先按着后等；已经来不及就照常防
        if (t > lead) return this.out(f, { d: threat.level === 'low' ? 1 : 4, b: 0 });
      }
    }
    if (threat) {
      const { key, level, until } = threat;
      if (this.roll(`block:${key}`, P.blockRate)) {
        const right = level === 'low' ? true : level === 'high' ? false : f.state === 'crouch' || this.rng.chance(0.4);
        this.guardLow = this.roll(`guess:${key}`, P.guessRate) ? right : !right;
        // 中段招蹲防也能挡，猜反了也不要紧
        if (level === 'mid') this.guardLow = right;
        this.guardUntil = until;
        return this.out(f, { d: this.guardLow ? 1 : 4, b: 0 });
      }
    }

    // 反打：看到对手出招进入收招，用来得及的招打回去
    const pun = this.punishWindow(so, ob, o);
    if (pun > 0 && this.roll(`punish:${so.move?.id}:${seen.frame - (so.move?.frame ?? 0)}`, P.punishRate)) {
      const opt = this.options(b, s, me, true)
        .filter((x) => x.m.startup <= pun && reach(x.m) + BODY >= gap && !x.m.projectile)
        .sort((x, y) => y.m.damage - x.m.damage)[0];
      if (opt) {
        this.queue = this.press(opt);
        return this.out(f, this.queue.shift()!);
      }
    }

    // 正在防御（预先防御或反应防御）：保持方向。看清对手出的招后上面的反应层可以改成蹲防/站防
    if (s.frame <= this.guardUntil) return this.out(f, { d: this.guardLow ? 1 : 4, b: 0 });

    // 预先防御：对手够得着自己时，有一定概率先按着后
    if (s.frame >= this.nextGuard && gap < this.maxReach(ob, s, me === 0 ? 1 : 0) + BODY + 25) {
      this.nextGuard = s.frame + P.thinkEvery + this.rng.int(0, 4);
      // 已经贴到投技距离了，光按着后只会被投，少防一些、留机会给立回层（投 / 出快招 / 退开）
      const close = gap <= THROW_RANGE + 10 ? 0.5 : 1;
      // 小模型觉得对手马上要出手就多防，觉得不会就少防
      const expect = this.advice?.expectAttack === undefined ? 1 : 0.5 + this.advice.expectAttack;
      if (this.rng.chance(Math.min(1, close * P.blockRate ** 2 * (0.5 + 0.5 * (1 - this.p.style.aggression)) * expect))) {
        // 防守越好守得越久（不会刚举起手就放下）
        this.guardUntil = s.frame + P.thinkEvery + this.rng.int(2, 8) + Math.round(24 * P.blockRate);
        // 不知道对手会出什么：下段比中段（跳攻）常见，多数时候蹲防
        this.guardLow = this.rng.chance(0.25 + 0.65 * P.guessRate);
        this.nextThink = Math.max(this.nextThink, this.guardUntil);
        return this.out(f, { d: this.guardLow ? 1 : 4, b: 0 });
      }
    }

    // ---- 立回层
    if (s.frame < this.nextThink) return null;
    this.nextThink = s.frame + P.thinkEvery + this.rng.int(0, 3);
    this.queue = this.neutral(s, me, gap);
    return this.queue.length ? this.out(f, this.queue.shift()!) : null;
  }

  /** 对手（看到的）正在威胁自己：出招且够得着、跳过来、飞行道具飞过来 */
  private threat(
    seen: Seen,
    so: Fighter,
    ob: FighterBuild,
    f: Fighter,
    me: 0 | 1,
    b: FighterBuild,
  ): { key: string; level: MoveData['level']; until: number; arrives?: number } | null {
    const gap = effGap(Math.abs(so.x - f.x) / SUB, ob, b);
    if (so.move && (so.state === 'attack' || so.state === 'air')) {
      const m = moveOf(ob, so.move.id);
      const left = moveDuration(m, ob) - so.move.frame;
      const activeEnd = m.startup - 1 + m.active;
      if (so.move.frame < activeEnd && reach(m) + BODY + 20 >= gap) {
        const start = seen.frame - so.move.frame;
        // 投技挡不住也当不了；还没出判定的打击记下「从看到的那一帧起还要几帧出判定」
        const arrives = !m.grab && so.move.frame < m.startup - 1 ? m.startup - 1 - so.move.frame : undefined;
        return { key: `${so.move.id}:${start}`, level: so.state === 'air' ? 'high' : m.level, until: this.lastFrame + left + 4, arrives };
      }
    }
    for (const p of seen.projectiles) {
      if (p.owner === me) continue;
      const dx = f.x - p.x;
      if (Math.sign(dx) === Math.sign(p.vx) && Math.abs(dx) / SUB < 280) {
        const arrives = Math.max(0, Math.floor((Math.abs(dx) - 30 * SUB) / Math.abs(p.vx)));
        return { key: `proj:${p.moveId}:${p.life}`, level: 'mid', until: this.lastFrame + Math.ceil(Math.abs(dx) / Math.abs(p.vx)) + 4, arrives };
      }
    }
    return null;
  }

  /**
   * 对手（看到的）跳向自己：返回一个按抛物线预测「还要几帧落到某高度」的函数（从看到的那一帧算起）。
   * 只认真正的跳入（在空中、离得不远、朝自己来或垂直跳）
   */
  private jumpIn(seen: Seen, so: Fighter, ob: FighterBuild, f: Fighter): { key: string; framesTo(h: number): number } | null {
    if (so.state !== 'air' || so.y <= 0) return null;
    const gap = Math.abs(so.x - f.x) / SUB;
    const toward = so.vx === 0 || Math.sign(f.x - so.x) === Math.sign(so.vx);
    if (!toward || gap > 300) return null;
    return {
      key: `jump:${seen.frame - so.stateFrame}`,
      framesTo(h: number): number {
        let y = so.y;
        let vy = so.vy;
        let n = 0;
        // 先过最高点，再落到 h 像素以下
        while (n < 90 && (vy > 0 || y > h * SUB)) {
          y += vy;
          vy -= ob.gravity;
          n++;
        }
        // 水平方向：落下来时离自己太远也打不到
        const x = so.x + so.vx * n;
        return Math.abs(x - f.x) / SUB > 160 ? 999 : n;
      },
    };
  }

  /** 对手（看到的）处于收招中时，现在开始还剩几帧不能动；0 表示没有破绽 */
  private punishWindow(so: Fighter, ob: FighterBuild, o: Fighter): number {
    if (so.state !== 'attack' || !so.move || o.state !== 'attack' || o.move?.id !== so.move.id) return 0;
    const m = moveOf(ob, o.move.id);
    if (o.move.frame < m.startup - 1 + m.active) return 0;
    return moveDuration(m, ob) - o.move.frame;
  }

  /** 对手地面招式的最远距离（不含飞行道具），按构成缓存 */
  private maxReach(ob: FighterBuild, s: GameState, who: 0 | 1): number {
    let r = this.reachCache.get(ob);
    if (r === undefined) {
      r = Math.max(0, ...this.options(ob, s, who).filter((o) => !o.m.projectile).map((o) => reach(o.m)));
      this.reachCache.set(ob, r);
    }
    return r;
  }

  // ---------------------------------------------------------------- 招式与按法

  /** 当前能出的所有招（站/蹲普通技、必杀技、特殊技）。超必杀只在反打和连段里用（supers = true），立回里不乱放 */
  private options(b: FighterBuild, s: GameState, me: 0 | 1, supers = false): Option[] {
    const out: Option[] = [];
    const ownProj = s.projectiles.some((p) => p.owner === me);
    for (const stance of ['stand', 'crouch'] as const) {
      for (const btn of ['LP', 'HP', 'LK', 'HK'] as const) {
        const id = normalsOf(s, me)[stance][btn];
        out.push({ id, habit: `${stance}.${btn}`, m: moveOf(b, id), steps: [{ d: stance === 'crouch' ? 2 : 5, b: BTN[btn] }] });
      }
    }
    for (const x of this.specials(b, s, me)) {
      if (x.m.projectile && ownProj) continue;
      // 空中必杀技（空中层管）、当身（反应层管）不在地面立回里用
      // 回受也归反应层（看到飞行道具才架）
      if (x.m.stance === 'air' || x.m.parry || x.m.evade || x.m.absorb) continue;
      // 变身（誓言觉醒）不打人，立回里看时机开
      if (x.m.super && !supers && !x.m.awaken) continue;
      out.push(x);
    }
    for (const id of b.commands) {
      const m = moveOf(b, id);
      // 空中的特殊技（背刺）归空中层管
      if (m.evade || m.parry || m.stance === 'air') continue;
      if (meterCost(s.fighters[me], m) > s.fighters[me].meter) continue;
      out.push({ id, habit: 'command', m, steps: [{ d: m.command!.dir, b: BTN[m.command!.button] }] });
    }
    // 投技：背后离墙近时用后投把对手扔进墙角
    const f = s.fighters[me];
    const behind = f.facing === 1 ? f.x / SUB : STAGE_WIDTH - f.x / SUB;
    const back = behind < 220;
    out.push({ id: back ? 'throw_b' : 'throw_f', habit: 'throw', m: moveOf(b, back ? 'throw_b' : 'throw_f'), steps: [{ d: back ? 4 : 5, b: IN.LP | IN.LK }] });
    return out;
  }

  /** 已解锁的必杀技（搓招）及其按法 */
  private specials(b: FighterBuild, s: GameState, me: 0 | 1): Option[] {
    // 超必杀：能量不够的不算（同一个指令能量不够时游戏会放普通必杀技，这里干脆不考虑）
    const meter = s.fighters[me].meter;
    const f = s.fighters[me];
    return b.specials.filter((id) => meterCost(f, moveOf(b, id)) <= meter && !(moveOf(b, id).awaken && (f.awaken ?? 0) > 0)).map((id) => {
      const m = moveOf(b, id);
      const digits = [...m.motion!.input].map(Number);
      const btn = m.motion!.button === 'P' ? (m.damage > 80 ? IN.HP : IN.LP) : m.damage > 80 ? IN.HK : IN.LK;
      return { id, habit: 'special' as const, m, steps: digits.map((d, i) => ({ d, b: i === digits.length - 1 ? btn : 0 })) };
    });
  }

  /** 能接住这个段位的当身（必杀技或特殊技） */
  private parries(b: FighterBuild, s: GameState, me: 0 | 1, level: MoveData['level']): Option | undefined {
    const ok = (m: MoveData) => !!m.parry && (!m.parryLevels || m.parryLevels.includes(level));
    return this.specials(b, s, me).find((x) => ok(x.m)) ?? this.commandOpts(b).find((x) => ok(x.m));
  }

  /** 闪避招 */
  private dodges(b: FighterBuild, s: GameState, me: 0 | 1): Option | undefined {
    // 要能量的闪避（瞬身半格）能量不够就不考虑
    const f = s.fighters[me];
    return this.commandOpts(b).find((x) => x.m.evade && meterCost(f, x.m) <= f.meter) ?? this.specials(b, s, me).find((x) => x.m.evade);
  }

  private commandOpts(b: FighterBuild): Option[] {
    return b.commands.filter((id) => moveOf(b, id).stance !== 'air').map((id) => {
      const m = moveOf(b, id);
      return { id, habit: 'command' as const, m, steps: [{ d: m.command!.dir, b: BTN[m.command!.button] }] };
    });
  }

  /** 能量够用、能化解刚防住的这一下（段位对得上）的防反 */
  private guards(b: FighterBuild, f: Fighter): Option | undefined {
    for (const id of b.guards) {
      const m = moveOf(b, id);
      if (f.meter < m.guardCancel!) continue;
      if (!guardLevelOk(m, f)) continue;
      if (m.command) return { id, habit: 'command', m, steps: [{ d: m.command.dir, b: BTN[m.command.button] }] };
      if (m.motion) {
        const digits = [...m.motion.input].map(Number);
        const btn = m.motion.button === 'P' ? IN.HP : IN.HK;
        return { id, habit: 'special', m, steps: digits.map((d, i) => ({ d, b: i === digits.length - 1 ? btn : 0 })) };
      }
    }
    return undefined;
  }

  /** 看到攻击时改用当身的概率：防守好的、爱用必杀技的更常用 */
  private parryRate(): number {
    return Math.min(0.9, this.p.params.blockRate * 0.55 * this.p.habits.special);
  }

  /**
   * 空中下冲：跳起后、还没出过空中攻击时，推算「现在开始搓招，冲下去落在哪」。
   * 落点在对手身前（踢腿正好扫到对手）就按概率出；每次跳跃只掷一次骰子（在第一次够得着时）。
   */
  private airDive(s: GameState, me: 0 | 1, f: Fighter, o: Fighter, b: FighterBuild): Step[] | null {
    if (f.state !== 'air' || f.move || f.airActionUsed || o.y > 0) return null;
    const opt = this.specials(b, s, me).find((x) => x.m.stance === 'air' && x.m.dive);
    if (!opt) return null;
    const m = opt.m;
    // 按完指令（steps 帧）后出招，再过 startup - 1 帧开始下冲；之前照常抛物线
    let x = f.x;
    let y = f.y;
    let vy = f.vy;
    for (let n = 0; n < opt.steps.length - 1 + m.startup; n++) {
      x += f.vx;
      y += vy;
      vy -= b.gravity;
    }
    if (y < 30 * SUB) return null;
    const t = y / m.dive!.vy;
    const land = x + m.dive!.vx * f.facing * t;
    // 对手在落点前方多远（像素）：踢腿判定在脚前 26~72，对手受击框半宽约 BODY
    const ahead = ((o.x - land) * f.facing) / SUB;
    if (ahead < 10 || ahead > 70) return null;
    const st = this.p.style;
    if (!this.roll(`dive:${s.frame - f.stateFrame}`, Math.min(0.95, (0.35 + 0.5 * st.aggression) * this.p.habits.special))) return null;
    return this.press(opt);
  }

  /**
   * 空中层（被动「风舞」/ 空中飞行道具）：
   * - 空中的招打中了：按 轻拳 → 轻脚 → 重拳 → 重脚 的顺序取消接下一个键，键用完了接空中必杀技（手里剑、鹰落踢）；
   * - 这一跳的招收完了、还能出：对手就在身边就再出一招；
   * - 离得远、快到最高点：甩一枚空中手里剑。
   * 每个时机只掷一次骰子
   */
  private airPlay(s: GameState, me: 0 | 1, f: Fighter, o: Fighter, b: FighterBuild, gap: number): Step[] | null {
    if (f.state !== 'air' || !canAirAct(f, b)) return null;
    const dance = b.passives.includes('air_dance');
    const used = (id: string) => !!f.airUsed?.includes(id);
    const airSp = this.specials(b, s, me).filter((x) => x.m.stance === 'air' && !x.m.super && !used(x.id));
    // 跳过对手头顶了（对手在身后、够得着）：转身打背后的招（背刺：空中 ← + 拳；或者判定在身后的必杀技）
    const behind = (o.x - f.x) * f.facing < 0;
    const turnId = b.commands.find((id) => moveOf(b, id).stance === 'air' && moveOf(b, id).turnAround && !used(id));
    const backSp = turnId ? undefined : airSp.find((x) => x.m.reverse);
    if (!f.move && (turnId || backSp) && behind && gap < 90 && f.y > 20 * SUB) {
      if (this.roll(`backhit:${s.frame - f.stateFrame}`, Math.min(0.9, (0.4 + this.p.style.aggression * 0.4) * this.p.habits.special))) {
        if (backSp) return this.press(backSp);
        const c = moveOf(b, turnId!).command!;
        return [{ d: c.dir, b: BTN[c.button] }, { d: 5, b: 0 }];
      }
    }
    const star = airSp.find((x) => x.m.projectile);
    const ownShot = s.projectiles.some((p) => p.owner === me);
    const tap = (btn: ButtonName): Step[] => [{ d: 5, b: BTN[btn] }, { d: 5, b: 0 }];
    if (f.move) {
      const cur = moveOf(b, f.move.id);
      if (!dance || !f.move.hit || cur.special) return null;
      if (!this.roll(`aircombo:${f.move.id}:${s.frame - f.move.frame}`, this.p.params.comboRate)) return null;
      const next = (['LP', 'LK', 'HP', 'HK'] as ButtonName[]).find((k) => b.normals.air[k] && !used(b.normals.air[k]!));
      // 次数快用完了就拿必杀技收尾
      const last = (f.airActs ?? 1) >= CHAR.airDanceActs - 1;
      if (next && !last) return tap(next);
      const ender = (!ownShot && star) || airSp.find((x) => x.m.dive) || null;
      return ender ? this.press(ender) : next ? tap(next) : null;
    }
    if (dance && f.airActionUsed && gap < 70 && !behind && (o.y > 0 || f.y < 90 * SUB)) {
      const k = (o.y > 0 ? (['LP', 'LK', 'HP', 'HK'] as ButtonName[]) : (['HK', 'HP', 'LK', 'LP'] as ButtonName[])).find((x) => b.normals.air[x] && !used(b.normals.air[x]!));
      if (k && this.roll(`airagain:${s.frame - f.stateFrame}:${f.airActs ?? 0}`, 0.5 + this.p.style.aggression * 0.4)) return tap(k);
      return null;
    }
    // 扑袭：跳到够高了、对手站在前面不远，扑过去（落在身后接着打）
    const pounce = airSp.find((x) => x.m.leap && x.m.minHeight);
    if (pounce && !behind && o.y === 0 && gap > 80 && gap < 220 && f.y >= (pounce.m.minHeight! + 15) * SUB) {
      const p = Math.min(0.85, (0.3 + this.p.style.aggression * 0.4) * this.p.habits.special);
      if (this.roll(`airpounce:${s.frame - f.stateFrame}`, p)) return this.press(pounce);
    }
    if (star && !ownShot && gap > 150 && f.vy <= 200 && f.y > 80 * SUB) {
      const p = Math.min(0.9, (0.25 + this.p.style.range * 0.6) * this.p.habits.special);
      if (this.roll(`airstar:${s.frame - f.stateFrame}:${f.airActs ?? 0}`, p)) return this.press(star);
    }
    return null;
  }

  /** 按一个招的输入序列：搓招可能失误（漏掉中间一个方向），按完松开一帧 */
  private press(o: Option): Step[] {
    let steps = o.steps.map((x) => ({ ...x }));
    if (steps.length > 1 && this.rng.chance(this.p.params.motionError)) {
      steps.splice(this.rng.int(1, steps.length - 2), 1);
    }
    // 方向至少按 1 帧，搓招每个方向按 1~2 帧
    steps = steps.flatMap((x) => (x.b || steps.length === 1 ? [x] : this.rng.chance(0.3) ? [x, x] : [x]));
    return [...steps, { d: steps[steps.length - 1].d === 2 ? 2 : 5, b: 0 }];
  }

  /** 当前这招能接的衍生技（打中/碰到的条件满足）：直接按它的键 */
  private derived(b: FighterBuild, f: Fighter): Step[] | null {
    const mv = f.move!;
    for (const id of b.followUps) {
      const fu = moveOf(b, id).followUp!;
      if (!fu.after.includes(mv.id) || ((fu.on ?? 'hit') === 'hit' && !mv.hit)) continue;
      // 带时间窗的（冲锋的滑铲 / 跃击）不在这里接，见上面的时间窗层
      if (fu.window) continue;
      // 没打中才能接的（回旋掌）要等判定结束，这里是刚碰到对手的时候，不接
      if (fu.on === 'miss') continue;
      const bit = fu.button === 'P' ? IN.LP : fu.button === 'K' ? IN.LK : IN[fu.button];
      const d = fu.dir ?? (fu.dirs?.includes(2) ? 2 : fu.dirs?.includes(8) ? 8 : fu.dirs?.[0]) ?? 5;
      return [{ d, b: bit }, { d: 5, b: 0 }];
    }
    return null;
  }

  /** 连段：取消接一招够得着的 */
  private followUp(b: FighterBuild, cur: MoveData, gap: number, hit: boolean, s: GameState, me: 0 | 1): Option | null {
    const cands = this.options(b, s, me, true).filter((x) => {
      if (reach(x.m) + BODY + 6 < gap) return false;
      if (x.m.special) return !!cur.specialCancel;
      return !!cur.cancelInto?.includes(x.habit as NormalSlot) && x.m.startup <= 10;
    });
    if (!cands.length) return null;
    // 打中了挑伤害高的，被防了挑安全的
    const score = (x: Option) =>
      (hit ? x.m.damage / 40 : blockAdv(x.m) / 6) * this.p.habits[x.habit] + this.rng.next() * this.p.params.temperature * 3;
    return cands.reduce((a, c) => (score(c) > score(a) ? c : a));
  }

  /** 对空：挑判定够高、出得快的招，无敌的优先 */
  private antiAir(b: FighterBuild, s: GameState, me: 0 | 1, gap: number): Option | null {
    const score = (x: Option) => {
      const top = Math.max(0, ...x.m.hitboxes.map((h) => h.y + h.h));
      if (top < 140 || x.m.stance === 'crouch' || x.m.projectile) return -1;
      const far = Math.max(0, ...x.m.hitboxes.map((h) => h.x + h.w));
      if (far + 60 < gap) return -1;
      return top / 60 - x.m.startup / 6 + (x.m.invuln ? 2 : 0) + (x.m.launch ? 1 : 0);
    };
    const best = this.options(b, s, me).reduce<[Option | null, number]>((a, x) => {
      const v = score(x);
      return v > a[1] ? [x, v] : a;
    }, [null, 0]);
    return best[0];
  }

  // ---------------------------------------------------------------- 立回

  private neutral(s: GameState, me: 0 | 1, gap: number): Step[] {
    const adv = this.advice;
    // 小模型说的「该多主动」占两份、性格占一份
    const st = adv?.aggression === undefined ? this.p.style : { ...this.p.style, aggression: (this.p.style.aggression + 2 * adv.aggression) / 3 };
    const P = this.p.params;
    const b = s.builds[me];
    // 急躁度：僵持越久、血量落后越多越急，急了就缩短想保持的距离、更想进攻
    const quiet = s.frame - this.lastContact;
    const hpGap = s.fighters[me === 0 ? 1 : 0].hp / s.builds[me === 0 ? 1 : 0].maxHp - s.fighters[me].hp / b.maxHp;
    const urgency = Math.min(1, quiet / (180 + 360 * (1 - st.aggression)) + Math.max(0, hpGap) * (1 - s.timer / (99 * 60)));
    // 对手越爱防，越想贴上去投
    const want = Math.min(P.preferredGap * (1 - 0.6 * urgency), this.guardiness > 0.4 ? THROW_RANGE - 10 : 9999);
    const far = gap - want;
    const hold = (d: number, n: number): Step[] => Array.from({ length: n }, () => ({ d, b: 0 }));
    const dur = () => P.thinkEvery + this.rng.int(2, 8);
    // 重型机体（巨像）跳不起来：不考虑跳的动作。装甲机体全程霸体：不怕换血，一直往前压、不往后退
    const canJump = !b.passives.includes('heavy_frame');
    const tank = b.passives.includes('mech_armor') ? 1 : 0;

    // tags：这个动作算哪几种打法（小模型的建议按这个加权，见 ai/llm/decision.ts）；move：出的是哪一招
    const acts: { score: number; steps: () => Step[]; tags: TacticId[]; move?: string }[] = [
      { score: 0.2 + st.aggression * 0.9 + urgency + (far > 20 ? 0.9 + this.guardiness * 0.8 : -0.6) + tank * 1.2, steps: () => hold(6, dur()), tags: ['rush', 'throw'] },
      { score: 0.1 + (1 - st.aggression) * 0.5 + (far < -30 ? 0.9 : -0.7) - tank, steps: () => hold(4, dur()), tags: ['zone', 'bait'] },
      { score: 0.25 + (1 - st.aggression) * 0.5 + (Math.abs(far) < 40 ? 0.4 : 0), steps: () => hold(this.rng.chance(0.3) ? 2 : 5, dur()), tags: ['turtle', 'bait'] },
    ];
    if (far > 140) acts.push({ score: st.mobility * 1.3 + st.aggression * 0.4, steps: () => [{ d: 6, b: 0 }, { d: 5, b: 0 }, ...hold(6, this.rng.int(10, 30))], tags: ['rush'] });
    if (far < -40 && gap < 180 && !tank) acts.push({ score: st.mobility * 0.9 + (1 - st.aggression) * 0.3, steps: () => [{ d: 4, b: 0 }, { d: 5, b: 0 }, { d: 4, b: 0 }], tags: ['retreat', 'zone'] });
    // 起跳：按住上撑过起跳准备（轻点一下是小跳）
    const jumpHold = (d: number) => hold(d, CHAR.jumpSquat + 1);
    // 跳入：向前跳，过了最高点按空中重攻击
    if (canJump && gap > 110 && gap < 330) {
      acts.push({
        score: st.jumpiness * 1.6 * (gap < 280 ? 1 : 0.4),
        steps: () => {
          const btn = this.rng.chance(0.6) ? IN.HK : IN.HP;
          const delay = CHAR.jumpSquat + Math.round(26 + (gap - 200) / 20) + this.rng.int(-2, 2);
          return [...jumpHold(9), ...hold(5, Math.max(8, delay) - CHAR.jumpSquat), { d: 5, b: btn }];
        },
        tags: ['jump_in'],
      });
    }
    if (canJump && gap < 200) acts.push({ score: st.jumpiness * 0.3, steps: () => jumpHold(this.rng.chance(0.5) ? 8 : 7), tags: ['retreat'] });
    // 小跳压制：贴得比较近时轻点一下上往前小跳，过了最高点出跳轻脚 / 跳重脚（中段，逼对手站着防）
    if (canJump && gap > 60 && gap < 150) {
      acts.push({
        score: (st.aggression * 0.5 + st.pressure * 0.5) * st.jumpiness * 1.2,
        steps: () => [{ d: 9, b: 0 }, ...hold(5, CHAR.jumpSquat + 14 + this.rng.int(-1, 2)), { d: 5, b: this.rng.chance(0.6) ? IN.LK : IN.HK }],
        tags: ['jump_in', 'rush'],
      });
    }
    // 有鹰落踢：远一点也敢跳过去，空中层看准时机下冲
    if (canJump && gap > 160 && gap < 460 && b.specials.some((id) => moveOf(b, id).dive)) {
      acts.push({
        score: (0.6 + st.jumpiness + st.aggression * 0.6) * this.p.habits.special,
        steps: () => [...jumpHold(9), ...hold(5, 40 - CHAR.jumpSquat)],
        tags: ['jump_in'],
      });
    }

    // 超必杀平时不在立回里乱放；小模型明确说「放大招」才把它算进候选
    for (const o of this.options(b, s, me, (adv?.tactic.super ?? 0) > 1.5)) {
      const r = reach(o.m) + BODY;
      let score: number;
      let tags: TacticId[];
      if (o.m.grab) {
        // 投技：只在投得到的距离考虑；对手越爱防越想投（防御挡不住投）
        // 扑过去抓的（血杀）：算上判定期间前冲的距离
        const lunge = o.m.advance && o.m.advance.vx > 0 ? Math.trunc(((Math.min(o.m.advance.to, o.m.startup - 1 + o.m.active) - o.m.advance.from) * o.m.advance.vx) / SUB) : 0;
        if (gap > o.m.grab.range + Math.max(0, lunge) - 6) continue;
        score = 0.2 + this.guardiness * 2.4 + st.aggression * 0.3 + urgency * 0.4;
        tags = ['throw'];
      } else if (o.m.awaken) {
        // 誓言觉醒：离得远、还没变身的时候开（两格能量，options 已经筛过）
        if ((s.fighters[me].awaken ?? 0) > 0 || gap < 200) continue;
        score = 0.7 + st.aggression * 0.6;
        tags = [];
      } else if (o.m.overload) {
        // 过载：拉开距离、还没开着的时候开（花一格能量，options 已经筛过能量够不够）
        if ((s.fighters[me].overload ?? 0) > 0 || gap < 220) continue;
        score = 0.5 + st.aggression * 0.8;
        tags = [];
      } else if (o.m.projectile) {
        score = gap > 200 ? 0.4 + st.range * 1.6 : -1;
        tags = o.m.super ? ['super'] : ['zone'];
      } else if (r >= gap - 4) {
        // 够得着：攻击性高、出得快、伤害高的更想出；被防不安全的按冒险程度扣分
        score = 0.5 + st.aggression * 0.9 + urgency * 0.6 + o.m.damage / 150 - o.m.startup / 25;
        const adv = blockAdv(o.m);
        // 全程霸体的不怕被反打（反打也打不断它），被防住亏一点就不太在意
        if (adv < -4) score -= (1 - st.risk) * Math.min(1.4, -adv / 10) * (tank ? 0.3 : 1);
        // 刚好在最远处戳的招（立回大师的 footsies）
        if (r - gap < 30) score += 0.2;
        // 对手一直在防：打击多半被挡，还会把自己推远，不如贴上去投
        score *= 1 - 0.6 * this.guardiness;
        // 超必杀归「放大招」；刚好够得着的是试探；蹲防 / 站防挡不住的是破防；其余算抢攻
        tags = o.m.super ? ['super'] : o.m.level !== 'mid' ? ['throw', r - gap < 30 ? 'poke' : 'rush'] : [r - gap < 30 ? 'poke' : 'rush'];
      } else continue;
      score *= this.p.habits[o.habit];
      acts.push({ score, steps: () => this.press(o), tags, move: o.id });
    }

    // 按分数加权随机：温度低（水平高）几乎总选最优，温度高更随性
    const best = Math.max(...acts.map((a) => a.score));
    // 小模型的建议：把候选的选中概率乘上权重（只加权，不否决；最多 4 倍 / 四分之一）
    const same = !!adv && adv.band === gapBand(Math.abs(s.fighters[me === 0 ? 1 : 0].x - s.fighters[me].x) / SUB);
    const i = this.rng.weighted(acts.map((a) => Math.exp((a.score - best) / P.temperature) * (adv ? actWeight(adv, a.tags, a.move, same) : 1)));
    return i < 0 ? [] : acts[i].steps();
  }
}

/**
 * 按体格折算的距离：招式数据里的距离都是按标准体格写的，这里把「两人实际隔多远」换算成
 * 「对一个标准体格的出招方、标准体格的靶子来说相当于隔多远」——出招方个子大就等于离得近，靶子胖也等于离得近。
 * 两边都是标准体格时原样返回
 */
export function effGap(px: number, attacker: FighterBuild, target: FighterBuild): number {
  const extra = target.pushHalf - CHAR.pushHalfWidth;
  if (attacker.sizePct === 100 && extra === 0) return px;
  return ((px - extra) * 100) / attacker.sizePct;
}

/** 招式最远能打到哪（像素，相对脚底中心），算上出招前冲 */
export function reach(m: MoveData): number {
  if (m.grab) return m.grab.range - BODY;
  let r = 0;
  for (const h of [...m.hitboxes, ...(m.boxSteps ?? []).flatMap((st) => st.boxes)]) r = Math.max(r, h.x + h.w);
  if (m.projectile) r = Math.max(r, 1000);
  // 分身术：分身自己冲过去打
  if (m.decoy?.kind === 'clone') r = Math.max(r, 400);
  // 跳起来扑过去的（扑袭）：大约是落地前飞出去的一半距离
  if (m.leap) r += Math.trunc((m.leap.vx * m.leap.vy) / CHAR.gravity / SUB);
  if (m.advance && m.advance.vx > 0) {
    const frames = Math.max(0, Math.min(m.advance.to, m.startup - 1 + m.active) - m.advance.from);
    r += (m.advance.vx * frames) / SUB;
  }
  return r;
}

/** 判定框最高处离地多少像素 */
function top(m: MoveData): number {
  return Math.max(0, ...m.hitboxes.map((h) => h.y + h.h));
}

/** 被防后的帧优势（粗略：防御硬直 - 判定剩余与收招） */
export function blockAdv(m: MoveData): number {
  return m.blockstun - (moveTotal(m) - (m.startup - 1));
}
