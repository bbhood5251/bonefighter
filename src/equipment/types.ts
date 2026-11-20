import type { SoundCue } from '../audio/presets';
import type { Stats } from '../logic/build';

/** 装备部位（玩家视角）。一个部位的装备可以贴到多个骨骼插槽上，例如「手」→ hand_L + hand_R。 */
export type EquipSlot = 'head' | 'torso' | 'back' | 'arms' | 'hands' | 'legs' | 'feet';

export const EQUIP_SLOTS: readonly { id: EquipSlot; name: string }[] = [
  { id: 'head', name: '头' },
  { id: 'torso', name: '身体' },
  { id: 'back', name: '后背' },
  { id: 'arms', name: '手臂' },
  { id: 'hands', name: '手' },
  { id: 'legs', name: '腿' },
  { id: 'feet', name: '足' },
];

/** 骨骼插槽的中文名（编辑器用） */
export const SKELETON_SLOT_NAMES: Record<string, string> = {
  head: '头',
  neck: '脖子',
  torso: '躯干',
  pelvis: '腰',
  back: '后背',
  upper_arm_R: '上臂（前）',
  forearm_R: '前臂（前）',
  hand_R: '手（前）',
  upper_arm_L: '上臂（后）',
  forearm_L: '前臂（后）',
  hand_L: '手（后）',
  thigh_R: '大腿（前）',
  shin_R: '小腿（前）',
  foot_R: '脚（前）',
  thigh_L: '大腿（后）',
  shin_L: '小腿（后）',
  foot_L: '脚（后）',
};

/**
 * 贴在骨骼插槽上的一张图片。坐标系是骨骼局部空间：
 * +x 沿骨骼方向（关节 → 子关节），单位为世界像素。
 * 图片先以 pivot（图片像素）为原点，旋转 rotation 度、缩放 scale，再平移 offset。
 */
export interface EquipPart {
  slot: string;
  image: string;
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
  /** 同时贴到另一侧的对称插槽（_R ↔ _L） */
  symmetric?: boolean;
  /** 头部装备：整个罩住头（头盔、头巾），不画角色的莫西干，免得头发从头盔里戳出来 */
  hidesHair?: boolean;
  /** 推进器喷口（图片像素坐标）：喷射跳时从这些点往图片下方喷火 */
  thrusters?: [number, number][];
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
   * 手持形态：招式带 wield 标记（例如「大剑」修正后的站重拳）时，用这些部件代替 parts。
   * slot 写 'hand' 表示「出招的那只手」，绘制时换成 hand_R 或 hand_L。
   */
  wield?: EquipPart[];
  /** 玩家在编辑器里创建的装备 */
  custom?: boolean;
}

export type Loadout = Partial<Record<EquipSlot, string>>;

/**
 * 图层：
 * - behind：整个角色的最底层（例如披风盖住背后、在所有肢体后面）
 * - under：只在本插槽的身体部件下面
 * - over：只盖在本插槽的身体部件上（仍可能被之后绘制的肢体挡住）
 * - front：整个角色的最上层（例如披风搭在身前、盖住手臂）
 */
export type EquipLayer = 'behind' | 'under' | 'over' | 'front';

export const EQUIP_LAYERS: readonly { id: EquipLayer; name: string }[] = [
  { id: 'behind', name: '最底层（整个角色后面）' },
  { id: 'under', name: '本部位身体下面' },
  { id: 'over', name: '盖在本部位身体上' },
  { id: 'front', name: '最上层（整个角色前面）' },
];

/** 按骨骼插槽整理好的绘制数据 */
export type EquipView = Record<string, Record<EquipLayer, EquipPart[]>>;

export type WieldHand = 'hand_R' | 'hand_L';

/** 一个角色的全部外观：平时 + 两只手分别持武器时 */
export interface EquipViews {
  equip: EquipView;
  wield: Record<WieldHand, EquipView>;
}
