import { bodyById } from '../data/bodies';
import type { OwnVoice } from './clone';

// 角色喊声：出招、挨打、KO 时的「哈」「呃」「呃啊——」。和其他音效一样现场合成，没有录音。
// 做法：声带（锯齿波 + 抖动 + 气声）过四个共振峰滤波器，共振峰的位置决定听起来是哪个元音。
// 音色不用配：按角色的性别、身形、装备重量算出来（voiceFor），自己拼的角色也自动有声音。

export interface Voice {
  /** 基频 Hz：音高 */
  f0: number;
  /** 共振峰倍率：越小声道越长，听起来越粗壮 */
  size: number;
  /** 沙哑 0 ~ 1 */
  rough: number;
  /** 气声 0 ~ 1 */
  breath: number;
  /** 机械感 0 ~ 1：音高压平、换成脉冲波 */
  robot: number;
  /** 身形和装备单独带来的变化（音高倍数、粗细倍数、多出来的沙哑）：玩家用自己的声音时只用这几个 */
  bodyPitch: number;
  bodySize: number;
  bodyRough: number;
  /** 玩家自己的声音（clone.ts）：有它就用原声变形，不用合成器 */
  own?: OwnVoice;
}

export interface VoiceItem {
  id?: string;
  slot: string;
  tags: readonly string[];
  stats?: { wgt?: number };
}

/** 内置的脸是男是女（男女主要看脸，见 equipment/types.ts）；没穿这些脸的看体型 */
const FACE_FEMALE: Record<string, boolean> = {
  fl_face: false, nj_face: false, jg_face: false, bw_face: false, pa_face: false, bl_face: false, hy_face: false,
  mb_face: true, ex_face: true, cm_face: true, gs_face: true,
};
/** 上了年纪的脸：声音低一点、哑一点 */
const FACE_OLD: ReadonlySet<string> = new Set(['bw_face']);

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** 性别、身形（大小 / 胖瘦）、装备重量 → 音色。只在表现层用，不进模拟 */
export function voiceFor(body: string, items: readonly VoiceItem[]): Voice {
  const { shape } = bodyById(body);
  const face = items.find((it) => it.slot === 'face')?.id ?? '';
  const female = Object.prototype.hasOwnProperty.call(FACE_FEMALE, face) ? FACE_FEMALE[face] : shape.female;
  // 女声：四肢越细的体型越尖（轻灵 > 矫健）
  const v = female
    ? { f0: 300 - clamp((shape.limb - 0.76) * 400, 0, 40), size: 1.17, rough: 0.05, breath: 0.2, robot: 0 }
    : { f0: 178, size: 1, rough: 0.14, breath: 0.16, robot: 0 };
  const heavy = clamp((items.reduce((n, it) => n + (it.stats?.wgt ?? 0), 0) - 10) / 30, 0, 1);
  const bodyPitch = shape.scale ** -1.6 * shape.girth ** -0.7 * (1 - 0.2 * heavy);
  const bodySize = shape.scale ** -0.6 * shape.girth ** -0.25 * (1 - 0.06 * heavy);
  const bodyRough = 0.16 * heavy;
  v.f0 *= bodyPitch;
  v.size *= bodySize;
  v.rough += bodyRough;
  if (FACE_OLD.has(face)) {
    v.f0 *= 0.94;
    v.rough += 0.1;
  }
  if (items.some((it) => it.tags.includes('mech'))) {
    v.robot = 0.9;
    v.breath = 0.03;
  }
  return { f0: Math.round(clamp(v.f0, 70, 450)), size: r2(clamp(v.size, 0.65, 1.4)), rough: r2(clamp(v.rough, 0, 1)), breath: r2(v.breath), robot: v.robot, bodyPitch: r2(bodyPitch), bodySize: r2(bodySize), bodyRough: r2(bodyRough) };
}

export const voiceKey = (v: Voice): string =>
  v.own ? `own:${v.own.rev}:${v.bodyPitch}:${v.bodySize}:${v.bodyRough}` : `${v.f0}:${v.size}:${v.rough}:${v.breath}:${v.robot}`;

type Vowel = 'a' | 'e' | 'i' | 'o' | 'u' | 'x';
/** 元音的四个共振峰 */
const VOWELS: Record<Vowel, readonly number[]> = {
  a: [800, 1250, 2600, 3600],
  e: [520, 1850, 2550, 3600],
  i: [310, 2250, 2950, 3700],
  o: [500, 880, 2500, 3400],
  u: [340, 780, 2300, 3300],
  x: [560, 1300, 2400, 3400],
};

interface Shout {
  /** 出声多长（秒），不含开头的气声 */
  dur: number;
  /** 开头「h」的气声（秒） */
  h?: number;
  /** 开头的爆破 */
  k?: number;
  rough?: number;
  breath?: number;
  /** 元音变化 [时间比例, 元音] */
  path: readonly (readonly [number, Vowel])[];
  /** 音高变化 [时间比例, 倍数] */
  pitch: readonly (readonly [number, number])[];
}

export const SHOUTS = {
  // 出招：哈 嘿 呀 喝 嗬啊
  ha: { dur: 0.26, h: 0.05, path: [[0, 'a'], [1, 'a']], pitch: [[0, 1.05], [0.2, 1.35], [1, 0.85]] },
  hei: { dur: 0.24, h: 0.045, path: [[0, 'e'], [0.4, 'e'], [1, 'i']], pitch: [[0, 1.1], [0.3, 1.4], [1, 1.1]] },
  ya: { dur: 0.32, path: [[0, 'i'], [0.12, 'i'], [0.38, 'a'], [1, 'a']], pitch: [[0, 1.1], [0.35, 1.6], [1, 1]] },
  he: { dur: 0.15, h: 0.03, k: 1, path: [[0, 'o'], [1, 'x']], pitch: [[0, 1.2], [1, 0.8]] },
  ora: { dur: 0.55, h: 0.05, rough: 0.25, path: [[0, 'o'], [0.28, 'o'], [0.48, 'a'], [1, 'a']], pitch: [[0, 0.85], [0.3, 1], [0.5, 1.55], [1, 0.9]] },
  // 挨打：呃 唔 啊 咕啊
  e: { dur: 0.17, k: 0.6, path: [[0, 'x'], [1, 'x']], pitch: [[0, 1.3], [1, 0.75]] },
  wu: { dur: 0.22, path: [[0, 'u'], [1, 'u']], pitch: [[0, 1.15], [1, 0.7]] },
  a: { dur: 0.3, h: 0.02, path: [[0, 'a'], [0.6, 'a'], [1, 'x']], pitch: [[0, 1.65], [0.25, 1.45], [1, 0.8]] },
  gua: { dur: 0.42, k: 1, rough: 0.3, path: [[0, 'u'], [0.15, 'u'], [0.35, 'a'], [1, 'x']], pitch: [[0, 1], [0.3, 1.5], [1, 0.7]] },
  // KO：呃啊—— 唔哦—— 哈…
  ko1: { dur: 1.15, h: 0.02, rough: 0.12, path: [[0, 'x'], [0.12, 'x'], [0.25, 'a'], [0.75, 'a'], [1, 'x']], pitch: [[0, 1.2], [0.2, 1.8], [0.5, 1.45], [1, 0.6]] },
  ko2: { dur: 1, path: [[0, 'u'], [0.25, 'o'], [0.7, 'o'], [1, 'u']], pitch: [[0, 1.2], [0.25, 1.35], [1, 0.5]] },
  ko3: { dur: 0.75, h: 0.12, breath: 0.45, path: [[0, 'a'], [1, 'x']], pitch: [[0, 1], [1, 0.6]] },
} as const satisfies Record<string, Shout>;

export type ShoutId = keyof typeof SHOUTS;
export const SHOUT_IDS = Object.keys(SHOUTS) as ShoutId[];

/** 一声有多长（逻辑帧，60 帧/秒） */
export const shoutFrames = (id: ShoutId): number => {
  const s: Shout = SHOUTS[id];
  return Math.ceil((s.dur + (s.h ?? 0)) * 60);
};

const RATE = 44100;

function curve(pts: Shout['pitch'], x: number): number {
  for (let i = 1; i < pts.length; i++) {
    if (x > pts[i][0]) continue;
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
}

/** 声带的波形（还没过共振峰） */
function glottis(d: Float32Array, s: Shout, v: Voice, rough: number, breath: number): void {
  const h = s.h ?? 0;
  let phase = 0;
  let cycle = 0;
  let jitter = 1;
  let amp = 1;
  let m = 1;
  let fade = 1;
  for (let i = 0; i < d.length; i++) {
    const t = i / RATE;
    const x = clamp((t - h) / s.dur, 0, 1);
    // 音高和收尾的包络变得慢，32 个采样算一次就够（约 0.7 毫秒）
    if (i % 32 === 0) {
      m = curve(s.pitch, x);
      fade = x < 0.55 ? 1 : Math.max(0, 1 - (x - 0.55) / 0.45) ** 1.3;
    }
    phase += (v.f0 * (m + (m - 1) * -0.82 * v.robot) * jitter) / RATE;
    if (phase >= 1) {
      phase -= 1;
      cycle++;
      jitter = 1 + (Math.random() - 0.5) * (0.02 + rough * 0.22) * (1 - v.robot);
      // 嘶吼：隔一个周期弱一下
      amp = 1 - rough * (cycle % 2 ? 0.55 : 0) - rough * Math.random() * 0.3;
    }
    const voiced = (1 - 2 * phase) * amp * (1 - v.robot) + (phase < 0.12 ? 1.4 : -0.19) * v.robot;
    const on = clamp((t - h * 0.6) / 0.012, 0, 1);
    const noise = Math.random() * 2 - 1;
    const env = Math.min(1, t / 0.008) * fade;
    const air = t < h ? 0.75 : breath * (0.5 + 0.5 * Math.random());
    d[i] = (voiced * on * (1 - breath * 0.5) + noise * air) * env;
    if (s.k && t < 0.014) d[i] += noise * s.k * 1.6 * (1 - t / 0.014);
  }
}

/** 提前把一声合成好（离线渲染），对局里直接播放，不占出招那一刻的时间 */
export async function renderShout(id: ShoutId, v: Voice): Promise<AudioBuffer> {
  const s: Shout = SHOUTS[id];
  const h = s.h ?? 0;
  const rough = Math.min(1, v.rough + (s.rough ?? 0) * (1 - v.robot));
  const breath = Math.min(1, v.breath + (s.breath ?? 0));
  const ctx = new OfflineAudioContext(1, Math.ceil((h + s.dur + 0.06) * RATE), RATE);
  const buf = ctx.createBuffer(1, ctx.length, RATE);
  glottis(buf.getChannelData(0), s, v, rough, breath);
  const src = ctx.createBufferSource();
  src.buffer = buf;

  const sum = ctx.createGain();
  [[1, 4.9], [-0.7, 6.3], [0.38, 7.7], [-0.2, 8.4]].forEach(([gain, q], k) => {
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    s.path.forEach(([x, vowel], j) => {
      const hz = VOWELS[vowel][k] * v.size;
      if (j) f.frequency.linearRampToValueAtTime(hz, h + x * s.dur);
      else f.frequency.setValueAtTime(hz, 0);
    });
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(sum);
  });
  // 胸腔的低频
  const chest = ctx.createBiquadFilter();
  chest.type = 'lowpass';
  chest.frequency.value = 500 * v.size;
  const cg = ctx.createGain();
  cg.gain.value = 0.18;
  src.connect(chest).connect(cg).connect(sum);

  const drive = ctx.createWaveShaper();
  const shape = new Float32Array(1024);
  for (let i = 0; i < shape.length; i++) shape[i] = Math.tanh((i / 511.5 - 1) * (1.5 + rough * 5));
  drive.curve = shape;
  drive.oversample = '2x';
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 70;
  sum.connect(drive).connect(hp).connect(ctx.destination);
  src.start();

  // 每一声拉到差不多响，峰值不超过 0.9
  const out = await ctx.startRendering();
  const o = out.getChannelData(0);
  let sq = 0;
  let n = 0;
  let peak = 0;
  for (let i = 0; i < o.length; i++) {
    const a = Math.abs(o[i]);
    if (a > peak) peak = a;
    if (a > 0.01) {
      sq += a * a;
      n++;
    }
  }
  const gain = Math.min(0.9 / (peak || 1), 0.24 / (Math.sqrt(sq / (n || 1)) || 1));
  for (let i = 0; i < o.length; i++) o[i] *= gain;
  return out;
}
