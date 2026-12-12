import { describe, expect, it } from 'vitest';
import type { Controller } from '../src/ai/controller';
import { CpuController } from '../src/ai/cpu';
import { AdvisedController, Advisor, MockBackend, backendFor, thoughtText, type Backend } from '../src/ai/llm/advisor';
import { MIN_EDGE, WEIGHT_RANGE, actWeight, buildQuestions, choiceWeights, parseAdvice, tacticMenu, type Advice, type TacticId } from '../src/ai/llm/decision';
import { DEFAULT_LLM, MOCK_ENDPOINT, endpointError, llmReady, type JevAnswer, type JevQuestion } from '../src/ai/llm/jev';
import { cacheKey, describeMove, gapBand, setupText, situationKey, situationText } from '../src/ai/llm/situation';
import { makePersonality } from '../src/ai/personality';
import { MOVES } from '../src/data/moves';
import { DEFAULT_LOADOUTS, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { createGame, hashState, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

// 小模型辅助决策（docs/plan-ai-decision.md）：局面 → 文字、出题、回答 → 权重、请求的节奏、对规则 AI 的影响。

function game(): GameState {
  const s = createGame([loadoutBuild(DEFAULT_LOADOUTS[0]), loadoutBuild(DEFAULT_LOADOUTS[1])]);
  s.phase = 'fight';
  return s;
}
const cpuOf = (seed: string) => new CpuController(makePersonality({ seed, difficulty: 'hard' }));
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

/** 手动放行的假后端：记下每次问了什么，测试里决定什么时候答、答什么 */
class ManualBackend implements Backend {
  calls: { state: string; questions: Record<string, JevQuestion>; ok: (a: Record<string, JevAnswer>) => void; fail: (e: Error) => void }[] = [];
  ask(state: string, questions: Record<string, JevQuestion>): Promise<Record<string, JevAnswer>> {
    return new Promise((ok, fail) => this.calls.push({ state, questions, ok, fail }));
  }
}

const strong = (choice: string, keys: string[], p = 0.8): JevAnswer => ({
  type: 'choice',
  choice,
  confidence: p,
  probabilities: Object.fromEntries(keys.map((k) => [k, k === choice ? p : (1 - p) / (keys.length - 1)])),
});

describe('局面 → 文字', () => {
  it('一段话说清距离、体力、状态，短到可以每秒发几次', () => {
    const s = game();
    const text = `${setupText(s, 0)}\n${situationText(s, 0, { guardiness: 0.8, pokiness: 0.1, recent: ['我方的「重拳」被防住了'] })}`;
    expect(text).toContain('【局面】');
    expect(text).toContain('我方');
    expect(text).toContain('对手');
    expect(text).toContain('爱防守');
    expect(text).toContain('被防住了');
    expect(text.length).toBeLessThan(900);
    // 从另一边看是另一段话
    expect(situationText(s, 1)).not.toBe(situationText({ ...s, fighters: [{ ...s.fighters[0], hp: 100 }, s.fighters[1]] }, 1));
  });

  it('指纹只看大的变化：挪几个像素不变，换了距离档 / 体力档 / 状态才变', () => {
    const s = game();
    const k = situationKey(s, 0);
    s.fighters[0].x += 3 * SUB;
    s.frame += 5;
    expect(situationKey(s, 0)).toBe(k);
    expect(cacheKey(s, 0)).toBe(cacheKey(s, 0));
    s.fighters[0].x = s.fighters[1].x - 60 * SUB;
    expect(situationKey(s, 0)).not.toBe(k);
    // 体力档不算进指纹（掉点血不用重问），但算进缓存的键（残血时的回答不能拿去满血时用）
    const k2 = situationKey(s, 0);
    const c2 = cacheKey(s, 0);
    s.fighters[1].hp = Math.round(s.builds[1].maxHp * 0.1);
    expect(situationKey(s, 0)).toBe(k2);
    expect(cacheKey(s, 0)).not.toBe(c2);
    expect(gapBand(60)).not.toBe(gapBand(300));
  });

  it('招式说明是模型看得懂的一句话，不是帧数表', () => {
    const d = describeMove(MOVES.throw_f);
    expect(d).toMatch(/投/);
    expect(describeMove(Object.values(MOVES).find((m) => m.projectile)!)).toMatch(/飞行道具/);
    for (const m of Object.values(MOVES)) expect(describeMove(m).length).toBeLessThan(90);
  });
});

describe('出题', () => {
  it('打法的选项按现在能不能做来给；只有一招能出就不问「出哪一招」', () => {
    expect(tacticMenu({ canZone: false, canSuper: false, pressured: false })).not.toContain('zone');
    expect(tacticMenu({ canZone: true, canSuper: true, pressured: true })).toEqual(expect.arrayContaining(['zone', 'super', 'retreat']));
    const one = buildQuestions({ canZone: false, canSuper: false, pressured: false }, [{ id: 'throw_f', m: MOVES.throw_f }]);
    expect(Object.keys(one).sort()).toEqual(['aggression', 'attack', 'tactic']);
    const s = game();
    const cands = cpuOf('q').candidates({ ...s, fighters: [{ ...s.fighters[0], x: s.fighters[1].x - 50 * SUB }, s.fighters[1]] }, 0);
    expect(cands.length).toBeGreaterThan(2);
    const q = buildQuestions({ canZone: true, canSuper: false, pressured: false }, cands);
    expect(q.move.type).toBe('choice');
    expect(Object.keys((q.move as { criteria: Record<string, string> }).criteria).length).toBeLessThanOrEqual(8);
    expect(q.aggression.type === 'score' && q.aggression.criteria.length).toBe(5);
  });
});

describe('回答 → 权重', () => {
  const keys = ['rush', 'poke', 'throw', 'turtle'];

  it('概率 × 选项数，夹在 0.25~4；均匀分布（拿不准）这道题不用', () => {
    const w = choiceWeights(strong('throw', keys, 0.85), keys)!;
    expect(w.top).toBe('throw');
    expect(w.weights.throw).toBeCloseTo(3.4);
    expect(w.weights.rush).toBe(WEIGHT_RANGE[0]);
    expect(choiceWeights(strong('throw', keys, 0.3), keys)).toBeNull();
    expect(0.3 * keys.length).toBeLessThan(MIN_EDGE);
  });

  it('没带概率分布就用置信度摊；选了题里没有的选项、类型不对都作废', () => {
    const w = choiceWeights({ type: 'choice', choice: 'poke', confidence: 0.7 }, keys)!;
    expect(w.weights.poke).toBeCloseTo(2.8);
    expect(w.weights.rush).toBeCloseTo(0.4);
    expect(choiceWeights({ type: 'choice', choice: 'fly' }, keys)).toBeNull();
    expect(choiceWeights({ type: 'noul', noul: 1 }, keys)).toBeNull();
    expect(choiceWeights(undefined, keys)).toBeNull();
  });

  it('四道题合成一份建议；全都拿不准就是没有建议', () => {
    const q = buildQuestions({ canZone: true, canSuper: false, pressured: false }, [
      { id: 'throw_f', m: MOVES.throw_f },
      { id: 'st_lp', m: Object.values(MOVES)[0] },
    ]);
    const tk = Object.keys((q.tactic as { criteria: Record<string, string> }).criteria);
    const at = { frame: 10, round: 1, band: 'near' as const };
    const a = parseAdvice(
      { tactic: strong('zone', tk), move: strong('throw_f', ['throw_f', 'st_lp'], 0.9), attack: { type: 'noul', noul: 0.9 }, aggression: { type: 'score', score: 3, confidence: 0.8 } },
      q,
      at,
      120,
    )!;
    expect(a.top).toBe('zone');
    expect(a.topMove).toBe('throw_f');
    expect(a.expectAttack).toBe(0.9);
    expect(a.aggression).toBe(0.75);
    expect(a.ms).toBe(120);
    expect(parseAdvice({ tactic: strong('zone', tk, 0.2), attack: { type: 'noul', noul: 0.5 } }, q, at, 1)).toBeNull();
    expect(parseAdvice({}, q, at, 1)).toBeNull();
    // 只答了是非题也算一份建议
    expect(parseAdvice({ attack: { type: 'noul', noul: 0.1 } }, q, at, 1)!.expectAttack).toBe(0.1);
  });

  it('动作的权重 = 最看好的那种打法 × 招式；换了距离档招式的权重不作数', () => {
    const adv: Advice = { frame: 0, round: 1, band: 'near', tactic: { rush: 0.5, throw: 3 }, move: { throw_f: 2 }, confidence: 0.75, ms: 0 };
    expect(actWeight(adv, ['rush', 'throw'], undefined, true)).toBe(3);
    expect(actWeight(adv, ['throw'], 'throw_f', true)).toBe(6);
    expect(actWeight(adv, ['throw'], 'throw_f', false)).toBe(3);
    expect(actWeight(adv, [], 'other', true)).toBe(1);
    expect(actWeight(adv, ['zone'], undefined, true)).toBe(1);
  });
});

describe('顾问：什么时候问、回答还算不算数', () => {
  it('同时只有一个请求在路上；回答到了才有建议；过期就没了', async () => {
    const be = new ManualBackend();
    const adv = new Advisor(be, { minGapFrames: 30, maxAgeFrames: 120 });
    const s = game();
    const cpu = cpuOf('adv');
    const tick = () => adv.tick(s, 0, () => cpu.candidates(s, 0), cpu.read());
    expect(tick()).toBeNull();
    expect(be.calls.length).toBe(1);
    expect(adv.waiting).toBe(true);
    for (let i = 0; i < 100; i++) {
      s.frame++;
      tick();
    }
    expect(be.calls.length).toBe(1);
    const tk = Object.keys((be.calls[0].questions.tactic as { criteria: Record<string, string> }).criteria);
    be.calls[0].ok({ tactic: strong('rush', tk) });
    await flush();
    expect(adv.waiting).toBe(false);
    s.frame++;
    // 回答是按 100 帧前的局面问的：还在有效期里，用得上
    expect(adv.current(s)!.top).toBe('rush');
    expect(thoughtText(adv, s, 0)).toContain('压上去');
    s.frame += 200;
    expect(adv.current(s)).toBeNull();
    s.round = 2;
    expect(adv.current(s)).toBeNull();
  });

  it('局面没变不重复问；同样的局面一段时间内直接用上次的回答', async () => {
    const be = new ManualBackend();
    const adv = new Advisor(be, { minGapFrames: 10, maxAgeFrames: 60, cacheFrames: 900 });
    const s = game();
    const tick = () => adv.tick(s, 0, () => [], {});
    tick();
    const tk = Object.keys((be.calls[0].questions.tactic as { criteria: Record<string, string> }).criteria);
    be.calls[0].ok({ tactic: strong('poke', tk) });
    await flush();
    // 有效期的前一半：局面没变，不问
    for (let i = 0; i < 25; i++) {
      s.frame++;
      tick();
    }
    expect(be.calls.length).toBe(1);
    // 过了一半该再问了：局面和上次一样 → 直接用缓存，不发请求
    for (let i = 0; i < 100; i++) {
      s.frame++;
      tick();
    }
    expect(be.calls.length).toBe(1);
    expect(adv.stats.cached).toBeGreaterThan(0);
    expect(adv.current(s)!.cached).toBe(true);
    expect(adv.current(s)!.top).toBe('poke');
  });

  it('连着失败就停掉，之后按规则打', async () => {
    const be = new ManualBackend();
    const adv = new Advisor(be, { minGapFrames: 1, maxFails: 2 });
    const s = game();
    for (let n = 0; n < 2; n++) {
      for (let i = 0; i < 400 && be.calls.length <= n; i++) {
        s.frame++;
        adv.tick(s, 0, () => [], {});
      }
      be.calls[n].fail(new Error('接口返回 401'));
      await flush();
    }
    expect(adv.stopped).toBe(true);
    expect(adv.lastError).toContain('401');
    for (let i = 0; i < 500; i++) {
      s.frame++;
      adv.tick(s, 0, () => [], {});
    }
    expect(be.calls.length).toBe(2);
    expect(thoughtText(adv, s, 0)).toContain('已停用');
  });
});

describe('对规则 AI 的影响', () => {
  /** 每帧塞一份固定的建议（当作刚问到的） */
  class Fixed implements Controller {
    constructor(
      readonly cpu: CpuController,
      private tactic: Advice['tactic'],
    ) {}
    decide(s: GameState, me: 0 | 1): number {
      this.cpu.advice = { frame: s.frame, round: s.round, band: 'mid', tactic: this.tactic, confidence: 0.8, ms: 0 };
      return this.cpu.decide(s, me);
    }
  }
  /** P1 带着这份打法建议打 frames 帧，数它有多少帧在空中 */
  function airFrames(tactic: Advice['tactic'], seed: string): number {
    const s = createGame([loadoutBuild(DEFAULT_LOADOUTS[0]), loadoutBuild(DEFAULT_LOADOUTS[1])]);
    const a = new Fixed(cpuOf(seed), tactic);
    const b = cpuOf(`${seed}-foe`);
    let air = 0;
    for (let t = 0; t < 1500 && s.phase !== 'matchEnd'; t++) {
      step(s, [a.decide(s, 0), b.decide(s, 1)]);
      if (s.fighters[0].y > 0 && s.fighters[0].state !== 'hitstun' && s.fighters[0].state !== 'knockdown') air++;
    }
    return air;
  }

  it('建议「跳入」的时候跳得明显更多（只加权，不是换了一套 AI）', () => {
    const all: TacticId[] = ['rush', 'poke', 'throw', 'zone', 'bait', 'turtle', 'retreat'];
    const want = (jump: number, rest: number) => ({ ...Object.fromEntries(all.map((t) => [t, rest])), jump_in: jump }) as Advice['tactic'];
    let more = 0;
    let less = 0;
    for (const seed of ['j1', 'j2', 'j3', 'j4']) {
      more += airFrames(want(4, 0.25), seed);
      less += airFrames(want(0.25, 1), seed);
    }
    expect(more).toBeGreaterThan(less * 1.5);
  });

  it('没有建议（回答没回来）时和纯规则 AI 一帧不差', () => {
    const run = (wrap: boolean) => {
      const s = createGame([loadoutBuild(DEFAULT_LOADOUTS[0]), loadoutBuild(DEFAULT_LOADOUTS[1])]);
      const mk = (seed: string): Controller => (wrap ? new AdvisedController(cpuOf(seed), new Advisor(new ManualBackend())) : cpuOf(seed));
      const a = mk('same-a');
      const b = mk('same-b');
      for (let t = 0; t < 1200 && s.phase !== 'matchEnd'; t++) step(s, [a.decide(s, 0), b.decide(s, 1)]);
      return hashState(s);
    };
    expect(run(true)).toBe(run(false));
  });

  it('演示用的假模型能把整条链路跑通：问 → 答 → 建议 → 画面上那行字', async () => {
    expect(endpointError(MOCK_ENDPOINT)).toBeNull();
    expect(llmReady({ ...DEFAULT_LLM, enabled: true, endpoint: MOCK_ENDPOINT })).toBe(true);
    expect(llmReady({ ...DEFAULT_LLM, enabled: true })).toBe(false);
    expect(backendFor({ ...DEFAULT_LLM, endpoint: MOCK_ENDPOINT })).toBeInstanceOf(MockBackend);
    const s = createGame([loadoutBuild(DEFAULT_LOADOUTS[0]), loadoutBuild(DEFAULT_LOADOUTS[1])]);
    const adv = new Advisor(new MockBackend(0));
    const a = new AdvisedController(cpuOf('demo'), adv);
    const b = cpuOf('demo-foe');
    let seen = '';
    for (let t = 0; t < 900 && s.phase !== 'matchEnd'; t++) {
      step(s, [a.decide(s, 0), b.decide(s, 1)]);
      if (t % 10 === 0) await flush();
      if (adv.current(s)?.top) seen = thoughtText(adv, s, 0);
    }
    expect(adv.stats.answered).toBeGreaterThan(3);
    expect(adv.stats.failed).toBe(0);
    expect(seen).toMatch(/%/);
  });
});
