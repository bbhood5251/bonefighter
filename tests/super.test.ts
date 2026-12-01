import { describe, expect, it } from 'vitest';
import { createController } from '../src/ai/controller';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { BASE_STATS, computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, resetMatch, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';
import { ruleHow } from '../src/ui/skillText';
import { SKILL_RULES } from '../src/data/skills';

// 能量条与超必杀。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const build = (...ids: string[]) => itemsBuild(ids.map(item), []);
const BAR = CHAR.meterBar;
const MAX = CHAR.meterBar * CHAR.meterBars;

function fight(b0: FighterBuild = build(), b1: FighterBuild = build(), gap = 90): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

function run(s: GameState, inputs: number[], frames: number, p2 = 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, p2]);
    ev.push(...s.events);
  }
  return ev;
}

const D = IN.DOWN;
const R = IN.RIGHT;
const L = IN.LEFT;
/** ↓↘→↓↘→ + 键（面朝右） */
const qcf2 = (btn: number) => [D, D | R, R, D, D | R, R | btn];
const qcb2 = (btn: number) => [D, D | L, L, D, D | L, L | btn];

describe('能量条', () => {
  it('打中攒能量，力量越高攒得越快；被打、防御也攒一点', () => {
    const weak = fight();
    run(weak, [IN.HP], 30);
    const strong = fight(build('sword_back', 'gauntlet_iron'));
    run(strong, [IN.HP], 30);
    expect(weak.fighters[0].meter).toBeGreaterThan(0);
    expect(strong.builds[0].meterPct).toBeGreaterThan(weak.builds[0].meterPct);
    expect(strong.fighters[0].meter).toBeGreaterThan(weak.fighters[0].meter);
    // 挨打的一方也攒（但比打人的少）
    expect(weak.fighters[1].meter).toBeGreaterThan(0);
    expect(weak.fighters[1].meter).toBeLessThan(weak.fighters[0].meter);

    const blocked = fight();
    run(blocked, [IN.HP], 30, R);
    expect(blocked.fighters[0].meter).toBeGreaterThan(0);
    expect(blocked.fighters[0].meter).toBeLessThan(weak.fighters[0].meter);
    expect(blocked.fighters[1].meter).toBeGreaterThan(0);
  });

  it('上限两格；跨回合保留，重开比赛清零', () => {
    const s = fight();
    s.fighters[0].meter = MAX - 5;
    run(s, [IN.HP], 30);
    expect(s.fighters[0].meter).toBe(MAX);
    // 打到下一回合
    s.fighters[1].hp = 1;
    // 每 40 帧往前走几步再出重拳，直到打进下一回合
    for (let t = 0; t < 1200 && s.round === 1; t++) step(s, [t % 40 < 10 ? R : t % 40 === 12 ? IN.HP : 0, 0]);
    expect(s.round).toBe(2);
    expect(s.fighters[0].meter).toBe(MAX);
    resetMatch(s);
    expect(s.fighters[0].meter).toBe(0);
  });

  it('力量 → 攒能量倍率', () => {
    expect(computeBuild({ ...BASE_STATS, str: 20 }).meterPct).toBe(140);
    expect(computeBuild(BASE_STATS).meterPct).toBe(100);
    expect(computeBuild({ ...BASE_STATS, str: 0 }).meterPct).toBe(60);
  });
});

describe('超必杀', () => {
  it('能量不够时同样的指令出普通招；够了出超必杀，扣一格，全场定格', () => {
    const none = fight();
    run(none, qcf2(IN.HP), 10);
    // 指令最后一下是 → + 重拳：能量不够时出的就是站重拳（这个构成没传站姿，没有同样按法的连携小技「崩掌」）
    expect(none.fighters[0].move?.id).toBe('s_hp');

    const s = fight();
    s.fighters[0].meter = BAR + 300;
    const ev = run(s, qcf2(IN.HP), 6);
    expect(s.fighters[0].move?.id).toBe('su_burst');
    expect(s.fighters[0].meter).toBe(300);
    expect(ev.some((e) => e.kind === 'super' && e.attacker === 0)).toBe(true);
    // 定格期间谁都不动、计时不走
    const x1 = s.fighters[1].x;
    const timer = s.timer;
    const frame = s.fighters[0].move!.frame;
    run(s, [], CHAR.superFreeze - 2, L);
    expect(s.fighters[1].x).toBe(x1);
    expect(s.timer).toBe(timer);
    expect(s.fighters[0].move!.frame).toBe(frame);
    // 定格结束后打中，伤害很高，超必杀本身不攒能量
    const hits = run(s, [], 60);
    // 爆裂拳是五段：四下连打 + 最后一拳，加起来两百多
    const burst = hits.filter((e) => e.kind === 'hit' && e.move === 'su_burst');
    expect(burst).toHaveLength(5);
    expect(burst.reduce((t, e) => t + e.damage, 0)).toBeGreaterThanOrEqual(200);
    expect(s.fighters[0].meter).toBe(300);
  });

  it('两格能量时同一个指令出两格的版本（力量够），一格时出一格的', () => {
    const strong = build('sword_back', 'gauntlet_iron', 'gauntlet_flame'); // 力量 ≥ 20
    expect(strong.stats.str).toBeGreaterThanOrEqual(20);
    const two = fight(strong);
    two.fighters[0].meter = MAX;
    run(two, qcf2(IN.LP), 6);
    expect(two.fighters[0].move?.id).toBe('su_ultimate');
    expect(two.fighters[0].meter).toBe(0);

    const one = fight(strong);
    one.fighters[0].meter = BAR;
    run(one, qcf2(IN.LP), 6);
    expect(one.fighters[0].move?.id).toBe('su_burst');
  });

  it('装备主题的超必杀：火、爪、风、重', () => {
    const kit = (id: string) => loadoutBuild(KITS.find((k) => k.id === id)!.loadout);
    expect(kit('flame').specials).toContain('su_inferno');
    expect(kit('blood').specials).toContain('su_clawstorm');
    expect(kit('ninja').specials).toContain('su_shuriken');
    expect(kit('juggernaut').specials).toContain('su_quake');

    const s = fight(kit('ninja'), build(), 300);
    s.fighters[0].meter = BAR;
    const ev = run(s, qcb2(IN.LP), 120);
    expect(ev.some((e) => e.kind === 'super')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.move === 'su_shuriken')).toBe(true);
  });

  it('起手无敌：和对手的重拳同时出，超必杀赢', () => {
    const s = fight();
    s.fighters[0].meter = BAR;
    const inputs = qcf2(IN.HP);
    const ev: HitEvent[] = [];
    for (let t = 0; t < 80; t++) {
      step(s, [inputs[t] ?? 0, t === 4 ? IN.HP : 0]);
      ev.push(...s.events);
    }
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'su_burst')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 1)).toBe(false);
  });

  it('普通技可以取消接超必杀（连段收尾）', () => {
    const s = fight(build(), build(), 70);
    s.fighters[0].meter = BAR;
    const ev = run(s, [IN.LP, 0, ...qcf2(IN.HP)], 90);
    const hits = ev.filter((e) => e.kind === 'hit' && e.attacker === 0).map((e) => e.move);
    expect(hits).toEqual(['s_lp', ...Array<string>(5).fill('su_burst')]);
  });

  it('训练场：能量一直满', () => {
    const s = fight();
    s.training.fullMeter = true;
    run(s, qcf2(IN.HP), 10);
    expect(s.fighters[0].move?.id).toBe('su_burst');
    run(s, [], 2);
    expect(s.fighters[0].meter).toBe(MAX);
  });

  it('出招表写出消耗', () => {
    expect(ruleHow(SKILL_RULES.find((r) => r.id === 'ultimate')!)).toBe('↓↘→↓↘→ + 拳 · 2 格能量');
    expect(ruleHow(SKILL_RULES.find((r) => r.id === 'burst')!)).toBe('↓↘→↓↘→ + 拳 · 1 格能量');
  });
});

describe('电脑用超必杀', () => {
  it('有能量时会在反打或连段里放超必杀', () => {
    let supers = 0;
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const cpu = createController('cpu', { seed, difficulty: 'hard' });
      const s = fight(build(), build(), 200);
      for (let t = 0; t < 1500 && s.phase === 'fight'; t++) {
        s.fighters[1].meter = MAX;
        // P1 时不时在面前挥空重脚，给电脑反打的机会
        const p1 = t % 50 === 0 ? IN.HK : 0;
        step(s, [p1, cpu.decide(s, 1)]);
        supers += s.events.filter((e) => e.kind === 'super' && e.attacker === 1).length;
        s.fighters[0].hp = 1000;
      }
    }
    expect(supers).toBeGreaterThan(2);
  });
});

describe('自定义超必杀', () => {
  it('搓招必杀技可以设成消耗 1~2 格；别的出招方式不行', async () => {
    const { sanitizeCustomMove } = await import('../src/data/customMoves');
    const sup = sanitizeCustomMove({ id: 'cm_sup', move: { name: '我的超必杀', super: 2 }, bind: { kind: 'motion', input: '214214', button: 'K' } })!;
    expect(sup.move.super).toBe(2);
    expect(sup.move.motion?.window).toBe(28);
    const big = sanitizeCustomMove({ id: 'cm_big', move: { name: 'x', super: 9 }, bind: { kind: 'motion', input: '236', button: 'P' } })!;
    expect(big.move.super).toBe(2);
    const slot = sanitizeCustomMove({ id: 'cm_slot', move: { name: 'x', super: 1 }, bind: { kind: 'slot', slot: 'stand.HP' } })!;
    expect(slot.move.super).toBeUndefined();
    const free = sanitizeCustomMove({ id: 'cm_free', move: { name: 'x', super: 0 }, bind: { kind: 'motion', input: '236', button: 'P' } })!;
    expect(free.move.super).toBeUndefined();
  });
});
