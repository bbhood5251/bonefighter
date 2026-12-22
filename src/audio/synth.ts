import { RATE, cloneJob, cloneShout, type CloneJob } from './clone';
import type { SoundId } from './presets';
import { SHOUT_IDS, renderShout, voiceKey, type ShoutId, type Voice } from './voice';

// WebAudio 合成音效：每个音效由噪声爆发（滤波扫频）+ 正弦/三角音（变调）+ 金属泛音拼出来。
// 浏览器要求用户先交互才能出声，所以 AudioContext 在第一次按键/点击后才创建。

export interface PlayOptions {
  /** 重击：更响、更低沉 */
  heavy?: boolean;
  /** 左右声道 -1 ~ 1 */
  pan?: number;
  /** 相对音量 0 ~ 1 */
  volume?: number;
}

type Out = AudioNode;

/** 喊声相对其他音效的音量 */
const SHOUT_GAIN = 0.6;
/** 最多留几种音色合成好的喊声（闯关模式的敌人多） */
const MAX_VOICES = 12;

/** 玩家自己的声音：在后台线程里变好；开不了线程就在这里一声一声做 */
async function renderOwn(job: CloneJob, set: Partial<Record<ShoutId, AudioBuffer>>): Promise<void> {
  const put = (id: ShoutId, pcm: Float32Array): void => {
    const b = new AudioBuffer({ length: pcm.length, sampleRate: RATE, numberOfChannels: 1 });
    b.copyToChannel(pcm, 0);
    set[id] = b;
  };
  try {
    const w = new Worker(new URL('./cloneWorker.ts', import.meta.url), { type: 'module' });
    await new Promise<void>((resolve, reject) => {
      w.onmessage = (e: MessageEvent<{ id: ShoutId; pcm: Float32Array } | { done: true }>) => ('done' in e.data ? resolve() : put(e.data.id, e.data.pcm));
      w.onerror = (e) => {
        e.preventDefault();
        reject(new Error(e.message));
      };
      w.postMessage(job);
    }).finally(() => w.terminate());
  } catch {
    for (const id of SHOUT_IDS) {
      if (set[id]) continue;
      put(id, cloneShout(job, id));
      await new Promise((r) => setTimeout(r, 25));
    }
  }
}

export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<string, number>();
  /** 音色 → 合成好的喊声 */
  private shouts = new Map<string, Partial<Record<ShoutId, AudioBuffer>>>();
  /** 每一方正在喊的那一声：再喊时掐掉上一声（一个人只有一张嘴） */
  private mouths: ({ src: AudioBufferSourceNode; gain: GainNode } | undefined)[] = [];
  volume = 0.7;
  muted = false;

  /** 在用户手势里调用一次（之后才有声音） */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master = this.ctx.createGain();
      this.master.connect(comp).connect(this.ctx.destination);
      const n = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, n, n);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  play(id: SoundId, o: PlayOptions = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || ctx.state !== 'running') return;
    // 同一个声音 25ms 内只响一次（双方同帧相杀等）
    const now = ctx.currentTime;
    if (now - (this.last.get(id) ?? -1) < 0.025) return;
    this.last.set(id, now);

    const out = ctx.createGain();
    out.gain.value = this.volume * (o.volume ?? 1) * (o.heavy ? 1.15 : 0.85);
    let node: AudioNode = out;
    if (o.pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      out.connect(p);
      node = p;
    }
    node.connect(this.master);
    RECIPES[id]?.(this.kit(out, now), !!o.heavy);
  }

  /** 把这种音色的喊声都先合成好（离线渲染，不需要用户手势）。一声一声排队做，不卡画面 */
  prepareVoice(v: Voice): void {
    if (typeof OfflineAudioContext === 'undefined') return;
    const key = voiceKey(v);
    const had = this.shouts.get(key);
    // 重新放一次 = 最近用过，淘汰时先扔最久没用的
    this.shouts.delete(key);
    const set = had ?? {};
    this.shouts.set(key, set);
    if (had) return;
    if (this.shouts.size > MAX_VOICES) this.shouts.delete(this.shouts.keys().next().value!);
    void (async () => {
      if (v.own) return renderOwn(cloneJob(v.own, v), set);
      for (const id of SHOUT_IDS) {
        set[id] = await renderShout(id, v);
        // 隔一两帧再做下一声：闯关模式打到一半会来新对手
        await new Promise((r) => setTimeout(r, 25));
      }
    })().catch(() => {
      /* 合成不了就没有喊声，不影响别的音效 */
    });
  }

  /** 第 who 个角色喊一声。还没合成好就不出声 */
  shout(who: number, v: Voice, id: ShoutId, o: PlayOptions = {}): void {
    const ctx = this.ctx;
    const buffer = this.shouts.get(voiceKey(v))?.[id];
    if (!ctx || !this.master || !buffer || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const prev = this.mouths[who];
    if (prev) {
      prev.gain.gain.setTargetAtTime(0, now, 0.012);
      prev.src.stop(now + 0.08);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    // 每次高低差一点，听着不像同一段录音
    src.playbackRate.value = 0.96 + Math.random() * 0.08;
    const gain = ctx.createGain();
    gain.gain.value = this.volume * SHOUT_GAIN * (o.volume ?? 1);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, o.pan ?? 0));
    src.connect(gain).connect(pan).connect(this.master);
    src.start(now);
    const mouth = { src, gain };
    this.mouths[who] = mouth;
    src.onended = () => {
      if (this.mouths[who] === mouth) this.mouths[who] = undefined;
    };
  }

  /** 拼声音用的小工具，绑定到某个输出 */
  private kit(out: Out, t0: number): Kit {
    const ctx = this.ctx!;
    const env = (g: GainNode, at: number, peak: number, attack: number, decay: number) => {
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    };
    return {
      noise: (dur, type, f0, f1, q = 1, peak = 0.8, delay = 0) => {
        const at = t0 + delay;
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.playbackRate.value = 0.8 + Math.random() * 0.4;
        const filt = ctx.createBiquadFilter();
        filt.type = type;
        filt.Q.value = q;
        filt.frequency.setValueAtTime(f0, at);
        filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
        const g = ctx.createGain();
        env(g, at, peak, 0.004, dur);
        src.connect(filt).connect(g).connect(out);
        src.start(at, Math.random() * 0.5);
        src.stop(at + dur + 0.05);
      },
      tone: (dur, f0, f1, type = 'sine', peak = 0.6, delay = 0) => {
        const at = t0 + delay;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(f0, at);
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
        const g = ctx.createGain();
        env(g, at, peak, 0.003, dur);
        osc.connect(g).connect(out);
        osc.start(at);
        osc.stop(at + dur + 0.05);
      },
      ring: (dur, freqs, peak = 0.3, delay = 0) => {
        // 金属：几组不成整数倍的泛音，各自衰减
        freqs.forEach((f, i) => {
          const at = t0 + delay;
          const osc = ctx.createOscillator();
          osc.frequency.value = f * (1 + (Math.random() - 0.5) * 0.01);
          const g = ctx.createGain();
          env(g, at, peak / (1 + i * 0.6), 0.002, dur / (1 + i * 0.3));
          osc.connect(g).connect(out);
          osc.start(at);
          osc.stop(at + dur + 0.05);
        });
      },
    };
  }
}

interface Kit {
  noise(dur: number, type: BiquadFilterType, f0: number, f1: number, q?: number, peak?: number, delay?: number): void;
  tone(dur: number, f0: number, f1: number, type?: OscillatorType, peak?: number, delay?: number): void;
  ring(dur: number, freqs: number[], peak?: number, delay?: number): void;
}

const RECIPES: Record<SoundId, (k: Kit, heavy: boolean) => void> = {
  hit_light: (k, h) => {
    k.noise(0.07, 'bandpass', 2200, 700, 1.2, 0.9);
    k.tone(0.08, h ? 140 : 180, 60);
  },
  hit_heavy: (k) => {
    k.noise(0.16, 'lowpass', 2400, 260, 0.8, 1);
    k.tone(0.22, 120, 38, 'sine', 0.9);
  },
  hit_metal: (k, h) => {
    k.noise(0.04, 'highpass', 3000, 6000, 0.7, 0.7);
    k.ring(h ? 0.55 : 0.38, h ? [420, 1090, 1730, 2470] : [560, 1440, 2290, 3260], 0.35);
    k.tone(0.1, h ? 120 : 160, 60, 'sine', 0.6);
  },
  hit_slash: (k, h) => {
    k.noise(h ? 0.18 : 0.12, 'bandpass', 7000, 1800, 2.5, 0.9);
    k.tone(0.06, 200, 80, 'sine', 0.4);
  },
  hit_claw: (k) => {
    for (let i = 0; i < 3; i++) k.noise(0.06, 'bandpass', 6500 - i * 800, 2500, 3, 0.7, i * 0.03);
    k.tone(0.07, 190, 70, 'sine', 0.35);
  },
  hit_fire: (k, h) => {
    k.noise(h ? 0.35 : 0.25, 'lowpass', 3500, 300, 0.7, 0.9);
    for (let i = 0; i < 5; i++) k.noise(0.015, 'highpass', 4000, 5000, 1, 0.4, 0.03 + Math.random() * 0.18);
    k.tone(0.16, 130, 45, 'sine', 0.7);
  },
  block: (k) => {
    k.noise(0.05, 'bandpass', 900, 500, 2, 0.6);
    k.tone(0.06, 240, 120, 'triangle', 0.35);
  },
  block_metal: (k) => {
    k.noise(0.03, 'highpass', 3500, 6000, 0.7, 0.5);
    k.ring(0.24, [760, 1910, 3020], 0.3);
  },
  hurt_metal: (k) => {
    k.ring(0.3, [310, 820, 1370], 0.25);
  },
  whoosh_light: (k) => k.noise(0.12, 'bandpass', 500, 2600, 1.5, 0.25),
  whoosh_heavy: (k) => k.noise(0.2, 'bandpass', 260, 1300, 1.2, 0.35),
  whoosh_blade: (k) => {
    k.noise(0.16, 'highpass', 2200, 7000, 0.8, 0.3);
    k.tone(0.22, 2400, 3300, 'sine', 0.06);
  },
  whoosh_fire: (k) => {
    k.noise(0.26, 'lowpass', 350, 2200, 0.8, 0.45);
    k.tone(0.2, 70, 110, 'sine', 0.25);
  },
  jump: (k) => {
    k.noise(0.06, 'lowpass', 900, 400, 1, 0.3);
    k.tone(0.07, 180, 300, 'sine', 0.12);
  },
  jump_wind: (k) => k.noise(0.18, 'bandpass', 400, 3000, 1.8, 0.35),
  jump_wings: (k) => {
    k.noise(0.08, 'lowpass', 700, 250, 1, 0.5);
    k.noise(0.08, 'lowpass', 700, 250, 1, 0.4, 0.1);
  },
  land: (k) => {
    k.tone(0.08, 95, 50, 'sine', 0.45);
    k.noise(0.05, 'lowpass', 500, 200, 1, 0.3);
  },
  land_heavy: (k) => {
    k.tone(0.18, 75, 32, 'sine', 0.8);
    k.noise(0.1, 'lowpass', 600, 150, 1, 0.5);
  },
  land_metal: (k) => {
    k.tone(0.1, 90, 45, 'sine', 0.5);
    k.ring(0.16, [880, 2210], 0.12, 0.01);
  },
  projectile: (k) => {
    k.tone(0.22, 420, 950, 'triangle', 0.3);
    k.noise(0.18, 'bandpass', 800, 2400, 2, 0.25);
  },
  projectile_fire: (k) => {
    k.noise(0.35, 'lowpass', 300, 2600, 0.9, 0.6);
    k.tone(0.25, 90, 160, 'sawtooth', 0.12);
  },
  projectile_wind: (k) => {
    k.noise(0.24, 'bandpass', 1200, 5200, 4, 0.5);
    k.tone(0.18, 1500, 2700, 'sine', 0.05);
  },
  evade: (k) => {
    // 一阵往下滑的气流 + 轻的高音
    k.noise(0.22, 'bandpass', 3200, 900, 3, 0.3);
    k.tone(0.18, 1600, 2400, 'sine', 0.08);
  },
  justguard: (k) => {
    // 清脆的金属「叮」
    k.ring(0.5, [1568, 2349, 3136], 0.22);
    k.noise(0.06, 'highpass', 5000, 5000, 1, 0.2);
  },
  jump_jet: (k) => {
    // 推进器点火：低沉的轰鸣 + 一阵往上冲的气流
    k.noise(0.35, 'lowpass', 900, 300, 1, 0.7);
    k.noise(0.25, 'bandpass', 600, 2400, 2, 0.35);
    k.tone(0.25, 70, 140, 'sawtooth', 0.15);
  },
  super: (k) => {
    // 往上冲的扫频 + 一声亮的和弦 + 一阵气流
    k.tone(0.45, 180, 1400, 'sawtooth', 0.22);
    k.ring(0.9, [523, 784, 1047, 1568], 0.25);
    k.noise(0.5, 'bandpass', 600, 3000, 2, 0.35);
  },
  parry: (k) => {
    k.noise(0.04, 'highpass', 4000, 8000, 1, 0.6);
    k.ring(0.6, [880, 1320, 1980, 2640], 0.3);
  },
  grab: (k) => {
    k.noise(0.1, 'bandpass', 1300, 700, 1.5, 0.5);
    k.tone(0.08, 140, 70, 'sine', 0.4);
  },
  tech: (k) => {
    k.noise(0.04, 'highpass', 2500, 4000, 1, 0.8);
    k.tone(0.08, 1300, 900, 'triangle', 0.25);
  },
  knockdown: (k) => {
    k.tone(0.3, 70, 28, 'sine', 0.9);
    k.noise(0.18, 'lowpass', 700, 120, 1, 0.6);
  },
  ko: (k) => {
    k.tone(0.9, 85, 24, 'sine', 1);
    k.noise(0.7, 'lowpass', 1600, 80, 0.8, 0.8);
    k.ring(1.2, [130, 330, 520], 0.2, 0.02);
  },
  clash: (k) => {
    k.noise(0.05, 'highpass', 4000, 8000, 1, 0.7);
    k.ring(0.35, [1240, 2950, 4100], 0.25);
  },
  armor: (k) => k.ring(0.8, [180, 432, 610, 905], 0.35),
  round_fight: (k) => {
    k.tone(0.35, 660, 660, 'triangle', 0.3);
    k.tone(0.45, 990, 990, 'triangle', 0.3, 0.12);
  },
};
