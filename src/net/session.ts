import { hashState, step } from '../logic/sim';
import type { GameState, HitEvent } from '../logic/types';
import type { NetMessage } from './protocol';

// 回滚联机会话（GGPO 思路）：
// - 本地输入加 inputDelay 帧延迟后生效，并持续发送给对方（未确认的部分重发，容忍丢包/乱序）
// - 没收到对方输入的帧用「对方最后一个已知输入」预测，先跑下去
// - 收到的真实输入与预测不符时，回到那一帧的快照，用正确输入重算到当前帧
// - 预测超过 maxPrediction 帧就停下等对方；比对方跑得快时偶尔让一帧（时间同步）
// - 定期交换已确认帧的状态哈希，检测不同步

export const FRAME_MS = 1000 / 60;
/** 每条输入消息最多携带的帧数 */
const MAX_RESEND = 64;

export interface SessionOptions {
  localPlayer: 0 | 1;
  inputDelay: number;
  maxPrediction?: number;
  checksumInterval?: number;
  send: (m: NetMessage) => void;
  /** 毫秒时钟（测试中可注入） */
  now?: () => number;
  /** 保留全部输入历史（测试用来与离线模拟对照） */
  keepHistory?: boolean;
}

export interface FrameEvents {
  frame: number;
  events: HitEvent[];
}

export interface SessionStats {
  rollbacks: number;
  rolledFrames: number;
  maxRollback: number;
  /** 预测超限而停帧的次数 */
  stalls: number;
  /** 为与对方对齐而主动让帧的次数 */
  syncWaits: number;
}

export class RollbackSession {
  /** 当前要模拟的帧号（= 已模拟的帧数） */
  frame = 0;
  /** 对方输入已连续确认到的帧 */
  lastRemoteFrame = -1;
  rtt = 0;
  desync: { frame: number; local: string; remote: string } | null = null;
  readonly stats: SessionStats = { rollbacks: 0, rolledFrames: 0, maxRollback: 0, stalls: 0, syncWaits: 0 };
  readonly localHashes = new Map<number, string>();
  readonly inputs: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];

  readonly local: 0 | 1;
  readonly remote: 0 | 1;
  readonly inputDelay: number;
  private readonly maxPrediction: number;
  private readonly interval: number;
  private readonly send: (m: NetMessage) => void;
  private readonly now: () => number;
  private readonly keepHistory: boolean;

  private predicted = new Map<number, number>();
  private snapshots = new Map<number, GameState>();
  private remoteHashes = new Map<number, string>();
  private nextLocalFrame: number;
  private remoteAck = -1;
  private rollbackTo: number | null = null;
  private remoteFrame = 0;
  private remoteFrameAt = -Infinity;
  private nextChecksum: number;
  private tickCount = 0;
  private lastPing = -Infinity;

  constructor(
    readonly state: GameState,
    opts: SessionOptions,
  ) {
    this.local = opts.localPlayer;
    this.remote = opts.localPlayer === 0 ? 1 : 0;
    this.inputDelay = opts.inputDelay;
    this.maxPrediction = opts.maxPrediction ?? 8;
    this.interval = opts.checksumInterval ?? 30;
    this.send = opts.send;
    this.now = opts.now ?? (() => performance.now());
    this.keepHistory = opts.keepHistory ?? false;
    this.nextChecksum = this.interval;
    // 延迟期内的输入为空，同样发给对方
    for (let f = 0; f < this.inputDelay; f++) this.inputs[this.local].set(f, 0);
    this.nextLocalFrame = this.inputDelay;
  }

  /** 每个 60Hz 节拍调用一次。返回本次模拟（含回滚重算）产生的事件。 */
  tick(localInput: number): FrameEvents[] {
    const out: FrameEvents[] = [];
    const now = this.now();
    this.tickCount++;

    if (this.nextLocalFrame <= this.frame + this.inputDelay) {
      this.inputs[this.local].set(this.nextLocalFrame++, localInput);
    }
    this.sendInputs();
    if (now - this.lastPing >= 1000) {
      this.lastPing = now;
      this.send({ t: 'ping', ts: now });
    }

    if (this.rollbackTo !== null) this.rollback(out);
    this.checksums();

    if (this.frame - this.lastRemoteFrame > this.maxPrediction) {
      this.stats.stalls++;
      return out;
    }
    if (this.aheadOfRemote(now) > 2 && this.tickCount % 2 === 0) {
      this.stats.syncWaits++;
      return out;
    }

    this.simulate(this.frame, out);
    this.frame++;
    this.prune();
    return out;
  }

  receive(m: NetMessage): void {
    switch (m.t) {
      case 'in':
        this.onInputs(m.s, m.i, m.f, m.a);
        break;
      case 'cs':
        this.remoteHashes.set(m.f, m.h);
        this.compare(m.f);
        break;
      case 'ping':
        this.send({ t: 'pong', ts: m.ts });
        break;
      case 'pong': {
        const sample = this.now() - m.ts;
        this.rtt = this.rtt ? this.rtt * 0.8 + sample * 0.2 : sample;
        break;
      }
      default:
        break;
    }
  }

  /** 预测领先对方的帧数（负数表示落后） */
  aheadOfRemote(now = this.now()): number {
    if (!Number.isFinite(this.remoteFrameAt)) return 0;
    const est = this.remoteFrame + (now - this.remoteFrameAt + this.rtt / 2) / FRAME_MS;
    return this.frame - est;
  }

  // ---------------------------------------------------------------- 内部

  private onInputs(start: number, list: number[], remoteFrame: number, ack: number): void {
    const m = this.inputs[this.remote];
    for (let k = 0; k < list.length; k++) {
      const f = start + k;
      // 已确认过的帧（可能已被清理出 map）一律忽略，迟到的重发不能触发回滚
      if (f <= this.lastRemoteFrame || m.has(f)) continue;
      m.set(f, list[k]);
      // 这一帧已经用预测值跑过，预测错了就要回滚
      if (f < this.frame && this.predicted.get(f) !== list[k]) {
        this.rollbackTo = this.rollbackTo === null ? f : Math.min(this.rollbackTo, f);
      }
    }
    while (m.has(this.lastRemoteFrame + 1)) this.lastRemoteFrame++;
    this.remoteAck = Math.max(this.remoteAck, ack);
    if (remoteFrame >= this.remoteFrame) {
      this.remoteFrame = remoteFrame;
      this.remoteFrameAt = this.now();
    }
  }

  private sendInputs(): void {
    const from = Math.max(this.remoteAck + 1, this.nextLocalFrame - MAX_RESEND);
    const list: number[] = [];
    for (let f = from; f < this.nextLocalFrame; f++) list.push(this.inputs[this.local].get(f) ?? 0);
    this.send({ t: 'in', s: from, i: list, f: this.frame, a: this.lastRemoteFrame });
  }

  private simulate(f: number, out: FrameEvents[]): void {
    this.snapshots.set(f, structuredClone(this.state));
    const li = this.inputs[this.local].get(f) ?? 0;
    let ri = this.inputs[this.remote].get(f);
    if (ri === undefined) {
      ri = this.inputs[this.remote].get(this.lastRemoteFrame) ?? 0;
      this.predicted.set(f, ri);
    } else {
      this.predicted.delete(f);
    }
    step(this.state, this.local === 0 ? [li, ri] : [ri, li]);
    if (this.state.events.length) out.push({ frame: this.state.frame, events: this.state.events });
  }

  private rollback(out: FrameEvents[]): void {
    const from = this.rollbackTo!;
    this.rollbackTo = null;
    const snap = this.snapshots.get(from);
    if (!snap) throw new Error(`rollback snapshot missing for frame ${from}`);
    // 恢复成存档的样子：存档以后才加上的字段（预测错的那几帧里放出的替身 decoys 等）要删掉，不然两边对不上
    for (const k of Object.keys(this.state) as (keyof GameState)[]) if (!(k in snap)) delete this.state[k];
    Object.assign(this.state, structuredClone(snap));
    const n = this.frame - from;
    for (let f = from; f < this.frame; f++) this.simulate(f, out);
    this.stats.rollbacks++;
    this.stats.rolledFrames += n;
    this.stats.maxRollback = Math.max(this.stats.maxRollback, n);
  }

  /** 帧 f 开始时的状态只依赖 f 之前的输入；这些输入都确认后它就不会再变，可以算哈希 */
  private checksums(): void {
    while (this.nextChecksum <= this.frame && this.nextChecksum - 1 <= this.lastRemoteFrame) {
      const f = this.nextChecksum;
      const s = f === this.frame ? this.state : this.snapshots.get(f);
      if (!s) break;
      const h = hashState(s);
      this.localHashes.set(f, h);
      this.send({ t: 'cs', f, h });
      this.compare(f);
      this.nextChecksum += this.interval;
    }
  }

  private compare(f: number): void {
    const a = this.localHashes.get(f);
    const b = this.remoteHashes.get(f);
    if (a && b && a !== b && !this.desync) this.desync = { frame: f, local: a, remote: b };
  }

  private prune(): void {
    const keepSnap = Math.min(this.lastRemoteFrame + 1, this.nextChecksum, this.frame);
    for (const k of this.snapshots.keys()) if (k < keepSnap) this.snapshots.delete(k);
    for (const k of this.predicted.keys()) if (k <= this.lastRemoteFrame) this.predicted.delete(k);
    if (this.keepHistory) return;
    // 输入只能清理「已经模拟过、且不会再回滚到」的帧：
    // - 还没模拟的帧（>= frame）要用；对方跑得比我们快时，它的已确认输入可能远超当前帧
    // - 可能回滚的帧（> lastRemoteFrame）重算时要用
    // - 本地输入还要留给对方重发（> remoteAck）
    const settled = Math.min(this.frame - 1, this.lastRemoteFrame);
    const keepLocal = Math.min(settled, this.remoteAck);
    for (const k of this.inputs[this.local].keys()) if (k <= keepLocal) this.inputs[this.local].delete(k);
    // 对方输入保留 settled 那一帧，作为后续预测的依据
    for (const k of this.inputs[this.remote].keys()) if (k < settled) this.inputs[this.remote].delete(k);
    for (const k of this.remoteHashes.keys()) if (k < this.nextChecksum - this.interval * 4) this.remoteHashes.delete(k);
    for (const k of this.localHashes.keys()) if (k < this.nextChecksum - this.interval * 4) this.localHashes.delete(k);
  }
}
