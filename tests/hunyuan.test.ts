import { describe, expect, it } from 'vitest';
import { BOSS_KITS, KITS, kitLook } from '../src/data/kits';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { FighterBuild } from '../src/logic/build';

// 混元太极：玩家版的太极套装。高敏 + 高耐、轻、力弱；必杀技是大师马几招的弱化版，要太极站姿 + 敏 24 + 耐 24。
// 化劲推手 214P（参考接化发）、单鞭 236P（参考四鞭）、云手 63214P（参考五鞭）；连鞭、三鞭、扑袭只有大师马会

const kit = KITS.find((k) => k.id === 'hunyuan')!;
const build = () => {
  const look = kitLook(kit);
  return loadoutBuild(kit.loadout, undefined, look.stance, look.body);
};
const dummy = () => itemsBuild([], [], [], 'karate');
const PLAYER_MOVES = ['sp_huajin', 'sp_danbian', 'sp_yunshou', 'sp_tongbi'];
const BOSS_ONLY = ['sp_jiehuafa', 'sp_wubian', 'sp_sibian', 'sp_sanbian', 'sp_pounce'];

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
const { LEFT: L, RIGHT: R, DOWN: D, LP } = IN;
const HUAJIN = [D, D | L, L | LP];
const DANBIAN = [D, D | R, R | LP];
const YUNSHOU = [R, D | R, D, D | L, L | LP];
const TONGBI = [R, D, D | R | LP];
const hitsBy0 = (evs: Ev[]) => evs.filter((e) => e.kind === 'hit' && e.attacker === 0);

describe('混元太极', () => {
  it('高敏 + 高耐、轻、力弱：耐力和敏捷同时这么高的只有这一套', () => {
    const b = build();
    expect(kitLook(kit).stance).toBe('taichi');
    expect(b.stats.agi).toBeGreaterThanOrEqual(24);
    expect(b.stats.end).toBeGreaterThanOrEqual(24);
    expect(b.stats.wgt).toBeLessThanOrEqual(20);
    expect(b.stats.str).toBeLessThanOrEqual(15);
    for (const k of KITS) {
      if (k.id === kit.id) continue;
      const s = loadoutBuild(k.loadout, undefined, k.stance).stats;
      expect(s.agi >= 24 && s.end >= 24, k.id).toBe(false);
    }
  });

  it('解锁化劲推手、单鞭、云手；大师马的招、扑袭、宗师气场都没有', () => {
    const b = build();
    for (const id of PLAYER_MOVES) expect(b.specials, id).toContain(id);
    for (const id of BOSS_ONLY) expect([...b.specials, ...b.commands], id).not.toContain(id);
    expect(b.normals.stand.HP).toBe('s_hp_taichi');
    expect(b.passives).not.toContain('boss_aura');
  });

  it('别的套装换成太极站姿也凑不到门槛；混元的衣服换别的站姿也没有', () => {
    for (const k of KITS) {
      if (k.id === kit.id) continue;
      const b = loadoutBuild(k.loadout, undefined, 'taichi');
      for (const id of PLAYER_MOVES) expect(b.specials, `${k.id} ${id}`).not.toContain(id);
    }
    const karate = loadoutBuild(kit.loadout, undefined, 'karate');
    for (const id of PLAYER_MOVES) expect(karate.specials, id).not.toContain(id);
  });

  it('化劲推手：吸到一下马上推出气浪，伤害 +30%，自己不掉血', () => {
    const base = hitsBy0(run(fight(build(), dummy(), 150), 100, (f) => HUAJIN[f] ?? 0))[0];
    expect(base?.move).toBe('sp_huajin');
    const s = fight(build(), dummy(), 70);
    const hp0 = s.fighters[0].hp;
    const evs = run(s, 100, (f) => HUAJIN[f] ?? 0, (f) => (f === 6 ? IN.LP : 0));
    const parry = evs.filter((e) => e.kind === 'parry' && e.attacker === 1);
    expect(parry).toHaveLength(1);
    expect(s.fighters[0].hp).toBe(hp0);
    const hit = hitsBy0(evs)[0];
    expect(hit.move).toBe('sp_huajin');
    expect(hit.frame - parry[0].frame).toBeLessThanOrEqual(20);
    expect(Math.abs(hit.damage - Math.trunc((base.damage * 130) / 100))).toBeLessThanOrEqual(1);
  });

  it('单鞭够到两个身位左右（比四鞭近）', () => {
    expect(hitsBy0(run(fight(build(), dummy(), 120), 50, (f) => DANBIAN[f] ?? 0))[0]?.move).toBe('sp_danbian');
    expect(hitsBy0(run(fight(build(), dummy(), 175), 50, (f) => DANBIAN[f] ?? 0))).toHaveLength(0);
  });

  it('单鞭打中后搓云手直接取消接上，云手击倒', () => {
    const s = fight(build(), dummy(), 110);
    const evs = run(s, 90, (f) => (f < 3 ? DANBIAN[f] : f >= 16 && f < 21 ? YUNSHOU[f - 16] : 0));
    expect(hitsBy0(evs).map((h) => h.move)).toEqual(['sp_danbian', 'sp_yunshou']);
    expect(hitsBy0(evs)[1].combo).toBe(2);
    expect(s.fighters[1].state).toBe('knockdown');
  });

  it('单鞭不能自己接自己', () => {
    const mash = (f: number) => (f % 6 < 3 ? DANBIAN[f % 6] : 0);
    const evs = run(fight(build(), dummy(), 110), 200, mash, (f) => (f >= 20 ? D | R : 0));
    expect(hitsBy0(evs)).toHaveLength(1);
    expect(evs.some((e) => e.kind === 'block' && e.attacker === 0)).toBe(true);
  });

  it('云手：转的时候吸到的轻拳不掉血，伤害 +20%', () => {
    const base = hitsBy0(run(fight(build(), dummy(), 110), 80, (f) => YUNSHOU[f] ?? 0))[0];
    expect(base?.move).toBe('sp_yunshou');
    const s = fight(build(), dummy(), 110);
    const hp0 = s.fighters[0].hp;
    const evs = run(s, 80, (f) => YUNSHOU[f] ?? 0, (f) => (f === 6 ? IN.LP : 0));
    expect(evs.filter((e) => e.kind === 'parry' && e.attacker === 1)).toHaveLength(1);
    expect(s.fighters[0].hp).toBe(hp0);
    const hit = hitsBy0(evs)[0];
    expect(hit.move).toBe('sp_yunshou');
    expect(Math.abs(hit.damage - Math.trunc((base.damage * 120) / 100))).toBeLessThanOrEqual(1);
  });

  it('通臂劈（623P）：耐 30 + 敏 20 才有，大师马没有', () => {
    expect(build().stats.end).toBeGreaterThanOrEqual(30);
    const boss = BOSS_KITS.find((k) => k.id === 'ma_dashuai')!;
    expect(loadoutBuild(boss.loadout, undefined, 'taichi').specials).not.toContain('sp_tongbi');
  });

  it('通臂劈对空：跳过来的对手被挑上天；起手无敌，跳攻打不中', () => {
    // 对手从远处往前跳，下落时出跳重脚；P1 在对手快落到头顶时出通臂劈
    let best: Ev[] | null = null;
    for (let at = 0; at < 40 && !best; at++) {
      const s = fight(build(), dummy(), 200);
      const evs = run(s, 90, (f) => TONGBI[f - at] ?? 0, (f) => (f === 0 ? IN.UP | IN.LEFT : f > 10 && f < 14 ? IN.HK : 0));
      const mine = hitsBy0(evs);
      if (mine[0]?.move === 'sp_tongbi' && !evs.some((e) => e.kind === 'hit' && e.attacker === 1)) {
        best = evs;
        expect(s.fighters[1].state === 'airHit' || s.fighters[1].state === 'knockdown' || s.fighters[1].y > 0).toBe(true);
      }
    }
    expect(best).not.toBeNull();
  });
});
