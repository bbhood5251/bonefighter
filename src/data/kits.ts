import type { Loadout } from '../equipment/types';

// 成套配装：电脑对手按种子挑一套；配装面板里也能一键套用，方便试技能组合。

export interface Kit {
  id: string;
  name: string;
  /** 这套能用的招式（只用于展示） */
  blurb: string;
  loadout: Loadout;
}

export const KITS: readonly Kit[] = [
  {
    id: 'flame', name: '炎拳', blurb: '波动·爆炎波、升龙·炎龙拳、飞身蹬、撑地回旋',
    loadout: { hands: 'gauntlet_flame', head: 'crown_flame', torso: 'robe_flame', arms: 'bracer_flame', feet: 'boots_wind' },
  },
  {
    id: 'ninja', name: '疾风忍者', blurb: '风刃、鹰落踢、滑铲、疾风脚、闪身、翻滚、见切',
    loadout: { head: 'hood_ninja', hands: 'gloves_wind', legs: 'wraps_wind', feet: 'boots_wind', back: 'cape_wind' },
  },
  {
    id: 'juggernaut', name: '重装', blurb: '抱摔、铁山靠、重锤、大剑、霸体、化劲',
    loadout: { torso: 'chest_iron', head: 'helm_iron', legs: 'greaves_iron', back: 'sword_back', hands: 'gauntlet_iron' },
  },
  {
    id: 'bulwark', name: '盾卫', blurb: '铁壁、化劲、防反、再生、铁山靠、升龙',
    loadout: { arms: 'shield_arm', torso: 'chest_iron', head: 'helm_iron', legs: 'greaves_iron', hands: 'gauntlet_iron', feet: 'boots_iron' },
  },
  {
    id: 'power', name: '钢誓动力甲', blurb: '喷射跳、升龙、抱摔、铁山靠、重锤、霸体、再生、防反、化劲',
    loadout: { head: 'pa_helm', torso: 'pa_chest', arms: 'pa_pauldron', hands: 'pa_gauntlet', legs: 'pa_greaves', feet: 'pa_boots', back: 'pa_jumppack' },
  },
  {
    id: 'waltz', name: '铁舞竞速', blurb: '疾轮突、回旋刃踢、落雷踵、见势掌、残影步、千刃舞、见切、鹰落踢、旋风腿',
    loadout: { head: 'mb_visor', torso: 'mb_suit', arms: 'mb_blades', hands: 'mb_knuckles', legs: 'mb_greaves', feet: 'mb_skates' },
  },
  {
    id: 'blood', name: '血爪', blurb: '吸血、裂爪突·追爪·裂空爪、低爪撩、二段跳',
    loadout: { head: 'mask_oni', torso: 'robe_blood', hands: 'claws', back: 'wings', feet: 'boots_wind' },
  },
  {
    id: 'crimson', name: '绯红法师', blurb: '波动·爆炎波、炎柱、陨炎弹、流星坠、旋风腿、翻滚',
    loadout: { head: 'cm_hair', torso: 'cm_tunic', back: 'cm_cape', arms: 'cm_pauldron', hands: 'cm_gloves', legs: 'cm_legs', feet: 'cm_boots' },
  },
];
