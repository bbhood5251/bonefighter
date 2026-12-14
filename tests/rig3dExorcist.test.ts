import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { buildEquipViews, loadoutItems } from '../src/equipment/registry';
import { fullyModeled } from '../src/render/fighterView';
import { headModeled, planSlot } from '../src/render/rig3d/layout';
import { BONES } from '../src/render/skeleton';

// 银誓驱魔士是第一套 3D 角色：整套装备（含躯体、脸）的每个部件都挂了模型（src/data/equipment.ts 的 modeled），
// 模型由 scripts/3d/build_models.py 生成到 public/equipment3d/。

describe('银誓驱魔士：第一套 3D 角色', () => {
  const kit = KITS.find((k) => k.id === 'exorcist')!;
  const views = buildEquipViews(loadoutItems(kit.loadout), kit.stance);

  it('整套的每个部件都带模型（平时的一身、剑拿在手上的一身），所以用 3D 画', () => {
    for (const v of [views.equip, views.wield.hand_R, views.wield.hand_L]) {
      expect(fullyModeled(v)).toBe(true);
      expect(headModeled(v)).toBe(true);
    }
    expect(planSlot(views.equip, 'back').parts.map((p) => p.model!.node)).toEqual(['ex_cape', 'ex_sword_back']);
    expect(planSlot(views.wield.hand_R, 'hand_R').parts.map((p) => p.model!.node).sort()).toEqual(['ex_gloves', 'ex_sword_hand']);
    expect(planSlot(views.wield.hand_R, 'back').parts.map((p) => p.model!.node)).toEqual(['ex_cape']);
  });

  it('只有脖子还画基础身体；装备代替了躯体的那几段', () => {
    const base = BONES.map((b) => b.name).filter((s) => planSlot(views.equip, s).base);
    expect(base).toEqual(['neck']);
    expect(planSlot(views.equip, 'torso').parts.map((p) => p.model!.node)).toEqual(['ex_suit']);
    expect(planSlot(views.equip, 'forearm_R').parts.map((p) => p.model!.node)).toEqual(['ex_forearm']);
    expect(planSlot(views.equip, 'upper_arm_L').parts.map((p) => p.model!.node)).toEqual(['ex_upper_arm', 'ex_pauldron']);
  });

  it('换掉其中一件没有模型的装备：整个人回到 2D', () => {
    const mixed = buildEquipViews(loadoutItems({ ...kit.loadout, hands: 'gauntlet_iron' }), kit.stance);
    expect(fullyModeled(mixed.equip)).toBe(false);
  });

  it('别的套装不受影响', () => {
    for (const k of KITS.filter((k) => k.id !== 'exorcist')) expect(fullyModeled(buildEquipViews(loadoutItems(k.loadout), k.stance).equip)).toBe(false);
  });
});
