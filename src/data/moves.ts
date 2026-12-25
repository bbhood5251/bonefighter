import type { Box } from './character';
import type { ButtonName } from '../logic/input';
import { localize } from '../i18n/lang';
import { EN_MOVES } from '../i18n/en/moves';

/** high = 中段跳攻（必须站防），low = 下段（必须蹲防），mid = 都可防 */
export type HitLevel = 'high' | 'mid' | 'low';
export type Stance = 'stand' | 'crouch' | 'air';
/** 普通技的按键位置，例如 'stand.HP' = 站立重拳、'crouch.LP' = 蹲下轻拳 */
export type NormalSlot = `${Stance}.${ButtonName}`;
/** 每个角色自己的普通技表：按键位置 → 招式 id */
export type NormalTable = Record<Stance, Record<ButtonName, string>>;

/**
 * 衍生技：接在别的招式后面、再按一个键才能使出的招。本身没有搓招指令，平时用不出来。
 * 声明写在衍生技自己身上（「我接在谁后面」），所以自定义招式也能挂到内置招式后面，
 * 衍生技后面还可以再挂衍生技，组成一串连段。和普通招式一样要由技能规则解锁（可以设属性门槛）。
 */
export interface FollowUp {
  /** 接在哪些招式后面（招式 id） */
  after: string[];
  /** 按哪个键：P / K = 任意拳 / 任意脚，或者具体按键 */
  button: ButtonName | 'P' | 'K';
  /** 同时按住的方向（小键盘记法，按面朝方向）；不写 = 任意方向 */
  dir?: number;
  /**
   * hit = 前一招打中才能接（默认）；contact = 被防住也能接；
   * miss = 前一招没打中才能接（打空或被防），判定结束以后的收招里随时能接（回旋掌：疾轮突踢空了蹬地扑出去）
   */
  on?: 'hit' | 'contact' | 'miss';
  /** 同时按住的方向是其中之一就行（例如 [1, 2, 3] = 按着下，带不带左右都算）。和 dir 一起写时两个都要满足 */
  dirs?: number[];
  /**
   * 前一招的第 from~to 帧内随时能接，不管打没打中（on 不看了）。例如盾牌冲锋跑起来半秒后的滑铲 / 跃击
   */
  window?: [number, number];
}

/**
 * 帧数据约定：招式帧从 0 开始；startup = N 表示第 N 帧（frame = N-1）开始出判定。
 * 总帧数 = startup - 1 + active + recovery，结束那一帧即可行动。
 * 动画片段与招式同名（见 render/animations.ts）。
 */
export interface MoveData {
  id: string;
  name: string;
  stance: Stance;
  startup: number;
  active: number;
  recovery: number;
  hitboxes: Box[];
  /** 出招后伸出的肢体受击框（从判定开始到收招结束） */
  hurtExtend?: Box;
  damage: number;
  hitstun: number;
  /** 同一连段里这一招第二次打中改成击倒：长硬直一轮连段只给一次，避免自己接自己的无限连（四鞭） */
  repeatKnockdown?: boolean;
  blockstun: number;
  hitstop: number;
  /** 击退初速度（子像素/帧） */
  push: number;
  level: HitLevel;
  /** 低空击倒（扫腿） */
  knockdown?: boolean;
  /** 击飞（升龙） */
  launch?: boolean;
  /**
   * 命中/被防后可取消接续的普通技。写按键位置（'stand.HP'）而不是招式 id，
   * 这样某个位置被装备替换成别的招式后，连段关系照样成立。
   */
  cancelInto?: NormalSlot[];
  /** 命中/被防后可取消接必杀技 */
  specialCancel?: boolean;
  /**
   * 必杀技接必杀技：碰到对手后可以取消接这几招（要已经解锁），一键连招收尾后再按重拳也接这一招（四鞭 → 五鞭）。
   * 和 specialCancel 不同，只开放点名的几招
   */
  cancelTo?: string[];
  /** 必杀技：不受敏捷收招修正 */
  special?: boolean;
  /** 搓招指令，P = 任意拳，K = 任意脚 */
  motion?: { input: string; button: 'P' | 'K'; window: number };
  /** 特殊技：方向 + 按键（小键盘记法） */
  command?: { dir: number; button: ButtonName };
  /** 在 frame 帧生成飞行道具；x/y 为生成点（相对脚底），w/h 为判定尺寸，均为像素 */
  projectile?: {
    frame: number; x: number; y: number; w: number; h: number; vx: number; life: number; look?: 'orb' | 'blade' | 'mine' | 'star' | 'gust' | 'missile' | 'wave' | 'dragon' | 'qi' | 'flame' | 'bullet' | 'slug' | 'mag' | 'fist' | 'drone' | 'bolt';
    /**
     * 附带的小飞行道具（腕炮的喷射之类，见 extraShot）：不占「场上只能有一个自己的飞行道具」的名额，
     * 也不和别的飞行道具相撞抵消
     */
    free?: boolean;
    /** 竖直速度（子像素/帧，负的往下）：斜着飞的（空中手里剑）。碰到地面就没了 */
    vy?: number;
    /** 抛出去的（甩弹匣）：每帧竖直速度减这么多（子像素/帧²），走抛物线落到地上 */
    gravity?: number;
    /** 落到地上没打中人时，在落点留下这一招（fx_ 开头的陷阱招）的陷阱；自己原来的陷阱换成这一个 */
    lands?: string;
    /**
     * 连投：从 frame 起每隔 gap 帧投一枚，一共 count 枚（同一招的几枚不受「场上只能有一个」限制）。
     * 前面几枚伤害 damage、硬直 hitstun、不击倒；最后一枚用招式本身的伤害 / 击倒。dy = 单数枚往上偏多少像素
     */
    volley?: { count: number; gap: number; damage: number; hitstun: number; dy?: number };
    /** 陷阱：留在原地不动的（vx 写 0）。不占「场上只能有一个自己的飞行道具」的名额，但同一时间也只能有一个，再放就换位置 */
    trap?: boolean;
    /** 陷阱放下后多少帧才生效（之前踩上去没事） */
    arm?: number;
    /** 不看「场上只能有一个自己的飞行道具」：自己的波动还在场上也照放（回受推出去的大波动） */
    always?: boolean;
    /** 不会被别的飞行道具抵消：相撞时自己接着飞（配 pierce 就是把对方的打掉；两边都是就都接着飞） */
    unstoppable?: boolean;
    /** 破坏飞行道具：和对手的飞行道具相撞时只有对手的那个没了，自己接着飞（波动剑） */
    pierce?: boolean;
    /** 飞了这么多帧就停在原地（到了最远攻击距离），剩下的 life 帧原地不动、照样有判定 */
    stop?: number;
    /**
     * 多段：打中（或被防）后不消失，接着往前走，每隔 gap 帧再判定一次，一共 count 下（炎龙波）。
     * 前面几下伤害 damage、硬直 hitstun、几乎不击退、不击倒；最后一下用招式本身的伤害 / 击倒 / 顿帧。
     * lift：打中（不是被防）后缠住对手——前面每一下把人往上托 lift（子像素/帧）、往前带 carry，
     * 飞行道具跟着对手走（对手顿帧时也停、间隔不算），一路把人推高，最后一下照招式的 launchVy 打飞，好追打
     */
    hits?: { count: number; gap: number; damage: number; hitstun: number; lift?: number; carry?: number };
    /** 前后各放一个：除了往前的这个，再往身后放一个一模一样、反着飞的（机甲的腿部喷火：火浪往两边走） */
    both?: boolean;
    /**
     * 从天上落下来：一次放 count 个，落点以对手当时的位置为中心、每个隔 spread 像素排开；
     * 第 k 个从 height + k × step 像素高处开始往下落（vy 写负的），碰到地面就没了。画面上落点先亮一个红圈（机甲的背部导弹）
     */
    rain?: { count: number; spread: number; height: number; step: number };
    /**
     * 飞出去再飞回来（机甲的火箭飞拳）：飞了 back 帧调头往回飞，回到主人身边就没了。
     * 去的路上打中（或被防）不消失、接着飞，回来的路上还能再打一次（往主人那边带）
     */
    back?: number;
    /**
     * 浮游炮（机甲的浮游炮舱）：这个飞行道具自己没有判定、停在放出来的地方，从第 first 帧起每隔 gap 帧
     * 朝对手当时的位置打一发 shot 那一招的飞行道具，一共 shots 发。不和别的飞行道具相撞
     */
    drone?: { first: number; gap: number; shots: number; shot: string };
  };
  /**
   * 磁力牵引（机甲）：第 frame 帧起 life 帧内，每帧把对手往自己这边拉 vx（子像素；贴到身边就不拉了）。
   * 对手照常能走能跳，跑得比它快就拉不动。自己被破甲时停下
   */
  magnet?: { frame: number; life: number; vx: number };
  /** 一圈往外炸的招（电磁脉冲）：前摇里画一个往里收的警示圈，出手时炸开。纯表现 */
  pulse?: boolean;
  /**
   * 附加飞行道具：第 frame 帧（默认发生帧后 2 帧，拳头打出去之后）从这一招判定框的前端再放出 move 这一招的飞行道具（一般是 fx_ 开头、带 free 的）。
   * 伤害、硬直、段位、样子都看 move；位置贴着判定框前端、高度对准判定框中间。
   * 装备的修正规则可以给任何招挂上（MoveMod.extraShot），例如腕炮：重拳打出去之后多一段喷射
   */
  extraShot?: { move: string; frame?: number };
  /**
   * 过载：第 frame 帧起 life 帧内，移动速度（走、跑、后跳、跳跃的水平速度）按 pct% 的重量算（build.ts withOverload）。
   * 越重提速越多；跳跃高度、重力、被推多远、被打飞多高照旧按原重量。属性面板上的重量和招式解锁不变。
   * repair：时间到自然结束时，每个部位的装备耐久回复满值的 repair%（打坏的也修回来，丢的技能跟着回来）
   */
  overload?: { frame: number; life: number; pct: number; repair?: number };
  /**
   * 变身（誓言觉醒）：第 frame 帧起 life 帧内，所有招式少花 cut 能量（超必杀、cost、防反都算，最少 0），
   * normals 里的普通技位置换成别的招（logic/sim.ts 的 normalsOf）。变身中不能再放变身招。不跨回合
   */
  awaken?: {
    frame: number;
    life: number;
    cut: number;
    normals?: Partial<Record<NormalSlot, string>>;
    /** 移动速度 +%（走、跑、后跳、跳跃的水平速度） */
    speedPct?: number;
    /** 打中时伤害 +%（雷电），冒电火花 */
    dmgPct?: number;
    /** 变身中可以再放：时间重新算满（不叠加） */
    refresh?: boolean;
  };
  /** 喷气加成：一跳能喷射的次数（sim.ts jetCharges）每多一次，伤害 +jetBonus%（天地摔 20） */
  jetBonus?: number;
  /** 魔法招式：伤害看「魔」（FighterBuild.magPct），不看力 */
  magic?: boolean;
  /**
   * 破体：伤害按对手的最大血量放大（× 对手最大血量 / CHAR.maxHp，不到 CHAR.maxHp 按 CHAR.maxHp 算，只放大不缩小）。
   * 打谁都要差不多的下数，用来克制血厚的重甲。连击修正、盾卫减伤、护盾照常算（sim.ts hpScalePct）
   */
  hpScale?: boolean;
  /** 判定框在身后（框的 x 写负的）：打中往自己身后推（击退方向反过来） */
  reverse?: boolean;
  /** 打中后：自己转过来面对对手，对手被打得背对自己（硬直结束才转回来）。可以接着打背后 */
  turnFoe?: boolean;
  /**
   * 穿身：打中后（不是被防）从对手身边穿过去，每帧走 vx（子像素）、穿过推挤，直到站在对手身后 gap 像素处，
   * 然后转身、对手背对自己（同 turnFoe）。对手贴着版边时穿不过去，就停在原地
   */
  slipBehind?: { vx: number; gap: number };
  /**
   * 穿身（不闪避）：招式的 from~to 帧里不和对手推挤，可以从对手身上穿过去（打中、被防、打空都一样）。
   * 和 evade.through 不同，这几帧照样会挨打。空中招式也能用（空旋刃：缩成球斜着砸下去，穿到对手身后落地）
   */
  passThrough?: [number, number];
  /** 打中后往对手那边靠过去（每帧 vx 子像素），靠到两人中心相距 gap 像素为止，方便接下一招（空中的招会先停掉水平飘移） */
  closeIn?: { vx: number; gap: number };
  /** 放出替身 / 分身（logic/decoys.ts）：第 frame 帧在自己身前放出来 */
  decoy?: { kind: 'sub' | 'clone'; frame: number };
  /** 从第几帧起剩下的帧可以取消出任何招（替身：躲着的时候随时可以现身出招） */
  freeFrom?: number;
  /** 一出手就转身（朝向反过来），判定框按转过去以后的方向写（背刺：跳过对手头顶后转身打）。片段从 yaw 180 转回 360 */
  turnAround?: boolean;
  /** 击飞时用的上升速度 / 水平速度（不写用 CHAR.airHitVy / airHitVx）。往上炸得高、水平推得少 = 落下来之前能追打 */
  launchVy?: number;
  launchVx?: number;
  /** 魔法护盾：招式的第 frame 帧给自己套上，持续 life 帧（见 Fighter.shield） */
  shield?: { frame: number; life: number;
    /**
     * 能挨几下（不写 = 1 下就碎）。重的打击（顿帧 ≥ 10）一下算 2，飞行道具和轻的算 1。
     * 写了 breakStun：挨满碎掉时自己被震得硬直这么多帧（机甲的力场护盾被打碎）
     */
    hits?: number; breakStun?: number };
  /**
   * 周期招式：不用按键，解锁后每过 period 帧自己出一次（站着、走着、蹲着能动的时候；放不了就等到能放的那一帧）。
   * 第一次在开局 first 帧后（不写 = period）。alt：一次放自己、一次放 alt 那一招，轮着来（alt 不用解锁）。
   * 头部装备打坏（雷达没了）周期 × 3/2；带 BOSS 气场的体力掉到一半以下周期 × 7/10（sim.ts 的 cyclePeriod）
   */
  cycle?: { period: number; first?: number; alt?: string };
  /** 限时霸体：第 frame 帧起 life 帧内，出招中挨打都硬吃（照常扣血、不进硬直），每一招吃一下（Fighter.ironBody，机甲的超载霸体） */
  ironBody?: { frame: number; life: number };
  /** 散热破绽：这几帧挨打伤害 × pct%，带 BOSS 气场的「重型机体」也能被投（机甲的肩炮打完） */
  vent?: { frames: [number, number]; pct: number };
  /** 光束：判定框画成一道光，发生前画瞄准线（纯表现，机甲的肩炮） */
  beam?: boolean | 'cyan';
  /** 这几帧角色不画出来（瞬移），纯表现 */
  vanish?: [number, number];
  /** 无敌帧区间 [from, to]（含） */
  invuln?: [number, number];
  /** 在 [from, to) 帧内每帧前进 vx 子像素 */
  advance?: { from: number; to: number; vx: number };
  /** 拥有「霸体」被动时，出判定前可硬吃一击 */
  armor?: boolean;
  /** 手持武器长度（像素）：IK 让武器尖端而不是手对准判定框。由装备修正写入 */
  weapon?: number;
  /**
   * 武器指向（度，0 = 水平朝前，正的往下，90 = 竖直朝下）。不写 = 0。
   * 判定生效时手会转到这个方向，剑尖（手沿这个方向延伸 weapon 像素）落在判定框里
   */
  weaponDir?: number;
  /** 出招期间把装备的「手持」部件画在出招的手上（例如背上的剑拔到手里） */
  wield?: boolean;
  /** 手持的形态（装备的 EquipItem.forms 里的名字，变形枪的 'rifle' / 'cannon'）：不写 = 装备平常的手持样子。纯表现 */
  wieldForm?: string;
  /**
   * 投技：判定生效期间，对手脚底中心在 range 像素以内、站在地上、处于可被投的状态（没在硬直/倒地/无敌）就抓住。
   * back = 后投，投完双方交换位置。投技不能被防御，只能拆（被抓后 CHAR.throwTech 帧内按投技）
   */
  grab?: {
    range: number; back?: boolean; noTech?: boolean;
    /** 抓住后定住多少帧才投出去（不写用 CHAR.throwTech）。期间投方播「抓住」动作，被投方被举着 / 烧着 */
    hold?: number;
    /** 投出去的那一刻被投方在哪：相对投方的位置（像素，x 朝投方面朝方向为正，y 离地高度）。不写 = 身前地面上 */
    release?: { x: number; y: number };
    /**
     * 抓住期间的连打：定住的 hold 帧里每隔 gap 帧打一下（一共 count 下，count * gap 要 < hold），每下 damage（按力加成）。
     * 不推、不击倒，打不死人（最多打到剩 1 血），最后投出去那一下才用招式本身的伤害 / 击倒
     */
    beats?: { count: number; gap: number; damage: number };
  };
  /**
   * 穿刺：打中（没被防）后把人挑在武器上，和投技抓住一样定住 hold 帧（被挑的人是 thrown 状态，拆不了，
   * 跟着片段 CLIP_META.grabHold 的轨迹走），然后从 release 的位置（相对自己，像素）按这一招的伤害、击飞放出去。
   * back = 往身后甩（击飞方向朝自己身后）。问天用它：剑尖挑住对空打到的人，抡过头顶甩到身后
   */
  impale?: { hold: number; release: { x: number; y: number }; back?: boolean };
  /**
   * 空中的招没走完就落地时，接着出这一招（地面招，不用解锁）。压制落地砸出的冲击波。
   * 也可以写普通技的位置（'crouch.HK'）：出这个构成在那个位置上的普通技（站姿替换过的就是替换后的），空旋刃落地的下重脚
   */
  landInto?: string;
  /** 这一招自己带的吸血：打中回复造成伤害的这么多 %（和被动「吸血」叠加） */
  drain?: number;
  /**
   * 跳起来的招（扑袭）：地面招第 frame 帧离地，进入空中状态；空中招第 frame 帧把速度换成这个（振翅弹一下）。
   * vx 往前、vy 往上，子像素/帧，照常受重力，招式接着在空中走完；落地就结束招式。用空中的受击框、会被对空打下来。
   * hover（空中招）：弹出去之前悬在空中不动（振翅蓄力，扑袭的半秒前摇），这段时间照样挨打。
   * landing：没打中就落地（扑空）时多停这么多帧落地硬直。判定一直留到落地（打中一下就不再打）
   */
  leap?: { frame: number; vx: number; vy: number; landing?: number; hover?: boolean };
  /**
   * 空中的招离地至少多少像素才放得出来（扑袭：小跳够不着、大跳刚起跳也不行，得跳到一定高度），
   * 防止落地马上起跳再放一次接成无限连
   */
  minHeight?: number;
  /**
   * 撑头翻越（空中的招，扑袭）：打中站在地上的对手后，一手按住对手的头、往前翻一整圈越过去，落在对手身后 gap 像素处。
   * 一共 frames 帧，路线是一条经过对手头顶正上方的弧线（最高处手正好按在头上），动作片段 <招式 id>_vault
   */
  vault?: { frames: number; gap: number };
  /** 防不住（打击技）：对手按着后也照样挨打。当身、举盾、护盾照常管用 */
  unblockable?: boolean;
  /** 空中下冲（stance 为 air 的必杀技）：出判定起每帧速度固定为 (vx, -vy) 子像素，直到落地 */
  dive?: { vx: number; vy: number };
  /** 超必杀：消耗几格能量（1 或 2）。出招时全场定格一下 */
  super?: number;
  /**
   * 多段命中：判定持续期间一共打 count 下，每隔 gap 帧一下（持续帧数要 ≥ (count-1)*gap+1）。
   * 前面的每一段伤害是 multi.damage、顿帧 multi.hitstop（默认 5）、不击退不击倒，只把对手钉在原地；
   * 最后一段才用招式本身的 damage / hitstop / 击倒 / 击飞。连击伤害修正整招只算一次（按第一段打中时的）
   */
  /** end：打满 count 段（打中或被防都算）就收招，空中的招变回普通的跳跃往下落（空旋刃：三下打完就松开，不再滚） */
  multi?: { count: number; gap: number; damage: number; hitstop?: number; end?: boolean };
  /**
   * 判定框随招式帧变化：从第 from 帧起换成 boxes（之前用 hitboxes）。例如忍者的双段扫「先近再远」。
   * 读判定框一律用 hitboxesAt(m, frame)
   */
  boxSteps?: { from: number; boxes: Box[] }[];
  /** 衍生技：见 FollowUp */
  followUp?: FollowUp;
  /** 当身：[from, to] 帧内被打中（打击或飞行道具）就化解，打过来的一方陷入硬直（CHAR.parryStun） */
  parry?: [number, number];
  /** 当身只接这些段位（不写 = 全部）。接不住的段位照常挨打 */
  parryLevels?: HitLevel[];
  /** 当身成功后立刻使出这一招（招式 id，不需要另外解锁）。对手在 CHAR.parryStun 硬直里，发生够快就一定打中 */
  parryCounter?: string;
  /**
   * 反射：[from, to] 帧内，对手的飞行道具碰到自己（身体或这一招的判定框）就被打回去：
   * 改归自己所有、调头加速飞回去，打中原来的主人。陷阱不管
   */
  reflect?: [number, number];
  /**
   * 回受：frames 帧内，打过来的打击和飞行道具被吸收（不掉血、不进硬直，打过来的一方算打空），最多 max 下。
   * 吸到一下就跳到 release 这一帧马上出手（不写 release 就是吸满才跳到 frames[1]）；出手前的几帧照样能吸。
   * 这一招放出的飞行道具每吸收一下伤害 +bonus%，没有飞行道具的就加在这一招的打击上（五鞭）。投技不管。
   * walk = 吸收帧内按着前 / 后可以照走路的速度移动（接化发）；keep = 吸到了也不跳帧，招式照常走完（五鞭边转边往前）
   */
  absorb?: { frames: [number, number]; max: number; bonus: number; release?: number; walk?: boolean; keep?: boolean };
  /**
   * 硬吃：frames 帧内挨打不倒地、不被打飞，只吃 stun 帧的站立受击硬直（像挨了一记轻拳），人在空中就照常落下来。
   * 伤害照扣。用于和对手对攻的飞踢（骨头踢）
   */
  tough?: { frames: [number, number]; stun: number };
  /**
   * 举盾：[from, to] 帧内，从正面打过来的飞行道具和轻攻击（站 / 蹲 / 跳的轻拳轻脚）被盾弹开：
   * 不掉血、不进硬直、招式照常进行。重攻击、必杀技、投照常打得到
   */
  frontGuard?: [number, number];
  /** 碰到对手（打中或被防）就结束判定、直接进收招，也不再前冲（冲锋撞上了就停） */
  endOnContact?: boolean;
  /**
   * 倒地追击：只打倒在地上的对手（knockdown 状态，按躺着的身体算判定），站着的、空中的打不到。
   * 打中后对手接着躺、照常起身；自己的收招改成和对手同一帧恢复行动（打完一起起身，谁也不占便宜）
   */
  otg?: boolean;
  /** 出招时先转身面向对手（倒地追击：抱摔把人摔到了身后） */
  faceFoe?: boolean;
  /**
   * 闪避：[from, to] 帧内打击和飞行道具都打不到（投技照样能抓）。
   * 这期间本来会被打中 = 闪避成功：攒一点能量，剩下的帧可以取消出任何招（反击）。
   * through = 期间不和对手互相推挤，可以从对手身边穿过去（翻滚）
   */
  evade?: { frames: [number, number]; through?: boolean };
  /** 防反：只能在防御硬直里使出，消耗这么多能量（一格 = CHAR.meterBar）。平时同样的输入出别的招 */
  guardCancel?: number;
  /** 防反只能化解这些段位的攻击（不写 = 全部）：防住的是别的段位时，防御硬直里按了也出不来 */
  guardLevels?: HitLevel[];
  /** 出招要花的能量（一格 = CHAR.meterBar），不够就当没这招。和超必杀不同：不定格、不算超必杀；打中/被防也不攒能量 */
  cost?: number;
  /**
   * 蓄力：招式到第 at 帧时还按着出招的键（搓招按 P 就是任意拳，技能键使出的看技能键），就停在这一帧蓄力，
   * 松开才接着往下放；蓄满 full 帧自动放出。蓄满的这一招不能防御，伤害多 damage
   */
  /** 一键连招收尾不选这一招（重狙：不蓄力是往上打的对空，连段里打不到地上的人） */
  noAuto?: boolean;
  charge?: {
    at: number; full: number; damage: number;
    /**
     * 蓄力带着瞄准走的飞行道具招（重狙压枪）：不蓄力照 projectile 自己的 vy / x / y 打，蓄满时是这里写的，
     * 中间按蓄了几帧匀着过渡。伤害也按蓄了多少加（蓄满多 damage），只有蓄满的那一发不能防御
     */
    aim?: { vy: number; x?: number; y?: number };
  };
  /** 招式自带的声音（音效 id，见 audio/presets.ts）。优先级低于出招部位的装备 */
  sound?: Partial<Record<'swing' | 'hit' | 'projectile', string>>;
  /**
   * 连携小技：可以从「能取消的普通技」（有 cancelInto 或 specialCancel 的）命中/被防后取消接上，
   * 自己再写 specialCancel 就能接必杀技，组成「普通技 → 小技 → 必杀技」。小技之间不能互相接
   */
  chain?: boolean;
  /** 播放的动画片段，默认与招式同名。自定义招式借用内置招式的动画（按帧数据自动拉伸对齐） */
  anim?: string;
}

/** 装备对某些按键位置上招式的数值修正（data/skills.ts 里 kind: 'modifier' 的规则） */
export interface MoveMod {
  targets: NormalSlot[];
  /** 按招式 id 修正（必杀技/特殊技不在按键表里） */
  moves?: string[];
  /** 判定框向前加长（像素），受击延伸框加长一半 */
  reach?: number;
  /** 武器长度，默认等于 reach */
  weapon?: number;
  /** 发生帧变化 */
  startup?: number;
  /** 给招式换声音（仍然低于装备的声音） */
  sound?: MoveData['sound'];
  /** 收招帧变化 */
  recovery?: number;
  /** 伤害变化 */
  damage?: number;
  wield?: boolean;
  /** 只换动画：改用这个片段（render/animations.ts），帧数据和判定框不动。片段要在 CLIP_META 里写 timing */
  anim?: string;
  /** 挂上附加飞行道具（见 MoveData.extraShot） */
  extraShot?: MoveData['extraShot'];
}

/** 这一帧实际生效的判定框（考虑 boxSteps） */
/** 抓住 / 挑住期间怎么定、往哪放：投技的 grab，或者穿刺招的 impale（问天） */
export function holdSpec(m: MoveData): { hold?: number; release?: { x: number; y: number }; back?: boolean; noTech?: boolean } | undefined {
  return m.grab ?? (m.impale ? { ...m.impale, noTech: true } : undefined);
}

export function hitboxesAt(m: MoveData, frame: number): Box[] {
  let boxes = m.hitboxes;
  for (const st of m.boxSteps ?? []) if (frame >= st.from) boxes = st.boxes;
  return boxes;
}

/** 重狙的枪口（相对脚底，像素）：不蓄力斜向上、蓄满放平。和动作片段 sp_gun_snipe / sp_gun_snipe_flat 开火帧的枪口对着（tests/gunner.test.ts） */
const SNIPE_UP = { x: 134, y: 167 };
const SNIPE_FLAT = { x: 170, y: 66 };
/** 甩弹匣（搓招的和连射后追击的共用）：第 6 帧脱手，抛物线约 19 帧落在身前 200 像素的地上 */
const GUN_MAG = {
  startup: 7, active: 1, recovery: 40,
  hitboxes: [],
  projectile: { frame: 6, x: 70, y: 74, w: 22, h: 18, vx: 800, vy: 250, gravity: 80, life: 60, look: 'mag' as const, lands: 'fx_gun_mine' },
  damage: 70, hitstun: 0, blockstun: 14, level: 'mid' as const, hitstop: 10, knockdown: true,
  sound: { swing: 'whoosh', hit: 'hit_fire' },
};

const LIGHT = { hitstop: 7, push: 500 };
const HEAVY = { hitstop: 11, push: 800 };

const list: MoveData[] = [
  {
    id: 's_lp', name: '站轻拳', stance: 'stand', ...LIGHT,
    startup: 4, active: 3, recovery: 7,
    hitboxes: [{ x: 44, y: 104, w: 38, h: 26 }],
    hurtExtend: { x: 28, y: 106, w: 46, h: 22 },
    damage: 30, hitstun: 13, blockstun: 11, level: 'mid',
    cancelInto: ['stand.LP', 'crouch.LP', 'stand.HP', 'stand.HK', 'crouch.HK'], specialCancel: true,
  },
  {
    id: 's_hp', name: '站重拳', stance: 'stand', ...HEAVY,
    startup: 8, active: 4, recovery: 16,
    hitboxes: [{ x: 54, y: 96, w: 46, h: 28 }],
    hurtExtend: { x: 30, y: 96, w: 60, h: 28 },
    damage: 90, hitstun: 22, blockstun: 18, level: 'mid', specialCancel: true, armor: true,
  },
  {
    id: 's_lk', name: '站轻脚', stance: 'stand', ...LIGHT,
    startup: 5, active: 3, recovery: 10,
    hitboxes: [{ x: 46, y: 38, w: 52, h: 28 }],
    hurtExtend: { x: 20, y: 40, w: 60, h: 30 },
    damage: 35, hitstun: 15, blockstun: 12, level: 'mid',
    cancelInto: ['stand.HP', 'crouch.HK'], specialCancel: true,
  },
  {
    id: 's_hk', name: '站重脚', stance: 'stand', ...HEAVY,
    startup: 10, active: 4, recovery: 18,
    hitboxes: [{ x: 44, y: 112, w: 44, h: 44 }],
    hurtExtend: { x: 16, y: 84, w: 56, h: 56 },
    damage: 100, hitstun: 22, blockstun: 18, level: 'mid', armor: true,
  },
  {
    id: 'c_lp', name: '蹲轻拳', stance: 'crouch', ...LIGHT,
    startup: 4, active: 2, recovery: 7,
    hitboxes: [{ x: 52, y: 66, w: 38, h: 22 }],
    hurtExtend: { x: 30, y: 66, w: 48, h: 22 },
    damage: 25, hitstun: 12, blockstun: 10, level: 'mid',
    cancelInto: ['crouch.LP', 'stand.LP', 'crouch.LK', 'stand.HP', 'crouch.HK'], specialCancel: true,
  },
  {
    id: 'c_hp', name: '蹲重拳（对空）', stance: 'crouch', ...HEAVY,
    startup: 6, active: 5, recovery: 18,
    hitboxes: [{ x: -2, y: 110, w: 44, h: 76 }],
    hurtExtend: { x: 0, y: 96, w: 40, h: 70 },
    damage: 85, hitstun: 20, blockstun: 16, level: 'mid', specialCancel: true,
  },
  {
    id: 'c_lk', name: '蹲轻脚', stance: 'crouch', ...LIGHT,
    startup: 5, active: 3, recovery: 8,
    hitboxes: [{ x: 50, y: 0, w: 42, h: 20 }],
    hurtExtend: { x: 24, y: 0, w: 60, h: 24 },
    damage: 25, hitstun: 12, blockstun: 10, level: 'low',
    cancelInto: ['crouch.LP', 'stand.HP', 'crouch.HK'], specialCancel: true,
  },
  {
    id: 'c_hk', name: '扫堂腿', stance: 'crouch', ...HEAVY,
    startup: 9, active: 4, recovery: 22,
    hitboxes: [{ x: 46, y: 0, w: 56, h: 22 }],
    hurtExtend: { x: 20, y: 0, w: 70, h: 26 },
    damage: 90, hitstun: 0, blockstun: 14, level: 'low', knockdown: true,
  },
  {
    id: 'j_lk', name: '跳轻脚', stance: 'air', ...LIGHT,
    startup: 5, active: 10, recovery: 4,
    hitboxes: [{ x: 44, y: 4, w: 44, h: 34 }],
    damage: 50, hitstun: 15, blockstun: 11, level: 'high',
  },
  {
    id: 'j_hp', name: '跳重拳', stance: 'air', ...HEAVY,
    startup: 8, active: 5, recovery: 6,
    hitboxes: [{ x: 34, y: 36, w: 40, h: 36 }],
    damage: 85, hitstun: 18, blockstun: 14, level: 'high',
  },
  {
    id: 'j_lp', name: '跳轻拳', stance: 'air', ...LIGHT,
    startup: 4, active: 8, recovery: 4,
    hitboxes: [{ x: 28, y: 56, w: 40, h: 34 }],
    damage: 40, hitstun: 14, blockstun: 10, level: 'high',
  },
  {
    id: 'j_hk', name: '跳重脚', stance: 'air', ...HEAVY,
    startup: 9, active: 5, recovery: 6,
    hitboxes: [{ x: 40, y: 36, w: 48, h: 34 }],
    damage: 95, hitstun: 19, blockstun: 14, level: 'high',
  },

  // ---------------- 站姿专属的下重脚（data/skills.ts 里按站姿替换 crouch.HK；空手道、剑客用原来的扫堂腿）
  {
    // 忍者 · 双段扫：先一脚近的钉住，再往前蹿一步扫远的踢倒
    id: 'c_hk_ninja', name: '双段扫', stance: 'crouch', ...HEAVY,
    startup: 7, active: 12, recovery: 18,
    hitboxes: [{ x: 30, y: 0, w: 46, h: 24 }],
    boxSteps: [{ from: 12, boxes: [{ x: 56, y: 0, w: 60, h: 22 }] }],
    multi: { count: 2, gap: 6, damage: 35 },
    advance: { from: 9, to: 14, vx: 350 },
    hurtExtend: { x: 20, y: 0, w: 70, h: 24 },
    damage: 60, hitstun: 0, blockstun: 12, level: 'low', knockdown: true,
  },
  {
    // 拳击 · 下潜扫拳：压低身子往对手脚下抡一拳，距离近、出手快
    id: 'c_hk_boxing', name: '下潜扫拳', stance: 'crouch', ...HEAVY,
    startup: 7, active: 4, recovery: 17,
    hitboxes: [{ x: 26, y: 0, w: 46, h: 30 }],
    hurtExtend: { x: 16, y: 0, w: 52, h: 34 },
    damage: 80, hitstun: 0, blockstun: 12, level: 'low', knockdown: true,
  },
  {
    // 重装 · 撑地横踢：一只手撑地，整个身体横过来把腿踹出去。距离最远，收招很慢，伸出去的腿也能被打
    id: 'c_hk_heavy', name: '撑地横踢', stance: 'crouch', ...HEAVY, hitstop: 12, push: 1000,
    startup: 12, active: 5, recovery: 30,
    hitboxes: [{ x: 60, y: 6, w: 76, h: 26 }],
    hurtExtend: { x: 24, y: 0, w: 100, h: 36 },
    damage: 105, hitstun: 0, blockstun: 14, level: 'low', knockdown: true,
  },
  {
    // 铁舞 · 回旋扫腿：贴地转一圈扫出去，距离适中、收招快
    id: 'c_hk_waltz', name: '回旋扫腿', stance: 'crouch', ...HEAVY,
    startup: 8, active: 5, recovery: 15,
    hitboxes: [{ x: 36, y: 0, w: 72, h: 22 }],
    hurtExtend: { x: 20, y: 0, w: 70, h: 24 },
    damage: 80, hitstun: 0, blockstun: 12, level: 'low', knockdown: true,
    sound: { swing: 'whoosh_light' },
  },
  // ---------------- 站姿专属的普通技（data/skills.ts 里按站姿替换）
  // 动作借用已有的片段（anim），帧数据、判定框、连段关系各不相同。设计思路：
  //   拳击 —— 手快脚弱，贴身压制：拳出得最快、能互相接，重脚位置是一记踏步的后手直拳；轻脚只是把人蹬开
  //   剑客 —— 打得远、出手慢：重拳是居合斩，轻脚是滑步扫下段，轻拳接不了几下
  //   忍者 —— 最快最轻，会往前蹿：重拳带突进，没有霸体
  //   重装 —— 最慢最疼：轻攻击都偏慢，轻脚是踩脚背的下段，重脚踏下去直接踢倒，重攻击有霸体
  //   铁舞 —— 收招短、腿法花：轻脚能连点，重拳的位置是直踢，蹲重拳是把腿笔直踢过头顶的冲天踢，站重脚带滑步
  // 空手道 —— 稳重：站着的四招和蹲重拳都是默认的那套（各项居中），下重脚用后面那条腿往前扫，跳重脚是侧过身子蹬出去的飞踢
  {
    // 侧身飞踢：身子往后倒成一条线，脚刀横着蹬出去。比别人的跳重脚远、慢一帧
    id: 'j_hk_karate', name: '侧身飞踢', stance: 'air', ...HEAVY,
    startup: 10, active: 5, recovery: 6,
    hitboxes: [{ x: 42, y: 38, w: 58, h: 30 }],
    damage: 100, hitstun: 19, blockstun: 14, level: 'high',
  },
  {
    // 后腿扫：手往地上一撑、背过身转一圈，前腿折下去当轴，后面那条腿贴着地扫出去。比别人的扫堂腿远一点、慢一帧
    id: 'c_hk_karate', name: '后腿扫', stance: 'crouch', ...HEAVY,
    startup: 10, active: 4, recovery: 22,
    hitboxes: [{ x: 44, y: 0, w: 62, h: 22 }],
    hurtExtend: { x: 20, y: 0, w: 74, h: 26 },
    damage: 92, hitstun: 0, blockstun: 14, level: 'low', knockdown: true,
  },
  // 忍者的空中三招：轻拳缩着身子往正下方劈（跳过头顶也打得到，对手要换方向防）、重拳整个人斜着往下扎、重脚提膝撞（贴身、留得久）
  {
    id: 'j_lp_ninja', name: '下劈', stance: 'air', ...LIGHT,
    startup: 4, active: 9, recovery: 4,
    hitboxes: [{ x: -16, y: 12, w: 72, h: 48 }],
    damage: 36, hitstun: 14, blockstun: 10, level: 'high',
  },
  {
    id: 'j_hp_ninja', name: '斜掌', stance: 'air', ...HEAVY, hitstop: 9,
    startup: 7, active: 8, recovery: 5,
    hitboxes: [{ x: 50, y: 0, w: 62, h: 52 }],
    damage: 75, hitstun: 17, blockstun: 13, level: 'high',
  },
  {
    // 拳击站姿的跳重拳「扑爪」：照忍者斜掌的样子头朝下扎，但更朝下（判定在身前偏下、脚底以下也打得到），
    // 判定一直留到打中或落地（打中就收手）。出手比斜掌慢一帧，伤害低一点
    id: 'j_hp_boxing', name: '扑爪', stance: 'air', ...HEAVY, hitstop: 9,
    startup: 8, active: 44, recovery: 5, endOnContact: true,
    hitboxes: [{ x: 18, y: -28, w: 56, h: 62 }],
    damage: 70, hitstun: 17, blockstun: 13, level: 'high',
  },
  {
    // 飞膝：提膝撞出去。够不远，但出得快、判定留得久，位置偏高，空对空好用
    id: 'j_hk_ninja', name: '飞膝', stance: 'air', ...HEAVY, hitstop: 9,
    startup: 5, active: 12, recovery: 5,
    hitboxes: [{ x: 12, y: 62, w: 48, h: 48 }],
    damage: 80, hitstun: 19, blockstun: 14, level: 'high',
  },
  {
    // 重装的跳重脚：两条腿并拢伸直蹬出去，判定一直留到快落地
    id: 'j_hk_heavy', name: '双腿蹬', stance: 'air', hitstop: 13, push: 1000,
    startup: 10, active: 18, recovery: 4,
    hitboxes: [{ x: 34, y: 28, w: 62, h: 38 }],
    damage: 110, hitstun: 20, blockstun: 15, level: 'high',
  },
  // 铁舞的空中三招：重脚先翻一圈再双脚蹬，重拳扎下去再往上扬，轻脚踢两下
  {
    // 翻身双踢：往前翻一圈，翻到倒立的那一刻两条腿朝上蹬直——这时候就有判定了，在头顶上方；
    // 接着腿跟着身子转到正前方、再到斜下方，判定一路跟着脚走；没落地就一直朝斜下方蹬着，判定一直在。
    // 所以早按有上方和前方的压制，晚按就是斜下方的踩
    id: 'j_hk_waltz', name: '翻身双踢', stance: 'air', ...HEAVY, hitstop: 10,
    startup: 5, active: 48, recovery: 4,
    hitboxes: [{ x: -24, y: 118, w: 50, h: 62 }],
    boxSteps: [
      { from: 6, boxes: [{ x: 38, y: 40, w: 58, h: 46 }] },
      { from: 8, boxes: [{ x: 28, y: -10, w: 58, h: 54 }] },
    ],
    damage: 88, hitstun: 19, blockstun: 14, level: 'high',
    sound: { swing: 'whoosh_light' },
  },
  {
    // 回天掌：先像忍者的斜掌那样头朝下斜着扎，然后整个身子逆时针往上扬 45°，掌从斜下方扫到正前方（判定跟着走）
    id: 'j_hp_waltz', name: '回天掌', stance: 'air', ...HEAVY, hitstop: 9,
    startup: 7, active: 10, recovery: 5,
    hitboxes: [{ x: 50, y: 0, w: 62, h: 52 }],
    boxSteps: [
      { from: 10, boxes: [{ x: 60, y: 30, w: 60, h: 52 }] },
      { from: 13, boxes: [{ x: 60, y: 68, w: 60, h: 52 }] },
    ],
    damage: 82, hitstun: 18, blockstun: 14, level: 'high',
    sound: { swing: 'whoosh_light' },
  },
  {
    // 二连踢：两条腿各踢一下
    id: 'j_lk_waltz', name: '二连踢', stance: 'air', ...LIGHT,
    startup: 4, active: 9, recovery: 4,
    hitboxes: [{ x: 40, y: 8, w: 46, h: 36 }],
    multi: { count: 2, gap: 5, damage: 22 },
    damage: 30, hitstun: 15, blockstun: 11, level: 'high',
  },
  {
    id: 's_lp_boxing', name: '刺拳', stance: 'stand', hitstop: 6, push: 400, anim: 's_lp_jab',
    startup: 3, active: 2, recovery: 6,
    hitboxes: [{ x: 44, y: 104, w: 42, h: 24 }],
    hurtExtend: { x: 28, y: 106, w: 48, h: 22 },
    damage: 22, hitstun: 12, blockstun: 10, level: 'mid',
    cancelInto: ['stand.LP', 'crouch.LP', 'stand.HP', 'stand.HK', 'crouch.HK'], specialCancel: true,
  },
  {
    // 摆拳：比别人的重拳快两帧、近一截，打中能接后手直拳（重脚位置）
    id: 's_hp_boxing', name: '摆拳', stance: 'stand', ...HEAVY, anim: 's_hp_hook',
    startup: 6, active: 3, recovery: 14,
    hitboxes: [{ x: 40, y: 98, w: 48, h: 28 }],
    hurtExtend: { x: 26, y: 98, w: 52, h: 28 },
    damage: 78, hitstun: 21, blockstun: 17, level: 'mid', cancelInto: ['stand.HK'], specialCancel: true,
  },
  {
    // 前蹬：伤害很低，把人蹬开一大截，接不了别的
    id: 's_lk_boxing', name: '前蹬', stance: 'stand', hitstop: 7, push: 1000, anim: 's_lk_push',
    startup: 6, active: 3, recovery: 13,
    hitboxes: [{ x: 44, y: 44, w: 50, h: 28 }],
    hurtExtend: { x: 20, y: 44, w: 58, h: 30 },
    damage: 25, hitstun: 13, blockstun: 12, level: 'mid',
  },
  {
    // 后手直拳：拳击手的重脚位置是拳。踏一步打出去，有霸体，能接必杀技
    id: 's_hk_boxing', name: '后手直拳', stance: 'stand', ...HEAVY, push: 900, anim: 's_hp',
    startup: 10, active: 3, recovery: 18,
    advance: { from: 3, to: 10, vx: 500 },
    hitboxes: [{ x: 50, y: 98, w: 54, h: 28 }],
    hurtExtend: { x: 30, y: 98, w: 60, h: 28 },
    damage: 105, hitstun: 23, blockstun: 18, level: 'mid', specialCancel: true, armor: true,
  },
  {
    id: 'c_hp_boxing', name: '上勾拳', stance: 'crouch', ...HEAVY, anim: 'c_hp_upper',
    startup: 5, active: 4, recovery: 17,
    hitboxes: [{ x: 4, y: 104, w: 44, h: 72 }],
    hurtExtend: { x: 4, y: 96, w: 40, h: 66 },
    damage: 80, hitstun: 20, blockstun: 15, level: 'mid', specialCancel: true,
  },
  {
    // 柄刺：比别人的轻拳远、慢一帧，只接得上重拳和下重脚（不能轻拳连点）
    id: 's_lp_sword', name: '柄刺', stance: 'stand', ...LIGHT, anim: 's_lp_thrust',
    startup: 5, active: 3, recovery: 9,
    hitboxes: [{ x: 46, y: 102, w: 52, h: 24 }],
    hurtExtend: { x: 28, y: 104, w: 56, h: 22 },
    damage: 34, hitstun: 14, blockstun: 11, level: 'mid',
    cancelInto: ['stand.HP', 'crouch.HK'], specialCancel: true,
  },
  {
    // 居合斩：最远的重拳，出手和收招都慢，没有霸体
    id: 's_hp_sword', name: '居合斩', stance: 'stand', ...HEAVY, anim: 's_hp_draw',
    startup: 10, active: 4, recovery: 19,
    hitboxes: [{ x: 54, y: 92, w: 62, h: 34 }],
    hurtExtend: { x: 30, y: 94, w: 68, h: 30 },
    damage: 100, hitstun: 23, blockstun: 19, level: 'mid', specialCancel: true,
    // 剑客低架背上总有一把剑（没穿剑就是没有属性的无名剑），居合斩真的把它拔出来；只是外观，伤害、距离不变。
    // 不写 weapon：背着利刃时「大剑」的修正会再加上剑长（weapon 是累加的）
    wield: true, sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 滑步扫：滑进去扫小腿，下段
    id: 's_lk_sword', name: '滑步扫', stance: 'stand', ...LIGHT, anim: 's_lk_slide',
    startup: 6, active: 3, recovery: 12,
    advance: { from: 2, to: 6, vx: 500 },
    hitboxes: [{ x: 42, y: 0, w: 54, h: 28 }],
    hurtExtend: { x: 18, y: 0, w: 60, h: 32 },
    damage: 30, hitstun: 14, blockstun: 11, level: 'low',
    cancelInto: ['stand.HP'], specialCancel: true,
  },
  {
    id: 's_hk_sword', name: '踏步横踢', stance: 'stand', ...HEAVY, push: 1000, anim: 's_hk',
    startup: 12, active: 4, recovery: 20,
    hitboxes: [{ x: 48, y: 96, w: 58, h: 44 }],
    hurtExtend: { x: 18, y: 84, w: 66, h: 56 },
    damage: 105, hitstun: 23, blockstun: 18, level: 'mid',
  },
  {
    id: 's_lp_ninja', name: '手刀', stance: 'stand', hitstop: 6, push: 450, anim: 's_lp_chop',
    startup: 3, active: 3, recovery: 6,
    hitboxes: [{ x: 42, y: 104, w: 36, h: 26 }],
    hurtExtend: { x: 28, y: 106, w: 44, h: 22 },
    damage: 24, hitstun: 12, blockstun: 10, level: 'mid',
    cancelInto: ['stand.LP', 'crouch.LP', 'stand.HP', 'stand.HK', 'crouch.HK'], specialCancel: true,
  },
  {
    // 突掌：往前蹿一步打出去，快、轻，没有霸体
    id: 's_hp_ninja', name: '突掌', stance: 'stand', ...HEAVY, hitstop: 9, anim: 's_hp_palm',
    startup: 7, active: 3, recovery: 13,
    advance: { from: 2, to: 7, vx: 600 },
    hitboxes: [{ x: 48, y: 96, w: 44, h: 28 }],
    hurtExtend: { x: 28, y: 96, w: 54, h: 28 },
    damage: 68, hitstun: 20, blockstun: 15, level: 'mid', specialCancel: true,
  },
  {
    id: 's_lk_ninja', name: '旋踢', stance: 'stand', ...LIGHT, anim: 's_lk_spin',
    startup: 4, active: 3, recovery: 9,
    hitboxes: [{ x: 44, y: 40, w: 50, h: 28 }],
    hurtExtend: { x: 20, y: 40, w: 58, h: 30 },
    damage: 30, hitstun: 14, blockstun: 11, level: 'mid',
    cancelInto: ['stand.HP', 'stand.HK', 'crouch.HK'], specialCancel: true,
  },
  {
    id: 's_hk_ninja', name: '回旋踢', stance: 'stand', ...HEAVY, hitstop: 9, anim: 's_hk_whirl',
    startup: 8, active: 4, recovery: 14,
    hitboxes: [{ x: 42, y: 108, w: 46, h: 44 }],
    hurtExtend: { x: 16, y: 84, w: 56, h: 56 },
    damage: 80, hitstun: 20, blockstun: 15, level: 'mid',
  },
  {
    // 锤击：轻拳里最慢最疼的，只接得上重拳
    id: 's_lp_heavy', name: '锤击', stance: 'stand', hitstop: 8, push: 700, anim: 's_lp_hammer',
    startup: 6, active: 3, recovery: 10,
    hitboxes: [{ x: 40, y: 100, w: 42, h: 32 }],
    hurtExtend: { x: 26, y: 100, w: 46, h: 28 },
    damage: 45, hitstun: 15, blockstun: 12, level: 'mid',
    cancelInto: ['stand.HP'], specialCancel: true,
  },
  {
    id: 's_hp_heavy', name: '重炮拳', stance: 'stand', hitstop: 13, push: 1100, anim: 's_hp',
    startup: 11, active: 4, recovery: 20,
    hitboxes: [{ x: 52, y: 94, w: 50, h: 32 }],
    hurtExtend: { x: 30, y: 94, w: 62, h: 30 },
    damage: 118, hitstun: 24, blockstun: 20, level: 'mid', specialCancel: true, armor: true,
  },
  {
    // 踩踏：踩脚背，下段，够不远
    id: 's_lk_heavy', name: '踩踏', stance: 'stand', hitstop: 8, push: 500, anim: 's_lk_stamp',
    startup: 7, active: 3, recovery: 12,
    hitboxes: [{ x: 34, y: 0, w: 44, h: 30 }],
    hurtExtend: { x: 14, y: 0, w: 54, h: 34 },
    damage: 48, hitstun: 15, blockstun: 12, level: 'low',
    cancelInto: ['stand.HP'], specialCancel: true,
  },
  {
    // 震地踏：出手最慢的普通技，有霸体，打中直接踢倒
    id: 's_hk_heavy', name: '震地踏', stance: 'stand', hitstop: 13, push: 1000, anim: 's_hk_stomp',
    startup: 14, active: 4, recovery: 22,
    hitboxes: [{ x: 40, y: 100, w: 50, h: 56 }],
    hurtExtend: { x: 16, y: 84, w: 58, h: 60 },
    damage: 125, hitstun: 0, blockstun: 20, level: 'mid', knockdown: true, armor: true,
  },
  // ---------------- 机甲站姿（巨像 MK-Ⅸ）：普通技全都又慢又重，够得远；跳不起来，所以没有空中的招。
  // 巨像全程霸体（被动「装甲机体」）、接不上连段，所以普通技不靠连：打中就把人打飞、伤害大，被防住收招很长（对手能反打一下再跑）
  {
    // 直拳：机甲最快的普通技，用来拦人，但抬手看得清，打中把人打得飘起来
    id: 'mk_s_lp', name: '直拳', stance: 'stand', hitstop: 9, push: 900, anim: 's_lp_jab',
    startup: 28, active: 3, recovery: 20,
    hitboxes: [{ x: 30, y: 54, w: 40, h: 30 }],
    hurtExtend: { x: 18, y: 56, w: 44, h: 24 },
    damage: 110, hitstun: 0, blockstun: 14, level: 'mid', launch: true, launchVy: 900, launchVx: 500,
    sound: { swing: 'whoosh_heavy' },
  },
  {
    // 铁拳：整条胳膊往前轰出去，够得远，打中把人轰上天
    id: 'mk_s_hp', name: '铁拳', stance: 'stand', ...HEAVY, hitstop: 14, push: 1400, anim: 's_hp',
    startup: 40, active: 4, recovery: 30,
    hitboxes: [{ x: 34, y: 44, w: 50, h: 38 }],
    hurtExtend: { x: 18, y: 48, w: 56, h: 30 },
    damage: 240, hitstun: 0, blockstun: 19, level: 'mid', launch: true, launchVy: 1500, launchVx: 400,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 前蹬：一脚把贴身的人蹬飞出去
    id: 'mk_s_lk', name: '前蹬', stance: 'stand', hitstop: 9, push: 1300, anim: 's_lk_push',
    startup: 30, active: 3, recovery: 22,
    hitboxes: [{ x: 32, y: 22, w: 46, h: 26 }],
    hurtExtend: { x: 14, y: 22, w: 52, h: 26 },
    damage: 130, hitstun: 0, blockstun: 14, level: 'mid', launch: true, launchVy: 700, launchVx: 1100,
  },
  {
    // 踩地震：一脚跺下去，脚前一片震起来，下段、击倒
    id: 'mk_s_hk', name: '踩地震', stance: 'stand', ...HEAVY, hitstop: 13, push: 900, anim: 's_lk_stamp',
    startup: 44, active: 6, recovery: 32,
    hitboxes: [{ x: 20, y: 0, w: 62, h: 22 }],
    hurtExtend: { x: 10, y: 0, w: 52, h: 26 },
    damage: 220, hitstun: 0, blockstun: 21, level: 'low', knockdown: true, sound: { hit: 'hit_heavy' },
  },
  {
    // 装甲反冲（防反）：防住的硬直里全身喷气，用肩膀把人轰开。专治贴着它压防御
    id: 'mk_repel', name: '装甲反冲', stance: 'stand', ...HEAVY, special: true, hitstop: 12, anim: 'cmd_shoulder',
    command: { dir: 6, button: 'HP' }, guardCancel: 500, guardLevels: ['high', 'mid'],
    startup: 24, active: 4, recovery: 30,
    advance: { from: 14, to: 27, vx: 500 },
    hitboxes: [{ x: 20, y: 28, w: 58, h: 52 }],
    hurtExtend: { x: 8, y: 28, w: 48, h: 52 },
    damage: 200, hitstun: 0, blockstun: 14, level: 'mid', knockdown: true, push: 2000,
    sound: { swing: 'jump_jet', hit: 'hit_heavy' },
  },
  // ---------------- 机甲的周期招式（MoveData.cycle）：不用按键，到点自己出。每一招绑在一个部位上，那个部位打坏就没了
  {
    // 腿部喷火：小腿的喷口往地上喷，火浪贴着地往前后两边走半个屏幕。下段：跳过去，或者蹲着防
    id: 'mk_flame', name: '腿部喷火', stance: 'stand', ...HEAVY, anim: 'sp_fireball',
    cycle: { period: 480, first: 240 },
    startup: 30, active: 1, recovery: 24,
    hitboxes: [],
    projectile: { frame: 29, x: 24, y: 0, w: 44, h: 28, vx: 900, life: 50, look: 'flame', both: true, always: true, unstoppable: true },
    damage: 80, hitstun: 0, blockstun: 14, level: 'low', knockdown: true,
    sound: { projectile: 'projectile', hit: 'hit_fire' },
  },
  {
    // 喷气冲拳：手肘的喷口一喷，往前冲出约 300 像素一拳打过去。被防住收招很长，可以反击
    id: 'mk_jet', name: '喷气冲拳', stance: 'stand', ...HEAVY, push: 1400, anim: 'cmd_shoulder', faceFoe: true,
    cycle: { period: 360, first: 120 },
    startup: 36, active: 12, recovery: 34,
    advance: { from: 24, to: 47, vx: 1300 },
    hitboxes: [{ x: 22, y: 28, w: 46, h: 54 }],
    hurtExtend: { x: 8, y: 28, w: 46, h: 54 },
    damage: 150, hitstun: 0, blockstun: 16, level: 'mid', knockdown: true, endOnContact: true,
    sound: { swing: 'jump_jet', hit: 'hit_heavy' },
  },
  {
    // 背部导弹：导弹舱往天上打六枚，落在对手周围；落点先亮红圈，一秒左右才砸下来
    id: 'mk_missiles', name: '背部导弹', stance: 'stand', ...LIGHT, hitstop: 8, anim: 'sp_shoulder_cannon',
    cycle: { period: 720, first: 420 },
    startup: 24, active: 1, recovery: 20,
    hitboxes: [],
    projectile: {
      frame: 23, x: 0, y: 0, w: 26, h: 30, vx: 0, vy: -900, life: 120, look: 'missile', free: true, always: true, unstoppable: true,
      rain: { count: 6, spread: 70, height: 560, step: 45 },
    },
    damage: 40, hitstun: 18, blockstun: 12, level: 'mid',
    sound: { projectile: 'projectile', hit: 'hit_fire' },
  },
  {
    // 力场护盾：胸口的核心张开一层护盾，4 秒；能挨 6 下（重击算 2 下），打碎了机甲被震得站不稳
    id: 'mk_shield', name: '力场护盾', stance: 'stand', ...LIGHT, anim: 'sp_parry',
    cycle: { period: 900, first: 60 },
    startup: 12, active: 1, recovery: 14,
    hitboxes: [],
    shield: { frame: 11, life: 240, hits: 6, breakStun: 50 },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
  },
  {
    // 超载：推进器超载 5 秒，移动速度 +40%（按更轻的重量重算），追着打带跑的对手
    id: 'mk_overdrive', name: '超载', stance: 'stand', ...LIGHT, anim: 'sp_parry',
    cycle: { period: 600, first: 600 },
    startup: 10, active: 1, recovery: 12,
    hitboxes: [],
    overload: { frame: 9, life: 300, pct: 8 },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
  },
  {
    // 火箭飞拳：拳头脱手飞出去约 400 像素再飞回来，去和回各有一次判定；回来那一下把人往机甲这边带。能防；手被打坏就没了
    id: 'mk_rocket', name: '火箭飞拳', stance: 'stand', ...HEAVY, hitstop: 10, push: 700, anim: 's_hp', faceFoe: true,
    cycle: { period: 540, first: 300 },
    startup: 34, active: 1, recovery: 40,
    hitboxes: [],
    projectile: { frame: 33, x: 40, y: 56, w: 46, h: 34, vx: 1100, life: 80, look: 'fist', back: 34, always: true, unstoppable: true },
    damage: 90, hitstun: 22, blockstun: 16, level: 'mid',
    sound: { swing: 'jump_jet', projectile: 'projectile', hit: 'hit_heavy' },
  },
  {
    // 磁力牵引：靴底的电磁铁开 2 秒，一直把对手往身边拉（每帧 2.4 像素，比走路慢一点、比跑慢得多）。专治一直躲在远处的；脚被打坏就没了
    id: 'mk_magnet', name: '磁力牵引', stance: 'stand', ...LIGHT, anim: 'sp_parry',
    cycle: { period: 840, first: 480 },
    startup: 20, active: 1, recovery: 16,
    hitboxes: [],
    magnet: { frame: 19, life: 120, vx: 240 },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
  },
  {
    // 浮游炮：背上的舱放出一架无人机，停在头顶前面 5 秒，朝对手点射 4 发（每发都瞄当时的位置，一直走就打不中）
    id: 'mk_drone', name: '浮游炮', stance: 'stand', ...LIGHT, anim: 'sp_shoulder_cannon',
    cycle: { period: 960, first: 420 },
    startup: 26, active: 1, recovery: 20,
    hitboxes: [],
    projectile: { frame: 25, x: 30, y: 150, w: 30, h: 18, vx: 0, life: 300, look: 'drone', always: true, drone: { first: 50, gap: 60, shots: 4, shot: 'fx_drone_shot' } },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
    sound: { projectile: 'projectile' },
  },
  {
    id: 'fx_drone_shot', name: '浮游炮点射', stance: 'stand', ...LIGHT, hitstop: 6, push: 300,
    startup: 1, active: 1, recovery: 1,
    hitboxes: [],
    projectile: { frame: 0, x: 0, y: 0, w: 22, h: 14, vx: 1000, life: 90, look: 'bolt', free: true },
    damage: 45, hitstun: 16, blockstun: 10, level: 'mid',
    sound: { hit: 'hit_fire' },
  },
  {
    // 电磁脉冲：胸口的核心蓄 1 秒（脚下一个往里收的警示圈），然后身体四周炸开一圈，前后都打得到、打飞。离开圈就没事
    id: 'mk_emp', name: '电磁脉冲', stance: 'stand', ...HEAVY, hitstop: 14, push: 1600, anim: 'sp_parry',
    cycle: { period: 660, first: 360 },
    startup: 60, active: 4, recovery: 40,
    hitboxes: [{ x: -90, y: 0, w: 180, h: 110 }],
    damage: 180, hitstun: 0, blockstun: 18, level: 'mid', launch: true, launchVy: 1400, launchVx: 900, pulse: true,
    sound: { hit: 'hit_fire' },
  },
  {
    // 全屏肩炮：肩炮蓄力 1.5 秒（炮口聚光 + 红色瞄准线），从炮口打出一道又粗又高的激光横穿全屏：站着、跳起来都躲不开，只有蹲下从底下躲。
    // 防不住；打完散热 3 秒：挨打伤害 ×1.5、能被投
    id: 'mk_laser_hi', name: '全屏肩炮', stance: 'stand', ...HEAVY, hitstop: 3, push: 0, anim: 'sp_shoulder_cannon', faceFoe: true,
    cycle: { period: 1500, first: 900 },
    startup: 90, active: 30, recovery: 180,
    hitboxes: [{ x: 30, y: 82, w: 1000, h: 110 }],
    multi: { count: 10, gap: 3, damage: 16, hitstop: 2 },
    damage: 56, hitstun: 0, blockstun: 0, level: 'mid', knockdown: true, unblockable: true, beam: true,
    vent: { frames: [120, 299], pct: 150 },
    sound: { hit: 'hit_fire' },
  },
  // ---- 枪斗术的普通技：枪收着，手脚都是近身的体术。比空手道短、快、轻，没有霸体；远处全靠枪技 ----
  {
    // 拍击：前手往外一拍，快、短
    id: 's_lp_gunner', name: '拍击', stance: 'stand', ...LIGHT, anim: 's_lp',
    startup: 4, active: 3, recovery: 6,
    hitboxes: [{ x: 42, y: 104, w: 34, h: 26 }],
    hurtExtend: { x: 28, y: 106, w: 42, h: 22 },
    damage: 26, hitstun: 13, blockstun: 10, level: 'mid',
    cancelInto: ['stand.LP', 'crouch.LP', 'stand.HP', 'stand.HK'], specialCancel: true,
  },
  {
    // 肘击：贴身的一肘，比站重拳快、近、轻，能接枪技
    id: 's_hp_gunner', name: '肘击', stance: 'stand', ...HEAVY, hitstop: 9, anim: 's_hp',
    startup: 7, active: 3, recovery: 14,
    hitboxes: [{ x: 50, y: 96, w: 42, h: 28 }],
    hurtExtend: { x: 30, y: 96, w: 50, h: 28 },
    damage: 74, hitstun: 20, blockstun: 16, level: 'mid', specialCancel: true,
  },
  {
    // 截腿：踢小腿，只接得上肘击
    id: 's_lk_gunner', name: '截腿', stance: 'stand', ...LIGHT, anim: 's_lk',
    startup: 5, active: 3, recovery: 9,
    hitboxes: [{ x: 46, y: 36, w: 46, h: 28 }],
    hurtExtend: { x: 20, y: 38, w: 56, h: 30 },
    damage: 30, hitstun: 14, blockstun: 11, level: 'mid',
    cancelInto: ['stand.HP'], specialCancel: true,
  },
  {
    // 蹬开：一脚把人蹬远，伤害低、推得远，给自己腾出开枪的距离
    id: 's_hk_gunner', name: '蹬开', stance: 'stand', ...HEAVY, hitstop: 9, push: 1150, anim: 's_hk',
    startup: 10, active: 3, recovery: 18,
    hitboxes: [{ x: 44, y: 112, w: 42, h: 44 }],
    hurtExtend: { x: 16, y: 84, w: 54, h: 56 },
    damage: 78, hitstun: 20, blockstun: 16, level: 'mid',
  },
  {
    // 低扫：比扫堂腿短一点、轻一点
    id: 'c_hk_gunner', name: '低扫', stance: 'crouch', ...HEAVY, anim: 'c_hk',
    startup: 9, active: 4, recovery: 22,
    hitboxes: [{ x: 46, y: 0, w: 50, h: 22 }],
    hurtExtend: { x: 20, y: 0, w: 64, h: 26 },
    damage: 80, hitstun: 0, blockstun: 14, level: 'low', knockdown: true,
  },
  // ---- 枪斗术（gunner 站姿）：枪平时收在大腿枪套里，放这几招才拔出来，一把枪变三种形态 ----
  {
    // 连射：拔枪单手平举三连发。子弹快、每发伤害低，中远距离压制；收招长，被跳过来就挨打
    id: 'sp_gun_burst', name: '连射', stance: 'stand', ...LIGHT, special: true, wield: true,
    motion: { input: '236', button: 'P', window: 12 },
    startup: 12, active: 1, recovery: 30,
    hitboxes: [],
    projectile: { frame: 11, x: 86, y: 104, w: 24, h: 10, vx: 1500, life: 50, look: 'bullet', volley: { count: 3, gap: 6, damage: 22, hitstun: 12 } },
    damage: 26, hitstun: 16, blockstun: 10, level: 'mid', hitstop: 5,
    sound: { projectile: 'projectile' },
  },
  {
    // 重狙：单膝蹲下、枪展开成长狙。不蓄力直接放 = 枪口斜向上约 40 度，打跳起来的人（对空，防得住），站着的人离远一点就从头顶飞过去。
    // 按住拳键蓄力：枪口一点点往下压、伤害一点点涨，蓄满（36 帧）放平，这一发防不住（破防），跳起来能躲。开火后被后坐力推着往后滑一段
    id: 'sp_gun_snipe', name: '重狙', stance: 'stand', ...HEAVY, special: true, wield: true, wieldForm: 'rifle',
    motion: { input: '214', button: 'P', window: 12 },
    startup: 14, active: 1, recovery: 34,
    hitboxes: [],
    projectile: { frame: 13, x: SNIPE_UP.x, y: SNIPE_UP.y, w: 30, h: 12, vx: 1900, vy: 1500, life: 40, look: 'slug', pierce: true },
    charge: { at: 11, full: 36, damage: 50, aim: { vy: 0, x: SNIPE_FLAT.x, y: SNIPE_FLAT.y } },
    advance: { from: 14, to: 28, vx: -600 }, noAuto: true,
    damage: 70, hitstun: 0, blockstun: 16, level: 'mid', hitstop: 12, knockdown: true,
    sound: { projectile: 'projectile' },
  },
  {
    // 甩弹匣：退出弹匣朝身前的地上甩出去（抛物线，落在两个身位外）。打中就炸、击倒；没打中，落地变成一颗地雷（fx_gun_mine）。
    // 出手快（第 6 帧脱手），之后要掏新弹匣装弹，收招很长：被防、甩空了近身都要挨打。连射打中后的追击见 fu_gun_mag
    id: 'sp_gun_mag', name: '甩弹匣', stance: 'stand', ...HEAVY, special: true, wield: true,
    motion: { input: '214', button: 'K', window: 12 },
    ...GUN_MAG,
  },
  {
    // 甩弹匣（追击）：连射第三发出手后按脚接出来，近距离三发打中正好接上、把人炸倒
    id: 'fu_gun_mag', name: '甩弹匣', stance: 'stand', ...HEAVY, special: true, wield: true, anim: 'sp_gun_mag',
    followUp: { after: ['sp_gun_burst'], button: 'K', window: [24, 38] },
    ...GUN_MAG,
  },
  {
    // 弹匣地雷（不是能出的招，甩弹匣落地没打中时留下的，见 projectile.lands）：五秒内踩上去就炸、打飞，下段。同一时间只有一颗
    id: 'fx_gun_mine', name: '弹匣地雷', stance: 'stand', ...HEAVY,
    startup: 1, active: 1, recovery: 1,
    hitboxes: [],
    projectile: { frame: 0, x: 0, y: 0, w: 44, h: 36, vx: 0, life: 300, trap: true, arm: 16, look: 'mine' },
    damage: 60, hitstun: 0, blockstun: 14, level: 'low', launch: true, launchVy: 1100, launchVx: 200,
    sound: { hit: 'hit_fire' },
  },
  {
    // 跳跃连射：空中身体前屈，越过膝盖斜向下扫三发，落地就没了。跳得够高才放得出来
    id: 'sp_gun_air', name: '跳跃连射', stance: 'air', ...LIGHT, special: true, wield: true,
    motion: { input: '236', button: 'P', window: 12 },
    startup: 8, active: 1, recovery: 20,
    hitboxes: [],
    projectile: { frame: 7, x: 56, y: 44, w: 22, h: 10, vx: 1300, vy: -1100, life: 50, look: 'bullet', volley: { count: 3, gap: 5, damage: 20, hitstun: 12 } },
    minHeight: 60,
    damage: 24, hitstun: 15, blockstun: 9, level: 'mid', hitstop: 5,
    sound: { projectile: 'projectile' },
  },
  {
    // 聚能激光炮（1 格能量）：枪变成炮，蓄力后一道光束横穿全屏打八下。防得住；打完散热，那段时间挨打伤害 ×1.3
    // 7×22 + 66 = 220
    id: 'su_gun_laser', name: '聚能激光炮', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 14, push: 600, wield: true, wieldForm: 'cannon',
    motion: { input: '236236', button: 'P', window: 28 },
    startup: 26, active: 24, recovery: 50,
    invuln: [0, 6],
    hitboxes: [{ x: 126, y: 84, w: 1300, h: 30 }],
    multi: { count: 8, gap: 3, damage: 22, hitstop: 2 },
    advance: { from: 26, to: 50, vx: -150 },
    damage: 66, hitstun: 0, blockstun: 20, level: 'mid', knockdown: true, beam: 'cyan',
    vent: { frames: [50, 98], pct: 130 },
    sound: { hit: 'hit_fire' },
  },
  {
    id: 's_lp_waltz', name: '探掌', stance: 'stand', ...LIGHT, anim: 's_lp_palm',
    startup: 4, active: 3, recovery: 6,
    hitboxes: [{ x: 46, y: 102, w: 42, h: 26 }],
    hurtExtend: { x: 28, y: 104, w: 48, h: 22 },
    damage: 26, hitstun: 13, blockstun: 10, level: 'mid',
    cancelInto: ['stand.LP', 'crouch.LP', 'stand.HP', 'stand.HK', 'crouch.HK'], specialCancel: true,
  },
  {
    // 直踢：提膝、把脚平着蹬出去。比别人的重拳远，收招短，能接重脚，没有霸体
    id: 's_hp_waltz', name: '直踢', stance: 'stand', ...HEAVY, hitstop: 9,
    startup: 8, active: 4, recovery: 13,
    hitboxes: [{ x: 48, y: 88, w: 58, h: 30 }],
    hurtExtend: { x: 20, y: 84, w: 70, h: 32 },
    damage: 80, hitstun: 21, blockstun: 16, level: 'mid', cancelInto: ['stand.HK'], specialCancel: true,
  },
  {
    // 冲天踢：从蹲姿起身，一条腿笔直踢过头顶（一字马），对空，出手快、收招短
    id: 'c_hp_waltz', name: '冲天踢', stance: 'crouch', ...HEAVY, hitstop: 9,
    startup: 6, active: 5, recovery: 16,
    hitboxes: [{ x: -2, y: 112, w: 42, h: 80 }],
    hurtExtend: { x: 0, y: 96, w: 40, h: 80 },
    damage: 82, hitstun: 20, blockstun: 15, level: 'mid', specialCancel: true,
  },
  {
    // 弹踢：能自己连点
    id: 's_lk_waltz', name: '弹踢', stance: 'stand', ...LIGHT, anim: 's_lk_flick',
    startup: 4, active: 2, recovery: 8,
    hitboxes: [{ x: 46, y: 40, w: 50, h: 26 }],
    hurtExtend: { x: 20, y: 40, w: 58, h: 28 },
    damage: 28, hitstun: 14, blockstun: 11, level: 'mid',
    cancelInto: ['stand.LK', 'stand.HP', 'stand.HK', 'crouch.HK'], specialCancel: true,
  },
  {
    // 滑步踢：边滑边踢，收招短，没有霸体
    id: 's_hk_waltz', name: '滑步踢', stance: 'stand', ...HEAVY, hitstop: 9, anim: 's_hk_glide',
    startup: 9, active: 4, recovery: 15,
    advance: { from: 3, to: 9, vx: 600 },
    hitboxes: [{ x: 44, y: 108, w: 48, h: 44 }],
    hurtExtend: { x: 16, y: 84, w: 56, h: 56 },
    damage: 85, hitstun: 21, blockstun: 16, level: 'mid',
  },
  // ---------------- 太极（BOSS 大师马的站姿）：借力打力——出手不算快，但推得远、打中有利，重拳把人整个按出去
  {
    // 单鞭探掌：前手画个小圈再立掌推出去，比别人的轻拳略慢、推得开
    id: 's_lp_taichi', name: '探掌', stance: 'stand', hitstop: 7, push: 650,
    startup: 5, active: 3, recovery: 8,
    hitboxes: [{ x: 46, y: 100, w: 44, h: 26 }],
    hurtExtend: { x: 28, y: 102, w: 50, h: 22 },
    damage: 32, hitstun: 15, blockstun: 12, level: 'mid',
    cancelInto: ['stand.LP', 'stand.HP', 'crouch.HK'], specialCancel: true,
  },
  {
    // 双按掌（揽雀尾·按）：坐身蓄劲，双掌往前一按、跟上半步，把人整个推出去
    id: 's_hp_taichi', name: '双按掌', stance: 'stand', hitstop: 12, push: 1300,
    startup: 10, active: 4, recovery: 16,
    advance: { from: 5, to: 10, vx: 400 },
    hitboxes: [{ x: 46, y: 86, w: 50, h: 40 }],
    hurtExtend: { x: 26, y: 88, w: 56, h: 34 },
    damage: 100, hitstun: 23, blockstun: 19, level: 'mid', specialCancel: true,
  },
  {
    // 金鸡独立：提膝顶出去，判定贴身、出得快，能接重拳重脚
    id: 's_lk_taichi', name: '金鸡独立', stance: 'stand', ...LIGHT,
    startup: 5, active: 3, recovery: 11,
    hitboxes: [{ x: 24, y: 70, w: 40, h: 40 }],
    hurtExtend: { x: 14, y: 70, w: 40, h: 36 },
    damage: 40, hitstun: 16, blockstun: 13, level: 'mid',
    cancelInto: ['stand.HP', 'stand.HK', 'crouch.HK'], specialCancel: true,
  },
  {
    // 分脚（白鹤亮翅）：双手十字交叉再向两边分开，同时前脚往前蹬出去，把人踢开一大截
    id: 's_hk_taichi', name: '白鹤分脚', stance: 'stand', ...HEAVY, push: 1100,
    startup: 11, active: 4, recovery: 18,
    hitboxes: [{ x: 48, y: 84, w: 52, h: 38 }],
    hurtExtend: { x: 18, y: 80, w: 64, h: 40 },
    damage: 105, hitstun: 23, blockstun: 18, level: 'mid', specialCancel: true,
  },
  {
    // 仆步下势：一条腿蹲到底，另一条腿贴着地面铲出去，双手一前一后展开。距离远，下段击倒，收招慢
    id: 'c_hk_taichi', name: '仆步下势', stance: 'crouch', ...HEAVY,
    startup: 10, active: 4, recovery: 21,
    hitboxes: [{ x: 40, y: 0, w: 68, h: 22 }],
    hurtExtend: { x: 20, y: 0, w: 76, h: 26 },
    damage: 92, hitstun: 0, blockstun: 13, level: 'low', knockdown: true,
  },
  {
    // 托天掌：从蹲姿站起来提膝独立，近侧的手翻掌托过头顶、远侧的手立掌平推到胸前。
    // 两个判定：头顶上方一个（对空），身前一个（打站着的人）
    id: 'c_hp_taichi', name: '托天掌', stance: 'crouch', ...HEAVY, push: 900,
    startup: 7, active: 5, recovery: 18,
    hitboxes: [{ x: -4, y: 150, w: 48, h: 58 }, { x: 26, y: 112, w: 50, h: 40 }],
    hurtExtend: { x: 14, y: 110, w: 46, h: 40 },
    damage: 88, hitstun: 21, blockstun: 16, level: 'mid', specialCancel: true,
  },
  {
    // 腾空蹬脚：照骨头踢的样子——身子往后倒，远侧那条腿笔直朝前上方蹬出去，近侧的腿收在身下，双臂张开。
    // 判定偏高、留得久，空对空好用，压站着的对手要早按
    id: 'j_hk_taichi', name: '腾空蹬脚', stance: 'air', ...HEAVY,
    startup: 9, active: 8, recovery: 6,
    hitboxes: [{ x: 30, y: 50, w: 58, h: 44 }],
    damage: 98, hitstun: 19, blockstun: 14, level: 'high', sound: { swing: 'whoosh_heavy' },
  },
  // ---------------- 剑技（data/skills.ts 的 sword_* 规则：背着剑、够轻、力敏够高，依次换掉蹲重拳、跳重拳、蹲轻拳）
  // 都是把背上的剑拔到手里（wield），weapon = 剑长，weaponDir = 砍到位时剑指的方向；声音是刀刃声
  {
    // 下砍：剑从头顶砍下来，砍到位时剑尖略朝下指着身前。比蹲重拳远得多、疼，但慢，而且不再对空
    id: 'c_hp_sword', name: '下砍', stance: 'crouch', ...HEAVY, hitstop: 12, push: 900,
    startup: 9, active: 4, recovery: 21,
    hitboxes: [{ x: 56, y: 14, w: 84, h: 62 }],
    hurtExtend: { x: 26, y: 24, w: 70, h: 50 },
    damage: 100, hitstun: 22, blockstun: 18, level: 'mid', specialCancel: true,
    wield: true, weapon: 66, weaponDir: 20, sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 空中下劈：剑朝斜下方劈出去，判定在身前斜下方一大片
    id: 'j_hp_sword', name: '空中下劈', stance: 'air', ...HEAVY,
    startup: 8, active: 6, recovery: 6,
    hitboxes: [{ x: 30, y: -24, w: 70, h: 70 }],
    damage: 95, hitstun: 19, blockstun: 14, level: 'high',
    wield: true, weapon: 66, weaponDir: 55, sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 下扫：贴着地面横扫的一剑，下段。比低爪撩还远，出手慢两帧，只接得上重拳和下重脚
    id: 'c_lp_sword', name: '下扫', stance: 'crouch', ...LIGHT,
    startup: 6, active: 3, recovery: 10,
    hitboxes: [{ x: 50, y: 0, w: 84, h: 36 }],
    hurtExtend: { x: 24, y: 0, w: 62, h: 34 },
    damage: 38, hitstun: 13, blockstun: 11, level: 'low',
    cancelInto: ['stand.HP', 'crouch.HK'], specialCancel: true,
    wield: true, weapon: 60, weaponDir: 8, sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 剑客低架的跳轻拳「推掌」：手掌朝前平推出去，判定一直留着（空对空、压起跳），伤害低
    id: 'j_lp_sword', name: '推掌', stance: 'air', ...LIGHT,
    startup: 4, active: 14, recovery: 4,
    hitboxes: [{ x: 56, y: 70, w: 48, h: 34 }],
    damage: 34, hitstun: 14, blockstun: 10, level: 'high',
  },
  {
    // 誓言觉醒期间的站轻拳「高速剑」：拔剑直刺，比柄刺远一大截、和刺拳一样快，能连点
    id: 's_lp_swift', name: '高速剑', stance: 'stand', ...LIGHT, anim: 's_lp_thrust',
    startup: 4, active: 3, recovery: 6,
    hitboxes: [{ x: 46, y: 102, w: 74, h: 24 }],
    hurtExtend: { x: 28, y: 104, w: 60, h: 22 },
    damage: 32, hitstun: 14, blockstun: 11, level: 'mid',
    cancelInto: ['stand.LP', 'crouch.LP', 'stand.HP', 'crouch.HK'], specialCancel: true,
    wield: true, weapon: 60, sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  // ---------------- 由装备替换进来的普通技（见 data/skills.ts 里 kind: 'normal' 的规则）
  {
    id: 'c_lp_claw', name: '组合拳三式', stance: 'crouch', ...LIGHT,
    startup: 5, active: 3, recovery: 9,
    hitboxes: [{ x: 48, y: 0, w: 50, h: 32 }],
    hurtExtend: { x: 24, y: 0, w: 56, h: 30 },
    damage: 30, hitstun: 12, blockstun: 10, level: 'low',
    cancelInto: ['crouch.LP', 'crouch.LK', 'stand.HP', 'crouch.HK'], specialCancel: true,
  },
  {
    id: 's_lk_low', name: '低扫踢', stance: 'stand', ...LIGHT,
    startup: 6, active: 3, recovery: 12,
    hitboxes: [{ x: 40, y: 0, w: 50, h: 30 }],
    hurtExtend: { x: 16, y: 0, w: 60, h: 34 },
    damage: 40, hitstun: 14, blockstun: 11, level: 'low',
    cancelInto: ['stand.HP', 'crouch.HK'], specialCancel: true,
  },

  // ---------------- 投技（人人都有，轻拳 + 轻脚；按住后为后投）。打空收招很长
  {
    id: 'throw_f', name: '投技', stance: 'stand', hitstop: 8, push: 0,
    startup: 5, active: 3, recovery: 22,
    hitboxes: [], grab: { range: 72 },
    damage: 120, hitstun: 0, blockstun: 0, level: 'mid', knockdown: true,
  },
  {
    id: 'throw_b', name: '后投', stance: 'stand', hitstop: 8, push: 0,
    startup: 5, active: 3, recovery: 22,
    hitboxes: [], grab: { range: 72, back: true },
    damage: 120, hitstun: 0, blockstun: 0, level: 'mid', knockdown: true, anim: 'throw_f',
  },

  // ---------------- 连携小技（前 + 按键，人人都有）：伤害不高，价值在于夹在普通技和必杀技中间
  {
    // 顶肘：最快的一个，踏半步顶出去。站重拳 → 顶肘 → 旋风腿
    id: 'cmd_elbow', name: '顶肘', stance: 'stand', hitstop: 9, push: 400,
    command: { dir: 6, button: 'LP' },
    startup: 6, active: 3, recovery: 13,
    advance: { from: 1, to: 6, vx: 700 },
    hitboxes: [{ x: 26, y: 96, w: 50, h: 30 }],
    hurtExtend: { x: 16, y: 96, w: 46, h: 28 },
    damage: 40, hitstun: 18, blockstun: 11, level: 'mid', chain: true, specialCancel: true,
  },
  {
    // 垫步踢：垫一步踢出去，走得远一些，够得着被重拳推开的对手
    id: 'cmd_stepkick', name: '垫步踢', stance: 'stand', hitstop: 10, push: 500,
    command: { dir: 6, button: 'LK' },
    startup: 9, active: 3, recovery: 16,
    advance: { from: 1, to: 9, vx: 800 },
    hitboxes: [{ x: 36, y: 60, w: 56, h: 34 }],
    hurtExtend: { x: 20, y: 60, w: 56, h: 32 },
    damage: 55, hitstun: 20, blockstun: 13, level: 'mid', chain: true, specialCancel: true,
  },
  {
    // 崩掌（→ + 轻拳，顶肘停用后接过了这个指令）：最慢最疼
    id: 'cmd_palm', name: '崩掌', stance: 'stand', ...HEAVY,
    command: { dir: 6, button: 'LP' },
    startup: 11, active: 3, recovery: 18,
    advance: { from: 2, to: 11, vx: 800 },
    hitboxes: [{ x: 34, y: 84, w: 54, h: 36 }],
    hurtExtend: { x: 20, y: 86, w: 54, h: 32 },
    damage: 65, hitstun: 22, blockstun: 15, level: 'mid', chain: true, specialCancel: true,
  },

  // ---------------- 特殊技 / 必杀技（M2 全员可用，M3 起由装备组合解锁）
  {
    // 摆锤（原来的重锤，id 不变：存档里的一键槽、管理员的修改都还认它）：拳头像钟摆一样从身后往下荡、
    // 从身前往上锤，把人挑上天。被挑起来的人飞得高、几乎不往外飞，自己收完招对手还在空中，能追打。
    // 出判定前有霸体（配合被动「霸体」）；被防亏得多
    id: 'cmd_overhead', name: '摆锤', stance: 'stand', ...HEAVY, hitstop: 12,
    command: { dir: 6, button: 'HP' },
    startup: 14, active: 4, recovery: 22,
    hitboxes: [{ x: 34, y: 60, w: 56, h: 110 }],
    hurtExtend: { x: 20, y: 60, w: 50, h: 90 },
    damage: 80, hitstun: 0, blockstun: 14, level: 'mid', armor: true, launch: true, launchVy: 1450, launchVx: 120,
  },
  {
    id: 'sp_fireball', name: '波动', stance: 'stand', ...HEAVY, special: true, magic: true, hpScale: true,
    motion: { input: '236', button: 'P', window: 12 },
    startup: 12, active: 1, recovery: 30,
    hitboxes: [],
    projectile: { frame: 11, x: 80, y: 94, w: 38, h: 34, vx: 650, life: 150 },
    damage: 60, hitstun: 18, blockstun: 14, level: 'mid', hitstop: 8,
  },
  {
    id: 'sp_uppercut', name: '升龙', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '623', button: 'P', window: 14 },
    startup: 4, active: 10, recovery: 26,
    invuln: [0, 6],
    hitboxes: [{ x: 4, y: 90, w: 48, h: 136 }],
    hurtExtend: { x: 0, y: 100, w: 44, h: 120 },
    damage: 120, hitstun: 0, blockstun: 14, level: 'mid', launch: true, hitstop: 13,
  },
  {
    id: 'sp_spinkick', name: '旋风腿', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '214', button: 'K', window: 12 },
    startup: 8, active: 14, recovery: 14,
    advance: { from: 4, to: 24, vx: 420 },
    // 踢腿高度高于蹲姿受击框（104），可以蹲下躲过
    hitboxes: [{ x: -98, y: 106, w: 190, h: 50 }],
    damage: 90, hitstun: 0, blockstun: 12, level: 'mid', knockdown: true,
  },
  {
    // 飞身蹬：助跑两步整个人横着飞出去，双脚并拢蹬在胸口。飞得远、打得疼、一定击倒，
    // 但落地是摔在地上再爬起来，被防住或打空都要挨一套
    id: 'sp_dropkick', name: '飞身蹬', stance: 'stand', ...HEAVY, special: true, hitstop: 13,
    motion: { input: '623', button: 'K', window: 14 },
    startup: 13, active: 6, recovery: 26,
    advance: { from: 4, to: 19, vx: 1000 },
    hitboxes: [{ x: 30, y: 70, w: 70, h: 50 }],
    hurtExtend: { x: 10, y: 66, w: 70, h: 50 },
    damage: 130, hitstun: 0, blockstun: 16, level: 'mid', knockdown: true, push: 1500,
  },
  {
    // 撑地回旋：一只手撑住地面，身体压到贴地，伸直的腿贴着地面扫两圈。下段，身前身后都扫得到，
    // 出招时人是蹲着的（站着才打得到的高位攻击会落空）；被防住破绽很大
    id: 'sp_handspin', name: '撑地回旋', stance: 'crouch', ...HEAVY, special: true,
    motion: { input: '236', button: 'K', window: 12 },
    startup: 9, active: 10, recovery: 20,
    hitboxes: [{ x: -84, y: 0, w: 168, h: 36 }],
    damage: 80, hitstun: 0, blockstun: 12, level: 'low', knockdown: true,
    sound: { swing: 'whoosh_light' },
  },
  {
    id: 'sp_clawrush', name: '组合拳一式', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '236', button: 'K', window: 12 },
    startup: 9, active: 6, recovery: 20,
    advance: { from: 3, to: 14, vx: 950 },
    hitboxes: [{ x: 40, y: 56, w: 72, h: 44 }],
    hurtExtend: { x: 20, y: 56, w: 60, h: 44 },
    damage: 75, hitstun: 18, blockstun: 12, level: 'mid',
  },
  // 拳击站姿的组合拳（招式 id 还是原来爪的那几个）：一式打中后再按脚 → 二式，二式打中直接击倒；戴着爪的话二式打中后按拳 → 裂空爪。
  // 一式单发打中也是收招比硬直长（会被反击），接上二式才收得住。
  {
    id: 'fu_claw_chase', name: '组合拳二式', stance: 'stand', ...HEAVY, hitstop: 9,
    followUp: { after: ['sp_clawrush'], button: 'K' },
    startup: 6, active: 3, recovery: 15,
    advance: { from: 0, to: 6, vx: 450 },
    hitboxes: [{ x: 38, y: 70, w: 70, h: 44 }],
    hurtExtend: { x: 20, y: 70, w: 60, h: 40 },
    damage: 50, hitstun: 0, blockstun: 10, level: 'mid', knockdown: true, anim: 's_hp',
  },
  {
    id: 'fu_claw_rend', name: '裂空爪', stance: 'stand', ...HEAVY, hitstop: 13,
    followUp: { after: ['fu_claw_chase'], button: 'P' },
    startup: 5, active: 6, recovery: 24,
    // 追爪会把对手推开一段，裂空爪边上挑边往前扑
    advance: { from: 0, to: 7, vx: 700 },
    hitboxes: [{ x: 24, y: 70, w: 80, h: 140 }],
    hurtExtend: { x: 8, y: 90, w: 60, h: 110 },
    damage: 80, hitstun: 0, blockstun: 12, level: 'mid', launch: true, anim: 'sp_uppercut',
  },

  // ---------------- 闪避类：闪避帧内打不到（投技能抓）。躲开了攻击 = 闪避成功，剩下的帧可以取消出任何招
  {
    id: 'dg_sidestep', name: '闪身', stance: 'stand', hitstop: 0, push: 0,
    command: { dir: 4, button: 'LK' },
    startup: 1, active: 14, recovery: 8,
    evade: { frames: [1, 12] },
    advance: { from: 1, to: 10, vx: -250 },
    hitboxes: [],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
  },
  {
    id: 'dg_roll', name: '翻滚', stance: 'crouch', hitstop: 0, push: 0,
    command: { dir: 6, button: 'LK' },
    startup: 1, active: 18, recovery: 10,
    evade: { frames: [1, 16], through: true },
    advance: { from: 2, to: 18, vx: 950 },
    hitboxes: [],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
  },
  // ---------------- 招架类
  {
    // 化劲：只接上段/中段的打击，接住后自动还一掌（对手在当身硬直里，一定打中）
    id: 'pr_deflect', name: '化劲', stance: 'stand', hitstop: 0, push: 0, special: true,
    motion: { input: '421', button: 'K', window: 12 },
    startup: 2, active: 12, recovery: 20,
    parry: [1, 12], parryLevels: ['high', 'mid'], parryCounter: 'pr_deflect_hit',
    hitboxes: [],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid', anim: 'pr_deflect',
  },
  {
    id: 'pr_deflect_hit', name: '卸力掌', stance: 'stand', ...HEAVY, special: true, hitstop: 14,
    startup: 4, active: 3, recovery: 16,
    hitboxes: [{ x: 36, y: 86, w: 56, h: 40 }],
    hurtExtend: { x: 24, y: 90, w: 50, h: 30 },
    damage: 110, hitstun: 0, blockstun: 16, level: 'mid', knockdown: true, push: 1200, anim: 's_hp',
  },
  {
    // 防反：举着臂盾防住上段/中段时 → + 重拳，消耗半格能量，起手无敌用盾把对手撞开。下段贴着盾底下来，反不了
    id: 'gc_repel', name: '防反', stance: 'stand', ...HEAVY, special: true, hitstop: 12, wield: true,
    command: { dir: 6, button: 'HP' }, guardCancel: 500, guardLevels: ['high', 'mid'],
    startup: 4, active: 4, recovery: 24,
    invuln: [0, 8],
    advance: { from: 0, to: 7, vx: 700 },
    hitboxes: [{ x: 30, y: 70, w: 80, h: 70 }],
    hurtExtend: { x: 20, y: 80, w: 50, h: 40 },
    damage: 60, hitstun: 0, blockstun: 14, level: 'mid', knockdown: true, push: 1600,
    sound: { hit: 'hit_metal' },
  },
  // ---------------- 铁舞术：高速义体格斗。快、远、靠读招和穿身，伤害中等
  {
    // 疾轮突：脚下的轮子一蹬，贴地滑出很远的一脚。单发打中也不占便宜，要接回旋刃踢
    id: 'sp_wheelrush', name: '疾轮突', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '41236', button: 'K', window: 18 },
    startup: 7, active: 8, recovery: 18,
    advance: { from: 1, to: 14, vx: 1300 },
    hitboxes: [{ x: 30, y: 24, w: 58, h: 40 }],
    hurtExtend: { x: 20, y: 24, w: 52, h: 36 },
    damage: 70, hitstun: 20, blockstun: 12, level: 'mid',
    sound: { swing: 'whoosh_light' },
  },
  {
    id: 'fu_wheelspin', name: '回旋刃踢', stance: 'stand', ...HEAVY, hitstop: 12,
    followUp: { after: ['sp_wheelrush'], button: 'K' },
    startup: 5, active: 6, recovery: 20,
    // 疾轮突在最远处打中时对手会被推开，旋身时顺着轮子往前滑一段追上去
    advance: { from: 0, to: 9, vx: 1000 },
    hitboxes: [{ x: 16, y: 60, w: 72, h: 76 }],
    hurtExtend: { x: 10, y: 60, w: 60, h: 60 },
    damage: 85, hitstun: 0, blockstun: 12, level: 'mid', launch: true,
    sound: { hit: 'hit_slash' },
  },
  {
    // 回旋掌：疾轮突没打中（打空或被防）时再按脚。借着踢出去的那条腿踩地蓄力，蹬地高高跳起，像忍者起跳那样翻一个筋斗，
    // 翻完才展开双掌朝前扑下去（蓄力 + 翻滚 30 帧没有判定，看得见、能对空）——效果和扑袭一样：跳攻（站着防得住、蹲着防不住），碰到站着的对手只有轻拳的伤害，
    // 按住对手的头翻过去落在身后，对手往后一仰、背对着你（长硬直）。打空落地有硬直
    id: 'fu_spinpalm', name: '回旋掌', stance: 'stand', hitstop: 8, push: 0,
    followUp: { after: ['sp_wheelrush'], button: 'K', on: 'miss' },
    startup: 31, active: 40, recovery: 6,
    leap: { frame: 10, vx: 600, vy: 1350, landing: 20 },
    passThrough: [10, 76],
    vault: { frames: 18, gap: 46 },
    hitboxes: [{ x: 18, y: -10, w: 58, h: 80 }],
    damage: 30, hitstun: 40, blockstun: 12, level: 'high',
    sound: { swing: 'whoosh_light', hit: 'hit_heavy' },
  },
  {
    // 落雷踵：空中几乎垂直地砸下一记脚跟，中段（必须站防）
    id: 'sp_heeldrop', name: '落雷踵', stance: 'air', ...HEAVY, special: true,
    motion: { input: '214', button: 'K', window: 12 },
    startup: 5, active: 40, recovery: 4,
    dive: { vx: 350, vy: 1500 },
    hitboxes: [{ x: 6, y: -12, w: 50, h: 40 }],
    damage: 80, hitstun: 18, blockstun: 12, level: 'high', hitstop: 12, knockdown: true,
  },
  {
    // 见势掌：读招。架势里被打中（任何段位）就卸开，立刻还一记震掌
    id: 'pr_readpalm', name: '见势掌', stance: 'stand', hitstop: 0, push: 0, special: true,
    command: { dir: 4, button: 'HP' },
    startup: 2, active: 10, recovery: 18,
    parry: [1, 10], parryCounter: 'pr_shockpalm',
    hitboxes: [],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid', anim: 'pr_deflect',
  },
  {
    id: 'pr_shockpalm', name: '震掌', stance: 'stand', ...HEAVY, special: true, hitstop: 14,
    startup: 3, active: 3, recovery: 16,
    hitboxes: [{ x: 34, y: 84, w: 54, h: 40 }],
    hurtExtend: { x: 24, y: 88, w: 46, h: 30 },
    damage: 95, hitstun: 0, blockstun: 16, level: 'mid', knockdown: true, push: 1500, anim: 's_hp',
  },
  {
    // 残影步：压低身子高速滑过对手身边（闪避 + 穿身），比翻滚快、收招短
    id: 'dg_afterimage', name: '残影步', stance: 'crouch', hitstop: 0, push: 0,
    command: { dir: 3, button: 'LK' },
    startup: 1, active: 14, recovery: 8,
    evade: { frames: [1, 13], through: true },
    advance: { from: 1, to: 12, vx: 1300 },
    hitboxes: [],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
  },
  {
    // 千刃舞：一格能量。滑步贴身，旋身连斩把对手挑上天
    id: 'su_thousand', name: '千刃舞', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 16,
    motion: { input: '236236', button: 'K', window: 28 },
    startup: 4, active: 14, recovery: 30,
    invuln: [0, 10],
    advance: { from: 0, to: 16, vx: 1200 },
    hitboxes: [{ x: 16, y: 30, w: 92, h: 110 }],
    hurtExtend: { x: 10, y: 40, w: 70, h: 80 },
    // 每转一圈斩一下，最后一下挑飞（3×45 + 125 = 260）
    multi: { count: 4, gap: 4, damage: 45 },
    damage: 125, hitstun: 0, blockstun: 20, level: 'mid', launch: true,
    sound: { hit: 'hit_slash' },
  },
  // 铁舞的招突出「转」：整个身子翻、旋，判定跟着脚转（同翻身双踢）
  {
    // 地旋刃：往后翻一个跟头，翻的时候踢出的那条腿从身前低处往上一路挑过头顶，脚上的刃划出一道弧。
    // 判定跟着脚走：先在身前低处、再到身前高处、最后在头顶上方偏后——对空好用。起手短暂无敌，
    // 翻完落地收招长，被防或打空要挨打
    id: 'sp_flipblade', name: '地旋刃', stance: 'stand', ...HEAVY, special: true, hitstop: 13,
    motion: { input: '623', button: 'K', window: 14 },
    startup: 6, active: 8, recovery: 24,
    invuln: [0, 6],
    advance: { from: 7, to: 22, vx: -320 },
    hitboxes: [{ x: 22, y: 30, w: 66, h: 64 }],
    boxSteps: [
      { from: 8, boxes: [{ x: 10, y: 92, w: 72, h: 76 }] },
      { from: 10, boxes: [{ x: -34, y: 150, w: 84, h: 64 }] },
    ],
    hurtExtend: { x: 10, y: 60, w: 60, h: 90 },
    damage: 105, hitstun: 0, blockstun: 14, level: 'mid', launch: true,
    sound: { swing: 'whoosh_heavy', hit: 'hit_slash' },
  },
  {
    // 空旋刃：空中缩成一个球滚着转，不改轨迹——接着按跳起来的方向和速度走（前跳就往前下方滚，垂直跳就原地滚着落下），
    // 身上的刃转着削三下，中段（必须站防）。不推挤：滚着的时候能从对手身上穿过去。
    // 三下打满（打中、被防都算）就松开、变回普通的跳跃落下，第三下打中把人原地打倒（接不上追击）；
    // 没打满就滚到了地上，落地顺势接一记下重脚（这个构成的蹲重脚，铁舞是回旋扫腿）
    id: 'sp_spinball', name: '空旋刃', stance: 'air', ...HEAVY, special: true, hitstop: 9,
    motion: { input: '623', button: 'K', window: 14 },
    startup: 6, active: 60, recovery: 4,
    passThrough: [4, 69],
    hitboxes: [{ x: -30, y: 20, w: 66, h: 96 }],
    multi: { count: 3, gap: 4, damage: 28, hitstop: 3, end: true },
    landInto: 'crouch.HK',
    // hitstun 只管前两下（多段中间的一段把人钉住 max(hitstun, gap + 8) 帧，第三下是击倒）：
    // 滚过对手头顶落在身后时，落地先转身（CHAR.turnFrames）再出下重脚，16 帧才接得上
    damage: 52, hitstun: 16, blockstun: 12, level: 'high', push: 200, knockdown: true, launchVx: 0,
    sound: { swing: 'whoosh_light', hit: 'hit_slash' },
  },
  // ---------------- 大剑：背上背着大剑（后背装备带 blade）才解锁。出招时剑拔到手上（wield），剑的样子由背上那件装备决定
  {
    // 破魔升斩：剑从脚边往上抡一个大半圆，身前到头顶全砍得到，命中击飞。起手只有很短的无敌，
    // 收招非常长：打空或被防必挨一整套
    id: 'sp_sword_rise', name: '破魔升斩', stance: 'stand', ...HEAVY, special: true, hitstop: 14, wield: true,
    motion: { input: '623', button: 'P', window: 14 },
    startup: 7, active: 10, recovery: 34,
    invuln: [0, 4],
    advance: { from: 2, to: 8, vx: 300 },
    hitboxes: [{ x: 10, y: 50, w: 112, h: 200 }],
    hurtExtend: { x: 0, y: 90, w: 90, h: 150 },
    damage: 130, hitstun: 0, blockstun: 14, level: 'mid', launch: true,
    sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 波动剑：花半格能量。拔剑举过头顶、慢慢往下劈，劈到身前时放出一道蛇形剑气贴着地面往前爬，
    // 爬到 350 像素（剑气前端离自己）就停住、再留一会儿。能把对手的飞行道具打掉、自己接着走。出手慢、收招长
    id: 'sp_wave_sword', name: '波动剑', stance: 'stand', ...HEAVY, special: true, wield: true, hitstop: 12,
    motion: { input: '236', button: 'P', window: 12 },
    cost: 500,
    startup: 20, active: 1, recovery: 30,
    hitboxes: [],
    // 中心从 80 出发，每帧 9 像素，走 28 帧到 332，前端（+18）正好 350；再停 10 帧
    projectile: { frame: 19, x: 80, y: 20, w: 36, h: 90, vx: 900, life: 38, stop: 28, look: 'wave', pierce: true },
    // 打中高高挑起，还往自己这边带一点（剑气是在远处打中的）：落地前冲上去能追打
    damage: 110, hitstun: 24, blockstun: 16, level: 'mid', launch: true, launchVy: 1700, launchVx: -300, push: 1000,
    sound: { swing: 'whoosh_blade', hit: 'hit_slash', projectile: 'projectile_wind' },
  },
  {
    // 誓言觉醒：两格能量的超必杀，不打人。把剑竖在身前起誓，全身金光，20 秒内所有招少花一格能量、
    // 站轻拳换成高速剑。起手无敌
    id: 'su_oath', name: '誓言觉醒', stance: 'stand', hitstop: 0, push: 0, special: true, super: 2, wield: true,
    motion: { input: '236236', button: 'K', window: 28 },
    startup: 16, active: 1, recovery: 16,
    invuln: [0, 32],
    hitboxes: [],
    awaken: { frame: 15, life: 1200, cut: 1000, normals: { 'stand.LP': 's_lp_swift' } },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
    sound: { swing: 'whoosh_blade' },
  },
  {
    // 圣痕突：花半格能量。拉剑蓄势时按住拳键可以蓄力（最多 2 秒），松开就旋身突刺出去，距离很远、命中击倒。
    // 蓄满 2 秒剑身卷起旋风：这一突不能防御，伤害更高。蓄力时站着不动，会被打断、会被投
    id: 'sp_sword_thrust', name: '圣痕突', stance: 'stand', ...HEAVY, special: true, hitstop: 14, wield: true,
    motion: { input: '214', button: 'P', window: 12 },
    cost: 500,
    charge: { at: 6, full: 120, damage: 70 },
    startup: 14, active: 6, recovery: 24,
    advance: { from: 8, to: 18, vx: 1300 },
    weapon: 72,
    hitboxes: [{ x: 30, y: 70, w: 128, h: 46 }],
    hurtExtend: { x: 20, y: 90, w: 90, h: 24 },
    // 打中高高挑起、往前飘得少：收招完对手还在空中，能接着追打
    damage: 120, hitstun: 0, blockstun: 16, level: 'mid', launch: true, launchVy: 1600, launchVx: 150, push: 1400,
    sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 刃反：重装背着大剑，双手抡剑原地转两圈（一秒），一边转一边往前挪一个身位。
    // 转着的时候碰到的飞行道具都被剑打回去（更快）；人碰到也挨两下，第二下击倒。转完剑拖在地上喘口气，被防、打空都要挨打
    id: 'sp_blade_reflect', name: '刃反', stance: 'stand', ...HEAVY, special: true, hitstop: 10, wield: true,
    motion: { input: '41236', button: 'P', window: 18 },
    startup: 8, active: 52, recovery: 26,
    advance: { from: 6, to: 58, vx: 115 },
    reflect: [6, 59],
    hitboxes: [{ x: -96, y: 50, w: 200, h: 80 }],
    multi: { count: 2, gap: 26, damage: 40, hitstop: 7 },
    damage: 60, hitstun: 0, blockstun: 14, level: 'mid', knockdown: true, push: 1000,
    sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 盾牌冲锋：塔盾挂上前臂，顶着盾往前跑将近一秒。正面的飞行道具和轻攻击被盾弹开（重攻击、必杀技、投照常打得到），
    // 撞上对手就停，命中把人撞飞。跑起来半秒（第 30 帧）以后可以按 ↓ + 脚 衍生滑铲（下段）或 ↑ + 拳 衍生跃击（中段，要站着防）
    id: 'sp_shield_charge', name: '盾牌冲锋', stance: 'stand', ...HEAVY, special: true, hitstop: 12, wield: true,
    motion: { input: '41236', button: 'K', window: 18 },
    startup: 8, active: 50, recovery: 20,
    advance: { from: 4, to: 57, vx: 620 },
    frontGuard: [3, 57],
    endOnContact: true,
    hitboxes: [{ x: 22, y: 30, w: 34, h: 110 }],
    damage: 90, hitstun: 0, blockstun: 16, level: 'mid', launch: true, launchVy: 1400, launchVx: 500,
    sound: { swing: 'whoosh_heavy', hit: 'hit_metal' },
  },
  {
    // 冲锋滑铲：冲锋中按 ↓ + 脚，借着冲劲贴地铲出去。下段，命中击倒；被防破绽大
    id: 'fu_shield_slide', name: '冲锋滑铲', stance: 'crouch', ...HEAVY, wield: true,
    followUp: { after: ['sp_shield_charge'], button: 'K', dirs: [1, 2, 3], window: [30, 57] },
    startup: 6, active: 10, recovery: 22,
    advance: { from: 0, to: 15, vx: 800 },
    hitboxes: [{ x: 40, y: 0, w: 56, h: 24 }],
    hurtExtend: { x: 20, y: 0, w: 70, h: 26 },
    damage: 80, hitstun: 0, blockstun: 12, level: 'low', knockdown: true, anim: 'c_hk',
  },
  {
    // 盾牌跃击：冲锋中按 ↑ + 拳，借着冲劲跳起来，举盾从上往下砸。中段（蹲防挡不住），命中击倒；被防破绽大
    id: 'fu_shield_leap', name: '盾牌跃击', stance: 'stand', ...HEAVY, hitstop: 13, wield: true,
    followUp: { after: ['sp_shield_charge'], button: 'P', dirs: [7, 8, 9], window: [30, 57] },
    startup: 16, active: 4, recovery: 20,
    advance: { from: 0, to: 16, vx: 500 },
    hitboxes: [{ x: 18, y: 20, w: 64, h: 120 }],
    hurtExtend: { x: 10, y: 40, w: 60, h: 90 },
    damage: 100, hitstun: 0, blockstun: 14, level: 'high', knockdown: true, push: 1000,
    sound: { swing: 'whoosh_heavy', hit: 'hit_metal' },
  },
  {
    // 碾压：投技 / 抱摔把人摔倒以后按 ↓ + 拳，转向倒地的对手，跳起来用盾往下砸。只打躺在地上的人；
    // 收招自动对齐成和对手同时起身（MoveData.otg）
    id: 'fu_crush', name: '碾压', stance: 'stand', hitstop: 12, push: 0, wield: true, faceFoe: true, otg: true,
    followUp: { after: ['sp_suplex', 'throw_f', 'throw_b', 'su_grave'], button: 'P', dirs: [1, 2, 3] },
    startup: 14, active: 4, recovery: 40,
    advance: { from: 2, to: 13, vx: 400 },
    hitboxes: [{ x: 6, y: 0, w: 118, h: 50 }],
    damage: 80, hitstun: 0, blockstun: 0, level: 'mid',
    sound: { swing: 'whoosh_heavy', hit: 'hit_metal' },
  },
  {
    // 问天：重装背着大剑。双手握剑朝前上方 45 度笔直刺出去（对空），起手短暂无敌。
    // 刺中（没被防）就把人挑在剑尖上（impale），抡过头顶甩到身后；被防、刺空收招都很长
    id: 'sp_wentian', name: '问天', stance: 'stand', ...HEAVY, special: true, hitstop: 12, wield: true,
    motion: { input: '623', button: 'P', window: 15 },
    startup: 7, active: 5, recovery: 28,
    invuln: [0, 5],
    // 沿 45 度的剑身排三个框：剑尖、剑身、护手（第一个是剑尖）
    hitboxes: [{ x: 76, y: 186, w: 40, h: 40 }, { x: 48, y: 158, w: 40, h: 40 }, { x: 20, y: 130, w: 40, h: 40 }],
    hurtExtend: { x: 20, y: 120, w: 60, h: 60 },
    impale: { hold: 22, release: { x: -56, y: 130 }, back: true },
    damage: 130, hitstun: 0, blockstun: 14, level: 'mid', launch: true, launchVy: 900, launchVx: 450,
    sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 压制：重装背着大剑，空中双手把剑举过头顶往下劈，人跟着往下砸；一直劈到落地，判定一路都在（打中一下为止）。
    // 落地时剑砸进地里，接着出「压制·砸地」（landInto）
    id: 'sp_suppress', name: '压制', stance: 'air', ...HEAVY, special: true, hitstop: 12, wield: true,
    motion: { input: '214', button: 'P', window: 15 },
    startup: 6, active: 40, recovery: 4,
    dive: { vx: 250, vy: 1500 },
    hitboxes: [{ x: 10, y: -20, w: 84, h: 120 }],
    landInto: 'fx_suppress_quake',
    damage: 80, hitstun: 22, blockstun: 14, level: 'high',
    sound: { swing: 'whoosh_blade', hit: 'hit_slash' },
  },
  {
    // 压制·砸地：压制落地的那一下，身前身后一大圈的冲击波把人往上崩（中段，站着蹲着都防得住）。
    // 被崩起来的人飞得高、几乎不往外飞，自己收招短，落下来之前能追打（压制在空中劈中的人落地时正好被崩到）
    id: 'fx_suppress_quake', name: '压制·砸地', stance: 'stand', hitstop: 10, push: 0, wield: true,
    startup: 1, active: 4, recovery: 16,
    hitboxes: [{ x: -120, y: 0, w: 240, h: 70 }],
    damage: 50, hitstun: 0, blockstun: 12, level: 'mid', launch: true, launchVy: 1500, launchVx: 60,
    sound: { hit: 'hit_heavy' },
  },
  // ---------------- 超必杀：消耗能量，出招时全场定格。起手都有无敌，打中伤害很高
  {
    id: 'su_burst', name: '爆裂拳', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 16,
    motion: { input: '236236', button: 'P', window: 28 },
    startup: 5, active: 14, recovery: 26,
    invuln: [0, 8],
    advance: { from: 0, to: 8, vx: 900 },
    hitboxes: [{ x: 30, y: 76, w: 90, h: 66 }],
    hurtExtend: { x: 20, y: 80, w: 70, h: 56 },
    // 左右连打四拳，第五拳打倒（4×28 + 110 = 222）
    multi: { count: 5, gap: 3, damage: 28 },
    damage: 110, hitstun: 0, blockstun: 20, level: 'mid', knockdown: true, push: 1400,
  },
  {
    id: 'su_inferno', name: '炎龙·灭世', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 18,
    motion: { input: '236236', button: 'P', window: 28 },
    startup: 4, active: 12, recovery: 34,
    invuln: [0, 12],
    advance: { from: 0, to: 8, vx: 600 },
    hitboxes: [{ x: 0, y: 80, w: 76, h: 180 }],
    hurtExtend: { x: 0, y: 100, w: 50, h: 140 },
    // 升起来的途中连烧两下，最后一下击飞（2×50 + 170 = 270）
    multi: { count: 3, gap: 5, damage: 50 },
    damage: 170, hitstun: 0, blockstun: 22, level: 'mid', launch: true, anim: 'sp_uppercut',
    sound: { swing: 'whoosh_fire', hit: 'hit_fire' },
  },
  {
    id: 'su_ultimate', name: '灭杀·极', stance: 'stand', ...HEAVY, special: true, super: 2, hitstop: 20,
    motion: { input: '236236', button: 'P', window: 28 },
    startup: 3, active: 16, recovery: 36,
    invuln: [0, 14],
    advance: { from: 0, to: 12, vx: 1300 },
    hitboxes: [{ x: 20, y: 60, w: 100, h: 160 }],
    hurtExtend: { x: 0, y: 80, w: 70, h: 120 },
    // 六段：冲到身前连打五下，最后一下上挑（5×45 + 195 = 420）
    multi: { count: 6, gap: 3, damage: 45 },
    damage: 195, hitstun: 0, blockstun: 26, level: 'mid', launch: true, anim: 'sp_uppercut',
  },
  {
    id: 'su_clawstorm', name: '千刃裂空', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 16,
    motion: { input: '236236', button: 'K', window: 28 },
    startup: 5, active: 10, recovery: 30,
    invuln: [0, 10],
    advance: { from: 2, to: 15, vx: 1400 },
    hitboxes: [{ x: 30, y: 50, w: 96, h: 70 }],
    hurtExtend: { x: 20, y: 56, w: 70, h: 50 },
    // 突进中连斩两下，第三下打倒（2×50 + 150 = 250）
    multi: { count: 3, gap: 4, damage: 50 },
    damage: 150, hitstun: 0, blockstun: 18, level: 'mid', knockdown: true, anim: 'sp_clawrush',
    sound: { hit: 'hit_claw' },
  },
  {
    // 风魔手里剑：两手轮流连甩五枚手里剑，一高一低。起手无敌；前四枚把人钉在硬直里，最后一枚大的打倒（4×30 + 110 = 230）。
    // 绑在手上（手甲坏了就没了）
    id: 'su_shuriken', name: '风魔手里剑', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 14,
    motion: { input: '214214', button: 'P', window: 28 },
    startup: 10, active: 1, recovery: 32,
    invuln: [0, 10],
    hitboxes: [],
    projectile: {
      frame: 9, x: 64, y: 84, w: 34, h: 34, vx: 1300, life: 60, look: 'star',
      volley: { count: 5, gap: 5, damage: 30, hitstun: 22, dy: 26 },
    },
    damage: 110, hitstun: 0, blockstun: 18, level: 'mid', knockdown: true, anim: 'su_shuriken',
    sound: { projectile: 'projectile_wind' },
  },
  {
    // 分身术：两格能量。结印，身前冒出一个分身：往对手那边冲，够得着就不停乱拳，持续 3 秒。自己放完就能动，可以和分身一起夹击
    id: 'su_clone', name: '分身术', stance: 'stand', ...HEAVY, special: true, super: 2, hitstop: 0,
    motion: { input: '236236', button: 'P', window: 28 },
    startup: 8, active: 1, recovery: 18,
    invuln: [0, 8],
    hitboxes: [],
    decoy: { kind: 'clone', frame: 7 },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
    sound: { swing: 'whoosh_light' },
  },
  {
    // 流星坠：空中超必杀。在空中定格一下，然后几乎笔直地砸下来，起手无敌。跳起来或者空中普通技打中后都能放
    id: 'su_meteor', name: '流星坠', stance: 'air', ...HEAVY, special: true, super: 1, hitstop: 16,
    motion: { input: '236236', button: 'K', window: 28 },
    startup: 6, active: 40, recovery: 6,
    invuln: [0, 10],
    dive: { vx: 600, vy: 1900 },
    hitboxes: [{ x: 0, y: -16, w: 66, h: 60 }],
    damage: 230, hitstun: 0, blockstun: 20, level: 'high', knockdown: true, push: 1200, anim: 'sp_heeldrop',
    sound: { swing: 'whoosh_fire', hit: 'hit_heavy' },
  },
  {
    // 穿影投：一格能量的投技超必杀。起手无敌，伸手一把扣住（不能拆、防不住），定住一下松手，
    // 对手被甩得踉跄（长硬直，不倒地），自己从他身边穿过去绕到背后、转身，对手背对自己：接着打背后。抓空收招长
    id: 'su_phase', name: '穿影投', stance: 'stand', hitstop: 12, push: 0, special: true, super: 1,
    motion: { input: '214214', button: 'K', window: 28 },
    startup: 4, active: 4, recovery: 30,
    invuln: [0, 6],
    hitboxes: [], grab: { range: 84, noTech: true, hold: 14 },
    slipBehind: { vx: 1500, gap: 48 },
    damage: 150, hitstun: 50, blockstun: 0, level: 'mid',
    sound: { swing: 'whoosh_light', hit: 'hit_heavy' },
  },
  {
    // 血杀：一格能量的投技超必杀。起手无敌，往前扑出一大段，扑的途中碰到（站在地上、没在硬直里的）对手就扑倒按住，
    // 右左右左连抓四下，最后一爪把人掀飞。防不住、不能拆，自带吸血（造成伤害的一半）。扑空收招很长，能量照扣
    id: 'su_bloodkill', name: '血杀', stance: 'stand', hitstop: 14, push: 0, special: true, super: 1,
    motion: { input: '214214', button: 'K', window: 28 },
    startup: 10, active: 14, recovery: 34,
    invuln: [0, 9],
    advance: { from: 5, to: 23, vx: 1000 },
    hitboxes: [], grab: { range: 84, noTech: true, hold: 44, release: { x: 58, y: 0 }, beats: { count: 4, gap: 9, damage: 30 } },
    damage: 120, hitstun: 0, blockstun: 0, level: 'mid', knockdown: true, launchVy: 900, launchVx: 420,
    drain: 50, endOnContact: true,
    sound: { swing: 'whoosh_light', hit: 'hit_claw' },
  },
  {
    // 碎岳投：投技超必杀。抓得比抱摔还远、起手无敌、不能拆、防不住；抓住后把人举过头顶，扔到对面的版边去。
    // 抓空收招很长，能量照扣
    id: 'su_grave', name: '碎岳投', stance: 'stand', hitstop: 18, push: 0, special: true, super: 1,
    motion: { input: '214214', button: 'P', window: 28 },
    startup: 4, active: 4, recovery: 40,
    invuln: [0, 6],
    hitboxes: [], grab: { range: 92, noTech: true, hold: 28, release: { x: 14, y: 150 } },
    damage: 330, hitstun: 0, blockstun: 0, level: 'mid', knockdown: true, launchVy: 800, launchVx: 2600,
    sound: { hit: 'hit_metal' },
  },
  {
    // 炎柱：远处的地面喷出一根火柱（不是飞行道具，波动还在场上时也能放）。贴身的对手打不到；出手慢，
    // 脚下会先冒火星，看到了可以走开或者冲进来。命中把对手炸得很高，还往自己这边带一点，落下来之前够补一发波动
    id: 'sp_flamepillar', name: '炎柱', stance: 'stand', ...HEAVY, special: true, magic: true, hpScale: true,
    motion: { input: '214', button: 'P', window: 12 },
    startup: 19, active: 7, recovery: 19,
    hitboxes: [{ x: 124, y: 0, w: 124, h: 200 }],
    damage: 80, hitstun: 0, blockstun: 14, level: 'mid', launch: true, launchVy: 1800, launchVx: -120, anim: 'sp_fireball',
    sound: { swing: 'whoosh_fire', hit: 'hit_fire' },
  },
  {
    // 火焰地雷：在身前一个半身位的地上埋一个，五秒内对手踩上去就被炸上天（下段，蹲防能挡；跳过去没事；
    // 对手的飞行道具能把它引爆掉）。埋下后要过一会儿才生效。不占波动的名额，但一次只能有一个
    id: 'sp_firemine', name: '火焰地雷', stance: 'stand', ...HEAVY, special: true, magic: true, hpScale: true,
    motion: { input: '214', button: 'K', window: 12 },
    startup: 14, active: 1, recovery: 20,
    hitboxes: [],
    projectile: { frame: 13, x: 150, y: 0, w: 56, h: 44, vx: 0, life: 300, trap: true, arm: 24, look: 'mine' },
    damage: 70, hitstun: 0, blockstun: 16, level: 'low', launch: true, launchVy: 1350, launchVx: 60, anim: 'sp_fireball',
    sound: { swing: 'whoosh_fire', hit: 'hit_fire' },
  },
  {
    // 魔法护盾：套上后四秒内挨的第一下打击被吃掉（只掉四分之一的血、不进硬直），可以顶着对手的招反打。
    // 投技和超必杀不管护盾；多段招式只挡第一段。张开的动作本身有破绽
    id: 'sp_shield', name: '魔法护盾', stance: 'stand', hitstop: 0, push: 0, special: true,
    motion: { input: '421', button: 'P', window: 14 },
    startup: 10, active: 1, recovery: 16,
    hitboxes: [], shield: { frame: 9, life: 240 },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid', anim: 'sp_parry',
    sound: { swing: 'whoosh_fire' },
  },
  {
    // 瞬身：花半格能量。人消失，出现在前面三个身位处（能穿过对手）。消失的那几帧打不到，但投技抓得到起手和落点。
    // 指令是斜下前（3LK）：不和前走 + 轻脚撞，能量不够时落到残影步 / 蹲轻脚
    id: 'dg_blink', name: '瞬身', stance: 'stand', hitstop: 0, push: 0,
    command: { dir: 3, button: 'LK' }, cost: 500,
    startup: 1, active: 12, recovery: 12,
    evade: { frames: [2, 10], through: true }, vanish: [3, 9],
    advance: { from: 3, to: 9, vx: 3200 },
    hitboxes: [],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid', anim: 'dg_sidestep',
    sound: { swing: 'whoosh_fire' },
  },
  {
    // 瞬身·退：花半格能量。往后闪三个身位，拉开距离接着放波动。指令是斜下后（1LK）
    id: 'dg_blink_back', name: '瞬身·退', stance: 'stand', hitstop: 0, push: 0,
    command: { dir: 1, button: 'LK' }, cost: 500,
    startup: 1, active: 12, recovery: 14,
    evade: { frames: [2, 10] }, vanish: [3, 9],
    advance: { from: 3, to: 9, vx: -2800 },
    hitboxes: [],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid', anim: 'dg_sidestep',
    sound: { swing: 'whoosh_fire' },
  },
  {
    // 炎缚：指令投。伸手隔着一段距离掐住对手，拎起来烧半秒再引爆，把人炸上天。不能拆、防不住；
    // 抓得比别的投技都远，但出手也慢得多（看到了能跳开或者抢招），抓空破绽大
    id: 'sp_flamegrab', name: '炎缚', stance: 'stand', hitstop: 12, push: 0, special: true, magic: true, hpScale: true,
    motion: { input: '63214', button: 'P', window: 18 },
    startup: 13, active: 3, recovery: 30,
    hitboxes: [], grab: { range: 112, noTech: true, hold: 30, release: { x: 76, y: 20 } },
    damage: 140, hitstun: 0, blockstun: 0, level: 'mid', launch: true, launchVy: 1250, launchVx: 220,
    sound: { swing: 'whoosh_fire', hit: 'hit_fire' },
  },
  {
    // 炎龙波：一格能量的飞行道具超必杀。一条又粗又长的火龙贴着地面慢慢往前游，碰到对手就缠着连烧五下，
    // 最后一下击倒。能冲掉对手的飞行道具接着走（pierce）。起手无敌；走得慢，对手离得远能跳过去
    id: 'su_flare', name: '炎龙波', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 16, magic: true, hpScale: true,
    motion: { input: '214214', button: 'K', window: 28 },
    startup: 9, active: 1, recovery: 28,
    invuln: [0, 9],
    hitboxes: [],
    projectile: {
      frame: 8, x: 80, y: 10, w: 150, h: 150, vx: 700, life: 110, look: 'dragon', pierce: true,
      // 打中后缠住对手：八下，一下比一下高，最后一下把人掀上天，落地前还能追打
      hits: { count: 8, gap: 6, damage: 22, hitstun: 22, lift: 660, carry: 300 },
    },
    damage: 100, hitstun: 0, blockstun: 22, level: 'mid', knockdown: true, launch: true, launchVy: 1200, launchVx: 160, anim: 'sp_fireball',
    sound: { swing: 'whoosh_fire', hit: 'hit_fire', projectile: 'projectile_fire' },
  },
  {
    id: 'su_quake', name: '铁山崩', stance: 'stand', ...HEAVY, special: true, super: 1, hitstop: 18,
    motion: { input: '214214', button: 'K', window: 28 },
    startup: 6, active: 6, recovery: 34,
    invuln: [0, 12],
    advance: { from: 0, to: 10, vx: 900 },
    hitboxes: [{ x: 20, y: 20, w: 100, h: 140 }],
    hurtExtend: { x: 10, y: 30, w: 80, h: 120 },
    damage: 290, hitstun: 0, blockstun: 24, level: 'mid', knockdown: true, push: 1800,
    sound: { hit: 'hit_metal' },
  },

  // ---------------- 第二批：装备组合解锁。动画借用已有片段（按帧数据自动拉伸）
  {
    // 手里剑：甩手打出一枚，快、远、伤害低、收招短。占「场上只能有一个自己的飞行道具」的名额
    id: 'sp_shuriken', name: '手里剑', stance: 'stand', ...LIGHT, special: true,
    motion: { input: '214', button: 'P', window: 12 },
    startup: 8, active: 1, recovery: 20,
    hitboxes: [],
    projectile: { frame: 7, x: 64, y: 100, w: 28, h: 28, vx: 1200, life: 80, look: 'star' },
    damage: 40, hitstun: 15, blockstun: 10, level: 'mid', hitstop: 6,
    sound: { projectile: 'projectile_wind' },
  },
  {
    // 空中手里剑：斜着往下打一枚，落地就没了。空中普通技碰到对手后可以取消接；有「风舞」时一跳能放好几次
    id: 'sp_shuriken_air', name: '空中手里剑', stance: 'air', ...LIGHT, special: true,
    motion: { input: '214', button: 'P', window: 12 },
    startup: 6, active: 1, recovery: 14,
    hitboxes: [],
    projectile: { frame: 5, x: 50, y: 60, w: 26, h: 26, vx: 950, vy: -750, life: 60, look: 'star' },
    damage: 35, hitstun: 14, blockstun: 9, level: 'mid', hitstop: 6,
    sound: { projectile: 'projectile_wind' },
  },
  {
    // 炎弹：空中朝斜下方的地面打出一发火球，反冲把自己往后上方推开一段（打完就拉开距离）。
    // 占「场上只能有一个自己的飞行道具」的名额，和地上的波动共用；碰到地面就没了
    id: 'sp_flamebullet', name: '炎弹', stance: 'air', ...HEAVY, special: true, magic: true, hpScale: true, hitstop: 9,
    motion: { input: '236', button: 'P', window: 12 },
    startup: 7, active: 1, recovery: 16,
    hitboxes: [],
    leap: { frame: 7, vx: -650, vy: 520 },
    projectile: { frame: 6, x: 46, y: 50, w: 40, h: 40, vx: 760, vy: -880, life: 60 },
    damage: 70, hitstun: 20, blockstun: 12, level: 'high', anim: 'sp_shuriken_air',
    sound: { swing: 'whoosh_fire', hit: 'hit_fire', projectile: 'projectile_fire' },
  },
  {
    // 回身踢：空中往身后踹一脚（跳过对手头顶之后打他背后）。打中后自己转过来、对手被踢得背对自己，落地还能接着打
    id: 'sp_backkick', name: '回身踢', stance: 'air', ...HEAVY, special: true,
    motion: { input: '421', button: 'K', window: 12 },
    startup: 6, active: 8, recovery: 8,
    hitboxes: [{ x: -100, y: 14, w: 72, h: 46 }],
    reverse: true, turnFoe: true,
    damage: 70, hitstun: 26, blockstun: 12, level: 'high', hitstop: 10, push: 300,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 背刺：空中 ← + 拳。一出手就转身（跳过对手头顶以后），转回来抡手往下锤；打中后往对手那边贴过去，落地好接着打
    id: 'sp_backstab', name: '背刺', stance: 'air', ...HEAVY,
    command: { dir: 4, button: 'LP' },
    startup: 6, active: 6, recovery: 8,
    turnAround: true,
    closeIn: { vx: 700, gap: 50 },
    hitboxes: [{ x: 18, y: 24, w: 52, h: 52 }],
    damage: 60, hitstun: 30, blockstun: 12, level: 'high', hitstop: 9, push: 200,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 替身：原地隐身一秒（闪避：打击和飞行道具都打不到，会被投），一个和自己一样的替身往前大跳。
    // 替身落地或被打中就变成树枝；被打中时炸开，炸到附近的对手。第 20 帧起可以随时取消现身出招。花半格能量
    id: 'sp_substitute', name: '替身', stance: 'stand', hitstop: 0, push: 0, special: true,
    motion: { input: '421', button: 'K', window: 12 },
    startup: 2, active: 1, recovery: 59,
    hitboxes: [],
    evade: { frames: [1, 60] }, vanish: [1, 61],
    decoy: { kind: 'sub', frame: 1 }, freeFrom: 20, cost: 500,
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
    sound: { swing: 'whoosh_light' },
  },
  {
    // 替身被打中时的爆炸（不是能出的招，只给 logic/decoys.ts 用）
    id: 'fx_sub_blast', name: '替身爆炸', stance: 'stand', ...HEAVY, hitstop: 10,
    startup: 1, active: 1, recovery: 1,
    hitboxes: [],
    damage: 70, hitstun: 0, blockstun: 16, level: 'mid', knockdown: true, push: 900,
    sound: { hit: 'hit_fire' },
  },
  {
    // 腕炮直拳（腕炮替换站重拳）：拳击后手直拳的帧数据，踏步打出去，拳套同时喷出一个身位长的拳风（fx_wrist_blast），两段。
    // 动作用自己的片段 s_hp_wrist（出拳期间不受站姿影响）
    id: 's_hp_wrist', name: '腕炮直拳', stance: 'stand', ...HEAVY, push: 900, anim: 's_hp_wrist',
    startup: 10, active: 3, recovery: 18,
    advance: { from: 3, to: 10, vx: 500 },
    hitboxes: [{ x: 50, y: 98, w: 54, h: 28 }],
    hurtExtend: { x: 30, y: 98, w: 60, h: 28 },
    damage: 80, hitstun: 23, blockstun: 18, level: 'mid', specialCancel: true, armor: true,
    extraShot: { move: 'fx_wrist_blast' },
    sound: { hit: 'hit_metal' },
  },
  {
    // 腕炮的拳风（不是能出的招，腕炮直拳的附加飞行道具，见 extraShot）：拳头前面喷出一个身位长的拳风，很快就散
    id: 'fx_wrist_blast', name: '腕炮喷射', stance: 'stand', ...LIGHT, hitstop: 6, push: 400,
    startup: 1, active: 1, recovery: 1,
    hitboxes: [],
    projectile: { frame: 0, x: 0, y: 0, w: 56, h: 26, vx: 500, life: 9, look: 'gust', free: true },
    damage: 35, hitstun: 16, blockstun: 10, level: 'mid',
    sound: { projectile: 'jump_jet', hit: 'hit_heavy' },
  },
  {
    // 自动飞弹（不是能出的招，被动 auto_missile 每个雷达周期放一枚，见 sim.ts 的 autoSkills）：不占名额、不和别的飞行道具相撞
    id: 'fx_auto_missile', name: '自动飞弹', stance: 'stand', ...LIGHT, hitstop: 8, push: 500,
    startup: 1, active: 1, recovery: 1,
    hitboxes: [],
    projectile: { frame: 0, x: 24, y: 118, w: 24, h: 10, vx: 1000, vy: -90, life: 70, look: 'missile', free: true },
    damage: 45, hitstun: 18, blockstun: 12, level: 'mid',
    sound: { projectile: 'projectile', hit: 'hit_fire' },
  },
  {
    // 肩炮：肩上的发射架连射两枚小导弹，略往下斜着飞（蹲着的也打得到）
    id: 'sp_shoulder_cannon', name: '肩炮', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '236', button: 'P', window: 12 },
    startup: 14, active: 1, recovery: 26,
    hitboxes: [],
    projectile: {
      frame: 13, x: 24, y: 118, w: 24, h: 10, vx: 1000, vy: -90, life: 70, look: 'missile',
      volley: { count: 2, gap: 5, damage: 35, hitstun: 14, dy: 10 },
    },
    damage: 45, hitstun: 18, blockstun: 12, level: 'mid', hitstop: 8, anim: 'sp_shoulder_cannon',
    sound: { projectile: 'projectile', hit: 'hit_fire' },
  },
  {
    // 天地摔（投技超必杀，1 格）：抓住对手，推进器全开，举着人原地转着圈冲到高处，在最高处把人往前方扔出去。
    // 碎岳投的喷气升级版：只能喷一次时伤害和抓取距离跟碎岳投一样；起手无敌、不能拆；喷射的次数每多一次（背包 + 腿甲），伤害 +20%
    id: 'su_skyfall', name: '天地摔', stance: 'stand', hitstop: 18, push: 0, special: true, super: 1,
    motion: { input: '63214', button: 'K', window: 30 },
    startup: 8, active: 3, recovery: 40,
    invuln: [0, 6],
    hitboxes: [], grab: { range: 92, noTech: true, hold: 42, release: { x: 70, y: 330 } },
    damage: 330, hitstun: 0, blockstun: 0, level: 'mid', knockdown: true, launchVy: 200, launchVx: 1800, jetBonus: 20,
    sound: { swing: 'jump_jet', hit: 'hit_metal' },
  },
  {
    // 过载：花一格能量，动力甲的伺服全开 20 秒，移动速度按一半重量算（越重提速越多；跳跃、被打飞照旧按原重量）；
    // 结束时自检修复，各部位装备回复 20% 耐久
    id: 'sp_overload', name: '过载', stance: 'stand', hitstop: 0, push: 0, special: true,
    motion: { input: '214', button: 'P', window: 12 },
    startup: 12, active: 1, recovery: 14,
    hitboxes: [], overload: { frame: 11, life: 1200, pct: 50, repair: 20 }, cost: 1000,
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid', anim: 'sp_parry',
    sound: { swing: 'jump_jet' },
  },
  {
    // 分身的一拳（不是能出的招，只给 logic/decoys.ts 用）
    id: 'fx_clone_punch', name: '分身乱拳', stance: 'stand', ...LIGHT, hitstop: 3, super: 2,
    startup: 1, active: 1, recovery: 1,
    hitboxes: [{ x: 18, y: 60, w: 70, h: 70 }],
    damage: 24, hitstun: 14, blockstun: 10, level: 'mid', push: 150,
  },
  {
    id: 'sp_divekick', name: '鹰落踢', stance: 'air', ...HEAVY, special: true,
    motion: { input: '236', button: 'K', window: 12 },
    startup: 6, active: 40, recovery: 4,
    dive: { vx: 850, vy: 1100 },
    hitboxes: [{ x: 26, y: -8, w: 46, h: 36 }],
    damage: 70, hitstun: 16, blockstun: 10, level: 'high', hitstop: 9, anim: 'j_lk',
  },
  {
    id: 'sp_parry', name: '铁壁', stance: 'stand', hitstop: 0, push: 0, special: true, wield: true,
    motion: { input: '421', button: 'P', window: 12 },
    startup: 2, active: 16, recovery: 18,
    hitboxes: [], parry: [1, 16],
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
  },
  {
    // 抱摔：拦腰抱住，向后弓身把人从头顶甩过去，砸在自己身后（换边）
    id: 'sp_suplex', name: '抱摔', stance: 'stand', hitstop: 10, push: 0, special: true,
    motion: { input: '63214', button: 'P', window: 18 },
    startup: 6, active: 3, recovery: 36,
    hitboxes: [], grab: { range: 86, noTech: true, back: true, hold: 20, release: { x: -62, y: 60 } },
    damage: 190, hitstun: 0, blockstun: 0, level: 'mid', knockdown: true, launchVy: -700, launchVx: 150,
  },
  {
    // 扑袭（空中必杀技）：跳到离地 110 像素以上才放得出来（小跳够不着，落地马上起跳也得等一会儿，接不成无限连），
    // 先悬在空中往后扇翅膀蓄力半秒（30 帧，这段时间不动、照样挨打，看到了能对空、能走开），
    // 再往前上方弹出去、双爪朝前扑下来。是跳攻，站着防得住、蹲着防不住；人在空中，对空能打下来。
    // 碰到对手只有轻拳的伤害，一手按住对手的头往前翻一整圈越过去，落在身后；对手被扑得重重往后一仰（长硬直），
    // 背对着落地的你，正好接着打背后。打空落地有硬直
    id: 'sp_pounce', name: '扑袭', stance: 'air', special: true, hitstop: 8, push: 0,
    motion: { input: '63214', button: 'K', window: 18 },
    startup: 34, active: 40, recovery: 6,
    minHeight: 110,
    leap: { frame: 30, vx: 680, vy: 420, landing: 14, hover: true },
    passThrough: [30, 90],
    vault: { frames: 18, gap: 46 },
    hitboxes: [{ x: 0, y: -30, w: 46, h: 72 }],
    damage: 30, hitstun: 40, blockstun: 12, level: 'high',
    sound: { swing: 'whoosh_light', hit: 'hit_claw' },
  },
  {
    id: 'cmd_slide', name: '滑铲', stance: 'crouch', ...HEAVY,
    command: { dir: 3, button: 'HK' },
    startup: 8, active: 10, recovery: 18,
    advance: { from: 2, to: 17, vx: 700 },
    hitboxes: [{ x: 40, y: 0, w: 56, h: 24 }],
    hurtExtend: { x: 20, y: 0, w: 70, h: 26 },
    damage: 70, hitstun: 0, blockstun: 12, level: 'low', knockdown: true, anim: 'c_hk',
  },
  {
    id: 'cmd_shoulder', name: '铁山靠', stance: 'stand', ...HEAVY, push: 1200,
    command: { dir: 6, button: 'HK' },
    startup: 14, active: 5, recovery: 16,
    advance: { from: 4, to: 18, vx: 600 },
    hitboxes: [{ x: 26, y: 70, w: 48, h: 70 }],
    hurtExtend: { x: 10, y: 70, w: 50, h: 70 },
    damage: 95, hitstun: 22, blockstun: 20, level: 'mid', armor: true,
  },
  {
    // 回受（空手道 + 魔 14 + 敏 15 + 力 20）：双手在身前画圈回收、架住一秒（第 1~60 帧），
    // 期间打过来的打击和飞行道具被吸收，吸到一下就马上出手（跳到第 60 帧，出手前的几帧还能再吸一下，最多两下），
    // 双手往前推出一团大波动，一直飞到场边（射程无限），不会被别的飞行道具抵消、还会把它们打掉。
    // 基础伤害和波动一样（魔法招式），每吸收一下伤害 +50%。架势期间会被投；什么都没吸到也要架满一秒，打空收招长
    id: 'sp_mawashi', name: '回受', stance: 'stand', ...HEAVY, special: true, magic: true,
    motion: { input: '214', button: 'P', window: 12 },
    startup: 66, active: 1, recovery: 24,
    absorb: { frames: [1, 64], max: 2, bonus: 50, release: 60 },
    hitboxes: [],
    projectile: { frame: 65, x: 64, y: 50, w: 66, h: 90, vx: 1100, life: 140, pierce: true, unstoppable: true, always: true },
    damage: 60, hitstun: 26, blockstun: 16, level: 'mid', hitstop: 10,
    sound: { swing: 'whoosh_fire', hit: 'hit_fire', projectile: 'projectile_fire' },
  },
  // ---------------- BOSS 大师马（太极）的必杀技：风格照最老版的回受——延迟出手，出手前吸收打过来的攻击、吸到就加伤害。
  // 门槛是 80~100 的力 / 敏，只有大师马那一身 BOSS 装备凑得到（普通装备全身加起来不到 50）。
  // 连段：普通技 → 连鞭（站重拳）→ 三鞭（→ + 轻拳，连携小技，拉近）→ 四鞭（236P）
  {
    // 接化发（敏 100）：站姿伸出去的那只手在身前慢慢画圈一秒（第 1~60 帧），期间打过来的打击和飞行道具被吸收（最多两下），
    // 画圈时按着前 / 后可以照走路的速度挪步。吸到一下就马上收手推掌（跳到第 61 帧，4 帧后气浪出手）；什么都没吸到要画满一秒。
    // 双掌推出一团白色气浪，飞一个半身位多就散；吸到的那一下让气浪伤害 +50%。架势会被投，打空收招长
    id: 'sp_jiehuafa', name: '接化发', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '214', button: 'P', window: 12 },
    startup: 66, active: 1, recovery: 30,
    absorb: { frames: [1, 60], max: 1, bonus: 50, walk: true, release: 61 },
    hitboxes: [],
    projectile: { frame: 65, x: 60, y: 50, w: 80, h: 90, vx: 1000, life: 24, pierce: true, always: true, look: 'qi' },
    damage: 90, hitstun: 26, blockstun: 16, level: 'mid', hitstop: 11, push: 900,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy', projectile: 'projectile_wind' },
  },
  {
    // 五鞭（力 100 + 敏 100）：张开双臂旋身往前转一整圈、往前两个身位（第 0~22 帧），转回正面打出单鞭（第 23 帧起判定）。
    // 转的时候能吸收三下打击 / 飞行道具（不掉血、不打断，照样往前转），每吸一下伤害 +30%。打中击倒。
    // 四鞭打中后可以直接取消接五鞭（一键连招的最后一下）：发生 24 帧在四鞭的 45 帧踉跄里
    id: 'sp_wubian', name: '五鞭', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '63214', button: 'P', window: 18 },
    startup: 24, active: 5, recovery: 22,
    advance: { from: 0, to: 22, vx: 545 },
    absorb: { frames: [1, 22], max: 3, bonus: 30, keep: true },
    hitboxes: [{ x: 30, y: 80, w: 70, h: 50 }],
    damage: 150, hitstun: 30, blockstun: 18, level: 'mid', hitstop: 13, push: 1000, knockdown: true,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 四鞭（力 90 + 敏 90，236P）：沉身蓄力（第 8 帧按住出招的键停住，最多 30 帧 = 半秒），往前跨一大步打出单鞭，
    // 够到身前三个身位（约 180 像素：跨出 70 + 判定到 110）。蓄满不能防御、伤害 +60。打中对手长时间踉跄（45 帧），好追击；
    // 碰到对手后可以取消接五鞭（一键连招：连鞭 → 三鞭 → 四鞭 → 五鞭击倒）。收招短，打空也不太亏
    id: 'sp_sibian', name: '四鞭', stance: 'stand', ...HEAVY, special: true, cancelTo: ['sp_wubian'],
    motion: { input: '236', button: 'P', window: 12 },
    startup: 15, active: 4, recovery: 14,
    charge: { at: 8, full: 30, damage: 60 },
    advance: { from: 9, to: 14, vx: 1400 }, repeatKnockdown: true,
    hitboxes: [{ x: 40, y: 80, w: 70, h: 50 }],
    // 打中 45 帧长硬直（够取消接五鞭、也够接普通技）；同一连段里第二次打中直接击倒，所以没有无限连
    damage: 120, hitstun: 45, blockstun: 18, level: 'mid', hitstop: 12, push: 700,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 三鞭（敏 100 + 力 80，→ + 轻拳，把太极的崩掌换掉）：往前小跳一步（和后跳差不多远，方向相反），远侧的手举过头顶、落下来单手下劈。
    // 劈下来的是中段（必须站着防）；打中把对手往自己这边拉近。是连携小技：接在普通技后面，再取消接四鞭等必杀技
    id: 'sp_sanbian', name: '三鞭', stance: 'stand', ...HEAVY, chain: true, specialCancel: true,
    command: { dir: 6, button: 'LP' },
    startup: 14, active: 4, recovery: 23,
    advance: { from: 2, to: 12, vx: 600 },
    hitboxes: [{ x: 40, y: 88, w: 60, h: 54 }],
    damage: 90, hitstun: 24, blockstun: 14, level: 'high', hitstop: 11, push: -700,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 连鞭（敏 90 + 力 90，把太极的站重拳换掉）：远侧的手往后一拉、甩出去，先打上段（头的高度，蹲下躲得开），再往下甩打中段（胸口）。
    // 甩手带鞭风：判定比手多够到 20 像素。碰到对手后可以取消接三鞭（→ + 轻拳）和必杀技
    id: 's_hp_lianbian', name: '连鞭', stance: 'stand', ...HEAVY, specialCancel: true,
    startup: 8, active: 9, recovery: 28,
    multi: { count: 2, gap: 6, damage: 55 },
    hitboxes: [{ x: 50, y: 133, w: 62, h: 30 }],
    boxSteps: [{ from: 13, boxes: [{ x: 36, y: 70, w: 62, h: 40 }] }],
    damage: 55, hitstun: 22, blockstun: 14, level: 'mid', hitstop: 11, push: 800,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 雷附（超必杀 1 格，214214P，全身雷标签 ≥ 5，大师马）：不打人。沉身把气收到胸前、双手往上一托，全身冒电光，
    // 30 秒内移动速度 +10%，打中的攻击带雷、伤害 +10%（冒电火花）。起手无敌；变身中再放，时间重新算满（不叠加）
    id: 'su_leifu', name: '雷附', stance: 'stand', hitstop: 0, push: 0, special: true, super: 1,
    motion: { input: '214214', button: 'P', window: 28 },
    startup: 14, active: 1, recovery: 18,
    invuln: [0, 26],
    hitboxes: [],
    awaken: { frame: 13, life: 1800, cut: 0, speedPct: 10, dmgPct: 10, refresh: true },
    damage: 0, hitstun: 0, blockstun: 0, level: 'mid',
    sound: { swing: 'whoosh_heavy' },
  },
  // ---------------- 混元太极（玩家版太极，站姿太极 + 敏 24 + 耐 24）：大师马几招的弱化版，动作借大师马的片段（按三段帧数拉伸）
  {
    // 化劲推手（214P，参考接化发）：画圈时间短（第 1~40 帧），只吸一下，吸到马上推掌，气浪伤害 +30%；画圈时不能走，气浪飞得更近
    id: 'sp_huajin', name: '化劲推手', stance: 'stand', ...HEAVY, special: true, anim: 'sp_jiehuafa',
    motion: { input: '214', button: 'P', window: 12 },
    startup: 46, active: 1, recovery: 28,
    absorb: { frames: [1, 40], max: 1, bonus: 30, release: 41 },
    hitboxes: [],
    projectile: { frame: 45, x: 60, y: 50, w: 70, h: 80, vx: 1000, life: 16, pierce: true, always: true, look: 'qi' },
    damage: 80, hitstun: 24, blockstun: 14, level: 'mid', hitstop: 10, push: 800,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy', projectile: 'projectile_wind' },
  },
  {
    // 单鞭（236P，参考四鞭）：转身跨步打出单鞭，够到约两个身位；不能蓄力、不能破防；打中中等踉跄（+9），打中后可以取消接云手
    id: 'sp_danbian', name: '单鞭', stance: 'stand', ...HEAVY, special: true, anim: 'sp_sibian', cancelTo: ['sp_yunshou'],
    motion: { input: '236', button: 'P', window: 12 },
    startup: 13, active: 4, recovery: 16,
    advance: { from: 8, to: 12, vx: 1000 },
    hitboxes: [{ x: 40, y: 80, w: 60, h: 50 }],
    damage: 90, hitstun: 28, blockstun: 16, level: 'mid', hitstop: 11, push: 600,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 云手（63214P，参考五鞭）：旋身往前一个身位，转的时候吸一下打击 / 飞行道具（不掉血、不打断），伤害 +20%；打中击倒
    id: 'sp_yunshou', name: '云手', stance: 'stand', ...HEAVY, special: true, anim: 'sp_wubian',
    motion: { input: '63214', button: 'P', window: 18 },
    startup: 20, active: 5, recovery: 24,
    advance: { from: 0, to: 18, vx: 450 },
    absorb: { frames: [1, 18], max: 1, bonus: 20, keep: true },
    hitboxes: [{ x: 30, y: 80, w: 64, h: 50 }],
    damage: 110, hitstun: 28, blockstun: 16, level: 'mid', hitstop: 12, push: 900, knockdown: true,
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },
  {
    // 通臂劈（623P，站姿太极 + 耐 30 + 敏 20，混元太极的对空技）：先沉身蹲下蓄力，前手往后抡一整圈、从头顶劈到身前，
    // 手刀划出一道月牙。像升龙：起手无敌、打中把人挑上天，被防 / 打空收招长；发生比升龙慢（蹲下要时间），伤害低一点
    id: 'sp_tongbi', name: '通臂劈', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '623', button: 'P', window: 14 },
    startup: 8, active: 8, recovery: 24,
    invuln: [0, 9],
    hitboxes: [{ x: -6, y: 80, w: 70, h: 136 }],
    hurtExtend: { x: 0, y: 100, w: 50, h: 110 },
    damage: 110, hitstun: 0, blockstun: 14, level: 'mid', launch: true, hitstop: 13,
    sound: { swing: 'whoosh_heavy', hit: 'hit_slash' },
  },
  {
    // 骨头踢（空手道 + 力 22 + 敏 15）：往前上方跳起来、一条腿笔直蹬出去，整个飞行过程脚上一直有判定，
    // 打中把人高高踢上天、往前推得不远，自己落地快，正好追上去接对空。
    // 飞着的时候挨打不倒地，只吃一记轻拳那么长的硬直、照常落下来（和对手对攻：换血之后落地还能接着打）。
    // 是跳攻，站着防得住；被防、踢空落地有硬直。
    // 起跳前先蹲下蓄力（第 0~9 帧还在地上、照常挨打），发生 14 帧比轻拳的命中硬直（13）长，轻拳取消接不上
    id: 'sp_bonekick', name: '骨头踢', stance: 'stand', ...HEAVY, special: true,
    motion: { input: '214', button: 'K', window: 12 },
    startup: 14, active: 34, recovery: 4,
    // 踢的那条腿抬得高（脚在离地约 125 像素），所以跳得低、平、快：最高点只离地 43 像素，脚还够得着站着的对手的头胸
    leap: { frame: 10, vx: 850, vy: 800, landing: 14 },
    tough: { frames: [10, 52], stun: 13 },
    hitboxes: [{ x: 30, y: 84, w: 66, h: 50 }],
    damage: 90, hitstun: 0, blockstun: 14, level: 'high', launch: true, launchVy: 1650, launchVx: 160,
    sound: { swing: 'whoosh_heavy' },
  },
];

export const MOVES: Record<string, MoveData> = Object.fromEntries(localize(list, EN_MOVES).map((m) => [m.id, m]));

/** 中文原版（出厂数据的正本）：全服修改按它比对，和界面语言无关。中文模式下就是 MOVES 里的同一批对象 */
export const MOVES_ZH: Readonly<Record<string, MoveData>> = Object.fromEntries(list.map((m) => [m.id, structuredClone(m)]));

/**
 * 可用的搓招指令，按检测优先级排列：长指令先于短指令，623/421 先于 236/214
 * （6236 两者都匹配时优先升龙）。角色构成里的必杀技列表按这个顺序排好（见 build.ts）。
 */
export const MOTIONS: readonly string[] = ['236236', '214214', '41236', '63214', '623', '421', '236', '214'];

/** 搓招指令的输入窗口（帧）：指令越长给的时间越多 */
export function motionWindow(input: string): number {
  // 按键盘的正常速度每个方向大约 5~6 帧：四分之一圈 15 帧、半圈 30 帧、两次四分之一圈 40 帧。
  // 输入历史要比最长的窗口 + 按键缓冲还长（logic/input.ts INPUT_HISTORY）。
  // 招式数据里写的 window 比这个小时按这个算（见 sim.ts motionOk），所以老数据也跟着放宽
  return input.length >= 6 ? 40 : input.length > 3 ? 30 : 15;
}

/** 默认普通技表。装备可以通过技能规则替换其中的位置（build.normals）。 */
export const MOVE_TABLE: NormalTable = {
  stand: { LP: 's_lp', HP: 's_hp', LK: 's_lk', HK: 's_hk' },
  crouch: { LP: 'c_lp', HP: 'c_hp', LK: 'c_lk', HK: 'c_hk' },
  air: { LP: 'j_lp', HP: 'j_hp', LK: 'j_lk', HK: 'j_hk' },
};

export function moveTotal(m: MoveData): number {
  return m.startup - 1 + m.active + m.recovery;
}

export function isActiveFrame(m: MoveData, frame: number): boolean {
  return frame >= m.startup - 1 && frame < m.startup - 1 + m.active;
}

export function movePhase(m: MoveData, frame: number): 'startup' | 'active' | 'recovery' {
  if (frame < m.startup - 1) return 'startup';
  return isActiveFrame(m, frame) ? 'active' : 'recovery';
}

export function normalAt(table: NormalTable, slot: NormalSlot): string {
  const [stance, button] = slot.split('.') as [Stance, ButtonName];
  return table[stance]?.[button];
}

/** 在默认表上应用替换 */
export function normalTable(overrides: Partial<Record<NormalSlot, string>> = {}, base: Record<string, MoveData> = MOVES): NormalTable {
  const t: NormalTable = structuredClone(MOVE_TABLE);
  for (const [slot, id] of Object.entries(overrides)) {
    const [stance, button] = slot.split('.') as [Stance, ButtonName];
    if (base[id] && t[stance]?.[button]) t[stance][button] = id;
  }
  return t;
}

/**
 * 依次应用修正，返回被改过的招式（招式 id → 新数据）。修正作用在替换之后的按键表上，
 * 多条修正命中同一招式时叠加。
 */
export function modifyMoves(
  table: NormalTable,
  mods: readonly MoveMod[],
  base: Record<string, MoveData> = MOVES,
): Record<string, MoveData> {
  const out: Record<string, MoveData> = {};
  const int = (v: number | undefined) => Math.trunc(v ?? 0);
  for (const mod of mods) {
    const ids = new Set([...mod.targets.map((t) => normalAt(table, t)), ...(mod.moves ?? [])].filter((id) => base[id]));
    for (const id of ids) {
      const m = (out[id] ??= structuredClone(base[id]));
      const reach = int(mod.reach);
      if (reach) {
        m.hitboxes = m.hitboxes.map((b) => ({ ...b, w: Math.max(4, b.w + reach) }));
        if (m.hurtExtend) m.hurtExtend = { ...m.hurtExtend, w: Math.max(4, m.hurtExtend.w + Math.trunc(reach / 2)) };
      }
      const weapon = mod.weapon === undefined ? reach : int(mod.weapon);
      if (weapon) m.weapon = Math.max(0, (m.weapon ?? 0) + weapon);
      m.startup = Math.min(60, Math.max(1, m.startup + int(mod.startup)));
      m.recovery = Math.min(90, Math.max(2, m.recovery + int(mod.recovery)));
      m.damage = Math.max(1, m.damage + int(mod.damage));
      if (mod.wield) m.wield = true;
      if (mod.anim) m.anim = mod.anim;
      if (mod.sound) m.sound = { ...m.sound, ...mod.sound };
      if (mod.extraShot) m.extraShot = { ...mod.extraShot };
    }
  }
  return out;
}
