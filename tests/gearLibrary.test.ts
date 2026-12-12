import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { GEAR_SLOTS, LIBRARY, allAssets, applyAsset, assetPart, boneKey, type GearAsset } from '../src/equipment/assets';
import { sanitizeRemoteItems } from '../src/equipment/registry';
import type { EquipPart } from '../src/equipment/types';

// 素材库在游戏这一侧：素材怎么变成贴在骨骼上的部件、设计装备时能选哪些、联机时放不放行。

const glove: GearAsset = {
  id: 'glove_test', name: '测试手套', bone: 'hand_R',
  side: '/gear-assets/glove_test/side.png', quarter: '/gear-assets/glove_test/quarter.png',
  px: [96, 80], size: [24, 20], pivot: [4, 10], style: '手绘', tags: [], source: 'library',
};

describe('素材 → 部件', () => {
  it('4 倍图缩回游戏尺寸：缩放 0.25，挂点换算成图片像素；旋转 / 图层 / 对称取插槽的约定', () => {
    expect(assetPart(glove)).toEqual({
      slot: 'hand_R', image: glove.side, image45: glove.quarter, pivot: [16, 40], offset: [0, 0],
      rotation: 0, scale: 0.25, layer: 'over', symmetric: true,
    });
    const cape = assetPart({ ...glove, bone: 'back', px: [54, 84], size: [54, 84], pivot: [40, 22], quarter: undefined });
    expect(cape).toMatchObject({ rotation: -90, layer: 'behind', scale: 1, pivot: [40, 22] });
    expect(cape.image45).toBeUndefined();
    expect(cape.symmetric).toBeUndefined();
    expect(assetPart({ ...glove, bone: 'head', px: [200, 200], size: [50, 50], pivot: [25, 38] })).toMatchObject({ rotation: 90, pivot: [100, 152] });
  });

  it('画在游戏里的大小和原版一样：图片像素 × 缩放 = 画布', () => {
    const p = assetPart(glove);
    expect(glove.px[0] * p.scale).toBe(GEAR_SLOTS.hand_R.canvas[0]);
    expect(p.pivot[0] * p.scale).toBe(GEAR_SLOTS.hand_R.pivot[0]);
  });

  it('喷口位置跟着换算', () => {
    expect(assetPart({ ...glove, thrusters: [[10, 5]] }).thrusters).toEqual([[40, 20]]);
  });
});

describe('设计装备时能选的素材', () => {
  const all = allAssets(BUILTIN_ITEMS);

  it('内置装备的原版图都在里面，每张只出现一次，知道自己画的是哪个插槽', () => {
    const images = new Set(BUILTIN_ITEMS.flatMap((it) => it.parts.map((p) => p.image)));
    expect(all.length).toBe(new Set(all.map((a) => a.side)).size);
    for (const src of images) expect(all.some((a) => a.side === src), src).toBe(true);
    for (const a of all) expect(GEAR_SLOTS[a.bone], `${a.id} ${a.bone}`).toBeDefined();
    expect(all.find((a) => a.id === 'gauntlet_flame')).toMatchObject({ bone: 'hand_R', source: 'generated', quarter: '/equipment/gauntlet_flame_q.svg' });
    expect(new Set(all.map((a) => a.bone)).size).toBeGreaterThanOrEqual(9);
  });

  it('素材库里的排在前面', () => {
    expect(all.slice(0, LIBRARY.length).every((a) => a.source === 'library')).toBe(true);
  });

  it('把素材套到部件上：换图、挂点、缩放；插槽同一侧的保留，不合适的换掉', () => {
    const p: EquipPart = { slot: 'hand_L', image: 'x', pivot: [1, 1], offset: [3, 3], rotation: 45, scale: 2, layer: 'front', image45: 'y', pivot45: [9, 9] };
    applyAsset(p, glove, BUILTIN_ITEMS);
    expect(p).toMatchObject({ slot: 'hand_L', image: glove.side, image45: glove.quarter, pivot: [16, 40], scale: 0.25, rotation: 0, layer: 'over', offset: [0, 0] });
    expect(p.pivot45).toBeUndefined();
    const q: EquipPart = { slot: 'torso', image: 'x', pivot: [1, 1], offset: [0, 0], rotation: 90, scale: 1, layer: 'over' };
    applyAsset(q, glove, BUILTIN_ITEMS);
    expect(boneKey(q.slot)).toBe('hand_R');
  });

  it('选原版图：照内置装备里那个部件的摆法', () => {
    const src = BUILTIN_ITEMS.find((it) => it.id === 'helm_iron')!.parts[0];
    const p: EquipPart = { slot: 'head', image: 'x', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 3, layer: 'over' };
    applyAsset(p, all.find((a) => a.side === src.image)!, BUILTIN_ITEMS);
    expect(p).toMatchObject({ image: src.image, image45: src.image45, pivot: src.pivot, rotation: 90, scale: 1, hidesHair: true });
    expect(p.pivot).not.toBe(src.pivot);
  });
});

describe('联机', () => {
  it('对方装备用素材库里的图：放行；别的本地路径和外部地址：去掉', () => {
    const item = (image: string, image45?: string) => ({
      id: 'custom_x', name: 'x', slot: 'hands', stats: { str: 0, agi: 0, end: 0, wgt: 1 }, tags: [],
      parts: [{ ...assetPart(glove), image, ...(image45 ? { image45 } : {}) }],
    });
    expect(sanitizeRemoteItems([item(glove.side, glove.quarter)])[0].parts[0]).toMatchObject({ image: glove.side, image45: glove.quarter });
    expect(sanitizeRemoteItems([item('/gear-assets/a_b2/side.webp')])[0].parts).toHaveLength(1);
    for (const bad of ['/gear-assets/../secret/side.png', '/gear-assets/x/other.png', 'https://example.com/gear-assets/x/side.png', '/gear-assets/X/side.png']) {
      expect(sanitizeRemoteItems([item(bad)])[0].parts, bad).toHaveLength(0);
    }
    expect(sanitizeRemoteItems([item(glove.side, 'https://example.com/q.png')])[0].parts[0].image45).toBeUndefined();
  });
});
