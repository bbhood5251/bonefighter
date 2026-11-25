import type { Loadout } from '../equipment/types';

// 成套配装：电脑对手按种子挑一套；配装面板里也能一键套用，方便试技能组合。

export interface Kit {
  id: string;
  name: string;
  /** 这套能用的招式（只用于展示） */
  blurb: string;
  loadout: Loadout;
  /** 这套绑定的站姿 / 胜利动作 / 体型（选人时一起套用；不写用默认的） */
  stance?: string;
  victory?: string;
  body?: string;
  /** 选人界面上的一句话介绍 */
  tagline?: string;
}

/** 一位玩家这一局的完整样子：装备 + 站姿 + 胜利动作 + 体型 */
export interface KitLook {
  loadout: Loadout;
  stance: string;
  victory: string;
  body: string;
}

export function kitLook(k: Kit): KitLook {
  return { loadout: k.loadout, stance: k.stance ?? 'karate', victory: k.victory ?? 'fist', body: k.body ?? 'standard' };
}

export const KITS: readonly Kit[] = [
  {
    id: 'flame', name: '炎拳', blurb: '波动·爆炎波、升龙·炎龙拳、飞身蹬、撑地回旋',
    stance: 'karate', victory: 'fist', body: 'standard', tagline: '以火焰拳脚正面硬碰的格斗家',
    loadout: { hands: 'gauntlet_flame', head: 'crown_flame', torso: 'robe_flame', arms: 'bracer_flame', feet: 'boots_wind' },
  },
  {
    id: 'ninja', name: '疾风忍者', blurb: '风刃、鹰落踢、滑铲、疾风脚、闪身、翻滚、见切',
    stance: 'ninja', victory: 'spin', body: 'standard', tagline: '来去如风，靠闪避和远程风刃周旋',
    loadout: { head: 'hood_ninja', hands: 'gloves_wind', legs: 'wraps_wind', feet: 'boots_wind', back: 'cape_wind' },
  },
  {
    id: 'juggernaut', name: '重装', blurb: '抱摔、铁山靠、重锤、大剑、霸体、化劲',
    stance: 'heavy', victory: 'flex', body: 'standard', tagline: '背着大剑的铁罐头，硬吃一击再还手',
    loadout: { torso: 'chest_iron', head: 'helm_iron', legs: 'greaves_iron', back: 'sword_back', hands: 'gauntlet_iron' },
  },
  {
    id: 'bulwark', name: '盾卫', blurb: '铁壁、化劲、防反、再生、铁山靠、升龙',
    stance: 'heavy', victory: 'cross', body: 'standard', tagline: '举盾当身、防反，最难打穿的一套',
    loadout: { arms: 'shield_arm', torso: 'chest_iron', head: 'helm_iron', legs: 'greaves_iron', hands: 'gauntlet_iron', feet: 'boots_iron' },
  },
  {
    id: 'power', name: '钢誓动力甲', blurb: '喷射跳、升龙、抱摔、铁山靠、重锤、霸体、再生、防反、化劲',
    stance: 'heavy', victory: 'bow', body: 'standard', tagline: '重甲配推进背包，能飞的坦克',
    loadout: { head: 'pa_helm', torso: 'pa_chest', arms: 'pa_pauldron', hands: 'pa_gauntlet', legs: 'pa_greaves', feet: 'pa_boots', back: 'pa_jumppack' },
  },
  {
    id: 'waltz', name: '铁舞竞速', blurb: '疾轮突、回旋刃踢、落雷踵、见势掌、残影步、千刃舞、见切、鹰落踢、旋风腿',
    stance: 'ironwaltz', victory: 'spin', body: 'lithe', tagline: '轮滑义体，读招、穿身、旋踢',
    loadout: { head: 'mb_visor', torso: 'mb_suit', arms: 'mb_blades', hands: 'mb_knuckles', legs: 'mb_greaves', feet: 'mb_skates' },
  },
  {
    id: 'blood', name: '血爪', blurb: '吸血、裂爪突·追爪·裂空爪、低爪撩、二段跳',
    stance: 'boxing', victory: 'cross', body: 'standard', tagline: '钢爪连段、吸血续航的野兽',
    loadout: { head: 'mask_oni', torso: 'robe_blood', hands: 'claws', back: 'wings', feet: 'boots_wind' },
  },
  {
    id: 'exorcist', name: '银誓驱魔士', blurb: '破魔升斩、圣痕突、大剑、抱摔、铁山靠、霸体、铁山崩',
    stance: 'sword', victory: 'bow', body: 'agile', tagline: '背着驱魔大剑的剑士，力敏兼备，蓄满的突刺防不住',
    loadout: { head: 'ex_hair', torso: 'ex_suit', back: 'ex_sword', arms: 'ex_pauldron', hands: 'ex_gloves', legs: 'ex_legs', feet: 'ex_boots' },
  },
  {
    id: 'crimson', name: '绯红法师', blurb: '波动·爆炎波、炎柱、火焰地雷、魔法护盾、瞬身、炎缚、陨炎弹',
    stance: 'sword', victory: 'bow', body: 'agile', tagline: '操纵火焰的远程法师',
    loadout: { head: 'cm_hair', torso: 'cm_tunic', back: 'cm_cape', arms: 'cm_pauldron', hands: 'cm_gloves', legs: 'cm_legs', feet: 'cm_boots' },
  },
];
