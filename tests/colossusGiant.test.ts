import { describe, expect, it } from 'vitest';
import { FRAME_RANGE, bodyById, bodySpec, playerBody } from '../src/data/bodies';
import { BOSS_KITS, kitLook } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { createGame, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

// 巨像放大 + 每招长霸体前摇高伤害 + 四个新的周期组件（火箭飞拳、磁力牵引、浮游炮、电磁脉冲）

const kit = BOSS_KITS.find((k) => k.id === 'colossus')!;
const look = kitLook(kit);
const mech = () => loadoutBuild(kit.loadout, undefined, look.stance, look.body);
const dummy = () => itemsBuild([], []);
/** 换掉一个部位的装备 */
const swap = (from: string, to: string) => loadoutBuild(Object.fromEntries(Object.entries(kit.loadout).map(([k, id]) => [k, id === from ? to : id])) as typeof kit.loadout, undefined, look.stance, look.body);

function game(p1 = mech(), p2 = dummy()): GameState {
  const s = createGame([p1, p2]);
  for (let n = 0; n < 600 && s.phase !== 'fight'; n++) step(s, [0, 0]);
  return s;
}
/** 只留这一招的周期，不带装备耐久 */
function only(id: string, b = mech()) {
  return { ...b, gear: undefined, moves: b.moves.filter((m) => !MOVES[m]?.cycle || m === id) };
}
function until(s: GameState, id: string, max: number): number {
  for (let n = 1; n <= max; n++) {
    step(s, [0, 0]);
    if (s.fighters[0].move?.id === id) return n;
  }
  return -1;
}

describe('BOSS 体格', () => {
  it('巨像高 170%，超出玩家能调的上限；属性只按玩家上限算', () => {
    const b = bodyById(look.body);
    expect(b.size).toBe(170);
    expect(b.size).toBeGreaterThan(FRAME_RANGE.size[1]);
    expect(mech().sizePct).toBe(170);
    expect(b.stats).toEqual(bodyById(bodySpec('standard', FRAME_RANGE.size[1], b.girth)).stats);
  });

  it('玩家的体型规格去掉 BOSS 标记、夹回玩家的范围；不带标记的大体格本来就被夹住', () => {
    expect(playerBody('standard:170:110:boss')).toBe('standard:125:110');
    expect(bodyById('standard:170:110').size).toBe(125);
    expect(bodySpec('standard', 200, 100)).toBe('standard:125:100');
    expect(bodySpec('standard', 120, 100, true)).toBe('standard:120:100');
    expect(playerBody('lithe')).toBe('lithe');
  });

  it('放大以后拳脚照样打得到普通体格的人：站着、蹲着（下段的踩地震除外的三招）都中', () => {
    for (const id of ['mk_s_lp', 'mk_s_hp', 'mk_s_lk', 'mk_s_hk', 'mk_repel', 'mk_jet']) {
      const hb = MOVES[id].hitboxes[0];
      // 判定框按 170% 放大后的高度范围，要盖到站着的人的身体（0~118）
      expect((hb.y * 170) / 100, id).toBeLessThan(100);
      expect(((hb.y + hb.h) * 170) / 100, id).toBeGreaterThan(30);
    }
    // 高位肩炮：打得到站着的头胸（118 上下），蹲着（104 以下）躲得开
    const hi = MOVES.mk_laser_hi.hitboxes[0];
    expect((hi.y * 170) / 100).toBeGreaterThan(104);
    expect((hi.y * 170) / 100).toBeLessThan(150);
  });
});

describe('长霸体前摇、高伤害', () => {
  it('四个普通技、防反、喷气冲拳、投：出手都不少于 24 帧，伤害都不低于 110', () => {
    const b = mech();
    const ids = [...Object.values(b.normals.stand), 'mk_repel', 'mk_jet', 'throw_f', 'throw_b'];
    for (const id of ids) {
      const m = b.moveData[id] ?? MOVES[id];
      expect(m.startup, id).toBeGreaterThanOrEqual(24);
      expect(m.damage, id).toBeGreaterThanOrEqual(110);
    }
    expect(MOVES.mk_repel.invuln).toBeUndefined();
    expect((b.moveData.throw_f ?? MOVES.throw_f).startup).toBe(30);
    expect((b.moveData.throw_f ?? MOVES.throw_f).damage).toBe(200);
  });

  it('蓄力时挨打不被打断：铁拳照样打出来', () => {
    const s = game({ ...mech(), gear: undefined, moves: mech().moves.filter((m) => !MOVES[m]?.cycle) });
    s.fighters[1].x = s.fighters[0].x + 110 * SUB;
    step(s, [1 << 5, 0]);
    const id = s.fighters[0].move?.id;
    let hit = false;
    for (let n = 0; n < 100; n++) {
      // 对手先出三下轻拳打它（每下的顿帧会把它的出手往后拖一点），然后站着不动
      step(s, [0, n < 30 && n % 14 === 0 ? 1 << 4 : 0]);
      hit ||= s.events.some((e) => e.kind === 'hit' && e.attacker === 0);
      if (n < 30) expect(s.fighters[0].move?.id).toBe(id);
    }
    expect(hit).toBe(true);
  });
});

describe('新的周期组件', () => {
  it('默认的巨像多了火箭飞拳（手）和磁力牵引（脚）；没有浮游炮和电磁脉冲', () => {
    const b = mech();
    expect(b.moves).toEqual(expect.arrayContaining(['mk_rocket', 'mk_magnet', 'mk_missiles', 'mk_shield']));
    expect(b.moves).not.toContain('mk_drone');
    expect(b.moves).not.toContain('mk_emp');
  });

  it('替换件：浮游炮舱换掉导弹，脉冲核心换掉护盾', () => {
    const a = swap('mk_back', 'mk_drone_bay');
    expect(a.moves).toContain('mk_drone');
    expect(a.moves).not.toContain('mk_missiles');
    const c = swap('mk_chest', 'mk_core_emp');
    expect(c.moves).toContain('mk_emp');
    expect(c.moves).not.toContain('mk_shield');
    // 还是满套：气场、霸体、防反都在
    for (const b of [a, c]) {
      expect(b.passives).toEqual(expect.arrayContaining(['boss_aura', 'mech_armor']));
      expect(b.guards).toContain('mk_repel');
    }
  });

  it('火箭飞拳：飞出去打一下，调头飞回来再打一下，回到身边就收回去', () => {
    const s = game(only('mk_rocket'));
    s.fighters[1].x = s.fighters[0].x + 260 * SUB;
    expect(until(s, 'mk_rocket', MOVES.mk_rocket.cycle!.first! + 5)).toBeGreaterThan(0);
    let hits = 0;
    let turned = false;
    let gone = false;
    const hp = s.fighters[1].hp;
    for (let n = 0; n < 200; n++) {
      step(s, [0, 0]);
      hits += s.events.filter((e) => e.kind === 'hit' && e.attacker === 0).length;
      const p = s.projectiles.find((x) => x.moveId === 'mk_rocket');
      turned ||= !!p?.ret;
      if (turned && !p) gone = true;
      // 挨了第一下以后站回原地等它回来
      if (hits === 1 && s.fighters[1].state === 'idle') s.fighters[1].x = s.fighters[0].x + 260 * SUB;
    }
    expect(turned).toBe(true);
    expect(gone).toBe(true);
    expect(hits).toBe(2);
    expect(hp - s.fighters[1].hp).toBeGreaterThan(MOVES.mk_rocket.damage);
  });

  it('磁力牵引：2 秒内把站着不动的对手拉近，贴到身边就不拉了', () => {
    const s = game(only('mk_magnet'));
    s.fighters[1].x = s.fighters[0].x + 500 * SUB;
    expect(until(s, 'mk_magnet', MOVES.mk_magnet.cycle!.first! + 5)).toBeGreaterThan(0);
    const gap0 = s.fighters[1].x - s.fighters[0].x;
    for (let n = 0; n < 60; n++) step(s, [0, 0]);
    expect(s.fighters[0].magnet).toBeGreaterThan(0);
    for (let n = 0; n < 120; n++) step(s, [0, 0]);
    const gap1 = s.fighters[1].x - s.fighters[0].x;
    expect(gap0 - gap1).toBeGreaterThan(200 * SUB);
    expect(s.fighters[0].magnet ?? 0).toBe(0);
    // 贴着的时候不会被拉进身体里
    s.fighters[0].magnet = 60;
    s.fighters[0].magnetVx = 240;
    s.fighters[1].x = s.fighters[0].x + (s.builds[0].pushHalf + s.builds[1].pushHalf + 4) * SUB;
    const x = s.fighters[1].x;
    for (let n = 0; n < 30; n++) step(s, [0, 0]);
    expect(s.fighters[1].x).toBeGreaterThanOrEqual(x);
  });

  it('浮游炮：悬停着朝对手点射 4 发，站着不动会被打中', () => {
    const s = game(only('mk_drone', swap('mk_back', 'mk_drone_bay')));
    s.fighters[1].x = s.fighters[0].x + 400 * SUB;
    expect(until(s, 'mk_drone', MOVES.mk_drone.cycle!.first! + 5)).toBeGreaterThan(0);
    let shots = 0;
    let hits = 0;
    let seen = 0;
    for (let n = 0; n < 420; n++) {
      const before = s.projectiles.filter((p) => p.moveId === 'fx_drone_shot').length;
      step(s, [0, 0]);
      const after = s.projectiles.filter((p) => p.moveId === 'fx_drone_shot').length;
      const h = s.events.filter((e) => e.kind === 'hit' && e.attacker === 0).length;
      hits += h;
      shots += Math.max(0, after - before);
      if (s.projectiles.some((p) => p.moveId === 'mk_drone')) seen++;
    }
    expect(seen).toBeGreaterThan(250);
    expect(shots).toBe(MOVES.mk_drone.projectile!.drone!.shots);
    expect(hits).toBeGreaterThanOrEqual(2);
    expect(s.projectiles.some((p) => p.moveId === 'mk_drone')).toBe(false);
  });

  it('电磁脉冲：贴身（前后都算）被轰飞，站在圈外没事', () => {
    for (const [dx, expectHit] of [[100, true], [-100, true], [330, false]] as const) {
      const s = game(only('mk_emp', swap('mk_chest', 'mk_core_emp')));
      s.fighters[0].x = 0;
      s.fighters[1].x = dx * SUB;
      let hit = false;
      for (let n = 0; n < MOVES.mk_emp.cycle!.first! + 120; n++) {
        step(s, [0, 0]);
        // 开打前别让它自己走过来：固定两人的位置
        if (!s.fighters[0].move) s.fighters[1].x = s.fighters[0].x + dx * SUB;
        hit ||= s.events.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'mk_emp');
      }
      expect(hit, String(dx)).toBe(expectHit);
    }
  });
});
