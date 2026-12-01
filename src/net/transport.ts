import type { NetMessage } from './protocol';
import { tr } from '../i18n/lang';

// 传输层：只负责把消息送到对方。会话层自己处理丢包/乱序（按帧号去重、未确认的输入重发），
// 所以这里不保证可靠或有序。

export type Role = 'host' | 'guest';

export interface Transport {
  /** 与对方配对成功，得知自己的角色（房主 = P1） */
  onPeer: (role: Role) => void;
  onMessage: (m: NetMessage) => void;
  onClose: (reason: string) => void;
  send(m: NetMessage): void;
  close(): void;
}

const noop = () => {};

/** 同一浏览器的两个标签页之间（本机测试用）。两个标签页 id 较小的一方当房主。 */
/** 中继服务器的错误码（server/relay.mjs）→ 当前语言的说明；不认识的码就用服务器给的中文 */
const RELAY_ERRORS: Record<string, () => string> = {
  no_room: () => tr('缺少房间号', 'Missing room number'),
  room_full: () => tr('房间已满', 'Room is full'),
};

export class BroadcastTransport implements Transport {
  onPeer: (role: Role) => void = noop;
  onMessage: (m: NetMessage) => void = noop;
  onClose: (reason: string) => void = noop;
  private ch: BroadcastChannel;
  private id = Math.random().toString(36).slice(2);
  private peer: string | null = null;
  private closed = false;

  constructor(room: string) {
    this.ch = new BroadcastChannel(`bf-net-${room}`);
    this.ch.onmessage = (e) => {
      const d = e.data as { type: string; from: string; to?: string; m?: NetMessage };
      if (d.from === this.id || (d.to && d.to !== this.id)) return;
      if (d.type === 'join' && !this.peer) {
        this.peer = d.from;
        this.ch.postMessage({ type: 'join', from: this.id, to: d.from });
        this.onPeer(this.id < this.peer ? 'host' : 'guest');
      } else if (d.from === this.peer) {
        if (d.type === 'msg' && d.m) this.onMessage(d.m);
        else if (d.type === 'bye') this.onClose(tr('对方已离开', 'Opponent left'));
      }
    };
    this.ch.postMessage({ type: 'join', from: this.id });
  }

  send(m: NetMessage): void {
    if (this.peer && !this.closed) this.ch.postMessage({ type: 'msg', from: this.id, to: this.peer, m });
  }

  close(): void {
    if (this.closed) return;
    if (this.peer) this.ch.postMessage({ type: 'bye', from: this.id, to: this.peer });
    this.closed = true;
    this.ch.close();
  }
}

/** 经中继服务器（server/relay.mjs）转发，适合局域网/公网。先进房间的一方当房主。 */
export class WebSocketTransport implements Transport {
  onPeer: (role: Role) => void = noop;
  onMessage: (m: NetMessage) => void = noop;
  onClose: (reason: string) => void = noop;
  private ws: WebSocket;
  private closed = false;

  constructor(url: string, room: string) {
    const u = new URL(url);
    u.searchParams.set('room', room);
    this.ws = new WebSocket(u);
    this.ws.onmessage = (e) => {
      let d: { type: string; role?: Role; m?: NetMessage; message?: string; code?: string };
      try {
        d = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (d.type === 'paired' && d.role) this.onPeer(d.role);
      else if (d.type === 'msg' && d.m) this.onMessage(d.m);
      else if (d.type === 'peer-left') this.finish(tr('对方已断开', 'Opponent disconnected'));
      else if (d.type === 'error') this.finish(RELAY_ERRORS[d.code ?? '']?.() ?? d.message ?? tr('服务器拒绝连接', 'Server refused the connection'));
    };
    this.ws.onerror = () => this.finish(tr('无法连接中继服务器', "Can't reach the Relay server"));
    this.ws.onclose = () => this.finish(tr('与中继服务器的连接已断开', 'Lost connection to the Relay server'));
  }

  send(m: NetMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'msg', m }));
  }

  close(): void {
    this.closed = true;
    this.ws.close();
  }

  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose(reason);
  }
}

/** 包装任意传输，人为加入延迟/抖动/丢包，用来在本机体验回滚 */
export class LaggyTransport implements Transport {
  onPeer: (role: Role) => void = noop;
  onMessage: (m: NetMessage) => void = noop;
  onClose: (reason: string) => void = noop;

  constructor(
    private inner: Transport,
    private lag: { latencyMs: number; jitterMs: number; loss: number },
  ) {
    inner.onPeer = (r) => this.onPeer(r);
    inner.onMessage = (m) => this.onMessage(m);
    inner.onClose = (r) => this.onClose(r);
  }

  private closed = false;

  send(m: NetMessage): void {
    // 握手消息不丢，避免卡在连接阶段
    const critical = m.t === 'hello' || m.t === 'start' || m.t === 'bye';
    if (!critical && Math.random() < this.lag.loss) return;
    // bye 立即发出（随后就会 close）
    const delay = m.t === 'bye' ? 0 : this.lag.latencyMs + Math.random() * this.lag.jitterMs;
    if (delay <= 0) this.inner.send(m);
    else setTimeout(() => !this.closed && this.inner.send(m), delay);
  }

  close(): void {
    this.closed = true;
    this.inner.close();
  }
}
