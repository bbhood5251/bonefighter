import { tr } from '../i18n/lang';
import { COSMETIC_SLOTS, type EquipItem } from './types';

// 装备生产商：只用来给装备分类、在选装备的地方筛选，不影响属性、标签和技能。
// 装备上写 maker（EquipItem.maker）；不写就是 DEFAULT_MAKER。脸、发型、躯体不是装备，没有生产商。

export const MAKERS: readonly { id: string; name: string }[] = [
  { id: 'kaka', name: tr('卡卡智能', 'Kaka Intelligence') },
  // 裁剪风格（位图部件）的装备
  { id: 'xiaodachang', name: tr('小大厂', 'Little Big Factory') },
];
export const DEFAULT_MAKER = 'kaka';

/** 这件装备的生产商 id；外观部位没有，返回 '' */
export function makerOf(it: Pick<EquipItem, 'slot' | 'maker'>): string {
  if (COSMETIC_SLOTS.has(it.slot)) return '';
  return MAKERS.some((m) => m.id === it.maker) ? it.maker! : DEFAULT_MAKER;
}

export function makerName(it: Pick<EquipItem, 'slot' | 'maker'>): string {
  return MAKERS.find((m) => m.id === makerOf(it))?.name ?? '';
}

/** 按生产商筛一个部位的装备（maker 空 = 全部）。外观部位不筛；正穿着的那件总是留着，不然下拉框会显示成没穿 */
export function filterMaker(list: readonly EquipItem[], maker: string, worn?: string): EquipItem[] {
  return list.filter((it) => !maker || !makerOf(it) || makerOf(it) === maker || it.id === worn);
}
