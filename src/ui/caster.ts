import { COMMON_COMBOS, combosFor, sceneFor, type Line, type SceneEvent } from '../data/commentary';
import { SKILL_RULES } from '../data/skills';
import { tr } from '../i18n/lang';
import { ruleHow } from './skillText';

// 解说员：选人时念当前角色的特性（ui/charSelect.ts 用 casterBox），对局里隔一阵念一条这名角色的关键连招（Caster）。
// 对局里出了特定的事（场景解说，data/commentary.ts 的 SCENES）会马上喊一句。
// 只出文字，没有语音。台词在 data/commentary.ts。

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const CASTER_NAME = tr('解说', 'Caster');

/** 解说员的默认形象：戴耳麦的小圆脸（纯矢量，跟着界面的金色走） */
export const CASTER_FACE = `<svg class="caster-face" viewBox="0 0 40 40" aria-hidden="true">
  <circle cx="20" cy="20" r="19" fill="#1b1d2a" stroke="#ffd166" stroke-width="1.5"/>
  <path d="M8.5 22a11.5 11.5 0 0 1 23 0" fill="none" stroke="#ffd166" stroke-width="2.4" stroke-linecap="round"/>
  <circle cx="20" cy="23" r="9" fill="#f1d9c0"/>
  <path d="M11.2 21.5c1-6 5-8.3 8.8-8.3s7.8 2.3 8.8 8.3c-3.2-.4-5-2.2-6-4.3-1.6 2.3-5.6 4.1-11.6 4.3z" fill="#3a2f4a"/>
  <rect x="6.5" y="20" width="5" height="8.5" rx="2.4" fill="#ffd166"/>
  <rect x="28.5" y="20" width="5" height="8.5" rx="2.4" fill="#ffd166"/>
  <path d="M9 28.5c0 4 3.5 5.5 8 5.5" fill="none" stroke="#ffd166" stroke-width="1.6" stroke-linecap="round"/>
  <rect x="16.5" y="32" width="5.5" height="3.6" rx="1.8" fill="#ff5e7e"/>
  <circle cx="16.6" cy="23.6" r="1.25" fill="#22202c"/>
  <circle cx="23.4" cy="23.6" r="1.25" fill="#22202c"/>
  <path d="M17 27.3q3 2.2 6 0" fill="none" stroke="#a4553f" stroke-width="1.3" stroke-linecap="round"/>
</svg>`;

/** 一个解说框的内容：头像 + 一段话（html 是已经转义好的） */
export function casterBox(html: string): string {
  return `${CASTER_FACE}<p><i class="caster-name">${esc(CASTER_NAME)}</i>${html}</p>`;
}

/** 技能的出招指令，只留按键那一截（去掉「· 半格能量」「（替换站轻脚）」这些补充说明） */
function shortHow(id: string): string {
  const rule = SKILL_RULES.find((r) => r.id === id);
  return rule ? ruleHow(rule).split(' · ')[0].replace(/\s*[（(].*$/, '') : '';
}

/** 把一条台词里的 {技能 id} / {技能 id+} 换成技能名（+ 出招指令），输出 HTML */
export function lineHtml(line: Line): string {
  return esc(tr(line[0], line[1])).replace(/\{(\w+)(\+?)\}/g, (_, id: string, plus: string) => {
    const name = SKILL_RULES.find((r) => r.id === id)?.name ?? id;
    const how = plus ? shortHow(id) : '';
    return `<b>${esc(name)}</b>${how ? ` <kbd>${esc(how)}</kbd>` : ''}`;
  });
}

/** 对局里的一边：谁、用的哪套（null = 自己配的）、这一局解锁了哪些技能 */
export interface CasterSide {
  /** 显示在台词前面的称呼，例如「P1 炎拳」 */
  label: string;
  /** 0 = P1（橙），1 = P2（青） */
  side: 0 | 1;
  kitId: string | null;
  unlocked: ReadonlySet<string>;
}

/** 开打后多久念第一条、一条显示多久、两条之间隔多久（帧，60 帧 = 1 秒） */
const FIRST_WAIT = 5 * 60;
const SHOW_FRAMES = 7 * 60;
const GAP_MIN = 22 * 60;
const GAP_MAX = 34 * 60;
/** 场景解说：一句显示多久、喊完多久之后才接着念连招 */
const SCENE_FRAMES = 4 * 60;
const SCENE_REST = 6 * 60;

/**
 * 对局里的解说字幕：贴在血条下面的一个小气泡，只在回合进行中出现，隔二三十秒念一条。
 * 按逻辑帧计时（tick 每个逻辑帧调一次），所以暂停、演出时不会偷偷往前走。
 */
export class Caster {
  private sides: CasterSide[] = [];
  /** 每一边还没念过的连招（念完一轮再重新洗） */
  private decks: Line[][] = [];
  private turn = 0;
  private wait = FIRST_WAIT;
  private showing = 0;
  /** 两边各用的哪一套（场景解说按这个认人；null = 自己配的），和 sides 无关：电脑那一边也算 */
  private kits: readonly (string | null)[] = [null, null];
  /** 场景解说开不开（训练场不念连招，但场景解说照喊） */
  private scenes = false;

  constructor(readonly el: HTMLElement) {}

  /** 新的一局：换上这一局要解说的几边（空 = 不解说），从头计时 */
  setSides(sides: CasterSide[], kits: readonly (string | null)[] = [null, null], scenes = sides.length > 0): void {
    this.sides = sides;
    this.kits = kits;
    this.scenes = scenes;
    this.decks = sides.map(() => []);
    this.turn = Math.floor(Math.random() * Math.max(1, sides.length));
    this.wait = FIRST_WAIT;
    this.hide();
  }

  /** 每个逻辑帧调一次；fighting = 回合正在进行（开场、回合结束、演出都不算） */
  tick(fighting: boolean): void {
    if (!this.sides.length && !this.showing) return;
    if (!fighting) {
      if (this.showing) this.hide();
      return;
    }
    if (this.showing) {
      if (--this.showing === 0) this.hide();
      return;
    }
    if (!this.sides.length || --this.wait > 0) return;
    this.say();
  }

  /** 这一帧逻辑层出的事件：对上了哪条场景解说就马上喊（打断正在念的连招），只在回合进行中 */
  react(events: readonly SceneEvent[], fighting: boolean): void {
    if (!this.scenes || !fighting) return;
    for (const ev of events) {
      const sc = sceneFor(ev, this.kits);
      if (!sc) continue;
      const line = sc.lines[Math.floor(Math.random() * sc.lines.length)];
      this.el.innerHTML = casterBox(`<strong class="p${ev.attacker + 1}">${lineHtml(line)}</strong>`);
      this.el.classList.add('on', 'scene');
      this.showing = SCENE_FRAMES;
      this.wait = Math.max(this.wait, SCENE_REST);
      return;
    }
  }

  private say(): void {
    const i = this.turn % this.sides.length;
    this.turn++;
    const s = this.sides[i];
    if (!this.decks[i].length) this.decks[i] = shuffle(combosFor(s.kitId, s.unlocked));
    const line = this.decks[i].pop() ?? COMMON_COMBOS[0];
    this.el.innerHTML = casterBox(`<em class="p${s.side + 1}">${esc(s.label)}</em>${lineHtml(line)}`);
    this.el.classList.remove('scene');
    this.el.classList.add('on');
    this.showing = SHOW_FRAMES;
    this.wait = GAP_MIN + Math.floor(Math.random() * (GAP_MAX - GAP_MIN));
  }

  private hide(): void {
    this.showing = 0;
    this.el.classList.remove('on');
  }
}

function shuffle<T>(list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
