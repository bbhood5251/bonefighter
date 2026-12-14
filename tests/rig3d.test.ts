import { describe, expect, it } from 'vitest';
import type { EquipPart, EquipView } from '../src/equipment/types';
import { BODY_URL, headModeled, outfitKey, outfitUrls, placeBones, planSlot, screenOf, slotFit } from '../src/render/rig3d/layout';
import { BONES, projectSkeleton, solvePose, yawView } from '../src/render/skeleton';

// 3D 人物画法里不碰 WebGL 的那一半（render/rig3d/layout.ts）：骨骼怎么摆、每个插槽画哪些模型。
// 真正的渲染（backend.ts）要 WebGL，测试环境没有，用 rig3d.html 对照页看。

const part = (slot: string, layer: EquipPart['layer'], node?: string, extra: Partial<EquipPart> = {}): EquipPart => ({
  slot, image: 'x.svg', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer,
  ...(node ? { model: { url: '/m.glb', node: node.replace(/^\+/, ''), ...(node.startsWith('+') ? { mode: 'attach' as const } : {}) } } : {}),
  ...extra,
});
const view = (...parts: EquipPart[]): EquipView => {
  const v: EquipView = {};
  for (const p of parts) (v[p.slot] ??= { behind: [], under: [], body: [], over: [], front: [] })[p.layer].push(p);
  return v;
};

describe('骨骼摆法', () => {
  it('关节转身后的屏幕位置和 2D 的投影一致（任意姿势、任意转身角度）', () => {
    const sk = solvePose({ torso: -70, upper_arm_R: 120, forearm_R: -40, thigh_L: 130, shin_L: 30, head: 10 });
    const place = placeBones(sk);
    for (const yaw of [0, 14, 32, 90, 135, 180, 270, 300]) {
      const flat = projectSkeleton(sk, yawView(yaw));
      for (const b of BONES) {
        const p = screenOf(place[b.name], yaw);
        expect(p.x).toBeCloseTo(flat[b.name].x, 6);
        expect(p.y).toBeCloseTo(flat[b.name].y, 6);
      }
    }
  });

  it('角度取反（游戏里顺时针为正、y 朝下；3D 里 y 朝上），远侧的段镜像', () => {
    const place = placeBones(solvePose({}));
    expect(place.torso.rot).toBeCloseTo(Math.PI / 2);
    expect(place.thigh_R.rot).toBeCloseTo(-Math.PI / 2);
    expect(place.upper_arm_R.z).toBe(16);
    expect(place.upper_arm_L.z).toBe(-16);
    expect(place.thigh_L.z).toBe(-10);
    expect(place.thigh_L.mirror).toBe(true);
    expect(place.thigh_R.mirror).toBe(false);
    expect(place.torso.y).toBeCloseTo(0);
    expect(place.neck.y).toBeCloseTo(46);
  });

  it('体型：四肢按 limb 收细，女性体型的躯干收窄，胯前后左右一起收', () => {
    const body = { female: true, hair: 'bob' as const, limb: 0.84, scale: 1, girth: 1 };
    expect(slotFit('thigh_R', body)).toEqual({ along: 1, across: 0.84 });
    expect(slotFit('torso', body).across).toBeCloseTo(0.78);
    expect(slotFit('pelvis', body)).toEqual({ along: 0.9, across: 1 });
    expect(slotFit('head', body)).toEqual({ along: 1, across: 1 });
  });
});

describe('每个插槽画哪些模型', () => {
  it('没有部件：画基础身体；back 只是挂点，没有身体', () => {
    expect(planSlot(null, 'torso')).toMatchObject({ parts: [], base: true });
    expect(planSlot(null, 'back')).toMatchObject({ parts: [], base: false });
  });

  it('attach 的部件加挂，身体照画；replace 的代替身体', () => {
    const v = view(part('upper_arm_R', 'over', '+pauldron'), part('hand_R', 'over', 'glove'));
    expect(planSlot(v, 'upper_arm_R')).toMatchObject({ base: true, parts: [{ model: { node: 'pauldron' } }] });
    expect(planSlot(v, 'hand_R')).toMatchObject({ base: false, parts: [{ model: { node: 'glove' } }] });
  });

  it('装备的 replace 代替外观（躯体）的 replace；装备只是加挂时外观照画', () => {
    const skin = part('torso', 'body', 'skin_torso');
    const both = view(skin, part('torso', 'over', 'armor'), part('torso', 'over', '+badge'));
    expect(planSlot(both, 'torso').parts.map((p) => p.model!.node)).toEqual(['armor', 'badge']);
    const hung = view(skin, part('torso', 'over', '+badge'));
    expect(planSlot(hung, 'torso').parts.map((p) => p.model!.node)).toEqual(['skin_torso', 'badge']);
    expect(planSlot(hung, 'torso').base).toBe(false);
  });

  it('罩住整个头的头盔：发型部位的部件不画', () => {
    const v = view(part('head', 'body', 'face'), part('head', 'over', '+helm', { hidesHair: true }), part('head', 'over', '+wig', { hair: true }));
    expect(planSlot(v, 'head').parts.map((p) => p.model!.node)).toEqual(['face', 'helm']);
  });

  it('第一版：头不是模型的角色（含什么都没穿的）不用 3D', () => {
    expect(headModeled(null)).toBe(false);
    expect(headModeled(view(part('head', 'over', '+hat')))).toBe(false);
    expect(headModeled(view(part('head', 'body', 'face')))).toBe(true);
  });

  it('要下载的文件：用到的模型，加上还露着基础身体时的 body.glb', () => {
    expect(outfitUrls(view(part('head', 'body', 'face'))).sort()).toEqual([BODY_URL, '/m.glb'].sort());
    expect(outfitKey(view(part('head', 'body', 'face')))).not.toBe(outfitKey(null));
  });
});
