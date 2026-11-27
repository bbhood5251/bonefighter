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
  extra: { hidesHair?: true; layer?: 'behind' | 'under' | 'body' | 'over' | 'front'; offset?: [number, number]; sway?: number };
  thrusters?: [number, number][];
  /** 表情图（只有头）：表情、文件名或内嵌的 data URL、上传时用的素材名 */
  faces?: { mood: 'attack' | 'hurt' | 'down' | 'win'; ref: string; assetId: string }[];
}

export interface PackItem {
  id: string;
  slot: 'head' | 'torso' | 'back' | 'arms' | 'hands' | 'legs' | 'feet' | 'face' | 'hair' | 'skin';
  name: string;
  stats: { str: number; agi: number; end: number; wgt: number; mag?: number };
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
  items: PackItem[];
  total: { str: number; agi: number; end: number; wgt: number; mag: number };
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
): { problems: string[]; warnings: string[]; pack: GearPack };
export function packImageRefs(raw: unknown): string[];
export function normRef(ref: string): string;
