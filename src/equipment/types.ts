import type { SoundCue } from '../audio/presets';
import type { Stats } from '../logic/build';
import { tr } from '../i18n/lang';

/**
 * 装备部位（玩家视角）。一个部位的装备可以贴到多个骨骼插槽上，例如「手」→ hand_L + hand_R。
 * 最后三个是「外观」部位，只改样子、不带属性和标签（见 COSMETIC_SLOTS）：
 * - face 脸：头本身的图（带表情图），代替用代码画的头。男女老少的差别主要在这里，和躯体、体型随便搭
 * - hair 发型：贴在头上的头发，代替角色自带的头发；戴了罩住整个头的头盔就不画
 * - skin 躯体：脖子以下的身体的图，部件用图层 'body'，代替那一段用代码画的身体（没给图的部位照旧用代码画）。
 *   和装备一样跟着体型收细、跟着体格变宽，所以同一套躯体配哪种体型都行
 */
export type EquipSlot = 'head' | 'torso' | 'back' | 'arms' | 'hands' | 'legs' | 'feet' | 'face' | 'hair' | 'skin';

export const EQUIP_SLOTS: readonly { id: EquipSlot; name: string }[] = [
  { id: 'head', name: tr('头', 'Head') },
  { id: 'torso', name: tr('身体', 'Body') },
  { id: 'back', name: tr('后背', 'Back') },
  { id: 'arms', name: tr('手臂', 'Arms') },
  { id: 'hands', name: tr('手', 'Hands') },
  { id: 'legs', name: tr('腿', 'Legs') },
  { id: 'feet', name: tr('足', 'Feet') },
  { id: 'face', name: tr('脸', 'Face') },
  { id: 'hair', name: tr('发型', 'Hair') },
  { id: 'skin', name: tr('躯体', 'Physique') },
];

/** 外观部位：只改样子。属性一律是 0、没有标签（sanitizeItem 强制），不进爬塔掉落 */
export const COSMETIC_SLOTS: ReadonlySet<string> = new Set<EquipSlot>(['face', 'hair', 'skin']);
/**
 * BOSS 装备的标签：只给 BOSS 角色（data/kits.ts 的 BOSS_KITS）穿的内置装备，数值远高于爬塔的极品。
 * 玩家选不到——配装面板、外观面板、爬塔掉落、装备编辑器都不列；存档、分享、自定义装备、联机对方发来的装备
 * 里带这个标签的一律去掉（sanitizeItem），所以只有内置的才算
 */
export const BOSS_TAG = 'boss';
export const isBossItem = (it: { tags: readonly string[] }): boolean => it.tags.includes(BOSS_TAG);

/** 带属性和标签的 7 个装备部位 */
export const GEAR_SLOT_LIST = EQUIP_SLOTS.filter((s) => !COSMETIC_SLOTS.has(s.id));

/**
 * 表情：角色当前在干什么。部件写了 faces 的，这时候换成对应的图（没写的表情用平时的图）
 * attack 出招中 / hurt 挨打、被抓 / down 倒地、被打败 / win 赢了摆胜利动作
 */
/**
 * 造型：同一个部件在不同动作里的样子。手：平时的图是握拳，open = 张开（掌法、挨打、倒地、胜利），grip = 握着武器；
 * 脚：平时的图是平踩，point = 脚背绷直（踢腿、腾空）。哪个时候用哪个由渲染器定（render/shapes.ts），纯表现
 */
export type PartShape = 'open' | 'grip' | 'point';
export const PART_SHAPES: readonly PartShape[] = ['open', 'grip', 'point'];

/** 一个造型的几张图：侧面、45 度，以及它们的内侧图（见 EquipPart.imageIn） */
export interface PartShapeImages {
  image: string;
  image45?: string;
  imageIn?: string;
  image45In?: string;
}

export type Mood = 'attack' | 'hurt' | 'down' | 'win';
export const MOODS: readonly { id: Mood; name: string }[] = [
  { id: 'attack', name: tr('出招', 'Attacking') },
  { id: 'hurt', name: tr('挨打', 'Hurt') },
  { id: 'down', name: tr('倒地', 'Down') },
  { id: 'win', name: tr('胜利', 'Victory') },
];

/** 骨骼插槽的中文名（编辑器用） */
export const SKELETON_SLOT_NAMES: Record<string, string> = {
  head: tr('头', 'Head'),
  neck: tr('脖子', 'Neck'),
  torso: tr('躯干', 'Torso'),
  pelvis: tr('腰', 'Waist'),
  back: tr('后背', 'Back'),
  upper_arm_R: tr('上臂（前）', 'Upper arm (front)'),
  forearm_R: tr('前臂（前）', 'Forearm (front)'),
  hand_R: tr('手（前）', 'Hand (front)'),
  upper_arm_L: tr('上臂（后）', 'Upper arm (rear)'),
  forearm_L: tr('前臂（后）', 'Forearm (rear)'),
  hand_L: tr('手（后）', 'Hand (rear)'),
  thigh_R: tr('大腿（前）', 'Thigh (front)'),
  shin_R: tr('小腿（前）', 'Shin (front)'),
  foot_R: tr('脚（前）', 'Foot (front)'),
  thigh_L: tr('大腿（后）', 'Thigh (rear)'),
  shin_L: tr('小腿（后）', 'Shin (rear)'),
  foot_L: tr('脚（后）', 'Foot (rear)'),
};

/**
 * 贴在骨骼插槽上的一张图片。坐标系是骨骼局部空间：
 * +x 沿骨骼方向（关节 → 子关节），单位为世界像素。
 * 图片先以 pivot（图片像素）为原点，旋转 rotation 度、缩放 scale，再平移 offset。
 */
/**
 * 部件的 3D 模型（可选）。只有 3D 画法用（render/fighterView.ts，说明见 docs/fighter-3d-handoff.md）；
 * 2D 画法不看它，照旧画 image。一身装备的部件全都带模型时，这个角色才会用 3D 画
 */
export interface PartModel {
  /** 模型文件的地址（glTF 2.0 二进制 .glb；自制装备可以是 data: 地址） */
  url: string;
  /** 文件里用哪个节点（一个文件放一整套时用），不写 = 整个场景 */
  node?: string;
  /**
   * replace = 代替这一段身体的模型（手套代替手、胸甲代替躯干）；attach = 加挂在骨骼上、身体照画（披风、翅膀、背着的剑、头饰）。
   * 不写 = replace
   */
  mode?: 'replace' | 'attach';
}

export interface EquipPart {
  slot: string;
  image: string;
  /** 3D 模型（可选，见 PartModel）。图片仍然要有：2D 画法、图标、编辑器都用图片 */
  model?: PartModel;
  pivot: [number, number];
  offset: [number, number];
  rotation: number;
  scale: number;
  layer: EquipLayer;
  /**
   * 45 度图（可选）：角色转身、斜对着镜头时用它代替 image。画的是这件装备从斜前方看的样子，
   * 朝向和尺寸约定与 image 相同。不写就一直用 image
   */
  image45?: string;
  /** 45 度图的挂点，不写 = 和 pivot 相同 */
  pivot45?: [number, number];
  /**
   * 内侧图（可选，画布、挂点和 image 一样）：image 画的是朝外的那一面（手背、腿外侧），远离镜头的那一侧肢体
   * 露出来的其实是内侧（手心、腿内侧），有这张就用它。转过身去以后两侧对调，仍然是远侧的用内侧图。
   * 不写 = 两侧都用 image（分不出正反的部件不用写）。image45In = 内侧的 45 度图，不写就用 imageIn
   */
  imageIn?: string;
  image45In?: string;
  /** 同时贴到另一侧的对称插槽（_R ↔ _L） */
  symmetric?: boolean;
  /** 头部装备：整个罩住头（头盔、头巾），不画角色的莫西干，免得头发从头盔里戳出来 */
  hidesHair?: boolean;
  /** 推进器喷口（图片像素坐标）：喷射跳时从这些点往图片下方喷火 */
  thrusters?: [number, number][];
  /** 火焰方向：从图片 +y（往下）转多少度（顺时针为正）。不写 = 0，背包往下喷；腿上的喷口朝脚踝偏后写 -60 */
  thrustDir?: number;
  /**
   * 飘动（0~1，不写 = 不飘）：披风、长发、尾巴、飘带这类软的东西。角色移动、起跳、落下时，
   * 这张图从挂点往外逐段弯向「风」吹的方向，停下来晃两下回正。纯表现，不进模拟。1 = 最软
   */
  sway?: number;
  /**
   * 跟着大腿摆（可选，只对挂在骨盆 pelvis 上的部件有用）：裙片、衣摆、腰带这类盖住胯部的东西。
   * side = 'front' 跟着往前抬得最高的那条大腿，'back' 跟着往后摆得最远的那条；k = 跟多少（0 不动 ~ 1 完全跟着），
   * 绕胯关节转。带这个设置的部件画在靠镜头那条腿的上面、手臂的下面（k = 0 就是只要这个图层位置，比如腰带）
   */
  follow?: { side: 'front' | 'back'; k: number };
  /**
   * 扇动（0~1，不写 = 不动）：翅膀这类会扇的部件。出招时渲染器给一个扇动角度（扑袭蓄力时往后扇），
   * 这张图绕挂点转这么多（乘这个系数）。纯表现，不进模拟
   */
  flap?: number;
  /**
   * 动图：接在 image 后面循环播放的几帧（画布、挂点和 image 一样）。火苗、灯、转动的齿轮、飘的符纸这类小零件用。
   * 只在侧面播；斜对镜头时有 45 度图就停在 45 度图上。纯表现，不进模拟
   */
  frames?: string[];
  /** 动图每秒几帧（1~30，不写 = 8） */
  fps?: number;
  /**
   * 状态图：角色处在这个状态（出招 / 挨打 / 倒地 / 胜利）时用它代替 image / image45（画布、挂点和 image 一样）。
   * 头上的就是表情；别的部件也能用（出招时张开的爪、亮起来的核心、挨打时合上的翅膀）
   */
  faces?: Partial<Record<Mood, string>>;
  /** 状态图的 45 度版（画布、挂点和 image45 / pivot45 一样）：斜对镜头时用；没写的表情斜对镜头时还是用 faces 里的侧面图 */
  faces45?: Partial<Record<Mood, string>>;
  /**
   * 造型图（可选，画布、挂点和 image 一样）：手、脚这类在不同动作里样子不一样的部件用（见 PartShape）。
   * image45 = 这个造型的 45 度图，不写就侧面和 45 度都用 image。没给某个造型的图就用平时的图
   */
  shapes?: Partial<Record<PartShape, PartShapeImages>>;
  /** 这是发型部位的部件（整理绘制数据时标上，不用自己写）：戴了罩住整个头的头盔就不画 */
  hair?: boolean;
  /** 属性色描边的颜色（整理绘制数据时按装备的主属性标上，不用自己写，见 equipment/rim.ts） */
  rim?: string;
  /**
   * 轮廓图（衣服穿在身上时的完整外形，画布、挂点和 image 一样）：穿上后，同一根骨头上的躯体图（图层 body）
   * 在这件衣服盖到的那一段只画轮廓以内的部分，比衣服胖出来的裁掉；衣服没盖到的那一段照常画
   */
  cover?: string;
  /** 轮廓图管整张躯体图（胯：衣服没盖到的地方也裁掉） */
  coverAll?: boolean;
  /** 这个部件属于哪个部位的装备（整理绘制数据时标上，不用自己写；外观没有）：部位破坏按它找该换哪张图 */
  gear?: EquipSlot;
  /**
   * 破损图 / 崩坏图（可选，画布、挂点和 image 一样）：这个部位挨打多了以后用它代替 image。
   * 不写就由游戏自己在原图上啃出裂纹和缺口。纯表现，见 render/wear.ts
   */
  damaged?: string;
  broken?: string;
}

export interface ItemBio {
  /** 角色叫什么 */
  name: string;
  /** 一句话的定位 */
  tagline?: string;
  /** 简介 */
  blurb?: string;
}

export interface EquipItem {
  id: string;
  name: string;
  slot: EquipSlot;
  stats: Stats;
  /** M3 技能规则引擎按标签组合解锁技能；也决定默认的材质声音 */
  tags: string[];
  /** 指定声音（时机 → 音效 id），优先于标签材质和招式自带的声音 */
  sounds?: Partial<Record<SoundCue, string>>;
  parts: EquipPart[];
  /**
   * 绑定套装（只有躯体 skin 能带）：这个躯体原配的那几件——脸、发型，以及从身上拆下来单独成件的衣服
   *（部位 → 装备 id）。在配装面板里选这个躯体时整套一起穿上，之后每件都能单独换成别的，
   * 想恢复点「穿回原配」。不写 = 这个躯体没有原配
   */
  set?: Partial<Record<EquipSlot, string>>;
  /**
   * 手持形态：招式带 wield 标记（例如「大剑」修正后的站重拳）时，用这些部件代替 parts。
   * slot 写 'hand' 表示「出招的那只手」，绘制时换成 hand_R 或 hand_L。
   */
  wield?: EquipPart[];
  /**
   * 手持形态的变体（变形枪：步枪、炮）：招式写了 wieldForm 时，用这里同名的一组部件代替 wield。纯表现
   */
  forms?: Record<string, EquipPart[]>;
  /**
   * 助力（%）：穿着它时，全身**其他**装备的重量合计减这么多（向零取整，只减正的重量）。
   * 动力背包靠它：本身很重，背在一身重甲上反而更轻，背在轻装上只会更重。多件带助力时取最大的一件
   */
  carry?: number;
  /** 生产商 id（equipment/makers.ts）：只用来分类和筛选。不写 = 默认那家 */
  maker?: string;
  /** 玩家在编辑器里创建的装备 */
  custom?: boolean;
  /**
   * 角色简介（方案包带来的）：穿着这件时，选人界面上「我的配装」显示这个名字、定位和简介。
   * 和立绘一样只挂在一件上（脸 / 躯体 / 身体）
   */
  bio?: ItemBio;
  /**
   * 立绘：这一套角色的高清全身 / 半身图（3:4 竖图），选人界面和胜利画面上代替游戏里画出来的头像。
   * 只是一张展示用的图，和骨骼无关。全身哪件装备带了就用哪件的（先看外观，再看身体，然后按部位顺序）
   */
  art?: string;
}

export type Loadout = Partial<Record<EquipSlot, string>>;

/**
 * 图层：
 * - behind：整个角色的最底层（例如披风盖住背后、在所有肢体后面）
 * - under：只在本插槽的身体部件下面
 * - body：代替本插槽的身体部件（「外观」部位用：这一段身体不再用代码画，画这张图）
 * - over：只盖在本插槽的身体部件上（仍可能被之后绘制的肢体挡住）
 * - front：整个角色的最上层（例如披风搭在身前、盖住手臂）
 */
export type EquipLayer = 'behind' | 'under' | 'body' | 'over' | 'front';

export const EQUIP_LAYERS: readonly { id: EquipLayer; name: string }[] = [
  { id: 'behind', name: tr('最底层（整个角色后面）', 'Bottom (behind the whole fighter)') },
  { id: 'under', name: tr('本部位身体下面', 'Under this body part') },
  { id: 'body', name: tr('代替本部位的身体（外观用）', 'Replaces this body part (cosmetics)') },
  { id: 'over', name: tr('盖在本部位身体上', 'Over this body part') },
  { id: 'front', name: tr('最上层（整个角色前面）', 'Top (in front of the whole fighter)') },
];

/** 按骨骼插槽整理好的绘制数据 */
export type EquipView = Record<string, Record<EquipLayer, EquipPart[]>>;

export type WieldHand = 'hand_R' | 'hand_L';

/** 一个角色的全部外观：平时 + 两只手分别持武器时 */
export interface EquipViews {
  equip: EquipView;
  wield: Record<WieldHand, EquipView>;
  /** 手持形态的变体（EquipItem.forms）：形态名 → 两只手各一份。没有装备带变体时不写 */
  forms?: Record<string, Record<WieldHand, EquipView>>;
}
