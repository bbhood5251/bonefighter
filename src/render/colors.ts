import { PALETTES, type Palette } from './rig';
import { faceText, parseFace, type Face } from './face';
import { tr } from '../i18n/lang';

// 配色：角色身体（用代码画的那部分）的几种主要颜色可以自己定，纯外观，不进模拟。
// 和站姿、胜利动作一样：本机保存、跟账户同步、联机时交换；套装也可以绑一套配色。
// 存的是一个字符串「配色规格」：只写改了的颜色，如 'hair:3ad0ff,neon:ff4fd8'；空串 = 这一侧默认的配色。
// 换了「外观」（身体的图）的部位不用这些颜色——那是图自己的颜色。
// 自定义的脸（render/face.ts）也写在这个规格里，多一段 'face:mohawk.visor.none.line.metal.scar'，跟着配色一起存、一起发。

export type ColorKey = 'hair' | 'skin' | 'gi' | 'pants' | 'neon';

export const COLOR_KEYS: readonly { id: ColorKey; name: string; tip: string }[] = [
  { id: 'hair', name: tr('发色', 'Hair'), tip: tr('头发的颜色', 'Hair color') },
  { id: 'skin', name: tr('肤色', 'Skin'), tip: tr('皮肤的颜色', 'Skin color') },
  { id: 'gi', name: tr('上衣', 'Top'), tip: tr('上衣 / 夹克的颜色', 'Color of the top / jacket') },
  { id: 'pants', name: tr('裤子', 'Pants'), tip: tr('裤子的颜色', 'Pants color') },
  { id: 'neon', name: tr('灯光', 'Neon'), tip: tr('义眼、灯条、胸口能源核的霓虹色，也是残影和出招光效的颜色', 'Neon color of the cyber-eye, light strips and chest core; also used for afterimages and attack effects') },
];

const HEX = /^[0-9a-f]{6}$/;
/** 规格最长多少字符（5 种颜色 + 一段脸） */
const MAX_SPEC = 200;

/** 规格里自定义的脸（没有 / 写得不对 = undefined） */
export function faceOf(spec: unknown): Face | undefined {
  if (typeof spec !== 'string') return undefined;
  const hit = spec.slice(0, MAX_SPEC).split(',').find((p) => p.startsWith('face:'));
  return hit ? parseFace(hit.slice(5)) : undefined;
}

/** 配色规格 → 改了的颜色（不认识的键、不是 6 位十六进制的都丢掉） */
export function parseColors(spec: unknown): Partial<Record<ColorKey, string>> {
  const out: Partial<Record<ColorKey, string>> = {};
  if (typeof spec !== 'string') return out;
  for (const pair of spec.slice(0, MAX_SPEC).split(',')) {
    const [k, v] = pair.split(':');
    const key = COLOR_KEYS.find((c) => c.id === k)?.id;
    const hex = (v ?? '').toLowerCase();
    if (key && HEX.test(hex)) out[key] = `#${hex}`;
  }
  return out;
}

/** 改了的颜色（和自定义的脸）→ 配色规格（按固定顺序，所以同一套只有一种写法） */
export function colorSpec(colors: Partial<Record<ColorKey, string>>, face?: Face): string {
  const parts = COLOR_KEYS.filter((c) => /^#[0-9a-fA-F]{6}$/.test(colors[c.id] ?? '')).map((c) => `${c.id}:${colors[c.id]!.slice(1).toLowerCase()}`);
  if (face) parts.push(`face:${faceText(face)}`);
  return parts.join(',');
}

/** 整理一个配色规格（对方发来的、存盘里读出来的）：只留认识的，写法规范化 */
export const cleanColors = (spec: unknown): string => colorSpec(parseColors(spec), faceOf(spec));

const cache = new Map<string, Palette>();

/** 这一侧的调色板：默认配色（1P 锈刃 / 2P 霓虹幽灵）上盖上改了的颜色 */
export function paletteFor(side: number, spec?: string): Palette {
  const base = PALETTES[side === 1 ? 1 : 0];
  if (!spec) return base;
  const key = `${side === 1 ? 1 : 0}|${spec}`;
  let pal = cache.get(key);
  if (!pal) {
    const over = parseColors(spec);
    const face = faceOf(spec);
    pal = Object.keys(over).length || face ? { ...base, ...over, ...(face ? { face } : {}) } : base;
    if (cache.size < 500) cache.set(key, pal);
  }
  return pal;
}

const KEY_BASE = 'bf.colors';

/** 两名玩家各自的配色（本机保存） */
export function loadColors(key: string = KEY_BASE): [string, string] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return [cleanColors(v[0]), cleanColors(v[1])];
  } catch {
    /* 用默认值 */
  }
  return ['', ''];
}

export function saveColors(v: readonly [string, string], key: string = KEY_BASE): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 存不了就算了 */
  }
}
