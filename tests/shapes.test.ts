import { describe, expect, it } from 'vitest';
import { sanitizeItem } from '../src/equipment/registry';
import { REF_POSES } from '../src/render/animations';
import { footPointed } from '../src/render/rig';
import { handShapes, OPEN_HAND_MOVES } from '../src/render/shapes';
import { solvePose } from '../src/render/skeleton';
import { MOVES } from '../src/data/moves';

describe('部件造型', () => {
  it('平时两只手都是握拳（不指定造型）', () => {
    expect(handShapes({})).toEqual({});
    expect(handShapes({ mood: 'attack', moveId: 's_hp' })).toEqual({});
  });

  it('挨打、倒地、胜利时两只手张开', () => {
    for (const mood of ['hurt', 'down', 'win'] as const) expect(handShapes({ mood })).toEqual({ hand_R: 'open', hand_L: 'open' });
  });

  it('拿着武器的那只手握持，另一只手照旧', () => {
    expect(handShapes({ mood: 'attack', moveId: 'sp_gun_burst', wieldHand: 'hand_R' })).toEqual({ hand_R: 'grip' });
    // 太极站姿拿剑：拿剑的手握持，另一只手还是掌
    expect(handShapes({ stanceHands: 'open', wieldHand: 'hand_L' })).toEqual({ hand_R: 'open', hand_L: 'grip' });
  });

  it('掌法的招两只手张开，而且列的都是真有的招', () => {
    expect(handShapes({ mood: 'attack', moveId: 'cmd_palm' })).toEqual({ hand_R: 'open', hand_L: 'open' });
    for (const id of OPEN_HAND_MOVES) expect(MOVES[id], id).toBeTruthy();
  });

  it('脚：站着是平踩，脚背往下压过了头才算绷直', () => {
    expect(footPointed(solvePose(REF_POSES.stand), 'R')).toBe(false);
    expect(footPointed(solvePose(REF_POSES.stand), 'L')).toBe(false);
    const kick = solvePose({ ...REF_POSES.stand, foot_R: (REF_POSES.stand.foot_R ?? 0) + 60 });
    expect(footPointed(kick, 'R')).toBe(true);
    expect(footPointed(kick, 'L')).toBe(false);
  });

  it('自制装备的造型图留得住，不认识的造型和空地址去掉', () => {
    const item = sanitizeItem(({
      id: 'custom_x', name: 'x', slot: 'hands', stats: {}, tags: [],
      parts: [{ slot: 'hand_R', image: '/equipment/a.svg', pivot: [0, 0], shapes: { open: { image: '/equipment/b.svg', image45: '/equipment/c.svg' }, grip: { image: '' }, wave: { image: '/equipment/d.svg' } } }],
    }) as never);
    expect(item?.parts[0].shapes).toEqual({ open: { image: '/equipment/b.svg', image45: '/equipment/c.svg' } });
  });
});

describe('内侧图', () => {
  it('自制装备的内侧图留得住（部件本身的和造型里的）', () => {
    const item = sanitizeItem(({
      id: 'custom_y', name: 'y', slot: 'hands', stats: {}, tags: [],
      parts: [{ slot: 'hand_R', image: '/equipment/a.svg', imageIn: '/equipment/a_in.svg', image45In: '', pivot: [0, 0], shapes: { open: { image: '/equipment/b.svg', imageIn: '/equipment/b_in.svg' } } }],
    }) as never);
    expect(item.parts[0].imageIn).toBe('/equipment/a_in.svg');
    expect(item.parts[0].image45In).toBeUndefined();
    expect(item.parts[0].shapes).toEqual({ open: { image: '/equipment/b.svg', imageIn: '/equipment/b_in.svg' } });
  });
});

describe('跟着大腿摆的部件', () => {
  it('前片跟抬得最高的腿，后片跟摆得最远的腿，站着不动', async () => {
    const { followAngle } = await import('../src/render/rig');
    const front = { side: 'front' as const, k: 0.5 };
    const back = { side: 'back' as const, k: 0.5 };
    expect(followAngle(front, [90, 90])).toBeCloseTo(0);
    // 一条腿往前抬到水平（角度 0），另一条往后 30 度
    expect(followAngle(front, [0, 120])).toBeCloseTo(-45);
    expect(followAngle(back, [0, 120])).toBeCloseTo(15);
    // 两条腿都在后面：前片不动
    expect(followAngle(front, [110, 120])).toBeCloseTo(0);
    // 转过身：前后在屏幕上对调
    expect(followAngle(front, [0, 120], true)).toBeCloseTo(15);
    // k 夹在 0 ~ 1
    expect(followAngle({ side: 'front', k: 5 }, [0, 90])).toBeCloseTo(-90);
  });

  it('自制装备的跟随设置留得住，k 夹在 0 ~ 1', () => {
    const item = sanitizeItem(({
      id: 'custom_z', name: 'z', slot: 'legs', stats: {}, tags: [],
      parts: [{ slot: 'pelvis', image: '/equipment/a.svg', pivot: [0, 0], follow: { side: 'back', k: 3 } }],
    }) as never);
    expect(item.parts[0].follow).toEqual({ side: 'back', k: 1 });
  });
});
