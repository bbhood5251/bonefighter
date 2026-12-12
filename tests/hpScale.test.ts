import { describe, expect, it } from 'vitest';
import { CHAR } from '../src/data/character';
import { KITS } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, hpScalePct, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';
import { ruleHow } from '../src/ui/skillText';

// 破体（MoveData.hpScale）：法术的伤害按对手的最大血量放大，克制血厚的重甲

const R = IN.RIGHT;
const D = IN.DOWN;
const kit = (id: string) => KITS.find((k) => k.id === id)!;
const mage = () => loadoutBuild(kit('crimson').loadout);
const qcf = (btn: number) => [D, D | R, R | btn];

function fight(b0: FighterBuild, b1: FighterBuild, gap: number): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = (300 + gap) * SUB;
  return s;
}

function firstHit(s: GameState, inputs: number[], move: string, frames = 90): HitEvent | undefined {
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, 0]);
    const e = s.events.find((x) => x.kind === 'hit' && x.move === move);
    if (e) return e;
  }
  return undefined;
}

describe('破体', () => {
  it('六个火系法术带破体，拳脚不带', () => {
    for (const id of ['sp_fireball', 'sp_flamepillar', 'sp_firemine', 'sp_flamegrab', 'su_flare', 'sp_flamebullet']) {
      expect(MOVES[id].hpScale, id).toBe(true);
      expect(MOVES[id].magic, id).toBe(true);
    }
    expect(MOVES.s_hp.hpScale).toBeUndefined();
    expect(MOVES.sp_mawashi.hpScale).toBeUndefined();
  });

  it('倍率 = 对手最大血量 / 1000，只放大不缩小', () => {
    expect(hpScalePct(140, CHAR.maxHp)).toBe(140);
    expect(hpScalePct(140, 1340)).toBe(187);
    expect(hpScalePct(140, 700)).toBe(140);
  });

  it('波动打盾卫（血厚）伤害按血量放大：× 1340/1000，再吃盾卫自己的九折减伤', () => {
    const bulwark = loadoutBuild(kit('bulwark').loadout);
    const plain = itemsBuild([], []);
    expect(bulwark.maxHp).toBe(1340);
    expect(bulwark.passives).toContain('shield_guard');
    const a = firstHit(fight(mage(), plain, 250), qcf(IN.HP), 'sp_fireball')!;
    const b = firstHit(fight(mage(), bulwark, 250), qcf(IN.HP), 'sp_fireball')!;
    expect(b.damage / ((a.damage * 9) / 10)).toBeCloseTo(1.34, 1);
  });

  it('拳脚不受影响：重拳打盾卫只吃盾卫自己的九折减伤', () => {
    const bulwark = loadoutBuild(kit('bulwark').loadout);
    const plain = itemsBuild([], []);
    const a = firstHit(fight(mage(), plain, 60), [IN.HP], 's_hp', 30)!;
    const b = firstHit(fight(mage(), bulwark, 60), [IN.HP], 's_hp', 30)!;
    expect(b.damage).toBe(Math.trunc((a.damage * 9) / 10));
  });

  it('出招表标「破体」', () => {
    const rule = SKILL_RULES.find((r) => r.grants === 'su_flare')!;
    expect(ruleHow(rule)).toContain('破体');
    expect(ruleHow(SKILL_RULES.find((r) => r.grants === 'sp_suplex')!)).not.toContain('破体');
  });
});
