import type { Loadout } from '../equipment/types';
import { localize } from '../i18n/lang';
import { EN_KITS } from '../i18n/en/kits';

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
  /** 这套绑定的配色（render/colors.ts 的配色规格，如 'hair:3ad0ff,neon:ff4fd8'）；不写用所在那一侧默认的 */
  colors?: string;
  /** 选人界面上的一句话介绍 */
  tagline?: string;
  /** BOSS：只当电脑对手，玩家选不到（穿的是带 boss 标签的装备） */
  boss?: boolean;
  /**
   * 和这个对手打的舞台（背景），写 render/stage.ts 里 STAGES 的 id；不写 = 照玩家自己选的舞台 / 「自动」。
   * 管理员还能在对战电脑的暂停菜单里全服改（data/kitStages.ts），改了的盖过这里
   */
  stage?: string;
}

/** 一位玩家这一局的完整样子：装备 + 站姿 + 胜利动作 + 体型 + 配色 */
export interface KitLook {
  loadout: Loadout;
  stance: string;
  victory: string;
  body: string;
  /** 配色规格，'' = 这一侧默认的 */
  colors: string;
}

export function kitLook(k: Kit): KitLook {
  return { loadout: k.loadout, stance: k.stance ?? 'karate', victory: k.victory ?? 'fist', body: k.body ?? 'standard', colors: k.colors ?? '' };
}

// 每套都有自己的躯体（skin）和脸（face，带表情和立绘），有的还有发型（hair）；体型后面带的是体格「大小:胖瘦」
const KIT_LIST: Kit[] = [
  {
    id: 'flame', name: '炎拳', blurb: '波动·爆炎波、升龙·炎龙拳、撑地回旋、回受、骨头踢',
    stance: 'karate', victory: 'fist', body: 'standard:105:105', tagline: '以火焰拳脚正面硬碰的格斗家',
    colors: 'hair:ff7a1a,gi:7a2416,pants:3a2a22,neon:ffb21f',
    loadout: { skin: 'fl_body', face: 'fl_face', hair: 'fl_hair', hands: 'gauntlet_flame', head: 'crown_flame', torso: 'robe_flame', arms: 'bracer_flame', feet: 'boots_wind' },
  },
  {
    id: 'ninja', name: '疾风忍者', blurb: '旋风腿、手里剑、空中手里剑、风魔手里剑、风舞、御风、替身、分身术、背刺、鹰落踢、滑铲、疾风脚、闪身、翻滚、见切',
    stance: 'ninja', victory: 'spin', body: 'standard:95:90', tagline: '来去如风，地上甩手里剑，跳起来打一整套空中连段',
    colors: 'hair:1a1f2b,skin:c9a183,gi:22303a,pants:1c232b,neon:28f0b4',
    loadout: { skin: 'gm_base', face: 'nj_face', hair: 'nj_hair', head: 'hood_ninja', hands: 'gloves_wind', legs: 'wraps_wind', feet: 'boots_wind', back: 'cape_wind' },
  },
  {
    id: 'juggernaut', name: '重装', blurb: '飞身蹬、抱摔、铁山靠、摆锤、大剑、刃反、问天、压制、霸体、化劲',
    stance: 'heavy', victory: 'flex', body: 'standard:115:120', tagline: '背着大剑的铁罐头，硬吃一击再还手',
    colors: 'hair:6b5a48,gi:4a4f57,pants:33373d,neon:ffb21f',
    loadout: { skin: 'gm_base', face: 'jg_face', hair: 'jg_hair', torso: 'chest_iron', head: 'helm_iron', legs: 'greaves_iron', back: 'sword_back', hands: 'gauntlet_iron' },
  },
  {
    id: 'bulwark', name: '盾卫', blurb: '格挡、铁壁、盾牌冲锋·冲锋滑铲·盾牌跃击、抱摔·碾压、化劲、防反、自动回血、铁山靠、飞身蹬',
    stance: 'heavy', victory: 'cross', body: 'standard:110:115', tagline: '背着塔盾的铁卫：举盾硬挡、顶着盾冲锋，最难打穿的一套',
    colors: 'hair:d8d2c4,gi:2f4a6b,pants:2a3340,neon:6fb7ff',
    loadout: { skin: 'gm_base', face: 'bw_face', hair: 'bw_hair', back: 'shield_back', arms: 'bracer_iron', torso: 'chest_iron', head: 'helm_iron', legs: 'greaves_iron', hands: 'gauntlet_iron', feet: 'boots_iron' },
  },
  {
    id: 'power', name: '钢誓动力甲', blurb: '喷射跳、肩炮、腕炮、过载、飞身蹬、抱摔、铁山靠、摆锤、霸体、自动回血、化劲',
    stance: 'heavy', victory: 'bow', body: 'standard:110:110', tagline: '重甲配推进背包，能飞的坦克',
    colors: 'hair:2b2b33,gi:3d4a38,pants:2c332a,neon:9dff3a',
    loadout: { skin: 'gm_base', face: 'pa_face', head: 'pa_helm', torso: 'pa_chest', arms: 'pa_pauldron', hands: 'pa_gauntlet', legs: 'pa_greaves', feet: 'pa_boots', back: 'pa_jumppack' },
  },
  {
    id: 'waltz', name: '铁舞竞速', blurb: '疾轮突、回旋刃踢、回旋掌、地旋刃、空旋刃、落雷踵、见势掌、残影步、千刃舞、见切、鹰落踢',
    stance: 'ironwaltz', victory: 'spin', body: 'lithe:95:95', tagline: '轮滑义体，读招、穿身、旋踢',
    colors: 'hair:ff4fd8,skin:e2b8a0,gi:2a2440,pants:1d1a2e,neon:ff4fd8',
    loadout: { skin: 'gc_base', face: 'mb_face', hair: 'mb_hair', head: 'mb_visor', torso: 'mb_suit', arms: 'mb_blades', hands: 'mb_knuckles', legs: 'mb_greaves', feet: 'mb_skates' },
  },
  {
    id: 'blood', name: '血爪', blurb: '吸血、血杀、扑袭、组合拳一式·组合拳二式·裂空爪、组合拳三式、扑爪、二段跳',
    stance: 'boxing', victory: 'cross', body: 'standard:100:95', tagline: '钢爪连段、吸血续航的野兽',
    colors: 'hair:f2f2f2,skin:b9a39a,gi:3a1018,pants:1c1216,neon:ff2a4a',
    loadout: { skin: 'gm_base', face: 'bl_face', hair: 'bl_hair', head: 'mask_oni', torso: 'robe_blood', hands: 'claws', back: 'wings', feet: 'boots_wind' },
  },
  {
    id: 'exorcist', name: '银誓驱魔士', blurb: '誓言觉醒、波动剑、破魔升斩、圣痕突、大剑、抱摔、铁山靠、霸体',
    stance: 'sword', victory: 'bow', body: 'agile', tagline: '背着驱魔大剑的剑士，力敏兼备，蓄满的突刺防不住',
    colors: 'hair:e9d9a6,skin:e8c4ad,gi:e8e8ee,pants:3a3f52,neon:9fd6ff',
    loadout: { skin: 'gc_base', face: 'ex_face', head: 'ex_hair', torso: 'ex_suit', back: 'ex_sword', arms: 'ex_pauldron', hands: 'ex_gloves', legs: 'ex_legs', feet: 'ex_boots' },
  },
  {
    id: 'crimson', name: '绯红法师', blurb: '波动·爆炎波、炎柱、火焰地雷、魔法护盾、瞬身、炎缚、炎弹、炎龙波',
    stance: 'karate', victory: 'bow', body: 'agile:95:95', tagline: '操纵火焰的远程法师',
    colors: 'hair:c21f3a,skin:e6c0a8,gi:5a1626,pants:2a1a22,neon:ff5a1f',
    loadout: { skin: 'gc_base', face: 'cm_face', head: 'cm_hair', torso: 'cm_tunic', back: 'cm_cape', arms: 'cm_pauldron', hands: 'cm_gloves', legs: 'cm_legs', feet: 'cm_boots' },
  },
  {
    // 混元太极：大师马那套太极的玩家版。高敏 + 高耐、轻、力弱：又快又耐打，一下打不疼。必杀技是大师马几招的弱化版
    id: 'hunyuan', name: '混元太极', blurb: '探掌、双按掌、金鸡独立、白鹤分脚、托天掌、仆步下势、腾空蹬脚、化劲推手、单鞭、云手、通臂劈',
    stance: 'taichi', victory: 'bow', body: 'standard', tagline: '又快又耐打的太极拳手：化开来招，单鞭接云手',
    colors: 'hair:1c1a18,skin:e2bd9c,gi:2a2c33,pants:ece6da,neon:d8d2c4',
    loadout: { skin: 'gm_base', face: 'hy_face', hair: 'hy_hair', torso: 'hy_jacket', arms: 'hy_sleeves', legs: 'hy_pants', feet: 'hy_shoes' },
  },
  {
    // 苍星枪手：二游式的少女枪手，枪斗术的配套。敏高、带科技、力和耐低：中远距离用变形枪压制，近身只有几下体术
    id: 'azure', name: '苍星枪手', blurb: '拍击、肘击、截腿、蹬开、低扫、连射、重狙、跳跃连射、聚能激光炮',
    stance: 'gunner', victory: 'spin', body: 'lithe:95:95', tagline: '变形枪少女：连射压制、蹲伏重狙破防，攒满一格轰一炮激光',
    colors: 'hair:dfe8f5,skin:f4d8c6,gi:e4e9f2,pants:1c2233,neon:3ad0ff',
    loadout: { skin: 'gc_base', face: 'gs_face', hair: 'gs_hair', head: 'gs_headset', torso: 'gs_jacket', back: 'gs_cell', arms: 'gs_terminal', hands: 'gs_gloves', legs: 'gs_kneepad', feet: 'gs_boots' },
  },
  {
    // 裁剪测试（本地试验）：设定图直接裁成位图拼的苍星枪手
    id: 'azure_cut', name: '苍星枪手·裁剪', blurb: '拍击、肘击、截腿、蹬开、低扫、连射、重狙、跳跃连射、聚能激光炮',
    stance: 'gunner', victory: 'spin', body: 'lithe:95:95', tagline: '设定图直接裁剪拼出来的测试角色',
    colors: 'hair:dfe8f5,skin:f4d8c6,gi:e4e9f2,pants:1c2233,neon:3ad0fe',
    loadout: { skin: 'gc_base', face: 'gc_base_face', hair: 'gc_base_hair', head: 'gc_headset', torso: 'gc_jacket', back: 'gc_cell', arms: 'gc_terminal', hands: 'gc_gloves', legs: 'gc_kneepad', feet: 'gc_boots' },
  },
];

/**
 * BOSS：只当电脑对手（选人界面电脑那一边的「挑战 BOSS」），不进玩家能选的套装、不进随机对手和爬塔。
 * 穿带 boss 标签的高数值装备（data/equipment.ts 的 BOSS_GEAR），外观先借用现成的躯体 / 脸 / 发型
 */
const BOSS_LIST: Kit[] = [
  {
    id: 'ma_dashuai', name: '大师马', boss: true, blurb: '探掌、连鞭、金鸡独立、白鹤分脚、托天掌、仆步下势、腾空蹬脚、三鞭、四鞭、五鞭、接化发、雷附、扑袭',
    stance: 'taichi', victory: 'bow', stage: 'gl_hall', body: 'standard:110:110', tagline: '太极宗师：借力打力，一掌把人按出场外',
    colors: 'hair:e8e4dc,skin:d9b28f,gi:f1ede2,pants:1f1f24,neon:f4f4f4',
    loadout: {
      skin: 'gm_base', face: 'bw_face', hair: 'bw_hair',
      head: 'mds_head', torso: 'tc_jacket', back: 'mds_back', arms: 'tc_sleeves', hands: 'mds_hands', legs: 'tc_pants', feet: 'tc_shoes',
    },
  },
  {
    // 巨型机甲：重型机体跳不起来、抓不动，靠部位上的周期招式压人（肩炮、导弹、喷火、喷气冲拳、护盾、霸体），每个部位打坏就少一招。
    // 肩炮打完散热 3 秒是主要的反打机会
    id: 'colossus', name: '巨像 MK-Ⅸ', boss: true, blurb: '直拳、铁拳、前蹬、踩地震、腿部喷火、喷气冲拳、火箭飞拳、磁力牵引、背部导弹、力场护盾、超载、全屏肩炮、装甲反冲',
    stance: 'mech', victory: 'cross', stage: 'px_factory', body: 'standard:170:110:boss', tagline: '超重的装甲巨像：跳不起来、打不出硬直，近身挨一下就上天。打一下就跑',
    colors: 'skin:3a404c,gi:2b313b,pants:1f242c,neon:1fe4ff',
    loadout: { skin: 'gm_base', face: 'pa_face', head: 'mk_head', torso: 'mk_chest', back: 'mk_back', arms: 'mk_arms', hands: 'mk_hands', legs: 'mk_legs', feet: 'mk_feet' },
  },
];

/** 英文模式下名字和介绍换成英文（src/i18n/en/kits.ts） */
export const KITS: readonly Kit[] = localize(KIT_LIST, EN_KITS);
export const BOSS_KITS: readonly Kit[] = localize(BOSS_LIST, EN_KITS);

/** 玩家能选的套装；管理员（调试用）连 BOSS 也能选 */
export function selectableKits(admin: boolean): readonly Kit[] {
  return admin ? [...KITS, ...BOSS_KITS] : KITS;
}
