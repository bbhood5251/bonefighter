import type { GameState, HitEvent } from '../logic/types';

// 纯表现层效果（粒子、震屏、连击提示、血条残影）。
// 这里可以随意用浮点和随机数，因为它不参与逻辑，也不需要回滚。

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
}

export interface ComboPopup {
  attacker: 0 | 1;
  count: number;
  damage: number;
  timer: number;
}

/** 防守成功的字样（闪避！/ 精准！/ 防反！/ 招架！），飘在防守方头上 */
export interface Callout {
  x: number;
  y: number;
  text: string;
  color: string;
  t: number;
}

const CALLOUTS: Partial<Record<HitEvent['kind'], [string, string]>> = {
  evade: ['闪避！', '#28f0b4'],
  justguard: ['精准！', '#ffffff'],
  guardcancel: ['防反！', '#4fd8ff'],
  parry: ['招架！', '#9ff4ff'],
};

export class Fx {
  particles: Particle[] = [];
  callouts: Callout[] = [];
  shake = 0;
  combo: ComboPopup | null = null;
  /** 血条残影（红色缓降部分） */
  hpTrail: [number, number] = [1000, 1000];
  /** 霸体吃招后的发光剩余帧 */
  armorFlash: [number, number] = [0, 0];
  /** 刚放出的超必杀：招名横幅 */
  superFlash: { attacker: 0 | 1; move: string; t: number } | null = null;
  private trailDelay: [number, number] = [0, 0];
  private lastRound = -1;
  /** 已经播放过的事件（帧号 → 事件键），回滚重算时同一事件不重复播放 */
  private seen = new Map<number, Set<string>>();

  /** 本地对战：每个逻辑帧调用一次 */
  step(s: GameState): void {
    this.ingest(s.frame, s.events);
    this.update(s);
  }

  /** 播放某一帧产生的事件（回滚重算会再次送来同一帧的事件，按内容去重） */
  ingest(frame: number, events: readonly HitEvent[]): void {
    if (!events.length) return;
    let keys = this.seen.get(frame);
    if (!keys) this.seen.set(frame, (keys = new Set()));
    for (const e of events) {
      const key = `${e.kind}|${e.attacker}|${e.x}|${e.y}`;
      if (keys.has(key)) continue;
      keys.add(key);
      this.spawn(e);
    }
    for (const f of this.seen.keys()) if (f < frame - 120) this.seen.delete(f);
  }

  /** 每个显示节拍调用一次：粒子、震屏、血条残影 */
  update(s: GameState): void {
    if (s.round !== this.lastRound || s.phase === 'intro') {
      this.lastRound = s.round;
      this.hpTrail = [s.fighters[0].hp, s.fighters[1].hp];
    }

    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.25;
      p.vx *= 0.92;
      p.life--;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const c of this.callouts) {
      c.t--;
      c.y += 0.6;
    }
    this.callouts = this.callouts.filter((c) => c.t > 0);
    this.shake *= 0.85;
    if (this.shake < 0.3) this.shake = 0;

    if (this.combo && --this.combo.timer <= 0) this.combo = null;
    if (this.superFlash && --this.superFlash.t <= 0) this.superFlash = null;

    for (let i = 0; i < 2; i++) {
      if (this.armorFlash[i] > 0) this.armorFlash[i]--;
      const hp = s.fighters[i].hp;
      if (this.hpTrail[i] < hp) this.hpTrail[i] = hp;
      if (this.trailDelay[i] > 0) this.trailDelay[i]--;
      else if (this.hpTrail[i] > hp) this.hpTrail[i] = Math.max(hp, this.hpTrail[i] - 6);
    }
  }

  private spawn(e: HitEvent): void {
    const call = CALLOUTS[e.kind];
    if (call) this.callouts.push({ x: e.x, y: Math.max(e.y, 150) + 20, text: call[0], color: call[1], t: 40 });
    if (e.kind === 'evade') {
      // 一道横向拉开的残影线
      for (let i = 0; i < 12; i++) {
        this.particles.push({
          x: e.x + (Math.random() - 0.5) * 30, y: e.y + (Math.random() - 0.5) * 60,
          vx: (Math.random() - 0.5) * 10, vy: 0, life: 12 + Math.floor(Math.random() * 6), max: 18,
          size: 1.5 + Math.random() * 2, color: i % 2 ? '#28f0b4' : '#e9fffb',
        });
      }
      return;
    }
    if (e.kind === 'guardcancel') {
      this.shake = Math.max(this.shake, 4);
      this.armorFlash[e.attacker] = 16;
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        this.particles.push({
          x: e.x, y: e.y, vx: Math.cos(ang) * 6, vy: Math.sin(ang) * 6, life: 16, max: 16,
          size: 2.5, color: i % 2 ? '#4fd8ff' : '#ffffff',
        });
      }
      return;
    }
    if (e.kind === 'super') {
      this.superFlash = { attacker: e.attacker, move: e.move ?? '', t: 70 };
      this.shake = Math.max(this.shake, 6);
      // 一圈往外散的亮点
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        const sp = 5 + Math.random() * 4;
        this.particles.push({
          x: e.x, y: e.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
          life: 20 + Math.floor(Math.random() * 8), max: 28, size: 3 + Math.random() * 2,
          color: ['#ffffff', '#ffe27a', '#ff6af0'][i % 3],
        });
      }
      return;
    }
    const n = e.kind === 'hit' || e.kind === 'armor' ? (e.heavy ? 22 : 14) : 8;
    const colors =
      e.kind === 'hit'
        ? ['#fff3b0', '#ffb347', '#ff6b3d']
        : e.kind === 'armor'
          ? ['#ffd54a', '#ffffff', '#ffb000']
          : e.kind === 'parry' || e.kind === 'justguard'
            ? ['#ffffff', '#9ff4ff', '#4fd8ff']
          : ['#bfe6ff', '#7cc8ff', '#ffffff'];
    if (e.kind === 'armor' || e.kind === 'parry' || e.kind === 'justguard') {
      const defender = 1 - e.attacker;
      this.armorFlash[defender] = 14;
      this.trailDelay[defender] = 30;
    }
    const dir = e.attacker === 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const ang = (Math.random() - 0.5) * Math.PI * 1.4;
      const sp = 2 + Math.random() * (e.heavy ? 9 : 6);
      this.particles.push({
        x: e.x,
        y: e.y,
        vx: Math.cos(ang) * sp * dir,
        vy: Math.sin(ang) * sp - 1.5,
        life: 14 + Math.floor(Math.random() * 10),
        max: 24,
        size: 2 + Math.random() * (e.heavy ? 4 : 3),
        color: colors[i % colors.length],
      });
    }
    this.shake = Math.max(this.shake, e.kind === 'hit' ? (e.heavy ? 9 : 4) : 2);
    if (e.kind === 'hit') {
      const defender = 1 - e.attacker;
      this.trailDelay[defender] = 30;
      // 第 1 下也记录（不显示），以便连击总伤害包含它
      const prev = e.combo >= 2 && this.combo?.attacker === e.attacker ? this.combo.damage : 0;
      this.combo = { attacker: e.attacker, count: e.combo, damage: prev + e.damage, timer: 90 };
    }
  }
}
