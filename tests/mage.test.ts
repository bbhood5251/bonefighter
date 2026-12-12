import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { itemsBuild, loadoutBuild, loadoutStats } from '../src/equipment/registry';
import { BASE_STATS, computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 魔法属性，以及法师的几个博弈技能：炎柱追打、火焰地雷、魔法护盾、瞬身、炎缚。

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const kit = (id: string) => KITS.find((k) => k.id === id)!;
const mage = () => loadoutBuild(kit('crimson').loadout);
const flame = () => loadoutBuild(kit('flame').loadout);
const qcb = (btn: number) => [D, D | L, L | btn];
const qcf = (btn: number) => [D, D | R, R | btn];
const dpb = (btn: number) => [L, D, D | L | btn];
const hcb = (btn: number) => [R, D | R, D, D | L, L | btn];

function fight(b0: FighterBuild, gap: number, b1: FighterBuild = itemsBuild([], [])): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = (300 + gap) * SUB;
  return s;
}

function run(s: GameState, inputs: number[], frames: number, p2: number | ((t: number) => number) = 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, typeof p2 === 'function' ? p2(t) : p2]);
    ev.push(...s.events);
  }
  return ev;
}

describe('魔法属性', () => {
  it('角色本身 10 点；魔越高魔法招式越疼，和力量无关', () => {
    expect(computeBuild(BASE_STATS).magPct).toBe(100);
    expect(computeBuild({ ...BASE_STATS, mag: 30 }).magPct).toBe(140);
    expect(computeBuild({ ...BASE_STATS, mag: 30 }).dmgPct).toBe(100);
    expect(computeBuild({ ...BASE_STATS, str: 30 }).magPct).toBe(100);
  });

  it('法师高魔低力低敏，炎拳低魔、力敏中等；两套的火都够', () => {
    const m = loadoutStats(kit('crimson').loadout);
    const f = loadoutStats(kit('flame').loadout);
    expect(m.mag).toBeGreaterThanOrEqual(28);
    expect(f.mag).toBeLessThan(18);
    expect(f.mag).toBeGreaterThan(BASE_STATS.mag!);
    expect(m.str).toBeLessThan(10);
    expect(m.str).toBeLessThan(f.str);
    expect(m.agi).toBeLessThan(f.agi);
    expect(mage().magPct).toBeGreaterThan(mage().dmgPct + 30);
  });

  it('魔法技能要魔够才有：法师全有，炎拳一个都拿不到', () => {
    const magic = ['sp_flamepillar', 'sp_firemine', 'sp_shield', 'sp_flamegrab', 'su_flare'];
    expect(mage().specials).toEqual(expect.arrayContaining(magic));
    expect(mage().commands).toEqual(expect.arrayContaining(['dg_blink', 'dg_blink_back']));
    for (const id of magic) expect(flame().specials, id).not.toContain(id);
    expect(flame().commands).not.toContain('dg_blink');
    // 升龙跟空手道站姿走：炎拳、法师（都是空手道）有，换成拳击（给的是组合拳一式）、持剑就没了
    const withStance = (id: string, st = kit(id).stance) => loadoutBuild(kit(id).loadout, undefined, st);
    expect(withStance('flame').specials).toContain('sp_uppercut');
    expect(withStance('crimson').specials).toContain('sp_uppercut');
    expect(withStance('crimson', 'boxing').specials).not.toContain('sp_uppercut');
    expect(withStance('crimson', 'boxing').specials).toContain('sp_clawrush');
    expect(withStance('crimson', 'sword').specials).not.toContain('sp_uppercut');
    // 旋风腿只看忍者站姿：两套出厂都是空手道，没有；换成忍者站姿就都有，别的站姿都没有
    expect(kit('flame').stance).toBe('karate');
    expect(kit('crimson').stance).toBe('karate');
    for (const st of ['karate', 'boxing', 'sword', 'ninja']) {
      expect(withStance('flame', st).specials.includes('sp_spinkick'), st).toBe(st === 'ninja');
      expect(withStance('crimson', st).specials.includes('sp_spinkick'), st).toBe(st === 'ninja');
    }
    // 撑地回旋不看站姿，看手上的拳套 / 掌 + 敏 15：炎拳（拳套，敏捷够）换什么站姿都有；法师敏捷不够，哪个站姿都没有
    expect(loadoutStats(kit('flame').loadout).agi).toBeGreaterThanOrEqual(15);
    expect(loadoutStats(kit('crimson').loadout).agi).toBeLessThan(15);
    for (const st of ['karate', 'boxing', 'sword', 'ninja']) {
      expect(withStance('flame', st).specials, st).toContain('sp_handspin');
      expect(withStance('crimson', st).specials, st).not.toContain('sp_handspin');
    }
  });

  it('波动是魔法招式：法师的波动比炎拳的疼', () => {
    const dmg = (b: FighterBuild) => run(fight(b, 300), qcf(IN.HP), 80).find((e) => e.kind === 'hit')!.damage;
    expect(dmg(mage())).toBeGreaterThan(dmg(flame()));
  });
});

describe('炎柱追打', () => {
  it('把人炸得很高：法师收招后对手还在天上，补一发波动能连上', () => {
    const s = fight(mage(), 190);
    const x0 = s.fighters[1].x;
    const ev = run(s, [...qcb(IN.HP), ...Array(52).fill(0), ...qcf(IN.HP)], 110);
    const hits = ev.filter((e) => e.kind === 'hit');
    expect(hits.map((e) => e.move)).toEqual(['sp_flamepillar', 'sp_fireball']);
    expect(hits[1].combo).toBe(2);
    // 不往后推（还往法师这边带一点）
    expect(Math.abs(s.fighters[1].x - x0) / SUB).toBeLessThan(80);
  });

  it('比普通击飞高得多', () => {
    expect(MOVES.sp_flamepillar.launchVy!).toBeGreaterThan(CHAR.airHitVy * 1.5);
    const m = MOVES.sp_flamepillar.hitboxes[0];
    expect(m.w).toBeGreaterThanOrEqual(110);
  });
});

describe('火焰地雷', () => {
  it('埋在身前；对手走上去被炸上天', () => {
    const s = fight(mage(), 400);
    run(s, qcb(IN.HK), 40);
    expect(s.projectiles).toHaveLength(1);
    expect(s.projectiles[0].vx).toBe(0);
    const mineX = s.projectiles[0].x;
    const ev = run(s, [], 140, L);
    expect(ev.some((e) => e.kind === 'hit' && e.move === 'sp_firemine')).toBe(true);
    expect(s.projectiles).toHaveLength(0);
    expect(mineX).toBeGreaterThan(s.fighters[0].x);
  });

  it('刚埋下的一小会儿不生效；站在上面的对手等它生效才挨炸', () => {
    const s = fight(mage(), 150);
    const ev = run(s, qcb(IN.HK), 16 + MOVES.sp_firemine.projectile!.arm! - 4);
    expect(ev.some((e) => e.kind === 'hit')).toBe(false);
    expect(run(s, [], 12).some((e) => e.kind === 'hit' && e.move === 'sp_firemine')).toBe(true);
  });

  it('下段：蹲防挡得住，站防挡不住', () => {
    const blocked = run(fight(mage(), 150), qcb(IN.HK), 60, D | R);
    expect(blocked.some((e) => e.kind === 'block')).toBe(true);
    // 生效前一刻才按住后（一直按着后就走开了）
    const hit = run(fight(mage(), 150), qcb(IN.HK), 60, (t) => (t >= 36 ? R : 0));
    expect(hit.some((e) => e.kind === 'hit')).toBe(true);
  });

  it('不占波动的名额；再埋一个，旧的作废；五秒后自己消失', () => {
    const s = fight(mage(), 700);
    run(s, qcb(IN.HK), 40);
    run(s, qcf(IN.HP), 20);
    expect(s.projectiles).toHaveLength(2);
    run(s, [], 40);
    s.fighters[0].x -= 100 * SUB;
    run(s, qcb(IN.HK), 40);
    const mines = s.projectiles.filter((p) => p.moveId === 'sp_firemine');
    expect(mines).toHaveLength(1);
    expect(mines[0].x).toBe(s.fighters[0].x + 150 * SUB);
    run(s, [], 320);
    expect(s.projectiles.filter((p) => p.moveId === 'sp_firemine')).toHaveLength(0);
  });
});

describe('魔法护盾', () => {
  const shielded = (gap: number) => {
    const s = fight(mage(), gap);
    run(s, dpb(IN.HP), 34);
    expect(s.fighters[0].shield).toBeGreaterThan(0);
    return s;
  };

  it('吃掉一下打击：只掉一点血、不进硬直，护盾碎掉；第二下照常挨打', () => {
    const s = shielded(70);
    const hp = s.fighters[0].hp;
    const ev = run(s, [], 20, (t) => (t === 0 ? IN.HP : 0));
    const ab = ev.find((e) => e.kind === 'armor')!;
    expect(ab).toBeDefined();
    expect(ev.some((e) => e.kind === 'hit')).toBe(false);
    expect(hp - s.fighters[0].hp).toBe(ab.damage);
    expect(ab.damage).toBeLessThanOrEqual(Math.ceil(MOVES.s_hp.damage / 4));
    expect(s.fighters[0].state).not.toBe('hitstun');
    expect(s.fighters[0].shield).toBe(0);
    run(s, [], 30);
    const ev2 = run(s, [], 20, (t) => (t === 0 ? IN.HP : 0));
    expect(ev2.some((e) => e.kind === 'hit')).toBe(true);
  });

  it('投技不管护盾', () => {
    const s = shielded(60);
    const ev = run(s, [], 40, (t) => (t === 0 ? IN.LP | IN.LK : 0));
    expect(ev.some((e) => e.kind === 'grab')).toBe(true);
    expect(ev.some((e) => e.kind === 'armor')).toBe(false);
  });

  it('四秒后自己消失；张开的动作本身有破绽', () => {
    const s = shielded(400);
    run(s, [], MOVES.sp_shield.shield!.life);
    expect(s.fighters[0].shield).toBe(0);
    const m = MOVES.sp_shield;
    expect(m.startup + m.active + m.recovery).toBeGreaterThanOrEqual(26);
  });
});

describe('瞬身', () => {
  it('↘LK 往前闪三个身位，能穿过对手；花半格能量', () => {
    const s = fight(mage(), 90);
    s.fighters[0].meter = CHAR.meterBar;
    run(s, [D | R | IN.LK], 30);
    const moved = (s.fighters[0].x - 300 * SUB) / SUB;
    expect(moved).toBeGreaterThan(150);
    expect(s.fighters[0].x).toBeGreaterThan(s.fighters[1].x);
    expect(s.fighters[0].meter).toBe(CHAR.meterBar - 500);
  });

  it('能量不到半格出不来；→LK、←LK 不再是瞬身', () => {
    const s = fight(mage(), 90);
    s.fighters[0].meter = 499;
    run(s, [D | R | IN.LK], 3);
    expect(s.fighters[0].move?.id).not.toBe('dg_blink');
    expect(s.fighters[0].meter).toBe(499);
    for (const dir of [R, L]) {
      const s2 = fight(mage(), 200);
      s2.fighters[0].meter = CHAR.meterBar;
      run(s2, [dir | IN.LK], 3);
      expect(s2.fighters[0].move?.id ?? '').not.toMatch(/^dg_blink/);
    }
  });

  it('↙LK 往后闪；消失的那几帧打不到', () => {
    const s = fight(mage(), 70);
    s.fighters[0].meter = CHAR.meterBar;
    // 对手的重拳第 9 帧左右出判定，这时法师刚好消失
    const ev = run(s, [0, 0, 0, 0, 0, D | L | IN.LK], 30, (t) => (t === 0 ? IN.HP : 0));
    expect(s.fighters[0].meter).toBe(CHAR.meterBar - 500 + CHAR.evadeMeter);
    expect(ev.some((e) => e.kind === 'hit')).toBe(false);
    expect((300 * SUB - s.fighters[0].x) / SUB).toBeGreaterThan(120);
  });
});

describe('和体型搭配', () => {
  it('法师配忍者站姿（有旋风腿）和轻灵体型（敏捷够翻滚了）：214K 还是地雷，3LK 还是瞬身', () => {
    // 旋风腿只看忍者站姿：法师出厂的空手道没有，换成忍者就有了，和地雷抢同一个 214K，地雷排前面
    expect(loadoutBuild(kit('crimson').loadout, undefined, 'karate', 'lithe').specials).not.toContain('sp_spinkick');
    const b = loadoutBuild(kit('crimson').loadout, undefined, 'ninja', 'lithe');
    expect(b.specials).toEqual(expect.arrayContaining(['sp_firemine', 'sp_spinkick']));
    expect(b.specials.indexOf('sp_firemine')).toBeLessThan(b.specials.indexOf('sp_spinkick'));
    const s = fight(b, 500);
    run(s, qcb(IN.HK), 30);
    expect(s.projectiles.map((p) => p.moveId)).toEqual(['sp_firemine']);
    const s2 = fight(b, 500);
    s2.fighters[0].meter = CHAR.meterBar;
    run(s2, [D | R | IN.LK], 3);
    expect(s2.fighters[0].move?.id).toBe('dg_blink');
  });
});

describe('炎缚', () => {
  it('指令投：贴身抓住、防不住，把人炸上天；伤害看魔', () => {
    const s = fight(mage(), 70);
    const hp = s.fighters[1].hp;
    const ev = run(s, hcb(IN.HP), 60, D | R);
    expect(ev.some((e) => e.kind === 'grab')).toBe(true);
    const hit = ev.find((e) => e.kind === 'hit' && e.move === 'sp_flamegrab')!;
    expect(hit.damage).toBe(Math.trunc((MOVES.sp_flamegrab.damage * mage().magPct) / 100));
    expect(hp - s.fighters[1].hp).toBe(hit.damage);
  });

  it('离远了抓不到', () => {
    expect(run(fight(mage(), 160), hcb(IN.HP), 60).some((e) => e.kind === 'grab')).toBe(false);
  });
});
