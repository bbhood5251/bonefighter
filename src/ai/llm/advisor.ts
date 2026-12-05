import { moveOf } from '../../logic/build';
import { SUB } from '../../logic/fixed';
import type { GameState } from '../../logic/types';
import type { Controller } from '../controller';
import type { CpuController } from '../cpu';
import { tr } from '../../i18n/lang';
import { LlmError, MOCK_ENDPOINT, askJev, type JevAnswer, type JevQuestion, type LlmConfig } from './jev';
import { TACTICS, buildQuestions, parseAdvice, tacticMenu, type Advice, type AskContext, type Candidate } from './decision';
import { cacheKey, coarse, eventText, gapBand, setupText, situationKey, situationText, type SituationExtra } from './situation';

// 顾问：管「什么时候问、问回来的还算不算数」（docs/plan-ai-decision.md 第 4.3、4.4 节）。
// 永远不等回答：发出去就返回，规则 AI 照常打，回答到了下一次 tick 才用上。
// 同时只有一个请求在路上；局面没变不重复问；同样的局面一段时间内直接用上次的回答。

/** 问答的后端：现在有 Jev 和演示用的假模型；以后接聊天模型再写一个 */
export interface Backend {
  ask(state: string, questions: Record<string, JevQuestion>, signal: AbortSignal): Promise<Record<string, JevAnswer>>;
}

export class JevBackend implements Backend {
  constructor(private cfg: LlmConfig) {}
  async ask(state: string, questions: Record<string, JevQuestion>, signal: AbortSignal): Promise<Record<string, JevAnswer>> {
    return (await askJev(this.cfg, state, questions, signal)).answers;
  }
}

/**
 * 演示用的假模型（不联网）：隔一段时间按文字里的几个关键词答题，用来不配密钥就看到整条链路，也用来测试。
 * 它不聪明——只是让「小模型说了算」的效果看得见
 */
export class MockBackend implements Backend {
  constructor(private delayMs = 400) {}
  async ask(state: string, questions: Record<string, JevQuestion>, signal: AbortSignal): Promise<Record<string, JevAnswer>> {
    await new Promise<void>((ok, fail) => {
      const t = setTimeout(ok, this.delayMs);
      signal.addEventListener('abort', () => (clearTimeout(t), fail(new LlmError('已取消', 0))), { once: true });
    });
    const has = (...words: string[]) => words.some((w) => state.includes(w));
    const now = state.slice(Math.max(0, state.search(/【局面】|\[Now\]/)));
    const mine = now.split('\n')[1] ?? '';
    const theirs = now.split('\n')[2] ?? '';
    const out: Record<string, JevAnswer> = {};
    const pick = (q: JevQuestion | undefined, want: string[]): JevAnswer | null => {
      if (q?.type !== 'choice') return null;
      const keys = Object.keys(q.criteria);
      const choice = want.find((w) => keys.includes(w)) ?? keys[0];
      const rest = 0.3 / Math.max(1, keys.length - 1);
      return { type: 'choice', choice, confidence: 0.7, probabilities: Object.fromEntries(keys.map((k) => [k, k === choice ? 0.7 : rest])) };
    };
    const losing = /濒死|危险|nearly dead|in danger/.test(mine);
    const foeWeak = /濒死|危险|nearly dead|in danger/.test(theirs);
    const order: string[] = has('爱防守', 'blocks a lot') ? ['throw'] : [];
    if (/背靠版边|back to the wall/.test(mine)) order.push('retreat');
    if (foeWeak) order.push('super', 'rush');
    if (has('全屏', '远（', 'full screen', 'far (')) order.push('zone', 'jump_in');
    if (losing) order.push('bait', 'turtle');
    order.push('poke', 'rush');
    const t = pick(questions.tactic, order);
    if (t) out.tactic = t;
    // 招式：领先就挑伤害高的，落后挑安全的
    const mq = questions.move;
    if (mq?.type === 'choice') {
      const ids = Object.keys(mq.criteria);
      const score = (id: string) => {
        const d = mq.criteria[id];
        return (/伤害高|high damage/.test(d) ? 2 : /伤害中|medium damage/.test(d) ? 1 : 0) * (losing ? 0.5 : 1) + (/被防后安全|safe on block/.test(d) ? (losing ? 2 : 0.5) : 0) + (/出手快|fast/.test(d) ? 0.5 : 0);
      };
      const m = pick(mq, [...ids].sort((a, b) => score(b) - score(a)));
      if (m) out.move = m;
    }
    // 别的选择题（面板里「测试连接」的样本题）：挑第一个
    for (const [id, q] of Object.entries(questions)) {
      const a = out[id] ? null : pick(q, []);
      if (a) out[id] = a;
    }
    if (questions.attack) out.attack = { type: 'noul', noul: /正在出|using "/.test(theirs) ? 0.9 : has('爱抢招', 'attacks a lot') ? 0.7 : 0.3 };
    if (questions.aggression) out.aggression = { type: 'score', score: foeWeak ? 3.4 : losing ? 1.2 : 2.3, confidence: 0.6 };
    return out;
  }
}

export function backendFor(cfg: LlmConfig): Backend {
  return cfg.endpoint === MOCK_ENDPOINT ? new MockBackend() : new JevBackend(cfg);
}

export interface AdvisorOptions {
  /** 两次请求之间至少隔多少帧 */
  minGapFrames?: number;
  /** 建议最多用多少帧（按问的那一帧算） */
  maxAgeFrames?: number;
  /** 同样的局面多少帧内直接用上次的回答 */
  cacheFrames?: number;
  /** 连着失败这么多次就停掉（密钥不对、地址不对之类，再问也没用） */
  maxFails?: number;
}

export interface AdvisorStats {
  asked: number;
  answered: number;
  cached: number;
  failed: number;
  /** 回答没用上（拿不准 / 回来时已经换回合） */
  unused: number;
  totalMs: number;
}

interface Pending {
  frame: number;
  round: number;
  key: string;
  ckey: string;
  ctl: AbortController;
}

const RECENT_FRAMES = 150;
const CACHE_MAX = 300;

export class Advisor {
  readonly stats: AdvisorStats = { asked: 0, answered: 0, cached: 0, failed: 0, unused: 0, totalMs: 0 };
  /** 最近一次失败的原因（显示用）；stopped = 连着失败太多次，不再问了 */
  lastError = '';
  stopped = false;
  private opts: Required<AdvisorOptions>;
  private advice: Advice | null = null;
  /** 现在这份建议是按哪个指纹问的 */
  private adviceKey = '';
  private pending: Pending | null = null;
  private lastAsk = -9999;
  private fails = 0;
  private cache = new Map<string, { frame: number; advice: Advice }>();
  private recent: { frame: number; text: string }[] = [];
  private lastFrame = -1;
  private setup = '';
  private setupFor: unknown = null;

  constructor(
    private backend: Backend,
    opts: AdvisorOptions = {},
  ) {
    this.opts = { minGapFrames: 30, maxAgeFrames: 120, cacheFrames: 900, maxFails: 5, ...opts };
  }

  /** 有请求在路上（「等回答」模式看这个） */
  get waiting(): boolean {
    return !!this.pending;
  }

  /** 现在的建议（过期了就是 null）。只读着显示用 */
  current(s: GameState): Advice | null {
    const a = this.advice;
    if (!a) return null;
    if (a.round !== s.round || s.frame - a.frame > this.opts.maxAgeFrames || s.frame < a.frame) return null;
    return a;
  }

  /**
   * 每帧调一次：记下刚发生的事，该问就问（不阻塞），返回现在还有效的建议。
   * cands = 这一刻立回层能出的招（函数：只有真要问的时候才算）；habits = 规则 AI 统计的对手习惯
   */
  tick(s: GameState, me: 0 | 1, cands: () => Candidate[], habits: SituationExtra = {}): Advice | null {
    if (s.frame < this.lastFrame) this.reset();
    this.lastFrame = s.frame;
    this.note(s, me);
    if (s.phase !== 'fight' && s.phase !== 'intro') {
      this.advice = null;
      return null;
    }
    const adv = this.current(s);
    if (this.shouldAsk(s, me, adv)) this.ask(s, me, cands(), habits);
    return this.current(s);
  }

  /** 放弃在路上的请求、忘掉建议（换比赛时） */
  reset(): void {
    this.pending?.ctl.abort();
    this.pending = null;
    this.advice = null;
    this.recent = [];
    this.lastAsk = -9999;
  }

  private note(s: GameState, me: 0 | 1): void {
    for (const e of s.events) {
      const text = eventText(s, me, e);
      if (text && this.recent[this.recent.length - 1]?.text !== text) this.recent.push({ frame: s.frame, text });
    }
    while (this.recent.length > 3 || (this.recent.length && s.frame - this.recent[0].frame > RECENT_FRAMES)) this.recent.shift();
  }

  private shouldAsk(s: GameState, me: 0 | 1, adv: Advice | null): boolean {
    if (this.stopped || this.pending) return false;
    if (s.frame - this.lastAsk < this.opts.minGapFrames) return false;
    const f = s.fighters[me];
    // 自己倒地 / 挨打时正好提前问「起来以后怎么打」；被 KO 了就不问了
    if (coarse(f) === 'ko' || coarse(s.fighters[me === 0 ? 1 : 0]) === 'ko') return false;
    if (!adv) return true;
    // 局面的指纹变了、或者建议用了一半时间了，就再问
    return situationKey(s, me) !== this.adviceKey || s.frame - adv.frame > this.opts.maxAgeFrames / 2;
  }

  private ask(s: GameState, me: 0 | 1, cands: Candidate[], habits: SituationExtra): void {
    const o = me === 0 ? 1 : 0;
    const f = s.fighters[me];
    const b = s.builds[me];
    const key = situationKey(s, me);
    const extra: SituationExtra = { ...habits, recent: this.recent.map((r) => r.text) };
    const ckey = `${cacheKey(s, me, extra)}|${cands.map((c) => c.id).join(',')}`;
    const band = gapBand(Math.abs(s.fighters[o].x - f.x) / SUB);
    this.lastAsk = s.frame;

    const hit = this.cache.get(ckey);
    if (hit && s.frame - hit.frame <= this.opts.cacheFrames && s.frame >= hit.frame) {
      this.stats.cached++;
      this.advice = { ...hit.advice, frame: s.frame, round: s.round, band, ms: 0, cached: true };
      this.adviceKey = key;
      return;
    }

    const x = f.x / SUB;
    const ctx: AskContext = {
      canZone: b.specials.some((id) => !!moveOf(b, id).projectile) || b.commands.some((id) => !!moveOf(b, id).projectile),
      canSuper: b.specials.some((id) => (moveOf(b, id).super ?? 0) > 0 && moveOf(b, id).super! * 1000 <= f.meter),
      pressured: x < 170 || x > 1110 || f.state === 'blockstun' || f.state === 'hitstun' || f.state === 'knockdown' || f.state === 'getup',
    };
    const questions = buildQuestions(ctx, cands);
    // 设定那一段只在构成变了（换比赛、部位被打坏）时重算
    if (this.setupFor !== s.builds[0] || !this.setup) {
      this.setup = setupText(s, me);
      this.setupFor = s.builds[0];
    }
    const state = `${this.setup}\n${situationText(s, me, extra)}`;
    const p: Pending = { frame: s.frame, round: s.round, key, ckey, ctl: new AbortController() };
    this.pending = p;
    this.stats.asked++;
    const t0 = performance.now();
    this.backend.ask(state, questions, p.ctl.signal).then(
      (answers) => {
        if (this.pending !== p) return;
        this.pending = null;
        this.fails = 0;
        this.lastError = '';
        const ms = Math.round(performance.now() - t0);
        this.stats.answered++;
        this.stats.totalMs += ms;
        const advice = parseAdvice(answers, questions, { frame: p.frame, round: p.round, band }, ms);
        if (!advice) {
          this.stats.unused++;
          return;
        }
        this.advice = advice;
        this.adviceKey = p.key;
        this.cache.set(p.ckey, { frame: p.frame, advice });
        if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
      },
      (e: unknown) => {
        if (this.pending !== p) return;
        this.pending = null;
        if (p.ctl.signal.aborted) return;
        this.stats.failed++;
        this.fails++;
        this.lastError = e instanceof Error ? e.message : String(e);
        // 失败了缓一缓再问；密钥 / 地址不对这种再问也没用，连着几次就停
        this.lastAsk = this.lastFrame + 60 * this.fails;
        if (this.fails >= this.opts.maxFails) this.stopped = true;
      },
    );
  }

  /** 这次问的时候能选的打法（测试 / 显示用） */
  static menu = tacticMenu;
}

/** 画面上那一行「它在想什么」：打法（把握）· 想用的招 · 用时 · 问了几次 */
export function thoughtText(a: Advisor, s: GameState, me: 0 | 1): string {
  const st = a.stats;
  const count = tr(`问 ${st.asked} · 缓存 ${st.cached}${st.failed ? ` · 失败 ${st.failed}` : ''}`, `asked ${st.asked} · cached ${st.cached}${st.failed ? ` · failed ${st.failed}` : ''}`);
  if (a.stopped) return tr(`已停用，按规则打（${a.lastError}）`, `Disabled, playing by rules (${a.lastError})`);
  const adv = a.current(s);
  if (!adv) return `${a.waiting ? tr('在想…', 'thinking…') : a.lastError ? tr(`没问到：${a.lastError}`, `failed: ${a.lastError}`) : tr('按规则打', 'playing by rules')} · ${count}`;
  const parts: string[] = [];
  if (adv.top) parts.push(`${TACTICS[adv.top].name()} ${Math.round(adv.confidence * 100)}%`);
  if (adv.topMove) parts.push(tr(`想用「${moveOf(s.builds[me], adv.topMove).name}」`, `wants "${moveOf(s.builds[me], adv.topMove).name}"`));
  if (adv.aggression !== undefined) parts.push(tr(`主动 ${Math.round(adv.aggression * 100)}%`, `aggression ${Math.round(adv.aggression * 100)}%`));
  if (adv.expectAttack !== undefined) parts.push(tr(`对手要出手 ${Math.round(adv.expectAttack * 100)}%`, `foe attacks ${Math.round(adv.expectAttack * 100)}%`));
  parts.push(adv.cached ? tr('缓存', 'cached') : tr(`${adv.ms} 毫秒`, `${adv.ms} ms`));
  return `${parts.join(' · ')}${a.waiting ? ' …' : ''} · ${count}`;
}

/** 带顾问的电脑：每帧先让顾问看一眼局面，把建议塞给规则 AI，再照常决策 */
export class AdvisedController implements Controller {
  constructor(
    readonly cpu: CpuController,
    readonly advisor: Advisor,
  ) {}

  decide(s: GameState, me: 0 | 1): number {
    this.cpu.advice = this.advisor.tick(s, me, () => this.cpu.candidates(s, me), this.cpu.read());
    return this.cpu.decide(s, me);
  }
}
