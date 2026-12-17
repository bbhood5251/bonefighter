// 内置装备的英文名（按 id）。新增内置装备时在这里加一条。
import type { EquipItem } from '../../equipment/types';

type En = Partial<Pick<EquipItem, 'name'>>;

export const EN_EQUIPMENT: Record<string, En> = {
  // 外观：躯体 / 脸 / 发型
  fl_body: { name: 'Blaze Fist · Fighter Physique' },
  fl_face: { name: 'Blaze Fist · Flame-Marked Face' },
  fl_hair: { name: 'Blaze Fist · Blazing Hair' },
  nj_body: { name: 'Ninja · Night Garb' },
  nj_face: { name: 'Ninja · Masked Face' },
  nj_hair: { name: 'Ninja · Short Spiky Hair' },
  jg_body: { name: 'Juggernaut · Brawler' },
  jg_face: { name: 'Juggernaut · Full Beard' },
  jg_hair: { name: 'Juggernaut · Buzz Cut' },
  bw_body: { name: 'Bulwark · Veteran' },
  bw_face: { name: 'Bulwark · White Beard' },
  bw_hair: { name: 'Bulwark · Short Gray Hair' },
  pa_body: { name: 'Power Armor · Pilot' },
  pa_face: { name: 'Power Armor · Barcode Tattoo' },
  mb_body: { name: 'Iron Waltz · Racing Suit' },
  mb_face: { name: 'Iron Waltz · Girl' },
  mb_hair: { name: 'Iron Waltz · Short Magenta Hair' },
  bl_body: { name: 'Blood Claw · Pale Physique' },
  bl_face: { name: 'Blood Claw · Blood Streaks' },
  bl_hair: { name: 'Blood Claw · Long White Hair' },
  ex_body: { name: 'Exorcist · Undersuit' },
  ex_face: { name: 'Exorcist · Blue Eyes' },
  cm_body: { name: 'Crimson Mage · Fitted Undershirt' },
  cm_face: { name: 'Crimson Mage · Amber Eyes' },
  hy_body: { name: 'Hunyuan · Tai Chi Boxer' },
  hy_face: { name: 'Hunyuan · Calm Brows' },
  hy_hair: { name: 'Hunyuan · Topknot' },

  // 头
  helm_iron: { name: 'Iron Helm' },
  hood_ninja: { name: 'Ninja Headband' },
  mask_oni: { name: 'Oni Mask' },
  tac_visor: { name: 'Tactical Goggles' },
  crown_flame: { name: 'Flame Crown' },
  // 身体
  chest_iron: { name: 'Iron Breastplate' },
  vest_leather: { name: 'Leather Armor' },
  robe_blood: { name: 'Blood-Etched Garb' },
  robe_flame: { name: 'Flame-Etched Robe' },
  // 后背
  cape_wind: { name: 'Gale Cape' },
  wings: { name: 'Wings' },
  sword_back: { name: 'Slung Greatsword' },
  // 手臂
  bracer_iron: { name: 'Iron Bracers' },
  shield_back: { name: 'Tower Shield' },
  neuro_bracer: { name: 'Neural Bracers' },
  bracer_flame: { name: 'Flame Bracers' },
  // 手
  gauntlet_iron: { name: 'Iron Gauntlets' },
  claws: { name: 'Steel Claws' },
  gloves_wind: { name: 'Gale Gloves' },
  gauntlet_flame: { name: 'Blaze Gauntlets' },
  // 腿 / 足
  greaves_iron: { name: 'Iron Greaves' },
  wraps_wind: { name: 'Gale Leg Wraps' },
  boots_iron: { name: 'Iron Boots' },
  boots_wind: { name: 'Gale Boots' },

  // 钢誓动力甲
  pa_helm: { name: 'Power Armor · Helmet' },
  pa_chest: { name: 'Power Armor · Chestplate' },
  pa_pauldron: { name: 'Power Armor · Pauldrons' },
  pa_gauntlet: { name: 'Power Gauntlets' },
  pa_greaves: { name: 'Power Armor · Leg Plates' },
  pa_boots: { name: 'Power Armor · Boots' },
  pa_jumppack: { name: 'Jump Pack' },
  pa_jetgreaves: { name: 'Jet Greaves' },

  // 铁舞竞速义体
  mb_visor: { name: 'Racing Visor Helm' },
  mb_suit: { name: 'Racing Cyber-Body' },
  mb_blades: { name: 'Wrist Blades' },
  mb_knuckles: { name: 'Iron Waltz Palm Guards' },
  mb_greaves: { name: 'Skate Shin Guards' },
  mb_skates: { name: 'Blade Skates' },

  // 绯红法师
  cm_hair: { name: 'Crimson Mage · Flame Hair' },
  cm_tunic: { name: 'Crimson Mage · Tunic' },
  cm_cape: { name: 'Crimson Mage · Nightfall Cape' },
  cm_pauldron: { name: 'Crimson Mage · Obsidian Pauldrons' },
  cm_gloves: { name: 'Crimson Mage · Spell Gloves' },
  cm_legs: { name: 'Crimson Mage · High Boots' },
  cm_boots: { name: 'Crimson Mage · White Boots' },

  // 银誓驱魔士
  ex_hair: { name: 'Exorcist · Short Pale-Gold Hair' },
  ex_suit: { name: 'Exorcist · White Battle Garb' },
  ex_sword: { name: 'Exorcist Greatsword' },
  ex_pauldron: { name: 'Exorcist · Silver Pauldrons' },
  ex_gloves: { name: 'Exorcist · Silver Gloves' },
  ex_legs: { name: 'Exorcist · Silver Greaves' },
  ex_boots: { name: 'Exorcist · Silver War Boots' },
  // BOSS 大师马
  mds_head: { name: 'Master Ma · Hunyuan Headband' },
  tc_jacket: { name: 'Tai Chi · Training Jacket' },
  mds_back: { name: 'Master Ma · Yin-Yang Emblem' },
  tc_sleeves: { name: 'Tai Chi · Wide Sleeves' },
  mds_hands: { name: 'Master Ma · Push Hands' },
  tc_pants: { name: 'Tai Chi · Lantern Trousers' },
  tc_shoes: { name: 'Tai Chi · Layered-Sole Cloth Shoes' },
  hy_jacket: { name: 'Hunyuan · Training Jacket' },
  hy_sleeves: { name: 'Hunyuan · Wide Sleeves' },
  hy_pants: { name: 'Hunyuan · Lantern Trousers' },
  hy_shoes: { name: 'Hunyuan · Cloth Shoes' },
  mk_head: { name: 'Colossus · Command Pod' },
  mk_chest: { name: 'Colossus · Shield Core' },
  mk_back: { name: 'Colossus · Missile Pod' },
  mk_arms: { name: 'Colossus · Thruster Arms' },
  mk_hands: { name: 'Colossus · Iron Fists' },
  mk_legs: { name: 'Colossus · Flame Legs' },
  mk_feet: { name: 'Colossus · Stomper Boots' },
};
