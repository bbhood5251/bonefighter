import { describe, expect, it } from 'vitest';
import { resolveSound } from '../src/audio/resolve';
import { KITS } from '../src/data/kits';
import { WEIGHT_LIMIT } from '../src/logic/build';
import { carryRelief, getAllItems, itemsBuild, itemsStats, loadoutBuild, loadoutItems, sanitizeItem } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';

// 钢誓动力甲：一整套重甲，背包（jet）提供二段跳。

const kit = KITS.find((k) => k.id === 'power')!;

describe('钢誓动力甲', () => {
  it('全套是重甲：体力高、力量高、敏捷略低，重量正好不超', () => {
    const b = loadoutBuild(kit.loadout);
    expect(b.stats.wgt).toBe(WEIGHT_LIMIT);
    expect(b.stats.end).toBeGreaterThanOrEqual(34);
    expect(b.stats.str).toBeGreaterThanOrEqual(20);
    expect(b.stats.agi).toBeLessThan(10);
    expect(b.maxHp).toBeGreaterThan(1200);
    expect(b.passives).toEqual(expect.arrayContaining(['jet_jump', 'armor', 'regen']));
    // 背包是喷射跳，不是羽翼的翻身二段跳
    expect(b.passives).not.toContain('double_jump');
  });

  describe('动力背包的助力：减其他装备 30% 的重量', () => {
    const byId = (id: string) => getAllItems().find((it) => it.id === id)!;
    const withBack = (ids: (string | undefined)[], back?: string) => {
      const items = ids.filter((x): x is string => !!x).map(byId).filter((it) => it.slot !== 'back');
      return back ? [...items, byId(back)] : items;
    };
    const kitIds = (id: string) => Object.values(KITS.find((k) => k.id === id)!.loadout);

    it('全套动力甲：背上背包正好 50，不背反而超重', () => {
      const ids = kitIds('power');
      expect(itemsStats(withBack(ids)).wgt).toBeGreaterThan(WEIGHT_LIMIT);
      expect(itemsStats(withBack(ids, 'pa_jumppack')).wgt).toBe(WEIGHT_LIMIT);
      expect(carryRelief(withBack(ids, 'pa_jumppack'))).toBe(13);
    });

    it('轻装背动力背包只会更重；在所有成套配装里，动力甲背它减得最多', () => {
      const gain = (id: string) => itemsStats(withBack(kitIds(id))).wgt - itemsStats(withBack(kitIds(id), 'pa_jumppack')).wgt;
      const gains = KITS.map((k) => [k.id, gain(k.id)] as const);
      const best = Math.max(...gains.map(([, g]) => g));
      expect(gain('power')).toBe(best);
      expect(gain('power')).toBeGreaterThan(0);
      expect(itemsStats([byId('boots_wind'), byId('pa_jumppack')]).wgt).toBeGreaterThan(itemsStats([byId('boots_wind')]).wgt);
    });

    it('自定义装备的助力有上限，负数丢掉', () => {
      const pack = byId('pa_jumppack');
      expect(sanitizeItem({ ...pack, carry: 999 }).carry).toBe(50);
      expect(sanitizeItem({ ...pack, carry: -5 }).carry).toBeUndefined();
    });
  });

  it('只穿动力背包也能喷射跳；空中再按上真的再跳一次，比羽翼的二段跳略高', () => {
    const pack = getAllItems().find((it) => it.id === 'pa_jumppack')!;
    const b = itemsBuild([pack], []);
    expect(b.passives).toContain('jet_jump');
    const s = createGame([b, itemsBuild([], [])]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[1].x = s.fighters[0].x + 300 * SUB;
    for (let t = 0; t < 14; t++) step(s, [t < 2 ? IN.UP : 0, 0]);
    const vyBefore = s.fighters[0].vy;
    step(s, [IN.UP, 0]);
    expect(s.fighters[0].airJumped).toBe(true);
    expect(s.fighters[0].vy).toBeGreaterThan(vyBefore);
    expect(s.fighters[0].vy).toBe(Math.trunc((b.jumpVy * 95) / 100));
  });

  describe('喷射冲刺', () => {
    const pack = () => itemsBuild([getAllItems().find((it) => it.id === 'pa_jumppack')!], []);
    const wings = () => itemsBuild([getAllItems().find((it) => it.id === 'wings')!], []);
    /** 原地起跳，第 t0 帧起在空中按 inputs（面朝右）。返回每帧的 [x, y]（像素） */
    function airborne(b: ReturnType<typeof pack>, inputs: number[], t0 = 10, frames = 40) {
      const s = createGame([b, itemsBuild([], [])]);
      s.phase = 'fight';
      s.phaseFrame = 100;
      s.fighters[1].x = s.fighters[0].x + 400 * SUB;
      const x0 = s.fighters[0].x;
      const track: [number, number][] = [];
      for (let t = 0; t < frames; t++) {
        step(s, [t < 2 ? IN.UP : (inputs[t - t0] ?? 0), 0]);
        track.push([(s.fighters[0].x - x0) / SUB, s.fighters[0].y / SUB]);
      }
      return { s, track };
    }
    const FWD2 = [IN.RIGHT, 0, IN.RIGHT];
    const BACK2 = [IN.LEFT, 0, IN.LEFT];

    it('空中前前：悬空向前平飞一段', () => {
      const { s, track } = airborne(pack(), FWD2);
      expect(s.fighters[0].jetDir).toBe(1);
      // 冲刺那几帧高度不变、x 一直往前
      const start = 13;
      const ys = track.slice(start, start + 10).map(([, y]) => y);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1);
      expect(track[start + 10][0] - track[start][0]).toBeGreaterThan(60);
    });

    it('空中后后：向后冲，比前冲短', () => {
      const fwd = airborne(pack(), FWD2);
      const back = airborne(pack(), BACK2);
      expect(back.s.fighters[0].jetDir).toBe(-1);
      const dist = (r: typeof fwd) => r.track[25][0] - r.track[12][0];
      expect(dist(back)).toBeLessThan(0);
      expect(-dist(back)).toBeLessThan(dist(fwd));
    });

    it('冲刺和向上喷射共用一次：冲过之后再按上没用', () => {
      const { s } = airborne(pack(), [...FWD2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, IN.UP]);
      expect(s.fighters[0].jetDir).toBe(1);
      expect(s.fighters[0].vy).toBeLessThan(0);
    });

    it('冲刺途中可以出空中攻击', () => {
      const { s } = airborne(pack(), [...FWD2, 0, IN.HP], 10, 16);
      expect(s.fighters[0].move?.id).toBe('j_hp');
      expect(s.fighters[0].jetDash).toBeGreaterThan(0);
    });

    it('羽翼的二段跳不会冲刺', () => {
      const { s } = airborne(wings(), FWD2);
      expect(s.fighters[0].airJumped).toBe(false);
    });
  });

  it('起跳是推进器的声音', () => {
    const items = loadoutItems(kit.loadout).map((it) => ({ slot: it.slot, tags: it.tags, name: it.name }));
    expect(resolveSound('jump', items).id).toBe('jump_jet');
  });
});
