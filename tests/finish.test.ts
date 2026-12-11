import { describe, expect, it } from 'vitest';
import { getAllItems, itemsBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { GEAR, GEAR_SLOTS, finishRegion, finishSlots } from '../src/logic/gear';
import { IN } from '../src/logic/input';
import { ROUND_END_FRAMES, createGame, hashState, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';
import { FINISH, FinishShow } from '../src/render/finish';

// 超级破坏：重的一击打倒对手时发 finish 事件（打飞哪一段的装备）。纯演出：耐久、构成、对局都不变。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const build = (...ids: string[]) => itemsBuild(ids.map(item), []);

function fight(b0: FighterBuild, b1: FighterBuild): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = 570 * SUB;
  s.fighters[1].hp = 1;
  return s;
}
function run(s: GameState, frames: number, p1: (t: number) => number): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [p1(t), 0]);
    ev.push(...s.events);
  }
  return ev;
}
const press = (v: number) => (t: number) => (t === 0 ? v : 0);

describe('打飞哪一段', () => {
  const max = GEAR_SLOTS.map(() => 100);
  it('按打在多高分上中下，超必杀是全身；轻攻击不触发', () => {
    expect(finishRegion(max, GEAR.high + 5, true, false)).toBe('high');
    expect(finishRegion(max, GEAR.low + 5, true, false)).toBe('mid');
    expect(finishRegion(max, GEAR.low - 5, true, false)).toBe('low');
    expect(finishRegion(max, GEAR.low + 5, false, true)).toBe('all');
    expect(finishRegion(max, GEAR.low + 5, false, false)).toBeNull();
  });
  it('那一段没穿装备就不触发；没有耐久数据也不触发', () => {
    const headOnly = GEAR_SLOTS.map((s) => (s === 'head' ? 100 : 0));
    expect(finishRegion(headOnly, GEAR.low + 5, true, false)).toBeNull();
    expect(finishRegion(headOnly, GEAR.high + 5, true, false)).toBe('high');
    expect(finishRegion(headOnly, 0, false, true)).toBe('all');
    expect(finishRegion(undefined, GEAR.low + 5, true, true)).toBeNull();
    expect(finishSlots(headOnly, 'all')).toEqual(['head']);
    expect(finishSlots(max, 'mid')).toEqual(['torso', 'back', 'arms', 'hands']);
  });
});

describe('对局里', () => {
  it('重拳打倒穿胸甲的对手：发 finish（中段），耐久和对局不受影响', () => {
    const s = fight(build(), build('chest_iron'));
    const ev = run(s, 40, press(IN.HP));
    const fin = ev.filter((e) => e.kind === 'finish');
    expect(s.phase).toBe('roundEnd');
    expect(fin).toHaveLength(1);
    expect(fin[0].slot).toBe('mid');
    expect(fin[0].attacker).toBe(0);
    // 同一场不发 finish 的对局（没穿装备）走得一模一样：位置、状态、回合时间
    const plain = fight(build(), build());
    run(plain, 40, press(IN.HP));
    expect(plain.phaseFrame).toBe(s.phaseFrame);
    expect(plain.fighters[1].state).toBe(s.fighters[1].state);
    expect(plain.fighters[0].hitstop).toBe(s.fighters[0].hitstop);
  });
  it('轻拳打倒不触发；没穿装备不触发', () => {
    const light = fight(build(), build('chest_iron'));
    expect(run(light, 40, press(IN.LP)).some((e) => e.kind === 'finish')).toBe(false);
    expect(light.phase).toBe('roundEnd');
    const bare = fight(build(), build());
    expect(run(bare, 40, press(IN.HP)).some((e) => e.kind === 'finish')).toBe(false);
  });
  it('确定：同样的输入，状态哈希一样', () => {
    const a = fight(build(), build('chest_iron'));
    const b = fight(build(), build('chest_iron'));
    run(a, 60, press(IN.HP));
    run(b, 60, press(IN.HP));
    expect(hashState(a)).toBe(hashState(b));
  });
});

describe('演出的时间', () => {
  function show(): { s: GameState; sh: FinishShow; frames: number[] } {
    const s = fight(build(), build('chest_iron'));
    let sh: FinishShow | null = null;
    const frames: number[] = [];
    for (let t = 0; t < 40 + ROUND_END_FRAMES - 2; t++) {
      step(s, [t === 0 ? IN.HP : 0, 0]);
      const e = s.events.find((x) => x.kind === 'finish');
      if (e) sh = new FinishShow(e);
      if (sh && s.phase === 'roundEnd') {
        sh.record(s);
        frames.push(s.frame - sh.view(s).frame);
      }
    }
    return { s, sh: sh!, frames };
  }
  it('先定格，再慢动作，回合结束前追上逻辑；画面的帧只往前走', () => {
    const { frames, sh } = show();
    // 定格：画面停在开始那一帧，落后得越来越多
    expect(frames[FINISH.freeze - 1]).toBe(FINISH.freeze - 1);
    // 追上了
    expect(frames[frames.length - 1]).toBe(0);
    expect(frames.indexOf(0, FINISH.freeze)).toBeLessThan(ROUND_END_FRAMES - 20);
    // 落后的帧数每帧最多加 1（画面不倒着放）
    for (let i = 1; i < frames.length; i++) expect(frames[i] - frames[i - 1]).toBeLessThanOrEqual(1);
    expect(sh.over).toBe(false);
    expect(sh.focus).toBe(0);
  });
  it('下一回合开始（或者击倒被回滚掉）就结束', () => {
    const { s, sh } = show();
    for (let t = 0; t < 10 && s.phase === 'roundEnd'; t++) step(s, [0, 0]);
    expect(s.phase).not.toBe('roundEnd');
    sh.record(s);
    expect(sh.over).toBe(true);
    expect(sh.view(s)).toBe(s);
  });
});
