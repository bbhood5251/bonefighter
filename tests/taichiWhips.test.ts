import { describe, expect, it } from 'vitest';
import { BOSS_KITS, KITS } from '../src/data/kits';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { FighterBuild } from '../src/logic/build';

// BOSS 大师马的五鞭系列（太极）：风格照最老版的回受——延迟出手，出手前吸收打过来的攻击、吸到就加伤害。
// 接化发 214P（敏 100）：画圈一秒吸收，吸到一下马上推出白色气浪（+50%），画圈时能走
// 五鞭 63214P（力敏 100）：旋身前进两个身位，半秒后出手；转的时候吸收三下、每下 +30%（近身打击也加）
// 四鞭 236P（力敏 90）：蓄力最多半秒，蓄满破防；跨一大步够到三个身位；打中长踉跄，同一连段第二次打中击倒
// 三鞭 6LP（敏 100 力 80）：连携小技，往前小跳单手下劈（中段），打中把对手拉近
// 连鞭 站重拳（力敏 90）：两连击，先上段（蹲下躲得开）再中段
// 连段：连鞭 → 三鞭 → 四鞭；扑袭绑在后背上

const boss = BOSS_KITS.find((k) => k.id === 'ma_dashuai')!;
const bossBuild = () => loadoutBuild(boss.loadout, undefined, 'taichi');
const dummy = () => itemsBuild([], [], [], 'karate');

function fight(p1: FighterBuild, p2: FighterBuild, gap: number) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

type Ev = { kind: string; attacker: number; damage: number; combo: number; move?: string; frame: number };
function run(s: ReturnType<typeof fight>, n: number, p1: (f: number) => number, p2: (f: number) => number = () => 0): Ev[] {
  const evs: Ev[] = [];
  for (let f = 0; f < n; f++) {
    step(s, [p1(f), p2(f)]);
    for (const e of s.events) evs.push({ kind: e.kind, attacker: e.attacker, damage: e.damage, combo: e.combo, move: e.move, frame: f });
  }
  return evs;
}
const seq = (keys: number[], hold = 0) => (f: number) => keys[f] ?? (f < keys.length + hold ? keys[keys.length - 1] & (IN.LP | IN.HP) : 0);

const { LEFT: L, RIGHT: R, DOWN: D, LP } = IN;
/** 面朝右 */
const JIEHUAFA = [D, D | L, L | LP];
const WUBIAN = [R, D | R, D, D | L, L | LP];
const SIBIAN = [D, D | R, R | LP];
const SANBIAN = [R | LP];
const LIANBIAN = [IN.HP];
const firstHit = (evs: Ev[]) => evs.find((e) => e.kind === 'hit' && e.attacker === 0);

describe('大师马的五鞭系列', () => {
  it('大师马解锁五招；普通套装凑不到门槛', () => {
    const b = bossBuild();
    for (const id of ['sp_jiehuafa', 'sp_wubian', 'sp_sibian', 'sp_pounce']) expect(b.specials, id).toContain(id);
    expect(b.commands).toContain('sp_sanbian');
    expect(JSON.stringify(b.normals)).toContain('s_hp_lianbian');
    for (const k of KITS) {
      const kb = loadoutBuild(k.loadout, undefined, k.stance);
      for (const id of ['sp_jiehuafa', 'sp_wubian', 'sp_sibian']) expect(kb.specials, `${k.id} ${id}`).not.toContain(id);
      expect(kb.commands, k.id).not.toContain('sp_sanbian');
      expect(JSON.stringify(kb.normals), k.id).not.toContain('s_hp_lianbian');
    }
  });

  it('接化发：什么都没吸到要画满一秒才推出气浪；气浪飞不远', () => {
    const evs = run(fight(bossBuild(), dummy(), 160), 120, seq(JIEHUAFA));
    const hit = firstHit(evs)!;
    expect(hit.move).toBe('sp_jiehuafa');
    expect(hit.frame).toBeGreaterThanOrEqual(66);
    expect(firstHit(run(fight(bossBuild(), dummy(), 450), 120, seq(JIEHUAFA)))).toBeUndefined();
  });

  it('接化发：吸到一下马上反击，自己不掉血，气浪伤害 +50%', () => {
    const base = firstHit(run(fight(bossBuild(), dummy(), 160), 120, seq(JIEHUAFA)))!.damage;
    const s = fight(bossBuild(), dummy(), 70);
    const hp0 = s.fighters[0].hp;
    const evs = run(s, 120, seq(JIEHUAFA), (f) => (f === 6 ? IN.LP : 0));
    const parry = evs.filter((e) => e.kind === 'parry' && e.attacker === 1);
    expect(parry).toHaveLength(1);
    expect(s.fighters[0].hp).toBe(hp0);
    const hit = firstHit(evs)!;
    expect(hit.move).toBe('sp_jiehuafa');
    // 吸到后几帧（加上顿帧）就推出气浪，不用等画满一秒
    expect(hit.frame - parry[0].frame).toBeLessThanOrEqual(20);
    expect(Math.abs(hit.damage - Math.trunc((base * 3) / 2))).toBeLessThanOrEqual(1);
  });

  it('接化发：画圈的时候按着前 / 后能挪步', () => {
    const fwd = fight(bossBuild(), dummy(), 400);
    run(fwd, 40, (f) => (f < 3 ? JIEHUAFA[f] : R));
    expect(fwd.fighters[0].x).toBeGreaterThan(500 * SUB + 20 * SUB);
    expect(fwd.fighters[0].state).toBe('attack');
    const back = fight(bossBuild(), dummy(), 400);
    run(back, 40, (f) => (f < 3 ? JIEHUAFA[f] : L));
    expect(back.fighters[0].x).toBeLessThan(500 * SUB - 20 * SUB);
  });

  it('五鞭：转着往前两个身位，转完才出判定；转的时候吸到的轻拳不掉血，打击伤害 +30%', () => {
    const plain = fight(bossBuild(), dummy(), 200);
    const evs0 = run(plain, 80, seq(WUBIAN));
    const base = firstHit(evs0)!;
    expect(base.move).toBe('sp_wubian');
    expect(base.frame).toBeGreaterThanOrEqual(22);
    const s = fight(bossBuild(), dummy(), 120);
    const hp0 = s.fighters[0].hp;
    const evs = run(s, 80, seq(WUBIAN), (f) => (f === 12 ? IN.LP : 0));
    expect(evs.filter((e) => e.kind === 'parry' && e.attacker === 1)).toHaveLength(1);
    expect(s.fighters[0].hp).toBe(hp0);
    const hit = firstHit(evs)!;
    expect(hit.move).toBe('sp_wubian');
    expect(Math.abs(hit.damage - Math.trunc((base.damage * 13) / 10))).toBeLessThanOrEqual(1);
  });

  it('四鞭：不蓄力被防得住；蓄满不能防御、伤害更高；打中对手长踉跄', () => {
    // P2 面朝左，按下右 = 蹲防（站着按后会走开）；四鞭是中段，蹲着防得住
    const blocked = run(fight(bossBuild(), dummy(), 110), 60, seq(SIBIAN), () => D | R);
    expect(blocked.find((e) => e.kind === 'block' && e.attacker === 0)?.move).toBe('sp_sibian');
    const tap = firstHit(run(fight(bossBuild(), dummy(), 110), 60, seq(SIBIAN)))!;
    const s = fight(bossBuild(), dummy(), 110);
    const evs = run(s, 90, seq(SIBIAN, 40), () => D | R);
    const hit = firstHit(evs)!;
    expect(hit.move).toBe('sp_sibian');
    expect(hit.damage).toBeGreaterThan(tap.damage);
    const st = fight(bossBuild(), dummy(), 110);
    const e2 = run(st, 60, seq(SIBIAN));
    const f = firstHit(e2)!.frame;
    // 打中后 40 帧对手还在硬直里
    const st2 = fight(bossBuild(), dummy(), 110);
    run(st2, f + 40, seq(SIBIAN));
    expect(st2.fighters[1].state).toBe('hitstun');
  });

  it('三鞭：往前小跳下劈，打中把对手拉近', () => {
    const s = fight(bossBuild(), dummy(), 150);
    const evs = run(s, 17, seq(SANBIAN));
    expect(firstHit(evs)?.move).toBe('sp_sanbian');
    const gapHit = s.fighters[1].x - s.fighters[0].x;
    run(s, 25, () => 0);
    expect(s.fighters[1].x - s.fighters[0].x).toBeLessThan(gapHit);
  });

  it('四鞭够到三个身位（约 180 像素）', () => {
    expect(firstHit(run(fight(bossBuild(), dummy(), 175), 60, seq(SIBIAN)))?.move).toBe('sp_sibian');
  });

  it('连段：连鞭 → 三鞭 → 四鞭，全部连上', () => {
    const s = fight(bossBuild(), dummy(), 90);
    const evs = run(s, 120, (f) => (f === 0 ? IN.HP : f === 20 ? R | LP : f >= 44 && f < 47 ? SIBIAN[f - 44] : 0));
    const hits = evs.filter((e) => e.kind === 'hit' && e.attacker === 0);
    expect(hits.map((h) => h.move)).toEqual(['s_hp_lianbian', 's_hp_lianbian', 'sp_sanbian', 'sp_sibian']);
    expect(hits.at(-1)!.combo).toBe(4);
  });

  it('四鞭打中后搓五鞭可以直接取消接上，五鞭击倒', () => {
    const s = fight(bossBuild(), dummy(), 120);
    // 四鞭在第 3 帧出手，打中后（顿帧里）搓 63214P
    const evs = run(s, 90, (f) => (f < 3 ? SIBIAN[f] : f >= 18 && f < 23 ? WUBIAN[f - 18] : 0));
    const hits = evs.filter((e) => e.kind === 'hit' && e.attacker === 0);
    expect(hits.map((h) => h.move)).toEqual(['sp_sibian', 'sp_wubian']);
    expect(hits[1].combo).toBe(2);
    expect(s.fighters[1].state).toBe('knockdown');
  });

  it('四鞭不能无限连：同一连段里第二次打中直接击倒', () => {
    // 一直搓 236P；对手第一下挨打之后一直按着蹲防
    const mash = (f: number) => (f % 6 < 3 ? SIBIAN[f % 6] : 0);
    const guard = (f: number) => (f >= 20 ? D | R : 0);
    const evs = run(fight(bossBuild(), dummy(), 120), 240, mash, guard);
    const hits = evs.filter((e) => e.kind === 'hit' && e.attacker === 0);
    expect(hits.map((h) => h.move)).toEqual(['sp_sibian', 'sp_sibian']);
    expect(hits[1].combo).toBe(2);
    expect(evs.some((e) => e.kind === 'block' && e.attacker === 0)).toBe(true);
    // 第一下是长踉跄，第二下打完对手倒地
    const s = fight(bossBuild(), dummy(), 120);
    run(s, hits[0].frame + 1, mash, guard);
    expect(s.fighters[1].state).toBe('hitstun');
    run(s, hits[1].frame - hits[0].frame + 20, (f) => mash(f + hits[0].frame + 1), guard);
    expect(['airHit', 'knockdown']).toContain(s.fighters[1].state);
  });

  it('四鞭没打中不能取消接五鞭', () => {
    const s = fight(bossBuild(), dummy(), 400);
    run(s, 23, (f) => (f < 3 ? SIBIAN[f] : f >= 18 && f < 23 ? WUBIAN[f - 18] : 0));
    expect(s.fighters[0].move?.id).toBe('sp_sibian');
  });

  it('一键连招（连按重拳）：连鞭 → 三鞭 → 四鞭 → 五鞭，最后击倒', () => {
    const s = fight(bossBuild(), dummy(), 90);
    const evs = run(s, 200, (f) => (f % 4 === 0 ? IN.HP : 0));
    const hits = evs.filter((e) => e.kind === 'hit' && e.attacker === 0).map((h) => h.move);
    // 连按时连鞭打中第一下就取消接三鞭
    expect(hits.slice(0, 4)).toEqual(['s_hp_lianbian', 'sp_sanbian', 'sp_sibian', 'sp_wubian']);
    const last = evs.findIndex((e) => e.kind === 'hit' && e.move === 'sp_wubian');
    expect(evs[last].combo).toBe(4);
  });

  it('扑袭绑在后背：后背换掉就没有', () => {
    const { back: _b, ...rest } = boss.loadout;
    expect(loadoutBuild(rest, undefined, 'taichi').specials).not.toContain('sp_pounce');
  });

  it('连鞭：站着的对手吃两下；蹲着的躲开上段、只吃中段', () => {
    const stand = run(fight(bossBuild(), dummy(), 110), 40, seq(LIANBIAN));
    expect(stand.filter((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 's_hp_lianbian')).toHaveLength(2);
    const crouch = run(fight(bossBuild(), dummy(), 110), 40, seq(LIANBIAN), () => D);
    expect(crouch.filter((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 's_hp_lianbian')).toHaveLength(1);
  });
});
