import { describe, expect, it } from 'vitest';
import { SHOUT_REST, SoundDirector } from '../src/audio/director';
import { shoutFrames, voiceFor, type ShoutId, type Voice } from '../src/audio/voice';
import { createWorld, enemies, step as brawlStep, viewOf } from '../src/brawl/world';
import { BOSS_KITS, KITS, kitLook } from '../src/data/kits';
import { itemsBuild, loadoutItems } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 角色喊声：性别 / 身形 / 装备 → 音色，以及对局里什么时候喊、谁打断谁。

const kitVoice = (id: string) => {
  const l = kitLook([...KITS, ...BOSS_KITS].find((k) => k.id === id)!);
  return voiceFor(l.body, loadoutItems(l.loadout));
};

describe('音色', () => {
  it('女声比男声高，轻灵比矫健尖', () => {
    expect(voiceFor('agile', []).f0).toBeGreaterThan(voiceFor('standard', []).f0 * 1.3);
    expect(voiceFor('lithe', []).f0).toBeGreaterThan(voiceFor('agile', []).f0);
    expect(voiceFor('lithe', []).size).toBeGreaterThan(voiceFor('standard', []).size);
  });

  it('大个子、胖的、装备重的更低沉，小个子更高', () => {
    const f = (b: string, wgt = 0) => voiceFor(b, [{ slot: 'torso', tags: [], stats: { wgt } }]).f0;
    expect(f('standard:120:100')).toBeLessThan(f('standard'));
    expect(f('standard:100:120')).toBeLessThan(f('standard'));
    expect(f('standard:85:100')).toBeGreaterThan(f('standard'));
    expect(f('standard', 40)).toBeLessThan(f('standard'));
  });

  it('男女先看脸，再看体型', () => {
    const face = (id: string) => [{ id, slot: 'face', tags: [] }];
    expect(voiceFor('standard', face('ex_face')).f0).toBeGreaterThan(230);
    expect(voiceFor('lithe', face('jg_face')).f0).toBeLessThan(200);
    // 自定义的脸不知道男女：看体型
    expect(voiceFor('lithe', face('my_face')).f0).toBe(voiceFor('lithe', []).f0);
    expect(voiceFor('standard', face('constructor')).f0).toBe(voiceFor('standard', []).f0);
  });

  it('套装：女角色高、重甲低、巨像是机器声', () => {
    for (const w of ['waltz', 'exorcist', 'crimson']) for (const m of ['flame', 'juggernaut', 'hunyuan']) expect(kitVoice(w).f0).toBeGreaterThan(kitVoice(m).f0);
    expect(kitVoice('juggernaut').f0).toBeLessThan(kitVoice('ninja').f0 * 0.7);
    expect(kitVoice('colossus').robot).toBeGreaterThan(0.5);
    for (const k of KITS) expect(kitVoice(k.id).robot).toBe(0);
  });

  it('不认识的体型也有正常的音色', () => {
    for (const b of ['', 'nope', 'standard:999:999', 'lithe:1:1']) for (const n of Object.values(voiceFor(b, []))) expect(Number.isFinite(n)).toBe(true);
  });
});

describe('什么时候喊', () => {
  function setup(bodies: [string, string] | undefined = ['lithe', 'standard']) {
    const s = createGame([itemsBuild([], []), itemsBuild([], [])]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[0].x = 600 * SUB;
    s.fighters[1].x = 680 * SUB;
    const heard: { who: number; voice: Voice; id: ShoutId }[] = [];
    const ready: Voice[] = [];
    const d = new SoundDirector({ play: () => {}, shout: (who, voice, id) => heard.push({ who, voice, id }), prepareVoice: (v) => ready.push(v) });
    d.setItems([[], []], bodies);
    return { s, d, heard, ready };
  }
  const hit = (heavy: boolean, attacker: 0 | 1 = 0): HitEvent => ({ kind: 'hit', attacker, x: 640, y: 100, heavy, combo: 1, damage: 30, move: 's_lp' });

  /** 从 frame 起每帧挨一下重的，直到喊出一声；返回那一帧（不是每次挨打都喊） */
  const untilShout = (d: SoundDirector, s: GameState, heard: unknown[], frame: number): number => {
    const n = heard.length;
    for (let f = frame; f < frame + 60; f++) {
      d.ingest(f, [hit(true)], s);
      if (heard.length > n) return f;
    }
    throw new Error('一直没喊');
  };

  it('挨打的人用自己的音色喊；没给体型就不喊', () => {
    const { s, d, heard, ready } = setup();
    untilShout(d, s, heard, 5);
    expect(heard).toHaveLength(1);
    expect(heard[0].who).toBe(1);
    expect(heard[0].voice).toEqual(voiceFor('standard', []));
    expect(ready).toHaveLength(2);
    const mute = setup(undefined as never);
    mute.d.setItems([[], []]);
    for (let f = 5; f < 100; f++) mute.d.ingest(f, [hit(false)], mute.s);
    expect(mute.heard).toHaveLength(0);
  });

  it('连段里不会每一下都叫；喊完歇一会儿才再喊；重算同一帧不重复', () => {
    const { s, d, heard } = setup();
    const f = untilShout(d, s, heard, 5);
    d.ingest(f, [hit(true)], s);
    const quiet = shoutFrames(heard[0].id) + SHOUT_REST;
    for (let t = 1; t < quiet; t++) d.ingest(f + t, [hit(true)], s);
    expect(heard).toHaveLength(1);
    untilShout(d, s, heard, f + quiet);
    expect(heard).toHaveLength(2);
  });

  it('KO 打断挨打的叫声；重开一局后照常喊', () => {
    const { s, d, heard } = setup();
    s.frame = untilShout(d, s, heard, 500);
    s.fighters[1].state = 'ko';
    d.observe(s);
    expect(heard.map((h) => h.id.slice(0, 2))[1]).toBe('ko');
    d.reset();
    untilShout(d, s, heard, 5);
    expect(heard).toHaveLength(3);
  });

  it('两边音色一样时 P2 低一点', () => {
    const { ready } = setup(['agile', 'agile']);
    expect(ready[1].f0).toBeLessThan(ready[0].f0);
  });

  it('实际对打：重拳偶尔喊，连点轻拳不喊', () => {
    const run = (btn: number) => {
      const g = setup();
      g.s.fighters[0].x = 200 * SUB;
      g.s.fighters[1].x = 1100 * SUB;
      let moves = 0;
      let prev = -1;
      for (let t = 0; t < 3600; t++) {
        step(g.s, [t % 60 === 0 ? btn : 0, 0]);
        g.d.ingest(g.s.frame, g.s.events, g.s);
        g.d.observe(g.s);
        const f = g.s.fighters[0].move?.frame ?? -1;
        if (f >= 0 && prev < 0) moves++;
        prev = f;
      }
      return { moves, shouts: g.heard.length };
    };
    const hp = run(IN.HP);
    const lp = run(IN.LP);
    expect(hp.moves).toBeGreaterThan(10);
    expect(hp.shouts).toBeGreaterThan(0);
    expect(hp.shouts).toBeLessThan(hp.moves / 2);
    expect(lp.shouts).toBe(0);
  });

  it('横板过关：玩家和眼前的敌人都会喊', () => {
    const w = createWorld({ seed: 't1', stance: 'karate', cosmetics: [], body: 'lithe', colors: '' });
    const who = new Set<number>();
    const d = new SoundDirector({ play: () => {}, shout: (i) => who.add(i) });
    for (let t = 0; t < 2400; t++) {
      const p = w.actors[0];
      const foe = enemies(w)[0] ?? null;
      const dir = foe && foe.f.x < p.f.x ? IN.LEFT : IN.RIGHT;
      brawlStep(w, foe && Math.abs(foe.f.x - p.f.x) < 90 * SUB ? (t % 24 < 3 ? IN.LP : 0) : dir);
      // 和 brawl/page.ts 的 tick 一样接
      d.setVoices([voiceFor(p.body, p.items), foe ? voiceFor(foe.body, foe.items) : undefined]);
      for (const e of w.events) d.ingest(w.frame, [e], { builds: [e.src.build, e.src.build] } as unknown as GameState);
      d.observe(viewOf(w, p, foe));
    }
    expect([...who].sort()).toEqual([0, 1]);
  });
});
