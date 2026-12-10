export const PACK_FORMAT: string;
export const PACK_ID: RegExp;
export const SLOT_BONES: Record<string, string[]>;
export const COSMETIC_BONES: Record<string, string[]>;
export const SLOT_NAMES: Record<string, string>;
export const PORTRAIT_SIZE: [number, number];
export function packArtId(packId: string): string;
export const MOOD_SUFFIX: Record<string, string>;
export const MOOD_NAMES: Record<string, string>;
export const FRAME_LIMITS: { size: [number, number]; girth: [number, number] };
export const KNOWN_TAGS: string[];
export const BODY_IDS: string[];
export const STANCE_IDS: string[];
export const STAT_KEYS: string[];
export const MIN_RES: number;
export const MAX_PACK_MOVES: number;
export const MAX_PART_FRAMES: number;
export const MOVE_KEY: RegExp;
export function packMoveId(packId: string, key: string): string;
export function packSetTag(packId: string): string;
export const VICTORY_IDS: string[];
export const STAGE_IDS: string[];
export const COLOR_IDS: string[];
export const MOTION_INPUTS: string[];
export const MOVE_LIMITS: Record<string, [number, number]>;
export type PackBind =
  | { kind: 'slot'; slot: string }
  | { kind: 'motion'; input: string; button: 'P' | 'K' }
  | { kind: 'command'; dir: number; button: 'LP' | 'HP' | 'LK' | 'HK' };
export function parseMoveInput(s: unknown): PackBind | null;

/** 包里自带的一个招式（整理好的） */
export interface PackMove {
  /** 游戏里的招式 id：cm_<包 id>_<短名字> */
  id: string;
  /** 包里写的短名字 */
  key: string;
  name: string;
  desc: string;
  /** 照着哪个内置招式改 */
  like: string;
  bind: PackBind;
  /** 要穿这一套里的几件 */
  pieces: number;
  /** 属性门槛 */
  stats: Partial<Record<'str' | 'agi' | 'end' | 'wgt' | 'mag' | 'tech', number>>;
  /** 改了的数值 */
  over: Record<string, unknown>;
}

/** 内置招式表（moves.json）：id → 名字、姿态和帧数 */
export type MoveRef = Record<string, { name: string; stance: string }>;

export function packAssetId(packId: string, bone: string, slot?: string): string;
export function packItemId(packId: string, slot: string): string;

export interface ImageInfo {
  w: number;
  h: number;
  alpha?: boolean;
  /** 矢量图（SVG）：不检查倍数 */
  vector?: boolean;
}

export interface PackPart {
  bone: string;
  assetId: string;
  /** 文件名或内嵌的 data URL */
  side: string;
  quarter?: string;
  size: [number, number];
  pivot: [number, number];
  custom: boolean;
  px: [number, number] | null;
  extra: { hidesHair?: true; layer?: 'behind' | 'under' | 'body' | 'over' | 'front'; offset?: [number, number]; sway?: number; flap?: number };
  thrusters?: [number, number][];
  /** 状态图（头上的就是表情图）：状态、文件名或内嵌的 data URL、上传时用的素材名 */
  faces?: { mood: 'attack' | 'hurt' | 'down' | 'win'; ref: string; assetId: string }[];
  /** 动图：接在侧面图后面循环播的几帧 */
  frames?: { ref: string; assetId: string }[];
  /** 破损图 / 崩坏图 */
  worn?: { key: 'damaged' | 'broken'; ref: string; assetId: string }[];
  /** 动图每秒几帧（不写 = 8） */
  fps?: number;
}

export interface PackItem {
  id: string;
  slot: 'head' | 'torso' | 'back' | 'arms' | 'hands' | 'legs' | 'feet' | 'face' | 'hair' | 'skin';
  name: string;
  stats: { str: number; agi: number; end: number; wgt: number; mag?: number; tech?: number };
  tags: string[];
  parts: PackPart[];
}

export interface GearPack {
  id: string;
  name: string;
  author: string;
  style: string;
  note: string;
  body?: string;
  /** 体格：大小 / 胖瘦，百分比 */
  size?: number;
  girth?: number;
  stance?: string;
  /** 立绘：文件名或内嵌的 data URL、上传时用的素材名、图片的像素尺寸 */
  portrait?: { ref: string; assetId: string; px: [number, number] };
  /** 这一套自带的招式 */
  moves?: PackMove[];
  /** 配色（游戏里的写法，例如 hair:3ad0ff,neon:ff4fd8） */
  colors?: string;
  victory?: string;
  stage?: string;
  /** 一句话的定位（选人界面名字下面） */
  tagline?: string;
  /** 简介（选人界面） */
  blurb?: string;
  items: PackItem[];
  total: { str: number; agi: number; end: number; wgt: number; mag: number; tech: number };
  missing: string[];
}

export interface SlotSpec {
  name: string;
  canvas: [number, number];
  pivot: [number, number];
}

export function checkPack(
  raw: unknown,
  slots: Record<string, SlotSpec>,
  sizeOf: (ref: string) => ImageInfo | null,
  moveRef?: MoveRef,
): { problems: string[]; warnings: string[]; pack: GearPack };
export function packImageRefs(raw: unknown): string[];
export function normRef(ref: string): string;
