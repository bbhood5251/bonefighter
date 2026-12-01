import { POWER_CAPS } from '../logic/power';
import { tr } from '../i18n/lang';

// 联机面板（DOM）：选择连接方式、房间号、输入延迟，以及本机测试用的模拟网络条件。

export interface NetConnectOptions {
  kind: 'tabs' | 'relay';
  url: string;
  room: string;
  inputDelay: number;
  /** 战力上限（0 = 不限） */
  cap: number;
  lag: { latencyMs: number; jitterMs: number; loss: number };
}

export interface NetPanelHandlers {
  onConnect(opts: NetConnectOptions): void;
  onDisconnect(): void;
  onClose(): void;
}

const PREFS_KEY = 'bf.netPrefs';

export class NetPanel {
  private connected = false;

  constructor(
    private root: HTMLElement,
    private handlers: NetPanelHandlers,
  ) {
    this.render();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
  }

  close(): void {
    this.root.hidden = true;
  }

  setStatus(text: string, connected: boolean): void {
    this.connected = connected;
    const st = this.root.querySelector<HTMLElement>('.np-status');
    if (st) st.textContent = text;
    this.root.querySelector<HTMLButtonElement>('[data-act="connect"]')!.disabled = connected;
    this.root.querySelector<HTMLButtonElement>('[data-act="disconnect"]')!.disabled = !connected;
    this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach((el) => (el.disabled = connected));
  }

  private render(): void {
    const p = loadPrefs();
    this.root.innerHTML = `
      <div class="lp-head">
        <h2>${tr('联机对战', 'Online')}</h2>
        <span class="lp-hint">${tr(
          '双方都用 P1 键位（WASD + U I J K）或第 1 个手柄；各自使用自己「配装」里 P1 的装备',
          "Both players use P1 keys (WASD + U I J K) or gamepad 1; each uses the P1 Gear from their own Loadout",
        )}</span>
      </div>
      <div class="np-grid">
        <span>${tr('连接方式', 'Connection')}</span>
        <div class="np-row">
          <label><input type="radio" name="np-kind" value="tabs" ${p.kind === 'tabs' ? 'checked' : ''}/> ${tr('本浏览器两个标签页（本机测试）', 'Two tabs in this browser (local test)')}</label>
          <label><input type="radio" name="np-kind" value="relay" ${p.kind === 'relay' ? 'checked' : ''}/> ${tr('中继服务器', 'Relay server')}</label>
          <input class="np-url" value="${esc(p.url)}" placeholder="ws://192.168.1.10:8787" />
        </div>
        <span>${tr('房间号', 'Room')}</span>
        <div class="np-row"><input class="np-room" value="${esc(p.room)}" maxlength="16" style="width:90px" /><span class="lp-hint">${tr('双方填同一个', 'Both enter the same one')}</span></div>
        <span>${tr('输入延迟', 'Input delay')}</span>
        <div class="np-row">
          <select class="np-delay">${[0, 1, 2, 3, 4].map((d) => `<option value="${d}" ${d === p.inputDelay ? 'selected' : ''}>${tr(`${d} 帧`, `${d}f`)}</option>`).join('')}</select>
          <span class="lp-hint">${tr('越大回滚越少但手感越迟钝，局域网 1–2 帧即可', 'Higher = fewer rollbacks but laggier feel; 1–2f is enough on LAN')}</span>
        </div>
        <span>${tr('战力上限', 'Power cap')}</span>
        <div class="np-row">
          <select class="np-cap">${POWER_CAPS.map((c) => `<option value="${c}" ${c === p.cap ? 'selected' : ''}>${c ? c : tr('不限', 'None')}</option>`).join('')}</select>
          <span class="lp-hint">${tr(
            '双方配装的战力（配装面板里看）都不能超过它；两边设的不一样时按更严的算',
            "Neither Loadout's Power (shown in the Loadout panel) may exceed this; if the two sides differ, the stricter cap applies",
          )}</span>
        </div>
        <span>${tr('模拟网络', 'Simulate network')}</span>
        <div class="np-row">
          ${tr('延迟', 'Latency')} <input class="np-lat" type="number" min="0" max="500" value="${p.lag.latencyMs}" style="width:60px" /> ms
          ${tr('抖动', 'Jitter')} <input class="np-jit" type="number" min="0" max="200" value="${p.lag.jitterMs}" style="width:60px" /> ms
          ${tr('丢包', 'Loss')} <input class="np-loss" type="number" min="0" max="50" value="${Math.round(p.lag.loss * 100)}" style="width:50px" /> %
          <span class="lp-hint">${tr('只影响本机发出的消息，用来体验回滚', 'Affects only messages sent from this machine; for trying out rollback')}</span>
        </div>
      </div>
      <div class="lp-actions">
        <span class="np-status">${tr('未连接', 'Not connected')}</span>
        <button data-act="connect" class="primary">${tr('连接', 'Connect')}</button>
        <button data-act="disconnect" disabled>${tr('断开', 'Disconnect')}</button>
        <button data-act="close">${tr('关闭（7）', 'Close (7)')}</button>
      </div>`;
    const q = <T extends Element>(sel: string) => this.root.querySelector<T>(sel)!;
    q('[data-act="connect"]').addEventListener('click', () => {
      const opts: NetConnectOptions = {
        kind: (q<HTMLInputElement>('input[name="np-kind"]:checked')?.value as 'tabs' | 'relay') ?? 'tabs',
        url: q<HTMLInputElement>('.np-url').value.trim(),
        room: q<HTMLInputElement>('.np-room').value.trim() || '1',
        inputDelay: Number(q<HTMLSelectElement>('.np-delay').value),
        cap: Number(q<HTMLSelectElement>('.np-cap').value) || 0,
        lag: {
          latencyMs: clampNum(q<HTMLInputElement>('.np-lat').value, 0, 500),
          jitterMs: clampNum(q<HTMLInputElement>('.np-jit').value, 0, 200),
          loss: clampNum(q<HTMLInputElement>('.np-loss').value, 0, 50) / 100,
        },
      };
      savePrefs(opts);
      this.handlers.onConnect(opts);
    });
    q('[data-act="disconnect"]').addEventListener('click', () => this.handlers.onDisconnect());
    q('[data-act="close"]').addEventListener('click', () => this.handlers.onClose());
    this.setStatus(tr('未连接', 'Not connected'), this.connected);
  }
}

function clampNum(v: string, lo: number, hi: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
}

function loadPrefs(): NetConnectOptions {
  const fallback: NetConnectOptions = {
    kind: 'tabs',
    // 开发时（vite）中继在 npm run server 的 8787；发布后页面和中继由 server.mjs 在同一个端口提供
    url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname || 'localhost'}:${import.meta.env.DEV ? 8787 : location.port || (location.protocol === 'https:' ? 443 : 80)}`,
    room: String(1000 + Math.floor(Math.random() * 9000)),
    inputDelay: 2,
    cap: 0,
    lag: { latencyMs: 0, jitterMs: 0, loss: 0 },
  };
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return fallback;
  }
}

function savePrefs(p: NetConnectOptions): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* 存不了就算了 */
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
