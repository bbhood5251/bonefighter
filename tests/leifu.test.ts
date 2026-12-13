import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { BOSS_KITS, KITS } from '../src/data/kits';
import { findItem, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { FighterBuild } from '../src/logic/build';

// 雷标签 + 超必杀「雷附」：大师马的 7 件 BOSS 装备各带 1 个雷标签，凑够 5 个解锁。
// 214214P、1 格能量：30 秒内移动速度 +10%，打中的攻击伤害 +10%（冒电火花）；变身中再放时间重新算满

const boss = BOSS_KITS.find((k) => k.id === 'ma_dashuai')!;
const bossBuild = () => loadoutBuild(boss.loadout, undefined, 'taichi');
const dummy = () => itemsBuild([], [], [], 'karate');
const { LEFT: L, RIGHT: R, DOWN: D, LP } = IN;
const LEIFU = [D, D | L, L, D, D | L, L | LP];

function fight(p1: FighterBuild, p2: FighterBuild, gap: number, meter = 2000) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  s.fighters[0].meter = meter;
  return s;
}
function run(s: ReturnType<typeof fight>, n: number, p1: (f: number) => number, p2: (f: number) => number = () => 0) {
  const evs: { kind: string; attacker: number; damage: number; zap?: boolean }[] = [];
  for (let f = 0; f < n; f++) {
    step(s, [p1(f), p2(f)]);
    for (const e of s.events) evs.push({ kind: e.kind, attacker: e.attacker, damage: e.damage, zap: e.zap });
  }
  return evs;
}
/** 放雷附，等收招完（超必杀有全场定格，要多等一会儿） */
function cast(s: ReturnType<typeof fight>) {
  run(s, LEIFU.length, (f) => LEIFU[f]);
  for (let n = 0; n < 200 && s.fighters[0].move; n++) step(s, [0, 0]);
}

describe('雷标签 · 雷附', () => {
  it('大师马七件 BOSS 装备各带 1 个雷标签，解锁雷附；玩家套装都没有', () => {
    for (const [slot, id] of Object.entries(boss.loadout)) {
      if (['skin', 'face', 'hair'].includes(slot)) continue;
      expect(findItem(id)!.tags, id).toContain('thunder');
    }
    expect(bossBuild().specials).toContain('su_leifu');
    for (const k of KITS) expect(loadoutBuild(k.loadout, undefined, k.stance).specials, k.id).not.toContain('su_leifu');
    // 只穿 4 件不够 5 个雷标签
    expect(loadoutBuild({ torso: 'tc_jacket', arms: 'tc_sleeves', legs: 'tc_pants', feet: 'tc_shoes' }, undefined, 'taichi').specials).not.toContain('su_leifu');
  });

  it('花 1 格能量，变身 30 秒；能量不够放不出来', () => {
    const s = fight(bossBuild(), dummy(), 300);
    cast(s);
    const f = s.fighters[0];
    expect(f.meter).toBe(2000 - CHAR.meterBar);
    expect(f.awaken).toBeGreaterThan(1800 - 60);
    expect(f.haste).toBe(10);
    expect(f.zap).toBe(10);
    const poor = fight(bossBuild(), dummy(), 300, 500);
    cast(poor);
    expect(poor.fighters[0].awaken ?? 0).toBe(0);
  });

  it('移动速度 +10%', () => {
    const walk = (buffed: boolean) => {
      const s = fight(bossBuild(), dummy(), 600);
      if (buffed) cast(s);
      const x0 = s.fighters[0].x;
      run(s, 40, () => R);
      return s.fighters[0].x - x0;
    };
    const plain = walk(false);
    const fast = walk(true);
    expect(Math.abs(fast - Math.trunc((plain * 110) / 100))).toBeLessThanOrEqual(40);
  });

  it('打中伤害 +10%，带电火花；被防不带', () => {
    const jab = (buffed: boolean) => {
      const s = fight(bossBuild(), dummy(), 60);
      if (buffed) cast(s);
      s.fighters[0].x = 500 * SUB;
      s.fighters[1].x = 560 * SUB;
      return run(s, 20, (f) => (f === 0 ? IN.LP : 0)).find((e) => e.kind === 'hit' && e.attacker === 0)!;
    };
    const plain = jab(false);
    const zap = jab(true);
    expect(plain.zap).toBeFalsy();
    expect(zap.zap).toBe(true);
    expect(Math.abs(zap.damage - Math.trunc((plain.damage * 110) / 100))).toBeLessThanOrEqual(1);
  });

  it('变身中再放：时间重新算满，不叠加；30 秒后结束', () => {
    const s = fight(bossBuild(), dummy(), 300);
    cast(s);
    run(s, 600, () => 0);
    const left = s.fighters[0].awaken!;
    cast(s);
    expect(s.fighters[0].awaken!).toBeGreaterThan(left + 500);
    expect(s.fighters[0].haste).toBe(10);
    run(s, 1800, () => 0);
    expect(s.fighters[0].awaken ?? 0).toBe(0);
    expect(s.fighters[0].haste).toBeUndefined();
    expect(s.fighters[0].zap).toBeUndefined();
  });
});
