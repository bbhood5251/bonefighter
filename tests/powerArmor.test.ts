import { describe, expect, it } from 'vitest';
import { resolveSound } from '../src/audio/resolve';
import { MOVES } from '../src/data/moves';
import { KITS } from '../src/data/kits';
import { WEIGHT_LIMIT, moveOf, withOverload, withWeight } from '../src/logic/build';
import { brokenBuild, brokenMask } from '../src/logic/gear';
import { carryRelief, getAllItems, itemsBuild, itemsStats, loadoutBuild, loadoutItems, sanitizeItem } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, jetCharges, step } from '../src/logic/sim';

// 钢誓动力甲：一整套重甲，背包（jet）提供二段跳。

const kit = KITS.find((k) => k.id === 'power')!;

describe('钢誓动力甲', () => {
  it('全套是重甲：体力高、力量高、敏捷略低，重量正好不超', () => {
    const b = loadoutBuild(kit.loadout);
    expect(b.stats.wgt).toBe(WEIGHT_LIMIT);
    expect(b.stats.end).toBeGreaterThanOrEqual(34);
    expect(b.stats.str).toBeGreaterThanOrEqual(20);
    expect(b.stats.agi).toBeLessThan(10);
    expect(b.maxHp).toBeGreaterThan(1200);
    expect(b.passives).toEqual(expect.arrayContaining(['jet_jump', 'armor', 'auto_heal', 'auto_missile', 'auto_shield', 'auto_repair']));
    // 背包是喷射跳，不是羽翼的翻身二段跳
    expect(b.passives).not.toContain('double_jump');
  });

  describe('动力背包的助力：减其他装备 30% 的重量', () => {
    const byId = (id: string) => getAllItems().find((it) => it.id === id)!;
    const withBack = (ids: (string | undefined)[], back?: string) => {
      const items = ids.filter((x): x is string => !!x).map(byId).filter((it) => it.slot !== 'back');
      return back ? [...items, byId(back)] : items;
    };
    const kitIds = (id: string) => Object.values(KITS.find((k) => k.id === id)!.loadout);

    it('全套动力甲：背上背包正好 50，不背反而超重', () => {
      const ids = kitIds('power');
      expect(itemsStats(withBack(ids)).wgt).toBeGreaterThan(WEIGHT_LIMIT);
      expect(itemsStats(withBack(ids, 'pa_jumppack')).wgt).toBe(WEIGHT_LIMIT);
      expect(carryRelief(withBack(ids, 'pa_jumppack'))).toBe(13);
    });

    it('轻装背动力背包只会更重；在所有成套配装里，动力甲背它减得最多', () => {
      const gain = (id: string) => itemsStats(withBack(kitIds(id))).wgt - itemsStats(withBack(kitIds(id), 'pa_jumppack')).wgt;
      const gains = KITS.map((k) => [k.id, gain(k.id)] as const);
      const best = Math.max(...gains.map(([, g]) => g));
      expect(gain('power')).toBe(best);
      expect(gain('power')).toBeGreaterThan(0);
      expect(itemsStats([byId('boots_wind'), byId('pa_jumppack')]).wgt).toBeGreaterThan(itemsStats([byId('boots_wind')]).wgt);
    });

    it('自定义装备的助力有上限，负数丢掉', () => {
      const pack = byId('pa_jumppack');
      expect(sanitizeItem({ ...pack, carry: 999 }).carry).toBe(50);
      expect(sanitizeItem({ ...pack, carry: -5 }).carry).toBeUndefined();
    });
  });

  it('只穿动力背包也能喷射跳；空中再按上真的再跳一次，比羽翼的二段跳略高', () => {
    const pack = getAllItems().find((it) => it.id === 'pa_jumppack')!;
    const b = itemsBuild([pack], []);
    expect(b.passives).toContain('jet_jump');
    const s = createGame([b, itemsBuild([], [])]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[1].x = s.fighters[0].x + 300 * SUB;
    for (let t = 0; t < 14; t++) step(s, [t < 2 ? IN.UP : 0, 0]);
    const vyBefore = s.fighters[0].vy;
    step(s, [IN.UP, 0]);
    expect(s.fighters[0].airJumped).toBe(true);
    expect(s.fighters[0].vy).toBeGreaterThan(vyBefore);
    expect(s.fighters[0].vy).toBe(Math.trunc((b.jumpVy * 95) / 100));
  });

  describe('喷射冲刺', () => {
    const pack = () => itemsBuild([getAllItems().find((it) => it.id === 'pa_jumppack')!], []);
    const wings = () => itemsBuild([getAllItems().find((it) => it.id === 'wings')!], []);
    /** 原地起跳，第 t0 帧起在空中按 inputs（面朝右）。返回每帧的 [x, y]（像素） */
    function airborne(b: ReturnType<typeof pack>, inputs: number[], t0 = 10, frames = 40) {
      const s = createGame([b, itemsBuild([], [])]);
      s.phase = 'fight';
      s.phaseFrame = 100;
      s.fighters[1].x = s.fighters[0].x + 400 * SUB;
      const x0 = s.fighters[0].x;
      const track: [number, number][] = [];
      for (let t = 0; t < frames; t++) {
        step(s, [t < 2 ? IN.UP : (inputs[t - t0] ?? 0), 0]);
        track.push([(s.fighters[0].x - x0) / SUB, s.fighters[0].y / SUB]);
      }
      return { s, track };
    }
    const FWD2 = [IN.RIGHT, 0, IN.RIGHT];
    const BACK2 = [IN.LEFT, 0, IN.LEFT];

    it('空中前前：悬空向前平飞一段', () => {
      const { s, track } = airborne(pack(), FWD2);
      expect(s.fighters[0].jetDir).toBe(1);
      // 冲刺那几帧高度不变、x 一直往前
      const start = 13;
      const ys = track.slice(start, start + 10).map(([, y]) => y);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1);
      expect(track[start + 10][0] - track[start][0]).toBeGreaterThan(60);
    });

    it('空中后后：向后冲，比前冲短', () => {
      const fwd = airborne(pack(), FWD2);
      const back = airborne(pack(), BACK2);
      expect(back.s.fighters[0].jetDir).toBe(-1);
      const dist = (r: typeof fwd) => r.track[25][0] - r.track[12][0];
      expect(dist(back)).toBeLessThan(0);
      expect(-dist(back)).toBeLessThan(dist(fwd));
    });

    it('冲刺和向上喷射共用一次：冲过之后再按上没用', () => {
      const { s } = airborne(pack(), [...FWD2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, IN.UP]);
      expect(s.fighters[0].jetDir).toBe(1);
      expect(s.fighters[0].vy).toBeLessThan(0);
    });

    it('冲刺途中可以出空中攻击', () => {
      const { s } = airborne(pack(), [...FWD2, 0, IN.HP], 10, 16);
      expect(s.fighters[0].move?.id).toBe('j_hp');
      expect(s.fighters[0].jetDash).toBeGreaterThan(0);
    });

    it('羽翼的二段跳不会冲刺', () => {
      const { s } = airborne(wings(), FWD2);
      expect(s.fighters[0].airJumped).toBe(false);
    });
  });

  it('起跳是推进器的声音', () => {
    const items = loadoutItems(kit.loadout).map((it) => ({ slot: it.slot, tags: it.tags, name: it.name }));
    expect(resolveSound('jump', items).id).toBe('jump_jet');
  });
});

describe('动力甲的科技技能：肩炮、腕炮、过载', () => {
  const byId = (id: string) => getAllItems().find((it) => it.id === id)!;
  const PA = ['pa_helm', 'pa_chest', 'pa_pauldron', 'pa_gauntlet', 'pa_greaves', 'pa_boots', 'pa_jumppack'];
  const pa = (...drop: string[]) => itemsBuild(PA.filter((id) => !drop.includes(id)).map(byId), []);
  const naked = () => itemsBuild([], []);
  /** 开打：P1 在左面朝右，两人隔 gap 像素 */
  function fight(b0 = pa(), b1 = naked(), gap = 300) {
    const s = createGame([b0, b1]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[1].x = s.fighters[0].x + gap * SUB;
    return s;
  }
  const run = (s: ReturnType<typeof fight>, seq: number[]) => {
    for (const v of seq) step(s, [v, 0]);
  };
  const D = IN.DOWN;
  const QCF = (b: number) => [D, D, D | IN.RIGHT, D | IN.RIGHT, IN.RIGHT, IN.RIGHT | b];
  const QCB = (b: number) => [D, D, D | IN.LEFT, D | IN.LEFT, IN.LEFT, IN.LEFT | b];
  const idle = (n: number) => new Array<number>(n).fill(0);

  it('全套解锁三个技能，肩甲和拳套带科技：一键技能槽开满', () => {
    const b = loadoutBuild(kit.loadout);
    expect(b.specials).toEqual(expect.arrayContaining(['sp_shoulder_cannon', 'sp_overload']));
    expect(b.normals.stand.HP).toBe('s_hp_wrist');
    expect(b.quickSlots).toBe(4);
  });

  it('门槛：肩炮要肩甲 + 重型 3；腕炮要拳套 + 重型 4 + 喷射；过载要背包 + 重型 4', () => {
    expect(itemsBuild([byId('pa_pauldron'), byId('pa_helm')], []).specials).not.toContain('sp_shoulder_cannon');
    expect(itemsBuild([byId('pa_pauldron'), byId('pa_helm'), byId('pa_chest')], []).specials).toContain('sp_shoulder_cannon');
    // 少一件重型：腕炮、过载都没有，肩炮还在
    const three = pa('pa_greaves');
    expect(three.specials).toContain('sp_shoulder_cannon');
    expect(three.specials).not.toContain('sp_overload');
    expect(three.moveData[three.normals.stand.HP]?.extraShot).toBeUndefined();
    // 没背包：没有喷射，腕炮和过载都没有
    const noPack = pa('pa_jumppack');
    expect(noPack.specials).not.toContain('sp_overload');
    expect(noPack.moveData[noPack.normals.stand.HP]?.extraShot).toBeUndefined();
  });

  it('肩炮：236P 连射两枚小导弹，打中远处的对手（蹲着也打得到）', () => {
    const s = fight(pa(), naked(), 320);
    run(s, QCF(IN.LP));
    expect(s.fighters[0].move?.id).toBe('sp_shoulder_cannon');
    const hp = s.fighters[1].hp;
    let shots = 0;
    for (let t = 0; t < 70; t++) {
      step(s, [0, IN.DOWN]);
      shots = Math.max(shots, s.projectiles.length);
    }
    expect(shots).toBe(2);
    expect(s.fighters[1].hp).toBeLessThan(hp);
  });

  it('腕炮：站重拳够不着的距离，喷射照样打中；喷射不占飞行道具名额', () => {
    // 隔 190 像素：站重拳（连踏步）打空
    const plain = fight(pa('pa_jumppack'), naked(), 190);
    run(plain, [IN.HP, ...idle(40)]);
    expect(plain.fighters[1].hp).toBe(plain.builds[1].maxHp);
    const s = fight(pa(), naked(), 190);
    run(s, [IN.HP]);
    let blast = false;
    for (let t = 0; t < 40; t++) {
      step(s, [0, 0]);
      if (s.events.some((e) => e.kind === 'hit' && e.move === 'fx_wrist_blast')) blast = true;
    }
    expect(blast).toBe(true);
    expect(s.fighters[1].hp).toBeLessThan(s.builds[1].maxHp);
    // 肩炮的导弹还在飞的时候，拳风照样喷得出来
    const s2 = fight(pa(), naked(), 600);
    run(s2, [...QCF(IN.LP), ...idle(42)]);
    expect(s2.projectiles.some((p) => p.moveId === 'sp_shoulder_cannon')).toBe(true);
    run(s2, [IN.HP, ...idle(13)]);
    expect(s2.projectiles.some((p) => p.moveId === 'fx_wrist_blast')).toBe(true);
  });

  it('腕炮：打中的话喷射是第二下（连段）', () => {
    const s = fight(pa(), naked(), 90);
    const combos: number[] = [];
    for (let t = 0; t < 40; t++) {
      step(s, [t === 0 ? IN.HP : 0, 0]);
      combos.push(...s.events.filter((e) => e.kind === 'hit').map((e) => e.combo));
    }
    expect(combos).toEqual([1, 2]);
  });

  it('过载：214P 花一格能量，20 秒内移动速度按一半重量算，然后换回来', () => {
    const s = fight(pa(), naked(), 300);
    const before = s.builds[0];
    // 没能量：出不来
    run(s, [...QCB(IN.LP), ...idle(20)]);
    expect(s.fighters[0].overload ?? 0).toBe(0);
    s.fighters[0].meter = 1000;
    run(s, [...QCB(IN.LP), ...idle(20)]);
    expect(s.fighters[0].meter).toBe(0);
    expect(s.fighters[0].overload).toBeGreaterThan(1100);
    expect(s.builds[0].speedPct).toBeGreaterThan(before.speedPct);
    expect(s.builds[0].runSpeed).toBeGreaterThan(before.runSpeed);
    expect(s.builds[0].walkFwd).toBeGreaterThan(before.walkFwd);
    // 重量本身不变：跳跃、重力、被推、被打飞照旧
    expect(s.builds[0].jumpPct).toBe(before.jumpPct);
    expect(s.builds[0].jumpVy).toBe(before.jumpVy);
    expect(s.builds[0].gravity).toBe(before.gravity);
    expect(s.builds[0].pushTakenPct).toBe(before.pushTakenPct);
    expect(s.builds[0].launchTakenPct).toBe(before.launchTakenPct);
    // 面板上的重量不变
    expect(s.builds[0].stats.wgt).toBe(before.stats.wgt);
    run(s, idle(1200));
    expect(s.fighters[0].overload ?? 0).toBe(0);
    expect(s.builds[0].speedPct).toBe(before.speedPct);
    expect(s.builds[0].gravity).toBe(before.gravity);
  });

  it('过载：越重提速越明显', () => {
    const heavy = loadoutBuild(kit.loadout);
    const light = itemsBuild([byId('pa_jumppack')], []);
    expect(heavy.stats.wgt).toBeGreaterThan(light.stats.wgt);
    const gain = (b: typeof heavy) => withOverload(b, 50).runSpeed - b.runSpeed;
    expect(gain(heavy)).toBeGreaterThan(gain(light));
    expect(gain(light)).toBeGreaterThanOrEqual(0);
    // 换回来就是原样
    expect(withWeight(withOverload(heavy, 50), heavy.stats.wgt)).toEqual(heavy);
  });

  it('过载结束：各部位回复 20% 耐久，打坏的修回来、技能也回来', () => {
    const s = fight(pa(), naked(), 300);
    s.fighters[0].meter = 1000;
    run(s, [...QCB(IN.LP), ...idle(20)]);
    expect(s.fighters[0].overload).toBeGreaterThan(0);
    const max = s.builds[0].gear!.max;
    const back = 2; // 后背（喷射背包）：绑着过载
    // 后背打坏、躯干半血
    s.gear[0][back] = 0;
    s.gear[0][1] = Math.trunc(max[1] / 2);
    const broken = brokenBuild(s.builds[0].gear!, brokenMask(s.builds[0].gear!, s.gear[0]))!;
    broken.gear = s.builds[0].gear;
    s.builds[0] = withOverload(broken, 50);
    expect(s.builds[0].specials).not.toContain('sp_overload');
    let repaired = false;
    for (let t = 0; t < 1200 && !repaired; t++) {
      // 周期类的自动修复先不算（每帧把计时清掉），这里只看过载结束的那一次
      s.fighters[0].auto = undefined;
      step(s, [0, 0]);
      repaired = s.events.some((e) => e.kind === 'repair' && e.attacker === 0);
    }
    expect(repaired).toBe(true);
    expect(s.gear[0][back]).toBe(Math.trunc(max[back] / 5));
    expect(s.gear[0][1]).toBe(Math.min(max[1], Math.trunc(max[1] / 2) + Math.trunc(max[1] / 5)));
    expect(s.gear[0][0]).toBe(max[0]);
    expect(s.builds[0].specials).toContain('sp_overload');
  });

  it('腕炮替换站重拳（不管什么站姿），蹲 / 跳重拳不变', () => {
    const b = pa();
    expect(moveOf(b, b.normals.stand.HP).extraShot?.move).toBe('fx_wrist_blast');
    for (const stance of ['boxing', 'ninja', 'heavy']) {
      expect(itemsBuild(PA.map(byId), [], undefined, stance).normals.stand.HP, stance).toBe('s_hp_wrist');
      // 没有腕炮（不背喷气）时是站姿自己的站重拳
      expect(itemsBuild(PA.filter((id) => id !== 'pa_jumppack').map(byId), [], undefined, stance).normals.stand.HP, stance).not.toBe('s_hp_wrist');
    }
    expect(moveOf(b, b.normals.crouch.HP).extraShot).toBeUndefined();
    expect(moveOf(b, b.normals.air.HP).extraShot).toBeUndefined();
  });

  it('过载中被打坏装备：换上的构成照样提速', () => {
    const s = fight(pa(), itemsBuild([byId('claws')], []), 70);
    s.fighters[0].meter = 1000;
    run(s, [...QCB(IN.LP), ...idle(30)]);
    const fast = s.builds[0].speedPct;
    s.gear[0][5] = 1; // feet（战靴）快坏了：P2 扫一下腿
    s.fighters[1].x = s.fighters[0].x + 70 * SUB;
    for (let t = 0; t < 30; t++) step(s, [0, t === 0 ? IN.DOWN | IN.LK : IN.DOWN]);
    expect(s.gear[0][5]).toBe(0);
    expect(fast).toBeGreaterThan(0);
    expect(s.builds[0].runSpeed).toBeGreaterThan(withWeight(s.builds[0], s.builds[0].stats.wgt).runSpeed);
  });
});

describe('科技属性、受身、起身无敌', () => {
  const byId = (id: string) => getAllItems().find((it) => it.id === id)!;
  const PA = ['pa_helm', 'pa_chest', 'pa_pauldron', 'pa_gauntlet', 'pa_greaves', 'pa_boots', 'pa_jumppack'];
  const build = (ids: string[]) => itemsBuild(ids.map(byId), []);
  const naked = () => itemsBuild([], []);
  function fight(b0: ReturnType<typeof naked>, b1: ReturnType<typeof naked>, gap: number) {
    const s = createGame([b0, b1]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[1].x = s.fighters[0].x + gap * SUB;
    return s;
  }
  /** P1 被打飞到半空、往后飞 */
  function launched(s: ReturnType<typeof fight>) {
    const f = s.fighters[0];
    f.state = 'airHit';
    f.stateFrame = 0;
    f.y = 80 * SUB;
    f.vy = 0;
    f.vx = -300;
  }

  it('动力甲全套科技 10，背包 +3；没穿科技装备是 0', () => {
    expect(build(PA).stats.tech).toBe(10);
    expect(byId('pa_jumppack').stats.tech).toBe(3);
    expect(naked().stats.tech).toBe(0);
  });

  it('受身：动力靴 + 科技 5 才有', () => {
    expect(build(PA).passives).toContain('air_tech');
    // 靴 1 + 背包 3 + 胸甲 2 = 6
    expect(build(['pa_boots', 'pa_jumppack', 'pa_chest']).passives).toContain('air_tech');
    // 不背背包：靴 1 + 胸甲 2 + 头 1 = 4
    expect(build(['pa_boots', 'pa_chest', 'pa_helm']).passives).not.toContain('air_tech');
    // 科技够、没穿动力靴
    expect(build(PA.filter((id) => id !== 'pa_boots')).passives).not.toContain('air_tech');
  });

  it('受身：落地前按键，落地翻滚起身，不倒地；不按照常倒地', () => {
    const s = fight(build(PA), naked(), 300);
    launched(s);
    const x0 = s.fighters[0].x;
    const states = new Set<string>();
    let ukemi = false;
    for (let t = 0; t < 60; t++) {
      step(s, [t === 2 ? IN.LP : 0, 0]);
      states.add(s.fighters[0].state);
      if (s.events.some((e) => e.kind === 'ukemi' && e.attacker === 0)) ukemi = true;
    }
    expect(ukemi).toBe(true);
    expect(states.has('knockdown')).toBe(false);
    expect(s.fighters[0].state).toBe('idle');
    // 顺着被打飞的方向滚开
    expect(s.fighters[0].x).toBeLessThan(x0);

    const plain = fight(build(PA), naked(), 300);
    launched(plain);
    let down = false;
    for (let t = 0; t < 40; t++) {
      step(plain, [0, 0]);
      if (plain.fighters[0].state === 'knockdown') down = true;
    }
    expect(down).toBe(true);
    // 没有受身的配装按键也没用
    const none = fight(naked(), naked(), 300);
    launched(none);
    let down2 = false;
    for (let t = 0; t < 40; t++) {
      step(none, [t === 2 ? IN.LP : 0, 0]);
      if (none.fighters[0].state === 'knockdown') down2 = true;
    }
    expect(down2).toBe(true);
  });

  it('起身无敌：起身后几帧压制的轻拳打不到，起身投不会被打断', () => {
    for (let k = 0; k < 8; k++) {
      const s = fight(naked(), naked(), 60);
      s.fighters[0].state = 'getup';
      s.fighters[0].stateFrame = 20;
      s.fighters[0].stun = 1;
      let p1Hit = false;
      let grabbed = false;
      for (let t = 0; t < 30; t++) {
        // P2 在不同的时机压制轻拳；P1 一能动就投
        const p2 = t === k ? IN.LP : 0;
        const p1 = t === 1 ? IN.LP | IN.LK : 0;
        step(s, [p1, p2]);
        if (s.events.some((e) => e.kind === 'hit' && e.attacker === 1)) p1Hit = true;
        if (s.events.some((e) => e.kind === 'grab' && e.attacker === 0)) grabbed = true;
      }
      expect({ k, p1Hit }).toEqual({ k, p1Hit: false });
      expect({ k, grabbed }).toEqual({ k, grabbed: true });
    }
  });

  it('起身无敌：出投技以外的招就没了', () => {
    const s = fight(naked(), naked(), 300);
    s.fighters[0].state = 'getup';
    s.fighters[0].stun = 1;
    step(s, [0, 0]);
    expect(s.fighters[0].wakeInv).toBeGreaterThan(0);
    step(s, [IN.LP, 0]);
    expect(s.fighters[0].wakeInv).toBe(0);
  });
});

describe('喷气腿甲、天地摔', () => {
  const byId = (id: string) => getAllItems().find((it) => it.id === id)!;
  const PA = ['pa_helm', 'pa_chest', 'pa_pauldron', 'pa_gauntlet', 'pa_greaves', 'pa_boots', 'pa_jumppack'];
  const JET = PA.map((id) => (id === 'pa_greaves' ? 'pa_jetgreaves' : id));
  const build = (ids: string[]) => itemsBuild(ids.map(byId), []);
  const naked = () => itemsBuild([], []);
  const R = IN.RIGHT;
  const D = IN.DOWN;
  const L = IN.LEFT;
  const HCB_K = [R, R, D | R, D | R, D, D, D | L, D | L, L, L | IN.LK];
  function fight(b0: ReturnType<typeof naked>, gap = 70) {
    const s = createGame([b0, naked()]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[1].x = s.fighters[0].x + gap * SUB;
    return s;
  }

  it('喷射的次数 = 带喷气的部位数：背包 1、腿甲 1、两件一起 2', () => {
    expect(jetCharges(build(PA))).toBe(1);
    expect(jetCharges(build(['pa_jetgreaves']))).toBe(1);
    expect(jetCharges(build(JET))).toBe(2);
    expect(jetCharges(naked())).toBe(0);
  });

  it('背包 + 喷气腿甲：一跳能喷两次，第三次不行', () => {
    const s = fight(build(JET), 400);
    const f = s.fighters[0];
    step(s, [IN.UP, 0]);
    for (let t = 0; t < 12; t++) step(s, [t < 6 ? IN.UP : 0, 0]);
    expect(f.state).toBe('air');
    const ups: number[] = [];
    for (const at of [0, 8, 16]) {
      for (let t = 0; t < 8; t++) step(s, [t === 0 ? IN.UP : 0, 0]);
      ups.push(f.jetsUsed ?? 0);
      void at;
    }
    expect(ups).toEqual([1, 2, 2]);
    // 只有背包：只能喷一次
    const one = fight(build(PA), 400);
    step(one, [IN.UP, 0]);
    for (let t = 0; t < 12; t++) step(one, [t < 6 ? IN.UP : 0, 0]);
    for (let k = 0; k < 2; k++) for (let t = 0; t < 8; t++) step(one, [t === 0 ? IN.UP : 0, 0]);
    expect(one.fighters[0].jetsUsed).toBe(1);
  });

  it('天地摔：喷气 1 件 + 重量 45 解锁', () => {
    expect(build(PA).specials).toContain('su_skyfall');
    expect(build(JET).specials).toContain('su_skyfall');
    // 不背喷气的：重量够也没有
    expect(build(PA.filter((id) => id !== 'pa_jumppack')).specials).not.toContain('su_skyfall');
    // 只有背包、重量不够
    expect(build(['pa_jumppack', 'pa_chest']).specials).not.toContain('su_skyfall');
  });

  function slam(b0: ReturnType<typeof naked>, meter = 1000): { dmg: number; meter: number; x: number } {
    const s = fight(b0);
    s.fighters[0].meter = meter;
    const x0 = s.fighters[1].x;
    for (let t = 0; t < 200; t++) step(s, [HCB_K[t] ?? 0, 0]);
    return { dmg: s.builds[1].maxHp - s.fighters[1].hp, meter: s.fighters[0].meter, x: s.fighters[1].x - x0 };
  }

  it('天地摔：超必杀，花 1 格能量，伤害很高、往前扔出去；喷射多一次伤害 +20%', () => {
    const one = slam(build(PA));
    const two = slam(build(JET));
    expect(one.dmg).toBeGreaterThan(300);
    // 碎岳投的升级版：只喷一次时伤害和碎岳投一样，多喷一次更高
    expect(MOVES.su_skyfall.damage).toBe(MOVES.su_grave.damage);
    expect(two.dmg).toBeGreaterThan(one.dmg);
    expect(one.meter).toBe(0);
    expect(one.x).toBeGreaterThan(100);
    expect(Math.abs(two.dmg - Math.trunc((one.dmg * 120) / 100))).toBeLessThanOrEqual(1);
    // 没能量用不出来
    expect(slam(build(PA), 0).dmg).toBeLessThan(100); // 没能量用不出来（落到普通的脚）
  });

  it('天地摔：不能拆，摔完对手倒地', () => {
    const s = fight(build(JET));
    s.fighters[0].meter = 1000;
    let down = false;
    for (let t = 0; t < 200; t++) {
      // 被抓的一方一直按拆投
      step(s, [HCB_K[t] ?? 0, t > 20 && t % 2 ? IN.LP | IN.LK : 0]);
      if (s.fighters[1].state === 'knockdown') down = true;
    }
    expect(down).toBe(true);
  });
});
