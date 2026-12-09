// 对战页下方信息栏：按 P1 / P2 分别隐藏「按键」「技能」「一键」，以及通用的操作说明。
// 只是显示偏好：存在本机浏览器（不跟账户同步），用 CSS 属性选择器隐藏，所以信息栏重新渲染后仍然生效。
// 被隐藏的行在 play.html 里带 data-info（种类）和 data-p（1 / 2，通用说明没有）。

import { tr } from '../i18n/lang';
import { SKILL_CATEGORIES } from './skillText';

export type InfoKind = 'keys' | 'skills' | 'quick' | 'tips';

const KEY = 'bf.infoHide';

const KINDS: readonly { kind: InfoKind; name: string; title: string }[] = [
  { kind: 'keys', name: tr('按键', 'Keys'), title: tr('这位玩家的键盘按键', 'keyboard keys') },
  { kind: 'skills', name: tr('技能', 'Skills'), title: tr('这位玩家当前配装解锁的技能和指令', 'Skills and inputs unlocked by the current Loadout') },
  { kind: 'quick', name: tr('一键', 'Quick'), title: tr('这位玩家一键技能槽里放的招式', 'moves in the Quick Slots') },
];

/** 隐藏项，例如 'keys-1'、'skills-2'、'tips' */
function load(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function save(hidden: Set<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...hidden]));
  } catch {
    /* 存不了就只在这次有效 */
  }
}

/** 在信息栏顶部放一排开关；help 是信息栏容器 */
export function mountInfoToggles(help: HTMLElement): void {
  const hidden = load();
  const bar = document.createElement('div');
  bar.className = 'info-toggles';

  const apply = () => {
    help.dataset.hide = [...hidden].join(' ');
    for (const b of bar.querySelectorAll<HTMLButtonElement>('button[data-key]')) {
      const off = hidden.has(b.dataset.key!);
      b.classList.toggle('off', off);
      b.setAttribute('aria-pressed', String(!off));
    }
  };

  const chip = (key: string, name: string, title: string) =>
    `<button type="button" data-key="${key}" title="${tr(`${title}（点击显示 / 隐藏）`, `${title} (click to show / hide)`)}">${name}</button>`;
  bar.innerHTML =
    `<span class="it-label">${tr('显示：', 'Show:')}</span>` +
    [1, 2]
      .map((p) => `<span class="it-group"><b>P${p}</b>${KINDS.map((k) => chip(`${k.kind}-${p}`, k.name, `P${p} ${k.title}`)).join('')}</span>`)
      .join('') +
    // 技能分类：两位玩家一起生效（出招表里每组带 data-cat）
    `<span class="it-group"><b>${tr('技能分类', 'Skill types')}</b>${SKILL_CATEGORIES.map((c) => chip(`cat-${c.id}`, c.name, tr(`出招表里的${c.name}`, `${c.name} in the move list`))).join('')}</span>` +
    `<span class="it-group">${chip('tips', tr('操作说明', 'Controls'), tr('连招、一键技能、移动、投技等通用说明', 'General notes on Combos, Quick Skills, movement, Throws and more'))}</span>`;

  bar.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-key]');
    if (!b) return;
    const k = b.dataset.key!;
    if (hidden.has(k)) hidden.delete(k);
    else hidden.add(k);
    save(hidden);
    apply();
  });

  help.prepend(bar);
  apply();
}
