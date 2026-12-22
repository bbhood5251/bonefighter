// 对战电脑的对手像发牌一样抽：一副牌里每个套装一张，洗好了一张张发，发完再洗一副。
// 所以一轮里不会遇到重复的人，而且新洗的一副第一张不会是刚打过的那个。
// 牌存在本机（bf.oppDeck），刷新页面接着发。纯界面逻辑，不进模拟。

export interface Deck {
  /** 还没发的（最后一个先发） */
  left: string[];
  /** 上一张发出去的 */
  last?: string;
}

/** 洗一副新牌：Fisher–Yates；不让第一张发出去的是 last */
function shuffle(ids: readonly string[], last: string | undefined, rand: () => number): string[] {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  // 最后一个先发：它和上一张一样就和第一个换
  if (a.length > 1 && a[a.length - 1] === last) [a[0], a[a.length - 1]] = [a[a.length - 1], a[0]];
  return a;
}

/** 发一张：ids = 现在所有能抽的套装（删掉的、新加的都按它来）。返回发出的 id 和发完的牌 */
export function drawFromDeck(deck: Deck | null | undefined, ids: readonly string[], rand: () => number): { id: string; deck: Deck } {
  const all = new Set(ids);
  let left = (deck?.left ?? []).filter((id) => all.has(id));
  if (!left.length) left = shuffle(ids, deck?.last, rand);
  const id = left[left.length - 1];
  return { id, deck: { left: left.slice(0, -1), last: id } };
}

const KEY = 'bf.oppDeck';

export function loadDeck(): Deck | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && Array.isArray(v.left) && v.left.every((x: unknown) => typeof x === 'string') ? { left: v.left, last: typeof v.last === 'string' ? v.last : undefined } : null;
  } catch {
    return null;
  }
}

export function saveDeck(d: Deck): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* 存不了就算了：下次重新洗 */
  }
}
