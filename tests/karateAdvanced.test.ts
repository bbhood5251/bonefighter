import { describe, expect, it } from 'vitest';
import { KITS } from '../src/data/kits';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import { BASE_BUILD, type FighterBuild } from '../src/logic/build';
import { MOVES, moveTotal } from '../src/data/moves';
import { CLIPS } from '../src/render/animations';
import { poseFighter } from '../src/render/fighterPose';
import { limbTip } from '../src/render/ik';
import { STANCES } from '../src/render/stances';

// 空手道的两个进阶技（炎拳凑得齐）：
// 回受 214P（空手道 + 魔 14 + 敏 15 + 力 20）：架一秒吸收打击和飞行道具（最多两下），然后推出大波动，每吸一下 +50% 伤害。
// 骨头踢 214K（空手道 + 力 22 + 敏 15）：跳起飞踢、全程有判定、高击飞；飞着挨打只吃轻拳硬直、不倒地。

const flame = KITS.find((k) => k.id === 'flame')!;
const flameBuild = () => loadoutBuild(flame.loadout, undefined, flame.stance);

function fight(p1: FighterBuild, p2: FighterBuild, gap: number) {
  const s = createGame([p1, p2]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

const L = IN.LEFT;
const D = IN.DOWN;
/** 214P / 214K（面朝右） */
const MAWASHI = [D, D | L, L | IN.LP];
const BONEKICK = [D, D | L, L | IN.LK];
/** P2 面朝左：236P 是下、下左、左 */
const P2_FIREBALL = [D, D | L, L | IN.LP];

type Ev = { kind: string; attacker: number; damage: number; combo: number; move?: string; frame: number };

/** 跑 n 帧，p1 / p2 是按帧给的输入（超出就是 0），收集事件 */
function run(s: ReturnType<typeof fight>, n: number, p1: (f: number) => number, p2: (f: number) => number = () => 0): Ev[] {
  const evs: Ev[] = [];
  for (let f = 0; f < n; f++) {
    step(s, [p1(f), p2(f)]);
    for (const e of s.events) evs.push({ kind: e.kind, attacker: e.attacker, damage: e.damage, combo: e.combo, move: e.move, frame: f });
  }
  return evs;
}
const seq = (keys: number[]) => (f: number) => keys[f] ?? 0;

describe('回受', () => {
  it('炎拳解锁回受和骨头踢；不满足条件的没有', () => {
    const b = flameBuild();
    expect(b.specials).toContain('sp_mawashi');
    expect(b.specials).toContain('sp_bonekick');
    const bare = itemsBuild([], [], [], 'karate');
    expect(bare.specials).not.toContain('sp_mawashi');
    expect(bare.specials).not.toContain('sp_bonekick');
  });

  it('什么都没吸到：架满一秒才推出波动，打到身前两个身位', () => {
    const s = fight(flameBuild(), flameBuild(), 200);
    const hp0 = s.fighters[1].hp;
    const evs = run(s, 110, seq(MAWASHI));
    const hit = evs.find((e) => e.kind === 'hit' && e.attacker === 0);
    expect(hit?.move).toBe('sp_mawashi');
    // 第 2 帧按完指令出招，第 65 帧放出波动，飞一小段才打到
    expect(hit!.frame).toBeGreaterThanOrEqual(66);
    expect(s.fighters[1].hp).toBe(hp0 - hit!.damage);
  });

  it('吸收一发波动：自己不掉血，推出去的波动伤害 +50%', () => {
    const base = run(fight(flameBuild(), flameBuild(), 200), 110, seq(MAWASHI)).find((e) => e.kind === 'hit' && e.attacker === 0)!.damage;
    const s = fight(flameBuild(), flameBuild(), 200);
    const hp0 = s.fighters[0].hp;
    const evs = run(s, 110, seq(MAWASHI), seq(P2_FIREBALL));
    expect(evs.filter((e) => e.kind === 'parry' && e.attacker === 1)).toHaveLength(1);
    expect(s.fighters[0].hp).toBe(hp0);
    const hit = evs.find((e) => e.kind === 'hit' && e.attacker === 0)!;
    expect(hit.move).toBe('sp_mawashi');
    expect(Math.abs(hit.damage - Math.trunc((base * 3) / 2))).toBeLessThanOrEqual(1);
  });

  it('吸到一下马上出手（不用等满一秒），伤害 +50%', () => {
    const base = run(fight(flameBuild(), flameBuild(), 200), 110, seq(MAWASHI)).find((e) => e.kind === 'hit' && e.attacker === 0)!.damage;
    const s = fight(flameBuild(), flameBuild(), 70);
    const hp0 = s.fighters[0].hp;
    // P2 贴身按一下轻拳
    const evs = run(s, 60, seq(MAWASHI), (f) => (f === 4 ? IN.LP : 0));
    const absorbed = evs.filter((e) => e.kind === 'parry' && e.attacker === 1);
    expect(absorbed).toHaveLength(1);
    expect(s.fighters[0].hp).toBe(hp0);
    const hit = evs.find((e) => e.kind === 'hit' && e.attacker === 0)!;
    expect(hit.move).toBe('sp_mawashi');
    // 吸到之后：顿帧过去后 5 帧推出波动
    expect(hit.frame).toBeLessThanOrEqual(absorbed[0].frame + 16);
    expect(hit.frame).toBeLessThan(30);
    expect(Math.abs(hit.damage - Math.trunc((base * 3) / 2))).toBeLessThanOrEqual(1);
  });

  it('射程无限：隔着大半个场地也打得到', () => {
    const s = fight(flameBuild(), flameBuild(), 650);
    const evs = run(s, 160, seq(MAWASHI));
    expect(evs.find((e) => e.kind === 'hit' && e.attacker === 0)?.move).toBe('sp_mawashi');
  });

  it('大波动不会被对手的飞行道具抵消：撞掉对方的波动，接着飞过去打中', () => {
    const s = fight(flameBuild(), flameBuild(), 450);
    const hp0 = s.fighters[0].hp;
    // 对手等回受快出手了才放波动，波动在半路撞上大波动（不会被吸收）
    const evs = run(s, 160, seq(MAWASHI), (f) => P2_FIREBALL[f - 58] ?? 0);
    expect(evs.some((e) => e.kind === 'parry')).toBe(false);
    expect(evs.some((e) => e.kind === 'clash')).toBe(true);
    expect(evs.find((e) => e.kind === 'hit' && e.attacker === 0)?.move).toBe('sp_mawashi');
    expect(s.fighters[0].hp).toBe(hp0);
  });
});

describe('骨头踢', () => {
  it('跳起飞踢：打中把人高高踢上天，自己先落地、还能追打', () => {
    const s = fight(flameBuild(), itemsBuild([], []), 160);
    let hitAt = -1;
    let backAt = -1;
    for (let f = 0; f < 90; f++) {
      step(s, [BONEKICK[f] ?? 0, 0]);
      if (hitAt < 0 && s.events.some((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'sp_bonekick')) hitAt = f;
      if (hitAt >= 0 && backAt < 0 && s.fighters[0].state === 'idle') backAt = f;
      if (hitAt >= 0 && backAt >= 0) break;
    }
    expect(hitAt).toBeGreaterThan(0);
    expect(backAt).toBeGreaterThan(hitAt);
    // 自己能动的时候对手还在天上
    expect(s.fighters[1].state).toBe('airHit');
    expect(s.fighters[1].y).toBeGreaterThan(60 * SUB);
  });

  it('起跳前先蹲一下：轻拳打中后取消出骨头踢接不上（对手先缓过来）', () => {
    const s = fight(flameBuild(), itemsBuild([], []), 70);
    // 轻拳，打中后马上搓 214K（取消）
    const keys = [IN.LP, 0, 0, D, D | L, L | IN.LK];
    const evs = run(s, 60, seq(keys));
    const jab = evs.find((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 's_lp');
    expect(jab).toBeDefined();
    // 骨头踢照样打中，但对手在它打到之前已经缓过来了：算新的一下，不是连段
    const kick = evs.find((e) => e.kind === 'hit' && e.attacker === 0 && e.move === 'sp_bonekick');
    expect(kick).toBeDefined();
    expect(kick!.combo).toBe(1);
  });

  it('在最高点挨打：硬直完了人还在半空就接着往下落，不会悬空站着', () => {
    const s = fight(flameBuild(), itemsBuild([], []), 400);
    // 跳到最高点（往上的速度没了）再挨打
    let f = 0;
    for (; f < 40; f++) {
      step(s, [BONEKICK[f] ?? 0, 0]);
      if (s.fighters[0].y > 0 && s.fighters[0].vy <= 0) break;
    }
    const a = s.fighters[0];
    expect(a.move?.id).toBe('sp_bonekick');
    // 放到更高的地方（轻的构成重力小、落得慢，线上旧版跳得高）：落地要的时间比 13 帧硬直长
    a.y = 90 * SUB;
    s.fighters[1].x = a.x + 30 * SUB;
    s.fighters[1].facing = -1;
    s.fighters[1].state = 'attack';
    s.fighters[1].move = { id: 's_hp', frame: 7, contact: false, hit: false, armored: false };
    // 自己的判定框够不着贴身的人，只挨打；对手打完别再动
    let hurt = false;
    for (let t = 0; t < 80; t++) {
      step(s, [0, 0]);
      if (s.events.some((e) => e.kind === 'hit' && e.attacker === 1)) hurt = true;
      const me = s.fighters[0];
      // 只有空中状态（跳、受击硬直、被打飞）可以离地
      if (me.y > 0) expect(['air', 'hitstun', 'airHit'], `t${t} ${me.state} y${me.y}`).toContain(me.state);
    }
    expect(hurt).toBe(true);
    expect(s.fighters[0].y).toBe(0);
    expect(['idle', 'crouch']).toContain(s.fighters[0].state);
  });

  it('飞着挨打不倒地：只吃一记轻拳的硬直，落下来接着能动', () => {
    const s = fight(flameBuild(), itemsBuild([], []), 400);
    // 起跳到半空再把对手挪到跟前、让他出站重拳（升得比踢的判定快）
    for (let f = 0; f < 15; f++) step(s, [BONEKICK[f] ?? 0, 0]);
    expect(s.fighters[0].y).toBeGreaterThan(0);
    expect(s.fighters[0].move?.id).toBe('sp_bonekick');
    const a = s.fighters[0];
    s.fighters[1].x = a.x + 30 * SUB;
    s.fighters[1].facing = -1;
    // 直接把站重拳塞给对手、已经到判定帧
    s.fighters[1].state = 'attack';
    s.fighters[1].move = { id: 's_hp', frame: 7, contact: false, hit: false, armored: false };
    const hp0 = s.fighters[0].hp;
    let hurt = false;
    const states = new Set<string>();
    for (let f = 0; f < 60; f++) {
      step(s, [0, 0]);
      if (s.events.some((e) => e.kind === 'hit' && e.attacker === 1)) hurt = true;
      states.add(s.fighters[0].state);
    }
    expect(hurt).toBe(true);
    expect(s.fighters[0].hp).toBeLessThan(hp0);
    expect(states.has('hitstun')).toBe(true);
    expect(states.has('airHit')).toBe(false);
    expect(states.has('knockdown')).toBe(false);
    expect(s.fighters[0].y).toBe(0);
    expect(s.fighters[0].state).toBe('idle');
  });

  it('空中姿势照参考图：身体转向镜头，抬起的那只脚在判定框里（所有站姿一样）', () => {
    const m = MOVES.sp_bonekick;
    expect(CLIPS.sp_bonekick.length).toBe(moveTotal(m));
    const box = m.hitboxes[0];
    const base = createGame().fighters[0];
    for (const st of STANCES) {
      for (const frame of [m.startup - 1, m.startup + 8, m.startup + 20]) {
        const f = { ...base, state: 'air' as const, y: 40 * SUB, move: { id: m.id, frame, contact: false, hit: false, armored: false } };
        const fp = poseFighter(f, BASE_BUILD, st);
        const t = limbTip(fp.sk, 'leg_L');
        const x = t.x + fp.px;
        const y = fp.py - t.y;
        const label = `${st.id} f${frame} (${x.toFixed(1)}, ${y.toFixed(1)})`;
        expect(x, label).toBeGreaterThanOrEqual(box.x);
        expect(x, label).toBeLessThanOrEqual(box.x + box.w);
        expect(y, label).toBeGreaterThanOrEqual(box.y);
        expect(y, label).toBeLessThanOrEqual(box.y + box.h);
        // 脚抬得比胯高（胯在空中离脚底 72 像素）
        expect(y, label).toBeGreaterThan(110);
        expect(fp.yaw, label).toBeGreaterThan(20);
        // 站姿平时朝镜头转开的角度会叠上去（重装 47°），不能转太正：朝前的腿会画得很短
        expect(fp.yaw, label).toBeLessThan(50);
      }
    }
  });
});
