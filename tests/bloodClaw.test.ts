import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { MOVES, hitboxesAt } from '../src/data/moves';
import { getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { FighterBuild } from '../src/logic/build';

// 血爪：拳击站姿的跳重拳「扑爪」（一直扎到打中或落地）、延迟投技「血扑」（血 3 + 爪，扑过去按住连抓、吸血）。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const blood = KITS.find((k) => k.id === 'blood')!;
const bloodBuild = () => loadoutBuild(blood.loadout, undefined, blood.stance);

function fight(p1: FighterBuild, gap: number) {
  const s = createGame([p1, itemsBuild([], [])]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

const L = IN.LEFT;
const R = IN.RIGHT;
const D = IN.DOWN;
/** 63214K（面朝右） */
const POUNCE = [R, D | R, D, D | L, L | IN.LK];

describe('血扑', () => {
  it('血 3 件 + 手上是爪子才解锁：血爪套装有，少一件血的没有', () => {
    expect(bloodBuild().specials).toContain('sp_blood_pounce');
    expect(itemsBuild(['claws', 'mask_oni', 'robe_blood'].map(item), []).specials).toContain('sp_blood_pounce');
    expect(itemsBuild(['claws', 'mask_oni'].map(item), []).specials).not.toContain('sp_blood_pounce');
    // 血够了但手上不是爪子
    expect(itemsBuild(['mask_oni', 'robe_blood'].map(item), []).specials).not.toContain('sp_blood_pounce');
  });

  it('从一大段距离外扑过去抓住，按着连抓四下再掀飞；对手按着后防不住，自己回血', () => {
    const s = fight(bloodBuild(), 200);
    s.fighters[0].hp = 600;
    const hits: number[] = [];
    let grabbed = false;
    for (let t = 0; t < 140; t++) {
      // p2 一直蹲防（按着后下，不会走开）
      step(s, [POUNCE[t] ?? 0, IN.RIGHT | IN.DOWN]);
      for (const e of s.events) {
        if (e.kind === 'grab' && e.attacker === 0) grabbed = true;
        if (e.kind === 'hit' && e.attacker === 0) hits.push(e.damage);
        expect(e.kind).not.toBe('block');
      }
    }
    expect(grabbed).toBe(true);
    expect(hits).toHaveLength(MOVES.sp_blood_pounce.grab!.beats!.count + 1);
    const total = hits.reduce((a, b) => a + b, 0);
    expect(s.fighters[1].hp).toBe(1000 - total);
    // 自带一半吸血 + 被动吸血 20%
    expect(s.fighters[0].hp).toBeGreaterThanOrEqual(600 + Math.trunc(total * 0.6));
    expect(s.fighters[1].state === 'airHit' || s.fighters[1].state === 'knockdown' || s.fighters[1].state === 'getup').toBe(true);
  });

  it('对手跳起来就扑空，收招长', () => {
    const s = fight(bloodBuild(), 160);
    let grabbed = false;
    for (let t = 0; t < 60; t++) {
      step(s, [POUNCE[t] ?? 0, t >= 2 && t < 6 ? IN.UP : 0]);
      if (s.events.some((e) => e.kind === 'grab')) grabbed = true;
    }
    expect(grabbed).toBe(false);
  });
});

describe('拳击 · 扑爪', () => {
  it('拳击站姿的跳重拳换成扑爪：比斜掌更朝下，判定一直留到落地', () => {
    const b = bloodBuild();
    expect(b.normals.air.HP).toBe('j_hp_boxing');
    const m = MOVES.j_hp_boxing;
    const n = MOVES.j_hp_ninja;
    expect(m.hitboxes[0].y).toBeLessThan(n.hitboxes[0].y);
    expect(m.hitboxes[0].x).toBeLessThan(n.hitboxes[0].x);
    expect(m.endOnContact).toBe(true);
    // 起跳马上出手，判定持续到一跳落地以后
    expect(m.startup - 1 + m.active).toBeGreaterThan(48);
    expect(hitboxesAt(m, m.startup + 30)).toEqual(m.hitboxes);
  });

  it('起跳就出手，落下来的时候还能打中站着的对手（中途一直有判定）', () => {
    const s = fight(bloodBuild(), 190);
    const hitsAt: number[] = [];
    for (let t = 0; t < 70; t++) {
      const inp = t < 3 ? IN.UP | R : t === 6 ? IN.HP : 0;
      step(s, [inp, 0]);
      if (s.events.some((e) => e.kind === 'hit' && e.attacker === 0)) hitsAt.push(t);
    }
    expect(hitsAt).toHaveLength(1);
    // 换成忍者的斜掌这时候判定早就收了
    expect(hitsAt[0]).toBeGreaterThan(6 + MOVES.j_hp_ninja.startup - 1 + MOVES.j_hp_ninja.active);
  });
});
