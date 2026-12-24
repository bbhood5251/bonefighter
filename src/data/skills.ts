import type { MoveData, MoveMod, NormalSlot } from './moves';
import type { Stats } from '../logic/build';
import { localize } from '../i18n/lang';
import { EN_SKILLS } from '../i18n/en/skills';

// 技能规则：装备的标签组合 + 属性门槛 → 解锁必杀技 / 被动，替换某个按键位置上的普通技，或修正它的数值。
// 自定义装备只要带上对应标签，也能参与解锁。

/** quick_slot 可以由多条规则重复给，每条 +1 个一键技能槽 */
/** jet_jump 和 double_jump 一样能在空中再跳一次，只是动作是挺身喷火往上冲（推进背包） */
export type PassiveId = 'double_jump' | 'jet_jump' | 'shield_guard' | 'armor' | 'vampire' | 'auto_missile' | 'auto_shield' | 'auto_repair' | 'auto_heal' | 'radar_boost' | 'mikiri' | 'just_guard' | 'quick_slot' | 'air_dance' | 'air_drift' | 'air_tech' | 'boss_aura' | 'heavy_frame'
  | 'mech_armor';

export interface Requirement {
  /** 全身装备中带该标签的件数下限（每件装备计一次） */
  tags?: Record<string, number>;
  /** 指定部位的装备须带有其中任一标签 */
  slotTags?: Record<string, string[]>;
  /** 总属性下限 */
  stats?: Partial<Stats>;
  /** 总属性上限（例如重量不能超过多少：轻装才使得动的招） */
  statsMax?: Partial<Stats>;
  /** 站姿须是其中之一（站姿 id，见 render/stances.ts）。站姿和装备一样参与解锁 */
  stance?: string[];
}

export interface SkillRule {
  id: string;
  name: string;
  /** move = 解锁新招式；normal = 替换普通技；modifier = 修正普通技数值；passive = 被动 */
  kind: 'move' | 'normal' | 'modifier' | 'passive';
  /** 招式 id（data/moves.ts）或被动 id；modifier 不需要 */
  grants?: string;
  /** kind 为 normal 时：被替换的按键位置。多条规则替换同一位置时，排在前面的生效 */
  replaces?: NormalSlot;
  /** kind 为 modifier 时：修正内容。在替换之后生效，多条修正叠加 */
  modify?: MoveMod;
  /** 出招指令（小键盘记法 + 按键），用于出招表显示 */
  notation?: string;
  desc: string;
  requires: Requirement;
  /** 自定义招式：规则自带招式数据（grants 等于 move.id）。内置规则的招式在 data/moves.ts */
  move?: MoveData;
  /** 由招式编辑器创建 */
  custom?: boolean;
  /** 脚本技能（data/scriptSkills.ts）的附属招式：解锁后一起进招式表，自己出不了，由脚本放（飞行道具、改出的招） */
  parts?: MoveData[];
  /**
   * 不怕部位破坏：解锁之后，条件里 slotTags 写的那个部位被打坏也不失效（照旧要先穿着那件装备才能解锁）。
   * 这个部位要是没有别的会被打掉的技能，配装面板就不给它标 ★
   */
  unbreakable?: boolean;
  /** 这些站姿学不会这一招：条件够了也不解锁，出招表里也不列（机甲站姿没有那些出手很快的通用招） */
  notStance?: string[];
  /** 停用：规则留着（管理员可以在招式编辑器里重新启用），但不参与解锁 */
  disabled?: boolean;
}

const RULES_ZH: SkillRule[] = [
  // ---------------- BOSS 大师马（太极）：太极站姿 + 穿满 4 件 boss 装备才解锁（玩家正常选不到 boss 装备；别的 BOSS 用别的站姿，拿不到这几招）。
  // BOSS 的强度来自被动「宗师气场」（体力 ×1.5、伤害 +30%，logic/build.ts 的 BOSS_HP_PCT / BOSS_DMG_BONUS），不靠堆装备数值。
  // 排在最前面：和波动（236P）、回受（214P）、崩掌（6LP）、太极的站重拳这些同指令 / 同位置的撞了，大师马出的是自己的。
  // 连段：普通技 → 连鞭（站重拳）→ 三鞭（→ + 轻拳）→ 四鞭（236P）
  {
    id: 'boss_aura', name: '宗师气场', kind: 'passive', grants: 'boss_aura', notation: '被动',
    desc: 'BOSS 专属：体力 ×1.5，伤害 +30%。穿满 4 件 BOSS 装备才有',
    requires: { tags: { boss: 4 } },
  },
  {
    // 雷标签：大师马的 BOSS 装备每件带 1 个；凑够 5 个解锁（以后带雷标签的玩家装备凑够了也能用）。排在最前面：214214P 撞了风魔手里剑
    id: 'leifu', name: '雷附', kind: 'move', grants: 'su_leifu', notation: '214214P',
    desc: '超必杀（1 格能量）：沉身收气、双手往上一托，全身冒电光。30 秒内移动速度 +10%，打中的攻击带雷、伤害 +10%。起手无敌，不打人；效果期间再放，时间重新算满',
    requires: { tags: { thunder: 5 } },
  },
  {
    id: 'jiehuafa', name: '接化发', kind: 'move', grants: 'sp_jiehuafa', notation: '214P',
    desc: '沉成半蹲，伸出去的手在身前慢慢画圈一秒，期间吸收打过来的一下打击或飞行道具，画圈时还能前后挪步；吸到就马上双掌推出一团白色气浪反击（伤害 +50%），什么都没吸到要画满一秒才推（射程一个半身位多）。架势会被投',
    requires: { stance: ['taichi'], tags: { boss: 4 } },
  },
  {
    id: 'wubian', name: '五鞭', kind: 'move', grants: 'sp_wubian', notation: '63214P',
    desc: '张开双臂旋身往前转两个身位，转回正面打出单鞭，打中击倒（四鞭打中后可以直接取消接）。转的时候能吸收三下打击 / 飞行道具（不掉血、不打断），每吸一下伤害 +30%',
    requires: { stance: ['taichi'], tags: { boss: 4 } },
  },
  {
    id: 'sibian', name: '四鞭', kind: 'move', grants: 'sp_sibian', notation: '236P',
    desc: '沉身蓄力，往前跨一大步打出单鞭，够到身前三个身位。按住出招的键能蓄最多半秒，蓄满不能防御、伤害更高。打中对手长时间踉跄，好追击（同一连段里第二次打中直接击倒）；打中后可以直接取消接五鞭（一键连招也会接）',
    requires: { stance: ['taichi'], tags: { boss: 4 } },
  },
  {
    id: 'sanbian', name: '三鞭', kind: 'move', grants: 'sp_sanbian', notation: '6LP',
    desc: '连携小技（换掉崩掌）：往前小跳一步，单手从头顶劈下来（中段，必须站着防），打中把对手拉到身前。接在普通技后面，再接四鞭等必杀技',
    requires: { stance: ['taichi'], tags: { boss: 4 } },
  },
  {
    id: 'lianbian', name: '连鞭', kind: 'normal', grants: 's_hp_lianbian', replaces: 'stand.HP',
    desc: '站重拳换成甩手两连击：先打上段（头的高度，蹲下躲得开），再往下甩打中段。甩手带月牙形的鞭风，比手多够到一截。碰到对手后可以接三鞭和必杀技',
    requires: { stance: ['taichi'], tags: { boss: 4 } },
  },
  // ---------------- 混元太极（玩家版太极）：站姿太极 + 敏 24 + 耐 24。现有套装没有一套同时够得着这两个（耐力高的都很重、敏捷低）。
  // 排在大师马的后面（大师马穿着 boss 装备时出自己的），排在波动 / 回受前面（太极站姿出这几招）
  {
    id: 'huajin', name: '化劲推手', kind: 'move', grants: 'sp_huajin', notation: '214P',
    desc: '沉成半蹲在身前画圈（约 0.7 秒），吸收打过来的一下打击或飞行道具，吸到就马上双掌推出气浪反击（伤害 +30%）；什么都没吸到要画满才推。画圈时不能走，气浪飞一个身位多就散。架势会被投',
    requires: { stance: ['taichi'], stats: { agi: 24, end: 24 } },
  },
  {
    id: 'danbian', name: '单鞭', kind: 'move', grants: 'sp_danbian', notation: '236P',
    desc: '转身往前跨一步打出单鞭，够到身前两个身位。打中对手踉跄，打中后可以直接取消接云手',
    requires: { stance: ['taichi'], stats: { agi: 24, end: 24 } },
  },
  {
    id: 'yunshou', name: '云手', kind: 'move', grants: 'sp_yunshou', notation: '63214P',
    desc: '旋身往前转一个身位，转回正面推掌，打中击倒（单鞭打中后可以直接取消接）。转的时候能吸收一下打击 / 飞行道具（不掉血、不打断），伤害 +20%',
    requires: { stance: ['taichi'], stats: { agi: 24, end: 24 } },
  },
  {
    id: 'tongbi', name: '通臂劈', kind: 'move', grants: 'sp_tongbi', notation: '623P',
    desc: '对空技：沉身蹲下，前手往后抡一整圈、从头顶劈下来，手刀划出一道月牙。起手无敌，打中把人挑上天；被防、打空收招长',
    requires: { stance: ['taichi'], stats: { end: 30, agi: 20 } },
  },
  {
    // 扑袭绑在大师马的后背（阴阳图）上：后背被打坏就没了
    id: 'pounce_boss', name: '扑袭', kind: 'move', grants: 'sp_pounce', notation: '空中 63214K',
    desc: '跳到够高悬在空中蓄力半秒，再朝前扑下去（跳攻：站着防得住，蹲着防不住）。打中从对手头上越过去落在身后，对手背对着你，正好接着打。绑在后背（阴阳图）上',
    requires: { stance: ['taichi'], slotTags: { back: ['boss'] } },
  },
  {
    // 排在波动前面：同一个指令，穿着动力甲肩甲的出肩炮
    id: 'shoulder_cannon', name: '肩炮', kind: 'move', grants: 'sp_shoulder_cannon', notation: '236P',
    desc: '肩上的发射架连射两枚小导弹，略往下斜着飞，蹲着的也打得到。和波动一样同时只能有一发',
    requires: { slotTags: { arms: ['gun'] }, tags: { heavy: 3 } },
  },
  {
    id: 'skyfall', name: '天地摔', kind: 'move', grants: 'su_skyfall', notation: '63214K',
    desc: '碎岳投的喷气升级版，投技超必杀（1 格能量，起手无敌、不能拆）：抓住对手，推进器全开，举着人转着圈冲上高空，在最高处把人往前方扔出去。一跳能喷射的次数每多一次（背包 + 喷气腿甲），伤害 +20%（只能喷一次时伤害和碎岳投一样）',
    requires: { tags: { jet: 1 }, stats: { wgt: 45 } },
  },
  {
    id: 'overload', name: '过载', kind: 'move', grants: 'sp_overload', notation: '214P',
    desc: '花一格能量：动力甲伺服全开 20 秒，移动速度按一半重量算——越重提速越明显；重量本身不变，跳跃、被打飞、被推远都照旧。时间到时自检修复，每个部位的装备回复 20% 耐久（打坏的也修回来）',
    requires: { slotTags: { back: ['jet'] }, tags: { heavy: 4 } },
  },
  {
    // 排在波动前面：同一个指令，背着剑又有火的配装出波动剑（能量不够半格时落到波动）
    id: 'wave_sword', name: '波动剑', kind: 'move', grants: 'sp_wave_sword', notation: '236P',
    desc: '花半格能量：拔剑举过头顶慢慢劈下，一道蛇形剑气贴着地面往前爬，爬到 350 像素远就停住、再留一会儿。伤害高，打中把人高高挑起、还往自己这边带一点，冲上去能追打；能把对手的飞行道具打掉、自己接着走。出手慢、收招长，贴身放会挨打',
    requires: { slotTags: { back: ['blade'] }, stats: { str: 15, mag: 15 } },
  },
  {
    id: 'fireball', name: '波动', kind: 'move', grants: 'sp_fireball', notation: '236P',
    desc: '飞行道具，同时只能存在一发',
    requires: { tags: { fire: 2 } },
  },
  {
    // 站姿自带的招牌技能（下面这几条只看站姿：升斩 / 升龙 / 旋风腿 / 地旋刃 / 飞身蹬 / 组合拳一式 / 二式 / 三式），不看装备和属性。
    // 623P：剑客低架是升斩，空手道是升龙
    id: 'sword_rise', name: '破魔升斩', kind: 'move', grants: 'sp_sword_rise', notation: '623P',
    desc: '拔出背上的大剑往上抡一个大半圆，身前到头顶全砍得到，命中击飞。起手无敌很短，收招非常慢，打空必挨一套',
    requires: { stance: ['sword'] },
  },
  {
    id: 'uppercut', name: '升龙', kind: 'move', grants: 'sp_uppercut', notation: '623P',
    desc: '起手无敌的对空技，命中击飞',
    requires: { stance: ['karate'] },
  },
  {
    // 排在破魔升斩、升龙后面：同一个指令，剑客站姿、空手道站姿出自己的招，别的站姿（重装）又重又背着剑的出问天
    id: 'wentian', name: '问天', kind: 'move', grants: 'sp_wentian', notation: '623P',
    desc: '对空：双手握剑朝前上方 45 度笔直刺出去，起手短暂无敌。刺中就把人挑在剑尖上，抡过头顶甩到身后。被防、刺空收招都很长',
    requires: { slotTags: { back: ['blade'] }, stats: { wgt: 45 } },
  },
  {
    // 排在旋风腿前面：同一个指令，两样都凑齐的配装（比如法师配轻灵体型）出地雷
    id: 'firemine', name: '火焰地雷', kind: 'move', grants: 'sp_firemine', notation: '214K',
    desc: '在身前的地上埋一个地雷，五秒内对手踩上去就被炸上天（下段；跳过去没事）。不占波动的名额，一次只能有一个',
    requires: { tags: { fire: 3 }, stats: { mag: 20 } },
  },
  {
    id: 'spinkick', name: '旋风腿', kind: 'move', grants: 'sp_spinkick', notation: '214K',
    desc: '边转边前进，命中击倒；蹲下可躲',
    requires: { stance: ['ninja'] },
  },
  {
    // 铁舞术。623K：铁舞站姿是地旋刃，重装站姿是飞身蹬
    id: 'flipblade', name: '地旋刃', kind: 'move', grants: 'sp_flipblade', notation: '623K',
    desc: '往后翻一个跟头，脚刀从身前低处一路挑过头顶：对空好用，起手短暂无敌，命中挑飞；被防或打空落地破绽大',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'dropkick', name: '飞身蹬', kind: 'move', grants: 'sp_dropkick', notation: '623K',
    desc: '助跑飞身，双脚蹬出去：飞得远、伤害高、击倒；落地要爬起来，被防或打空破绽很大',
    requires: { stance: ['heavy'] },
  },
  {
    id: 'clawrush', name: '组合拳一式', kind: 'move', grants: 'sp_clawrush', notation: '236K',
    desc: '高速前冲的一击。单发打中也收招慢，会被反击；打中后可以接衍生技（组合拳二式）',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'handspin', name: '撑地回旋', kind: 'move', grants: 'sp_handspin', notation: '236K',
    desc: '单手撑地，腿贴着地面扫两圈：下段，身前身后都打得到，击倒；被防破绽很大',
    // 不跟站姿走：手上有拳套 / 掌、敏捷够就有。拳击站姿的 236K 是组合拳一式：排在它后面，两条都中时站姿自带的一式生效（想用撑地回旋就在技能取舍里设成喜好）
    requires: { slotTags: { hands: ['fist', 'palm'] }, stats: { agi: 15 } },
  },
  {
    id: 'claw_chase', name: '组合拳二式', kind: 'move', grants: 'fu_claw_chase', notation: '一式命中后 K',
    desc: '衍生技：一式打中后追加一击，打中直接击倒',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'claw_rend', name: '裂空爪', kind: 'move', grants: 'fu_claw_rend', notation: '二式命中后 P',
    desc: '衍生技：组合拳二式打中后上挑击飞，三段连击收尾（要戴爪）',
    // 接在组合拳二式后面：二式是拳击站姿的，别的站姿拿到这一段也用不出来
    requires: { stance: ['boxing'], slotTags: { hands: ['claw'] }, stats: { agi: 22 } },
  },
  {
    id: 'overhead', name: '摆锤', kind: 'move', grants: 'cmd_overhead', notation: '6HP',
    desc: '拳头像钟摆一样从身后荡下来、往上锤，把人挑上天，落下来之前能追打。出手前有霸体（要有被动「霸体」），被防亏得多',
    requires: { stats: { wgt: 30 } },
    notStance: ['mech'],
  },
  {
    id: 'pounce', name: '扑袭', kind: 'move', grants: 'sp_pounce', notation: '空中 63214K',
    desc: '跳到够高（离地 110 像素以上，小跳够不着）悬在空中往后扇翅膀蓄力半秒，再双爪朝前扑下去（跳攻：站着防得住，蹲着防不住）。蓄力时不动，容易被对空打下来。打中只造成轻拳的伤害，但从他头上越过去落在身后，对手重重往后一仰、背对着你，正好接着打。打空收招不短。绑在爪子上',
    requires: { tags: { wings: 1, blood: 2 }, slotTags: { hands: ['claw'] } },
  },
  {
    // 排在站姿的站重拳替换前面：不管什么站姿，穿着动力拳套都是这一拳（动作不受站姿影响）
    id: 'wrist_cannon', name: '腕炮', kind: 'normal', grants: 's_hp_wrist', replaces: 'stand.HP',
    desc: '站重拳换成腕炮直拳：踏步打出后手直拳，拳套同时喷出一个身位长的拳风，两段伤害（拳风是附加飞行道具，不占飞行道具的名额）',
    requires: { slotTags: { hands: ['gun'] }, tags: { heavy: 4, jet: 1 } },
  },
  {
    id: 'low_kick', name: '低扫踢', kind: 'normal', grants: 's_lk_low', replaces: 'stand.LK',
    desc: '站轻脚变为踢小腿的下段，略慢但伤害更高',
    requires: { slotTags: { legs: ['heavy'] } },
  },
  {
    id: 'greatsword', name: '大剑', kind: 'modifier',
    modify: { targets: ['stand.HP'], reach: 40, weapon: 66, startup: 3, damage: 25, wield: true, sound: { swing: 'whoosh_blade', hit: 'hit_slash' } },
    desc: '站重拳变为拔剑横斩：距离更远、伤害更高，但出手更慢',
    requires: { slotTags: { back: ['blade'] } },
  },
  {
    id: 'claw_reach', name: '爪锋', kind: 'modifier',
    modify: { targets: ['stand.LP', 'crouch.LP'], reach: 12 },
    desc: '轻拳的判定沿爪尖延长',
    requires: { slotTags: { hands: ['claw'] } },
  },
  // ---------------- 剑技：背着剑（后背带「利刃」），而且够轻、力量和敏捷够高，就一招一招地把拳换成剑。
  // 站重拳的拔剑横斩是上面的「大剑」（背着剑就有）；之后按力 / 敏的门槛依次是 蹲重拳 → 下砍、跳重拳 → 空中下劈、蹲轻拳 → 下扫。
  // 重量都要求不超过 34：穿一身重甲背着大剑的抡不动这些。排在站姿的规则前面：有剑技的位置用剑，不用站姿的拳脚
  {
    id: 'sword_chop', name: '下砍', kind: 'normal', grants: 'c_hp_sword', replaces: 'crouch.HP',
    desc: '剑技一：蹲重拳变成拔剑从头顶砍下来，又远又疼，但不再对空',
    requires: { slotTags: { back: ['blade'] }, stats: { str: 16, agi: 14 }, statsMax: { wgt: 34 } },
  },
  {
    id: 'sword_air', name: '空中下劈', kind: 'normal', grants: 'j_hp_sword', replaces: 'air.HP',
    desc: '剑技二：跳重拳变成拔剑朝斜下方劈，够得远、判定大',
    requires: { slotTags: { back: ['blade'] }, stats: { str: 18, agi: 18 }, statsMax: { wgt: 34 } },
  },
  {
    id: 'sword_low', name: '下扫', kind: 'normal', grants: 'c_lp_sword', replaces: 'crouch.LP',
    desc: '剑技三：蹲轻拳变成贴着地面横扫的一剑，下段，比爪还远，出手慢两帧',
    requires: { slotTags: { back: ['blade'] }, stats: { str: 20, agi: 22 }, statsMax: { wgt: 34 } },
  },
  // ---------------- 站姿流派：每个站姿有自己的普通技（空手道只换下重脚和跳重脚；其余五个各有一套站立普通技）——不只是动作，帧数据、距离、连段关系都不同
  // （招式在 data/moves.ts「站姿专属的站立普通技」）。排在装备的替换规则后面：装备换掉的位置以装备为准
  {
    // 拳击站姿自带。放在站姿这一段：有剑技的时候蹲轻拳用剑（下扫）
    id: 'claw_low', name: '组合拳三式', kind: 'normal', grants: 'c_lp_claw', replaces: 'crouch.LP',
    desc: '蹲轻拳变为压低身子的下段拳，距离更远，必须蹲防',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_karate_jhk', name: '侧身飞踢', kind: 'normal', grants: 'j_hk_karate', replaces: 'air.HK',
    desc: '空手道站姿：跳重脚变成侧过身子蹬出去的飞踢，更远、更疼，慢一帧',
    requires: { stance: ['karate'] },
  },
  {
    id: 'st_karate_chk', name: '后腿扫', kind: 'normal', grants: 'c_hk_karate', replaces: 'crouch.HK',
    desc: '空手道站姿：下重脚用后面那条腿往前扫，远一点、慢一帧',
    requires: { stance: ['karate'] },
  },
  // 空中的招：忍者三招、重装的跳重脚、铁舞三招、拳击的跳重拳、剑客的跳轻拳。忍者起跳还带一个筋斗（纯动作，见 render/stances.ts 的 jump）
  {
    id: 'st_ninja_jlp', name: '下劈', kind: 'normal', grants: 'j_lp_ninja', replaces: 'air.LP',
    desc: '忍者站姿：跳轻拳变成缩着身子往正下方的一劈，拳头在全身最下面，跳过对手头顶也打得到（对手要换方向防）',
    requires: { stance: ['ninja'] },
  },
  {
    id: 'st_ninja_jhp', name: '斜掌', kind: 'normal', grants: 'j_hp_ninja', replaces: 'air.HP',
    desc: '忍者站姿：跳重拳变成整个人头朝下斜着扎下去的一掌，手臂伸直，判定留得久',
    requires: { stance: ['ninja'] },
  },
  {
    id: 'st_ninja_jhk', name: '飞膝', kind: 'normal', grants: 'j_hk_ninja', replaces: 'air.HK',
    desc: '忍者站姿：跳重脚变成提膝撞出去，判定贴身、偏高，出得快、留得久，空对空好用',
    requires: { stance: ['ninja'] },
  },
  {
    id: 'st_sword_jlp', name: '推掌', kind: 'normal', grants: 'j_lp_sword', replaces: 'air.LP',
    desc: '剑客低架站姿：跳轻拳变成手掌朝前平推出去，判定一直留着，空对空、压对手起跳好用，伤害低',
    requires: { stance: ['sword'] },
  },
  {
    id: 'st_heavy_jhk', name: '双腿蹬', kind: 'normal', grants: 'j_hk_heavy', replaces: 'air.HK',
    desc: '重装站姿：跳重脚变成两条腿并拢蹬出去，出手慢，判定一直留到快落地',
    requires: { stance: ['heavy'] },
  },
  {
    id: 'st_waltz_jhk', name: '翻身双踢', kind: 'normal', grants: 'j_hk_waltz', replaces: 'air.HK',
    desc: '铁舞站姿：跳重脚往前翻一圈，倒立时两条腿朝上蹬直就有判定（在头顶上方），接着判定跟着脚转到正前方、再到斜下方；没落地就一直朝斜下方蹬着、判定一直在',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_waltz_jhp', name: '回天掌', kind: 'normal', grants: 'j_hp_waltz', replaces: 'air.HP',
    desc: '铁舞站姿：跳重拳先头朝下斜着扎，再整个身子逆时针往上扬 45°，掌从斜下方扫到正前方',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_waltz_jlk', name: '二连踢', kind: 'normal', grants: 'j_lk_waltz', replaces: 'air.LK',
    desc: '铁舞站姿：跳轻脚两条腿各踢一下',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_boxing_jhp', name: '扑爪', kind: 'normal', grants: 'j_hp_boxing', replaces: 'air.HP',
    desc: '拳击站姿：跳重拳变成头朝下往斜下方扎的一爪，比忍者的斜掌更朝下，判定一直留到打中或落地',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_boxing_lp', name: '刺拳', kind: 'normal', grants: 's_lp_boxing', replaces: 'stand.LP',
    desc: '拳击站姿：站轻拳变成刺拳：全场最快的普通技，伤害最低',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_boxing_hp', name: '摆拳', kind: 'normal', grants: 's_hp_boxing', replaces: 'stand.HP',
    desc: '拳击站姿：站重拳变成摆拳：快两帧、近一截，打中能接后手直拳',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_boxing_lk', name: '前蹬', kind: 'normal', grants: 's_lk_boxing', replaces: 'stand.LK',
    desc: '拳击站姿：站轻脚变成前蹬：伤害很低，把人蹬开一大截，接不了别的招',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_boxing_hk', name: '后手直拳', kind: 'normal', grants: 's_hk_boxing', replaces: 'stand.HK',
    desc: '拳击站姿：站重脚变成踏步的后手直拳：有霸体，能接必杀技',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_boxing_chp', name: '上勾拳', kind: 'normal', grants: 'c_hp_boxing', replaces: 'crouch.HP',
    desc: '拳击站姿：蹲重拳变成上勾拳：对空，出手更快',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_sword_lp', name: '柄刺', kind: 'normal', grants: 's_lp_sword', replaces: 'stand.LP',
    desc: '剑客低架站姿：站轻拳变成柄刺：更远、慢一帧，不能连点，只接重拳和下重脚',
    requires: { stance: ['sword'] },
  },
  {
    id: 'st_sword_hp', name: '居合斩', kind: 'normal', grants: 's_hp_sword', replaces: 'stand.HP',
    desc: '剑客低架站姿：站重拳变成居合斩：最远的重拳，出手和收招都慢',
    requires: { stance: ['sword'] },
  },
  {
    id: 'st_sword_lk', name: '滑步扫', kind: 'normal', grants: 's_lk_sword', replaces: 'stand.LK',
    desc: '剑客低架站姿：站轻脚变成滑进去扫小腿的下段',
    requires: { stance: ['sword'] },
  },
  {
    id: 'st_sword_hk', name: '踏步横踢', kind: 'normal', grants: 's_hk_sword', replaces: 'stand.HK',
    desc: '剑客低架站姿：站重脚更远、更慢，把人踢得更开',
    requires: { stance: ['sword'] },
  },
  {
    id: 'st_ninja_lp', name: '手刀', kind: 'normal', grants: 's_lp_ninja', replaces: 'stand.LP',
    desc: '忍者站姿：站轻拳变成手刀：和刺拳一样快，近一点',
    requires: { stance: ['ninja'] },
  },
  {
    id: 'st_ninja_hp', name: '突掌', kind: 'normal', grants: 's_hp_ninja', replaces: 'stand.HP',
    desc: '忍者站姿：站重拳变成往前蹿一步的突掌：快、轻，没有霸体',
    requires: { stance: ['ninja'] },
  },
  {
    id: 'st_ninja_lk', name: '旋踢', kind: 'normal', grants: 's_lk_ninja', replaces: 'stand.LK',
    desc: '忍者站姿：站轻脚更快，还能接站重脚',
    requires: { stance: ['ninja'] },
  },
  {
    id: 'st_ninja_hk', name: '回旋踢', kind: 'normal', grants: 's_hk_ninja', replaces: 'stand.HK',
    desc: '忍者站姿：站重脚出手和收招都快，伤害低，没有霸体',
    requires: { stance: ['ninja'] },
  },
  // 机甲站姿（巨像 MK-Ⅸ）：站立四个键换成机甲自己的招，没有蹲姿的招（蹲着按出来的还是站着那一招）；「重型机体」跳不起来。
  // 机甲没有快招：通用的指令投、超必杀、当身、肩撞都学不会（那些规则上的 notStance），普通投也慢（mech_throw）；每一招都有很长的霸体前摇（最快的直拳 28 帧），打中伤害很高
  {
    id: 'heavy_frame', name: '重型机体', kind: 'passive', grants: 'heavy_frame', notation: '被动',
    desc: '机甲站姿：太重了跳不起来（按上没反应）。带 BOSS 气场时还抓不动，只有肩炮打完散热的时候能投',
    requires: { stance: ['mech'] },
  },
  {
    id: 'mech_armor', name: '装甲机体', kind: 'passive', grants: 'mech_armor', notation: '被动',
    desc: '全程霸体：挨打照常掉血，但不进硬直、不倒、不被击飞，接不上连段（防得住的照样能防）。挨的伤害攒进破甲槽，大约 4 秒内攒满 220 就破甲：瘫 2 秒，受伤 ×1.5，能被连段和投。肩炮散热时也没有霸体。穿满 5 件机甲装备才有，打不掉',
    requires: { stance: ['mech'], tags: { mech: 5 } },
  },
  {
    id: 'mech_repel', name: '装甲反冲', kind: 'move', grants: 'mk_repel', notation: '防御中 →P',
    desc: '防反：防住上段或中段的硬直里，消耗半格能量，蓄半秒（霸体）再全身喷气把人轰开，伤害很高、击倒；看到它蓄力往后撤就躲得开。穿满 5 件机甲装备才有，打不掉',
    requires: { stance: ['mech'], tags: { mech: 5 } },
  },
  {
    id: 'st_mech_lp', name: '直拳', kind: 'normal', grants: 'mk_s_lp', replaces: 'stand.LP',
    desc: '机甲站姿：站轻拳变成直拳，机甲的普通技里最快的，但也看得清抬手。打中把人打飞，被防住收招长',
    requires: { stance: ['mech'] },
  },
  {
    id: 'st_mech_hp', name: '铁拳', kind: 'normal', grants: 'mk_s_hp', replaces: 'stand.HP',
    desc: '机甲站姿：站重拳变成整条胳膊轰出去的铁拳，打中把人轰上天，伤害很大。很慢，被防住收招很长',
    requires: { stance: ['mech'] },
  },
  {
    id: 'st_mech_lk', name: '前蹬', kind: 'normal', grants: 'mk_s_lk', replaces: 'stand.LK',
    desc: '机甲站姿：站轻脚变成前蹬，打中把贴身的人蹬飞出去',
    requires: { stance: ['mech'] },
  },
  {
    id: 'st_mech_hk', name: '踩地震', kind: 'normal', grants: 'mk_s_hk', replaces: 'stand.HK',
    desc: '机甲站姿：站重脚变成一脚跺地，脚前一片下段、击倒，伤害大',
    requires: { stance: ['mech'] },
  },
  {
    id: 'st_mech_clp', name: '直拳（蹲）', kind: 'normal', grants: 'mk_s_lp', replaces: 'crouch.LP',
    desc: '机甲站姿：机甲太重，没有蹲着打的快招，蹲着按轻拳也是站起来打直拳',
    requires: { stance: ['mech'] },
  },
  {
    id: 'st_mech_chp', name: '铁拳（蹲）', kind: 'normal', grants: 'mk_s_hp', replaces: 'crouch.HP',
    desc: '机甲站姿：机甲太重，没有蹲着打的快招，蹲着按重拳也是站起来打铁拳',
    requires: { stance: ['mech'] },
  },
  {
    id: 'st_mech_clk', name: '前蹬（蹲）', kind: 'normal', grants: 'mk_s_lk', replaces: 'crouch.LK',
    desc: '机甲站姿：机甲太重，没有蹲着打的快招，蹲着按轻脚也是站起来打前蹬',
    requires: { stance: ['mech'] },
  },
  {
    id: 'st_mech_chk', name: '踩地震（蹲）', kind: 'normal', grants: 'mk_s_hk', replaces: 'crouch.HK',
    desc: '机甲站姿：机甲太重，没有蹲着打的快招，蹲着按重脚也是站起来打踩地震',
    requires: { stance: ['mech'] },
  },
  {
    id: 'mech_throw', name: '笨重', kind: 'modifier', modify: { targets: [], moves: ['throw_f', 'throw_b'], startup: 25, damage: 80 },
    desc: '机甲站姿：抓人的动作慢，投技发生晚 25 帧（半秒才抓到），看到伸手能跳开；抓到了伤害 +80',
    requires: { stance: ['mech'] },
  },
  // 机甲的周期招式：不用按键，到点自己出（MoveData.cycle）。每一招绑在一个部位上（slotTags），那个部位打坏就没了；超载看全身件数，打不掉
  {
    id: 'mech_flame', name: '腿部喷火', kind: 'move', grants: 'mk_flame', notation: '自动 · 8 秒',
    desc: '周期：小腿喷口往地上喷，火浪贴地往前后两边走。下段、击倒，跳过去或者蹲防',
    requires: { stance: ['mech'], slotTags: { legs: ['mech'] } },
  },
  {
    id: 'mech_jet', name: '喷气冲拳', kind: 'move', grants: 'mk_jet', notation: '自动 · 6 秒',
    desc: '周期：手肘喷气往前冲一大段打一拳，击倒。被防住收招很长',
    requires: { stance: ['mech'], slotTags: { arms: ['mech'] } },
  },
  {
    id: 'mech_missiles', name: '背部导弹', kind: 'move', grants: 'mk_missiles', notation: '自动 · 12 秒',
    desc: '周期：往天上打六枚导弹，落在对手周围，落点先亮红圈',
    requires: { stance: ['mech'], slotTags: { back: ['pod'] } },
  },
  {
    id: 'mech_shield', name: '力场护盾', kind: 'move', grants: 'mk_shield', notation: '自动 · 15 秒',
    desc: '周期：张开 4 秒护盾，挨打只掉四分之一的血、不进硬直；挨满 6 下（重击算 2 下）就碎，碎了被震得站不稳',
    requires: { stance: ['mech'], slotTags: { torso: ['barrier'] } },
  },
  {
    id: 'mech_rocket', name: '火箭飞拳', kind: 'move', grants: 'mk_rocket', notation: '自动 · 9 秒',
    desc: '周期：拳头飞出去再飞回来，去和回各打一次，回来那一下把人往机甲这边带。能防',
    requires: { stance: ['mech'], slotTags: { hands: ['mech'] } },
  },
  {
    id: 'mech_magnet', name: '磁力牵引', kind: 'move', grants: 'mk_magnet', notation: '自动 · 14 秒',
    desc: '周期：2 秒内一直把对手往身边拉，要往外跑才不会被拉到拳头底下',
    requires: { stance: ['mech'], slotTags: { feet: ['mech'] } },
  },
  {
    id: 'mech_drone', name: '浮游炮', kind: 'move', grants: 'mk_drone', notation: '自动 · 16 秒',
    desc: '周期：放一架无人机悬停 5 秒，朝对手点射 4 发；每发瞄的是当时的位置，一直走就打不中。要背着浮游炮舱',
    requires: { stance: ['mech'], slotTags: { back: ['drone'] } },
  },
  {
    id: 'mech_emp', name: '电磁脉冲', kind: 'move', grants: 'mk_emp', notation: '自动 · 11 秒',
    desc: '周期：蓄 1 秒后身体四周炸开一圈，前后都打得到、打飞。脚下的警示圈亮起来就离开。要穿着脉冲核心',
    requires: { stance: ['mech'], slotTags: { torso: ['emp'] } },
  },
  {
    id: 'mech_laser', name: '全屏肩炮', kind: 'move', grants: 'mk_laser_hi', notation: '自动 · 25 秒',
    desc: '周期：蓄力 1.5 秒后从炮口打出一道又粗又高的激光横穿全屏，防不住、跳不过，只有蹲下躲。打完散热 3 秒：挨打伤害 ×1.5，能被投',
    requires: { stance: ['mech'], slotTags: { head: ['mech'] } },
  },
  {
    id: 'mech_overdrive', name: '超载', kind: 'move', grants: 'mk_overdrive', notation: '自动 · 10 秒',
    desc: '周期：推进器超载 5 秒，移动速度 +40%，追着人打。穿满 5 件机甲装备才有，打不掉',
    requires: { stance: ['mech'], tags: { mech: 5 } },
  },
  // ---- 枪斗术：站姿自带一把变形枪（大腿枪套），枪技看敏捷和科技。排在通用的 236P / 236236P 前面，这个站姿下指令归枪 ----
  {
    id: 'gun_laser', name: '聚能激光炮', kind: 'move', grants: 'su_gun_laser', notation: '236236P',
    desc: '一格能量：枪变成炮形态，蓄力后一道光束横穿全屏连打八下。防得住；打完散热，那段时间挨打更疼',
    requires: { stance: ['gunner'], stats: { agi: 18, tech: 4 } },
  },
  {
    id: 'st_gunner_lp', name: '拍击', kind: 'normal', grants: 's_lp_gunner', replaces: 'stand.LP',
    desc: '枪斗术站姿：站轻拳变成前手一拍，收招快一帧，近一点、轻一点',
    requires: { stance: ['gunner'] },
  },
  {
    id: 'st_gunner_hp', name: '肘击', kind: 'normal', grants: 's_hp_gunner', replaces: 'stand.HP',
    desc: '枪斗术站姿：站重拳变成贴身的一肘：快、近、轻，没有霸体，能接枪技',
    requires: { stance: ['gunner'] },
  },
  {
    id: 'st_gunner_lk', name: '截腿', kind: 'normal', grants: 's_lk_gunner', replaces: 'stand.LK',
    desc: '枪斗术站姿：站轻脚变成踢小腿的截腿，只接得上肘击',
    requires: { stance: ['gunner'] },
  },
  {
    id: 'st_gunner_hk', name: '蹬开', kind: 'normal', grants: 's_hk_gunner', replaces: 'stand.HK',
    desc: '枪斗术站姿：站重脚变成一脚把人蹬远，伤害低，给自己腾出开枪的距离',
    requires: { stance: ['gunner'] },
  },
  {
    id: 'st_gunner_chk', name: '低扫', kind: 'normal', grants: 'c_hk_gunner', replaces: 'crouch.HK',
    desc: '枪斗术站姿：下重脚短一点、轻一点',
    requires: { stance: ['gunner'] },
  },
  {
    id: 'gun_burst', name: '连射', kind: 'move', grants: 'sp_gun_burst', notation: '236P',
    desc: '拔枪三连发：子弹快、伤害低，中远距离压制。收招长，被跳过来就挨打。枪斗术站姿自带',
    requires: { stance: ['gunner'] },
  },
  {
    id: 'gun_snipe', name: '重狙', kind: 'move', grants: 'sp_gun_snipe', notation: '214P',
    desc: '单膝蹲下、枪展开成长狙。直接放：斜向上打，对空，防得住。按住拳键蓄力：枪口慢慢往下压、伤害变高，蓄满放平，防不住，跳起来能躲。开火后往后滑开',
    requires: { stance: ['gunner'], stats: { agi: 16, tech: 2 } },
  },
  {
    id: 'gun_mag', name: '甩弹匣', kind: 'move', grants: 'sp_gun_mag', notation: '214K',
    desc: '退出弹匣甩到身前的地上：打中就炸、击倒；没打中落地变成地雷（一次一颗，踩上去被炸飞）。出手快，之后要装弹，收招很长',
    requires: { stance: ['gunner'], stats: { agi: 20, tech: 5 } },
  },
  {
    id: 'gun_mag_chase', name: '甩弹匣·追击', kind: 'move', grants: 'fu_gun_mag', notation: '连射后 K',
    desc: '衍生技：连射第三发出手后按脚接甩弹匣，近距离三发打中正好连上，把人炸倒',
    requires: { stance: ['gunner'], stats: { agi: 20, tech: 5 } },
  },
  {
    id: 'gun_air', name: '跳跃连射', kind: 'move', grants: 'sp_gun_air', notation: '空中 236P',
    desc: '空中身体前屈，斜向下扫三发，压住地上的对手。要跳得够高',
    requires: { stance: ['gunner'], stats: { agi: 18 } },
  },
  {
    id: 'st_heavy_lp', name: '锤击', kind: 'normal', grants: 's_lp_heavy', replaces: 'stand.LP',
    desc: '重装站姿：站轻拳变成锤击：轻拳里最慢最疼的，只接得上重拳',
    requires: { stance: ['heavy'] },
  },
  {
    id: 'st_heavy_hp', name: '重炮拳', kind: 'normal', grants: 's_hp_heavy', replaces: 'stand.HP',
    desc: '重装站姿：站重拳更慢、更疼，推得更远，有霸体',
    requires: { stance: ['heavy'] },
  },
  {
    id: 'st_heavy_lk', name: '踩踏', kind: 'normal', grants: 's_lk_heavy', replaces: 'stand.LK',
    desc: '重装站姿：站轻脚变成踩脚背的下段，够不远',
    requires: { stance: ['heavy'] },
  },
  {
    id: 'st_heavy_hk', name: '震地踏', kind: 'normal', grants: 's_hk_heavy', replaces: 'stand.HK',
    desc: '重装站姿：站重脚变成震地踏：出手最慢，有霸体，打中直接踢倒',
    requires: { stance: ['heavy'] },
  },
  {
    id: 'st_waltz_lp', name: '探掌', kind: 'normal', grants: 's_lp_waltz', replaces: 'stand.LP',
    desc: '铁舞站姿：站轻拳变成探掌：远一点，收招短',
    requires: { stance: ['ironwaltz'] },
  },
  {
    // 铁舞的站重拳是踢，背着大剑时让给拔剑横斩（用默认的那一拳，「大剑」的修正再加在它上面）
    id: 'greatsword_draw', name: '拔剑', kind: 'normal', grants: 's_hp', replaces: 'stand.HP',
    desc: '铁舞、太极站姿背着大剑：站重拳不踢、不按掌了，改成拔剑横斩',
    requires: { stance: ['ironwaltz', 'taichi'], slotTags: { back: ['blade'] } },
  },
  {
    id: 'st_waltz_chp', name: '冲天踢', kind: 'normal', grants: 'c_hp_waltz', replaces: 'crouch.HP',
    desc: '铁舞站姿：蹲重拳变成一条腿笔直踢过头顶的冲天踢，对空，出手快',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_waltz_hp', name: '直踢', kind: 'normal', grants: 's_hp_waltz', replaces: 'stand.HP',
    desc: '铁舞站姿：站重拳变成直踢——提膝平蹬，比别人的重拳远，收招短，能接重脚，没有霸体',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_waltz_lk', name: '弹踢', kind: 'normal', grants: 's_lk_waltz', replaces: 'stand.LK',
    desc: '铁舞站姿：站轻脚变成能自己连点的弹踢',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_waltz_hk', name: '滑步踢', kind: 'normal', grants: 's_hk_waltz', replaces: 'stand.HK',
    desc: '铁舞站姿：站重脚边滑边踢，收招短，没有霸体',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_taichi_lp', name: '探掌', kind: 'normal', grants: 's_lp_taichi', replaces: 'stand.LP',
    desc: '太极站姿：站轻拳变成画个小圈立掌推出去的探掌：慢一帧，推得开，打中有利',
    requires: { stance: ['taichi'] },
  },
  {
    id: 'st_taichi_hp', name: '双按掌', kind: 'normal', grants: 's_hp_taichi', replaces: 'stand.HP',
    desc: '太极站姿：站重拳变成坐身蓄劲、跟上半步的双按掌：慢，但把人整个推出去，没有霸体',
    requires: { stance: ['taichi'] },
  },
  {
    id: 'st_taichi_lk', name: '金鸡独立', kind: 'normal', grants: 's_lk_taichi', replaces: 'stand.LK',
    desc: '太极站姿：站轻脚变成提膝顶出去，判定贴身，能接重拳、重脚',
    requires: { stance: ['taichi'] },
  },
  {
    id: 'st_taichi_hk', name: '白鹤分脚', kind: 'normal', grants: 's_hk_taichi', replaces: 'stand.HK',
    desc: '太极站姿：站重脚双手十字一分、前脚蹬出去，把人踢开一大截，没有霸体',
    requires: { stance: ['taichi'] },
  },
  // 下重脚按站姿换成不同的招（不只是动作，帧数据、距离、段数都不同）。空手道是后腿扫（见上面），剑客用原来的扫堂腿
  {
    id: 'st_sweep_ninja', name: '双段扫', kind: 'normal', grants: 'c_hk_ninja', replaces: 'crouch.HK',
    desc: '忍者站姿：下重脚变成两段，先近后远，第二下踢倒',
    requires: { stance: ['ninja'] },
  },
  {
    id: 'st_sweep_boxing', name: '下潜扫拳', kind: 'normal', grants: 'c_hk_boxing', replaces: 'crouch.HK',
    desc: '拳击站姿：下重脚变成压低身子往脚下抡的一拳，距离近、出手快',
    requires: { stance: ['boxing'] },
  },
  {
    id: 'st_sweep_heavy', name: '撑地横踢', kind: 'normal', grants: 'c_hk_heavy', replaces: 'crouch.HK',
    desc: '重装站姿：一只手撑地、身体横过来踹出去，距离最远、伤害高，收招很慢',
    requires: { stance: ['heavy'] },
  },
  {
    id: 'st_sweep_waltz', name: '回旋扫腿', kind: 'normal', grants: 'c_hk_waltz', replaces: 'crouch.HK',
    desc: '铁舞站姿：贴地转一圈扫出去，距离适中、收招快',
    requires: { stance: ['ironwaltz'] },
  },
  {
    id: 'st_taichi_chp', name: '托天掌', kind: 'normal', grants: 'c_hp_taichi', replaces: 'crouch.HP',
    desc: '太极站姿：蹲重拳变成站起来提膝独立、一手托过头顶一手平推的托天掌，头顶上方和身前各有一个判定，对空也打站着的人',
    requires: { stance: ['taichi'] },
  },
  {
    id: 'st_taichi_jhk', name: '腾空蹬脚', kind: 'normal', grants: 'j_hk_taichi', replaces: 'air.HK',
    desc: '太极站姿：跳重脚照骨头踢的样子，身子后倒、一条腿笔直朝前上方蹬出去，判定偏高、留得久',
    requires: { stance: ['taichi'] },
  },
  {
    id: 'st_sweep_taichi', name: '仆步下势', kind: 'normal', grants: 'c_hk_taichi', replaces: 'crouch.HK',
    desc: '太极站姿：一条腿蹲到底，另一条腿贴着地面铲出去，距离远、击倒，收招慢',
    requires: { stance: ['taichi'] },
  },
  {
    id: 'claw_swipe', name: '爪挥', kind: 'modifier',
    modify: { targets: ['stand.LP'], anim: 's_lp_claw' },
    desc: '站轻拳的动作变成从上往下的爪挥（只换动作，数值不变）',
    requires: { slotTags: { hands: ['claw'] } },
  },
  {
    id: 'iron_kick', name: '铁靴', kind: 'modifier',
    modify: { targets: ['stand.HK', 'crouch.HK'], damage: 15, recovery: 2 },
    desc: '重脚伤害更高，收招略慢',
    requires: { slotTags: { feet: ['metal'] } },
  },
  {
    id: 'shuriken', name: '手里剑', kind: 'move', grants: 'sp_shuriken', notation: '214P',
    desc: '甩手打出一枚手里剑：又快又远，伤害低、收招短。绑在手上：疾风手甲被打坏就用不了',
    requires: { slotTags: { hands: ['wind'] } },
  },
  {
    id: 'shuriken_air', name: '空中手里剑', kind: 'move', grants: 'sp_shuriken_air', notation: '空中 214P',
    desc: '空中往斜下方打一枚手里剑，压住对手的对空。空中普通技碰到对手后可以取消接。绑在手上',
    requires: { slotTags: { hands: ['wind'] }, stats: { agi: 16 } },
  },
  {
    // 排在空中手里剑后面：同一个指令
    id: 'suppress', name: '压制', kind: 'move', grants: 'sp_suppress', notation: '空中 214P',
    desc: '空中双手把剑举过头顶往下劈，人跟着砸下去，一路都有判定（中段，要站着防）。落地时剑砸进地里，身前身后一圈冲击波把人往上崩，崩起来的人落下来之前能追打',
    requires: { slotTags: { back: ['blade'] }, stats: { wgt: 45 } },
  },
  {
    // 排在手里剑后面：同一个指令，风和火都凑齐的配装出手里剑
    id: 'flamepillar', name: '炎柱', kind: 'move', grants: 'sp_flamepillar', notation: '214P',
    desc: '远处的地面喷出火柱，命中击飞。不是飞行道具，波动还在场上时也能放；贴身打不到，出手慢',
    requires: { tags: { fire: 4 }, stats: { mag: 18 } },
  },
  {
    // 排在手里剑、炎柱后面：同一个指令
    id: 'sword_thrust', name: '圣痕突', kind: 'move', grants: 'sp_sword_thrust', notation: '214P',
    desc: '花半格能量，拔剑旋身突刺，冲得很远，命中把人高高挑起，收招完对手还在空中，能接着追打。拉剑时按住拳键可以蓄力，蓄满 2 秒剑身卷起旋风：这一突不能防御、伤害更高。蓄力时站着不动，会被打断',
    requires: { slotTags: { back: ['blade'] }, stats: { str: 16, agi: 16 } },
  },
  {
    id: 'shield_guard', name: '格挡', kind: 'passive', grants: 'shield_guard', notation: '防御',
    desc: '背着盾：防御时把盾挂到手上挡，防住不磨装备；挨打的伤害少 10%。绑在盾上',
    requires: { slotTags: { back: ['shield'] } },
  },
  {
    id: 'shield_charge', name: '盾牌冲锋', kind: 'move', grants: 'sp_shield_charge', notation: '41236K',
    desc: '举起盾往前跑将近一秒：正面的飞行道具和轻攻击被盾弹开（重攻击、必杀技、投照样打得到），撞上对手把人撞飞。跑起来半秒以后可以衍生滑铲或跃击。被防、跑空都要挨打',
    requires: { tags: { heavy: 4, shield: 1 } },
  },
  {
    id: 'shield_slide', name: '冲锋滑铲', kind: 'move', grants: 'fu_shield_slide', notation: '盾牌冲锋半秒后 ↓ + 脚',
    desc: '衍生技：冲锋跑起来半秒以后按 ↓ + 脚，借着冲劲贴地铲出去。下段，命中击倒',
    requires: { tags: { heavy: 4, shield: 1 } },
  },
  {
    id: 'shield_leap', name: '盾牌跃击', kind: 'move', grants: 'fu_shield_leap', notation: '盾牌冲锋半秒后 ↑ + 拳',
    desc: '衍生技：冲锋跑起来半秒以后按 ↑ + 拳，跳起来举盾往下砸。中段（要站着防），命中击倒。和滑铲一上一下，让对手猜',
    requires: { tags: { heavy: 4, shield: 1 } },
  },
  {
    id: 'crush', name: '碾压', kind: 'move', grants: 'fu_crush', notation: '投技 / 抱摔摔倒对手后 ↓ + 拳',
    desc: '倒地追击：把人摔倒以后按 ↓ + 拳，转向倒在地上的对手，跳起来用盾往下砸（只打躺着的人）。砸完和对手同时起身，不占便宜也不吃亏',
    requires: { tags: { heavy: 4, shield: 1 } },
  },
  {
    id: 'blade_reflect', name: '刃反', kind: 'move', grants: 'sp_blade_reflect', notation: '41236P',
    desc: '重装背着大剑：双手抡剑原地转两圈（一秒），一边转一边往前挪一个身位。转着的时候碰到的飞行道具都被剑打回去，飞得更快；人碰上也挨两剑，第二剑击倒。转完收招有硬直，被防、打空都会挨打',
    requires: { stance: ['heavy'], tags: { heavy: 4 }, slotTags: { back: ['blade'] } },
  },
  {
    id: 'substitute', name: '替身', kind: 'move', grants: 'sp_substitute', notation: '421K',
    desc: '花半格能量：原地隐身一秒（打击和飞行道具都打不到，但会被投），一个和你一模一样的替身往前大跳。替身落地或被打中就变成树枝；被打中时还会炸开，炸到附近的对手。躲着的时候过了三分之一秒就能随时现身出招',
    requires: { tags: { wind: 4 } },
  },
  {
    id: 'backstab', name: '背刺', kind: 'move', grants: 'sp_backstab', notation: '空中 ← + 拳',
    desc: '跳过对手头顶以后，空中按着后出拳：一出手就转过身，抡手往下锤（中段，要站着防）。打中后往对手那边贴过去，落地好接着打',
    requires: { tags: { wind: 2 } },
  },
  {
    // 停用：表现不理想，换成了背刺。规则和招式留着，管理员可以在招式编辑器里重新启用
    id: 'backkick', name: '回身踢', kind: 'move', grants: 'sp_backkick', notation: '空中 421K',
    desc: '空中往身后踹一脚：跳过对手头顶以后打他背后。打中后自己转过来、对手被踢得背对你，落地可以接着打',
    requires: { tags: { wind: 2 } },
    disabled: true,
  },
  {
    id: 'divekick', name: '鹰落踢', kind: 'move', grants: 'sp_divekick', notation: '空中 236K',
    desc: '空中斜向下急坠踢，打乱对手的对空时机',
    requires: { slotTags: { feet: ['kick'] }, stats: { agi: 18 } },
  },
  {
    id: 'parry', name: '铁壁', kind: 'move', grants: 'sp_parry', notation: '421P',
    desc: '当身：把背上的盾挂到手上一架，架住的瞬间被打中就弹开对手（飞行道具也行），对手陷入长硬直；猜错了破绽很大，也挡不住投。绑在盾上',
    requires: { slotTags: { back: ['shield'] } },
  },
  {
    // 排在铁壁后面：同一个指令
    id: 'magic_shield', name: '魔法护盾', kind: 'move', grants: 'sp_shield', notation: '421P',
    desc: '套上后四秒内挨的第一下打击被吃掉（只掉四分之一的血、不进硬直），可以顶着招反打。投技和超必杀不管护盾',
    requires: { stats: { mag: 24 } },
  },
  {
    id: 'suplex', name: '抱摔', kind: 'move', grants: 'sp_suplex', notation: '63214P',
    desc: '指令投：拦腰抱住，向后弓身把人从头顶甩到自己身后（换边）。比普通投更远、伤害极高、不能拆；打空收招很长',
    requires: { tags: { heavy: 2 }, stats: { str: 18 } },
    notStance: ['mech'],
  },
  {
    id: 'flame_bullet', name: '炎弹', kind: 'move', grants: 'sp_flamebullet', notation: '空中 236P',
    desc: '空中朝斜下方的地面打出一发火球，反冲把自己往后上方推开。和波动共用「场上只能有一发」',
    requires: { tags: { fire: 4 }, stats: { mag: 25 } },
  },
  {
    // 排在抱摔后面：同一个指令
    id: 'flamegrab', name: '炎缚', kind: 'move', grants: 'sp_flamegrab', notation: '63214P',
    desc: '指令投：隔着一段距离掐住对手，拎起来烧半秒再引爆，把人炸上天。抓得比别的投都远，但出手慢（看到了能跳开）；不能拆、防不住，抓空破绽大',
    requires: { slotTags: { hands: ['palm'] }, tags: { fire: 3 }, stats: { mag: 22 } },
  },
  {
    id: 'slide', name: '滑铲', kind: 'move', grants: 'cmd_slide', notation: '3HK',
    desc: '贴地滑行的下段，命中击倒',
    requires: { slotTags: { legs: ['wind'] }, stats: { agi: 16 } },
  },
  {
    id: 'shoulder', name: '铁山靠', kind: 'move', grants: 'cmd_shoulder', notation: '6HK',
    desc: '前冲肩撞，击退很远，被防也不亏；有霸体被动时可硬吃一击',
    requires: { slotTags: { torso: ['heavy'] }, stats: { str: 14 } },
    notStance: ['mech'],
  },
  {
    id: 'flame_dragon', name: '炎龙拳', kind: 'modifier',
    modify: { targets: [], moves: ['sp_uppercut'], damage: 40, sound: { swing: 'whoosh_fire', hit: 'hit_fire' } },
    desc: '升龙裹上火焰，伤害更高（需先能用升龙）',
    requires: { slotTags: { hands: ['fist'] }, tags: { fire: 3 }, stats: { str: 16 } },
  },
  {
    id: 'blaze_wave', name: '爆炎波', kind: 'modifier',
    modify: { targets: [], moves: ['sp_fireball'], damage: 30, startup: -2, recovery: -4 },
    desc: '波动更快、更痛（需先能用波动）',
    requires: { tags: { fire: 4 } },
  },
  {
    id: 'swift_kick', name: '疾风脚', kind: 'modifier',
    modify: { targets: ['stand.LK', 'crouch.LK', 'stand.HK'], startup: -1 },
    desc: '踢腿都快 1 帧',
    requires: { tags: { wind: 3 } },
  },
  {
    id: 'double_jump', name: '二段跳', kind: 'passive', grants: 'double_jump', notation: '空中 ↑',
    desc: '空中再按一次上可再跳一次（带前翻）',
    requires: { slotTags: { back: ['wings'] } },
  },
  {
    // 动力甲的科技技能：要背着动力背包凑科技属性（背包 +3）
    id: 'air_tech', name: '受身', kind: 'passive', grants: 'air_tech', notation: '被打飞落地前按任意攻击键',
    desc: '被打飞、击倒后落地前按任意攻击键：落地时翻滚起身，不倒地（翻滚全程无敌，起身后照常有起身无敌）',
    requires: { slotTags: { feet: ['tech'] }, stats: { tech: 5 } },
  },
  {
    id: 'jet_jump', name: '喷射跳', kind: 'passive', grants: 'jet_jump', notation: '空中 ↑ / →→ / ←←',
    desc: '空中推进器点火（每次跳跃一次）：↑ 往上冲（比二段跳略高）；→→ 向前平飞冲刺；←← 向后冲刺。冲刺途中可以出空中攻击',
    requires: { slotTags: { back: ['jet'] } },
  },
  {
    // 喷射跳可以由多条规则给：一跳能喷几次 = 构成里有几个 jet_jump（sim.ts jetCharges）
    id: 'jet_jump_legs', name: '腿部喷气', kind: 'passive', grants: 'jet_jump', notation: '空中 ↑ / →→ / ←←',
    desc: '腿上的推进舱也能喷射跳（用法同喷射跳）。和背包的喷射叠加：一跳能喷两次',
    requires: { slotTags: { legs: ['jet'] } },
  },
  {
    id: 'air_dance', name: '风舞', kind: 'passive', grants: 'air_dance', notation: '空中连按',
    desc: '四件风装备：一次跳跃里能出 4 次空中攻击 / 空中必杀技（平时只有 1 次），但每一招一跳只能出一次。空中普通技碰到对手后可以取消接别的空中普通技（打中不会把自己托高，照常落地，落地后还能接着打）。例：跳轻拳 → 跳轻脚 → 跳重拳 → 空中手里剑 / 鹰落踢。也能连按重拳自动接（空中的一键连招）',
    requires: { tags: { wind: 4 } },
  },
  {
    id: 'cape_drift', name: '御风', kind: 'passive', grants: 'air_drift', notation: '空中 ← / →',
    desc: '忍者站姿披上披风：跳在空中按着左右，能把落点往那边微微挪一点（一跳最多三十来像素），用来对准对手或躲开对空。绑在披风上',
    requires: { stance: ['ninja'], slotTags: { back: ['cloth'] } },
  },
  {
    id: 'armor', name: '霸体', kind: 'passive', grants: 'armor',
    desc: '站重拳/站重脚/摆锤在出招前段可硬吃一击（照常扣血）',
    requires: { tags: { heavy: 3 } },
  },
  {
    id: 'vampire', name: '吸血', kind: 'passive', grants: 'vampire',
    desc: '打中对手时回复造成伤害的 20%',
    requires: { tags: { blood: 2 } },
  },
  {
    // ---------------- 周期类自动技能：不用按键，每个雷达周期自己放一次（sim.ts 的 AUTO）。
    // 周期默认 20 秒，每点科技 -0.5 秒，最短 8 秒；头部装备被打坏或没戴 = 没有雷达，固定 60 秒
    id: 'auto_heal', name: '自动回血', kind: 'passive', grants: 'auto_heal', notation: '自动',
    desc: '周期技能：每个雷达周期回 70 点体力（满血时留着，掉血了马上回）。周期默认 20 秒，每点科技 -0.5 秒；头部装备被打坏或没戴头部装备就拉长到 60 秒',
    requires: { stats: { end: 34 } },
  },
  {
    id: 'auto_missile', name: '自动飞弹', kind: 'passive', grants: 'auto_missile', notation: '自动',
    desc: '周期技能：每个雷达周期肩上的发射架自己朝面前射一枚小导弹，不占出招动作，也不占「场上只能有一发」的名额（挨打、倒地时顺延）。绑在手臂上',
    requires: { slotTags: { arms: ['gun'] } },
  },
  {
    id: 'auto_shield', name: '自动护盾', kind: 'passive', grants: 'auto_shield', notation: '自动',
    desc: '周期技能：每个雷达周期自己套上 3 秒护盾，期间挨的第一下打击只掉四分之一的血、不进硬直（投技和超必杀不管）',
    requires: { stats: { tech: 4 } },
  },
  {
    id: 'auto_repair', name: '自动修复', kind: 'passive', grants: 'auto_repair', notation: '自动',
    desc: '周期技能：每个雷达周期各部位装备回复 8% 耐久，打坏的也修得回来（丢的技能跟着回来，头修好了雷达周期也恢复）',
    requires: { tags: { metal: 3 }, stats: { tech: 3 } },
  },
  {
    id: 'radar_boost', name: '雷达增幅', kind: 'passive', grants: 'radar_boost',
    desc: '头上戴着科技装备：周期技能的雷达周期再短 4 秒（最短 8 秒）。绑在头上，头被打坏就没了',
    requires: { slotTags: { head: ['tech'] } },
  },
  // ---------------- 一键技能槽：每条 +1 个（最多 4 个）。技能键 / → / ↓ / ← + 技能键，各放一招
  {
    id: 'quick_base', name: '一键技能', kind: 'passive', grants: 'quick_slot', notation: '技能键',
    desc: '人人都有 2 个一键技能槽：按技能键（或 → + 技能键）直接使出指定的必杀技，不用搓招（伤害 ×80%）。在配装面板里选放哪招',
    requires: {},
  },
  {
    id: 'quick_base2', name: '一键技能（第二槽）', kind: 'passive', grants: 'quick_slot', notation: '→ 技能键',
    desc: '人人都有的第二个一键技能槽',
    requires: {},
  },
  {
    id: 'quick_agi', name: '身法（+1 一键槽）', kind: 'passive', grants: 'quick_slot', notation: '↓ / ← 技能键',
    desc: '敏捷够高：多 1 个一键技能槽（一共最多 4 个）',
    requires: { stats: { agi: 18 } },
  },
  {
    id: 'quick_visor', name: '战术辅助（+1 一键槽）', kind: 'passive', grants: 'quick_slot', notation: '↓ / ← 技能键',
    desc: '带科技装备：多 1 个一键技能槽',
    requires: { tags: { tech: 1 } },
  },
  {
    id: 'quick_neuro', name: '神经链接（+1 一键槽）', kind: 'passive', grants: 'quick_slot', notation: '↓ / ← 技能键',
    desc: '两件科技装备：再多 1 个一键技能槽',
    requires: { tags: { tech: 2 } },
  },
  // ---------------- 闪避类 / 招架类
  {
    // 排在翻滚 / 闪身前面：同一个指令，魔够的配装出瞬身
    id: 'blink', name: '瞬身', kind: 'move', grants: 'dg_blink', notation: '3LK',
    desc: '半格能量：人消失，出现在前面三个身位处，能穿过对手和飞行道具。消失的那几帧打不到',
    requires: { stats: { mag: 22 } },
  },
  {
    id: 'blink_back', name: '瞬身·退', kind: 'move', grants: 'dg_blink_back', notation: '1LK',
    desc: '半格能量：往后闪三个身位，拉开距离',
    requires: { stats: { mag: 22 } },
  },
  {
    id: 'sidestep', name: '闪身', kind: 'move', grants: 'dg_sidestep', notation: '4LK',
    desc: '闪避：往后一晃，打击和飞行道具都打不到（会被投）。躲开攻击后可以马上出招反击，还攒一点能量',
    requires: { tags: { wind: 2 } },
  },
  {
    id: 'roll', name: '翻滚', kind: 'move', grants: 'dg_roll', notation: '6LK',
    desc: '闪避：贴地往前滚，可以从对手身边穿过去绕到背后。滚完收招较长',
    requires: { tags: { cloth: 2 }, stats: { agi: 15 } },
  },
  {
    id: 'mikiri', name: '见切', kind: 'passive', grants: 'mikiri', notation: '44',
    desc: '后跳的无敌帧躲开攻击也算闪避成功：立刻恢复行动，可以马上反击',
    requires: { stats: { agi: 22 } },
  },
  {
    id: 'deflect', name: '化劲', kind: 'move', grants: 'pr_deflect', notation: '421K',
    desc: '招架：接住上段和中段的攻击后自动还一掌击倒（接不住下段和投）',
    requires: { slotTags: { hands: ['fist'] }, stats: { end: 16 } },
    notStance: ['mech'],
  },
  {
    id: 'guard_cancel', name: '防反', kind: 'move', grants: 'gc_repel', notation: '防御中 6HP',
    desc: '招架：用盾防住上段或中段后按 → + 重拳，消耗半格能量，起手无敌用盾把对手撞开击倒，摆脱压制。防住下段时用不出来；盾被打坏就没了',
    requires: { slotTags: { back: ['shield'] } },
  },
  {
    id: 'just_guard', name: '精准格挡', kind: 'passive', grants: 'just_guard', notation: '攻击到达前一瞬间按后',
    desc: '攻击打到前 6 帧内才按后防住：防御硬直减半、不被推开、多攒能量，更容易反打',
    requires: { stats: { end: 18, agi: 12 } },
  },
  // ---------------- 铁舞术：义体（cyborg）主题。快、靠读招、能穿身。敏捷越高能用的越多
  {
    id: 'wheelrush', name: '疾轮突', kind: 'move', grants: 'sp_wheelrush', notation: '41236K',
    desc: '脚下轮子一蹬贴地滑出很远的一脚。单发打中也不占便宜，要接回旋刃踢',
    requires: { slotTags: { feet: ['wheel'] }, stats: { agi: 16 } },
  },
  {
    id: 'wheelspin', name: '回旋刃踢', kind: 'move', grants: 'fu_wheelspin', notation: '疾轮突命中后 K',
    desc: '衍生技：疾轮突打中后原地旋身一踢，把对手挑上天',
    requires: { slotTags: { feet: ['wheel'] }, tags: { cyborg: 2 }, stats: { agi: 20 } },
  },
  {
    id: 'spinpalm', name: '回旋掌', kind: 'move', grants: 'fu_spinpalm', notation: '疾轮突没打中后 K',
    desc: '衍生技：疾轮突打空或被防时再按脚，借着踢出去的腿压低蓄力、蹬地高高跳起，空中抱团翻一个筋斗再展开双掌扑下（蓄力和翻滚时没有判定，容易被对空打下来；和扑袭一样：站着防得住、蹲着防不住；打中只有轻拳的伤害，但翻过对手头顶落在身后，对手背对着你）。打空落地硬直长',
    requires: { slotTags: { feet: ['wheel'] }, tags: { cyborg: 2 }, stats: { agi: 18 } },
  },
  {
    id: 'heeldrop', name: '落雷踵', kind: 'move', grants: 'sp_heeldrop', notation: '空中 214K',
    desc: '空中几乎垂直地砸下脚跟，中段（必须站防），命中击倒',
    requires: { tags: { cyborg: 3 }, stats: { agi: 20 } },
  },
  {
    id: 'spinball', name: '空旋刃', kind: 'move', grants: 'sp_spinball', notation: '空中 623K',
    desc: '空中缩成一个球滚着转，顺着跳起来的方向和速度走（不改轨迹），身上的刃削三下，中段（必须站防）。三下打满（打中或被防）就松开落下，第三下打中把人打倒、接不上追击；没打满就滚到地上，落地自动接一记下重脚（下段）。滚的时候不推挤，能从对手身上穿过去',
    requires: { tags: { blade: 1, cyborg: 4 } },
  },
  {
    id: 'readpalm', name: '见势掌', kind: 'move', grants: 'pr_readpalm', notation: '4HP',
    desc: '读招：架势里被打中（任何段位）就卸开，立刻还一记震掌击倒。猜错了破绽很大，也挡不住投',
    requires: { slotTags: { hands: ['palm'] }, tags: { cyborg: 2 } },
  },
  {
    id: 'afterimage', name: '残影步', kind: 'move', grants: 'dg_afterimage', notation: '3LK',
    desc: '闪避：压低身子高速滑过对手身边，闪避 + 穿身，比翻滚快、收招短',
    requires: { tags: { cyborg: 2 }, stats: { agi: 22 } },
  },
  {
    // 排在千刃舞、千刃裂空前面：同一个指令（236236K），两格能量时放觉醒，不够就往后落
    id: 'oath', name: '誓言觉醒', kind: 'move', grants: 'su_oath', notation: '236236K',
    desc: '两格能量：把剑竖在身前起誓，全身散发金光，变身 20 秒：期间所有招少花一格能量（一格的超必杀、波动剑、圣痕突都不花能量了），站轻拳换成拔剑直刺的高速剑（更远、能连点）。起手无敌，本身不打人；变身中不能再放，不跨回合',
    requires: { slotTags: { back: ['blade'] }, stats: { str: 18, mag: 17 } },
  },
  {
    id: 'thousand', name: '千刃舞', kind: 'move', grants: 'su_thousand', notation: '236236K',
    desc: '一格能量：滑步贴身旋身连斩四段，起手无敌，最后一下击飞',
    requires: { tags: { cyborg: 4 }, stats: { agi: 24 } },
  },
  // ---------------- 超必杀：消耗能量。同一个指令有好几招时排在前面的优先，能量不够就往后落
  {
    // 排在灭杀·极前面：同一个指令，两格能量时放分身术，一格时落到别的 236236P
    id: 'clone', name: '分身术', kind: 'move', grants: 'su_clone', notation: '236236P',
    desc: '两格能量：结印放出一个分身，往对手那边冲，够得着就不停乱拳，持续 3 秒（能防；被打中就变成树枝消失）。自己放完马上能动，可以和分身一起夹击',
    requires: { tags: { wind: 5 } },
  },
  {
    id: 'ultimate', name: '灭杀·极', kind: 'move', grants: 'su_ultimate', notation: '236236P',
    desc: '两格能量的超必杀：瞬间冲到身前连打六段、最后上挑，伤害极高。能量只有一格时同样的指令放一格的版本',
    requires: { stats: { str: 20 } },
    notStance: ['mech'],
  },
  {
    id: 'inferno', name: '炎龙·灭世', kind: 'move', grants: 'su_inferno', notation: '236236P',
    desc: '一格能量：烈焰冲天的升龙，起手无敌，命中击飞',
    requires: { tags: { fire: 2 }, stats: { str: 14 } },
  },
  {
    id: 'clawstorm', name: '千刃裂空', kind: 'move', grants: 'su_clawstorm', notation: '236236K',
    desc: '一格能量：高速突进斩，距离很远，命中击倒',
    requires: { slotTags: { hands: ['claw'] }, stats: { agi: 16 } },
  },
  {
    id: 'grave', name: '碎岳投', kind: 'move', grants: 'su_grave', notation: '214214P',
    desc: '一格能量的投技超必杀：把人举过头顶，扔到对面的版边去。抓得远、起手无敌、不能拆也防不住，伤害最高；抓空破绽极大',
    requires: { tags: { heavy: 2 }, stats: { str: 18 } },
    notStance: ['mech'],
  },
  {
    id: 'meteor', name: '流星坠', kind: 'move', grants: 'su_meteor', notation: '空中 236236K',
    desc: '一格能量的空中超必杀：空中定格后笔直砸下，起手无敌，击倒。空中普通技打中后可以直接接',
    requires: { slotTags: { feet: ['kick'] }, stats: { agi: 14 } },
  },
  {
    id: 'fuma', name: '风魔手里剑', kind: 'move', grants: 'su_shuriken', notation: '214214P',
    desc: '一格能量：两手轮流连甩五枚手里剑，一高一低，前四枚把人钉住，最后一枚大的打倒。起手无敌。绑在手上',
    requires: { slotTags: { hands: ['wind'] }, tags: { wind: 3 } },
  },
  {
    // 排在铁山崩前面：同一个指令（214214K）
    id: 'blood_kill', name: '血杀', kind: 'move', grants: 'su_bloodkill', notation: '214214K',
    desc: '一格能量的投技超必杀：起手无敌，往前扑出一大段，途中碰到对手就扑上去按住连抓四下、最后一爪把人掀飞；防不住、不能拆，自带吸血（造成伤害的一半）。对手跳起来或在硬直里抓不到，扑空破绽很大。绑在爪子上',
    requires: { tags: { blood: 3 }, slotTags: { hands: ['claw'] } },
  },
  {
    id: 'quake', name: '铁山崩', kind: 'move', grants: 'su_quake', notation: '214214K',
    desc: '一格能量：全身撞过去，伤害最高的一格超必杀',
    requires: { tags: { heavy: 2 }, stats: { str: 16 } },
    notStance: ['mech'],
  },
  {
    // 风 + 义体。排在铁山崩后面：同一个指令
    id: 'phase_throw', name: '穿影投', kind: 'move', grants: 'su_phase', notation: '214214K',
    desc: '一格能量的投技超必杀：起手无敌，扣住对手（不能拆、防不住），松手时对手踉跄着站不稳，你从他身边穿过去绕到背后，对手背对着你——接着打背后。抓空破绽很大',
    requires: { tags: { wind: 2, cyborg: 2 } },
  },
  {
    // 排在铁山崩后面：同一个指令
    id: 'flare', name: '炎龙波', kind: 'move', grants: 'su_flare', notation: '214214K',
    desc: '一格能量的飞行道具超必杀：一条粗大的火龙贴地往前游，缠住对手连烧五下、最后一下击倒；能冲掉对手的飞行道具。起手无敌',
    requires: { tags: { fire: 5 }, stats: { mag: 22 } },
  },
  {
    id: 'burst', name: '爆裂拳', kind: 'move', grants: 'su_burst', notation: '236236P',
    desc: '一格能量：人人都会的超必杀，冲上去连打四拳、第五拳打倒',
    requires: {},
    notStance: ['mech'],
  },
  {
    // 回受、骨头踢：空手道的进阶技（炎拳正好凑得齐）。排在别的 214P / 214K 后面：装备另外解锁了同指令的招（旋风腿、炎柱……）就让给它们
    id: 'mawashi', name: '回受', kind: 'move', grants: 'sp_mawashi', notation: '214P',
    desc: '双手画圈回收、架住一秒，期间吸收打过来的打击和飞行道具，吸到一下就马上出手：双手推出一团大波动，一直飞到场边，不会被别的飞行道具抵消。伤害和波动一样，吸到一下 +50%（出手前又吸到一下再 +50%）。架势会被投，什么都没吸到要架满一秒才出手',
    requires: { stance: ['karate'], stats: { mag: 14, agi: 15, str: 20 } },
  },
  {
    id: 'bonekick', name: '骨头踢', kind: 'move', grants: 'sp_bonekick', notation: '214K',
    desc: '往前跳起一条腿笔直蹬出去，整个飞行过程都有判定，打中把人高高踢上天，落地快好追击。飞着挨打不倒地，只吃一记轻拳的硬直（和对手对攻）。跳攻：站着防得住，被防、踢空落地有硬直',
    requires: { stance: ['karate'], stats: { str: 22, agi: 15 } },
  },
  // ---------------- 连携小技：按站姿分——重装一个都没有，拳击只有崩掌，剑客只有垫步踢，空手道崩掌，忍者垫步踢，铁舞垫步踢 + 崩掌，太极崩掌（顶肘已停用）。放在最后：同样的指令（6LK 翻滚等）被装备解锁的招占着时让给它们
  {
    id: 'elbow', name: '顶肘', kind: 'move', grants: 'cmd_elbow', notation: '6LP',
    desc: '连携小技（空手道、忍者、铁舞会）：能取消的普通技打中后接顶肘，顶肘再接必杀技（例：站重拳 → 顶肘 → 旋风腿）',
    requires: { stance: ['karate', 'ninja', 'ironwaltz'] },
    // 停用：崩掌改用了 6LP。规则和招式留着，管理员可以在招式编辑器里重新启用
    disabled: true,
  },
  {
    id: 'stepkick', name: '垫步踢', kind: 'move', grants: 'cmd_stepkick', notation: '6LK',
    desc: '连携小技（忍者、剑客、铁舞会）：垫一步踢出去，比顶肘远、伤害高一点，同样可以接必杀技',
    requires: { stance: ['ninja', 'sword', 'ironwaltz'] },
  },
  {
    id: 'palm', name: '崩掌', kind: 'move', grants: 'cmd_palm', notation: '6LP',
    desc: '连携小技（空手道、拳击、铁舞、太极会）：→ + 轻拳，最慢最疼，接在普通技后面，再接必杀技（例：站重拳 → 崩掌 → 旋风腿）',
    requires: { stance: ['karate', 'boxing', 'ironwaltz', 'taichi'] },
  },
];

export const SKILL_RULES: readonly SkillRule[] = localize<SkillRule>(RULES_ZH, EN_SKILLS);

/** 中文原版（出厂数据的正本）：全服修改按它比对，和界面语言无关 */
export const SKILL_RULES_ZH: readonly SkillRule[] = structuredClone(RULES_ZH);
