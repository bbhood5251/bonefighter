import { describe, expect, it } from 'vitest';
import { drawFromDeck, type Deck } from '../src/data/opponentDeck';
import { KITS } from '../src/data/kits';

// 对战电脑的对手像发牌一样抽：一轮里不重复，新一副第一张不是刚打过的。

function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 2 ** 32;
  };
}

describe('对手发牌', () => {
  const ids = KITS.map((k) => k.id);

  it('一轮发完所有人，每人一次', () => {
    let deck: Deck | null = null;
    const rand = seeded(7);
    const got: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      const r = drawFromDeck(deck, ids, rand);
      got.push(r.id);
      deck = r.deck;
    }
    expect([...got].sort()).toEqual([...ids].sort());
  });

  it('连着发很多轮，相邻两场永远不是同一个人', () => {
    for (let seed = 1; seed <= 30; seed++) {
      let deck: Deck | null = null;
      const rand = seeded(seed);
      let prev = '';
      for (let i = 0; i < ids.length * 5; i++) {
        const r = drawFromDeck(deck, ids, rand);
        expect(r.id, `seed ${seed} #${i}`).not.toBe(prev);
        prev = r.id;
        deck = r.deck;
      }
    }
  });

  it('牌里有已经删掉的套装就跳过；只剩一个人也发得出来', () => {
    const r = drawFromDeck({ left: ['gone', ids[0]], last: ids[1] }, ids, Math.random);
    expect(r.id).toBe(ids[0]);
    expect(drawFromDeck({ left: ['gone'] }, ids, Math.random).id).not.toBe('gone');
    expect(drawFromDeck(null, ['solo'], Math.random)).toEqual({ id: 'solo', deck: { left: [], last: 'solo' } });
  });
});
