import { describe, expect, it } from 'vitest';
import { MOVES } from '../src/data/moves';
import { buildEquipViews, getAllItems, itemsBuild, stanceLook } from '../src/equipment/registry';
import type { FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState, HitEvent } from '../src/logic/types';
import { poseFighter } from '../src/render/fighterPose';
import { stanceById } from '../src/render/stances';

// 枪斗术站姿：枪平时收在大腿枪套里（站姿自带，纯外观），放枪技才拔出来；枪技看敏捷和科技。

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const gunner = (...ids: string[]) => itemsBuild(ids.map(item), [], undefined, 'gunner');
const qcf = (btn: number) => [D, D | R, R | btn];
const qcb = (btn: number) => [D, D | L, L | btn];
// 敏 22、科技 5：四个枪技全开
const full = () => gunner('neuro_bracer', 'pa_jumppack', 'hood_ninja', 'boots_wind');

function fight(b0: FighterBuild, gap: number, b1: FighterBuild = itemsBuild([], [])): GameState {
  const s = createGame([b0, b1]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 300 * SUB;
  s.fighters[1].x = (300 + gap) * SUB;
  return s;
}

function run(s: GameState, inputs: number[], frames: number, p2 = 0): HitEvent[] {
  const ev: HitEvent[] = [];
  for (let t = 0; t < frames; t++) {
    step(s, [inputs[t] ?? 0, p2]);
    ev.push(...s.events);
  }
  return ev;
}

describe('枪斗术：解锁', () => {
  it('光着身子就有连射和五招体术；重狙、跳跃连射、激光炮要敏捷和科技', () => {
    const b = gunner();
    expect(b.specials).toContain('sp_gun_burst');
    for (const id of ['sp_gun_snipe', 'sp_gun_air', 'su_gun_laser']) expect(b.specials, id).not.toContain(id);
    expect(b.normals.stand).toEqual({ LP: 's_lp_gunner', HP: 's_hp_gunner', LK: 's_lk_gunner', HK: 's_hk_gunner' });
    expect(b.normals.crouch.HK).toBe('c_hk_gunner');
    // 别的站姿没有枪
    expect(itemsBuild([], [], undefined, 'karate').specials).not.toContain('sp_gun_burst');
  });

  it('神经臂环（科技 2）+ 够敏捷开重狙；再背上动力背包（科技 5）开激光炮', () => {
    const snipe = gunner('neuro_bracer', 'hood_ninja', 'boots_wind');
    expect(snipe.specials).toEqual(expect.arrayContaining(['sp_gun_snipe', 'sp_gun_air']));
    expect(snipe.specials).not.toContain('su_gun_laser');
    expect(full().specials).toEqual(expect.arrayContaining(['sp_gun_burst', 'sp_gun_snipe', 'sp_gun_air', 'su_gun_laser']));
    // 激光炮抢在爆裂拳前面：同一个指令归枪
    const order = full().specials;
    expect(order.indexOf('su_gun_laser')).toBeLessThan(order.indexOf('su_burst'));
  });

  it('体术比空手道短、轻，没有霸体；肘击能接枪技', () => {
    for (const [mine, base] of [['s_lp_gunner', 's_lp'], ['s_hp_gunner', 's_hp'], ['s_hk_gunner', 's_hk'], ['c_hk_gunner', 'c_hk']]) {
      const a = MOVES[mine];
      const k = MOVES[base];
      expect(a.damage, mine).toBeLessThan(k.damage);
      expect(a.hitboxes[0].x + a.hitboxes[0].w, mine).toBeLessThanOrEqual(k.hitboxes[0].x + k.hitboxes[0].w);
      expect(a.armor, mine).toBeUndefined();
    }
    expect(MOVES.s_hp_gunner.specialCancel).toBe(true);
    expect(MOVES.s_hk_gunner.push).toBeGreaterThan(MOVES.s_hk.push);
  });
});

describe('枪斗术：枪技', () => {
  it('连射：三发都打中远处站着的人，蹲着的也打得到', () => {
    const s = fight(gunner(), 380);
    const hits = run(s, qcf(IN.LP), 80).filter((e) => e.kind === 'hit');
    expect(hits).toHaveLength(3);
    expect(1000 - s.fighters[1].hp).toBeGreaterThanOrEqual(60);
    const duck = fight(gunner(), 380, itemsBuild([], [], undefined, 'karate'));
    expect(run(duck, qcf(IN.LP), 80, IN.DOWN).filter((e) => e.kind === 'hit')).toHaveLength(3);
  });

  it('重狙：中距离防不住，打倒；开火后自己往后滑；离远了从头顶飞过去', () => {
    const near = fight(full(), 200);
    const x0 = near.fighters[0].x;
    const ev = run(near, qcb(IN.LP), 90, IN.RIGHT);
    expect(ev.filter((e) => e.kind === 'block')).toHaveLength(0);
    const hit = ev.filter((e) => e.kind === 'hit');
    expect(hit).toHaveLength(1);
    expect(near.fighters[1].hp).toBeLessThan(1000 - 100);
    expect((x0 - near.fighters[0].x) / SUB).toBeGreaterThan(60);

    const far = fight(full(), 520);
    expect(run(far, qcb(IN.LP), 90).filter((e) => e.kind === 'hit')).toHaveLength(0);
    // 蹲着的人在中距离也打不到
    const duck = fight(full(), 260);
    expect(run(duck, qcb(IN.LP), 90, IN.DOWN).filter((e) => e.kind === 'hit')).toHaveLength(0);
  });

  it('跳跃连射：跳起来斜向下打，打得到地上的人；刚起跳太低放不出来', () => {
    const s = fight(full(), 190);
    const inputs = [IN.UP, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...qcf(IN.LP)];
    const ev = run(s, inputs, 70);
    expect(ev.filter((e) => e.kind === 'hit').length).toBeGreaterThanOrEqual(1);
    const low = fight(full(), 190);
    run(low, [IN.UP, ...qcf(IN.LP)], 8);
    expect(low.fighters[0].move?.id).not.toBe('sp_gun_air');
  });

  it('激光炮：花一格能量，全屏八下；防得住；打完有散热破绽', () => {
    const s = fight(full(), 600);
    s.fighters[0].meter = 1000;
    const before = s.fighters[1].hp;
    const hits = run(s, [...qcf(0), ...qcf(IN.LP)], 140).filter((e) => e.kind === 'hit');
    expect(hits).toHaveLength(8);
    expect(before - s.fighters[1].hp).toBeGreaterThan(200);
    expect(s.fighters[0].meter).toBeLessThan(1000);

    const g = fight(full(), 600);
    g.fighters[0].meter = 1000;
    const ev = run(g, [...qcf(0), ...qcf(IN.LP)], 140, IN.RIGHT);
    expect(ev.filter((e) => e.kind === 'hit')).toHaveLength(0);
    expect(ev.filter((e) => e.kind === 'block').length).toBeGreaterThan(0);
    const m = MOVES.su_gun_laser;
    expect(m.vent!.frames[0]).toBeGreaterThanOrEqual(m.startup - 1 + m.active);
    expect(m.beam).toBe('cyan');
  });
});

describe('枪斗术：变形枪的外观', () => {
  it('这个站姿总挂着枪套；别的站姿没有；枪不算属性', () => {
    expect(stanceLook([], 'gunner').map((it) => it.id)).toEqual(['gun_morph']);
    expect(stanceLook([], 'karate')).toEqual([]);
    expect(stanceLook([item('greaves_iron')], 'gunner').map((it) => it.id)).toEqual(['greaves_iron', 'gun_morph']);
    expect(gunner().stats).toEqual(itemsBuild([], []).stats);
  });

  it('平时枪在大腿枪套里，放枪技拔到手上；长狙、炮是另外两套', () => {
    const v = buildEquipViews([], 'gunner');
    const imgs = (view: typeof v.equip, slot: string) => Object.values(view[slot] ?? {}).flat().map((p) => p.image);
    expect(imgs(v.equip, 'thigh_R')).toEqual(['/equipment/gun_holster.svg']);
    expect(v.equip.hand_R).toBeUndefined();
    expect(imgs(v.wield.hand_R, 'hand_R')).toEqual(['/equipment/gun_pistol.svg']);
    expect(imgs(v.wield.hand_R, 'thigh_R')).toEqual(['/equipment/gun_holster_empty.svg']);
    expect(imgs(v.forms!.rifle.hand_R, 'hand_R')).toEqual(['/equipment/gun_rifle.svg']);
    expect(imgs(v.forms!.cannon.hand_R, 'hand_R')).toEqual(['/equipment/gun_cannon.svg']);
    for (const id of ['sp_gun_burst', 'sp_gun_snipe', 'sp_gun_air', 'su_gun_laser']) expect(MOVES[id].wield, id).toBe(true);
    expect(MOVES.sp_gun_snipe.wieldForm).toBe('rifle');
    expect(MOVES.su_gun_laser.wieldForm).toBe('cannon');
  });

  it('开火那一帧，枪口和子弹 / 光束出来的地方对得上（差不到 30 像素），枪口方向和弹道一致', () => {
    const st = stanceById('gunner');
    const b = gunner();
    // 枪口离手腕多远（图上握把到枪口的距离 + 握把在手上的偏移）
    const reach: Record<string, number> = { sp_gun_burst: 38, sp_gun_snipe: 104, su_gun_laser: 75 };
    for (const [id, len] of Object.entries(reach)) {
      const m = MOVES[id];
      const frame = m.projectile ? m.projectile.frame : m.startup - 1;
      const f = { ...createGame().fighters[0], state: 'attack' as const, move: { id, frame, contact: false, hit: false, armored: false } };
      const fp = poseFighter(f, b, st, { clip: id, frame });
      const h = fp.sk.hand_R;
      const a = (h.angle * Math.PI) / 180;
      const mx = h.x + Math.cos(a) * len + fp.px;
      const my = fp.py - (h.y + Math.sin(a) * len);
      const want = m.projectile ? { x: m.projectile.x, y: m.projectile.y + m.projectile.h / 2 } : { x: m.hitboxes[0].x, y: m.hitboxes[0].y + m.hitboxes[0].h / 2 };
      expect(Math.abs(mx - want.x), `${id} x ${mx.toFixed(0)} / ${want.x}`).toBeLessThan(30);
      expect(Math.abs(my - want.y), `${id} y ${my.toFixed(0)} / ${want.y}`).toBeLessThan(30);
      const shot = m.projectile ? (Math.atan2(-(m.projectile.vy ?? 0), m.projectile.vx) * 180) / Math.PI : 0;
      expect(Math.abs(h.angle - shot), `${id} 角度 ${h.angle.toFixed(0)} / ${shot.toFixed(0)}`).toBeLessThan(12);
    }
  });
});
