import type { Stats } from '../logic/build';

// 属性色描边：一件装备主要加哪项属性，它的轮廓就泛哪种颜色的光。
// 一眼看得出对面这一身是偏力量、偏敏捷、偏耐力、偏魔法还是偏科技——纯表现，不进模拟。

export type RimStat = 'str' | 'agi' | 'end' | 'mag' | 'tech';

/** 属性 → 描边颜色（也用在配装面板的属性数值上） */
export const RIM_COLORS: Record<RimStat, string> = {
  str: '#ff5a3a',
  agi: '#1fe4ff',
  end: '#ffc21a',
  mag: '#b06bff',
  tech: '#5dffa8',
};

/** 并列时谁排前面 */
const ORDER: readonly RimStat[] = ['str', 'agi', 'end', 'mag', 'tech'];

/** 这件装备的主属性：正的加成里最大的那一项（并列按 力 > 敏 > 耐 > 魔 > 科技）；没有正的加成 = 没有 */
export function rimStat(stats: Partial<Stats> | undefined): RimStat | undefined {
  let best: RimStat | undefined;
  let top = 0;
  for (const k of ORDER) {
    const v = stats?.[k] ?? 0;
    if (v > top) {
      top = v;
      best = k;
    }
  }
  return best;
}

/** 这件装备的描边颜色，没有主属性（外观、纯重量的东西）= 不描边 */
export function rimColor(stats: Partial<Stats> | undefined): string | undefined {
  const k = rimStat(stats);
  return k ? RIM_COLORS[k] : undefined;
}
