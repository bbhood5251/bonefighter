import { describe, expect, it } from 'vitest';
import { getAllItems, itemsBuild } from '../src/equipment/registry';
import { GEAR_SLOTS } from '../src/logic/gear';
import { AUTO, AUTO_SKILLS, createGame, radarBroken, radarPeriod, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

const byId = (id: string) => getAllItems().find((e) => e.id === id)!;
const build = (...ids: string[]) => itemsBuild(ids.map(byId), []);
const HEAD = GEAR_SLOTS.indexOf('head');

/** 开一局，跳过开场，直接进对打 */
function game(p1: ReturnType<typeof build>, p2 = build()): GameState {
  const s = createGame([p1, p2]);
  for (let n = 0; n < 600 && s.phase !== 'fight'; n++) step(s, [0, 0]);
  return s;
}

function run(s: GameState, frames: number, each?: () => void): void {
  for (let n = 0; n < frames; n++) {
    step(s, [0, 0]);
    each?.();
  }
}

/** 第几个自动技能（Fighter.auto 的下标） */
const at = (id: (typeof AUTO_SKILLS)[number]) => AUTO_SKILLS.indexOf(id);

describe('周期类自动技能', () => {
  it('解锁：回血看耐力，飞弹看手臂的炮，护盾 / 修复看科技，雷达增幅看头上的科技装备', () => {
    const iron = build('chest_iron', 'helm_iron', 'greaves_iron', 'shield_back');
    expect(iron.passives).toContain('auto_heal');
    expect(iron.passives).not.toContain('regen');
    expect(iron.passives).not.toContain('auto_shield');

    const pa = build('pa_helm', 'pa_chest', 'pa_pauldron');
    expect(pa.passives).toEqual(expect.arrayContaining(['auto_missile', 'auto_shield', 'auto_repair']));
    expect(build('pa_helm', 'pa_chest').passives).not.toContain('auto_missile');
    expect(build('pa_helm', 'pa_chest').passives).not.toContain('auto_shield');

    expect(build('tac_visor').passives).toContain('radar_boost');
    expect(build('helm_iron').passives).not.toContain('radar_boost');
  });

  it('雷达周期：默认 20 秒，科技和雷达增幅缩短，最短 8 秒；头坏了 / 没戴头固定 60 秒', () => {
    expect(radarPeriod(game(build('helm_iron')), 0)).toBe(AUTO.base);
    // 动力甲头盔 + 胸甲 + 肩甲：科技 4 → 少 2 秒
    const pa = game(build('pa_helm', 'pa_chest', 'pa_pauldron'));
    expect(pa.builds[0].stats.tech).toBe(4);
    expect(radarPeriod(pa, 0)).toBe(AUTO.base - 4 * AUTO.perTech);
    // 战术目镜：雷达增幅 -4 秒
    expect(radarPeriod(game(build('tac_visor')), 0)).toBe(AUTO.base - AUTO.boost);
    // 没戴头：没有雷达
    const bare = game(build('pa_chest', 'pa_pauldron', 'pa_jumppack'));
    expect(radarBroken(bare, 0)).toBe(true);
    expect(radarPeriod(bare, 0)).toBe(AUTO.broken);
    // 头被打坏
    pa.gear[0][HEAD] = 0;
    expect(radarPeriod(pa, 0)).toBe(AUTO.broken);
    // 科技堆得再高也不低于下限
    const all = game(build('tac_visor', 'pa_chest', 'pa_pauldron', 'pa_gauntlet', 'pa_jetgreaves', 'pa_boots', 'pa_jumppack'));
    all.builds[0].stats.tech = 40;
    expect(radarPeriod(all, 0)).toBe(AUTO.min);
  });

  it('自动飞弹：一个周期放一枚，不用按键，打中对手', () => {
    const s = game(build('pa_helm', 'pa_chest', 'pa_pauldron'));
    const period = radarPeriod(s, 0);
    run(s, period - 2);
    expect(s.projectiles.length).toBe(0);
    let shot = false;
    let hit = false;
    run(s, 120, () => {
      if (s.projectiles.some((p) => p.owner === 0 && p.moveId === AUTO.missile)) shot = true;
      if (s.events.some((e) => e.kind === 'hit' && e.move === AUTO.missile)) hit = true;
    });
    expect(shot).toBe(true);
    expect(hit).toBe(true);
    expect(s.fighters[0].state).toBe('idle');
    expect(s.fighters[1].hp).toBeLessThan(s.builds[1].maxHp);
  });

  it('自动飞弹：倒地时不放，起来了马上放', () => {
    const s = game(build('pa_helm', 'pa_chest', 'pa_pauldron'));
    const f = s.fighters[0];
    f.auto = AUTO_SKILLS.map(() => 0);
    f.auto[at('auto_missile')] = radarPeriod(s, 0) - 1;
    f.state = 'knockdown';
    f.stun = 30;
    step(s, [0, 0]);
    expect(s.projectiles.length).toBe(0);
    let shot = false;
    run(s, 120, () => {
      if (s.projectiles.some((p) => p.moveId === AUTO.missile)) shot = true;
    });
    expect(shot).toBe(true);
  });

  it('自动护盾：到点套上，持续 3 秒', () => {
    const s = game(build('pa_helm', 'pa_chest', 'pa_pauldron'));
    const period = radarPeriod(s, 0);
    run(s, period + AUTO.stagger * at('auto_shield') - 1);
    expect(s.fighters[0].shield ?? 0).toBe(0);
    step(s, [0, 0]);
    expect(s.fighters[0].shield).toBe(AUTO.shieldLife);
    expect(s.events.some((e) => e.kind === 'auto' && e.slot === 'auto_shield')).toBe(true);
    run(s, AUTO.shieldLife);
    expect(s.fighters[0].shield).toBe(0);
  });

  it('自动回血：一次 70 点，满血时留着，掉血了马上回', () => {
    const s = game(build('chest_iron', 'helm_iron', 'greaves_iron', 'shield_back'));
    const f = s.fighters[0];
    const max = s.builds[0].maxHp;
    const period = radarPeriod(s, 0);
    run(s, period + 400);
    expect(f.hp).toBe(max);
    f.hp = max - 300;
    step(s, [0, 0]);
    expect(f.hp).toBe(max - 300 + AUTO.heal);
    // 下一次要再等一个周期
    run(s, period - 1);
    expect(f.hp).toBe(max - 300 + AUTO.heal);
    step(s, [0, 0]);
    expect(f.hp).toBe(max - 300 + AUTO.heal * 2);
  });

  it('自动修复：把打坏的头修回来，雷达周期恢复', () => {
    const s = game(build('pa_helm', 'pa_chest', 'pa_pauldron'));
    const normal = radarPeriod(s, 0);
    s.gear[0][HEAD] = 0;
    expect(radarPeriod(s, 0)).toBe(AUTO.broken);
    let repaired = false;
    run(s, AUTO.broken + AUTO.stagger * 3, () => {
      if (s.events.some((e) => e.kind === 'repair' && e.attacker === 0)) repaired = true;
    });
    expect(repaired).toBe(true);
    expect(s.gear[0][HEAD]).toBeGreaterThan(0);
    expect(radarPeriod(s, 0)).toBe(normal);
  });

  it('头坏了：一个普通周期过去什么都不放', () => {
    const s = game(build('pa_helm', 'pa_chest', 'pa_pauldron'));
    s.gear[0][HEAD] = 0;
    let fired = false;
    run(s, AUTO.base + 300, () => {
      if (s.events.some((e) => e.kind === 'auto' || e.kind === 'repair') || s.projectiles.length) fired = true;
    });
    expect(fired).toBe(false);
  });

  it('没有自动技能的角色不带计时', () => {
    const s = game(build('hood_ninja'));
    run(s, 100);
    expect(s.fighters[0].auto).toBeUndefined();
  });
});
