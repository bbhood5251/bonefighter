import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { MOVES } from '../src/data/moves';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, isActionable, normalsOf, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 银誓驱魔士的第二批：誓言觉醒（236236K，两格能量，变身 20 秒）、波动剑（236P，一格能量，蛇形剑气），
// 以及剑客低架的跳轻拳「推掌」

const R = IN.RIGHT;
const D = IN.DOWN;
const kit = KITS.find((k) => k.id === 'exorcist')!;
const knight = () => loadoutBuild(kit.loadout, undefined, 'sword');
const qcf = (btn: number) => [D, D | R, R | btn];
const oath = [D, D | R, R, D, D | R, R | IN.LK];

function fight(b0: FighterBuild, gap: number, meter = 0, b1: FighterBuild = itemsBuild([], [])): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 200 * SUB;
  s.fighters[1].x = (200 + gap) * SUB;
  s.fighters[0].meter = meter;
  return s;
}

function run(s: GameState, inputs: number[], frames: number, p2: number | number[] = 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, Array.isArray(p2) ? (p2[t] ?? 0) : p2]);
    ev.push(...s.events);
  }
  return ev;
}

describe('解锁', () => {
  it('驱魔士：两招都有；七件装备各 1 点魔，正好 17', () => {
    const b = knight();
    expect(b.specials).toEqual(expect.arrayContaining(['sp_wave_sword', 'su_oath']));
    expect(b.stats.mag).toBe(17);
  });

  it('魔不够就没有：只穿驱魔大剑（魔 11）两招都没有；魔 15 有波动剑没有觉醒', () => {
    const only = loadoutBuild({ ...kit.loadout, head: undefined, torso: undefined, arms: undefined, hands: undefined, legs: undefined, feet: undefined }, undefined, 'sword');
    expect(only.stats.mag).toBe(11);
    expect(only.specials).not.toContain('sp_wave_sword');
    expect(only.specials).not.toContain('su_oath');
    const five = loadoutBuild({ ...kit.loadout, legs: undefined, feet: undefined }, undefined, 'sword');
    expect(five.stats.mag).toBe(15);
    if (five.stats.str >= 15) expect(five.specials).toContain('sp_wave_sword');
    expect(five.specials).not.toContain('su_oath');
  });

  it('背上没有剑就都没有；力不够也没有', () => {
    const noSword = loadoutBuild({ ...kit.loadout, back: undefined }, undefined, 'sword');
    expect(noSword.specials).not.toContain('sp_wave_sword');
    expect(noSword.specials).not.toContain('su_oath');
    // 法师力只有 6
    const mage = KITS.find((k) => k.id === 'crimson')!;
    const m = loadoutBuild({ ...mage.loadout, back: 'ex_sword' }, undefined, 'sword');
    expect(m.specials).not.toContain('sp_wave_sword');
    expect(m.specials).not.toContain('su_oath');
  });

  it('剑客低架的跳轻拳是推掌：判定留得比默认的跳轻拳久', () => {
    expect(knight().normals.air.LP).toBe('j_lp_sword');
    expect(MOVES.j_lp_sword.active).toBeGreaterThan(MOVES.j_lp.active);
  });
});

describe('誓言觉醒', () => {
  it('两格能量放出来，变身 20 秒，站轻拳换成高速剑，到时间换回来', () => {
    const s = fight(knight(), 400, 2 * CHAR.meterBar);
    expect(normalsOf(s, 0).stand.LP).not.toBe('s_lp_swift');
    run(s, oath, 120);
    const f = s.fighters[0];
    expect(f.meter).toBe(0);
    expect(f.awaken).toBeGreaterThan(1100);
    expect(normalsOf(s, 0).stand.LP).toBe('s_lp_swift');
    // 按轻拳出的是高速剑
    run(s, [IN.LP], 2);
    expect(f.move?.id).toBe('s_lp_swift');
    run(s, [], 30 * 60);
    expect(f.awaken ?? 0).toBe(0);
    expect(normalsOf(s, 0).stand.LP).not.toBe('s_lp_swift');
  });

  it('一格能量不够：236236K 放不出来', () => {
    const s = fight(knight(), 400, CHAR.meterBar);
    run(s, oath, 120);
    expect(s.fighters[0].awaken ?? 0).toBe(0);
    expect(s.fighters[0].meter).toBe(CHAR.meterBar);
  });

  it('变身中每招少花一格：波动剑不花能量，一格的超必杀也不花；不能再变一次', () => {
    const s = fight(knight(), 400, 2 * CHAR.meterBar);
    run(s, oath, 120);
    const f = s.fighters[0];
    expect(f.meter).toBe(0);
    run(s, qcf(IN.HP), 4);
    expect(f.move?.id).toBe('sp_wave_sword');
    run(s, [], 80);
    expect(f.meter).toBe(0);
    // 再搓 236236K：没有两格（也不能再变身），不会扣能量
    f.meter = 2 * CHAR.meterBar;
    run(s, oath, 120);
    expect(f.meter).toBe(2 * CHAR.meterBar);
  });

  it('高速剑比柄刺远，能连点', () => {
    const swift = MOVES.s_lp_swift;
    const pommel = MOVES.s_lp_sword;
    const far = (m: typeof swift) => Math.max(...m.hitboxes.map((h) => h.x + h.w));
    expect(far(swift)).toBeGreaterThan(far(pommel));
    expect(swift.cancelInto).toContain('stand.LP');
    expect(swift.startup).toBeLessThanOrEqual(MOVES.s_lp.startup);
  });
});

describe('波动剑', () => {
  it('花半格能量；剑气打得到 350 像素外的对手', () => {
    const s = fight(knight(), 360, CHAR.meterBar / 2);
    const ev = run(s, qcf(IN.HP), 90);
    expect(s.fighters[0].meter).toBe(0);
    const hit = ev.find((e) => e.kind === 'hit' && e.attacker === 0);
    expect(hit).toBeTruthy();
    expect(s.fighters[1].hp).toBeLessThan(s.builds[1].maxHp);
  });

  it('打不到更远的：剑气停在 350 像素，留一会儿就没了', () => {
    const s = fight(knight(), 460, CHAR.meterBar);
    const ev = run(s, qcf(IN.HP), 30);
    const p = s.projectiles.find((x) => x.owner === 0)!;
    expect(p).toBeTruthy();
    const more = run(s, [], 60);
    expect([...ev, ...more].some((e) => e.kind === 'hit' && e.attacker === 0)).toBe(false);
    expect(s.projectiles.some((x) => x.owner === 0)).toBe(false);
    // 停住的位置：前端离出手的人 350 像素
    const s2 = fight(knight(), 600, CHAR.meterBar);
    run(s2, qcf(IN.HP), 3 + MOVES.sp_wave_sword.projectile!.frame + 30);
    const q = s2.projectiles.find((x) => x.owner === 0)!;
    const front = q.x / SUB + MOVES.sp_wave_sword.projectile!.w / 2 - s2.fighters[0].x / SUB;
    expect(front).toBe(350);
  });

  it('能量不够半格就放不出来', () => {
    const s = fight(knight(), 360, CHAR.meterBar / 2 - 1);
    run(s, qcf(IN.HP), 60);
    expect(s.projectiles.some((x) => x.owner === 0)).toBe(false);
  });

  it('打掉对手的波动，自己接着走、打中对手', () => {
    const fire = itemsBuild(['crown_flame', 'robe_flame'].map((id) => BUILTIN_ITEMS.find((it) => it.id === id)!), []);
    expect(fire.specials).toContain('sp_fireball');
    const s = fight(knight(), 340, CHAR.meterBar, fire);
    s.fighters[1].facing = -1;
    const L = IN.LEFT;
    // 对手同时搓波动（面朝左：236 = ↓ ↙ ←）
    const ev = run(s, qcf(IN.HP), 90, [D, D | L, L | IN.HP]);
    expect(ev.some((e) => e.kind === 'clash')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0)).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 1)).toBe(false);
  });
});

describe('打中挑飞，能追打', () => {
  /** 打中之后：自己能动的那一帧对手离地多高（像素），以及之后追一招有没有打中 */
  function juggle(inputs: number[], gap: number, follow: number[]) {
    const s = fight(knight(), gap, CHAR.meterBar);
    let hitAt = -1;
    for (let t = 0; t < 120 && hitAt < 0; t++) {
      step(s, [inputs[t] ?? 0, 0]);
      if (s.events.some((e) => e.kind === 'hit' && e.attacker === 0)) hitAt = t;
    }
    expect(hitAt).toBeGreaterThanOrEqual(0);
    expect(s.fighters[1].state).toBe('airHit');
    let t = 0;
    while (!isActionable(s.fighters[0]) && t++ < 120) step(s, [0, 0]);
    const height = s.fighters[1].y / SUB;
    // 追打：冲过去（按着前）再出 follow
    const ev = run(s, follow, 80);
    return { height, again: ev.some((e) => e.kind === 'hit' && e.attacker === 0) };
  }

  it('圣痕突：收招完对手还在半空，接一个破魔升斩打得到', () => {
    const r = juggle([D, D | IN.LEFT, IN.LEFT | IN.HP], 200, [R, D, D | R | IN.HP]);
    expect(r.height).toBeGreaterThan(40);
    expect(r.again).toBe(true);
  });

  it('波动剑：远处打中把人挑高、往回带，走上去用升斩还接得上', () => {
    // 挑得很高：走近，在对手落下来时用破魔升斩接
    const r = juggle(qcf(IN.HP), 220, [...Array(10).fill(R), R, D, D | R | IN.HP]);
    expect(r.height).toBeGreaterThan(40);
    expect(r.again).toBe(true);
  });
});
