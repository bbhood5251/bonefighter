import { describe, expect, it } from 'vitest';
import { createController } from '../src/ai/controller';
import { KITS } from '../src/data/kits';
import { getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { brokenBuild } from '../src/logic/gear';
import { createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';

// 闪避类（闪身、翻滚、见切）与招架类（化劲、防反、精准格挡）。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const build = (...ids: string[]) => itemsBuild(ids.map(item), []);
const kit = (id: string) => loadoutBuild(KITS.find((k) => k.id === id)!.loadout);

function fight(b0: FighterBuild = build(), b1: FighterBuild = build(), gap = 90): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

/** p1 / p2 是按帧给输入的函数（P1 面朝右：后 = LEFT；P2 面朝左：前 = LEFT） */
function run(s: GameState, frames: number, p1: (t: number) => number, p2: (t: number) => number = () => 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [p1(t), p2(t)]);
    ev.push(...s.events);
  }
  return ev;
}

const L = IN.LEFT;
const R = IN.RIGHT;
const D = IN.DOWN;
const at = (t0: number, v: number) => (t: number) => (t === t0 ? v : 0);

describe('解锁', () => {
  it('疾风忍者有闪身、翻滚、见切；盾卫有化劲和防反', () => {
    const ninja = kit('ninja');
    expect(ninja.commands).toEqual(expect.arrayContaining(['dg_sidestep', 'dg_roll']));
    expect(ninja.passives).toContain('mikiri');
    const bulwark = kit('bulwark');
    expect(bulwark.specials).toContain('pr_deflect');
    expect(bulwark.guards).toEqual(['gc_repel']);
    // 防反不出现在平时的特殊技里（6HP 平时还是别的招）
    expect(bulwark.commands).not.toContain('gc_repel');
  });
});

describe('闪避', () => {
  const ninja = () => kit('ninja');

  it('闪身躲开重拳：没挨打、攒能量，躲开后可以立刻取消出重拳反击', () => {
    const s = fight(ninja());
    const ev = run(s, 50, (t) => (t === 0 ? L | IN.LK : t === 12 ? IN.HP : 0), at(0, IN.HP));
    expect(ev.some((e) => e.kind === 'evade' && e.attacker === 1)).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 1)).toBe(false);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0)).toBe(true);
  });

  it('没躲开任何东西时不能取消（照常收招）', () => {
    const s = fight(ninja(), build(), 300);
    run(s, 12, (t) => (t === 0 ? L | IN.LK : t === 10 ? IN.HP : 0));
    expect(s.fighters[0].move?.id).toBe('dg_sidestep');
  });

  it('闪避会被投', () => {
    const s = fight(ninja(), build(), 48);
    const ev = run(s, 60, at(0, L | IN.LK), at(0, IN.LP | IN.LK));
    expect(ev.some((e) => e.kind === 'grab' && e.attacker === 1)).toBe(true);
  });

  it('闪身也能躲飞行道具', () => {
    const fire = build('gauntlet_flame', 'robe_flame');
    let ok = false;
    for (let t0 = 10; t0 < 60 && !ok; t0++) {
      const s = fight(ninja(), fire, 320);
      const p2 = (t: number) => [D, D | L, L | IN.LP][t] ?? 0;
      const ev = run(s, 120, at(t0, L | IN.LK), p2);
      ok = ev.some((e) => e.kind === 'evade') && !ev.some((e) => e.kind === 'hit');
    }
    expect(ok).toBe(true);
  });

  it('翻滚从对手身边穿过去，滚到背后', () => {
    const s = fight(ninja());
    run(s, 40, at(0, R | IN.LK));
    expect(s.fighters[0].x).toBeGreaterThan(s.fighters[1].x);
    expect(s.fighters[0].facing).toBe(-1);
  });

  it('见切：后跳的无敌帧躲开攻击 → 立刻恢复行动', () => {
    let ok = false;
    for (let t0 = 0; t0 < 10 && !ok; t0++) {
      const s = fight(ninja());
      const p1 = (t: number) => (t === t0 || t === t0 + 2 ? L : 0);
      const ev = run(s, 30, p1, at(0, IN.HP));
      ok = ev.some((e) => e.kind === 'evade') && !ev.some((e) => e.kind === 'hit');
    }
    expect(ok).toBe(true);
    // 没有见切的普通后跳：躲开了也不算闪避
    let plain = false;
    for (let t0 = 0; t0 < 10; t0++) {
      const s = fight(build());
      const ev = run(s, 30, (t) => (t === t0 || t === t0 + 2 ? L : 0), at(0, IN.HP));
      plain ||= ev.some((e) => e.kind === 'evade');
    }
    expect(plain).toBe(false);
  });
});

describe('招架', () => {
  const deflector = () => build('gauntlet_iron', 'chest_iron'); // 拳套 + 耐力 21
  const qcbK = (t: number) => [L, D, D | L | IN.LK][t] ?? 0; // 421K

  it('化劲接住中段重拳后自动还一掌', () => {
    expect(deflector().specials).toContain('pr_deflect');
    const s = fight(deflector());
    const ev = run(s, 60, qcbK, at(2, IN.HP));
    expect(ev.some((e) => e.kind === 'parry')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'pr_deflect_hit')).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 1)).toBe(false);
  });

  it('空中的招被化解：被弹落、落地倒地，不会停在半空里', () => {
    // 2P 朝 1P 跳过来、下落时出跳重脚，1P 在不同的时机用化劲：找出接住了的那些情况，每一种都检查
    let caught = 0;
    for (let press = 16; press <= 30; press += 2) {
      for (let guard = press - 6; guard <= press + 8; guard += 2) {
        const s = fight(deflector(), build(), 150);
        let parried = -1;
        let floated = false;
        let landed = false;
        const states: string[] = [];
        for (let t = 0; t < 200; t++) {
          const p1 = [L, D, D | L | IN.LK][t - guard] ?? 0;
          const p2 = (t === 0 ? IN.UP | L : 0) | (t === press ? IN.HK : 0);
          step(s, [p1, p2]);
          const f = s.fighters[1];
          if (parried < 0 && s.events.some((e) => e.kind === 'parry' && e.attacker === 1) && f.y > 0) parried = t;
          if (parried >= 0) {
            states.push(f.state);
            // 在空中只能是「被打飞」；不能是站着 / 走着 / 地面硬直这类地上的状态
            if (f.y > 0 && f.state !== 'airHit') floated = true;
            if (f.y === 0 && t > parried) landed = true;
          }
        }
        if (parried < 0) continue;
        caught++;
        expect(floated, `press ${press} guard ${guard}: ${[...new Set(states)].join(' → ')}`).toBe(false);
        expect(landed, `press ${press} guard ${guard}`).toBe(true);
        expect(states).toContain('knockdown');
        expect(s.fighters[1].y).toBe(0);
        // 起来之后能正常行动
        expect(['idle', 'walkF', 'walkB', 'crouch']).toContain(s.fighters[1].state);
      }
    }
    expect(caught).toBeGreaterThan(0);
  });

  it('地面的招被化解：还是原来的地面硬直', () => {
    const s = fight(deflector());
    let stunned = false;
    for (let t = 0; t < 30; t++) {
      step(s, [qcbK(t), t === 2 ? IN.HP : 0]);
      if (s.events.some((e) => e.kind === 'parry')) stunned = s.fighters[1].state === 'hitstun' && s.fighters[1].y === 0;
    }
    expect(stunned).toBe(true);
  });

  it('化劲接不住下段', () => {
    const s = fight(deflector());
    const ev = run(s, 40, qcbK, at(2, D | IN.LK));
    expect(ev.some((e) => e.kind === 'parry')).toBe(false);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 1 && e.move === 'c_lk')).toBe(true);
  });

  it('防反要背着盾：别的金属护臂不解锁', () => {
    expect(build('shield_back').guards).toEqual(['gc_repel']);
    expect(build('bracer_iron').guards).toEqual([]);
    expect(kit('power').guards).toEqual([]);
  });

  it('防反绑在盾上：盾被打坏就没了', () => {
    const b = build('shield_back');
    const gear = b.gear!;
    const k = gear.bound.indexOf('back');
    expect(k).toBeGreaterThanOrEqual(0);
    expect(brokenBuild(gear, 1 << k)!.guards).toEqual([]);
  });

  it('防反只化解上段和中段：防住下段后按了也出不来', () => {
    const guard = build('shield_back');
    // P2 蹲轻脚（下段），P1 蹲防后按 → + 重拳
    const p1 = (t: number) => (t < 16 ? D | L : t === 17 ? R | IN.HP : 0);
    const s = fight(guard);
    s.fighters[0].meter = 500;
    const ev = run(s, 60, p1, at(0, D | IN.LK));
    expect(ev.some((e) => e.kind === 'block' && e.move === 'c_lk')).toBe(true);
    expect(ev.some((e) => e.kind === 'guardcancel')).toBe(false);
    expect(s.fighters[0].meter).toBeGreaterThanOrEqual(500);
  });

  it('防反：防御硬直里 → + 重拳，扣半格能量把对手撞倒；能量不够用不出来', () => {
    const guard = build('shield_back');
    expect(guard.guards).toContain('gc_repel');
    const p1 = (t: number) => (t < 20 ? L : t === 22 ? R | IN.HP : 0);

    const s = fight(guard);
    s.fighters[0].meter = 500;
    const ev = run(s, 70, p1, at(0, IN.HP));
    expect(ev.some((e) => e.kind === 'block')).toBe(true);
    expect(ev.some((e) => e.kind === 'guardcancel' && e.attacker === 0)).toBe(true);
    expect(ev.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'gc_repel')).toBe(true);
    expect(s.fighters[0].meter).toBeLessThan(500);

    const poor = fight(guard);
    const ev2 = run(poor, 70, p1, at(0, IN.HP));
    expect(ev2.some((e) => e.kind === 'guardcancel')).toBe(false);
  });

  it('精准格挡：刚按后就挡住 → 防御硬直减半、不被推开、多攒能量', () => {
    const jg = build('chest_iron', 'hood_ninja', 'boots_wind');
    expect(jg.passives).toContain('just_guard');

    const held = fight(jg);
    const ev = run(held, 30, () => L, at(0, IN.HP));
    const blockAt = ev.findIndex((e) => e.kind === 'block');
    expect(blockAt).toBeGreaterThanOrEqual(0);

    // 找到命中帧：从那一帧前 3 帧才开始按后
    const probe = fight(jg);
    let hitFrame = -1;
    for (let t = 0; t < 30 && hitFrame < 0; t++) {
      step(probe, [L, t === 0 ? IN.HP : 0]);
      if (probe.events.some((e) => e.kind === 'block')) hitFrame = t;
    }
    const just = fight(jg);
    const ev2 = run(just, hitFrame + 1, (t) => (t >= hitFrame - 3 ? L : 0), at(0, IN.HP));
    expect(ev2.some((e) => e.kind === 'justguard')).toBe(true);
    expect(just.fighters[0].meter).toBeGreaterThan(held.fighters[0].meter);
    // 不被推开：防御硬直期间位置不变
    const x0 = just.fighters[0].x;
    let n = 0;
    while (just.fighters[0].state === 'blockstun' && n++ < 40) step(just, [0, 0]);
    expect(just.fighters[0].x).toBe(x0);
    // 防御硬直减半：顿帧 11 + 重拳防御硬直 18 的一半
    expect(n).toBeLessThanOrEqual(11 + 9);
  });
});

describe('电脑', () => {
  it('能量够时被压着打会用防反', () => {
    let gcs = 0;
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const cpu = createController('cpu', { seed, difficulty: 'hard' });
      const s = fight(build(), kit('bulwark'), 80);
      for (let t = 0; t < 900 && s.phase === 'fight'; t++) {
        s.fighters[1].meter = 2000;
        // P1 不停地在面前出重拳压制
        const p1 = t % 30 === 0 ? IN.HP : t % 30 < 10 ? R : 0;
        step(s, [p1, cpu.decide(s, 1)]);
        gcs += s.events.filter((e) => e.kind === 'guardcancel').length;
        s.fighters[0].hp = 1000;
        s.fighters[1].hp = 1000;
      }
    }
    expect(gcs).toBeGreaterThan(0);
  });
});

describe('自定义招式', () => {
  it('闪避、当身段位、防反都能保存，并夹到合理范围', async () => {
    const { sanitizeCustomMove } = await import('../src/data/customMoves');
    const dodge = sanitizeCustomMove({ id: 'cm_dodge', move: { name: '闪', evade: { frames: [1, 99], through: 1 } }, bind: { kind: 'command', dir: 4, button: 'HK' } })!;
    expect(dodge.move.evade?.through).toBe(true);
    expect(dodge.move.evade!.frames[1]).toBeLessThanOrEqual(6 - 1 + 3 + 12);
    const par = sanitizeCustomMove({
      id: 'cm_par', move: { name: '截', parry: [1, 8], parryLevels: ['low', 'bogus'], parryCounter: 'pr_deflect' },
      bind: { kind: 'motion', input: '214', button: 'K' },
    })!;
    expect(par.move.parryLevels).toEqual(['low']);
    // 反击不能再是当身
    expect(par.move.parryCounter).toBeUndefined();
    const gc = sanitizeCustomMove({ id: 'cm_gc', move: { name: '反', guardCancel: 700 }, bind: { kind: 'command', dir: 6, button: 'HK' } })!;
    expect(gc.move.guardCancel).toBe(500);
    const slot = sanitizeCustomMove({ id: 'cm_slot', move: { name: 'x', guardCancel: 500 }, bind: { kind: 'slot', slot: 'stand.HP' } })!;
    expect(slot.move.guardCancel).toBeUndefined();
  });
});
