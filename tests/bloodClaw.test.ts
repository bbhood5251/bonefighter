import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { MOVES, hitboxesAt } from '../src/data/moves';
import { getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { CHAR } from '../src/data/character';
import { createGame, step } from '../src/logic/sim';
import { STAGGER_STUN } from '../src/render/animator';
import { poseFighter } from '../src/render/fighterPose';
import { limbTip } from '../src/render/ik';
import { stanceById } from '../src/render/stances';
import type { FighterBuild } from '../src/logic/build';

// 血爪：拳击站姿的跳重拳「扑爪」（一直扎到打中或落地）、投技超必杀「血杀」（血 3 + 爪，扑过去按住连抓、吸血）、
// 扑袭（羽翼 + 血 2 + 爪：小跳扑过去，防不住，越到身后、对手重后仰）。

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
/** 214214K（面朝右） */
const KILL = [D, D | L, L, 0, D, D | L, L | IN.LK];
/** 63214K（面朝右） */
const POUNCE = [R, D | R, D, D | L, L | IN.LK];

describe('血杀', () => {
  it('一格能量的超必杀；血 3 件 + 手上是爪子才解锁：血爪套装有，少一件血的没有', () => {
    expect(MOVES.su_bloodkill.super).toBe(1);
    expect(MOVES.su_bloodkill.motion!.input).toBe('214214');
    expect(bloodBuild().specials).toContain('su_bloodkill');
    expect(itemsBuild(['claws', 'mask_oni', 'robe_blood'].map(item), []).specials).toContain('su_bloodkill');
    expect(itemsBuild(['claws', 'mask_oni'].map(item), []).specials).not.toContain('su_bloodkill');
    // 血够了但手上不是爪子
    expect(itemsBuild(['mask_oni', 'robe_blood'].map(item), []).specials).not.toContain('su_bloodkill');
  });

  it('能量满：扑过去抓住，按着连抓四下再掀飞；防不住，自己回血，用掉一格能量', () => {
    const s = fight(bloodBuild(), 200);
    s.fighters[0].hp = 600;
    s.fighters[0].meter = CHAR.meterBar;
    const hits: number[] = [];
    let grabbed = false;
    for (let t = 0; t < 200; t++) {
      // p2 一直蹲防（按着后下，不会走开）
      step(s, [KILL[t] ?? 0, IN.RIGHT | IN.DOWN]);
      for (const e of s.events) {
        if (e.kind === 'grab' && e.attacker === 0) grabbed = true;
        if (e.kind === 'hit' && e.attacker === 0) hits.push(e.damage);
        expect(e.kind).not.toBe('block');
      }
    }
    expect(grabbed).toBe(true);
    expect(hits).toHaveLength(MOVES.su_bloodkill.grab!.beats!.count + 1);
    const total = hits.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(200);
    expect(s.fighters[1].hp).toBe(1000 - total);
    // 自带一半吸血 + 被动吸血 20%
    expect(s.fighters[0].hp).toBeGreaterThanOrEqual(600 + Math.trunc(total * 0.6));
    // 超必杀不攒能量
    expect(s.fighters[0].meter).toBe(0);
  });

  it('没能量放不出来；对手跳起来就扑空', () => {
    const s = fight(bloodBuild(), 160);
    for (let t = 0; t < 30; t++) {
      step(s, [KILL[t] ?? 0, 0]);
      expect(s.fighters[0].move?.id).not.toBe('su_bloodkill');
    }
    const s2 = fight(bloodBuild(), 160);
    s2.fighters[0].meter = CHAR.meterBar;
    let grabbed = false;
    for (let t = 0; t < 90; t++) {
      step(s2, [KILL[t] ?? 0, t >= 5 && t < 9 ? IN.UP : 0]);
      if (s2.events.some((e) => e.kind === 'grab')) grabbed = true;
    }
    expect(grabbed).toBe(false);
  });
});

describe('扑袭', () => {
  it('羽翼 + 血 2 件 + 手上是爪子才解锁', () => {
    expect(bloodBuild().specials).toContain('sp_pounce');
    expect(itemsBuild(['claws', 'mask_oni', 'wings'].map(item), []).specials).toContain('sp_pounce');
    // claws 自带血标签：钢爪 + 鬼面 = 血 2
    expect(itemsBuild(['claws', 'mask_oni'].map(item), []).specials).not.toContain('sp_pounce');
    expect(itemsBuild(['mask_oni', 'robe_blood', 'wings'].map(item), []).specials).not.toContain('sp_pounce');
  });

  it('真的跳起来：离地飞过去，防不住，只有轻拳的伤害；落在对手身后，对手背对自己、重后仰，硬直长到能接着打', () => {
    const s = fight(bloodBuild(), 150);
    let hit = -1;
    let maxY = 0;
    let landedAt = -1;
    for (let t = 0; t < 80; t++) {
      // p2 一直蹲防（按着后下，不会走开）
      step(s, [POUNCE[t] ?? 0, IN.RIGHT | IN.DOWN]);
      maxY = Math.max(maxY, s.fighters[0].y);
      for (const e of s.events) {
        expect(e.kind).not.toBe('block');
        if (e.kind === 'hit' && e.attacker === 0) {
          hit = t;
          expect(s.fighters[0].y).toBeGreaterThan(0);
          expect(e.damage).toBeLessThanOrEqual(Math.ceil((MOVES.s_lp.damage * bloodBuild().dmgPct) / 100));
        }
      }
      if (hit >= 0 && s.fighters[0].state === 'idle') {
        landedAt = t;
        break;
      }
    }
    expect(hit).toBeGreaterThan(0);
    expect(landedAt).toBeGreaterThan(hit);
    // 跳得起来：最高点离地五六十像素以上（从对手头上越过去）
    expect(maxY).toBeGreaterThan(50 * SUB);
    const [a, d] = s.fighters;
    expect(MOVES.sp_pounce.damage).toBe(MOVES.s_lp.damage);
    // 落在身后：自己在对手右边，对手还朝左（背对自己）
    expect(a.x).toBeGreaterThan(d.x);
    expect(d.facing).toBe(-1);
    expect(d.state).toBe('hitstun');
    expect(MOVES.sp_pounce.hitstun).toBeGreaterThanOrEqual(STAGGER_STUN);
    // 自己落地能动了，对手还要硬直一阵子
    expect(d.stun).toBeGreaterThan(6);
  });

  it('打中后撑着对手的头往前翻一整圈：最高处双手按在对手头顶，然后落在身后', () => {
    const b0 = bloodBuild();
    const s = fight(b0, 150);
    let vaulted = 0;
    let onHead = 0;
    let maxY = 0;
    for (let t = 0; t < 80; t++) {
      step(s, [POUNCE[t] ?? 0, IN.RIGHT | IN.DOWN]);
      const [a, d] = s.fighters;
      const v = a.move?.vault;
      if (!v) continue;
      vaulted++;
      maxY = Math.max(maxY, a.y);
      const fp = poseFighter(a, b0, stanceById('boxing'));
      for (const limb of ['arm_R', 'arm_L'] as const) {
        const tip = limbTip(fp.sk, limb);
        const hx = a.x / SUB + a.facing * (tip.x + fp.px);
        const hy = a.y / SUB + fp.py - tip.y;
        if (Math.abs(hx - d.x / SUB) < 6 && Math.abs(hy - v.hy / SUB) < 6) onHead++;
      }
    }
    expect(vaulted).toBeGreaterThanOrEqual(MOVES.sp_pounce.vault!.frames);
    // 翻到比对手头顶还高
    expect(maxY).toBeGreaterThan(150 * SUB);
    // 两只手各按住好几帧
    expect(onHead).toBeGreaterThanOrEqual(6);
    const [a, d] = s.fighters;
    expect(a.x - d.x).toBeGreaterThanOrEqual((MOVES.sp_pounce.vault!.gap - 2) * SUB);
    expect(a.y).toBe(0);
  });

  it('扑空落地有硬直；人在空中，会被对空打下来', () => {
    // 扑空：对手离得很远
    const s = fight(bloodBuild(), 420);
    let landLag = 0;
    for (let t = 0; t < 70; t++) {
      step(s, [POUNCE[t] ?? 0, 0]);
      if (s.fighters[0].state === 'land') landLag++;
    }
    expect(landLag).toBeGreaterThanOrEqual(MOVES.sp_pounce.leap!.landing!);
    // 对空：炎拳看到人跳起来扑过来（还隔着 130 像素）就搓升龙，把人从空中打下来
    const flame = KITS.find((k) => k.id === 'flame')!;
    const s2 = createGame([bloodBuild(), loadoutBuild(flame.loadout, undefined, flame.stance)]);
    s2.phase = 'fight';
    s2.phaseFrame = 100;
    s2.fighters[0].x = 500 * SUB;
    s2.fighters[1].x = 680 * SUB;
    const DP = [L, D, D | L, L | IN.HP]; // 623P（面朝左）
    let from = -1;
    let knocked = false;
    for (let t = 0; t < 50; t++) {
      const [a, d] = s2.fighters;
      if (from < 0 && a.y > 0 && Math.abs(d.x - a.x) < 130 * SUB) from = t;
      step(s2, [POUNCE[t] ?? 0, from >= 0 ? (DP[t - from] ?? 0) : 0]);
      if (s2.events.some((e) => e.kind === 'hit' && e.attacker === 1)) knocked = true;
      expect(s2.events.some((e) => e.kind === 'hit' && e.attacker === 0)).toBe(false);
    }
    expect(knocked).toBe(true);
    expect(['airHit', 'knockdown', 'getup']).toContain(s2.fighters[0].state);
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
