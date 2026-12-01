// 界面语言：中文 / English。
//
// - 选过的语言存在 localStorage 的 bf.lang；没选过时按浏览器语言（中文系统用中文，其余用英文）。
// - 换语言 = 存起来再刷新页面，所以模块加载时读一次 LANG 就够了，数据表可以在加载时直接换成英文。
// - 代码里的文案写成 tr('中文', 'English')，两种语言挨着写，漏翻一眼就能看出来。
// - 静态 HTML 用 data-en / data-en-html / data-en-title / data-en-placeholder 写英文，页面启动时 applyHtmlLang() 换上。
// - 内置数据（装备、招式、技能……）用 localize() 按 id 套上英文表（src/i18n/en/），表里没有的保持中文。
// 写法约定和术语表见 docs/i18n.md。

export type Lang = 'zh' | 'en';

export const LANGS: readonly { id: Lang; name: string }[] = [
  { id: 'zh', name: '中文' },
  { id: 'en', name: 'English' },
];

const KEY = 'bf.lang';

function detect(): Lang {
  // 测试（node）里没有 localStorage：固定用中文，测试断言不受机器语言影响
  if (typeof localStorage === 'undefined') return 'zh';
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'zh' || v === 'en') return v;
  } catch {
    /* 读不了就按浏览器语言 */
  }
  const nav = typeof navigator !== 'undefined' ? (navigator.languages?.[0] ?? navigator.language ?? '') : '';
  return /^zh/i.test(nav) ? 'zh' : 'en';
}

export const LANG: Lang = detect();
export const isEn = LANG === 'en';

/** 按当前语言取文案：tr('暂停', 'Paused') */
export function tr(zh: string, en: string): string {
  return isEn ? en : zh;
}

/** 换语言：存起来，刷新页面 */
export function setLang(lang: Lang): void {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* 存不了也照样切这一次 */
  }
  location.reload();
}

type Strings<T> = Partial<Record<Extract<keyof T, string>, string>>;

/**
 * 内置数据换成英文：按 id 把英文表里有的字符串字段盖上去。中文模式原样返回同一个数组。
 * 只盖字符串字段（name / desc / notation …），id 和数值不动。
 */
export function localize<T extends { id: string }>(list: T[], en: Record<string, Strings<T>>): T[] {
  if (!isEn) return list;
  return list.map((x) => {
    const e = en[x.id];
    return e ? { ...x, ...(e as Partial<T>) } : x;
  });
}

/** 按 key 取英文表里的值，没有就用原值：用于 Record<string, string> 这类名字表 */
export function localizeMap<K extends string>(map: Record<K, string>, en: Partial<Record<K, string>>): Record<K, string> {
  return isEn ? { ...map, ...en } : map;
}

/** 把静态 HTML 里写好的英文换上去（中文模式什么都不做，只设 lang 属性） */
export function applyHtmlLang(root: ParentNode = document): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = isEn ? 'en' : 'zh-CN';
  if (!isEn) return;
  root.querySelectorAll<HTMLElement>('[data-en]').forEach((el) => (el.textContent = el.dataset.en!));
  root.querySelectorAll<HTMLElement>('[data-en-html]').forEach((el) => (el.innerHTML = el.dataset.enHtml!));
  root.querySelectorAll<HTMLElement>('[data-en-title]').forEach((el) => (el.title = el.dataset.enTitle!));
  root
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-en-placeholder]')
    .forEach((el) => (el.placeholder = el.dataset.enPlaceholder!));
  root.querySelectorAll<HTMLElement>('[data-en-label]').forEach((el) => el.setAttribute('aria-label', el.dataset.enLabel!));
}

/** 语言下拉框：放在页面角落，选了就刷新 */
export function mountLangPicker(el: HTMLElement): void {
  const sel = document.createElement('select');
  sel.className = 'lang-picker';
  sel.title = 'Language / 语言';
  sel.setAttribute('aria-label', 'Language / 语言');
  for (const l of LANGS) {
    const o = document.createElement('option');
    o.value = l.id;
    o.textContent = l.name;
    if (l.id === LANG) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener('change', () => setLang(sel.value as Lang));
  el.append(sel);
}
