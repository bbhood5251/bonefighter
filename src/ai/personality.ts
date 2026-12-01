import { Rng } from './rng';
import { isEn, tr } from '../i18n/lang';

// 电脑性格：种子 → 一组 0~1 的特性 → 具体的 AI 参数。
// 风格（打法）由种子决定；水平（反应/防御/对空/连段/搓招）由难度定基准，种子只带来小幅天赋差异。
// 所以同一个种子在不同难度下是「同一个人」，只是打得好坏不同。

export type Difficulty = 'easy' | 'normal' | 'hard' | 'master';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard', 'master'];
export const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: tr('简单', 'Easy'), normal: tr('普通', 'Normal'), hard: tr('困难', 'Hard'), master: tr('大师', 'Master') };
const SKILL_BASE: Record<Difficulty, number> = { easy: 0.2, normal: 0.52, hard: 0.74, master: 0.94 };

/** 打法风格，0~1 */
export interface Style {
  /** 攻击性：主动逼近出招，还是等对方来 */
  aggression: number;
  /** 距离偏好：0 贴身，1 远距离 */
  range: number;
  /** 爱跳 */
  jumpiness: number;
  /** 爱跑 / 爱后跳 */
  mobility: number;
  /** 敢用被防有破绽的招 */
  risk: number;
  /** 有利时继续压制 */
  pressure: number;
}

/** 水平，0~1 */
export interface Skill {
  reaction: number;
  defense: number;
  antiAir: number;
  combo: number;
  execution: number;
}

/** 偏爱的出招：普通技按键位置、必杀技、特殊技 */
export type HabitKey = `${'stand' | 'crouch'}.${'LP' | 'HP' | 'LK' | 'HK'}` | 'special' | 'command' | 'throw';
export const HABIT_KEYS: readonly HabitKey[] = [
  'stand.LP', 'stand.HP', 'stand.LK', 'stand.HK', 'crouch.LP', 'crouch.HP', 'crouch.LK', 'crouch.HK', 'special', 'command', 'throw',
];

/** AI 实际使用的参数 */
export interface AiParams {
  /** 看到对手动作要隔多少帧才反应 */
  reactionFrames: number;
  /** 立回（中立局面）多少帧重新决策一次 */
  thinkEvery: number;
  /** 看到攻击时去防御的概率 */
  blockRate: number;
  /** 上下段猜对的概率 */
  guessRate: number;
  antiAirRate: number;
  /** 命中后接连段的概率 */
  comboRate: number;
  /** 被抓住时拆投的概率 */
  techRate: number;
  /** 对手出招落空 / 被防后反打的概率 */
  punishRate: number;
  /** 搓招失误率 */
  motionError: number;
  /** 想保持的距离（像素，两人脚底中心之间） */
  preferredGap: number;
  /** 决策的随机程度：越小越倾向分最高的选择 */
  temperature: number;
}

export interface Personality {
  seed: string;
  difficulty: Difficulty;
  preset?: string;
  style: Style;
  skill: Skill;
  /** 出招偏好倍率 */
  habits: Record<HabitKey, number>;
  params: AiParams;
}

/** 预设原型：固定风格，种子仍决定习惯和细节 */
export const PRESETS: Record<string, { name: string; style: Partial<Style> }> = {
  rush: { name: tr('莽夫', 'Rushdown'), style: { aggression: 0.92, range: 0.12, risk: 0.85, pressure: 0.85, jumpiness: 0.55 } },
  turtle: { name: tr('龟缩', 'Turtle'), style: { aggression: 0.12, range: 0.55, risk: 0.12, pressure: 0.25, jumpiness: 0.1, mobility: 0.35 } },
  zoner: { name: tr('放波流', 'Zoner'), style: { aggression: 0.35, range: 0.92, risk: 0.3, jumpiness: 0.12, mobility: 0.5 } },
  jumper: { name: tr('跳跳虎', 'Jumper'), style: { aggression: 0.7, range: 0.35, jumpiness: 0.95, mobility: 0.7 } },
  footsies: { name: tr('立回大师', 'Footsies Master'), style: { aggression: 0.5, range: 0.45, risk: 0.2, pressure: 0.6, jumpiness: 0.15, mobility: 0.6 } },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export interface AiConfig {
  seed: string;
  difficulty: Difficulty;
  preset?: string;
}

export function makePersonality(cfg: AiConfig): Personality {
  // 抽取顺序固定，保证同一个种子永远得到同一个性格
  const r = new Rng(`ai:${cfg.seed}`);
  // 两次取平均：中间值更常见，极端性格少一些
  const trait = () => (r.next() + r.next()) / 2;
  const style: Style = {
    aggression: trait(),
    range: trait(),
    jumpiness: r.next() ** 1.6,
    mobility: trait(),
    risk: trait(),
    pressure: trait(),
  };
  const preset = cfg.preset && PRESETS[cfg.preset] ? cfg.preset : undefined;
  if (preset) Object.assign(style, PRESETS[preset].style);

  const base = SKILL_BASE[cfg.difficulty] ?? SKILL_BASE.normal;
  const talent = () => clamp01(base + (r.next() - 0.5) * 0.3);
  const skill: Skill = { reaction: talent(), defense: talent(), antiAir: talent(), combo: talent(), execution: talent() };

  const habits = {} as Record<HabitKey, number>;
  for (const k of HABIT_KEYS) habits[k] = 0.6 + r.next() * 0.8;
  // 一个最爱的招：用得明显更多
  habits[HABIT_KEYS[r.int(0, HABIT_KEYS.length - 1)]] *= 2.2;

  const avg = (skill.reaction + skill.defense + skill.antiAir + skill.combo + skill.execution) / 5;
  const params: AiParams = {
    reactionFrames: Math.round(26 - 20 * skill.reaction),
    thinkEvery: Math.round(14 - 9 * skill.reaction),
    blockRate: 0.2 + 0.78 * skill.defense,
    guessRate: 0.4 + 0.58 * skill.defense,
    antiAirRate: 0.05 + 0.9 * skill.antiAir,
    comboRate: 0.08 + 0.9 * skill.combo,
    techRate: 0.08 + 0.82 * skill.defense,
    punishRate: 0.1 + 0.85 * avg,
    motionError: 0.4 * (1 - skill.execution),
    preferredGap: Math.round(85 + 255 * style.range),
    temperature: 0.55 - 0.4 * avg,
  };
  return { seed: cfg.seed, difficulty: cfg.difficulty, preset, style, skill, habits, params };
}

const HABIT_NAMES: Record<HabitKey, string> = isEn
  ? {
      'stand.LP': 'Standing LP', 'stand.HP': 'Standing HP', 'stand.LK': 'Standing LK', 'stand.HK': 'Standing HK',
      'crouch.LP': 'Crouching LP', 'crouch.HP': 'Crouching HP', 'crouch.LK': 'Crouching LK', 'crouch.HK': 'Sweep',
      special: 'Special Moves', command: 'Command Normals', throw: 'Throws',
    }
  : {
      'stand.LP': '站轻拳', 'stand.HP': '站重拳', 'stand.LK': '站轻脚', 'stand.HK': '站重脚',
      'crouch.LP': '蹲轻拳', 'crouch.HP': '蹲重拳', 'crouch.LK': '蹲轻脚', 'crouch.HK': '扫腿位',
      special: '必杀技', command: '特殊技', throw: '投技',
    };

export const STYLE_NAMES: Record<keyof Style, string> = {
  aggression: tr('攻击性', 'Aggression'), range: tr('远距离', 'Range'), jumpiness: tr('爱跳', 'Jumpiness'), mobility: tr('机动', 'Mobility'), risk: tr('冒险', 'Risk'), pressure: tr('压制', 'Pressure'),
};
export const SKILL_NAMES: Record<keyof Skill, string> = {
  reaction: tr('反应', 'Reaction'), defense: tr('防守', 'Defense'), antiAir: tr('对空', 'Anti-air'), combo: tr('连段', 'Combo'), execution: tr('搓招', 'Execution'),
};

/** 一句话描述性格，例如「急躁的近身型 · 爱跳 · 偏爱站重拳 · 对空差」 */
export function describe(p: Personality): { title: string; tags: string[] } {
  const s = p.style;
  const k = p.skill;
  let title: string;
  if (s.range > 0.68) title = s.aggression > 0.55 ? tr('主动牵制的远程型', 'Aggressive zoner') : tr('放波拉扯的远程型', 'Keep-away zoner');
  else if (s.aggression > 0.66) title = s.range < 0.4 ? tr('急躁的近身型', 'Impatient rushdown') : tr('强攻型', 'Aggressor');
  else if (s.aggression < 0.34) title = tr('稳扎稳打的防守型', 'Patient defender');
  else title = s.range < 0.4 ? tr('贴身缠斗型', 'Close-range brawler') : tr('均衡型', 'All-rounder');
  if (p.preset) title = `${PRESETS[p.preset].name} · ${title}`;

  const tags: string[] = [];
  if (s.jumpiness > 0.6) tags.push(tr('爱跳', 'Jumps a lot'));
  else if (s.jumpiness < 0.12) tags.push(tr('几乎不跳', 'Rarely jumps'));
  if (s.mobility > 0.68) tags.push(tr('满场跑', 'Runs all over'));
  if (s.risk > 0.68) tags.push(tr('敢赌', 'Takes risks'));
  else if (s.risk < 0.3) tags.push(tr('谨慎', 'Cautious'));
  if (s.pressure > 0.7) tags.push(tr('爱压制', 'Loves pressure'));
  const fav = HABIT_KEYS.reduce((a, b) => (p.habits[b] > p.habits[a] ? b : a));
  tags.push(tr(`偏爱${HABIT_NAMES[fav]}`, `Favors ${HABIT_NAMES[fav]}`));
  if (k.reaction > 0.85) tags.push(tr('反应极快', 'Lightning reactions'));
  if (k.antiAir < 0.3) tags.push(tr('对空差', 'Weak anti-air'));
  else if (k.antiAir > 0.85) tags.push(tr('对空王', 'Anti-air king'));
  if (k.defense < 0.3) tags.push(tr('防守松', 'Leaky defense'));
  if (k.combo > 0.85) tags.push(tr('连段稳', 'Solid combos'));
  if (k.execution < 0.3) tags.push(tr('搓招常失误', 'Fumbles inputs'));
  return { title, tags };
}

export function randomSeed(): string {
  const words = isEn
    ? ['Dragon', 'Tiger', 'Wind', 'Thunder', 'Shadow', 'Rock', 'Blaze', 'Frost', 'Hawk', 'Wolf', 'Moon', 'Star']
    : ['龙', '虎', '风', '雷', '影', '岩', '炎', '霜', '鹰', '狼', '月', '星'];
  const w = words[Math.floor(Math.random() * words.length)];
  return `${w}${Math.floor(Math.random() * 1000)}`;
}
