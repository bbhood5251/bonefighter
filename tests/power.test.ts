import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { KITS, kitLook } from '../src/data/kits';
import { itemsBuild, loadoutBuild } from '../src/equipment/registry';
import { BASE_STATS, computeBuild } from '../src/logic/build';
import { POWER_BASE, POWER_CAPS, POWER_WEIGHTS, cleanCap, mergeCaps, powerOf, powerScore, powerTip } from '../src/logic/power';
import { Netplay, capVerdict, type NetStart } from '../src/net/netplay';
import type { Transport } from '../src/net/transport';

// 战力分：把一套构成折成一个整数。光着身子的标准角色 = 1000；联机房间可以设上限。

const kitBuild = (id: string) => {
  const l = kitLook(KITS.find((k) => k.id === id)!);
  return loadoutBuild(l.loadout, undefined, l.stance, l.body);
};

describe('战力分怎么算', () => {
  it('光着身子的标准角色正好是基准分，没有招式分', () => {
    const p = powerOf(computeBuild(BASE_STATS));
    expect(p.total).toBe(POWER_BASE);
    expect(p.parts.map((x) => x.label)).toEqual(['体', '攻', '速', '招']);
    expect(p.parts[3].score).toBe(0);
    expect(p.parts.reduce((a, x) => a + x.score, 0)).toBe(p.total);
  });

  it('全是整数；同一套算两遍一样', () => {
    for (const k of KITS) {
      const a = powerOf(kitBuild(k.id));
      expect(Number.isInteger(a.total), k.id).toBe(true);
      for (const x of a.parts) expect(Number.isInteger(x.score), k.id).toBe(true);
      expect(powerScore(kitBuild(k.id)), k.id).toBe(a.total);
    }
  });

  it('属性高的分高：加力加攻、加耐加体、加敏加速', () => {
    const part = (stats: typeof BASE_STATS, i: number) => powerOf(computeBuild(stats)).parts[i].score;
    expect(part({ ...BASE_STATS, end: 20 }, 0)).toBeGreaterThan(part(BASE_STATS, 0));
    expect(part({ ...BASE_STATS, str: 20 }, 1)).toBeGreaterThan(part(BASE_STATS, 1));
    expect(part({ ...BASE_STATS, agi: 20 }, 2)).toBeGreaterThan(part(BASE_STATS, 2));
    // 重了变慢，速度分掉
    expect(part({ ...BASE_STATS, wgt: 40 }, 2)).toBeLessThan(part(BASE_STATS, 2));
  });

  it('魔只在会魔法招式时才算进攻击分', () => {
    const noMagic = computeBuild({ ...BASE_STATS, mag: 30 });
    expect(powerOf(noMagic).parts[1].score).toBe(powerOf(computeBuild(BASE_STATS)).parts[1].score);
    const mage = kitBuild('crimson');
    expect(mage.magPct).toBeGreaterThan(100);
    expect(powerOf(mage).parts[1].score).toBe(mage.dmgPct * POWER_WEIGHTS.dmg + (mage.magPct - 100) * POWER_WEIGHTS.magic);
  });

  it('招式分：必杀、超必杀、特殊技、被动……各按各的权重，解锁得多分就高', () => {
    const b = computeBuild(BASE_STATS);
    const base = powerOf(b).parts[3].score;
    const W = POWER_WEIGHTS;
    expect(powerOf({ ...b, specials: ['sp_fireball'] }).parts[3].score - base).toBe(W.special);
    // 超必杀按耗几格能量算
    expect(powerOf({ ...b, specials: ['su_burst'] }).parts[3].score - base).toBe(W.super);
    expect(powerOf({ ...b, specials: ['su_ultimate'] }).parts[3].score - base).toBe(W.super * 2);
    expect(powerOf({ ...b, passives: ['armor', 'auto_heal'] }).parts[3].score - base).toBe(W.passive * 2);
    expect(powerOf({ ...b, quickSlots: 2 }).parts[3].score - base).toBe(W.quick * 2);
    expect(powerOf({ ...b, normals: { ...b.normals, stand: { ...b.normals.stand, HP: 's_hp_sword' } } }).parts[3].score - base).toBe(W.normal);
    expect(W.super).toBeGreaterThan(W.special);
    expect(W.special).toBeGreaterThan(W.command);
    expect(W.command).toBeGreaterThan(W.chain);
  });

  it('内置九套都比光着身子强得多，彼此差距不离谱（最高不到最低的 1.4 倍）', () => {
    // 'azure_cut' 是位图裁剪的试验角色（只有躯体 / 脸 / 头发的位图，没有立绘、表情、45 度矢量图和成套装备），不按内置套装的标准查
    const scores = KITS.filter((k) => k.id !== 'azure_cut').map((k) => powerScore(kitBuild(k.id)));
    for (const s of scores) expect(s).toBeGreaterThan(POWER_BASE + 400);
    expect(Math.max(...scores)).toBeLessThan(Math.min(...scores) * 1.4);
  });

  it('悬停说明里有总分、分项和基准', () => {
    const tip = powerTip(powerOf(computeBuild(BASE_STATS)));
    expect(tip).toContain('战力 1000');
    expect(tip).toContain('体 400');
    expect(tip).toContain('不是胜率');
  });
});

describe('战力上限', () => {
  it('可选的档位：0 = 不限，其余从低到高，内置九套在最高一档里都进得去', () => {
    expect(POWER_CAPS[0]).toBe(0);
    for (let i = 2; i < POWER_CAPS.length; i++) expect(POWER_CAPS[i]).toBeGreaterThan(POWER_CAPS[i - 1]);
    const top = POWER_CAPS[POWER_CAPS.length - 1];
    for (const k of KITS) expect(powerScore(kitBuild(k.id)), k.id).toBeLessThanOrEqual(top);
  });

  it('两边设的合起来取更严的；不是正数的都当不限', () => {
    expect(mergeCaps(0, 0)).toBe(0);
    expect(mergeCaps(1700, 0)).toBe(1700);
    expect(mergeCaps(0, 1500)).toBe(1500);
    expect(mergeCaps(1900, 1500)).toBe(1500);
    expect(cleanCap(-5)).toBe(0);
    expect(cleanCap('1500')).toBe(0);
    expect(cleanCap(NaN)).toBe(0);
    expect(cleanCap(1500.9)).toBe(1500);
  });

  it('谁超了说谁：房主和对方各看到各的话', () => {
    expect(capVerdict(0, 9999, 9999)).toBeNull();
    expect(capVerdict(1700, 1700, 1600)).toBeNull();
    const hostOver = capVerdict(1700, 1800, 1600)!;
    expect(hostOver[0]).toContain('你的战力 1800');
    expect(hostOver[1]).toContain('对方的战力 1800');
    const guestOver = capVerdict(1700, 1600, 1900)!;
    expect(guestOver[0]).toContain('对方的战力 1900');
    expect(guestOver[1]).toContain('你的战力 1900');
    expect(capVerdict(1700, 1800, 1900)![0]).toContain('双方');
  });
});

describe('联机握手里的战力上限', () => {
  function pair(): [Transport, Transport] {
    const mk = (): Transport & { peer?: Transport } => ({
      onPeer: () => {},
      onMessage: () => {},
      onClose: () => {},
      send(m) {
        const p = this.peer!;
        queueMicrotask(() => p.onMessage(structuredClone(m)));
      },
      close() {},
    });
    const a = mk();
    const b = mk();
    a.peer = b;
    b.peer = a;
    return [a, b];
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const LIGHT = BUILTIN_ITEMS.filter((it) => ['boots_wind'].includes(it.id));
  const HEAVY = BUILTIN_ITEMS.filter((it) => ['gauntlet_flame', 'crown_flame', 'boots_wind', 'chest_iron'].includes(it.id));
  const light = powerScore(itemsBuild(LIGHT, [], [], '', ''));
  const heavy = powerScore(itemsBuild(HEAVY, [], [], '', ''));

  const connect = async (hostItems: typeof LIGHT, guestItems: typeof LIGHT, hostCap: number, guestCap: number) => {
    const [ta, tb] = pair();
    const starts: NetStart[] = [];
    const ends: string[][] = [[], []];
    const ev = (i: number) => ({ onStatus() {}, onStart: (s: NetStart) => starts.push(s), onEnd: (r: string) => ends[i].push(r) });
    new Netplay(ta, hostItems, 2, ev(0), '', [], '', '', '', hostCap);
    new Netplay(tb, guestItems, 2, ev(1), '', [], '', '', '', guestCap);
    ta.onPeer('host');
    tb.onPeer('guest');
    await flush();
    return { starts, ends };
  };

  it('测试用的两套：一套低一套高', () => {
    expect(heavy).toBeGreaterThan(light + 100);
  });

  it('不设上限、或者都没超：照常开局', async () => {
    expect((await connect(LIGHT, HEAVY, 0, 0)).starts).toHaveLength(2);
    expect((await connect(LIGHT, HEAVY, heavy, 0)).starts).toHaveLength(2);
  });

  it('对方超了房主设的上限：开不了局，两边都说明原因', async () => {
    const r = await connect(LIGHT, HEAVY, light, 0);
    expect(r.starts).toHaveLength(0);
    expect(r.ends[0][0]).toContain(`对方的战力 ${heavy}`);
    expect(r.ends[1][0]).toContain(`你的战力 ${heavy}`);
    expect(r.ends[1][0]).toContain(`上限 ${light}`);
  });

  it('上限是对方设的也算数（取更严的）：房主自己超了一样开不了', async () => {
    const r = await connect(HEAVY, LIGHT, 0, light);
    expect(r.starts).toHaveLength(0);
    expect(r.ends[0][0]).toContain(`你的战力 ${heavy}`);
    expect(r.ends[1][0]).toContain(`对方的战力 ${heavy}`);
  });
});
