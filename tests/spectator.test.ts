import { describe, expect, it } from 'vitest';
import { SPECTATOR, Spectator } from '../src/ai/spectator';
import { KITS } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import { moveOf } from '../src/logic/build';
import { GEAR_SLOTS } from '../src/logic/gear';
import { IN } from '../src/logic/input';
import { AUTO, createGame, radarPeriod, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import { sanitizeWatch } from '../src/ui/watchPanel';

const kit = (id: string) => loadoutBuild(KITS.find((k) => k.id === id)!.loadout);
const HEAD = GEAR_SLOTS.indexOf('head');

/** 开一局（两边都站着不动的「电脑」），跳过开场 */
function game(): { s: GameState; sp: Spectator; tick: (raw?: [number, number]) => void; run: (n: number) => void } {
  const s = createGame([kit('power'), kit('bulwark')]);
  s.fighters[1].x += 400 * 100;
  for (let n = 0; n < 600 && s.phase !== 'fight'; n++) step(s, [0, 0]);
  const sp = new Spectator();
  const tick = (raw: [number, number] = [0, 0]) => step(s, sp.apply(s, raw, [0, 0]));
  return { s, sp, tick, run: (n) => { for (let k = 0; k < n; k++) tick(); } };
}

/** 按一下槽 0 的键（轻拳），再跑 n 帧，返回期间有没有一键使出槽 0 的招 */
function press(g: ReturnType<typeof game>, bit: number, n: number, side: 0 | 1 = 0): boolean {
  const id = g.s.builds[side].quick[([IN.LP, IN.HP, IN.LK, IN.HK] as number[]).indexOf(bit)];
  let used = false;
  const raw: [number, number] = side === 0 ? [bit, 0] : [0, bit];
  for (let k = 0; k < n; k++) {
    g.tick(k === 0 ? raw : [0, 0]);
    const m = g.s.fighters[side].move;
    if (m?.quick && m.id === id) used = true;
  }
  return used;
}

describe('观战者技能', () => {
  it('按键让角色一键使出技能槽里的招，伤害照样是一键的', () => {
    const g = game();
    expect(g.s.builds[0].quick[0]).toBeTruthy();
    expect(press(g, IN.LP, 10)).toBe(true);
    expect(g.s.fighters[0].move?.quick).toBe(true);
  });

  it('用过要等一个雷达周期才能再用；开局后面的槽依次晚 1 秒', () => {
    const g = game();
    const period = radarPeriod(g.s, 0);
    // 槽 1 开局要等 1 秒
    expect(g.sp.view(g.s, 0).slots[1].ready).toBe(false);
    expect(press(g, IN.LP, 60)).toBe(true);
    expect(g.sp.view(g.s, 0).slots[0].ready).toBe(false);
    g.run(120);
    expect(g.s.fighters[0].move).toBeNull();
    expect(press(g, IN.LP, 30)).toBe(false);
    g.run(period - 180);
    expect(g.sp.view(g.s, 0).slots[0].ready).toBe(true);
    expect(press(g, IN.LP, 10)).toBe(true);
  });

  it('头被打坏：冷却拉长到 60 秒', () => {
    const g = game();
    const period = radarPeriod(g.s, 0);
    expect(press(g, IN.LP, 60)).toBe(true);
    g.s.gear[0][HEAD] = 0;
    // 自动修复会把头修回来，这里每帧按住它是坏的
    const broken = (n: number) => {
      for (let k = 0; k < n; k++) {
        g.s.gear[0][HEAD] = 0;
        g.tick();
      }
    };
    broken(period);
    expect(g.sp.view(g.s, 0).slots[0].ready).toBe(false);
    expect(g.sp.view(g.s, 0).broken).toBe(true);
    broken(AUTO.broken - period);
    expect(g.sp.view(g.s, 0).slots[0].ready).toBe(true);
  });

  it('倒地时先留着，起来了马上放；留太久作废、不扣冷却', () => {
    const g = game();
    const f = g.s.fighters[0];
    f.state = 'knockdown';
    f.stun = 40;
    expect(press(g, IN.LP, 20)).toBe(false);
    expect(g.sp.view(g.s, 0).slots[0].pending).toBe(true);
    let used = false;
    for (let k = 0; k < 100 && !used; k++) {
      g.tick();
      used = !!f.move?.quick;
    }
    expect(used).toBe(true);

    const h = game();
    const d = h.s.fighters[0];
    for (let k = 0; k <= SPECTATOR.hold + 5; k++) {
      d.state = 'knockdown';
      d.stun = 40;
      h.tick(k === 0 ? [IN.LP, 0] : [0, 0]);
    }
    const v = h.sp.view(h.s, 0).slots[0];
    expect(v.pending).toBe(false);
    expect(v.ready).toBe(true);
  });

  it('能量不够的超必杀放不出来，也不扣冷却', () => {
    const g = game();
    const b = g.s.builds[0];
    const k = b.quick.findIndex((id) => id && moveOf(b, id).super);
    if (k < 0) return;
    g.run(SPECTATOR.stagger * 3 + 1);
    g.s.fighters[0].meter = 0;
    const v = g.sp.view(g.s, 0).slots[k];
    expect(v.ready).toBe(true);
    expect(v.usable).toBe(false);
    expect(press(g, [IN.LP, IN.HP, IN.LK, IN.HK][k], SPECTATOR.hold + 10)).toBe(false);
    expect(g.sp.view(g.s, 0).slots[k].ready).toBe(true);
  });

  it('两组键各管一边', () => {
    const g = game();
    expect(press(g, IN.LP, 10, 1)).toBe(true);
    expect(g.s.fighters[0].move).toBeNull();
  });

  it('短按也算：画面帧记下的按键留到下一个模拟帧', () => {
    const g = game();
    g.sp.note([IN.LP, 0]);
    g.sp.note([0, 0]);
    g.tick();
    g.tick();
    g.tick();
    expect(g.s.fighters[0].move?.quick).toBe(true);
  });

  it('换回合冷却重新算', () => {
    const g = game();
    expect(press(g, IN.LP, 60)).toBe(true);
    g.s.round++;
    expect(g.sp.view(g.s, 0).slots[0].ready).toBe(true);
  });
});

describe('观战设置', () => {
  it('种子和观战者技能开关：老存档没有这几项时用默认值', () => {
    expect(sanitizeWatch({ speed: 50 })).toEqual({ speed: 50, dmgPct: 100, wait: false, skills: true, seed1: '', seed2: '' });
    expect(sanitizeWatch({ skills: false, seed1: '  龙7 ', seed2: 5 })).toMatchObject({ skills: false, seed1: '龙7', seed2: '' });
    expect(sanitizeWatch({ seed1: 'x'.repeat(50) }).seed1.length).toBe(32);
  });
});
