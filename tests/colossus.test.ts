import { describe, expect, it } from 'vitest';
import { BOSS_KITS, kitLook } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { moveOf } from '../src/logic/build';
import { brokenBuild } from '../src/logic/gear';
import { IN } from '../src/logic/input';
import { ARMOR_BREAK_DMG, ARMOR_BREAK_STUN, createGame, cyclePeriod, mechArmor, step, unthrowable, venting } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import { SUB } from '../src/logic/fixed';

// 巨型机甲 BOSS「巨像 MK-Ⅸ」：机甲站姿 + 7 件巨像装备。
// 重型机体跳不起来、带 BOSS 气场时抓不动；身上每个部位绑着一个周期招式（到点自己出），部位打坏那一招就没了；
// 肩炮打完散热，挨打加伤、能被投

const kit = BOSS_KITS.find((k) => k.id === 'colossus')!;
const look = kitLook(kit);
const mech = () => loadoutBuild(kit.loadout, undefined, look.stance, look.body);
const dummy = () => itemsBuild([], []);
const CYCLES = ['mk_flame', 'mk_jet', 'mk_missiles', 'mk_shield', 'mk_laser_hi', 'mk_overdrive'];

function game(p1 = mech(), p2 = dummy()): GameState {
  const s = createGame([p1, p2]);
  for (let n = 0; n < 600 && s.phase !== 'fight'; n++) step(s, [0, 0]);
  return s;
}
/** 只留下这一招的周期（别的周期招式拿掉），好单独测。不带装备耐久：开局不会按装备重算构成，也打不坏 */
function only(id: string) {
  const b = mech();
  return { ...b, gear: undefined, moves: b.moves.filter((m) => !MOVES[m]?.cycle || m === id) };
}
/** 跑到 p1 出这一招为止，返回用了几帧（-1 = 没出） */
function until(s: GameState, id: string, max: number, inputs: [number, number] = [0, 0]): number {
  // 还在出上一次的这一招：先等它出完
  let n = 0;
  while (s.fighters[0].move?.id === id && n < max) {
    step(s, inputs);
    n++;
  }
  for (n++; n <= max; n++) {
    step(s, inputs);
    if (s.fighters[0].move?.id === id) return n;
  }
  return -1;
}

describe('巨像 MK-Ⅸ：构成', () => {
  it('机甲站姿 + 7 件 BOSS 装备：宗师气场、重型机体、四个普通技、六个周期招式；蹲着没有别的招', () => {
    expect(look.stance).toBe('mech');
    const b = mech();
    expect(b.passives).toEqual(expect.arrayContaining(['boss_aura', 'heavy_frame', 'mech_armor']));
    expect(b.guards).toContain('mk_repel');
    expect(b.normals.stand).toMatchObject({ LP: 'mk_s_lp', HP: 'mk_s_hp', LK: 'mk_s_lk', HK: 'mk_s_hk' });
    // 没有蹲姿的招：蹲着按出来的还是站着那一招
    expect(b.normals.crouch).toEqual(b.normals.stand);
    for (const id of CYCLES) expect(b.moves, id).toContain(id);
    // 周期招式不进搓招、特殊技，也不进一键技能槽
    for (const id of CYCLES) {
      expect(b.specials).not.toContain(id);
      expect(b.commands).not.toContain(id);
    }
  });

  it('没有快招：按键能打出来的攻击，最快的也要 14 帧（防反除外）；通用的指令投、超必杀、当身都没有', () => {
    const b = mech();
    expect(b.specials).toEqual([]);
    expect(b.commands).toEqual([]);
    const ids = [...Object.values(b.normals.stand), ...Object.values(b.normals.crouch), 'throw_f', 'throw_b'];
    for (const id of ids) expect(moveOf(b, id).startup, id).toBeGreaterThanOrEqual(14);
    // 别的站姿照旧
    expect(itemsBuild([], [], undefined, 'karate').specials).toContain('su_burst');
  });

  it('蹲着按重脚：打出来的是踩地震', () => {
    const s = game(mech());
    for (let n = 0; n < 5; n++) step(s, [IN.DOWN, 0]);
    step(s, [IN.DOWN | IN.HK, 0]);
    expect(s.fighters[0].move?.id).toBe('mk_s_hk');
  });

  it('普通技又慢又重：每一招都比空手道的同一个键慢、伤害高', () => {
    const b = mech();
    const k = itemsBuild([], [], undefined, 'karate');
    for (const btn of ['LP', 'HP', 'LK', 'HK'] as const) {
      const m = moveOf(b, b.normals.stand[btn]);
      const o = moveOf(k, k.normals.stand[btn]);
      expect(m.startup, btn).toBeGreaterThan(o.startup);
      expect(m.damage, btn).toBeGreaterThan(o.damage);
    }
  });

  it('部位绑着周期招式：腿 → 喷火、手臂 → 喷气冲拳、背 → 导弹、身体 → 护盾、头 → 肩炮；超载、装甲机体、装甲反冲打不掉', () => {
    const b = mech();
    const bound = { legs: 'mk_flame', arms: 'mk_jet', back: 'mk_missiles', torso: 'mk_shield', head: 'mk_laser_hi' } as const;
    for (const [slot, id] of Object.entries(bound)) {
      const bit = b.gear!.bound.indexOf(slot as keyof typeof bound);
      expect(bit, slot).toBeGreaterThanOrEqual(0);
      const broken = brokenBuild(b.gear!, 1 << bit)!;
      expect(broken.moves, slot).not.toContain(id);
      for (const other of Object.values(bound).filter((x) => x !== id)) expect(broken.moves, `${slot} ${other}`).toContain(other);
      expect(broken.moves, slot).toContain('mk_overdrive');
      expect(broken.passives, slot).toContain('mech_armor');
      expect(broken.guards, slot).toContain('mk_repel');
    }
  });
});

describe('巨像 MK-Ⅸ：重型机体', () => {
  it('跳不起来：按住上一直站在地上', () => {
    const s = game(only('none'));
    for (let n = 0; n < 60; n++) step(s, [IN.UP, 0]);
    expect(s.fighters[0].y).toBe(0);
    expect(s.fighters[0].state).not.toBe('jumpSquat');
    // 别的站姿照样能跳
    const t = game(dummy());
    let air = false;
    for (let n = 0; n < 60; n++) {
      step(t, [IN.UP, 0]);
      air ||= t.fighters[0].y > 0;
    }
    expect(air).toBe(true);
  });

  it('带 BOSS 气场抓不动，散热的时候能投；没有气场的机甲站姿能投', () => {
    const s = game(only('mk_laser_hi'));
    expect(unthrowable(s, 0)).toBe(true);
    const plain = game(itemsBuild([], [], undefined, 'mech'));
    expect(plain.builds[0].passives).toContain('heavy_frame');
    expect(unthrowable(plain, 0)).toBe(false);
    // 对手贴身连按投，一直投不到
    s.fighters[1].x = s.fighters[0].x + 60 * SUB;
    let grabbed = false;
    for (let n = 0; n < 200; n++) {
      step(s, [0, n % 2 ? IN.LP | IN.LK : 0]);
      grabbed ||= s.events.some((e) => e.kind === 'grab' && e.attacker === 1);
      if (s.fighters[0].move?.id === 'mk_laser_hi') break;
    }
    expect(grabbed).toBe(false);
  });
});

describe('巨像 MK-Ⅸ：周期招式', () => {
  it('到点自己出：第一次在 first 帧后，之后每 period 帧一次', () => {
    const s = game(only('mk_jet'));
    const m = MOVES.mk_jet;
    const first = until(s, 'mk_jet', 2000);
    expect(first).toBeGreaterThan(m.cycle!.first! - 2);
    expect(first).toBeLessThanOrEqual(m.cycle!.first! + 1);
    // 冲完走回原处，再等一个周期
    const next = until(s, 'mk_jet', 2000);
    expect(next).toBeGreaterThan(m.cycle!.period - 2);
    expect(next).toBeLessThanOrEqual(m.cycle!.period + 1);
  });

  it('挨打的时候不出，能动了马上出', () => {
    const s = game(only('mk_jet'));
    const f = s.fighters[0];
    for (let n = 0; n < MOVES.mk_jet.cycle!.first! - 5; n++) step(s, [0, 0]);
    f.state = 'hitstun';
    f.stun = 30;
    for (let n = 0; n < 20; n++) {
      step(s, [0, 0]);
      expect(f.move?.id).not.toBe('mk_jet');
    }
    expect(until(s, 'mk_jet', 20)).toBeGreaterThan(0);
  });

  it('头打坏（雷达没了）周期 × 3/2；体力掉到一半以下周期 × 7/10', () => {
    const s = game();
    const m = MOVES.mk_missiles;
    expect(cyclePeriod(s, 0, m)).toBe(m.cycle!.period);
    s.gear[0][0] = 0;
    expect(cyclePeriod(s, 0, m)).toBe(Math.trunc((m.cycle!.period * 3) / 2));
    const t = game();
    t.fighters[0].hp = Math.trunc(t.builds[0].maxHp / 2) - 1;
    expect(cyclePeriod(t, 0, m)).toBe(Math.trunc((m.cycle!.period * 7) / 10));
  });

  it('腿部喷火：火浪往前后两边走，下段', () => {
    const s = game(only('mk_flame'));
    expect(until(s, 'mk_flame', 1000)).toBeGreaterThan(0);
    for (let n = 0; n < MOVES.mk_flame.startup; n++) step(s, [0, 0]);
    const fire = s.projectiles.filter((p) => p.moveId === 'mk_flame');
    expect(fire.length).toBe(2);
    expect(Math.sign(fire[0].vx)).toBe(-Math.sign(fire[1].vx));
    expect(MOVES.mk_flame.level).toBe('low');
  });

  it('背部导弹：六枚从天上落在对手周围，砸中对手', () => {
    const s = game(only('mk_missiles'));
    expect(until(s, 'mk_missiles', 1000)).toBeGreaterThan(0);
    for (let n = 0; n < MOVES.mk_missiles.startup; n++) step(s, [0, 0]);
    const ms = s.projectiles.filter((p) => p.moveId === 'mk_missiles');
    expect(ms.length).toBe(6);
    const foe = s.fighters[1].x;
    for (const p of ms) {
      expect(p.vy).toBeLessThan(0);
      expect(Math.abs(p.x - foe)).toBeLessThanOrEqual(200 * SUB);
    }
    let hit = false;
    for (let n = 0; n < 200; n++) {
      step(s, [0, 0]);
      hit ||= s.events.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'mk_missiles');
    }
    expect(hit).toBe(true);
  });

  it('力场护盾：挨好几下不进硬直，挨满就碎，碎了机甲硬直', () => {
    const s = game(only('mk_shield'));
    expect(until(s, 'mk_shield', 1000)).toBeGreaterThan(0);
    for (let n = 0; n < MOVES.mk_shield.startup + 2; n++) step(s, [0, 0]);
    const f = s.fighters[0];
    expect(f.shield).toBeGreaterThan(0);
    expect(f.shieldHits).toBe(6);
    // 对手贴上来连按轻拳：护盾挨了几下还在，机甲不进硬直；挨满就碎，机甲被震得硬直
    s.fighters[1].x = f.x + 70 * SUB;
    let broke = false;
    for (let n = 0; n < 200 && !broke; n++) {
      step(s, [0, n % 14 === 0 ? IN.LP : 0]);
      if ((f.shieldHits ?? 6) > 0) expect(f.state).not.toBe('hitstun');
      broke = f.shield === 0 && f.state === 'hitstun';
    }
    expect(broke).toBe(true);
    expect(f.stun).toBeGreaterThan(20);
  });

  it('超载：5 秒内移动速度 +40% 左右，到时间换回来', () => {
    const s = game(only('mk_overdrive'));
    const walk = s.builds[0].walkFwd;
    expect(until(s, 'mk_overdrive', 2000)).toBeGreaterThan(0);
    for (let n = 0; n < 20; n++) step(s, [0, 0]);
    expect(s.fighters[0].overload).toBeGreaterThan(0);
    const fast = s.builds[0].walkFwd;
    expect(fast * 100).toBeGreaterThanOrEqual(walk * 135);
    expect(fast * 100).toBeLessThanOrEqual(walk * 145);
    for (let n = 0; n < 300; n++) step(s, [0, 0]);
    expect(s.builds[0].walkFwd).toBe(walk);
  });
});

describe('巨像 MK-Ⅸ：装甲机体（全程霸体）', () => {
  /** 对手贴在机甲面前（机甲面朝右，对手在右边） */
  function close(b = only('none')): GameState {
    const s = game(b);
    s.fighters[1].x = s.fighters[0].x + 80 * SUB;
    return s;
  }
  /** 对手按一下 btn（可带方向），跑 frames 帧，返回机甲这期间挨了多少 */
  function poke(s: GameState, btn: number, frames = 30, mine = 0): number {
    const hp = s.fighters[0].hp;
    step(s, [mine, btn]);
    for (let n = 0; n < frames; n++) step(s, [mine, 0]);
    return hp - s.fighters[0].hp;
  }

  it('站着挨打：照常掉血，不进硬直、连击数不涨', () => {
    const s = close();
    const f = s.fighters[0];
    step(s, [0, IN.HP]);
    let armored = false;
    for (let n = 0; n < 20; n++) {
      step(s, [0, 0]);
      armored ||= s.events.some((e) => e.kind === 'armor' && e.attacker === 1 && e.damage > 0);
      expect(f.state).not.toBe('hitstun');
    }
    expect(armored).toBe(true);
    expect(f.hp).toBeLessThan(s.builds[0].maxHp);
    expect(f.combo).toBe(0);
  });

  it('扫腿、升龙也打不倒、打不飞', () => {
    for (const input of [IN.DOWN | IN.HK, 0]) {
      const s = close();
      const f = s.fighters[0];
      if (input) step(s, [0, input]);
      else {
        // 升龙：→↓↘ + 拳
        for (const d of [IN.LEFT, IN.DOWN, IN.DOWN | IN.LEFT]) step(s, [0, d]);
        step(s, [0, IN.DOWN | IN.LEFT | IN.HP]);
      }
      const hp = f.hp;
      for (let n = 0; n < 40; n++) {
        step(s, [0, 0]);
        expect(f.state).not.toBe('knockdown');
        expect(f.state).not.toBe('airHit');
        expect(f.y).toBe(0);
      }
      expect(f.hp).toBeLessThan(hp);
    }
  });

  it('按着后照样防得住：不掉血', () => {
    const s = close();
    expect(poke(s, IN.HP, 30, IN.LEFT)).toBe(0);
    expect(s.events.length >= 0).toBe(true);
  });

  it('破甲槽：伤害攒满就破甲——瘫 2 秒、能投、受伤 ×1.5，被轻拳碰到也不提前缓过来', () => {
    const s = close();
    const f = s.fighters[0];
    const plain = poke(s, IN.HP);
    expect(plain).toBeGreaterThan(0);
    expect(f.armorDmg).toBeGreaterThan(0);
    let n = 0;
    // 每下之间等对手收完招（连按重拳会变成一键连招）
    while (!f.armorBreak && n++ < 30) poke(s, IN.HP, 32);
    expect(f.armorBreak).toBeGreaterThan(0);
    expect(f.state).toBe('hitstun');
    expect(mechArmor(s, 0)).toBe(false);
    expect(unthrowable(s, 0)).toBe(false);
    // 破甲中的一下重拳伤害 ×1.5（连段修正前两下不打折）。先等对手上一招收完
    while (s.fighters[1].state !== 'idle') step(s, [0, 0]);
    const hp = f.hp;
    step(s, [0, IN.HP]);
    for (let k = 0; k < 12; k++) step(s, [0, 0]);
    expect(hp - f.hp).toBeGreaterThanOrEqual(Math.trunc((plain * 140) / 100));
    expect(f.state).toBe('hitstun');
    expect(f.stun).toBeGreaterThanOrEqual(f.armorBreak!);
    // 时间到了霸体回来
    for (let k = 0; k < ARMOR_BREAK_STUN + 30; k++) step(s, [0, 0]);
    expect(f.armorBreak).toBe(0);
    expect(mechArmor(s, 0)).toBe(true);
  });

  it('不挨打时破甲槽每帧回落 1', () => {
    const s = close();
    const f = s.fighters[0];
    f.armorDmg = ARMOR_BREAK_DMG - 1;
    for (let n = 0; n < 100; n++) step(s, [0, 0]);
    expect(f.armorDmg).toBe(ARMOR_BREAK_DMG - 101);
  });

  it('近身普通技：打中就把人打飞、伤害大；被防住机甲吃亏', () => {
    for (const [btn, id] of [[IN.LP, 'mk_s_lp'], [IN.HP, 'mk_s_hp'], [IN.LK, 'mk_s_lk']] as const) {
      const s = close();
      s.fighters[1].x = s.fighters[0].x + 70 * SUB;
      step(s, [btn, 0]);
      let air = false;
      for (let n = 0; n < 60; n++) {
        step(s, [0, 0]);
        air ||= s.fighters[1].state === 'airHit';
      }
      expect(air, id).toBe(true);
      const m = MOVES[id];
      expect(m.blockstun - (m.active - 1 + m.recovery), id).toBeLessThan(0);
    }
    expect(MOVES.mk_s_hp.damage).toBeGreaterThanOrEqual(140);
  });

  it('装甲反冲：防住以后在防御硬直里 →+重拳，花半格能量把人轰开', () => {
    const s = close();
    const f = s.fighters[0];
    f.meter = 1000;
    step(s, [IN.LEFT, IN.HP]);
    let n = 0;
    while (f.state !== 'blockstun' && n++ < 20) step(s, [IN.LEFT, 0]);
    expect(f.state).toBe('blockstun');
    // 防住的顿帧过了再按
    for (let k = 0; k < 20 && f.hitstop > 0; k++) step(s, [IN.LEFT, 0]);
    const meter = f.meter;
    step(s, [IN.RIGHT | IN.HP, 0]);
    expect(f.move?.id).toBe('mk_repel');
    expect(f.meter).toBe(meter - 500);
    let down = false;
    for (let k = 0; k < 30; k++) {
      step(s, [0, 0]);
      down ||= s.fighters[1].state === 'airHit' || s.fighters[1].state === 'knockdown';
    }
    expect(down).toBe(true);
  });
});

describe('巨像 MK-Ⅸ：全屏肩炮', () => {
  /** 跑到肩炮开火，对手按着 inputs；返回对手挨了多少 */
  function laser(id: 'mk_laser_hi', foe: number): { s: GameState; dmg: number } {
    const b = only('mk_laser_hi');
    const s = game(b);
    const hp0 = s.fighters[1].hp;
    expect(until(s, id, 2000, [0, foe])).toBeGreaterThan(0);
    const m = MOVES[id];
    for (let n = 0; n < m.startup + m.active + 5; n++) step(s, [0, foe]);
    return { s, dmg: hp0 - s.fighters[1].hp };
  }

  it('只有一种：每次都是从炮口打出来的高位粗光束（没有贴地的那一种）', () => {
    const s = game(only('mk_laser_hi'));
    expect(until(s, 'mk_laser_hi', 2000)).toBeGreaterThan(0);
    expect(until(s, 'mk_laser_hi', 3000)).toBeGreaterThan(0);
    expect(MOVES.mk_laser_lo).toBeUndefined();
    // 光束的中线在炮口的高度（放大后 200 像素上下），厚 200 像素左右，下沿在蹲着的人头顶上面
    const hb = MOVES.mk_laser_hi.hitboxes[0];
    expect((hb.y * 170) / 100).toBeGreaterThan(132);
    expect((hb.h * 170) / 100).toBeGreaterThanOrEqual(180);
  });

  it('全屏：站在场地另一头也打得到，防不住、跳不过；蹲下就躲开', () => {
    const stand = laser('mk_laser_hi', 0);
    expect(stand.dmg).toBeGreaterThan(150);
    const block = laser('mk_laser_hi', IN.LEFT);
    expect(block.dmg).toBeGreaterThan(150);
    const duck = laser('mk_laser_hi', IN.DOWN);
    expect(duck.dmg).toBe(0);
    // 光束很高：一直跳也躲不开
    expect(laser('mk_laser_hi', IN.UP).dmg).toBeGreaterThan(100);
  });

  it('打完散热：挨打伤害 ×1.5、能被投', () => {
    const s = game(only('mk_laser_hi'));
    expect(until(s, 'mk_laser_hi', 2000)).toBeGreaterThan(0);
    const m = MOVES.mk_laser_hi;
    for (let n = 0; n < m.vent!.frames[0] + 2; n++) step(s, [0, IN.DOWN]);
    expect(venting(s, 0)).toBe(150);
    expect(unthrowable(s, 0)).toBe(false);
    // 贴身投得到
    s.fighters[1].x = s.fighters[0].x + 60 * SUB;
    let grabbed = false;
    for (let n = 0; n < 40 && !grabbed; n++) {
      step(s, [0, n % 2 ? IN.LP | IN.LK : 0]);
      grabbed = s.events.some((e) => e.kind === 'grab' && e.attacker === 1);
    }
    expect(grabbed).toBe(true);
  });
});
