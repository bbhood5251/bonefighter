import { describe, expect, it } from 'vitest';
import type { EquipItem } from '../src/equipment/types';
import { towerLookItems } from '../src/tower/store';

// 爬塔对战里「照我的配装画」：样子是保存的那一身，每件带的属性换成塔里同部位那件的（描边颜色按属性来）。

const item = (id: string, slot: EquipItem['slot'], str: number): EquipItem => ({ id, name: id, slot, stats: { str, agi: 0, end: 0, wgt: 1 }, tags: ['metal'], parts: [] });

describe('爬塔里照自己的配装画', () => {
  const mine = [item('my_hair', 'head', 9), item('my_suit', 'torso', 9), item('my_face', 'face', 0)];
  const worn = [item('helm_iron', 'head', 3), item('boots_wind', 'feet', 5)];
  const shown = towerLookItems(mine, worn);

  it('画的还是保存的那几件，一件不多一件不少（塔里多穿的不画）', () => {
    expect(shown.map((it) => it.id)).toEqual(['my_hair', 'my_suit', 'my_face']);
  });

  it('属性换成塔里同部位那件的；塔里那个部位空着就是 0', () => {
    expect(shown[0].stats).toEqual(worn[0].stats);
    expect(shown[1].stats).toEqual({ str: 0, agi: 0, end: 0, wgt: 0 });
    expect(shown[2].stats).toEqual({ str: 0, agi: 0, end: 0, wgt: 0 });
  });

  it('不改原来的装备', () => {
    expect(mine[0].stats.str).toBe(9);
  });
});
