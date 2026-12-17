import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { IN } from '../src/logic/input';
import { SUB } from '../src/logic/fixed';
import { newMap } from '../src/brawl/map';
import { STANCES } from '../src/render/stances';
import { DEPTH, JUGGLE_MIN_PCT, JUGGLE_VY, STAGES, STARTERS, VIEW_W, createWorld, enemies, enemyBuild, isDefenseMove, nearPickup, playerBuild, step, type World } from '../src/brawl/world';
import { KITS } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { loadoutBuild, loadoutItems } from '../src/equipment/registry';
import { moveOf, type FighterBuild } from '../src/logic/build';

// 横板过关：纵轴、多个敌人、掉落和捡装备、关卡流程。

const item = (id: string) => BUILTIN_ITEMS.find((it) => it.id === id)!;
const make = (seed = 't1', stance = 'karate'): World =>
  createWorld({ seed, stance, cosmetics: [], body: 'standard', colors: '' });
const run = (w: World, n: number, bits: number | ((f: number) => number) = 0) => {
  for (let i = 0; i < n; i++) step(w, typeof bits === 'function' ? bits(i) : bits);
};

describe('brawl', () => {
  it('开局：站姿绑定的那件装备，技能键四个槽都能用', () => {
    const w = make();
    const p = w.actors[0];
    expect(Object.keys(w.worn)).toEqual(['hands']);
    expect(w.worn.hands!.item.id).toBe('gauntlet_flame');
    expect(w.worn.hands!.perm).toBe(true);
    expect(p.build.quickSlots).toBe(4);
    // 装备打不坏：没有耐久
    expect(p.build.gear).toBeUndefined();
  });

  it('每个站姿自带一件绑定装备和技能（不看属性门槛）', () => {
    const want: Record<string, [string, string[]]> = {
      karate: ['gauntlet_flame', ['sp_uppercut']],
      boxing: ['claws', ['sp_clawrush', 'fu_claw_chase']],
      sword: ['ex_sword', ['sp_sword_rise']],
      ninja: ['cape_wind', ['sp_spinkick']],
      heavy: ['shield_back', ['sp_dropkick']],
      ironwaltz: ['mb_skates', ['sp_flipblade']],
    };
    // 机甲（巨像 BOSS 的站姿）跳不起来，不进横板过关
    expect(Object.keys(STARTERS).sort()).toEqual(STANCES.map((s) => s.id).filter((id) => id !== 'mech').sort());
    for (const [stance, [itemId, moves]] of Object.entries(want)) {
      const w = make('s', stance);
      const b = w.actors[0].build;
      expect(Object.values(w.worn).map((x) => x!.item.id), stance).toEqual([itemId]);
      for (const m of moves) expect(b.moves, stance).toContain(m);
      // 自带的必杀技在技能键上
      expect(b.quick, stance).toContain(moves[0]);
    }
    const box = make('s', 'boxing').actors[0].build;
    expect(box.followUps).toContain('fu_claw_chase');
    expect(box.normals.crouch.LP).toBe('c_lp_claw');
    // 升龙是空手道的，拳击没有；旋风腿不跟站姿走（要脚上有踢的装备），空手道开局也没有
    expect(box.moves).not.toContain('sp_uppercut');
    expect(make('s', 'karate').actors[0].build.moves).not.toContain('sp_spinkick');
  });

  it('上下是纵轴：往里往外走，出不了地面', () => {
    const w = make();
    run(w, 110);
    const p = w.actors[0];
    const z0 = p.z;
    run(w, 30, IN.UP);
    expect(p.z).toBeLessThan(z0);
    expect(p.f.y).toBe(0);
    run(w, 300, IN.DOWN);
    expect(p.z).toBe(DEPTH * SUB);
    run(w, 300, IN.UP);
    expect(p.z).toBe(0);
  });

  it('左右直接转身，跳键才是跳', () => {
    const w = make();
    run(w, 110);
    const p = w.actors[0];
    run(w, 5, IN.LEFT);
    expect(p.f.facing).toBe(-1);
    expect(p.f.state).toBe('walkF');
    run(w, 8, IN.HK);
    expect(p.f.y).toBeGreaterThan(0);
  });

  it('往右走到第一波的位置：锁屏，敌人进场，最多同时四个', () => {
    const w = make();
    run(w, 600, IN.RIGHT);
    expect(w.phase).toBe('fight');
    expect(w.scroll).toBe(STAGES[0].waves[0].at);
    run(w, 200);
    expect(enemies(w).length).toBeGreaterThan(0);
    expect(enemies(w).length).toBeLessThanOrEqual(4);
    for (const a of w.actors) expect(Math.abs(a.f.x)).toBeLessThan((VIEW_W + 200) * SUB);
  });

  it('不在一条线上打不到，站到一条线上才打得到', () => {
    const w = make();
    // 敌人一进场就不让它动手，等第一个走进画面
    for (let i = 0; i < 900 && !enemies(w)[0]?.entered; i++) {
      step(w, IN.RIGHT);
      for (const x of enemies(w)) x.ai = { decide: () => 0 };
    }
    const p = w.actors[0];
    p.f.x = 500 * SUB;
    const e = enemies(w)[0];
    // 把敌人摆在面前、定住不动（不轮到它）
    const place = (z: number) => {
      e.entered = true;
      e.engaged = false;
      e.standoff = 60;
      e.ai = { decide: () => 0 };
      e.f.x = p.f.x + 60 * SUB;
      e.z = z;
      e.homeZ = z;
      p.f.facing = 1;
    };
    p.z = 0;
    place(DEPTH * SUB);
    const hp = e.f.hp;
    for (let i = 0; i < 40; i++) {
      place(DEPTH * SUB);
      step(w, i % 8 === 0 ? IN.LP : 0);
    }
    expect(e.f.hp).toBe(hp);
    for (let i = 0; i < 40; i++) {
      place(0);
      step(w, i % 8 === 0 ? IN.LP : 0);
    }
    expect(e.f.hp).toBeLessThan(hp);
  });

  it('按拳把地上的装备捡起来穿上，同部位原来那件掉在地上；站姿绑定的那个部位换不了', () => {
    const w = make('drop');
    run(w, 110);
    const p = w.actors[0];
    // 直接在脚下放两件同部位的掉落
    const a = item('helm_iron');
    const b = BUILTIN_ITEMS.find((it) => it.slot === 'head' && it.id !== 'helm_iron')!;
    const put = (it: typeof a) => w.pickups.push({ id: w.nextId++, kind: 'gear', item: it, x: p.f.x, z: p.z, age: 30 });
    put(a);
    expect(nearPickup(w)?.item).toBe(a);
    step(w, IN.LP);
    expect(w.worn.head?.item).toBe(a);
    expect(w.pickups.length).toBe(0);
    run(w, 3);
    put(b);
    step(w, IN.LP);
    expect(w.worn.head?.item).toBe(b);
    // 原来那件掉在身后
    expect(w.pickups.map((k) => k.item)).toEqual([a]);
    // 手上是绑定的炎拳套：别的拳套捡不了
    w.pickups = [];
    run(w, 40);
    put(item('claws'));
    expect(nearPickup(w)).toBeNull();
    step(w, IN.LP);
    expect(w.worn.hands?.item.id).toBe('gauntlet_flame');
    expect(w.pickups.length).toBe(1);
  });

  /** 一个不还手的小兵站在玩家面前 dx 像素 */
  const dummy = (w: World, dx = 70) => {
    // 敌人一进场就不让它动手，等第一个走进画面
    for (let i = 0; i < 900 && !enemies(w)[0]?.entered; i++) {
      step(w, IN.RIGHT);
      for (const x of enemies(w)) x.ai = { decide: () => 0 };
    }
    const p = w.actors[0];
    run(w, 10);
    p.f.x = 500 * SUB;
    const e = enemies(w)[0];
    for (const x of enemies(w)) {
      x.ai = { decide: () => 0 };
      x.rest = 0;
      // 正在出的招、正在走的步子都停下
      x.f.move = null;
      x.f.state = 'idle';
      x.f.vx = 0;
      x.f.slide = 0;
      x.engaged = x === e;
      if (x !== e) x.f.x = p.f.x + 700 * SUB;
    }
    e.f.x = p.f.x + dx * SUB;
    e.z = p.z;
    e.homeZ = p.z;
    e.entered = true;
    e.hpMax = e.f.hp = 100000;
    p.f.facing = 1;
    e.f.facing = -1;
    return { p, e };
  };

  it('追击：升龙把人挑到天上，自己收招时人还没落地，能接着打；再重的敌人也挑得起来', () => {
    const w = make('juggle');
    const { p, e } = dummy(w, 50);
    // 对战里重的角色被打飞的系数最低到 60；横板模式的敌人不低于 100
    expect(e.build.launchTakenPct).toBeGreaterThanOrEqual(JUGGLE_MIN_PCT);
    expect(enemyBuild(loadoutItems(KITS.find((k) => k.id === 'bulwark')!.loadout), 'heavy', 'standard:110:115').launchTakenPct).toBeLessThan(JUGGLE_MIN_PCT);
    expect(p.build.quick[0]).toBe('sp_uppercut');
    let top = 0;
    let airWhenFree = -1;
    let hitsInAir = 0;
    let launched = false;
    for (let i = 0; i < 140; i++) {
      const free = launched && !p.f.move && p.f.state === 'idle';
      if (free && airWhenFree < 0) airWhenFree = e.f.y;
      // 收招后往前跟一步，够得着了就按拳
      const near = e.f.x - p.f.x < 60 * SUB;
      step(w, i === 0 ? IN.SP : free ? (near ? (i % 3 === 0 ? IN.LP : 0) : IN.RIGHT) : 0);
      const mine = w.events.filter((ev) => ev.kind === 'hit' && ev.src === p);
      if (mine.length && launched && e.f.y > 0) hitsInAir += mine.length;
      if (mine.length) launched = true;
      top = Math.max(top, e.f.y);
    }
    expect(launched).toBe(true);
    // 挑得够高（平时升龙只有 54 像素），收招时人还在半空
    expect(top).toBeGreaterThan(200 * SUB);
    expect(airWhenFree).toBeGreaterThan(40 * SUB);
    expect(hitsInAir).toBeGreaterThanOrEqual(1);
    // 只改了横板模式里玩家的招：招式原来的数据没动
    expect(MOVES.sp_uppercut.launchVy).toBeUndefined();
    expect(p.build.moveData.sp_uppercut.launchVy).toBe(JUGGLE_VY);
  });

  it('拳击：组合拳一式冲不过面前的敌人，停在他跟前，连按拳能把二式、裂空爪都接上', () => {
    const w = make('combo', 'boxing');
    const { p, e } = dummy(w, 110);
    const slot = p.build.quick.indexOf('sp_clawrush');
    expect(slot).toBeGreaterThanOrEqual(0);
    // 第几个槽对应的方向键：不按 / 前 / 下 / 上
    const dirBits = [0, IN.RIGHT, IN.DOWN, IN.UP][slot];
    const seen: string[] = [];
    let crossed = false;
    let hits = 0;
    for (let i = 0; i < 150; i++) {
      step(w, i === 0 ? IN.SP | dirBits : i > 4 && i % 4 === 0 ? IN.LP : 0);
      const id = p.f.move?.id;
      if (id && seen[seen.length - 1] !== id) seen.push(id);
      if (id === 'sp_clawrush' && p.f.x >= e.f.x) crossed = true;
      hits += w.events.filter((ev) => ev.kind === 'hit' && ev.src === p).length;
    }
    expect(crossed).toBe(false);
    expect(seen.slice(0, 3)).toEqual(['sp_clawrush', 'fu_claw_chase', 'fu_claw_rend']);
    expect(hits).toBeGreaterThanOrEqual(3);
  });

  it('头目也不会防：玩家出招时它按着后也照样挨打', () => {
    const w = make('bossguard');
    const { p, e } = dummy(w);
    e.kind = 'boss';
    // 头目一直按着后（防御）
    e.ai = { decide: () => IN.RIGHT };
    let hit = 0;
    let blocked = 0;
    for (let i = 0; i < 60; i++) {
      step(w, i % 12 === 0 ? IN.LP : 0);
      hit += w.events.filter((ev) => ev.kind === 'hit' && ev.src === p).length;
      blocked += w.events.filter((ev) => ev.kind === 'block' && ev.src === p).length;
    }
    expect(blocked).toBe(0);
    expect(hit).toBeGreaterThan(0);
  });

  it('普通攻击不把人推开；装备挨多少打都不坏', () => {
    const w = make('push');
    const { p, e } = dummy(w);
    const x0 = e.f.x;
    let hits = 0;
    let broke = 0;
    for (let i = 0; i < 40; i++) {
      step(w, i === 0 ? IN.LP : 0);
      hits += w.events.filter((ev) => ev.kind === 'hit' && ev.src === p).length;
      broke += w.events.filter((ev) => ev.kind === 'break').length;
    }
    expect(hits).toBe(1);
    expect(e.f.x).toBe(x0);
    // 连着打两百下，谁的装备都不坏
    for (let i = 0; i < 1500; i++) {
      step(w, i % 10 < 3 ? IN.LP : 0);
      broke += w.events.filter((ev) => ev.kind === 'break').length;
    }
    expect(broke).toBe(0);
    expect(e.items.length).toBeGreaterThan(0);
    expect(e.build.gear).toBeUndefined();
  });

  it('一键连招：能量满了也不放超必杀', () => {
    const w = make('nosuper');
    const { p } = dummy(w);
    p.f.meter = 2000;
    const moves = new Set<string>();
    let supers = 0;
    for (let i = 0; i < 600; i++) {
      step(w, i % 8 < 3 ? IN.LP : 0);
      for (const ev of w.events) {
        if (ev.kind === 'super') supers++;
        if (ev.kind === 'hit' && ev.src === p && ev.move) moves.add(ev.move);
      }
    }
    expect(supers).toBe(0);
    // 收尾用的是普通必杀技
    expect([...moves].some((id) => p.build.specials.includes(id))).toBe(true);
    expect(p.f.meter).toBeGreaterThanOrEqual(2000);
  });

  it('一键连招自动接衍生技：组合拳一式打中后连按拳 → 二式', () => {
    const w = make('follow', 'boxing');
    const { p } = dummy(w, 120);
    const k = p.build.quick.indexOf('sp_clawrush');
    expect(k).toBeGreaterThanOrEqual(0);
    const dir = [0, IN.RIGHT, IN.DOWN, IN.UP][k];
    const hits: string[] = [];
    for (let i = 0; i < 200; i++) {
      step(w, i === 0 ? IN.SP | dir : i > 4 && i % 6 < 3 ? IN.LP : 0);
      for (const ev of w.events) if (ev.kind === 'hit' && ev.src === p && ev.move) hits.push(ev.move);
    }
    expect(hits.slice(0, 2)).toEqual(['sp_clawrush', 'fu_claw_chase']);
  });

  it('攻击欲望：低的时候敌人打完一套会退开歇着，出手少得多', () => {
    const swings = (aggro: number) => {
      const map = { ...newMap('a'), aggro, engage: 1, waves: [{ at: 0, n: 1 }] };
      const w = createWorld({ seed: 'aggro', stance: 'karate', cosmetics: [], body: 'standard', colors: '', map });
      const p = w.actors[0];
      let n = 0;
      let was = false;
      for (let i = 0; i < 2400; i++) {
        step(w, 0);
        p.f.hp = p.hpMax;
        const e = enemies(w)[0];
        const atk = !!e && e.f.state === 'attack';
        if (atk && !was) n++;
        was = atk;
      }
      return n;
    };
    const low = swings(0);
    const high = swings(100);
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low * 2);
  });
});

describe('brawl 掉落', () => {
  it('头目倒下一定掉一件身上的装备和一份回血；回血走上去就吃', () => {
    const w = make('loot');
    w.wave = STAGES[0].waves.length - 1;
    w.scroll = STAGES[0].waves[w.wave].at - 10;
    run(w, 400, IN.RIGHT);
    const boss = enemies(w).find((e) => e.kind === 'elite')!;
    expect(boss).toBeTruthy();
    for (const e of enemies(w)) e.ai = { decide: () => 0 };
    boss.f.hp = 0;
    boss.f.state = 'ko';
    run(w, 3);
    const gear = w.pickups.find((k) => k.kind === 'gear')!;
    expect(boss.items).toContain(gear.item);
    const heal = w.pickups.find((k) => k.kind === 'heal')!;
    const p = w.actors[0];
    p.f.hp = 100;
    heal.x = p.f.x;
    heal.z = p.z;
    heal.age = 30;
    step(w, 0);
    expect(p.f.hp).toBeGreaterThan(100);
  });

  it('没有防御 / 招架类的技能：玩家和敌人都拿不到当身、弹反、防御中反击、魔法护盾和格挡被动，别的招照旧', () => {
    // 这几招确实算防御类；闪避（翻滚、闪身）和进攻的招不算
    for (const id of ['pr_deflect', 'sp_parry', 'pr_readpalm', 'sp_blade_reflect', 'gc_repel', 'sp_shield']) expect(isDefenseMove(MOVES[id]), id).toBe(true);
    for (const id of ['dg_roll', 'dg_sidestep', 'sp_uppercut', 'sp_shield_charge']) expect(isDefenseMove(MOVES[id]), id).toBe(false);
    const clean = (b: FighterBuild, who: string) => {
      for (const id of [...b.moves, ...b.specials, ...b.commands, ...b.guards, ...b.quick.filter(Boolean)]) expect(isDefenseMove(moveOf(b, id)), `${who} ${id}`).toBe(false);
      expect(b.guards, who).toEqual([]);
      expect(b.passives, who).not.toContain('shield_guard');
      expect(b.passives, who).not.toContain('just_guard');
    };
    let stripped = 0;
    for (const k of KITS) {
      const items = loadoutItems(k.loadout);
      const full = loadoutBuild(k.loadout, undefined, k.stance, k.body);
      const had = full.moves.filter((id) => isDefenseMove(moveOf(full, id)));
      stripped += had.length;
      const st = k.stance ?? 'karate';
      for (const b of [enemyBuild(items, st, k.body ?? ''), playerBuild(items, st, k.body ?? '')]) {
        clean(b, k.id);
        // 只少了防御类的招，别的一招不少
        expect(full.moves.filter((id) => !had.includes(id) && !b.moves.includes(id)), k.id).toEqual([]);
      }
    }
    // 套装里确实有人带着这些招（盾卫的铁壁、重装的刃反……），不然上面等于没测
    expect(stripped).toBeGreaterThan(3);
    // 真开一局：进场的敌人身上也没有
    const w = make('guard');
    for (let i = 0; i < 1500 && enemies(w).length < 2; i++) step(w, IN.RIGHT);
    expect(enemies(w).length).toBeGreaterThan(0);
    for (const e of [w.actors[0], ...enemies(w)]) clean(e.build, e.name);
  });

});
