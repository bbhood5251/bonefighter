import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { buildEquipViews, loadoutItems } from '../src/equipment/registry';
import { fullyModeled } from '../src/render/fighterView';
import { headModeled, planSlot } from '../src/render/rig3d/layout';

// 银誓驱魔士是第一套 3D 角色：装备和脸的每个部件都挂了模型（src/data/equipment.ts 的 modeled），
// 模型由 scripts/3d/build_models.py 生成到 public/equipment3d/。
// 现在躯体统一成三类（炎拳 / 素体·女 / 素体·男），她穿的是位图的素体·女，没有模型，所以整个人按 2D 画；
// 装备上的模型还留着，以后给素体配了模型（或者单独给她一副带模型的躯体）就能回到 3D。

describe('银誓驱魔士：第一套 3D 角色', () => {
  const kit = KITS.find((k) => k.id === 'exorcist')!;
  const views = buildEquipViews(loadoutItems(kit.loadout), kit.stance);

  it('装备和头都带模型（平时的一身、剑拿在手上的一身）；躯体是位图素体，所以整个人按 2D 画', () => {
    for (const v of [views.equip, views.wield.hand_R, views.wield.hand_L]) {
      expect(fullyModeled(v)).toBe(false);
      expect(headModeled(v)).toBe(true);
    }
    expect(planSlot(views.equip, 'back').parts.map((p) => p.model!.node)).toEqual(['ex_cape', 'ex_sword_back']);
    expect(planSlot(views.wield.hand_R, 'hand_R').parts.map((p) => p.model!.node).sort()).toEqual(['ex_gloves', 'ex_sword_hand']);
    expect(planSlot(views.wield.hand_R, 'back').parts.map((p) => p.model!.node)).toEqual(['ex_cape']);
  });

  it('装备代替了躯体的那几段', () => {
    expect(planSlot(views.equip, 'torso').parts.map((p) => p.model!.node)).toEqual(['ex_suit']);
    expect(planSlot(views.equip, 'upper_arm_L').parts.filter((p) => p.model).map((p) => p.model!.node)).toEqual(['ex_pauldron']);
  });

  it('换掉其中一件没有模型的装备：整个人回到 2D', () => {
    const mixed = buildEquipViews(loadoutItems({ ...kit.loadout, hands: 'gauntlet_iron' }), kit.stance);
    expect(fullyModeled(mixed.equip)).toBe(false);
  });

  it('没有哪一套按 3D 画', () => {
    for (const k of KITS) expect(fullyModeled(buildEquipViews(loadoutItems(k.loadout), k.stance).equip)).toBe(false);
  });
});
