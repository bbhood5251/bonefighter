import type { ShoutId, Voice } from './voice';

// 用玩家自己的声音喊：一小段真人录音 → 12 种短喊声。纯计算，不联网、不存储（存在哪见 cloneStore.ts）。
// 做法（TD-PSOLA）：沿着声带的每一次振动切出一小片原声，按新的音高重新排开。
// 片子本身就是原声，所以音色像本人；排列的疏密决定音高，片子的伸缩决定粗细。

export const RATE = 44100;
/** 一格 10 毫秒 */
const HOP = RATE / 100;

export type ClipKind = 'long' | 'attack' | 'hurt';
export const CLIP_KINDS: readonly ClipKind[] = ['long', 'attack', 'hurt'];
/** 每一声最多留多长（秒）：只够喊一声，留不下一句话 */
const CLIP_MAX: Record<ClipKind, number> = { long: 1, attack: 0.6, hurt: 0.6 };

/** 一声原声和它的声带振动位置 */
export interface Clip {
  pcm: Float32Array;
  /** 每次振动在哪（采样）、周期多长（采样）、那一刻多响；周期写成负的 = 这里没有音高（气声） */
  at: Float32Array;
  period: Float32Array;
  level: Float32Array;
  /** 平均音高 Hz、平均响度 */
  f0: number;
  loud: number;
}

/** 玩家存下来的声音 */
export interface OwnVoice {
  /** 每次重录 / 调整都换一个，音色缓存按它认 */
  rev: string;
  /** 对局里用不用 */
  on: boolean;
  /** 音高倍数、粗细（> 1 更细）、沙哑 0 ~ 1 */
  pitch: number;
  size: number;
  rough: number;
  clips: Record<ClipKind, Clip>;
}

export const OWN_RANGE = { pitch: [0.6, 1.6], size: [0.7, 1.35], rough: [0, 0.8] } as const;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function median(a: ArrayLike<number>): number {
  const s = Array.from(a).sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : 0;
}

export interface Track {
  rms: Float32Array;
  /** 音高 Hz，0 = 没有音高 */
  f0: Float32Array;
  /** 周期性 0 ~ 1：越高越干净 */
  clarity: Float32Array;
}

/** 每 10 毫秒量一次响度和音高（归一化自相关） */
export function track(d: Float32Array): Track {
  const n = Math.max(0, Math.floor(d.length / HOP) - 1);
  const D = 4;
  const sr = RATE / D;
  const low = new Float32Array(Math.floor(d.length / D));
  for (let i = 0; i < low.length; i++) low[i] = (d[i * D] + d[i * D + 1] + d[i * D + 2] + d[i * D + 3]) / 4;
  const W = Math.round(sr * 0.032);
  const lo = Math.floor(sr / 750);
  const hi = Math.ceil(sr / 65);
  const rms = new Float32Array(n);
  const raw = new Float32Array(n);
  const clarity = new Float32Array(n);
  const c = new Float32Array(hi + 2);
  for (let k = 0; k < n; k++) {
    let e = 0;
    for (let i = k * HOP; i < (k + 1) * HOP; i++) e += d[i] * d[i];
    rms[k] = Math.sqrt(e / HOP);
    if (rms[k] < 0.004) continue;
    const s = Math.round(((k + 0.5) * HOP) / D - (W + 150) / 2);
    if (s < 0 || s + W + hi + 2 >= low.length) continue;
    let best = 0;
    for (let L = lo - 1; L <= hi + 1; L++) {
      let xy = 0;
      let xx = 0;
      let yy = 0;
      for (let i = s; i < s + W; i++) {
        const x = low[i];
        const y = low[i + L];
        xy += x * y;
        xx += x * x;
        yy += y * y;
      }
      c[L] = xy / (Math.sqrt(xx * yy) || 1);
      if (L >= lo && L <= hi && c[L] > best) best = c[L];
    }
    clarity[k] = best;
    if (best <= 0.55) continue;
    // 取第一个够高的峰，免得把音高认低八度
    for (let L = lo; L <= hi; L++) {
      if (c[L] < best * 0.9 || c[L] < c[L - 1] || c[L] < c[L + 1]) continue;
      const q = c[L - 1] - 2 * c[L] + c[L + 1];
      raw[k] = sr / (L + (q ? (0.5 * (c[L - 1] - c[L + 1])) / q : 0));
      break;
    }
  }
  // 个别跳八度的格子换成前后几格的中间值
  const f0 = raw.map((v, k) => {
    if (!v) return 0;
    const m = median(raw.slice(Math.max(0, k - 3), k + 4).filter((x) => x > 0));
    return Math.abs(Math.log2(v / m)) > 0.35 ? m : v;
  });
  return { rms, f0, clarity };
}

interface Segment {
  /** 从哪到哪（采样） */
  from: number;
  to: number;
  voiced: number;
  f0: number;
  clarity: number;
  loud: number;
}

/** 录音里的问题：none = 没有人声，silent = 几乎没声音；其余的能用，但提醒一下 */
export type ClipIssue = 'silent' | 'none' | 'noisy' | 'clipped' | 'muddy' | 'short';

export interface Extracted {
  clips: Record<ClipKind, Clip> | null;
  /** 找到几声 */
  count: number;
  issues: ClipIssue[];
}

/** 一整段录音 → 三声原声：最长的当「啊——」，其余最响的当「哈！」，再下一个当「呃！」（不够就共用） */
export function extractClips(input: Float32Array): Extracted {
  const d = new Float32Array(input.length);
  let peak = 0;
  let clipped = 0;
  let px = 0;
  let py = 0;
  for (let i = 0; i < d.length; i++) {
    py = 0.99 * (py + input[i] - px);
    px = input[i];
    d[i] = py;
    peak = Math.max(peak, Math.abs(py));
    if (Math.abs(px) > 0.985) clipped++;
  }
  if (!(peak >= 0.01)) return { clips: null, count: 0, issues: ['silent'] };
  for (let i = 0; i < d.length; i++) d[i] *= 0.9 / peak;

  const t = track(d);
  const sorted = Array.from(t.rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] || 0;
  const top = sorted[Math.floor(sorted.length * 0.97)] || 1;
  const gate = clamp(Math.max(floor * 3, top * 0.1), 0.004, top * 0.5);
  const segs: Segment[] = [];
  let start = -1;
  let quiet = 0;
  for (let k = 0; k <= t.rms.length; k++) {
    if (k < t.rms.length && t.rms[k] > gate) {
      if (start < 0) start = k;
      quiet = 0;
    } else if (start >= 0 && (++quiet > 7 || k === t.rms.length)) {
      const end = k - quiet + 1;
      const f0 = t.f0.slice(start, end);
      const voiced = f0.filter((v) => v > 0);
      if (end - start >= 8 && voiced.length >= 5) {
        segs.push({
          from: Math.max(0, (start - 1) * HOP),
          to: Math.min(d.length, (end + 2) * HOP),
          voiced: voiced.length / 100,
          f0: median(voiced),
          clarity: median(t.clarity.slice(start, end).filter((_, i) => f0[i] > 0)),
          loud: Math.max(...t.rms.slice(start, end)),
        });
      }
      start = -1;
      quiet = 0;
    }
  }
  if (!segs.length) return { clips: null, count: 0, issues: ['none'] };

  const long = [...segs].sort((a, b) => b.voiced * b.clarity - a.voiced * a.clarity)[0];
  const rest = segs.filter((s) => s !== long).sort((a, b) => b.loud - a.loud);
  const issues: ClipIssue[] = [];
  if (20 * Math.log10(top / Math.max(floor, 1e-5)) < 18) issues.push('noisy');
  if (clipped > input.length * 0.0005) issues.push('clipped');
  if (median(segs.map((s) => s.clarity)) < 0.75) issues.push('muddy');
  if (long.voiced < 0.4) issues.push('short');
  const attack = rest[0] ?? long;
  return {
    clips: { long: cut(d, t, long, 'long'), attack: cut(d, t, attack, 'attack'), hurt: cut(d, t, rest[1] ?? attack, 'hurt') },
    count: segs.length,
    issues,
  };
}

/** 剪出一声，标出每一次声带振动的位置 */
function cut(d: Float32Array, t: Track, seg: Segment, kind: ClipKind): Clip {
  const pcm = d.slice(seg.from, Math.min(seg.to, seg.from + CLIP_MAX[kind] * RATE));
  const k0 = seg.from / HOP;
  const cell = (i: number) => clamp(Math.floor(k0 + i / HOP), 0, t.f0.length - 1);
  // 滤掉高频再找波峰，不会被泛音带偏
  const lp = new Float32Array(pcm.length);
  let y = 0;
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < pcm.length; i++) {
    y += 0.12 * (pcm[i] - y);
    lp[i] = y;
    pos = Math.max(pos, y);
    neg = Math.min(neg, y);
  }
  const sign = pos > -neg ? 1 : -1;
  const at: number[] = [];
  const period: number[] = [];
  let i = 0;
  let voiced = false;
  while (i < pcm.length) {
    const hz = t.f0[cell(i)];
    if (!hz) {
      at.push(i);
      period.push(-HOP / 2);
      i += HOP / 2;
      voiced = false;
      continue;
    }
    const p = RATE / hz;
    const reach = voiced ? p * 0.2 : p * 0.5;
    const mid = voiced ? i : i + p / 2;
    let best = Math.min(Math.round(mid), pcm.length - 1);
    let top = -Infinity;
    for (let j = Math.max(0, Math.floor(mid - reach)); j < Math.min(pcm.length, mid + reach); j++) {
      if (lp[j] * sign > top) {
        top = lp[j] * sign;
        best = j;
      }
    }
    if (at.length && best <= at[at.length - 1]) best = at[at.length - 1] + Math.round(p);
    at.push(best);
    period.push(p);
    i = best + p;
    voiced = true;
  }
  const level = at.map((a) => t.rms[cell(a)]);
  return {
    pcm,
    at: Float32Array.from(at),
    period: Float32Array.from(period),
    level: Float32Array.from(level),
    f0: seg.f0,
    loud: median(level.filter((_, j) => period[j] > 0)) || median(level) || 0.1,
  };
}

type Curve = readonly (readonly [number, number])[];

function curve(pts: Curve, x: number): number {
  for (let i = 1; i < pts.length; i++) {
    if (x > pts[i][0]) continue;
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
}

interface Recipe {
  /** 用哪一声原声 */
  src: ClipKind;
  /** 多长（秒） */
  dur: number;
  /** 音高变化 [时间比例, 原声音高的倍数] */
  pitch: Curve;
  /** 收口 0 ~ 1：1 像捂着嘴的「唔」 */
  dark?: Curve;
  bright?: number;
  rough?: number;
  breath?: number;
}

const RECIPES: Record<ShoutId, Recipe> = {
  ha: { src: 'attack', dur: 0.3, pitch: [[0, 0.95], [0.2, 1.15], [1, 0.8]] },
  hei: { src: 'attack', dur: 0.25, bright: 1.08, pitch: [[0, 1.05], [0.3, 1.25], [1, 1.05]] },
  ya: { src: 'long', dur: 0.36, dark: [[0, 0.7], [0.3, 0], [1, 0]], pitch: [[0, 0.95], [0.35, 1.35], [1, 0.95]] },
  he: { src: 'attack', dur: 0.17, pitch: [[0, 1.1], [1, 0.8]] },
  ora: { src: 'long', dur: 0.6, rough: 0.3, dark: [[0, 0.75], [0.3, 0.6], [0.48, 0], [1, 0]], pitch: [[0, 0.8], [0.3, 0.9], [0.5, 1.35], [1, 0.85]] },
  e: { src: 'hurt', dur: 0.19, dark: [[0, 0.2], [1, 0.4]], pitch: [[0, 1.15], [1, 0.75]] },
  wu: { src: 'hurt', dur: 0.24, dark: [[0, 0.9], [1, 1]], pitch: [[0, 1.05], [1, 0.7]] },
  a: { src: 'long', dur: 0.33, pitch: [[0, 1.4], [0.25, 1.25], [1, 0.75]] },
  gua: { src: 'long', dur: 0.45, rough: 0.35, dark: [[0, 0.9], [0.15, 0.8], [0.35, 0], [1, 0.3]], pitch: [[0, 0.9], [0.3, 1.3], [1, 0.65]] },
  ko1: { src: 'long', dur: 1.15, rough: 0.15, dark: [[0, 0.4], [0.2, 0], [0.75, 0], [1, 0.5]], pitch: [[0, 1], [0.2, 1.45], [0.5, 1.2], [1, 0.55]] },
  ko2: { src: 'long', dur: 1, dark: [[0, 0.95], [0.25, 0.55], [0.7, 0.6], [1, 1]], pitch: [[0, 1], [0.25, 1.1], [1, 0.5]] },
  ko3: { src: 'hurt', dur: 0.75, breath: 0.35, dark: [[0, 0.2], [1, 0.6]], pitch: [[0, 0.9], [1, 0.55]] },
};

/** 一次变形要的全部数（传给 worker 的也是它） */
export interface CloneJob {
  clips: Record<ClipKind, Clip>;
  pitch: number;
  size: number;
  rough: number;
}

/** 玩家的声音 + 角色的身形装备 → 变形的参数：同一个人穿上重甲会更低沉 */
export function cloneJob(own: OwnVoice, v: Voice): CloneJob {
  return { clips: own.clips, pitch: own.pitch * v.bodyPitch ** 0.85, size: own.size * v.bodySize, rough: clamp(own.rough + v.bodyRough, 0, 1) };
}

/** 喊一声：返回 44100 Hz 单声道波形 */
export function cloneShout(job: CloneJob, id: ShoutId): Float32Array {
  const r = RECIPES[id];
  const src = job.clips[r.src];
  const { pcm, at: marks, period, level } = src;
  const size = clamp(job.size * (r.bright ?? 1), 0.5, 1.8);
  const rough = clamp(job.rough + (r.rough ?? 0), 0, 1);
  const T = r.dur * RATE;
  const N = Math.ceil(T + 0.03 * RATE);
  const out = new Float32Array(N);
  const win = new Float32Array(N);
  const S = pcm.length;
  const M = marks.length;
  if (!M || S < 2) return out;

  // 起音原样保留（最像本人）；后面按需要拉长，原声太短就在中段来回走
  const head = Math.min(0.07 * RATE, S * 0.3, T * 0.4);
  const body = S - head;
  const need = T - head;
  const source = (t: number): number => {
    if (t <= head) return t;
    const u = (t - head) / need;
    if (need <= body * 1.8) return head + u * Math.min(body, need * 1.5);
    const a = head + body * 0.15;
    const b = head + body * 0.65;
    if (u > 0.8) return b + ((u - 0.8) / 0.2) * (S - b) * 0.9;
    const q = (((t - head) * 0.7) / (b - a)) % 2;
    return a + (q < 1 ? q : 2 - q) * (b - a);
  };

  let k = 0;
  let cycle = 0;
  for (let t = 0; t < T; ) {
    const p0 = source(t);
    while (k < M - 1 && Math.abs(marks[k + 1] - p0) <= Math.abs(marks[k] - p0)) k++;
    while (k > 0 && Math.abs(marks[k - 1] - p0) < Math.abs(marks[k] - p0)) k--;
    // 拉长时别老用同一片，不然有金属味
    let m = k;
    if (t > head && need > body) {
      const j = clamp(k + Math.floor(Math.random() * 3) - 1, 0, M - 1);
      if (period[j] > 0 === period[k] > 0) m = j;
    }
    const voiced = period[m] > 0;
    const p = Math.abs(period[m]);
    let step: number;
    if (voiced) {
      const sway = clamp(RATE / p / src.f0, 0.8, 1.25) ** 0.3;
      const hz = clamp(src.f0 * curve(r.pitch, t / T) * job.pitch * sway, 55, 900);
      step = (RATE / hz) * (1 + (Math.random() - 0.5) * (0.012 + rough * 0.14));
    } else step = p * (0.9 + Math.random() * 0.2);
    const h = clamp(p / size, 8, 1200);
    const even = t > head ? clamp((src.loud / (level[m] || src.loud)) ** 0.6, 0.3, 3) : 1;
    const g = even * (1 - rough * (cycle++ % 2 ? 0.4 : 0));
    const c = Math.round(t);
    for (let j = Math.max(-Math.floor(h), -c); j <= h && c + j < N; j++) {
      const q = marks[m] + j * size;
      const i = Math.floor(q);
      if (i < 0 || i + 1 >= S) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * j) / h);
      out[c + j] += (pcm[i] + (pcm[i + 1] - pcm[i]) * (q - i)) * w * g;
      win[c + j] += w;
    }
    t += Math.max(8, step);
  }

  // 气声、收口（低通）、失真、收尾；最后统一音量
  const drive = 1 + rough * 4;
  let l1 = 0;
  let l2 = 0;
  let lp = 1;
  let fade = 1;
  let sq = 0;
  let n = 0;
  let peak = 0;
  for (let i = 0; i < N; i++) {
    const x = Math.min(1, i / T);
    if (i % 32 === 0) {
      if (r.dark) lp = 1 - Math.exp((-2 * Math.PI * 14000 * 0.045 ** curve(r.dark, x)) / RATE);
      fade = x < 0.6 ? 1 : Math.max(0, 1 - (x - 0.6) / 0.4) ** 1.2;
    }
    let v = out[i] / Math.max(0.6, win[i]);
    if (r.breath) v = v * (1 - r.breath) + (Math.random() * 2 - 1) * Math.abs(v) * r.breath * 1.6;
    if (r.dark) {
      l1 += lp * (v - l1);
      l2 += lp * (l1 - l2);
      v = l2;
    }
    if (rough) v = Math.tanh(v * drive) / Math.tanh(drive);
    v *= Math.min(1, i / (0.004 * RATE)) * fade;
    out[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if (a > 0.01) {
      sq += a * a;
      n++;
    }
  }
  const gain = Math.min(0.9 / (peak || 1), 0.24 / (Math.sqrt(sq / (n || 1)) || 1));
  for (let i = 0; i < N; i++) out[i] *= gain;
  return out;
}
