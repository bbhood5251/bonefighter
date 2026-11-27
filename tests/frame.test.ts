import { describe, expect, it } from 'vitest';
import { BODIES, FRAME_RANGE, bodyById, bodySpec, bodyStats, frameLabel, frameStats } from '../src/data/bodies';
import { CHAR, HURT } from '../src/data/character';
import { MOVES } from '../src/data/moves';
import { effGap } from '../src/ai/cpu';
import { itemsBuild, itemsStats } from '../src/equipment/registry';
import { BASE_STATS, computeBuild, frameGeometry, scaleBox, scalePx, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { activeHitboxes, createGame, grabRange, hurtboxes, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import { gearFit, girthOf } from '../src/render/rig';

// 体格：体型之上的「大小」和「胖瘦」。大小等比缩放所有判定，胖瘦只改身体的宽度。

const build = (size = 100, girth = 100): FighterBuild => computeBuild(BASE_STATS, undefined, undefined, { size, girth });
const STD = build();
const BIG = build(125);
const SMALL = build(80);
const FAT = build(100, 130);
const THIN = build(100, 80);
const tag = (b: FighterBuild) => b.sizePct + '/' + b.girthPct;

function fight(b0: FighterBuild, b1: FighterBuild, gap: number, x0 = 500): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = x0 * SUB;
  s.fighters[1].x = (x0 + gap) * SUB;
  return s;
}

/** 0 号在这个距离上按一下 btn，打不打得中 */
function lands(b0: FighterBuild, b1: FighterBuild, gap: number, btn: number): boolean {
  const s = fight(b0, b1, gap);
  for (let t = 0; t < 30; t++) {
    step(s, [t === 0 ? btn : 0, 0]);
    if (s.events.some((e) => e.kind === 'hit' && e.attacker === 0)) return true;
  }
  return false;
}

/** 这一招最远在多远能打中（像素，两人脚底中心之间） */
function maxGap(b0: FighterBuild, b1: FighterBuild, btn: number): number {
  let best = 0;
  for (let gap = 60; gap <= 260; gap++) if (lands(b0, b1, gap, btn)) best = gap;
  return best;
}

describe('体型规格', () => {
  it('不带体格就是内置体型；带体格的是「id:大小:胖瘦」', () => {
    expect(bodySpec('lithe')).toBe('lithe');
    expect(bodySpec('lithe', 100, 100)).toBe('lithe');
    expect(bodySpec('lithe', 110, 90)).toBe('lithe:110:90');
    expect(bodyById('lithe:110:90')).toMatchObject({ id: 'lithe:110:90', base: 'lithe', size: 110, girth: 90, name: bodyById('lithe').name });
    expect(bodyById('standard:100:100')).toBe(BODIES[0]);
    for (const b of BODIES) expect(b).toMatchObject({ base: b.id, size: 100, girth: 100, shape: { scale: 1, girth: 1 } });
  });

  it('超范围的夹回范围里，乱写的当 100%，不认识的体型当标准', () => {
    expect(bodyById('standard:999:1').id).toBe('standard:' + FRAME_RANGE.size[1] + ':' + FRAME_RANGE.girth[0]);
    expect(bodyById('standard:abc:xyz')).toBe(BODIES[0]);
    expect(bodyById('nope:120:100').id).toBe('standard:120:100');
    expect(bodyById('lithe:110').id).toBe('lithe:110:100');
    expect(bodyById('lithe:110.9:90.2').id).toBe('lithe:110:90');
    // 联机交换的字符串最多 24 个字符
    for (const b of BODIES) expect(bodySpec(b.id, 125, 130).length).toBeLessThanOrEqual(24);
  });

  it('体格带属性修正，和体型的修正相加；画法里带上缩放和胖瘦', () => {
    expect(frameStats(100, 100)).toEqual({ str: 0, agi: 0, end: 0, wgt: 0 });
    expect(frameStats(120, 100)).toEqual({ str: 2, agi: -2, end: 0, wgt: 4 });
    expect(frameStats(80, 100)).toEqual({ str: -2, agi: 2, end: 0, wgt: -4 });
    expect(frameStats(100, 130)).toEqual({ str: 0, agi: -3, end: 6, wgt: 6 });
    const lithe = bodyStats('lithe');
    expect(bodyStats('lithe:120:100')).toEqual({ str: lithe.str + 2, agi: lithe.agi - 2, end: lithe.end, wgt: lithe.wgt + 4 });
    expect(itemsStats([], 'standard:120:100').wgt).toBe(BASE_STATS.wgt + 4);
    expect(bodyById('lithe:120:90').shape).toMatchObject({ female: true, scale: 1.2, girth: 0.9, limb: bodyById('lithe').shape.limb });
    expect(frameLabel(bodyById('lithe'))).toBe('');
    expect(frameLabel(bodyById('lithe:120:90'))).toBe('大小 120% · 胖瘦 90%');
  });
});

describe('体格进构成', () => {
  it('标准体格和以前完全一样', () => {
    expect(STD).toMatchObject({ sizePct: 100, girthPct: 100, pushHalf: CHAR.pushHalfWidth, pushHeight: CHAR.pushHeight });
    expect(STD.hurt).toBe(HURT);
    expect(itemsBuild([], [], undefined, undefined, 'standard:100:100')).toEqual(itemsBuild([], []));
    expect(scalePx(37, 100)).toBe(37);
    expect(scaleBox(HURT.stand[0], 100)).toBe(HURT.stand[0]);
  });

  it('itemsBuild 认体型规格里的体格', () => {
    const b = itemsBuild([], [], undefined, undefined, 'agile:120:90');
    expect(b).toMatchObject({ sizePct: 120, girthPct: 90 });
    expect(b.stats).toEqual(itemsStats([], 'agile:120:90'));
  });

  it('大小等比缩放受击框和推挤盒，胖瘦只改宽度；全是整数', () => {
    const [body, head] = HURT.stand;
    expect(BIG.hurt.stand[0]).toEqual({ x: -30, y: 0, w: 60, h: Math.trunc((body.h * 125) / 100) });
    expect(BIG.hurt.stand[1].y + BIG.hurt.stand[1].h).toBeGreaterThan(head.y + head.h);
    expect(SMALL.hurt.stand[1].y + SMALL.hurt.stand[1].h).toBeLessThan(head.y + head.h);
    expect(BIG.pushHalf).toBe(30);
    expect(BIG.pushHeight).toBe(175);
    expect(FAT.hurt.stand[0]).toMatchObject({ w: Math.trunc((body.w * 130) / 100), h: body.h, y: body.y });
    expect(FAT.pushHalf).toBeGreaterThan(CHAR.pushHalfWidth);
    expect(FAT.pushHeight).toBe(CHAR.pushHeight);
    expect(THIN.pushHalf).toBeLessThan(CHAR.pushHalfWidth);
    for (const b of [BIG, SMALL, FAT, THIN, build(115, 85)]) {
      for (const box of [...b.hurt.stand, ...b.hurt.crouch, ...b.hurt.air]) for (const v of Object.values(box)) expect(Number.isInteger(v)).toBe(true);
      expect(Number.isInteger(b.pushHalf) && Number.isInteger(b.pushHeight)).toBe(true);
    }
    expect(frameGeometry({ size: 9999, girth: -5 })).toMatchObject({ sizePct: 200, girthPct: 50 });
  });
});

describe('体格改判定', () => {
  it('攻击框按出招方的大小缩放（胖瘦不改攻击距离）；受击延伸框也跟着大小走', () => {
    const boxAt = (b: FighterBuild) => {
      const s = fight(b, STD, 400);
      step(s, [IN.HP, 0]);
      for (let t = 0; t < 30; t++) {
        const hit = activeHitboxes(s.fighters[0], b);
        if (hit.length) return { hit: hit[0], hurt: hurtboxes(s.fighters[0], b) };
        step(s, [0, 0]);
      }
      throw new Error('没出判定');
    };
    const std = boxAt(STD);
    const big = boxAt(BIG);
    expect(big.hit).toEqual(scaleBox(std.hit, 125));
    expect(big.hit.x + big.hit.w).toBeGreaterThan(std.hit.x + std.hit.w);
    expect(boxAt(FAT).hit).toEqual(std.hit);
    const m = MOVES[STD.normals.stand.HP];
    if (m.hurtExtend) expect(big.hurt[big.hurt.length - 1]).toEqual(scaleBox(m.hurtExtend, 125));
  });

  it('大个子打得更远，小个子够不着；靶子胖更容易打中，瘦的更难', () => {
    const std = maxGap(STD, STD, IN.HP);
    expect(std).toBeGreaterThan(0);
    expect(maxGap(BIG, STD, IN.HP)).toBeGreaterThan(std + 8);
    expect(maxGap(SMALL, STD, IN.HP)).toBeLessThan(std - 8);
    expect(maxGap(STD, FAT, IN.HP)).toBeGreaterThan(std);
    expect(maxGap(STD, THIN, IN.HP)).toBeLessThan(std);
    // 出招方的胖瘦不改攻击距离
    expect(maxGap(FAT, STD, IN.HP)).toBe(std);
  });

  it('推挤盒各按自己的体格：两人最近只能靠到半宽之和', () => {
    for (const [a, b] of [[FAT, FAT], [BIG, SMALL], [THIN, STD]] as const) {
      const s = fight(a, b, 10);
      for (let t = 0; t < 5; t++) step(s, [0, 0]);
      expect(Math.abs(s.fighters[1].x - s.fighters[0].x)).toBe((a.pushHalf + b.pushHalf) * SUB);
    }
    // 版边：按自己的半宽贴墙
    const s = fight(BIG, STD, 300, 20);
    for (let t = 0; t < 3; t++) step(s, [0, 0]);
    expect(s.fighters[0].x).toBe(BIG.pushHalf * SUB);
  });

  it('投技：贴身一定抓得到（再胖也一样），距离按投方的大小算', () => {
    const range = MOVES.throw_f.grab!.range;
    expect(grabRange(range, STD, STD)).toBe(range);
    expect(grabRange(range, BIG, STD)).toBe(scalePx(range, 125));
    expect(grabRange(range, SMALL, STD)).toBeLessThan(range);
    for (const [a, b] of [[FAT, FAT], [STD, FAT], [SMALL, FAT], [BIG, BIG], [THIN, THIN]] as const) {
      expect(grabRange(range, a, b)).toBeGreaterThan(a.pushHalf + b.pushHalf);
      const s = fight(a, b, a.pushHalf + b.pushHalf);
      let grabbed = false;
      for (let t = 0; t < 12 && !grabbed; t++) {
        step(s, [t === 0 ? IN.LP | IN.LK : 0, 0]);
        grabbed = s.events.some((e) => e.kind === 'grab');
      }
      expect(grabbed, tag(a) + ' 抓 ' + tag(b)).toBe(true);
      // 抓住的那一刻两人没有叠在一起
      expect(Math.abs(s.fighters[1].x - s.fighters[0].x)).toBeGreaterThanOrEqual((a.pushHalf + b.pushHalf) * SUB);
    }
  });

  it('同样的输入、同样的体格，两次模拟结果一样', () => {
    const run = () => {
      const s = fight(build(115, 90), build(85, 120), 160);
      const seq = [IN.RIGHT, IN.RIGHT | IN.HP, 0, IN.LK, IN.DOWN | IN.LP, IN.UP, 0, IN.HK];
      for (let t = 0; t < 240; t++) step(s, [seq[(t >> 3) % seq.length], seq[((t >> 3) + 3) % seq.length]]);
      return JSON.stringify(s.fighters);
    };
    expect(run()).toBe(run());
  });
});

describe('体格的画法和电脑的距离估算', () => {
  it('胖瘦：四肢、躯干、胯跟着走，手脚和后背走一半，头不变；装备和身体同一个倍率', () => {
    const fat = bodyById('standard:100:130').shape;
    expect(girthOf('thigh_R', fat)).toBe(1.3);
    expect(girthOf('torso', fat)).toBe(1.3);
    expect(girthOf('hand_L', fat)).toBeCloseTo(1.15);
    expect(girthOf('head', fat)).toBe(1);
    expect(girthOf('torso', BODIES[0].shape)).toBe(1);
    expect(gearFit('forearm_R', fat)).toMatchObject({ along: 1, across: 1.3 });
    expect(gearFit('pelvis', fat)).toEqual({ along: 1.3, across: 1 });
    // 标准体型的躯干不收腰；女性体型在收腰的基础上再乘胖瘦
    expect(gearFit('torso', fat)).toMatchObject({ across: 1.3, waist: false });
    expect(gearFit('torso', bodyById('lithe:100:120').shape)).toMatchObject({ waist: true, girth: 1.2 });
    expect(gearFit('head', fat)).toEqual({ along: 1, across: 1 });
  });

  it('电脑按体格折算距离：自己个子大、对手胖，都等于离得更近', () => {
    expect(effGap(137.5, STD, STD)).toBe(137.5);
    expect(effGap(150, BIG, STD)).toBe(120);
    expect(effGap(150, SMALL, STD)).toBeGreaterThan(150);
    expect(effGap(150, STD, FAT)).toBe(150 - (FAT.pushHalf - CHAR.pushHalfWidth));
  });
});
