import { describe, expect, it } from 'vitest';
import { DATA_KEYS } from '../src/account/session';
import { CLIP_KINDS, RATE, cloneJob, cloneShout, extractClips, track, type OwnVoice } from '../src/audio/clone';
import { sanitizeOwn } from '../src/audio/cloneStore';
import { SoundDirector } from '../src/audio/director';
import { SHOUT_IDS, voiceFor, voiceKey, type Voice } from '../src/audio/voice';

// 用玩家自己的声音喊：测试里的「录音」是锯齿波过两个共振峰，像一个人在喊「啊」。

/** 几声「啊」：[秒, 音高 Hz, 响度]，中间隔 0.4 秒 */
function recording(shouts: [number, number, number][], noise = 0.0005): Float32Array {
  const gap = 0.4;
  const total = shouts.reduce((n, [d]) => n + d + gap, gap);
  const out = new Float32Array(Math.ceil(total * RATE));
  let at = gap * RATE;
  for (const [dur, hz, loud] of shouts) {
    const n = dur * RATE;
    let phase = 0;
    const st = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      phase = (phase + hz / RATE) % 1;
      const x = 1 - 2 * phase;
      let y = 0;
      [800, 1250].forEach((f, k) => {
        const r = Math.exp((-Math.PI * 100) / RATE);
        const v = x * 0.008 + 2 * r * Math.cos((2 * Math.PI * f) / RATE) * st[k * 2] - r * r * st[k * 2 + 1];
        st[k * 2 + 1] = st[k * 2];
        st[k * 2] = v;
        y += v;
      });
      out[Math.floor(at + i)] = y * loud * Math.min(1, i / 500, (n - i) / 500);
    }
    at += n + gap * RATE;
  }
  let seed = 1;
  return out.map((v) => {
    seed = (seed * 16807) % 2147483647;
    return v + (seed / 2147483647 - 0.5) * 2 * noise;
  });
}

const own = (o: Partial<OwnVoice> = {}): OwnVoice => ({ rev: 'r1', on: true, pitch: 1, size: 1, rough: 0, clips: extractClips(recording([[1.4, 160, 0.3], [0.3, 200, 0.4], [0.25, 180, 0.3]])).clips!, ...o });
const std = voiceFor('standard', []);
/** 一声的音高（中位数） */
function pitchOf(pcm: Float32Array): number {
  const f = Array.from(track(pcm).f0).filter((v) => v > 0).sort((a, b) => a - b);
  return f[f.length >> 1];
}

describe('从录音里剪出三声', () => {
  it('最长的当「啊」，剩下的按响度；音高量得准，留下的片段不超过 1 秒', () => {
    const r = extractClips(recording([[0.3, 200, 0.4], [1.4, 160, 0.3], [0.25, 180, 0.2]]));
    expect(r.count).toBe(3);
    expect(r.issues).toEqual([]);
    expect(Math.abs(r.clips!.long.f0 - 160)).toBeLessThan(4);
    expect(Math.abs(r.clips!.attack.f0 - 200)).toBeLessThan(5);
    expect(Math.abs(r.clips!.hurt.f0 - 180)).toBeLessThan(5);
    expect(r.clips!.long.pcm.length).toBeLessThanOrEqual(RATE);
    for (const k of ['attack', 'hurt'] as const) expect(r.clips![k].pcm.length).toBeLessThanOrEqual(RATE * 0.6);
  });

  it('只喊了一声也能用；太短、杂音大会提醒', () => {
    const one = extractClips(recording([[0.25, 220, 0.4]]));
    expect(one.clips).not.toBeNull();
    expect(one.issues).toContain('short');
    expect(extractClips(recording([[1, 220, 0.4]], 0.15)).issues).toContain('noisy');
  });

  it('没声音、只有噪声、空的都不给', () => {
    expect(extractClips(new Float32Array(RATE)).issues).toEqual(['silent']);
    expect(extractClips(new Float32Array(0)).clips).toBeNull();
    expect(extractClips(recording([], 0.2)).clips).toBeNull();
    expect(extractClips(new Float32Array(RATE).fill(NaN)).clips).toBeNull();
  });
});

describe('变形', () => {
  it('12 声都有声音、没有坏数、不爆音', () => {
    const job = cloneJob(own(), std);
    for (const id of SHOUT_IDS) {
      const pcm = cloneShout(job, id);
      let peak = 0;
      for (const v of pcm) {
        if (!Number.isFinite(v)) throw new Error(id);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak, id).toBeGreaterThan(0.3);
      expect(peak, id).toBeLessThanOrEqual(0.901);
    }
  });

  it('音高跟着玩家调的走，也跟着身形和装备走', () => {
    const at = (o: OwnVoice, v: Voice) => pitchOf(cloneShout(cloneJob(o, v), 'ha'));
    const base = at(own(), std);
    expect(at(own({ pitch: 1.4 }), std) / base).toBeGreaterThan(1.25);
    const heavy = voiceFor('standard:120:120', [{ slot: 'torso', tags: ['metal'], stats: { wgt: 40 } }]);
    expect(at(own(), heavy) / base).toBeLessThan(0.8);
    // 男女是玩家自己的，不跟着角色的脸变
    expect(cloneJob(own(), voiceFor('agile', [])).pitch).toBe(1);
  });
});

describe('接进对局', () => {
  function setup() {
    const ready: Voice[] = [];
    const d = new SoundDirector({ play: () => {}, shout: () => {}, prepareVoice: (v) => ready.push(v) });
    d.setItems([[], []], ['standard', 'agile']);
    ready.length = 0;
    return { d, ready };
  }

  it('只有自己那一边换成自己的声音，换装备后还在', () => {
    const { d, ready } = setup();
    const v = own();
    d.setOwn(1, v);
    expect(ready.map((x) => x.own?.rev)).toEqual([undefined, 'r1']);
    ready.length = 0;
    d.setItems([[], []], ['standard', 'standard']);
    expect(ready.map((x) => x.own?.rev)).toEqual([undefined, 'r1']);
  });

  it('关掉、观战、没录过：都是合成的', () => {
    for (const [who, v] of [[0, own({ on: false })], [null, own()], [0, null]] as const) {
      const { d, ready } = setup();
      d.setOwn(who, v);
      d.setItems([[], []], ['standard', 'agile']);
      expect(ready.every((x) => !x.own)).toBe(true);
    }
  });

  it('重录、换身形都要重新做，合成音色变了不用', () => {
    const k = (rev: string, v: Voice) => voiceKey({ ...v, own: own({ rev }) });
    expect(k('a', std)).not.toBe(k('b', std));
    expect(k('a', std)).not.toBe(k('a', voiceFor('standard:120:100', [])));
    expect(k('a', std)).toBe(k('a', voiceFor('agile', [])));
    expect(k('a', std)).not.toBe(voiceKey(std));
  });
});

describe('存在本机的', () => {
  it('不在账户同步的数据里', () => {
    expect(DATA_KEYS.some((k) => k.includes('voice'))).toBe(false);
  });

  it('好的原样读回来，超范围的夹回来，坏的当没有', () => {
    const v = own();
    expect(sanitizeOwn(v)).toEqual(v);
    expect(sanitizeOwn({ ...v, pitch: 99, rough: NaN })).toMatchObject({ pitch: 1.6, rough: 0 });
    expect(sanitizeOwn(undefined)).toBeNull();
    expect(sanitizeOwn({ rev: 'x' })).toBeNull();
    for (const k of CLIP_KINDS) {
      expect(sanitizeOwn({ ...v, clips: { ...v.clips, [k]: undefined } })).toBeNull();
      expect(sanitizeOwn({ ...v, clips: { ...v.clips, [k]: { ...v.clips[k], at: new Float32Array(1) } } })).toBeNull();
    }
  });
});
