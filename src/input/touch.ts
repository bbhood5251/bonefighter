import { IN } from '../logic/input';
import { tr } from '../i18n/lang';

// 触屏操作（手机/平板）：左半屏浮动摇杆，右下四个攻击键 + 投技键 + 技能键，右上菜单/全屏。
// 只给 P1 提供输入位掩码，和键盘/手柄的结果按位或在一起。

const BUTTONS: { label: string; bits: number; cls: string }[] = [
  { label: tr('轻拳', 'LP'), bits: IN.LP, cls: 'lp' },
  { label: tr('重拳', 'HP'), bits: IN.HP, cls: 'hp' },
  { label: tr('轻脚', 'LK'), bits: IN.LK, cls: 'lk' },
  { label: tr('重脚', 'HK'), bits: IN.HK, cls: 'hk' },
  { label: tr('投', 'Throw'), bits: IN.LP | IN.LK, cls: 'th' },
  { label: tr('技能', 'Skill'), bits: IN.SP, cls: 'sp' },
];

/** 摇杆半径（CSS 像素）；手指拖出这个范围时底座跟着走 */
const RADIUS = 46;
const DEAD = 12;

/** 是否应该显示触屏键：粗指针设备，或页面上已经发生过触摸 */
export function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches;
}

export class TouchControls {
  /** 当前按下的输入位 */
  bits = 0;
  onMenu: () => void = () => {};
  /** 菜单/全屏按钮条，调用方可以把它挪到画面容器里 */
  readonly topBar: HTMLElement;

  private root: HTMLElement;
  private stickZone: HTMLElement;
  private base: HTMLElement;
  private knob: HTMLElement;
  private pad: HTMLElement;
  private stickId: number | null = null;
  private origin = { x: 0, y: 0 };
  private dir = 0;
  /** 每个触点当前按着的按钮位 */
  private held = new Map<number, number>();

  /** buttons：右下角放哪些键（不传 = 格斗模式的六个）。横板过关只要拳、脚、跳、技能 */
  constructor(parent: HTMLElement = document.body, buttons: readonly { label: string; bits: number; cls: string }[] = BUTTONS) {
    this.root = el('div', 'touch-ui');
    this.stickZone = el('div', 'touch-stick-zone');
    this.base = el('div', 'touch-stick-base');
    this.knob = el('div', 'touch-stick-knob');
    this.base.append(this.knob);
    this.stickZone.append(this.base);

    this.pad = el('div', 'touch-pad');
    for (const b of buttons) {
      const btn = el('div', `touch-btn ${b.cls}`);
      btn.textContent = b.label;
      btn.dataset.bits = String(b.bits);
      this.pad.append(btn);
    }

    const top = (this.topBar = el('div', 'touch-top'));
    const menu = el('button', 'touch-menu');
    menu.textContent = '☰';
    menu.title = tr('菜单', 'Menu');
    menu.addEventListener('click', () => this.onMenu());
    top.append(menu);
    if (document.fullscreenEnabled) {
      const fs = el('button', 'touch-menu');
      fs.textContent = '⛶';
      fs.title = tr('全屏', 'Fullscreen');
      fs.addEventListener('click', toggleFullscreen);
      top.append(fs);
    }

    this.root.append(this.stickZone, this.pad, top);
    parent.append(this.root);

    // 竖屏提示下面放一个「全屏横屏」：安卓上点一下就全屏并锁成横屏，不用自己去关方向锁定
    const hint = document.querySelector('.rotate-hint');
    if (hint && document.fullscreenEnabled) {
      // 单独一个 .rotate-hint 容器（只在触屏竖屏时显示），不放进原来那句里：那句的文字会被 applyHtmlLang 整个换掉
      const row = el('div', 'rotate-hint');
      const go = el('button', 'primary');
      go.textContent = tr('⛶ 全屏横屏', '⛶ Fullscreen landscape');
      go.addEventListener('click', enterLandscape);
      row.append(go);
      hint.after(row);
    }

    const opts = { passive: false } as const;
    this.stickZone.addEventListener('touchstart', (e) => this.stickStart(e), opts);
    this.stickZone.addEventListener('touchmove', (e) => this.stickMove(e), opts);
    this.stickZone.addEventListener('touchend', (e) => this.stickEnd(e), opts);
    this.stickZone.addEventListener('touchcancel', (e) => this.stickEnd(e), opts);
    this.pad.addEventListener('touchstart', (e) => this.padTouch(e), opts);
    this.pad.addEventListener('touchmove', (e) => this.padTouch(e), opts);
    this.pad.addEventListener('touchend', (e) => this.padTouch(e), opts);
    this.pad.addEventListener('touchcancel', (e) => this.padTouch(e), opts);
    window.addEventListener('blur', () => this.releaseAll());
    // 长按不弹菜单
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  set visible(v: boolean) {
    this.root.hidden = !v;
    this.topBar.hidden = !v;
    if (!v) this.releaseAll();
  }

  // ------------------------------------------------------------ 摇杆

  private stickStart(e: TouchEvent): void {
    e.preventDefault();
    if (this.stickId != null) return;
    const t = e.changedTouches[0];
    this.stickId = t.identifier;
    const r = this.stickZone.getBoundingClientRect();
    this.origin = { x: t.clientX - r.left, y: t.clientY - r.top };
    this.base.style.left = `${this.origin.x}px`;
    this.base.style.top = `${this.origin.y}px`;
    this.base.classList.add('on');
    this.updateStick(0, 0);
  }

  private stickMove(e: TouchEvent): void {
    e.preventDefault();
    const t = find(e.changedTouches, this.stickId);
    if (!t) return;
    const r = this.stickZone.getBoundingClientRect();
    let dx = t.clientX - r.left - this.origin.x;
    let dy = t.clientY - r.top - this.origin.y;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      // 底座跟随手指，回拉时不用拖回原点就能反向
      const k = (len - RADIUS) / len;
      this.origin.x += dx * k;
      this.origin.y += dy * k;
      this.base.style.left = `${this.origin.x}px`;
      this.base.style.top = `${this.origin.y}px`;
      dx -= dx * k;
      dy -= dy * k;
    }
    this.updateStick(dx, dy);
  }

  private stickEnd(e: TouchEvent): void {
    e.preventDefault();
    if (!find(e.changedTouches, this.stickId)) return;
    this.stickId = null;
    this.base.classList.remove('on');
    this.updateStick(0, 0);
  }

  private updateStick(dx: number, dy: number): void {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let d = 0;
    const len = Math.hypot(dx, dy);
    if (len > DEAD) {
      const nx = dx / len;
      const ny = dy / len;
      // 八方向；上方稍难触发，避免想走路时误跳
      if (nx < -0.42) d |= IN.LEFT;
      if (nx > 0.42) d |= IN.RIGHT;
      if (ny < -0.5) d |= IN.UP;
      if (ny > 0.42) d |= IN.DOWN;
    }
    if (d !== this.dir && d) buzz(4);
    this.dir = d;
    this.recompute();
  }

  // ------------------------------------------------------------ 按键

  /** 每个触点看它下面是哪个键：手指在键之间滑动也能换键，两指可同时按 */
  private padTouch(e: TouchEvent): void {
    e.preventDefault();
    const before = this.held.size ? [...this.held.values()].reduce((a, b) => a | b, 0) : 0;
    for (const t of Array.from(e.changedTouches)) {
      if (e.type === 'touchend' || e.type === 'touchcancel') {
        this.held.delete(t.identifier);
        continue;
      }
      const hit = document.elementFromPoint(t.clientX, t.clientY);
      const btn = hit instanceof HTMLElement ? hit.closest<HTMLElement>('.touch-btn') : null;
      if (btn && this.pad.contains(btn)) this.held.set(t.identifier, Number(btn.dataset.bits));
      else this.held.delete(t.identifier);
    }
    this.recompute();
    const after = this.bits & ~(IN.UP | IN.DOWN | IN.LEFT | IN.RIGHT);
    if (after & ~before) buzz(10);
  }

  private recompute(): void {
    let b = this.dir;
    for (const v of this.held.values()) b |= v;
    this.bits = b;
    for (const btn of Array.from(this.pad.children) as HTMLElement[]) {
      const on = [...this.held.values()].includes(Number(btn.dataset.bits));
      btn.classList.toggle('on', on);
    }
  }

  private releaseAll(): void {
    this.held.clear();
    this.stickId = null;
    this.base.classList.remove('on');
    this.updateStick(0, 0);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

function find(list: TouchList, id: number | null): Touch | null {
  if (id == null) return null;
  for (const t of Array.from(list)) if (t.identifier === id) return t;
  return null;
}

function buzz(ms: number): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 不支持就算了 */
  }
}

function toggleFullscreen(): void {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
    return;
  }
  enterLandscape();
}

function enterLandscape(): void {
  document.documentElement
    .requestFullscreen({ navigationUI: 'hide' })
    .then(() => {
      // 安卓上全屏后可以锁定横屏；iOS 不支持，忽略
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      return o.lock?.('landscape');
    })
    .catch(() => {});
}
