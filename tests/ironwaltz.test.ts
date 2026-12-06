import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { KITS } from '../src/data/kits';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';
import { stanceById } from '../src/render/stances';

// 铁舞竞速义体 + 铁舞术 + 铁舞站姿。

// 地旋刃跟着铁舞站姿走，所以整套用铁舞站姿
const waltz = () => loadoutBuild(KITS.find((k) => k.id === 'waltz')!.loadout, undefined, 'ironwaltz');

function fight(b0: FighterBuild, b1: FighterBuild = itemsBuild([], []), gap = 90): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

function run(s: GameState, frames: number, p1: (t: number) => number, p2: (t: number) => number = () => 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [p1(t), p2(t)]);
    ev.push(...s.events);
  }
  return ev;
}

const R = IN.RIGHT;
const L = IN.LEFT;
const D = IN.DOWN;
const seq = (...xs: number[]) => (t: number) => xs[t] ?? 0;
const at = (t0: number, v: number) => (t: number) => (t === t0 ? v : 0);

describe('铁舞竞速义体', () => {
  it('全套很敏捷、很轻', () => {
    const b = waltz();
    expect(b.stats.agi).toBeGreaterThanOrEqual(28);
    expect(b.stats.wgt).toBeLessThanOrEqual(25);
    expect(b.speedPct).toBeGreaterThan(115);
    expect(b.specials).toEqual(expect.arrayContaining(['sp_wheelrush', 'sp_heeldrop', 'su_thousand']));
    expect(b.commands).toEqual(expect.arrayContaining(['pr_readpalm', 'dg_afterimage']));
    expect(b.followUps).toContain('fu_wheelspin');
    expect(b.passives).toContain('mikiri');
  });

  it('铁舞站姿存在', () => {
    expect(stanceById('ironwaltz').name).toBe('铁舞');
  });
});

describe('铁舞术', () => {
  it('疾轮突从远处滑过去打中，接回旋刃踢挑飞', () => {
    const s = fight(waltz(), undefined, 220);
    // 41236K（面朝右：← ↙ ↓ ↘ → + 脚），打中后再按脚
    const p1 = (t: number) => [L, D | L, D, D | R, R | IN.LK][t] ?? (t >= 12 && t < 40 && t % 3 === 0 ? IN.LK : 0);
    const ev = run(s, 80, p1);
    const hits = ev.filter((e) => e.kind === 'hit' && e.attacker === 0).map((e) => e.move);
    expect(hits).toEqual(['sp_wheelrush', 'fu_wheelspin']);
  });

  it('落雷踵是中段：蹲防挡不住', () => {
    const s = fight(waltz(), undefined, 120);
    const p1 = (t: number) => (t < 2 ? IN.UP | R : t === 12 ? D : t === 13 ? D | L : t === 14 ? L | IN.LK : 0);
    const ev = run(s, 60, p1, () => D | R);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'sp_heeldrop')).toBe(true);
  });

  it('见势掌连下段也能接住，并自动还一记震掌', () => {
    const s = fight(waltz(), undefined, 80);
    const ev = run(s, 60, at(0, L | IN.HP), at(1, D | IN.LK));
    expect(ev.some((e) => e.kind === 'parry')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'pr_shockpalm')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 1)).toBe(false);
  });

  it('残影步滑过对手身边，比翻滚快', () => {
    const s = fight(waltz());
    run(s, 30, at(0, D | R | IN.LK));
    expect(s.fighters[0].x).toBeGreaterThan(s.fighters[1].x);
    expect(s.fighters[0].facing).toBe(-1);
  });

  it('千刃舞：一格能量，起手无敌，打中挑飞', () => {
    const s = fight(waltz(), undefined, 150);
    s.fighters[0].meter = CHAR.meterBar;
    const ev = run(s, 80, seq(D, D | R, R, D, D | R, R | IN.LK));
    expect(ev.some((e) => e.kind === 'super')).toBe(true);
    // 四段：转一圈斩一下，加起来两百多
    const hits = ev.filter((e) => e.kind === 'hit' && e.move === 'su_thousand');
    expect(hits).toHaveLength(4);
    expect(hits.reduce((t, e) => t + e.damage, 0)).toBeGreaterThanOrEqual(200);
  });
});

describe('铁舞术 · 旋刃', () => {
  it('配装：地旋刃只看铁舞站姿（和义体件数无关），刃 1 义体 4 解锁空旋刃；重装站姿的 623K 是飞身蹬', () => {
    const b = waltz();
    expect(b.specials).toEqual(expect.arrayContaining(['sp_flipblade', 'sp_spinball']));
    expect(b.specials).not.toContain('sp_dropkick');
    const fewItems = ['mb_skates', 'mb_blades', 'mb_suit'].map((id) => BUILTIN_ITEMS.find((it) => it.id === id)!);
    // 义体不够：铁舞站姿照样有地旋刃，空旋刃没有
    const few = itemsBuild(fewItems, [], undefined, 'ironwaltz');
    expect(few.specials).toContain('sp_flipblade');
    expect(few.specials).not.toContain('sp_spinball');
    expect(itemsBuild([], [], undefined, 'ironwaltz').specials).toContain('sp_flipblade');
    // 不是铁舞站姿（或者没传站姿）：全套义体也没有地旋刃，空旋刃不受影响
    const noStance = loadoutBuild(KITS.find((k) => k.id === 'waltz')!.loadout);
    expect(noStance.specials).not.toContain('sp_flipblade');
    expect(noStance.specials).toContain('sp_spinball');
    // 重装站姿：623K 是飞身蹬
    const heavy = itemsBuild(fewItems, [], undefined, 'heavy');
    expect(heavy.specials).not.toContain('sp_flipblade');
    expect(heavy.specials).toContain('sp_dropkick');
  });

  it('地旋刃：623K 往后翻，脚刀把跳进来的对手挑飞', () => {
    const s = fight(waltz(), undefined, 170);
    // 对手往这边跳，快落到头顶时出 623K（面朝右：→ ↓ ↘ + 脚）
    const p1 = (t: number) => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, R, D, D | R | IN.HK][t] ?? 0;
    const ev = run(s, 60, p1, (t) => (t < 2 ? IN.UP | L : 0));
    const hit = ev.find((e) => e.kind === 'hit' && e.attacker === 0);
    expect(hit?.move).toBe('sp_flipblade');
    // 翻的时候往后退了一截
    expect(s.fighters[0].x).toBeLessThan(500 * SUB);
  });

  it('空旋刃：空中 623K 缩成球斜着砸下去，连打几段、穿过对手落到他身后', () => {
    // 前跳，跳到最高点附近出空中 623K
    const s = fight(waltz(), undefined, 150);
    const p1 = (t: number) => (t < 2 ? IN.UP | R : [R, D, D | R | IN.LK][t - 13] ?? 0);
    const ev = run(s, 70, p1);
    const hits = ev.filter((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'sp_spinball');
    expect(hits.length).toBe(3);
    // 第三下把人打倒，前两下不倒
    expect(hits[2].damage).toBeGreaterThan(hits[0].damage);
    expect(['airHit', 'knockdown', 'getup']).toContain(s.fighters[1].state);
    expect(s.fighters[0].y).toBe(0);
    expect(s.fighters[0].x).toBeGreaterThan(s.fighters[1].x);
  });

  it('空旋刃被站防住也照样穿过去', () => {
    // 前跳，跳到最高点附近出空中 623K
    const s = fight(waltz(), undefined, 150);
    const p1 = (t: number) => (t < 2 ? IN.UP | R : [R, D, D | R | IN.LK][t - 13] ?? 0);
    const ev = run(s, 70, p1, () => R);
    expect(ev.some((e) => e.kind === 'block' && e.attacker === 0)).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0)).toBe(false);
    expect(s.fighters[0].x).toBeGreaterThan(s.fighters[1].x);
  });
});
