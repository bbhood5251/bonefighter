import type { SoundId } from '../audio/presets';

// 剧情演出的数据：一段演出（Cutscene）是一串按顺序播的步骤，BOSS 的故事（BossStory）把几段演出挂到对战流程的几个时刻上。
// 加新 BOSS 的剧情只要在 STORIES 里加一条、在 ARCADE_ROUTE 里排上第几场出场，播放和接入都不用改（见 story/director.ts）。

/** 台词：[中文, English] */
export type Line = readonly [zh: string, en: string];
/** 演出里的人按角色指，不按 P1 / P2：同一段剧本不管 BOSS 站哪边都能用 */
export type Role = 'boss' | 'player';

export type CutStep =
  /** 上下的电影黑边：拉进来 / 收回去 */
  | { do: 'bars'; on: boolean; frames?: number }
  /** 镜头：对准某人并拉近；who 不写 = 回到正常的跟随镜头 */
  | { do: 'focus'; who?: Role; zoom?: number }
  /** 头上的聊天框，逐字打出来；frames 是整句（含打字）停留多久 */
  | { do: 'say'; who: Role; text: Line; frames?: number; sfx?: SoundId }
  /** 乱入：画面一闪，斜着插进一条带立绘的横幅，大字喊一句 */
  | { do: 'cutIn'; who: Role; text: Line; tag?: Line; frames?: number; sfx?: SoundId }
  /** 停一会儿 */
  | { do: 'wait'; frames: number }
  /** 背对对手走向远方：越走越小、越走越高（往地平线去），最后淡出 */
  | { do: 'walkAway'; who: Role; frames?: number }
  /** 画面中间的大字（如「通关」） */
  | { do: 'title'; text: Line; sub?: Line; frames?: number; sfx?: SoundId }
  /** 整个画面淡到黑（to = 1）或淡回来（to = 0） */
  | { do: 'fade'; to: number; frames?: number };

export type Cutscene = readonly CutStep[];

/** 一个 BOSS 的剧情：对战流程里的几个时刻各放一段演出，不写的时刻就不演 */
export interface BossStory {
  /** BOSS 套装的 id（data/kits.ts 的 BOSS_LIST） */
  kit: string;
  /** 乱入横幅上的立绘图片（不写 = 和选人界面一样的头像：BOSS 装备带了立绘就用，没有就用骨骼和装备画） */
  portrait?: string;
  /** 乱入：开打之前、换上 BOSS 的那一刻 */
  challenge?: Cutscene;
  /** 开场：倒计时（ROUND 1）之前，电影黑边里 */
  intro?: Cutscene;
  /** 被打败：比赛结束后，电影黑边里 */
  defeat?: Cutscene;
  /** 通关：defeat 之后接着播；不写用 DEFAULT_ENDING */
  ending?: Cutscene;
  /** BOSS 赢了：比赛结束后播（可不写） */
  victory?: Cutscene;
}

/** 通关的默认结尾：主角背对 BOSS 走向远方，画面暗下去，出「通关」 */
export const DEFAULT_ENDING: Cutscene = [
  { do: 'focus', who: 'player', zoom: 1.2 },
  { do: 'wait', frames: 30 },
  { do: 'focus' },
  { do: 'walkAway', who: 'player', frames: 260 },
  { do: 'title', text: ['通　关', 'ALL CLEAR'], sub: ['武德长存', 'Martial virtue endures'], frames: 200, sfx: 'round_fight' },
  { do: 'fade', to: 1, frames: 50 },
];

export const STORIES: readonly BossStory[] = [
  {
    kit: 'ma_dashuai',
    challenge: [
      { do: 'cutIn', who: 'boss', tag: ['强敌乱入', 'A CHALLENGER APPROACHES'], text: ['年轻人，要讲武德！', 'Young man, mind your martial virtue!'], frames: 170, sfx: 'clash' },
    ],
    intro: [
      { do: 'bars', on: true },
      { do: 'focus', who: 'boss', zoom: 1.55 },
      { do: 'wait', frames: 20 },
      { do: 'say', who: 'boss', text: ['好自为之。', 'Take care of yourself.'], frames: 110 },
      { do: 'focus' },
      { do: 'bars', on: false },
    ],
    defeat: [
      { do: 'bars', on: true },
      { do: 'focus', who: 'boss', zoom: 1.6 },
      { do: 'wait', frames: 30 },
      { do: 'say', who: 'boss', text: ['我大意了……', 'I was careless...'], frames: 130 },
      { do: 'say', who: 'boss', text: ['没有闪。', "Didn't dodge."], frames: 90 },
    ],
  },
  {
    // 大师马之前的一关：巨型机甲
    kit: 'colossus',
    challenge: [
      { do: 'cutIn', who: 'boss', tag: ['强敌乱入', 'A CHALLENGER APPROACHES'], text: ['你必须被终结。', 'You must be terminated.'], frames: 170, sfx: 'clash' },
    ],
    defeat: [
      { do: 'bars', on: true },
      { do: 'focus', who: 'boss', zoom: 1.5 },
      { do: 'wait', frames: 30 },
      { do: 'say', who: 'boss', text: ['我还会回来。', "I'll be back."], frames: 140 },
    ],
  },
];

export function storyOf(kitId: string): BossStory | undefined {
  return STORIES.find((s) => s.kit === kitId);
}

/**
 * 对战电脑的路线：这一轮赢够 wins 场之后，下一个对手换成这个 BOSS（按 wins 从小到大排，以后可以一路排下去）。
 * 输了不清零，只有通关才从头算。每打赢 4 个普通对手遇到一个 BOSS：4 胜 → 巨像，再赢 4 个（共 9 胜，BOSS 那一场也算一胜）→ 大师马（最后一个，打赢通关）
 */
export const ARCADE_ROUTE: readonly { wins: number; kit: string }[] = [
  { wins: 4, kit: 'colossus' },
  { wins: 9, kit: 'ma_dashuai' },
];

/**
 * 现在该打的路线 BOSS：已经打赢了路线上前 beaten 个，这一轮的胜场够下一个要的就是它（没有就是普通随机对手）。
 * 用「够了」而不是「正好」：打到第 4 胜后选了再战一次、换配装、重新选人或刷新页面，BOSS 也不会被跳过
 */
export function arcadeBossAt(wins: number, beaten = 0): string | undefined {
  const r = ARCADE_ROUTE[beaten];
  return r && wins >= r.wins ? r.kit : undefined;
}

/**
 * 一场打完之后的路线进度：赢了胜场 +1，打赢的是路线上该打的那个 BOSS 就再往前一个；输了不清零；通关两个都从 0 算。
 * bossKit = 这一场是按路线打到的 BOSS（不是就不写）
 */
export function routeAfterMatch(p: { wins: number; beaten: number }, won: boolean, bossKit?: string): { wins: number; beaten: number; cleared: boolean } {
  const cleared = won && !!bossKit && isFinalBoss(bossKit);
  if (cleared) return { wins: 0, beaten: 0, cleared };
  return { wins: p.wins + (won ? 1 : 0), beaten: p.beaten + (won && bossKit === ARCADE_ROUTE[p.beaten]?.kit ? 1 : 0), cleared };
}

/** 离下一个 BOSS 还差几场（0 = 下一场就是它；没有下一个 = undefined） */
export function winsToNextBoss(p: { wins: number; beaten: number }): { kit: string; left: number } | undefined {
  const next = ARCADE_ROUTE[p.beaten];
  return next && { kit: next.kit, left: Math.max(0, next.wins - p.wins) };
}

/** 路线上最后一个 BOSS：打赢它就是通关 */
export function isFinalBoss(kitId: string): boolean {
  return ARCADE_ROUTE.length > 0 && ARCADE_ROUTE[ARCADE_ROUTE.length - 1].kit === kitId;
}

// ---------------------------------------------------------------- 败北界面的挑衅

/** 对手赢了以后在结算框里说的一句（随机抽一句）。没在 TAUNTS 里指定的人物用这一组 */
export const DEFAULT_TAUNTS: readonly Line[] = [
  ['就这？', "That's it?"],
  ['回去再练练吧。', 'Go back and train some more.'],
  ['你的招式，我全看穿了。', 'I saw through every move you made.'],
  ['下次换身装备再来。', 'Come back with better gear.'],
  ['还差得远呢。', "You've got a long way to go."],
  ['承让了。', 'Thanks for the match.'],
];

/** 按人物（套装 id）指定的挑衅台词，抽的时候只从这里面抽 */
export const TAUNTS: Readonly<Record<string, readonly Line[]>> = {
  ma_dashuai: [
    ['来学习马家内功吧。', 'Come and learn the Ma family inner kung fu.'],
    ['这个年轻人，还算有武德。', 'This young man has some martial virtue after all.'],
  ],
};

/** 这个人物赢了之后说哪句：r 是 [0, 1) 的随机数 */
export function tauntOf(kitId: string | undefined, r: number): Line {
  const list = (kitId && TAUNTS[kitId]?.length ? TAUNTS[kitId] : DEFAULT_TAUNTS)!;
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}
