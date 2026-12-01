// 音效清单（纯数据，逻辑层/测试也能用）：每个音效是一段用 WebAudio 现场合成的声音（见 synth.ts），不需要音频文件。

/**
 * 装备 / 招式可以指定声音的时机：
 * swing 出招挥空气、hit 打中、projectile 放飞行道具 —— 看出招的手脚（或手持武器）上的装备；
 * block 防住、hurt 挨打时盔甲的声音 —— 看防守方身上的护甲；jump 起跳、land 落地 —— 看背/腿/脚。
 */
import { localizeMap, tr } from '../i18n/lang';

export type SoundCue = 'swing' | 'hit' | 'projectile' | 'block' | 'hurt' | 'jump' | 'land';

export const SOUND_CUES: readonly { id: SoundCue; name: string }[] = [
  { id: 'swing', name: tr('出招', 'Swing') },
  { id: 'hit', name: tr('打中', 'Hit') },
  { id: 'projectile', name: tr('飞行道具', 'Projectile') },
  { id: 'block', name: tr('防住', 'Block') },
  { id: 'hurt', name: tr('挨打（护甲）', 'Hurt (armor)') },
  { id: 'jump', name: tr('起跳', 'Jump') },
  { id: 'land', name: tr('落地', 'Land') },
];

const SOUND_PRESETS_ZH = {
  hit_light: '轻击',
  hit_heavy: '重击',
  hit_metal: '金属撞击',
  hit_slash: '刀刃斩',
  hit_claw: '爪击',
  hit_fire: '火焰爆裂',
  block: '格挡',
  block_metal: '金属格挡',
  hurt_metal: '盔甲铿锵',
  whoosh_light: '挥空·轻',
  whoosh_heavy: '挥空·重',
  whoosh_blade: '拔刃',
  whoosh_fire: '火焰挥动',
  jump: '起跳',
  jump_wind: '起跳·风',
  jump_wings: '振翅',
  jump_jet: '推进器点火',
  land: '落地',
  land_heavy: '重落地',
  land_metal: '铁靴落地',
  projectile: '能量弹',
  projectile_fire: '火球',
  projectile_wind: '风刃',
  parry: '当身',
  grab: '抓住',
  tech: '拆投',
  knockdown: '倒地',
  ko: 'KO',
  clash: '相杀',
  armor: '霸体',
  round_fight: '开战',
  super: '超必杀',
  evade: '闪避',
  justguard: '精准格挡',
} as const;

export const SOUND_PRESETS: Record<keyof typeof SOUND_PRESETS_ZH, string> = localizeMap(SOUND_PRESETS_ZH, {
  hit_light: 'Light hit',
  hit_heavy: 'Heavy hit',
  hit_metal: 'Metal impact',
  hit_slash: 'Blade slash',
  hit_claw: 'Claw strike',
  hit_fire: 'Fire burst',
  block: 'Block',
  block_metal: 'Metal block',
  hurt_metal: 'Armor clang',
  whoosh_light: 'Whoosh · light',
  whoosh_heavy: 'Whoosh · heavy',
  whoosh_blade: 'Blade draw',
  whoosh_fire: 'Fire swish',
  jump: 'Jump',
  jump_wind: 'Jump · wind',
  jump_wings: 'Wing flap',
  jump_jet: 'Thruster ignition',
  land: 'Land',
  land_heavy: 'Heavy landing',
  land_metal: 'Iron boot landing',
  projectile: 'Energy shot',
  projectile_fire: 'Fireball',
  projectile_wind: 'Wind blade',
  parry: 'Deflect',
  grab: 'Grab',
  tech: 'Throw Tech',
  knockdown: 'Knockdown',
  clash: 'Clash',
  armor: 'Super Armor',
  round_fight: 'Fight!',
  super: 'Super',
  evade: 'Evade',
  justguard: 'Just Guard',
});

export type SoundId = keyof typeof SOUND_PRESETS;

export function isSoundId(v: unknown): v is SoundId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(SOUND_PRESETS, v);
}

/** 只保留合法的「时机 → 音效」对（装备/招式数据来自存储或联机对方时使用） */
export function sanitizeSounds(raw: unknown, cues: readonly SoundCue[] = SOUND_CUES.map((c) => c.id)): Partial<Record<SoundCue, SoundId>> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Partial<Record<SoundCue, SoundId>> = {};
  for (const cue of cues) {
    const v = (raw as Record<string, unknown>)[cue];
    if (isSoundId(v)) out[cue] = v;
  }
  return Object.keys(out).length ? out : undefined;
}
