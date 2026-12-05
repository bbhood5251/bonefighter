import { moveTotal, type MoveData } from '../../data/moves';
import { moveOf, type FighterBuild } from '../../logic/build';
import { SUB } from '../../logic/fixed';
import { STAGE_WIDTH, moveDuration } from '../../logic/sim';
import type { Fighter, GameState, HitEvent } from '../../logic/types';
import { tr } from '../../i18n/lang';

// 局面 → 文字（docs/plan-ai-decision.md 第 3 节）。小模型只看得懂文字，而且回答有限，
// 所以这里把数值都分档成词：同样的局面出同样的文字（能缓存、能做快照测试），整段几百个字。
// 全部是纯函数、只做字符串拼接，一次几十微秒。视角永远是「我方」。

// ---------------------------------------------------------------- 分档

export type GapBand = 'touch' | 'near' | 'mid' | 'far' | 'full';
/** 两人脚底中心的距离（像素）→ 档 */
export function gapBand(px: number): GapBand {
  return px < 75 ? 'touch' : px < 125 ? 'near' : px < 220 ? 'mid' : px < 420 ? 'far' : 'full';
}
const GAP_TEXT: Record<GapBand, () => string> = {
  touch: () => tr('贴身（能投）', 'point blank (throw range)'),
  near: () => tr('近（轻攻击够得着）', 'close (light attacks reach)'),
  mid: () => tr('中（重攻击和长手的招够得着）', 'mid (heavy and long attacks reach)'),
  far: () => tr('远（普通攻击够不着）', 'far (normals do not reach)'),
  full: () => tr('全屏', 'full screen'),
};

/** 体力五档：0 濒死 … 4 充足 */
export function hpBand(hp: number, max: number): number {
  const p = (hp * 100) / max;
  return p >= 80 ? 4 : p >= 55 ? 3 : p >= 35 ? 2 : p >= 15 ? 1 : 0;
}
const HP_TEXT = [
  () => tr('濒死', 'nearly dead'),
  () => tr('危险', 'in danger'),
  () => tr('一半', 'about half'),
  () => tr('较多', 'healthy'),
  () => tr('充足', 'full'),
];

function meterText(meter: number): string {
  const half = Math.trunc(meter / 500);
  return [tr('0', '0'), tr('半格', 'half a bar'), tr('1 格', '1 bar'), tr('1 格半', '1.5 bars'), tr('2 格', '2 bars')][Math.min(4, half)];
}

/** 粗粒度的状态：指纹和文字都用 */
export type Coarse = 'free' | 'crouch' | 'air' | 'attack' | 'stun' | 'down' | 'ko';
export function coarse(f: Fighter): Coarse {
  switch (f.state) {
    case 'air':
    case 'jumpSquat':
      return f.move ? 'attack' : 'air';
    case 'attack':
      return 'attack';
    case 'hitstun':
    case 'blockstun':
    case 'airHit':
    case 'thrown':
      return 'stun';
    case 'knockdown':
    case 'getup':
      return 'down';
    case 'ko':
      return 'ko';
    case 'crouch':
      return 'crouch';
    default:
      return 'free';
  }
}

/** 还要多少帧才能行动（0 = 现在就能动） */
export function freeIn(f: Fighter, b: FighterBuild): number {
  if (f.state === 'attack' && f.move) return Math.max(1, moveDuration(moveOf(b, f.move.id), b) - f.move.frame);
  if (f.state === 'hitstun' || f.state === 'blockstun' || f.state === 'knockdown' || f.state === 'getup') return Math.max(1, f.stun);
  if (f.state === 'airHit' || f.state === 'thrown' || f.state === 'ko') return 40;
  return 0;
}

function stateText(f: Fighter, b: FighterBuild): string {
  if (f.state === 'attack' && f.move) {
    const m = moveOf(b, f.move.id);
    const fr = f.move.frame;
    const phase = fr < m.startup - 1 ? tr('还没出判定', 'starting up') : fr < m.startup - 1 + m.active ? tr('判定中', 'active') : tr('收招中', 'recovering');
    return tr(`正在出「${m.name}」（${phase}，还要 ${freeIn(f, b)} 帧才能动）`, `using "${m.name}" (${phase}, ${freeIn(f, b)} frames until free)`);
  }
  switch (f.state) {
    case 'air':
    case 'jumpSquat':
      return f.vy > 0 || f.state === 'jumpSquat' ? tr('跳在空中（上升）', 'jumping (rising)') : tr('跳在空中（下落）', 'jumping (falling)');
    case 'hitstun':
      return tr(`挨打硬直（还要 ${f.stun} 帧）`, `in hitstun (${f.stun} frames)`);
    case 'blockstun':
      return tr(`防御硬直（还要 ${f.stun} 帧）`, `in blockstun (${f.stun} frames)`);
    case 'airHit':
      return tr('被打飞在空中', 'launched');
    case 'thrown':
      return tr('被抓住', 'being thrown');
    case 'knockdown':
      return tr('倒地', 'knocked down');
    case 'getup':
      return tr('正在起身', 'getting up');
    case 'ko':
      return tr('被击倒（KO）', 'KO');
    case 'crouch':
      return tr('蹲着，可以行动', 'crouching, free to act');
    case 'run':
      return tr('向前跑', 'running forward');
    case 'walkF':
      return tr('向前走', 'walking forward');
    case 'walkB':
      return tr('向后退（按着防御）', 'walking back (holding guard)');
    case 'backdash':
      return tr('后跳中', 'backdashing');
    default:
      return tr('站立，可以行动', 'standing, free to act');
  }
}

// ---------------------------------------------------------------- 招式说明（从帧数据现算）

const BODY = 28;

/** 招式最远打到哪（像素）。和 ai/cpu.ts 的 reach 一个算法的简化版（这里只用来分档） */
export function moveReach(m: MoveData): number {
  if (m.projectile) return 1000;
  if (m.grab) return m.grab.range;
  let r = 0;
  for (const h of [...m.hitboxes, ...(m.boxSteps ?? []).flatMap((st) => st.boxes)]) r = Math.max(r, h.x + h.w);
  if (m.advance && m.advance.vx > 0) r += (m.advance.vx * Math.max(0, Math.min(m.advance.to, m.startup - 1 + m.active) - m.advance.from)) / SUB;
  return r + BODY;
}

/** 被防后的帧优势（粗略） */
function blockAdv(m: MoveData): number {
  return m.blockstun - (moveTotal(m) - (m.startup - 1));
}

/** 招式是哪一类 */
export function moveKind(m: MoveData): string {
  if (m.super) return tr(`超必杀（${m.super} 格能量）`, `Super (${m.super} bar${m.super > 1 ? 's' : ''})`);
  if (m.grab) return m.motion || m.command ? tr('指令投', 'command throw') : tr('投', 'throw');
  if (m.projectile) return m.projectile.trap ? tr('陷阱', 'trap') : tr('飞行道具', 'projectile');
  if (m.parry) return tr('当身', 'counter stance');
  if (m.evade) return tr('闪避', 'dodge');
  const top = Math.max(0, ...m.hitboxes.map((h) => h.y + h.h));
  if ((m.invuln || m.launch) && top >= 150) return tr('对空', 'anti-air');
  if (m.advance && m.advance.vx > 0) return tr('突进', 'rushing attack');
  if (m.motion) return tr('必杀技', 'special');
  if (m.command) return tr('特殊技', 'command normal');
  return tr('普通技', 'normal');
}

/** 一招一句话：给小模型当选项说明。例：「裂爪突：突进，发生中等，够得着中距离，伤害中，被防后有破绽」 */
export function describeMove(m: MoveData): string {
  const parts: string[] = [moveKind(m)];
  if (m.grab) {
    parts.push(tr('防不住，要贴身', 'unblockable, needs point blank'));
  } else if (!m.parry && !m.evade) {
    parts.push(m.startup <= 6 ? tr('出手快', 'fast') : m.startup <= 12 ? tr('出手中等', 'medium speed') : tr('出手慢', 'slow'));
    if (!m.projectile) parts.push(tr(`够得着${GAP_SHORT[gapBand(moveReach(m) - 1)]()}`, `reaches ${GAP_SHORT[gapBand(moveReach(m) - 1)]()}`));
  }
  if (m.damage > 0) parts.push(m.damage < 50 ? tr('伤害低', 'low damage') : m.damage < 110 ? tr('伤害中', 'medium damage') : tr('伤害高', 'high damage'));
  if (m.level === 'high' && !m.grab) parts.push(tr('中段（蹲防挡不住）', 'overhead (beats crouch guard)'));
  if (m.level === 'low') parts.push(tr('下段（站防挡不住）', 'low (beats standing guard)'));
  if (m.unblockable) parts.push(tr('防不住', 'unblockable'));
  if (m.launch) parts.push(tr('击飞', 'launches'));
  else if (m.knockdown) parts.push(tr('击倒', 'knocks down'));
  if (m.invuln) parts.push(tr('起手无敌', 'invincible startup'));
  if (m.hitboxes.length && !m.grab && !m.projectile) {
    const adv = blockAdv(m);
    parts.push(adv >= -4 ? tr('被防后安全', 'safe on block') : adv >= -12 ? tr('被防后有破绽', 'punishable on block') : tr('被防或打空破绽很大', 'very punishable if blocked or whiffed'));
  }
  if (m.cost) parts.push(tr(`花 ${m.cost / 1000} 格能量`, `costs ${m.cost / 1000} bar`));
  return `${m.name}${tr('：', ': ')}${parts.join(tr('，', ', '))}`;
}
const GAP_SHORT: Record<GapBand, () => string> = {
  touch: () => tr('贴身', 'point blank'),
  near: () => tr('近距离', 'close range'),
  mid: () => tr('中距离', 'mid range'),
  far: () => tr('远距离', 'long range'),
  full: () => tr('全屏', 'full screen'),
};

// ---------------------------------------------------------------- 设定（一场比赛不变）

function profile(b: FighterBuild): string {
  const normals = [...Object.values(b.normals.stand), ...Object.values(b.normals.crouch)].map((id) => moveReach(moveOf(b, id)));
  const arm = Math.max(0, ...normals);
  const out = [
    arm >= 150 ? tr('手长', 'long reach') : arm >= 115 ? tr('手长中等', 'average reach') : tr('手短', 'short reach'),
    b.speedPct >= 112 ? tr('速度快', 'fast') : b.speedPct <= 90 ? tr('速度慢', 'slow') : tr('速度中等', 'average speed'),
    b.dmgPct >= 118 ? tr('力气大', 'hits hard') : b.dmgPct <= 92 ? tr('力气小', 'hits light') : '',
    b.maxHp >= 1120 ? tr('耐打', 'tanky') : b.maxHp <= 940 ? tr('不耐打', 'fragile') : '',
  ].filter(Boolean);
  const moves = [...b.specials, ...b.commands.filter((id) => !moveOf(b, id).chain)].slice(0, 7).map((id) => {
    const m = moveOf(b, id);
    return `${m.name}（${moveKind(m)}）`;
  });
  const sep = tr('、', ', ');
  return `${out.join(tr('，', ', '))}${tr('。会：', '. Moves: ')}${moves.length ? moves.join(sep) : tr('只有普通技', 'normals only')}${tr('。', '.')}`;
}

/** 双方的打法。一场比赛里不变（部位被打坏丢了招会变），放在最前面 */
export function setupText(s: GameState, me: 0 | 1): string {
  const o = me === 0 ? 1 : 0;
  return tr(`【设定】我方：${profile(s.builds[me])}\n对手：${profile(s.builds[o])}`, `[Setup] Me: ${profile(s.builds[me])}\nOpponent: ${profile(s.builds[o])}`);
}

// ---------------------------------------------------------------- 刚才发生的事

/** 一帧里的事件 → 一句话（和我方无关紧要的不记，返回 null） */
export function eventText(s: GameState, me: 0 | 1, e: HitEvent): string | null {
  const mine = e.attacker === me;
  const name = e.move ? (moveOf(s.builds[e.attacker], e.move)?.name ?? '') : '';
  const q = name ? tr(`「${name}」`, `"${name}"`) : '';
  switch (e.kind) {
    case 'hit':
      return mine ? tr(`我方${q}打中了`, `my ${q} hit`.replace('  ', ' ')) : tr(`我方挨了对手的${q}`, `I got hit by ${q || 'an attack'}`);
    case 'block':
    case 'justguard':
      return mine ? tr(`我方${q}被防住`, `my ${q} was blocked`.replace('  ', ' ')) : tr(`我方防住了对手的${q}`, `I blocked ${q || 'an attack'}`);
    case 'grab':
      return mine ? tr('我方投中了', 'I landed a throw') : tr('我方被投了', 'I got thrown');
    case 'tech':
      return tr('投被拆了', 'a throw was teched');
    case 'parry':
      return mine ? tr('我方当身接住了', 'my counter stance caught an attack') : tr('我方的招被对手当身接住', 'my attack was countered');
    case 'evade':
      return mine ? tr('我方的招被躲开', 'my attack was dodged') : tr('我方躲开了对手的招', 'I dodged an attack');
    default:
      return null;
  }
}

// ---------------------------------------------------------------- 局面

export interface SituationExtra {
  /** 最近发生的事（eventText 的句子，从旧到新） */
  recent?: readonly string[];
  /** 对手的习惯（规则 AI 统计的，0~1） */
  guardiness?: number;
  pokiness?: number;
}

function cornered(f: Fighter): boolean {
  const x = f.x / SUB;
  return x < 170 || x > STAGE_WIDTH - 170;
}

/** 谁先动：正 = 我方先能动这么多帧 */
export function initiative(s: GameState, me: 0 | 1): number {
  const o = me === 0 ? 1 : 0;
  return freeIn(s.fighters[o], s.builds[o]) - freeIn(s.fighters[me], s.builds[me]);
}

/** 每次都变的那一段 */
export function situationText(s: GameState, me: 0 | 1, extra: SituationExtra = {}): string {
  const o = me === 0 ? 1 : 0;
  const f = s.fighters[me];
  const of = s.fighters[o];
  const b = s.builds[me];
  const ob = s.builds[o];
  const gap = Math.abs(of.x - f.x) / SUB;
  const secs = Math.ceil(s.timer / 60);
  const pc = (x: Fighter, bb: FighterBuild) => Math.round((x.hp * 100) / bb.maxHp);
  const lines: string[] = [];
  lines.push(tr(`【局面】第 ${s.round} 回合，剩 ${secs} 秒，我方 ${f.roundWins} 胜 ${of.roundWins} 负。`, `[Now] Round ${s.round}, ${secs}s left, I have won ${f.roundWins} and lost ${of.roundWins}.`));
  const side = (x: Fighter, bb: FighterBuild, who: string) =>
    tr(
      `${who}：体力${HP_TEXT[hpBand(x.hp, bb.maxHp)]()}（${pc(x, bb)}%），能量 ${meterText(x.meter)}，${stateText(x, bb)}${cornered(x) ? '，背靠版边' : ''}。`,
      `${who}: health ${HP_TEXT[hpBand(x.hp, bb.maxHp)]()} (${pc(x, bb)}%), meter ${meterText(x.meter)}, ${stateText(x, bb)}${cornered(x) ? ', back to the wall' : ''}.`,
    );
  lines.push(side(f, b, tr('我方', 'Me')));
  lines.push(side(of, ob, tr('对手', 'Opponent')));
  const ini = initiative(s, me);
  const first = ini > 2 ? tr(`我方先动（早 ${ini} 帧）`, `I act first (+${ini} frames)`) : ini < -2 ? tr(`对手先动（早 ${-ini} 帧）`, `opponent acts first (+${-ini} frames)`) : tr('双方同时能动', 'both can act');
  const behind = (of.x - f.x) * f.facing < 0;
  lines.push(tr(`距离：${GAP_TEXT[gapBand(gap)]()}${behind ? '，对手在我方身后' : ''}。${first}。`, `Distance: ${GAP_TEXT[gapBand(gap)]()}${behind ? ', opponent is behind me' : ''}. ${first}.`));
  const shot = s.projectiles.find((p) => p.owner === o && p.vx !== 0 && (f.x - p.x) * p.vx > 0);
  if (shot) {
    const t = Math.round(Math.abs(f.x - shot.x) / Math.abs(shot.vx));
    lines.push(tr(`对手的飞行道具正飞过来，大约 ${t} 帧后到。`, `An opponent projectile is incoming, about ${t} frames away.`));
  }
  if (extra.recent?.length) lines.push(tr(`【刚才】${extra.recent.join('；')}。`, `[Just now] ${extra.recent.join('; ')}.`));
  const habits: string[] = [];
  if ((extra.guardiness ?? 0) > 0.4) habits.push(tr('爱防守', 'blocks a lot'));
  if ((extra.pokiness ?? 0) > 0.4) habits.push(tr('爱抢招', 'attacks a lot at range'));
  if (habits.length) lines.push(tr(`【对手习惯】${habits.join('，')}。`, `[Opponent habits] ${habits.join(', ')}.`));
  return lines.join('\n');
}

/**
 * 局面的粗粒度指纹：决定「一个建议还成不成立」的那几项（距离档、双方大状态、谁先动、版边、能量整格数）。
 * 指纹没变就不用再问；指纹加上体力档、对手习惯就是缓存的键
 */
export function situationKey(s: GameState, me: 0 | 1): string {
  const o = me === 0 ? 1 : 0;
  const f = s.fighters[me];
  const of = s.fighters[o];
  const ini = initiative(s, me);
  return [
    gapBand(Math.abs(of.x - f.x) / SUB),
    coarse(f),
    coarse(of),
    ini > 2 ? '+' : ini < -2 ? '-' : '=',
    cornered(f) ? 'c' : '',
    cornered(of) ? 'C' : '',
    Math.trunc(f.meter / 1000),
  ].join('|');
}

export function cacheKey(s: GameState, me: 0 | 1, extra: SituationExtra = {}): string {
  const o = me === 0 ? 1 : 0;
  return `${situationKey(s, me)}|${hpBand(s.fighters[me].hp, s.builds[me].maxHp)}${hpBand(s.fighters[o].hp, s.builds[o].maxHp)}|${(extra.guardiness ?? 0) > 0.4 ? 'g' : ''}${(extra.pokiness ?? 0) > 0.4 ? 'p' : ''}`;
}
