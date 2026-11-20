// 音效清单（纯数据，逻辑层/测试也能用）：每个音效是一段用 WebAudio 现场合成的声音（见 synth.ts），不需要音频文件。

/**
 * 装备 / 招式可以指定声音的时机：
 * swing 出招挥空气、hit 打中、projectile 放飞行道具 —— 看出招的手脚（或手持武器）上的装备；
 * block 防住、hurt 挨打时盔甲的声音 —— 看防守方身上的护甲；jump 起跳、land 落地 —— 看背/腿/脚。
 */
export type SoundCue = 'swing' | 'hit' | 'projectile' | 'block' | 'hurt' | 'jump' | 'land';

export const SOUND_CUES: readonly { id: SoundCue; name: string }[] = [
  { id: 'swing', name: '出招' },
  { id: 'hit', name: '打中' },
  { id: 'projectile', name: '飞行道具' },
  { id: 'block', name: '防住' },
  { id: 'hurt', name: '挨打（护甲）' },
  { id: 'jump', name: '起跳' },
  { id: 'land', name: '落地' },
];

export const SOUND_PRESETS = {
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
