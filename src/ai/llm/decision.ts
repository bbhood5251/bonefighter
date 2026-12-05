import type { MoveData } from '../../data/moves';
import { tr } from '../../i18n/lang';
import type { JevAnswer, JevQuestion } from './jev';
import { describeMove, type GapBand } from './situation';

// 出题和读回答（docs/plan-ai-decision.md 第 4 节）。
// 小模型只能在给的选项里挑，所以「决策模板」= 这里出的四道题：
//   tactic     选择题：接下来一两秒用哪种打法
//   move       选择题：现在能出的招里哪一招最合适
//   attack     是非题：对手马上会不会出手
//   aggression 打分题：现在该多主动
// 回答不是命令而是权重：拿去乘规则 AI（ai/cpu.ts 立回层）给各个候选动作的选中概率。

export type TacticId = 'rush' | 'poke' | 'throw' | 'zone' | 'jump_in' | 'bait' | 'turtle' | 'super' | 'retreat';

export const TACTICS: Record<TacticId, { name: () => string; desc: () => string }> = {
  rush: { name: () => tr('压上去', 'Rush'), desc: () => tr('压上去：走近或跑近，用快招抢攻', 'Rush in: close the distance and attack with fast moves') },
  poke: { name: () => tr('试探', 'Poke'), desc: () => tr('试探：站在自己最远的招刚好够得着的地方出招', 'Poke: attack from the edge of my longest reach') },
  throw: { name: () => tr('破防', 'Open up'), desc: () => tr('破防：对手在防，贴上去投，或者用蹲防 / 站防挡不住的招', 'Open them up: they are blocking, so walk in and throw or use an overhead / low') },
  zone: { name: () => tr('牵制', 'Zone'), desc: () => tr('牵制：拉开距离放飞行道具', 'Zone: keep away and throw projectiles') },
  jump_in: { name: () => tr('跳入', 'Jump in'), desc: () => tr('跳入：跳过去从空中进攻', 'Jump in and attack from the air') },
  bait: { name: () => tr('骗招', 'Bait'), desc: () => tr('骗招：站在对手够不着的地方，等他打空再反打', 'Bait: stay just out of reach and punish a whiffed attack') },
  turtle: { name: () => tr('防守', 'Defend'), desc: () => tr('防守：先稳住防好，等机会', 'Defend: block patiently and wait for an opening') },
  super: { name: () => tr('放大招', 'Super'), desc: () => tr('放大招：能量够了，找机会放超必杀', 'Super: I have meter, look for a chance to land a Super') },
  retreat: { name: () => tr('脱身', 'Escape'), desc: () => tr('脱身：被压住了，后跳或跳开离开这个位置', 'Escape: I am under pressure, backdash or jump away') },
};

/** 立回层这一刻能出的一招（ai/cpu.ts 的 candidates 给的） */
export interface Candidate {
  id: string;
  m: MoveData;
}

export interface AskContext {
  /** 有没有飞行道具能放 */
  canZone: boolean;
  /** 能量够放超必杀 */
  canSuper: boolean;
  /** 自己背靠版边，或者正在挨压 */
  pressured: boolean;
}

/** 这一次哪些打法能选 */
export function tacticMenu(ctx: AskContext): TacticId[] {
  const out: TacticId[] = ['rush', 'poke', 'throw', 'jump_in', 'bait', 'turtle'];
  if (ctx.canZone) out.push('zone');
  if (ctx.canSuper) out.push('super');
  if (ctx.pressured) out.push('retreat');
  return out;
}

export const MAX_MOVE_CHOICES = 8;

export function buildQuestions(ctx: AskContext, cands: readonly Candidate[]): Record<string, JevQuestion> {
  const q: Record<string, JevQuestion> = {
    tactic: {
      type: 'choice',
      instructions: tr('我方接下来一两秒用哪种打法最好？', 'Which approach should I take for the next second or two?'),
      criteria: Object.fromEntries(tacticMenu(ctx).map((t) => [t, TACTICS[t].desc()])),
    },
    attack: {
      type: 'noul',
      instructions: tr('对手在接下来半秒内会主动出招吗？', 'Will the opponent attack within the next half second?'),
      criteria: { true: tr('会出招', 'will attack'), false: tr('不会，会防守、移动或者动不了', 'will not: blocking, moving, or unable to act') },
    },
    aggression: {
      type: 'score',
      instructions: tr('我方现在该多主动？', 'How aggressive should I be right now?'),
      criteria: [
        tr('完全防守，不要出手', 'fully defensive, do not attack'),
        tr('偏保守，只在很安全的时候出手', 'cautious, attack only when very safe'),
        tr('攻守各半', 'balanced'),
        tr('偏主动，多出手抢节奏', 'aggressive, keep attacking'),
        tr('全力进攻，不计风险', 'all-out offense regardless of risk'),
      ],
    },
  };
  const list = cands.slice(0, MAX_MOVE_CHOICES);
  // 只有一个候选就不用问了
  if (list.length >= 2) {
    q.move = {
      type: 'choice',
      instructions: tr('现在够得着的这几招里，哪一招最合适？', 'Of the moves that reach right now, which one fits best?'),
      criteria: Object.fromEntries(list.map((c) => [c.id, describeMove(c.m)])),
    };
  }
  return q;
}

export interface Advice {
  /** 按哪一帧的局面问的 */
  frame: number;
  /** 问的时候是第几回合、距离是哪一档（招式的权重换了距离档就不作数） */
  round: number;
  band: GapBand;
  /** 打法 → 权重（1 = 不影响）。没出在题里的打法不在表里 */
  tactic: Partial<Record<TacticId, number>>;
  /** 招式 id → 权重 */
  move?: Record<string, number>;
  /** 0~1：这会儿该多主动（没答 / 拿不准就没有） */
  aggression?: number;
  /** 0~1：对手马上出手的概率 */
  expectAttack?: number;
  /** 最想用的打法、招式（显示用） */
  top?: TacticId;
  topMove?: string;
  /** 打法那道题的把握（最高的概率） */
  confidence: number;
  /** 这次问答花了多少毫秒；从缓存里拿的是 0 */
  ms: number;
  cached?: boolean;
}

/** 权重夹在这个范围：最多把一个候选放大 4 倍、压到四分之一（只加权，不否决） */
export const WEIGHT_RANGE = [0.25, 4] as const;
/** 最高的概率不到「均匀分布的这么多倍」= 模型拿不准，这道题不用 */
export const MIN_EDGE = 1.5;

/**
 * 选择题 → 各选项的权重。概率 × 选项数：均匀分布时都是 1（不影响），再夹到 WEIGHT_RANGE。
 * 回答里没带概率分布就用「选中的那个 + 置信度」摊出来。拿不准、选了不在题里的选项 → null
 */
export function choiceWeights(a: JevAnswer | undefined, options: readonly string[]): { weights: Record<string, number>; top: string; p: number } | null {
  if (!a || a.type !== 'choice' || options.length < 2 || !options.includes(a.choice)) return null;
  const n = options.length;
  let probs: Record<string, number> = {};
  const given = a.probabilities ?? {};
  const sum = options.reduce((t, o) => t + Math.max(0, given[o] ?? 0), 0);
  if (sum > 0) for (const o of options) probs[o] = Math.max(0, given[o] ?? 0) / sum;
  else {
    const c = Math.min(0.99, Math.max(1 / n, a.confidence ?? 0.6));
    probs = Object.fromEntries(options.map((o) => [o, o === a.choice ? c : (1 - c) / (n - 1)]));
  }
  const top = options.reduce((x, o) => (probs[o] > probs[x] ? o : x), options[0]);
  if (probs[top] * n < MIN_EDGE) return null;
  const clamp = (w: number) => Math.min(WEIGHT_RANGE[1], Math.max(WEIGHT_RANGE[0], w));
  return { weights: Object.fromEntries(options.map((o) => [o, clamp(probs[o] * n)])), top, p: probs[top] };
}

/** 回答 → 建议。四道题一道都用不上就是 null（这一轮纯规则 AI） */
export function parseAdvice(
  answers: Record<string, JevAnswer>,
  questions: Record<string, JevQuestion>,
  at: { frame: number; round: number; band: GapBand },
  ms: number,
): Advice | null {
  const opts = (id: string) => {
    const q = questions[id];
    return q?.type === 'choice' ? Object.keys(q.criteria) : [];
  };
  const tactic = choiceWeights(answers.tactic, opts('tactic'));
  const move = choiceWeights(answers.move, opts('move'));
  const atk = answers.attack?.type === 'noul' ? Math.min(1, Math.max(0, answers.attack.noul)) : undefined;
  const sc = answers.aggression;
  const levels = questions.aggression?.type === 'score' ? questions.aggression.criteria.length : 5;
  const agg = sc?.type === 'score' && (sc.confidence === undefined || sc.confidence >= 0.3) ? Math.min(1, Math.max(0, sc.score / (levels - 1))) : undefined;
  // 是非题答 0.5 上下等于没说
  const expectAttack = atk !== undefined && Math.abs(atk - 0.5) >= 0.15 ? atk : undefined;
  if (!tactic && !move && agg === undefined && expectAttack === undefined) return null;
  return {
    ...at,
    tactic: (tactic?.weights ?? {}) as Advice['tactic'],
    ...(move ? { move: move.weights, topMove: move.top } : {}),
    ...(agg !== undefined ? { aggression: agg } : {}),
    ...(expectAttack !== undefined ? { expectAttack } : {}),
    ...(tactic ? { top: tactic.top as TacticId } : {}),
    confidence: tactic?.p ?? 0,
    ms,
  };
}

/**
 * 一个候选动作的权重：它属于哪几种打法（取最看好的那一种）× 它是哪一招。
 * tags 为空 = 和打法无关的动作（不受打法影响）。sameBand = 现在的距离档和问的时候一样（不一样招式的权重不作数）
 */
export function actWeight(adv: Advice, tags: readonly TacticId[], move: string | undefined, sameBand: boolean): number {
  let w = 1;
  if (tags.length) {
    const ws = tags.map((t) => adv.tactic[t]).filter((x): x is number => x !== undefined);
    if (ws.length) w = Math.max(...ws);
  }
  if (move && sameBand && adv.move?.[move] !== undefined) w *= adv.move[move];
  return w;
}
