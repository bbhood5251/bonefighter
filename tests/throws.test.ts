import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { BASE_STATS, computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { STAGE_RIGHT, createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';
import { CLIPS, clipMeta } from '../src/render/animations';
import { animate, grabCarry } from '../src/render/animator';

// 三个指令投各有各的样子：炎缚（远、慢、掐住烧半秒）、抱摔（从头顶甩到身后）、碎岳投（举过头顶扔到对面版边）。

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const hcb = (btn: number) => [R, D | R, D, D | L, L | btn];
const qcb2 = (btn: number) => [D, D | L, L, D, D | L, L | btn];
const mage = () => loadoutBuild(KITS.find((k) => k.id === 'crimson')!.loadout);
/** 重装路线的两个投：直接给招，不凑装备 */
const grappler = computeBuild(BASE_STATS, {
  moves: SKILL_RULES.filter((r) => r.grants === 'sp_suplex' || r.grants === 'su_grave').map((r) => r.grants!),
  passives: [], normals: {}, mods: [],
});

function fight(b0: FighterBuild, gap: number, x0 = 400): GameState {
  const s = createGame([b0, itemsBuild([], [])]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = x0 * SUB;
  s.fighters[1].x = (x0 + gap) * SUB;
  return s;
}

function run(s: GameState, inputs: number[], frames: number, each?: (t: number) => void): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, 0]);
    ev.push(...s.events);
    each?.(t);
  }
  return ev;
}

describe('投技的抓住阶段', () => {
  it('三个指令投各有自己的出手片段、抓住片段和被投方的轨迹；抓住片段的帧数 = 定住的帧数', () => {
    const seen = new Set<string>();
    for (const id of ['sp_flamegrab', 'sp_suplex', 'su_grave']) {
      const m = MOVES[id];
      expect(CLIPS[id], id).toBeDefined();
      const hold = clipMeta(id).grabHold!;
      expect(hold, id).toBeDefined();
      expect(CLIPS[hold.clip].length, id).toBe(m.grab!.hold);
      // 轨迹从身前地面开始，结束在投出去的位置
      expect(hold.carry[0].slice(0, 3)).toEqual([0, CHAR.throwHold, 0]);
      const last = hold.carry[hold.carry.length - 1];
      expect(last[0], id).toBe(m.grab!.hold);
      const rel = m.grab!.release;
      if (rel) expect([last[1], last[2]], id).toEqual([rel.x, rel.y]);
      seen.add(hold.clip);
    }
    expect(seen.size).toBe(3);
    // 普通投还是原来的：没有抓住片段
    expect(clipMeta('throw_f').grabHold).toBeUndefined();
  });

  it('抓住期间投方播抓住片段、被投方跟着轨迹走；投出去之后回到招式自己的片段', () => {
    const s = fight(grappler, 70);
    const clips = new Set<string>();
    let maxY = 0;
    run(s, hcb(IN.HP), 60, () => {
      const a = animate(s.fighters[0], { fwd: 1, back: 1, run: 1, backdash: 1 }, s.builds[0]);
      if (s.fighters[0].state === 'attack') clips.add(a.clip);
      const c = grabCarry(s.fighters[0], s.fighters[1], s.builds[0]);
      if (c) maxY = Math.max(maxY, c.y);
    });
    expect([...clips].sort()).toEqual(['sp_suplex', 'sp_suplex_hold']);
    expect(maxY).toBeGreaterThan(80);
  });
});

describe('动作不重播', () => {
  it('抓住片段只走一遍；投出去之后招式片段的帧号不回到出手那一段', () => {
    for (const [id, inp, b] of [['sp_suplex', hcb(IN.HP), grappler], ['su_grave', qcb2(IN.HP), grappler], ['sp_flamegrab', hcb(IN.HP), mage()]] as const) {
      const s = fight(b, 70);
      s.fighters[0].meter = CHAR.meterBar;
      const m = MOVES[id];
      let lastHold = -1;
      let released = false;
      let seenHold = 0;
      run(s, [...inp], 150, () => {
        const f = s.fighters[0];
        if (f.state !== 'attack' || f.move?.id !== id) return;
        const a = animate(f, { fwd: 1, back: 1, run: 1, backdash: 1 }, s.builds[0]);
        if (a.clip.endsWith('_hold')) {
          // 抓住片段的帧号只增不减（投出去的顿帧里停在最后一帧）
          expect(a.frame, `${id} hold`).toBeGreaterThanOrEqual(lastHold);
          expect(released, `${id} 投出去之后又回到抓住片段`).toBe(false);
          lastHold = a.frame;
          seenHold++;
        } else if (f.move.hit) {
          released = true;
          expect(a.frame, `${id} after`).toBeGreaterThanOrEqual(m.startup + m.active - 1);
        }
      });
      expect(lastHold, id).toBe(m.grab!.hold);
      expect(seenHold, id).toBeGreaterThanOrEqual(m.grab!.hold! + m.hitstop - 2);
      expect(released, id).toBe(true);
    }
  });
});

describe('炎缚', () => {
  it('抓得比别的投都远，但出手也慢得多', () => {
    const m = MOVES.sp_flamegrab;
    for (const id of ['throw_f', 'sp_suplex', 'su_grave']) {
      expect(m.grab!.range, id).toBeGreaterThan(MOVES[id].grab!.range);
      expect(m.startup, id).toBeGreaterThanOrEqual(MOVES[id].startup * 2);
    }
    // 100 像素外抱摔够不着，炎缚抓得到
    expect(run(fight(mage(), 104), hcb(IN.HP), 40).some((e) => e.kind === 'grab')).toBe(true);
    expect(run(fight(grappler, 104), hcb(IN.HP), 40).some((e) => e.kind === 'grab')).toBe(false);
  });

  it('抓住后烧半秒才引爆：这半秒对手动不了、还没掉血', () => {
    const s = fight(mage(), 70);
    const hp = s.fighters[1].hp;
    let held = 0;
    let grabAt = -1;
    let hitAt = -1;
    run(s, hcb(IN.HP), 80, (t) => {
      if (s.fighters[1].state === 'thrown') {
        held++;
        expect(s.fighters[1].hp).toBe(hp);
        expect(grabCarry(s.fighters[0], s.fighters[1], s.builds[0])?.burn).toBe(true);
      }
      if (grabAt < 0 && s.events.some((e) => e.kind === 'grab')) grabAt = t;
      if (hitAt < 0 && s.events.some((e) => e.kind === 'hit')) hitAt = t;
    });
    expect(MOVES.sp_flamegrab.grab!.hold).toBe(30);
    expect(held).toBeGreaterThanOrEqual(29);
    expect(hitAt - grabAt).toBeGreaterThanOrEqual(29);
    expect(s.fighters[1].hp).toBeLessThan(hp);
  });

  it('出手慢：对手看到了能跳开', () => {
    const s = fight(mage(), 70);
    const ev: HitEvent[] = [];
    const inp = hcb(IN.HP);
    for (let t = 0; t < 50; t++) {
      step(s, [inp[t] ?? 0, t >= 6 && t < 10 ? IN.UP : 0]);
      ev.push(...s.events);
    }
    expect(ev.some((e) => e.kind === 'grab')).toBe(false);
  });
});

describe('抱摔', () => {
  it('从头顶甩到身后：对手落在投方背后、砸在地上，两人换边', () => {
    const s = fight(grappler, 70);
    const ax = s.fighters[0].x;
    const ev = run(s, hcb(IN.HP), 70);
    expect(ev.some((e) => e.kind === 'hit' && e.move === 'sp_suplex')).toBe(true);
    expect(s.fighters[1].x).toBeLessThan(ax);
    expect(s.fighters[1].state).toBe('knockdown');
    // 就摔在身后，不是扔远
    expect((ax - s.fighters[1].x) / SUB).toBeLessThan(140);
  });

  it('投出去的那一刻对手在半空（被举过头顶摔下来），马上落地', () => {
    const s = fight(grappler, 70);
    let releaseY = -1;
    let airFrames = 0;
    run(s, hcb(IN.HP), 70, () => {
      if (s.events.some((e) => e.kind === 'hit')) releaseY = s.fighters[1].y / SUB;
      if (s.fighters[1].state === 'airHit') airFrames++;
    });
    expect(releaseY).toBeGreaterThan(30);
    // 其中 10 帧是命中顿帧，真正在空中只有几帧
    expect(airFrames - MOVES.sp_suplex.hitstop).toBeLessThan(10);
  });
});

describe('碎岳投', () => {
  it('举过头顶扔到对面版边：对手飞过大半个场地，落在版边', () => {
    const s = fight(grappler, 70, 300);
    s.fighters[0].meter = CHAR.meterBar;
    const ev = run(s, qcb2(IN.HP), 140);
    expect(ev.some((e) => e.kind === 'hit' && e.move === 'su_grave')).toBe(true);
    const flown = (s.fighters[1].x - s.fighters[0].x) / SUB;
    expect(flown).toBeGreaterThan(600);
    expect(s.fighters[1].x).toBeGreaterThan(STAGE_RIGHT - 80 * SUB);
    expect(s.fighters[1].state).toBe('knockdown');
  });

  it('举起来要时间：抓住到扔出去将近半秒', () => {
    expect(MOVES.su_grave.grab!.hold).toBeGreaterThanOrEqual(24);
    expect(MOVES.su_grave.grab!.release!.y).toBeGreaterThan(120);
  });
});
