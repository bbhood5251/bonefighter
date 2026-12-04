import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { GEAR_SLOTS } from '../src/logic/gear';
import { IN } from '../src/logic/input';
import { SUB } from '../src/logic/fixed';
import { DEPTH, STAGES, VIEW_W, createWorld, enemies, nearPickup, step, type World } from '../src/brawl/world';

// 横板过关：纵轴、多个敌人、掉落和捡装备、关卡流程。

const item = (id: string) => BUILTIN_ITEMS.find((it) => it.id === id)!;
const make = (seed = 't1', starter = 'gauntlet_flame'): World =>
  createWorld({ seed, stance: 'karate', starter: item(starter), cosmetics: [], body: 'standard', colors: '' });
const run = (w: World, n: number, bits: number | ((f: number) => number) = 0) => {
  for (let i = 0; i < n; i++) step(w, typeof bits === 'function' ? bits(i) : bits);
};

describe('brawl', () => {
  it('开局：一件打不坏的初始装备，技能键四个槽都能用', () => {
    const w = make();
    const p = w.actors[0];
    expect(Object.keys(w.worn)).toEqual(['hands']);
    expect(w.worn.hands!.perm).toBe(true);
    expect(p.build.quickSlots).toBe(4);
    expect(p.gear[GEAR_SLOTS.indexOf('hands')]).toBeGreaterThan(1e8);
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
    run(w, 600, IN.RIGHT);
    run(w, 60);
    const p = w.actors[0];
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

  it('按拳把地上的装备捡起来穿上，同部位原来那件掉在地上；打坏就没了', () => {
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
    expect(w.worn.head?.perm).toBe(false);
    expect(w.pickups.length).toBe(0);
    run(w, 3);
    put(b);
    step(w, IN.LP);
    expect(w.worn.head?.item).toBe(b);
    // 原来那件掉在身后
    expect(w.pickups.map((k) => k.item)).toEqual([a]);
    // 耐久打没了：这件就没了，初始装备还在
    p.gear[GEAR_SLOTS.indexOf('head')] = 0;
    step(w, 0);
    expect(w.worn.head).toBeUndefined();
    expect(w.worn.hands?.perm).toBe(true);
    expect(p.build.gear?.max[GEAR_SLOTS.indexOf('head')] ?? 0).toBe(0);
  });

  it('把敌人都打倒就往下一波走；每关最后一波带头目，最后一关的头目全身穿满', () => {
    const w = make('flow');
    const killAll = () => {
      for (const e of enemies(w)) {
        e.f.hp = 0;
        e.f.state = 'ko';
        e.f.move = null;
      }
    };
    let bossItems = 0;
    let guard = 0;
    while (w.phase !== 'won' && guard++ < 40000) {
      if (w.phase === 'fight') {
        const boss = enemies(w).find((e) => e.kind === 'boss');
        if (boss) bossItems = boss.items.filter((it) => (GEAR_SLOTS as readonly string[]).includes(it.slot)).length;
        if (w.frame % 30 === 0) killAll();
      }
      step(w, IN.RIGHT);
      w.actors[0].f.hp = w.actors[0].hpMax;
    }
    expect(w.phase).toBe('won');
    expect(w.stage).toBe(STAGES.length - 1);
    expect(bossItems).toBe(7);
    expect(w.kos).toBe(STAGES.reduce((n, s) => n + s.waves.reduce((m, v) => m + v.n + (v.boss ? 1 : 0), 0), 0));
  });

  it('真打一阵子不出错：玩家乱按，敌人照常上', () => {
    const w = make('mash');
    const keys = [IN.LP, IN.LK, IN.SP, IN.HK, IN.LP | IN.LK, 0, 0];
    run(w, 4000, (i) => IN.RIGHT * (i % 90 < 60 ? 1 : 0) | IN.UP * (i % 200 < 20 ? 1 : 0) | (i % 6 === 0 ? keys[(i / 6) % keys.length | 0] : 0));
    expect(w.frame).toBe(4000);
    for (const a of w.actors) {
      expect(Number.isFinite(a.f.x)).toBe(true);
      expect(a.z).toBeGreaterThanOrEqual(0);
      expect(a.z).toBeLessThanOrEqual(DEPTH * SUB);
    }
  });

  it('命用完就输', () => {
    const w = make('lose');
    run(w, 110);
    const p = w.actors[0];
    for (let life = 0; life < 3; life++) {
      p.f.hp = 0;
      p.f.state = 'ko';
      run(w, 120);
    }
    expect(w.phase).toBe('lost');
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
});
