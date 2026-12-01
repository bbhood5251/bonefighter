import type { MoveData } from '../data/moves';
import { isSoundId, type SoundCue, type SoundId } from './presets';
import { tr } from '../i18n/lang';

// 选声音（纯函数）。优先级：装备优先 ——
//   1. 相关部位装备上明确指定的声音（装备编辑器里选的）
//   2. 相关部位装备的材质标签（metal 铿锵、blade 刀刃、fire 火焰…）
//   3. 招式自带的声音（技能修正 / 自定义招式里设的）
//   4. 默认声音
// 「相关部位」随时机而定：出招/打中看出招的手脚（手持武器时先看背上的武器），防住/挨打看防守方的护甲，
// 起跳看背（翅膀）和腿脚，落地看脚和腿。

export interface SoundItem {
  name?: string;
  slot: string;
  tags: readonly string[];
  sounds?: Partial<Record<SoundCue, string>>;
}

/** 出招用的肢体（动画里的 strike），没有时按按键猜 */
export type Limb = 'arm' | 'leg';

export interface SoundContext {
  /** 出招肢体：决定看手还是看脚 */
  limb?: Limb;
  /** 招式数据：手持武器（wield）先看背上；招式自带声音是第 3 优先级 */
  move?: MoveData;
  heavy?: boolean;
}

/** 标签 → 材质声音。按这个顺序找，越具体的标签越靠前（爪 > 刀刃 > 金属） */
const MATERIALS: readonly [string, Partial<Record<SoundCue, SoundId>>][] = [
  ['claw', { swing: 'whoosh_blade', hit: 'hit_claw' }],
  ['blade', { swing: 'whoosh_blade', hit: 'hit_slash' }],
  ['fire', { swing: 'whoosh_fire', hit: 'hit_fire', projectile: 'projectile_fire' }],
  ['metal', { hit: 'hit_metal', block: 'block_metal', hurt: 'hurt_metal', land: 'land_metal' }],
  ['jet', { jump: 'jump_jet' }],
  ['wings', { jump: 'jump_wings' }],
  ['wind', { swing: 'whoosh_light', jump: 'jump_wind' }],
  ['heavy', { land: 'land_heavy', swing: 'whoosh_heavy' }],
];

function slotsFor(cue: SoundCue, ctx: SoundContext): string[] {
  switch (cue) {
    case 'swing':
    case 'hit': {
      const limb = ctx.limb === 'leg' ? ['feet', 'legs'] : ['hands', 'arms'];
      return ctx.move?.wield ? ['back', ...limb] : limb;
    }
    case 'projectile':
      return ['hands', 'arms'];
    case 'block':
    case 'hurt':
      return ['torso', 'arms', 'head', 'legs'];
    case 'jump':
      return ['back', 'legs', 'feet'];
    case 'land':
      return ['feet', 'legs'];
  }
}

function fallback(cue: SoundCue, ctx: SoundContext): SoundId | null {
  switch (cue) {
    case 'swing':
      return ctx.heavy ? 'whoosh_heavy' : 'whoosh_light';
    case 'hit':
      return ctx.heavy ? 'hit_heavy' : 'hit_light';
    case 'projectile':
      return 'projectile';
    case 'block':
      return 'block';
    case 'hurt':
      return null; // 没穿护甲就没有额外的声音
    case 'jump':
      return 'jump';
    case 'land':
      return 'land';
  }
}

export interface Resolved {
  id: SoundId | null;
  /** 声音从哪来，编辑器里显示给人看 */
  source: string;
}

export function resolveSound(cue: SoundCue, items: readonly SoundItem[], ctx: SoundContext = {}): Resolved {
  const slots = slotsFor(cue, ctx);
  const bySlot = slots.map((s) => items.find((it) => it.slot === s)).filter((it): it is SoundItem => !!it);
  for (const it of bySlot) {
    const v = it.sounds?.[cue];
    if (isSoundId(v)) return { id: v, source: tr(`装备「${it.name ?? it.slot}」指定`, `Set by gear "${it.name ?? it.slot}"`) };
  }
  for (const it of bySlot) {
    for (const [tag, map] of MATERIALS) {
      const v = map[cue];
      if (v && it.tags.includes(tag)) return { id: v, source: tr(`装备「${it.name ?? it.slot}」的 ${tag} 标签`, `${tag} tag on gear "${it.name ?? it.slot}"`) };
    }
  }
  const mv = ctx.move?.sound?.[cue as keyof NonNullable<MoveData['sound']>];
  if (isSoundId(mv)) return { id: mv, source: tr(`招式「${ctx.move!.name}」`, `Move "${ctx.move!.name}"`) };
  return { id: fallback(cue, ctx), source: tr('默认', 'Default') };
}
