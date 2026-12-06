import { describe, expect, it } from 'vitest';
import { MOVES, moveTotal } from '../src/data/moves';
import { DEFAULT_LOADOUTS, getAllItems, itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { BASE_BUILD, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { Fighter, GameState, HitEvent } from '../src/logic/types';
import { CLIPS } from '../src/render/animations';
import { poseFighter } from '../src/render/fighterPose';
import { limbTip } from '../src/render/ik';
import { STANCES } from '../src/render/stances';

// 转向镜头的新招：飞身蹬（双脚蹬）、撑地回旋（单手撑地扫腿）。
// 这两招的动画不走 IK（身体转着），所以在这里单独检查动作和判定框对得上。

const R = IN.RIGHT;
const D = IN.DOWN;
const item = (id: string) => getAllItems().find((it) => it.id === id)!;
// 飞身蹬跟着重装站姿走，所以用重装站姿
const fire = () => loadoutBuild(DEFAULT_LOADOUTS[0], undefined, 'heavy');
// 撑地回旋看装备（手上拳套 / 掌 + 敏 ≥ 15），和站姿无关：同一套装备换成忍者站姿照样有
const ninja = () => loadoutBuild(DEFAULT_LOADOUTS[0], undefined, 'ninja');

function fight(b0: FighterBuild, gap = 120, b1: FighterBuild = itemsBuild([], [])): GameState {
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

const DROPKICK = [R, D, D | R | IN.HK];
const HANDSPIN = [D, D | R, R | IN.HK];

describe('解锁', () => {
  it('飞身蹬：只看重装站姿（和装备、属性无关）；撑地回旋：手上有拳套 / 掌且敏 ≥ 15（和站姿无关）', () => {
    expect(fire().specials).toEqual(expect.arrayContaining(['sp_dropkick', 'sp_handspin']));
    // 飞身蹬跟站姿走，撑地回旋跟装备走：同一套装备换成忍者站姿，飞身蹬没了，撑地回旋还在
    expect(ninja().specials).toContain('sp_handspin');
    expect(ninja().specials).not.toContain('sp_dropkick');
    // 重装站姿：什么都不穿也有
    expect(itemsBuild([], [], undefined, 'heavy').specials).toContain('sp_dropkick');
    // 没传站姿、别的站姿：穿着带「踢」的铁靴（力量也够）也没有
    expect(itemsBuild([], []).specials).not.toContain('sp_dropkick');
    expect(itemsBuild([item('boots_iron')], []).specials).not.toContain('sp_dropkick');
    expect(itemsBuild([item('boots_iron')], [], undefined, 'karate').specials).not.toContain('sp_dropkick');
    expect(loadoutBuild(DEFAULT_LOADOUTS[0]).specials).not.toContain('sp_dropkick');
    // 忍者站姿不送撑地回旋：什么都不穿就没有
    expect(itemsBuild([], [], undefined, 'ninja').specials).not.toContain('sp_handspin');
    // 拳套有了，敏捷不够（哪个站姿都一样）
    expect(itemsBuild([item('gauntlet_iron')], []).specials).not.toContain('sp_handspin');
    expect(itemsBuild([item('gauntlet_iron')], [], undefined, 'ninja').specials).not.toContain('sp_handspin');
    // 敏捷够了，手上没有拳套 / 掌
    expect(itemsBuild([item('boots_wind'), item('hood_ninja')], []).specials).not.toContain('sp_handspin');
    // 两样都有：没传站姿、空手道、忍者都有
    const gear = [item('gloves_wind'), item('boots_wind')];
    expect(itemsBuild(gear, []).specials).toContain('sp_handspin');
    expect(itemsBuild(gear, [], undefined, 'karate').specials).toContain('sp_handspin');
    expect(itemsBuild(gear, [], undefined, 'ninja').specials).toContain('sp_handspin');
  });
});

describe('飞身蹬', () => {
  it('隔着一段距离飞过去蹬中，击倒，伤害比升龙高', () => {
    const s = fight(fire(), 200);
    const ev = run(s, DROPKICK, 40);
    const hit = ev.find((e) => e.kind === 'hit' && e.move === 'sp_dropkick');
    expect(hit).toBeTruthy();
    expect(['knockdown', 'airHit']).toContain(s.fighters[1].state);
    expect(MOVES.sp_dropkick.damage).toBeGreaterThan(MOVES.sp_uppercut.damage);
  });

  it('被防住之后破绽很大：对手先恢复行动 10 帧以上', () => {
    const s = fight(fire(), 150);
    let blockedAt = -1;
    let oppFree = -1;
    let meFree = -1;
    for (let t = 0; t < 120; t++) {
      step(s, [DROPKICK[t] ?? 0, IN.RIGHT]);
      if (s.events.some((e) => e.kind === 'block')) blockedAt = t;
      if (blockedAt >= 0 && oppFree < 0 && s.fighters[1].state !== 'blockstun') oppFree = t;
      if (blockedAt >= 0 && meFree < 0 && !s.fighters[0].move) meFree = t;
    }
    expect(blockedAt).toBeGreaterThan(0);
    expect(meFree - oppFree).toBeGreaterThanOrEqual(10);
  });

  it('太远了蹬不到', () => {
    const ev = run(fight(fire(), 420), DROPKICK, 60);
    expect(ev.some((e) => e.kind === 'hit')).toBe(false);
  });
});

describe('撑地回旋', () => {
  it('下段：站防挡不住，蹲防挡得住', () => {
    const stand = run(fight(ninja(), 70), HANDSPIN, 40, IN.RIGHT);
    expect(stand.some((e) => e.kind === 'hit' && e.move === 'sp_handspin')).toBe(true);
    const crouch = run(fight(ninja(), 70), HANDSPIN, 40, IN.RIGHT | IN.DOWN);
    expect(crouch.some((e) => e.kind === 'block')).toBe(true);
    expect(crouch.some((e) => e.kind === 'hit')).toBe(false);
  });

  it('身后的对手也扫得到，击倒', () => {
    const s = fight(ninja(), 300);
    const ev: HitEvent[] = [];
    for (let t = 0; t < 40; t++) {
      // 出招之后、判定生效之前把对手挪到身后（出招中不会自动转身）
      if (t === 6) s.fighters[1].x = s.fighters[0].x - 70 * SUB;
      step(s, [HANDSPIN[t] ?? 0, 0]);
      ev.push(...s.events);
    }
    expect(s.fighters[0].facing).toBe(1);
    expect(ev.some((e) => e.kind === 'hit' && e.move === 'sp_handspin')).toBe(true);
    expect(['knockdown', 'airHit']).toContain(s.fighters[1].state);
  });

  it('出招时是蹲姿：只打站姿高度的攻击会落空', () => {
    const s = fight(ninja(), 80);
    run(s, HANDSPIN, 8);
    expect(s.fighters[0].move?.id).toBe('sp_handspin');
    expect(s.fighters[0].crouching).toBe(true);
  });
});

describe('动作和判定框对得上', () => {
  function fighter(id: string, frame: number): Fighter {
    return { ...createGame().fighters[0], state: 'attack', move: { id, frame, contact: false, hit: false, armored: false } };
  }

  it('片段长度等于招式总帧数', () => {
    for (const id of ['sp_dropkick', 'sp_handspin']) expect(CLIPS[id].length, id).toBe(moveTotal(MOVES[id]));
  });

  it('飞身蹬：判定生效时两只脚都在判定框里，所有站姿一样（整身直接取值）', () => {
    const m = MOVES.sp_dropkick;
    const box = m.hitboxes[0];
    for (const st of STANCES) {
      for (const frame of [m.startup - 1, m.startup + 2, m.startup - 1 + m.active - 1]) {
        const fp = poseFighter(fighter(m.id, frame), BASE_BUILD, st);
        for (const leg of ['leg_R', 'leg_L'] as const) {
          const t = limbTip(fp.sk, leg);
          const x = t.x + fp.px;
          const y = fp.py - t.y;
          const label = `${st.id} f${frame} ${leg} (${x.toFixed(1)}, ${y.toFixed(1)})`;
          expect(x, label).toBeGreaterThanOrEqual(box.x);
          expect(x, label).toBeLessThanOrEqual(box.x + box.w);
          expect(y, label).toBeGreaterThanOrEqual(box.y);
          expect(y, label).toBeLessThanOrEqual(box.y + box.h);
        }
        // 身体半转向镜头
        expect(fp.yaw, `${st.id} f${frame}`).toBeGreaterThan(20);
        expect(fp.yaw, `${st.id} f${frame}`).toBeLessThan(75);
      }
    }
  });

  it('撑地回旋：判定期间伸直的腿贴着地面（在判定框的高度里），撑地的手够得着地，人在转', () => {
    const m = MOVES.sp_handspin;
    const box = m.hitboxes[0];
    const yaws: number[] = [];
    for (const st of STANCES) {
      for (let frame = m.startup - 1; frame < m.startup - 1 + m.active; frame++) {
        const fp = poseFighter(fighter(m.id, frame), BASE_BUILD, st);
        const foot = limbTip(fp.sk, 'leg_R');
        const footY = fp.py - foot.y;
        expect(footY, `${st.id} f${frame} foot y`).toBeGreaterThanOrEqual(box.y);
        expect(footY, `${st.id} f${frame} foot y`).toBeLessThanOrEqual(box.y + box.h);
        // 腿伸出去的长度不超过判定框的半宽（转到哪一侧都在框里）
        expect(Math.abs(foot.x + fp.px), `${st.id} f${frame} foot x`).toBeLessThanOrEqual(box.w / 2 + 14);
        const hand = limbTip(fp.sk, 'arm_L');
        expect(fp.py - hand.y, `${st.id} f${frame} hand y`).toBeLessThan(12);
        if (st.id === 'karate') yaws.push(fp.yaw);
      }
    }
    // 判定期间至少转了一整圈
    expect(yaws[yaws.length - 1] - yaws[0]).toBeGreaterThan(360);
  });
});
