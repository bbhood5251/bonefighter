import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { SKILL_RULES } from '../src/data/skills';
import { sanitizeRemoteItems } from '../src/equipment/registry';
import { Netplay, type NetStart } from '../src/net/netplay';
import type { Transport } from '../src/net/transport';
import { BASE_STATS, computeBuild, type FighterBuild } from '../src/logic/build';
import { createGame, hashState, step } from '../src/logic/sim';
import type { NetMessage } from '../src/net/protocol';
import { FRAME_MS, RollbackSession } from '../src/net/session';

// 用可控的「网络」把两个会话连起来：延迟/抖动以节拍为单位，丢包率可调，全部由种子随机数决定。

const FULL = computeBuild(BASE_STATS, {
  moves: SKILL_RULES.filter((r) => r.kind === 'move').map((r) => r.grants!),
  passives: ['double_jump', 'armor'],
  normals: {},
  mods: [],
});

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

interface NetSim {
  a: RollbackSession;
  b: RollbackSession;
  /** 推进一个节拍：双方各 tick 一次，然后投递到期的消息 */
  tick(inA: number, inB: number): void;
  /** 断开 B → A 方向 */
  cut: { bToA: boolean };
}

function makeNet(opts: {
  latency: number;
  jitter?: number;
  loss?: number;
  delay?: number;
  seed?: number;
  builds?: [FighterBuild, FighterBuild];
  /** 默认保留输入历史以便离线对照；设为 false 走真实的内存清理路径 */
  keepHistory?: boolean;
  /** B 每隔几拍才 tick 一次（模拟被节流的后台标签页 / 慢机器） */
  bEvery?: number;
}): NetSim {
  const r = rng(opts.seed ?? 1);
  let t = 0;
  const queue: { at: number; to: 'a' | 'b'; m: NetMessage }[] = [];
  const cut = { bToA: false };
  const sender = (to: 'a' | 'b') => (m: NetMessage) => {
    if (to === 'a' && cut.bToA) return;
    if (r() < (opts.loss ?? 0)) return;
    // structuredClone 模拟序列化，避免共享引用
    queue.push({ at: t + opts.latency + Math.floor(r() * ((opts.jitter ?? 0) + 1)), to, m: structuredClone(m) });
  };
  const builds = opts.builds ?? [FULL, FULL];
  const common = { inputDelay: opts.delay ?? 2, now: () => t * FRAME_MS, keepHistory: opts.keepHistory ?? true };
  const a = new RollbackSession(createGame(builds), { ...common, localPlayer: 0, send: sender('b') });
  const b = new RollbackSession(createGame(builds), { ...common, localPlayer: 1, send: sender('a') });
  return {
    a,
    b,
    cut,
    tick(inA, inB) {
      a.tick(inA);
      if (t % (opts.bEvery ?? 1) === 0) b.tick(inB);
      t++;
      for (let k = queue.length - 1; k >= 0; k--) {
        if (queue[k].at > t) continue;
        const { to, m } = queue.splice(k, 1)[0];
        (to === 'a' ? a : b).receive(m);
      }
    },
  };
}

/** 类真人的随机输入：按住一段时间再换 */
function player(seed: number) {
  const r = rng(seed);
  let cur = 0;
  return () => {
    if (r() < 0.15) cur = Math.floor(r() * 256);
    return cur;
  };
}

/** 用双方最终确认的输入离线重放，返回各校验帧的哈希 */
function offlineHashes(net: NetSim, frames: number[], builds: [FighterBuild, FighterBuild] = [FULL, FULL]): Map<number, string> {
  const s = createGame(builds);
  const out = new Map<number, string>();
  const last = Math.max(...frames);
  for (let f = 0; f <= last; f++) {
    if (frames.includes(f)) out.set(f, hashState(s));
    step(s, [net.a.inputs[0].get(f) ?? 0, net.b.inputs[1].get(f) ?? 0]);
  }
  return out;
}

function checkConsistent(net: NetSim): number {
  const frames = [...net.a.localHashes.keys()].filter((f) => net.b.localHashes.has(f));
  const ref = offlineHashes(net, frames);
  for (const f of frames) {
    expect(net.a.localHashes.get(f), `A frame ${f}`).toBe(ref.get(f));
    expect(net.b.localHashes.get(f), `B frame ${f}`).toBe(ref.get(f));
  }
  return frames.length;
}

describe('联机握手', () => {
  /** 一对内存传输：消息异步（微任务）投递 */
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
  const P1_ITEMS = BUILTIN_ITEMS.filter((it) => ['gauntlet_flame', 'crown_flame', 'boots_wind'].includes(it.id));
  const P2_ITEMS = BUILTIN_ITEMS.filter((it) => ['chest_iron', 'helm_iron', 'greaves_iron', 'sword_back'].includes(it.id));

  it('双方交换配装后以相同初始状态开局，房主为 P1', async () => {
    const [ta, tb] = pair();
    const starts: NetStart[] = [];
    const ev = { onStatus() {}, onStart: (s: NetStart) => starts.push(s), onEnd() {} };
    new Netplay(ta, P1_ITEMS, 2, ev, 'boxing');
    new Netplay(tb, P2_ITEMS, 2, ev, 'ninja');
    ta.onPeer('host');
    tb.onPeer('guest');
    await flush();
    expect(starts).toHaveLength(2);
    const host = starts.find((s) => s.localPlayer === 0)!;
    const guest = starts.find((s) => s.localPlayer === 1)!;
    expect(hashState(host.session.state)).toBe(hashState(guest.session.state));
    // 站姿（纯外观）双方一致
    expect(host.stances).toEqual(['boxing', 'ninja']);
    expect(guest.stances).toEqual(['boxing', 'ninja']);
    // 房主的配装在 P1，带火拳流技能；客人的重装流在 P2
    expect(host.session.state.builds[0].moves).toContain('sp_fireball');
    expect(host.session.state.builds[1].passives).toContain('armor');
  });

  it('对方装备里的外部图片地址被丢弃', () => {
    const evil = [{ ...P1_ITEMS[0], parts: [{ ...P1_ITEMS[0].parts[0], image: 'https://evil.example/track.png' }, P1_ITEMS[0].parts[0]] }];
    const clean = sanitizeRemoteItems(evil);
    expect(clean[0].parts).toHaveLength(1);
    expect(clean[0].parts[0].image).toBe(P1_ITEMS[0].parts[0].image);
    expect(sanitizeRemoteItems(clean)).toEqual(clean);
  });

  it('协议版本不一致时结束并说明原因', async () => {
    const [ta, tb] = pair();
    const ends: string[] = [];
    new Netplay(ta, P1_ITEMS, 2, { onStatus() {}, onStart() {}, onEnd: (r) => ends.push(r) });
    tb.onPeer = () => {};
    ta.onPeer('host');
    tb.send({ t: 'hello', v: 999, items: [] });
    await flush();
    expect(ends[0]).toContain('版本不一致');
  });
});

describe('回滚会话', () => {
  it('零延迟时不发生回滚，双方状态一致', () => {
    const net = makeNet({ latency: 0, delay: 2 });
    const pa = player(1);
    const pb = player(2);
    for (let i = 0; i < 1200; i++) net.tick(pa(), pb());
    expect(net.a.stats.rollbacks).toBe(0);
    expect(net.b.stats.rollbacks).toBe(0);
    expect(checkConsistent(net)).toBeGreaterThan(30);
    expect(net.a.desync).toBeNull();
  });

  it('高延迟 + 抖动：发生回滚，但所有已确认帧与离线重放逐位一致', () => {
    const net = makeNet({ latency: 5, jitter: 4, delay: 1, seed: 7 });
    const pa = player(3);
    const pb = player(4);
    for (let i = 0; i < 3000; i++) net.tick(pa(), pb());
    expect(net.a.stats.rollbacks).toBeGreaterThan(50);
    expect(net.b.stats.rollbacks).toBeGreaterThan(50);
    expect(net.a.stats.maxRollback).toBeLessThanOrEqual(8);
    expect(checkConsistent(net)).toBeGreaterThan(50);
    expect(net.a.desync).toBeNull();
    expect(net.b.desync).toBeNull();
  });

  it('20% 丢包：靠重发补齐输入，仍然一致且不卡死', () => {
    const net = makeNet({ latency: 3, jitter: 2, loss: 0.2, delay: 2, seed: 11 });
    const pa = player(5);
    const pb = player(6);
    for (let i = 0; i < 3000; i++) net.tick(pa(), pb());
    expect(net.a.frame).toBeGreaterThan(2500);
    expect(checkConsistent(net)).toBeGreaterThan(30);
    expect(net.a.desync).toBeNull();
  });

  it('不保留历史（真实运行路径）：清理旧输入后回滚仍正确，双方哈希一致', () => {
    // 不对称延迟让一方的输入确认明显落后，回滚时需要用到已被对方确认的本地输入
    for (const seed of [21, 22]) {
      const net = makeNet({ latency: 4, jitter: 6, loss: 0.05, delay: 2, seed, keepHistory: false });
      const pa = player(seed * 10);
      const pb = player(seed * 10 + 1);
      for (let i = 0; i < 3000; i++) net.tick(pa(), pb());
      const common = [...net.a.localHashes.keys()].filter((f) => net.b.localHashes.has(f));
      expect(common.length).toBeGreaterThan(3);
      for (const f of common) expect(net.a.localHashes.get(f), `frame ${f}`).toBe(net.b.localHashes.get(f));
      expect(net.a.desync).toBeNull();
      expect(net.b.desync).toBeNull();
      expect(net.a.stats.rollbacks).toBeGreaterThan(20);
    }
  });

  it('不保留历史 + 零延迟：双方一致', () => {
    const net = makeNet({ latency: 0, delay: 2, keepHistory: false });
    const pa = player(31);
    const pb = player(32);
    for (let i = 0; i < 1500; i++) net.tick(pa(), pb());
    const common = [...net.a.localHashes.keys()].filter((f) => net.b.localHashes.has(f));
    // 不保留历史时每方只留最近几次校验；全程比对靠 desync 字段
    expect(common.length).toBeGreaterThanOrEqual(3);
    for (const f of common) expect(net.a.localHashes.get(f), `frame ${f}`).toBe(net.b.localHashes.get(f));
    expect(net.a.desync ?? net.b.desync).toBeNull();
  });

  // 一方帧率低（后台标签页被节流）时，对方的已确认帧会领先本地帧；
  // 旧的清理逻辑会删掉尚未模拟的对方输入，导致不同步（浏览器两标签页实测发现）
  it('不保留历史 + 一方只有一半帧率：双方仍一致', () => {
    const net = makeNet({ latency: 3, jitter: 2, loss: 0.05, delay: 2, keepHistory: false, bEvery: 2, seed: 41 });
    const pa = player(41);
    const pb = player(42);
    for (let i = 0; i < 3000; i++) net.tick(pa(), pb());
    const common = [...net.a.localHashes.keys()].filter((f) => net.b.localHashes.has(f));
    expect(common.length).toBeGreaterThanOrEqual(3);
    for (const f of common) expect(net.a.localHashes.get(f), `frame ${f}`).toBe(net.b.localHashes.get(f));
    expect(net.a.desync ?? net.b.desync).toBeNull();
    // 快的一方被慢的一方拖住（预测上限），不会无限领先
    expect(net.a.frame - net.b.frame).toBeLessThanOrEqual(10);
  });

  it('对方断线时最多预测 8 帧然后停下', () => {
    const net = makeNet({ latency: 1, delay: 2 });
    for (let i = 0; i < 100; i++) net.tick(0, 0);
    net.cut.bToA = true;
    const frameAtCut = net.a.lastRemoteFrame;
    for (let i = 0; i < 100; i++) net.tick(0, 0);
    expect(net.a.frame).toBe(frameAtCut + 1 + 8);
    expect(net.a.stats.stalls).toBeGreaterThan(80);
  });

  it('时间同步：一方晚开始也会被拉齐', () => {
    const net = makeNet({ latency: 2, delay: 2 });
    // A 先单独跑 6 拍（B 还没开始）
    for (let i = 0; i < 6; i++) {
      net.a.tick(0);
    }
    for (let i = 0; i < 600; i++) net.tick(0, 0);
    expect(Math.abs(net.a.frame - net.b.frame)).toBeLessThanOrEqual(3);
  });

  it('状态被篡改时检测到不同步', () => {
    const net = makeNet({ latency: 2, delay: 2 });
    for (let i = 0; i < 200; i++) net.tick(0, 0);
    net.b.state.fighters[0].hp -= 1;
    for (let i = 0; i < 200; i++) net.tick(0, 0);
    expect(net.a.desync ?? net.b.desync).not.toBeNull();
  });

  it('测得往返延迟', () => {
    const net = makeNet({ latency: 6, delay: 2 });
    for (let i = 0; i < 300; i++) net.tick(0, 0);
    // 6 拍单向 ≈ 12 拍往返（±投递粒度）
    expect(net.a.rtt).toBeGreaterThan(10 * FRAME_MS);
    expect(net.a.rtt).toBeLessThan(15 * FRAME_MS);
  });
});
