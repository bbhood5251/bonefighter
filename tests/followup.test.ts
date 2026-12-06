import { describe, expect, it } from 'vitest';
import { sanitizeCustomMove, customRule } from '../src/data/customMoves';
import { MOVES } from '../src/data/moves';
import { getAllItems, itemsBuild, itemsStats } from '../src/equipment/registry';
import { computeBuild, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import { formatNotation } from '../src/ui/skillText';

// 衍生技：组合拳一式 → 组合拳二式 → 裂空爪。前两段跟拳击站姿走（和装备、属性无关），裂空爪另外要手上是爪 + 敏捷 22。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
/** 拳击站姿（组合拳一式、组合拳二式都是它给的）穿这几件装备 */
const build = (...ids: string[]) => itemsBuild(ids.map(item), [], undefined, 'boxing');

// 钢爪 敏+3；疾风靴 +5；羽翼 +5；忍者头巾 +4 —— 基础敏捷 10
const AGI17 = ['claws', 'hood_ninja']; // 17：组合拳一式 + 组合拳二式（站姿给的）
const AGI18 = ['claws', 'boots_wind']; // 18：一样，还不到裂空爪的门槛
const AGI23 = ['claws', 'boots_wind', 'wings']; // 23：+ 裂空爪

function fight(p1: string[] | FighterBuild, gap = 150) {
  const s = createGame([Array.isArray(p1) ? build(...p1) : p1, itemsBuild([], [])]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

/** 搓 236K，然后在 after 帧之后按 extra 里的键（每个键按 1 帧）；p2 一直输出 p2in */
function run(s: GameState, presses: [number, number][], frames: number, p2in = 0) {
  const at = new Map(presses);
  const seen: string[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [at.get(t) ?? 0, p2in]);
    const id = s.fighters[0].move?.id;
    if (id && seen[seen.length - 1] !== id) seen.push(id);
  }
  return seen;
}

const D = IN.DOWN;
const R = IN.RIGHT;
const CLAW_RUSH: [number, number][] = [
  [0, D],
  [1, D | R],
  [2, R],
  [3, R | IN.LK],
];

describe('衍生技解锁', () => {
  it('拳击站姿就有组合拳一式和组合拳二式（不看装备和敏捷）；裂空爪另外要爪 + 敏捷 22', () => {
    // 光着身子、敏捷 10 也有前两段
    expect(build().specials).toContain('sp_clawrush');
    expect(build().followUps).toEqual(['fu_claw_chase']);
    expect(build(...AGI17).specials).toContain('sp_clawrush');
    expect(build(...AGI17).followUps).toEqual(['fu_claw_chase']);
    expect(build(...AGI18).followUps).toEqual(['fu_claw_chase']);
    expect(build(...AGI23).followUps).toEqual(['fu_claw_chase', 'fu_claw_rend']);
  });

  it('别的站姿、不传站姿：爪和敏捷再够也没有组合拳一式和组合拳二式', () => {
    for (const stance of [undefined, 'karate', 'ninja']) {
      const b = itemsBuild(AGI23.map(item), [], undefined, stance);
      expect(b.specials, String(stance)).not.toContain('sp_clawrush');
      expect(b.followUps, String(stance)).not.toContain('fu_claw_chase');
    }
  });

  it('衍生技不会出现在必杀技/特殊技里，平时用不出来', () => {
    const b = build(...AGI23);
    expect(b.specials).not.toContain('fu_claw_chase');
    expect(b.commands).not.toContain('fu_claw_chase');
    const s = fight(AGI23, 400);
    // 站着按脚、按拳：只出普通技（拳击站姿的站轻脚是前蹬）
    expect(run(s, [[0, IN.LK]], 20)).toEqual(['s_lk_boxing']);
  });

  it('出招表记法', () => {
    expect(formatNotation('组合拳一式命中后 K')).toBe('组合拳一式命中后 + 脚');
  });
});

describe('衍生技连段', () => {
  /** 组合拳一式打中后，每段打中再按下一段的键 */
  function chain(p1: string[] | FighterBuild) {
    const s = fight(p1);
    const presses: [number, number][] = [...CLAW_RUSH];
    const seen: string[] = [];
    let t = 0;
    let pending = [IN.LK, IN.LP];
    for (; t < 160; t++) {
      const f = s.fighters[0];
      // 当前这段打中了就按下一段的键（等一帧，模拟反应）
      let input = presses.find((p) => p[0] === t)?.[1] ?? 0;
      if (f.move?.hit && pending.length && t % 2 === 0) input = pending.shift()!;
      step(s, [input, 0]);
      const id = s.fighters[0].move?.id;
      if (id && seen[seen.length - 1] !== id) seen.push(id);
    }
    return { s, seen };
  }

  it('敏捷 18（不到裂空爪的门槛）：组合拳一式 → 组合拳二式', () => {
    const { seen } = chain(AGI18);
    expect(seen).toEqual(['sp_clawrush', 'fu_claw_chase']);
  });

  it('组合拳二式打中直接击倒（不用接到第三段）', () => {
    const s = fight(AGI18);
    const pending = [IN.LK];
    let downed = false;
    for (let t = 0; t < 160; t++) {
      const f = s.fighters[0];
      let input = CLAW_RUSH.find((p) => p[0] === t)?.[1] ?? 0;
      if (f.move?.hit && pending.length && t % 2 === 0) input = pending.shift()!;
      step(s, [input, 0]);
      if (s.fighters[0].move?.id === 'fu_claw_chase' && s.fighters[1].state === 'knockdown') downed = true;
      if (s.fighters[1].state === 'knockdown') downed = downed || s.fighters[0].move?.id !== 'sp_clawrush';
    }
    expect(MOVES.fu_claw_chase.knockdown).toBe(true);
    expect(downed).toBe(true);
  });

  it('敏捷 23：三段连到底，最后一下击飞', () => {
    const { s, seen } = chain(AGI23);
    expect(seen).toEqual(['sp_clawrush', 'fu_claw_chase', 'fu_claw_rend']);
    // 三段都算进同一套连击
    expect(s.fighters[1].hp).toBeLessThan(s.builds[1].maxHp - 150);
  });

  it('没解锁衍生技时按了也没有衍生', () => {
    // 组合拳一式和组合拳二式现在是站姿一起给的，凑不出「只有组合拳一式」的配装，直接造一个只会组合拳一式的
    const { seen } = chain(computeBuild(itemsStats(AGI17.map(item)), { moves: ['sp_clawrush'], passives: [], normals: {}, mods: [] }));
    expect(seen).toEqual(['sp_clawrush']);
  });

  it('组合拳一式被防住时接不了（衍生技要求打中）', () => {
    const s = fight(AGI23);
    // P2 一直按后 = 站防
    const seen = run(s, [...CLAW_RUSH, [16, IN.LK], [18, IN.LK], [20, IN.LK]], 60, IN.RIGHT);
    expect(seen).toEqual(['sp_clawrush']);
  });
});

describe('帧优势', () => {
  /** 打中后，攻击方比受击方早多少帧能动（正数 = 有利） */
  function advantage(p1: string[], chainKeys: number[]) {
    const s = fight(p1);
    const pending = [...chainKeys];
    let aFree = -1;
    let dFree = -1;
    let hitSeen = false;
    for (let t = 0; t < 200 && (aFree < 0 || dFree < 0); t++) {
      const f = s.fighters[0];
      let input = CLAW_RUSH.find((p) => p[0] === t)?.[1] ?? 0;
      if (f.move?.hit && pending.length && t % 2 === 0) input = pending.shift()!;
      step(s, [input, 0]);
      if (s.fighters[1].state === 'hitstun') hitSeen = true;
      if (hitSeen && aFree < 0 && s.fighters[0].state === 'idle' && !pending.length) aFree = t;
      if (hitSeen && dFree < 0 && s.fighters[1].state === 'idle') dFree = t;
    }
    return dFree - aFree;
  }

  it('组合拳一式单发打中是不利的（会被反击），接上组合拳二式把人打倒后是有利的', () => {
    expect(advantage(AGI17, [])).toBeLessThan(0);
    expect(advantage(AGI18, [IN.LK])).toBeGreaterThan(0);
  });
});

describe('自定义衍生技', () => {
  it('招式编辑器做的招可以挂在内置招式后面', () => {
    const c = sanitizeCustomMove({
      id: 'cm_tail',
      move: { ...MOVES.s_hp, name: '尾段' },
      bind: { kind: 'followup', after: 'sp_clawrush', button: 'HP', on: 'contact' },
      requires: { slotTags: { hands: ['claw'] } },
    })!;
    expect(c.move.followUp).toEqual({ after: ['sp_clawrush'], button: 'HP', on: 'contact' });
    expect(c.move.motion).toBeUndefined();
    expect(customRule(c)).toMatchObject({ kind: 'move', grants: 'cm_tail' });

    // 拳击站姿才有组合拳一式可挂；站姿自带的组合拳二式排在后面
    const b = itemsBuild([item('claws'), item('hood_ninja')], [c], undefined, 'boxing');
    expect(b.followUps).toEqual(['cm_tail', 'fu_claw_chase']);
    const s = createGame([b, itemsBuild([], [])]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[0].x = 500 * SUB;
    s.fighters[1].x = 650 * SUB;
    // on: contact → 被防住也能接
    const seen = run(s, [...CLAW_RUSH, [14, IN.HP], [16, IN.HP]], 50, IN.RIGHT);
    expect(seen).toEqual(['sp_clawrush', 'cm_tail']);
  });

  it('不合法的接续目标被拒绝，退回默认出招方式', () => {
    const c = sanitizeCustomMove({ id: 'cm_bad', move: { name: 'x' }, bind: { kind: 'followup', after: '../../evil', button: 'P' } })!;
    expect(c.bind.kind).toBe('slot');
  });
});
