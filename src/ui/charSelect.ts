import { itemsBio, loadoutBuild, loadoutItems } from '../equipment/registry';
import { powerOf, powerTip } from '../logic/power';
import { bodyById, frameLabel } from '../data/bodies';
import { isAdmin } from '../account/admin';
import { BOSS_KITS, kitLook, selectableKits, type Kit, type KitLook } from '../data/kits';
import { drawPortrait } from '../render/portrait';
import { STANCES } from '../render/stances';
import { VICTORIES } from '../render/victory';
import { tr } from '../i18n/lang';
import { traitOf } from '../data/commentary';
import { casterBox } from './caster';

// 选人界面：对战开始前按套装选角色。套装绑定了装备、站姿、胜利动作和体型（data/kits.ts）；
// 第一张卡是「我的配装」——配装面板里自己配的那一套。选的结果只用于这一局，不改保存的配装。
//
// 操作：P1  WASD 移动 · U 确定 · I 取消      P2  方向键 · Num4 确定 · Num5 取消
//       鼠标 / 触屏点卡片 = 还没确定的那位玩家选这张（P1 优先）       Esc 返回主菜单

/** 这一边由谁来选：人（键盘/鼠标）、电脑（随机，可以换）、没有（联机时只选自己） */
export type SelectSeat = 'human' | 'cpu' | 'none';

export interface CharSelectOptions {
  seats: [SelectSeat, SelectSeat];
  /** 两位玩家各自「我的配装」的样子 */
  mine: [KitLook, KitLook];
  /** 电脑那一边当前抽到的套装 */
  cpuKit?: Kit;
  /** 换一个电脑对手，返回新抽到的套装 */
  onReroll?: () => Kit;
  /** 电脑那一边换成这个 BOSS（BOSS_KITS 里的；玩家自己选不到 BOSS），返回换上的套装 */
  onBoss?: (kit: Kit) => Kit;
  /** 都选好了：每边选的套装，null = 我的配装 */
  onDone(picks: [Kit | null, Kit | null]): void;
  onBack(): void;
}

/** 卡片：第 0 张是「我的配装」，后面是全部套装 */
type Card = Kit | null;
const COLS = 5;

const name = (list: readonly { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? id;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class CharSelect {
  /** 管理员（调试用）连 BOSS 也能选，排在最后 */
  private readonly cards: Card[] = [null, ...selectableKits(isAdmin())];
  private cursor: [number, number] = [0, 1];
  private done: [boolean, boolean] = [false, false];
  private cpuKit: Kit | undefined;
  private finished = false;
  /** 解说员正在说哪一边的角色：最后动过的那一边 */
  private talk: 0 | 1 = 0;
  private readonly onKey = (e: KeyboardEvent) => this.key(e);

  constructor(
    private root: HTMLElement,
    private opts: CharSelectOptions,
  ) {
    this.cpuKit = opts.cpuKit;
    // 电脑和联机的另一边不需要选
    for (const i of [0, 1] as const) if (opts.seats[i] !== 'human') this.done[i] = true;
    this.talk = opts.seats[0] === 'human' ? 0 : 1;
    this.render();
    window.addEventListener('keydown', this.onKey, true);
    root.hidden = false;
  }

  close(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  // ---------------------------------------------------------------- 画面

  private render(): void {
    const { seats } = this.opts;
    this.root.innerHTML = `
      <div class="cs-wrap">
        <div class="cs-head">
          <h2 class="cs-title">${tr('选择角色', 'Choose Your Fighter')}</h2>
          <div class="cs-caster"></div>
        </div>
        <div class="cs-body">
          <section class="cs-side cs-p1" data-side="0"></section>
          <div class="cs-grid">${this.cards
            .map(
              (c, i) => `
            <button type="button" class="cs-card" data-i="${i}" title="${esc(c ? tr(`${c.name}：${c.tagline ?? ''}`, `${c.name}: ${c.tagline ?? ''}`) : tr('配装面板里自己配的那一套', 'The set you built in the Loadout panel'))}">
              <canvas width="96" height="112"></canvas>
              <span>${c?.boss ? '👑 ' : ''}${esc(c ? c.name : tr('我的配装', 'My Loadout'))}</span>
              <i class="cs-tag1">1P</i><i class="cs-tag2">2P</i>
            </button>`,
            )
            .join('')}</div>
          <section class="cs-side cs-p2" data-side="1"></section>
        </div>
        <div class="cs-hint">
          ${seats[0] === 'human' ? tr('<span><b>P1</b> <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 选择 <kbd>U</kbd> 确定 <kbd>I</kbd> 取消</span>', '<span><b>P1</b> <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move <kbd>U</kbd> confirm <kbd>I</kbd> cancel</span>') : ''}
          ${seats[1] === 'human' ? tr('<span><b>P2</b> 方向键 选择 <kbd>Num4</kbd> 确定 <kbd>Num5</kbd> 取消</span>', '<span><b>P2</b> Arrows move <kbd>Num4</kbd> confirm <kbd>Num5</kbd> cancel</span>') : ''}
          ${seats[1] === 'cpu' ? tr('<span><kbd>R</kbd> 换一个对手</span>', '<span><kbd>R</kbd> new opponent</span>') : ''}
          ${tr('<span>鼠标点卡片也可以</span><span><kbd>Esc</kbd> 返回主菜单</span>', '<span>Click a card to pick</span><span><kbd>Esc</kbd> main menu</span>')}
        </div>
        <div class="cs-vs" hidden>VS</div>
      </div>`;

    // 卡片头像：「我的配装」用 P1 自己的配装画
    this.root.querySelectorAll<HTMLButtonElement>('.cs-card').forEach((btn) => {
      const i = Number(btn.dataset.i);
      const look = this.lookOf(this.cards[i], 0);
      void drawPortrait(btn.querySelector('canvas')!, { loadout: look.loadout, stance: look.stance, body: look.body, colors: look.colors, side: 0 });
      btn.addEventListener('click', () => this.clickCard(i));
      btn.addEventListener('mouseenter', () => {
        const p = this.nextHuman();
        if (p != null) this.move(p, i);
      });
    });
    this.updateSides();
    this.updateCursors();
  }

  private lookOf(card: Card, side: 0 | 1): KitLook {
    return card ? kitLook(card) : this.opts.mine[side];
  }

  /** 左右两边的大预览 */
  private updateSides(): void {
    for (const side of [0, 1] as const) {
      const el = this.root.querySelector<HTMLElement>(`.cs-side[data-side="${side}"]`)!;
      const seat = this.opts.seats[side];
      if (seat === 'none') {
        el.innerHTML = tr(
          `<div class="cs-empty">联机对手<br><small>连上之后用对方自己选的角色</small></div>`,
          `<div class="cs-empty">Online opponent<br><small>Uses the fighter they pick once connected</small></div>`,
        );
        continue;
      }
      const card: Card = seat === 'cpu' ? (this.cpuKit ?? null) : this.cards[this.cursor[side]];
      const look = this.lookOf(card, side);
      const who = seat === 'cpu' ? tr('电脑', 'CPU') : `P${side + 1}`;
      const status = seat === 'cpu' ? (card?.boss ? '👑 BOSS' : tr('随机对手', 'Random opponent')) : this.done[side] ? tr('已确定', 'Ready') : tr('选择中…', 'Choosing…');
      const pw = powerOf(loadoutBuild(look.loadout, undefined, look.stance, look.body));
      // 自己配的那一套：穿着方案包带来的角色时，用它的名字、定位和简介
      const bio = card ? undefined : itemsBio(loadoutItems(look.loadout));
      el.innerHTML = `
        <div class="cs-who"><b>${who}</b><em class="${this.done[side] ? 'ok' : ''}">${status}</em></div>
        <canvas width="200" height="236"></canvas>
        <h3>${esc(card ? card.name : bio?.name ?? tr('我的配装', 'My Loadout'))}</h3>
        <p class="cs-tagline">${esc(card ? card.tagline ?? '' : bio?.tagline ?? tr('配装面板里自己配的装备、站姿和体型', 'Gear, Stance and Build from your Loadout panel'))}</p>
        <p class="cs-power" title="${esc(powerTip(pw))}">${tr('战力', 'Power ')}<b>${pw.total}</b></p>
        <dl>
          <dt>${tr('站姿', 'Stance')}</dt><dd>${esc(name(STANCES, look.stance))}</dd>
          <dt>${tr('体型', 'Build')}</dt><dd>${esc([bodyById(look.body).name, frameLabel(bodyById(look.body))].filter(Boolean).join(' · '))}</dd>
          <dt>${tr('庆祝', 'Victory Pose')}</dt><dd>${esc(name(VICTORIES, look.victory))}</dd>
        </dl>
        <p class="cs-blurb">${esc(card ? card.blurb : bio?.blurb ?? '')}</p>
        ${
          seat === 'cpu'
            ? `<button type="button" class="cs-reroll">${tr('换一个对手', 'New opponent')}</button>${
                this.opts.onBoss
                  ? BOSS_KITS.map((k) => `<button type="button" class="cs-boss${card?.id === k.id ? ' on' : ''}" data-boss="${esc(k.id)}">👑 ${tr(`挑战 BOSS · ${esc(k.name)}`, `Challenge Boss · ${esc(k.name)}`)}</button>`).join('')
                  : ''
              }`
            : this.done[side]
              ? `<button type="button" class="cs-cancel">${tr('取消', 'Cancel')}</button>`
              : `<button type="button" class="cs-ok primary">${tr('确定', 'Confirm')}</button>`
        }`;
      void drawPortrait(el.querySelector('canvas')!, { loadout: look.loadout, stance: look.stance, body: look.body, colors: look.colors, side });
      el.querySelector('.cs-reroll')?.addEventListener('click', () => this.reroll());
      el.querySelectorAll<HTMLButtonElement>('.cs-boss').forEach((b) => b.addEventListener('click', () => this.boss(b.dataset.boss!)));
      el.querySelector('.cs-cancel')?.addEventListener('click', () => this.cancel(side));
      el.querySelector('.cs-ok')?.addEventListener('click', () => this.confirm(side));
    }
    this.updateCaster();
  }

  /** 解说员：说一句最后动过的那一边当前角色的特性（没有专门文案的角色说默认那句） */
  private updateCaster(): void {
    const side = this.talk;
    const seat = this.opts.seats[side];
    const box = this.root.querySelector<HTMLElement>('.cs-caster')!;
    if (seat === 'none') return void (box.innerHTML = '');
    const card: Card = seat === 'cpu' ? (this.cpuKit ?? null) : this.cards[this.cursor[side]];
    const who = card ? card.name : itemsBio(loadoutItems(this.opts.mine[side].loadout))?.name ?? tr('我的配装', 'My Loadout');
    const trait = traitOf(card?.id);
    const tag = seat === 'cpu' ? tr('电脑', 'CPU') : `P${side + 1}`;
    box.innerHTML = casterBox(`<em class="p${side + 1}">${tag} ${esc(who)}</em>${esc(tr(trait[0], trait[1]))}`);
  }

  private updateCursors(): void {
    this.root.querySelectorAll<HTMLButtonElement>('.cs-card').forEach((btn) => {
      const i = Number(btn.dataset.i);
      for (const side of [0, 1] as const) {
        const on = this.opts.seats[side] === 'human' && this.cursor[side] === i;
        btn.classList.toggle(`p${side + 1}`, on);
        btn.classList.toggle(`p${side + 1}-done`, on && this.done[side]);
      }
    });
  }

  // ---------------------------------------------------------------- 操作

  private nextHuman(): 0 | 1 | null {
    for (const side of [0, 1] as const) if (this.opts.seats[side] === 'human' && !this.done[side]) return side;
    return null;
  }

  private move(side: 0 | 1, i: number): void {
    if (this.done[side] || this.finished) return;
    this.cursor[side] = Math.max(0, Math.min(this.cards.length - 1, i));
    this.talk = side;
    this.updateSides();
    this.updateCursors();
  }

  private step(side: 0 | 1, dx: number, dy: number): void {
    const n = this.cards.length;
    let i = this.cursor[side];
    if (dx) i = (i + dx + n) % n;
    if (dy) {
      const j = i + dy * COLS;
      if (j >= 0 && j < n) i = j;
    }
    this.move(side, i);
  }

  private clickCard(i: number): void {
    const side = this.nextHuman();
    if (side == null) return;
    this.move(side, i);
    this.confirm(side);
  }

  private confirm(side: 0 | 1): void {
    if (this.opts.seats[side] !== 'human' || this.done[side] || this.finished) return;
    this.done[side] = true;
    this.updateSides();
    this.updateCursors();
    if (this.done[0] && this.done[1]) this.finish();
  }

  private cancel(side: 0 | 1): void {
    if (this.opts.seats[side] !== 'human' || !this.done[side] || this.finished) return;
    this.done[side] = false;
    this.updateSides();
    this.updateCursors();
  }

  private reroll(): void {
    if (this.opts.seats[1] !== 'cpu' || !this.opts.onReroll || this.finished) return;
    this.cpuKit = this.opts.onReroll();
    this.talk = 1;
    this.updateSides();
  }

  private boss(id: string): void {
    const kit = BOSS_KITS.find((k) => k.id === id);
    if (this.opts.seats[1] !== 'cpu' || !this.opts.onBoss || !kit || this.finished) return;
    this.cpuKit = this.opts.onBoss(kit);
    this.talk = 1;
    this.updateSides();
  }

  /** 都选好了：亮一下 VS，再开打 */
  private finish(): void {
    this.finished = true;
    const pick = (side: 0 | 1): Kit | null => (this.opts.seats[side] === 'human' ? this.cards[this.cursor[side]] : null);
    this.root.querySelector<HTMLElement>('.cs-vs')!.hidden = false;
    setTimeout(() => {
      this.close();
      this.opts.onDone([pick(0), pick(1)]);
    }, 700);
  }

  private key(e: KeyboardEvent): void {
    if (e.repeat && !/Arrow|Key[WASD]/.test(e.code)) return;
    const map: Record<string, () => void> = {
      KeyA: () => this.step(0, -1, 0),
      KeyD: () => this.step(0, 1, 0),
      KeyW: () => this.step(0, 0, -1),
      KeyS: () => this.step(0, 0, 1),
      KeyU: () => this.confirm(0),
      KeyJ: () => this.confirm(0),
      KeyI: () => this.cancel(0),
      ArrowLeft: () => this.step(1, -1, 0),
      ArrowRight: () => this.step(1, 1, 0),
      ArrowUp: () => this.step(1, 0, -1),
      ArrowDown: () => this.step(1, 0, 1),
      Numpad4: () => this.confirm(1),
      Numpad1: () => this.confirm(1),
      Numpad5: () => this.cancel(1),
      KeyR: () => this.reroll(),
      Enter: () => {
        const side = this.nextHuman();
        if (side != null) this.confirm(side);
      },
      Escape: () => {
        this.close();
        this.opts.onBack();
      },
    };
    const fn = map[e.code];
    // 选人期间吃掉所有按键，不让对战页的快捷键（暂停、训练热键）响应
    e.preventDefault();
    e.stopPropagation();
    if (!fn) return;
    // 只有人选的那一边才能用对应的键
    if (/^(Key[WASDUIJ])$/.test(e.code) && this.opts.seats[0] !== 'human') return;
    if (/^(Arrow|Numpad)/.test(e.code) && this.opts.seats[1] !== 'human') return;
    fn();
  }
}
