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

  it('重狙不蓄力：斜向上打，跳起来的人挨打；防得住；站着的人离远一点就从头顶飞过去；开火后自己往后滑', () => {
    // 对手原地起跳，升到半空时正好挨上
    const air = fight(full(), 200);
    const x0 = air.fighters[0].x;
    const ev = run(air, qcb(IN.LP), 60, IN.UP);
    expect(ev.filter((e) => e.kind === 'hit')).toHaveLength(1);
    expect(1000 - air.fighters[1].hp).toBeGreaterThanOrEqual(70);
    expect(1000 - air.fighters[1].hp).toBeLessThan(80);
    expect((x0 - air.fighters[0].x) / SUB).toBeGreaterThan(60);
    // 枪口在头顶以上往上打：站在地上的人不管远近都打不到
    for (const gap of [120, 320]) {
      const stand = fight(full(), gap);
      expect(run(stand, qcb(IN.LP), 60).filter((e) => e.kind === 'hit' || e.kind === 'block'), `${gap}`).toHaveLength(0);
    }
  });

  it('重狙蓄力：按住拳键枪口往下压，蓄满放平、防不住、伤害更高；蹲着也打得到，跳起来能躲', () => {
    const m = MOVES.sp_gun_snipe;
    // 搓完招接着按住拳键，蓄 n 帧（招式走到蓄力帧之前也得一直按着）
    const hold = (n: number) => [...qcb(IN.LP), ...Array<number>(m.charge!.at + n).fill(IN.LP)];
    // 蓄满：远处防御的人照样被打倒
    const s = fight(full(), 420);
    const ev = run(s, hold(80), 110, IN.RIGHT);
    expect(ev.filter((e) => e.kind === 'block')).toHaveLength(0);
    expect(ev.filter((e) => e.kind === 'hit')).toHaveLength(1);
    // 蓄满 = 招式伤害 + 蓄力加的（再带一点力量加成）
    expect(1000 - s.fighters[1].hp).toBeGreaterThanOrEqual(m.damage + m.charge!.damage);
    expect(1000 - s.fighters[1].hp).toBeLessThan(m.damage + m.charge!.damage + 12);
    // 蹲着的也打得到
    const duck = fight(full(), 300);
    expect(run(duck, hold(80), 110, IN.DOWN).filter((e) => e.kind === 'hit')).toHaveLength(1);
    // 蓄到一半就松手：弹道在两者之间（往上的速度是不蓄力的一半左右），没蓄满，防得住
    const half = fight(full(), 900);
    run(half, hold(18), 3 + m.charge!.at + 18 + 5);
    const p = half.projectiles.find((q) => q.moveId === 'sp_gun_snipe')!;
    expect(p.vy).toBeGreaterThan(m.projectile!.vy! * 0.35);
    expect(p.vy).toBeLessThan(m.projectile!.vy! * 0.65);
    expect(p.charged).toBeUndefined();
    const guard = fight(full(), 260);
    const gv = run(guard, hold(30), 90, IN.RIGHT);
    expect(gv.filter((e) => e.kind === 'block')).toHaveLength(1);
    expect(gv.filter((e) => e.kind === 'hit')).toHaveLength(0);
    // 蓄满的那一发：平飞、带着不能防御的标记
    const flat = fight(full(), 900);
    run(flat, hold(80), 3 + m.charge!.at + m.charge!.full + 5);
    const q = flat.projectiles.find((x) => x.moveId === 'sp_gun_snipe')!;
    expect(q.vy).toBeUndefined();
    expect(q.charged).toBe(true);
    // 蓄力期间人停在蓄力帧
    const wait = fight(full(), 900);
    run(wait, hold(80), 3 + m.charge!.at + 20);
    expect(wait.fighters[0].move?.frame).toBe(m.charge!.at);
  });

  it('甩弹匣：要敏捷 20、科技 5；近处打中就炸倒；没打中落地变地雷，踩上去被炸飞；收招长', () => {
    expect(full().specials).toContain('sp_gun_mag');
    expect(full().followUps).toContain('fu_gun_mag');
    // 科技不够（神经臂环只有 2）
    const low = gunner('neuro_bracer', 'hood_ninja', 'boots_wind');
    expect(low.specials).not.toContain('sp_gun_mag');
    expect(low.followUps).not.toContain('fu_gun_mag');
    const m = MOVES.sp_gun_mag;
    expect(m.startup).toBeLessThan(10);
    expect(m.recovery).toBeGreaterThan(MOVES.sp_gun_burst.recovery);
    // 近处：直接打中，击倒，不留地雷
    const near = fight(full(), 110);
    const ev = run(near, qcb(IN.LK), 60);
    expect(ev.filter((e) => e.kind === 'hit')).toHaveLength(1);
    expect(1000 - near.fighters[1].hp).toBeGreaterThanOrEqual(m.damage);
    expect(1000 - near.fighters[1].hp).toBeLessThan(m.damage + 10);
    expect(near.projectiles.filter((p) => p.moveId === 'fx_gun_mine')).toHaveLength(0);
    // 对手离得远：弹匣落地，在身前约 200 像素留下一颗地雷
    const far = fight(full(), 700);
    run(far, qcb(IN.LK), 60);
    const mine = far.projectiles.filter((p) => p.moveId === 'fx_gun_mine');
    expect(mine).toHaveLength(1);
    const at = (mine[0].x - far.fighters[0].x) / SUB;
    expect(at).toBeGreaterThan(150);
    expect(at).toBeLessThan(260);
    // 对手走上去：被炸飞
    far.fighters[1].x = mine[0].x;
    const boom = run(far, [], 30);
    expect(boom.filter((e) => e.kind === 'hit')).toHaveLength(1);
    expect(1000 - far.fighters[1].hp).toBeGreaterThanOrEqual(MOVES.fx_gun_mine.damage);
    expect(1000 - far.fighters[1].hp).toBeLessThan(MOVES.fx_gun_mine.damage + 10);
    expect(far.projectiles.filter((p) => p.moveId === 'fx_gun_mine')).toHaveLength(0);
    // 再甩一次：地雷同一时间只有一颗
    const two = fight(full(), 700);
    run(two, qcb(IN.LK), 70);
    two.fighters[0].x += 60 * SUB;
    run(two, qcb(IN.LK), 70);
    expect(two.projectiles.filter((p) => p.moveId === 'fx_gun_mine')).toHaveLength(1);
  });

  it('连射打中后按脚接甩弹匣：近距离四下连上，把人炸倒', () => {
    const s = fight(full(), 120);
    const inputs = [...qcf(IN.LP)];
    for (let t = 3 + 26; t < 3 + 36; t++) inputs[t] = IN.LK;
    const ev = run(s, inputs, 110);
    expect(ev.filter((e) => e.kind === 'hit')).toHaveLength(4);
    expect(s.fighters[1].combo).toBeGreaterThanOrEqual(0);
    expect(s.fighters[1].hp).toBeLessThan(1000 - 22 - 22 - 26 - 30);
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

  it('一键连招（连按重拳）不拿重狙收尾：不蓄力是往上打的，连不上', () => {
    const s = fight(full(), 60);
    const used = new Set<string>();
    for (let t = 0; t < 260; t++) {
      step(s, [t % 6 === 0 ? IN.HP : 0, 0]);
      if (s.fighters[0].move) used.add(s.fighters[0].move.id);
    }
    expect(used.has('sp_gun_snipe')).toBe(false);
    expect(used.size).toBeGreaterThan(1);
    expect(MOVES.sp_gun_snipe.noAuto).toBe(true);
  });

  it('开火那一帧，枪口和子弹 / 光束出来的地方对得上（差不到 30 像素），枪口方向和弹道一致', () => {
    const st = stanceById('gunner');
    const b = gunner();
    // 枪口离手腕多远（图上握把到枪口的距离 + 握把在手上的偏移）
    const reach: Record<string, number> = { sp_gun_burst: 38, sp_gun_snipe: 104, su_gun_laser: 75 };
    // 重狙蓄满：放平的那一套姿势，枪口对着蓄满的出生点、枪口水平
    {
      const m = MOVES.sp_gun_snipe;
      const frame = m.projectile!.frame;
      const f = { ...createGame().fighters[0], state: 'attack' as const, move: { id: m.id, frame, contact: false, hit: false, armored: false } };
      const fp = poseFighter(f, b, st, { clip: 'sp_gun_snipe_flat', frame });
      const h = fp.sk.hand_R;
      const a = (h.angle * Math.PI) / 180;
      expect(Math.abs(h.x + Math.cos(a) * 104 + fp.px - m.charge!.aim!.x!)).toBeLessThan(30);
      expect(Math.abs(fp.py - (h.y + Math.sin(a) * 104) - (m.charge!.aim!.y! + m.projectile!.h / 2))).toBeLessThan(30);
      expect(Math.abs(h.angle)).toBeLessThan(12);
    }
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
