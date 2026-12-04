import { describe, expect, it } from 'vitest';
import type { EquipItem } from '../src/equipment/types';
import { towerLookItems } from '../src/tower/store';

// 爬塔对战里画哪一身：属性和技能永远按塔里穿的算，这里只管样子。
// 借自己配装来画的那几件，带的属性换成塔里同部位那件的（描边颜色按属性来）。

const item = (id: string, slot: EquipItem['slot'], str: number): EquipItem => ({ id, name: id, slot, stats: { str, agi: 0, end: 0, wgt: 1 }, tags: ['metal'], parts: [] });
const ZERO = { str: 0, agi: 0, end: 0, wgt: 0 };

describe('爬塔对战里的样子', () => {
  const mine = [item('my_hair', 'head', 9), item('my_suit', 'torso', 9), item('my_face', 'face', 0)];
  const worn = [item('helm_iron', 'head', 3), item('boots_wind', 'feet', 5)];
  const ids = (l: EquipItem[]) => l.map((it) => it.id).sort();

  it('默认（mix）：塔里穿了的部位画塔里那件，空着的部位画自己的', () => {
    const shown = towerLookItems('mix', mine, worn);
    expect(ids(shown)).toEqual(['boots_wind', 'helm_iron', 'my_face', 'my_suit']);
    expect(shown.find((it) => it.id === 'helm_iron')!.stats.str).toBe(3);
    // 借来的那件不带自己的属性
    expect(shown.find((it) => it.id === 'my_suit')!.stats).toEqual(ZERO);
  });

  it('开局空手：就是自己保存的那一身', () => {
    expect(ids(towerLookItems('mix', mine, []))).toEqual(['my_face', 'my_hair', 'my_suit']);
  });

  it('mine：整身都是自己的，属性换成塔里同部位那件的', () => {
    const shown = towerLookItems('mine', mine, worn);
    expect(shown.map((it) => it.id)).toEqual(['my_hair', 'my_suit', 'my_face']);
    expect(shown[0].stats).toEqual(worn[0].stats);
    expect(shown[1].stats).toEqual(ZERO);
  });

  it('gear：只画塔里穿的，外观部位（脸）还是自己的', () => {
    expect(ids(towerLookItems('gear', mine, worn))).toEqual(['boots_wind', 'helm_iron', 'my_face']);
  });

  it('不改原来的装备', () => {
    towerLookItems('mix', mine, worn);
    expect(mine[0].stats.str).toBe(9);
  });
});
