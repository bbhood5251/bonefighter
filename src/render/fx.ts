import { grabCarry } from './animator';
import { FinishShow, loadFinishPref } from './finish';
import { MOVES } from '../data/moves';
import { SUB } from '../logic/fixed';
import { tr } from '../i18n/lang';
import type { Fighter, GameState, HitEvent } from '../logic/types';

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
  /**
   * dot（默认）= 往上飘的亮点；dust = 贴地散开、越来越大越来越淡的尘土；flame = 往上窜的火苗；
   * slash = 一道斩痕（ang 弧度、len 长度）；ring = 往外扩的圆环（size 是半径，grow 每帧扩多少）；
   * bolt = 一道折线电光（从 x, y 往 ang 方向 len 长，seed 决定折的样子）
   */
  kind?: 'dot' | 'dust' | 'flame' | 'slash' | 'ring' | 'bolt';
  seed?: number;
  ang?: number;
  len?: number;
  grow?: number;
}

/** 贴地滑行 / 转动时脚下一路带起尘土的招式 */
const DUSTY = new Set(['sp_handspin', 'cmd_slide', 'sp_wheelrush', 'dg_afterimage', 'dg_roll', 'fu_wheelspin', 'su_thousand', 'cmd_shoulder', 'su_quake']);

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
  evade: [tr('闪避！', 'EVADE!'), '#28f0b4'],
  justguard: [tr('精准！', 'JUST GUARD!'), '#ffffff'],
  guardcancel: [tr('防反！', 'PARRY!'), '#4fd8ff'],
  parry: [tr('招架！', 'DEFLECT!'), '#9ff4ff'],
  break: [tr('破甲！', 'GEAR BREAK!'), '#ffb21f'],
  repair: [tr('修复！', 'REPAIRED!'), '#7dff9a'],
  ukemi: [tr('受身！', 'TECH ROLL!'), '#5dffa8'],
};

export class Fx {
  particles: Particle[] = [];
  callouts: Callout[] = [];
  shake = 0;
  /** 正在演的超级破坏（render/finish.ts），没有就是 null */
  finish: FinishShow | null = null;
  combo: ComboPopup | null = null;
  /** 血条残影（红色缓降部分） */
  hpTrail: [number, number] = [1000, 1000];
  /** 蓄力招上一帧是不是已经蓄满（蓄满的那一下炸一个圈） */
  private chargeFull = [false, false];
  /** 压制砸地：每次砸地只炸一次（记下这一招开始的那一帧） */
  private slamAt = [-1, -1];
  /** 霸体吃招后的发光剩余帧 */
  armorFlash: [number, number] = [0, 0];
  /** 刚放出的超必杀：招名横幅 */
  superFlash: { attacker: 0 | 1; move: string; t: number } | null = null;
  private trailDelay: [number, number] = [0, 0];
  /** 上一拍两名角色的状态，用来发现「刚落地 / 刚倒地 / 刚起跑」 */
  private lastState: [string, string] = ['', ''];
  private tick = 0;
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

    // 超级破坏：画面比逻辑晚一点放，落地的尘土这些也跟着画面走
    if (this.finish) {
      this.finish.record(s);
      if (this.finish.over) this.finish = null;
    }
    this.observe(this.finish?.view(s) ?? s);
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      if (p.kind === 'dust') {
        p.vx *= 0.88;
        p.vy *= 0.9;
        p.size += p.grow ?? 0.5;
      } else if (p.kind === 'flame') {
        p.vy += 0.35;
        p.vx *= 0.9;
        p.size *= 0.95;
      } else if (p.kind === 'ring') {
        p.size += p.grow ?? 6;
      } else if (p.kind !== 'slash') {
        p.vy += 0.25;
        p.vx *= 0.92;
      }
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

  /** 脚下扬起的尘土：n 团，往两边散；dir 不为 0 时偏向那一边 */
  private dust(x: number, n: number, dir = 0, power = 1): void {
    for (let i = 0; i < n; i++) {
      const side = dir || (i % 2 ? 1 : -1);
      this.particles.push({
        kind: 'dust', x: x + (Math.random() - 0.5) * 16, y: 3 + Math.random() * 6,
        vx: side * (1.2 + Math.random() * 3) * power, vy: 0.3 + Math.random() * 0.9,
        life: 16 + Math.floor(Math.random() * 10), max: 26, size: 4 + Math.random() * 4, grow: 0.5 + Math.random() * 0.4,
        color: i % 3 ? '#b9a48c' : '#8d7f73',
      });
    }
  }

  /** 不靠命中事件、只看角色状态的效果：落地 / 倒地 / 起跑的尘土，贴地招式的拖尾，超必杀蓄力和空中超必杀的火尾 */
  private observe(s: GameState): void {
    this.tick++;
    // 炎缚：被掐着的那半秒全身冒火
    for (const i of [0, 1] as const) {
      const v = s.fighters[i];
      const o = s.fighters[1 - i];
      const c = grabCarry(o, v, s.builds[1 - i]);
      if (!c?.burn) continue;
      const os = s.builds[1 - i].sizePct / 100;
      const cx = o.x / SUB + o.facing * c.x * os;
      for (let k = 0; k < 4; k++) {
        this.particles.push({
          kind: 'flame', x: cx + (Math.random() - 0.5) * 44, y: c.y * os + 20 + Math.random() * 130, vx: (Math.random() - 0.5) * 1.6, vy: 2 + Math.random() * 3,
          life: 8 + Math.floor(Math.random() * 8), max: 16, size: 4 + Math.random() * 6, color: ['#fff3a8', '#ffb347', '#ff5a1f', '#b3180f'][(this.tick + k) % 4],
        });
      }
      if (this.tick % 6 === 0) this.shake = Math.max(this.shake, 2);
    }
    s.fighters.forEach((f: Fighter, i) => {
      const x = f.x / SUB;
      const prev = this.lastState[i];
      if (f.state !== prev) {
        if (f.state === 'land') this.dust(x, 6);
        else if (f.state === 'knockdown') this.dust(x, 10, 0, 1.3);
        else if (f.state === 'run' || f.state === 'backdash') this.dust(x, 4, f.state === 'run' ? -f.facing : f.facing);
        else if (f.state === 'jumpSquat') this.dust(x, 3, 0, 0.6);
        this.lastState[i] = f.state;
      }
      if (f.state === 'run' && this.tick % 5 === 0) this.dust(x - f.facing * 14, 1, -f.facing, 0.7);
      const mv = f.move;
      if (!mv) return;
      const m = MOVES[mv.id];
      if (!m) return;
      // 贴地的招式：出招到判定结束，一路带尘
      if (f.y === 0 && DUSTY.has(mv.id) && mv.frame < m.startup + m.active && this.tick % 2 === 0) this.dust(x - f.facing * 10, 1, -f.facing, 0.8);
      // 压制落地砸地：两边扬起一大片尘土、地面炸开两圈冲击波、镜头震一下
      if (mv.id === 'fx_suppress_quake' && this.slamAt[i] !== s.frame - mv.frame) {
        this.slamAt[i] = s.frame - mv.frame;
        this.dust(x, 16, 0, 1.8);
        this.particles.push({ kind: 'ring', x, y: 6, vx: 0, vy: 0, life: 14, max: 14, size: 16, grow: 11, color: '#ffb21f' });
        this.particles.push({ kind: 'ring', x, y: 6, vx: 0, vy: 0, life: 10, max: 10, size: 8, grow: 8, color: '#ffffff' });
        this.shake = Math.max(this.shake, 10);
      }
      // 飞身蹬摔回地面的那一下
      if (mv.id === 'sp_dropkick' && mv.frame === m.startup + m.active + 5 && f.hitstop === 0) this.dust(x, 8, 0, 1.2);
      // 瞬身：消失和出现的那一帧各炸一团火星
      if (m.vanish && (mv.frame === m.vanish[0] || mv.frame === m.vanish[1]) && f.hitstop === 0) {
        for (let k = 0; k < 14; k++) {
          this.particles.push({
            kind: 'flame', x: x + (Math.random() - 0.5) * 50, y: 20 + Math.random() * 150, vx: (Math.random() - 0.5) * 4, vy: 1 + Math.random() * 3,
            life: 8 + Math.floor(Math.random() * 8), max: 16, size: 4 + Math.random() * 5, color: ['#fff3a8', '#ffb347', '#ff5a1f'][k % 3],
          });
        }
      }
      // 炎柱：火柱喷出来之前地上先冒火星（提前半秒多，对手看得到），喷发时一整根火往上窜
      if (mv.id === 'sp_flamepillar' && m.hitboxes[0]) {
        const box = m.hitboxes[0];
        const cx = x + f.facing * (box.x + box.w / 2);
        const hit0 = m.startup - 1;
        if (mv.frame < hit0 && mv.frame >= 3 && this.tick % 2 === 0) {
          this.particles.push({
            kind: 'flame', x: cx + (Math.random() - 0.5) * box.w, y: 2 + Math.random() * 8, vx: (Math.random() - 0.5) * 1.5, vy: 0.5 + Math.random() * 1.5,
            life: 10, max: 10, size: 2 + Math.random() * 2, color: this.tick % 4 ? '#ffb347' : '#ff5a1f',
          });
        } else if (mv.frame >= hit0 && mv.frame < hit0 + m.active + 3) {
          for (let k = 0; k < 9; k++) {
            this.particles.push({
              kind: 'flame', x: cx + (Math.random() - 0.5) * (box.w - 10), y: Math.random() * box.h * 0.9,
              vx: (Math.random() - 0.5) * 2, vy: 4 + Math.random() * 5, life: 10 + Math.floor(Math.random() * 8), max: 18,
              size: 6 + Math.random() * 7, color: ['#fff3a8', '#ffb347', '#ff5a1f', '#b3180f'][k % 4],
            });
          }
          if (mv.frame === hit0) {
            this.dust(cx, 8, 0, 1.3);
            this.shake = Math.max(this.shake, 6);
          }
        }
      }
      // 蓄力招：停在蓄力帧时一圈光点绕着身子转，越蓄转得越快越紧；蓄满变成金色、炸开一个圈。
      // 蓄满放出去的那一突，沿着剑的方向卷起一股螺旋
      if (m.charge) {
        const n = mv.charge ?? 0;
        const full = n >= m.charge.full;
        const cy = f.y / SUB + (96 * s.builds[i].sizePct) / 100;
        if (full && !this.chargeFull[i]) {
          this.particles.push({ kind: 'ring', x, y: cy, vx: 0, vy: 0, life: 14, max: 14, size: 14, grow: 9, color: '#ffe27a' });
          this.particles.push({ kind: 'ring', x, y: cy, vx: 0, vy: 0, life: 10, max: 10, size: 6, grow: 7, color: '#ffffff' });
          this.callouts.push({ x, y: f.y / SUB + 190, text: tr('蓄满！', 'CHARGED!'), color: '#ffe27a', t: 40 });
          this.shake = Math.max(this.shake, 4);
        }
        this.chargeFull[i] = full && !!f.move;
        if (mv.frame === m.charge.at && n > 0 && f.hitstop === 0) {
          const t = Math.min(1, n / m.charge.full);
          const count = full ? 3 : t > 0.5 ? 2 : 1;
          for (let k = 0; k < count; k++) {
            const ang = this.tick * (0.22 + t * 0.3) + (k * Math.PI * 2) / count;
            const r = 50 - t * 14;
            this.particles.push({
              x: x + Math.cos(ang) * r, y: cy + Math.sin(ang) * r * 0.55, vx: -Math.sin(ang) * 2.4, vy: Math.cos(ang) * 1.3 - 0.25,
              life: 9, max: 9, size: full ? 3 : 2 + t, color: full ? (k % 2 ? '#ffe27a' : '#ffffff') : k % 2 ? '#9fd8ff' : '#e8f6ff',
            });
          }
        }
        const hit0 = m.startup - 1;
        if (full && mv.frame >= hit0 - 3 && mv.frame < hit0 + m.active && f.hitstop === 0) {
          for (let k = 0; k < 4; k++) {
            const d = 24 + Math.random() * 130;
            const ph = this.tick * 0.7 + d * 0.09;
            this.particles.push({
              x: x + f.facing * d, y: cy + 4 + Math.sin(ph) * 15, vx: f.facing * 1.5, vy: Math.cos(ph) * 2 - 0.25,
              life: 8, max: 8, size: 2 + Math.random() * 2, color: k % 2 ? '#ffe27a' : '#ffffff',
            });
          }
        }
      } else this.chargeFull[i] = false;
      // 超必杀起手（全场定格的那一会儿）：一圈光点往身上聚
      if (m.super && s.freeze > 0) {
        for (let k = 0; k < 2; k++) {
          const ang = Math.random() * Math.PI * 2;
          const r = 70 + Math.random() * 40;
          const cy = f.y / SUB + (105 * s.builds[i].sizePct) / 100;
          this.particles.push({
            x: x + Math.cos(ang) * r, y: cy + Math.sin(ang) * r, vx: (-Math.cos(ang) * r) / 11, vy: (-Math.sin(ang) * r) / 11 - 0.25 * 5,
            life: 11, max: 11, size: 2 + Math.random() * 2, color: k ? '#ffe27a' : '#ffffff',
          });
        }
      }
      // 空中超必杀 / 空中下劈：往下砸的时候身后拖一条火尾
      if (f.state === 'air' && m.dive && mv.frame >= m.startup - 1) {
        const hot = !!m.super;
        for (let k = 0; k < (hot ? 3 : 1); k++) {
          this.particles.push({
            kind: 'flame', x: x - f.facing * (8 + Math.random() * 14), y: f.y / SUB + 50 + Math.random() * 60,
            vx: -f.facing * Math.random() * 2, vy: 2 + Math.random() * 2, life: 10 + Math.floor(Math.random() * 6), max: 16,
            size: hot ? 5 + Math.random() * 4 : 3 + Math.random() * 2, color: hot ? ['#fff3a8', '#ffb347', '#ff5a1f'][k % 3] : '#cfe9ff',
          });
        }
      }
    });
  }

  /** 命中时按招式的类型加的花样：斩痕、火焰、冲击环 */
  private flair(e: HitEvent): void {
    const m = e.move ? MOVES[e.move] : undefined;
    const dir = e.attacker === 0 ? 1 : -1;
    const snd = m?.sound?.hit;
    if (snd === 'hit_slash' || snd === 'hit_claw') {
      const n = snd === 'hit_claw' ? 3 : 2;
      for (let i = 0; i < n; i++) {
        this.particles.push({
          kind: 'slash', x: e.x + (i - (n - 1) / 2) * 9 * dir, y: e.y + (i - (n - 1) / 2) * 7, vx: 0, vy: 0,
          life: 9, max: 9, size: e.heavy ? 5 : 3.5, ang: -dir * (0.75 + (Math.random() - 0.5) * 0.3), len: (e.heavy ? 96 : 70) + Math.random() * 16,
          color: snd === 'hit_claw' ? '#ff8a9a' : '#e9fffb',
        });
      }
    }
    if (e.move === 'fx_wrist_blast') {
      // 腕炮的拳风打中：一圈白色气浪 + 往前散开的气流
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 9, max: 9, size: 6, grow: 7, color: '#eaf6ff' });
      for (let i = 0; i < 12; i++) {
        this.particles.push({
          x: e.x, y: e.y + (Math.random() - 0.5) * 24, vx: (2 + Math.random() * 5) * dir, vy: (Math.random() - 0.5) * 3,
          life: 12 + Math.floor(Math.random() * 8), max: 20, size: 4 + Math.random() * 5, color: ['#ffffff', '#dbe8f2', '#b8c6d2'][i % 3],
        });
      }
    }
    if (snd === 'hit_fire') {
      for (let i = 0; i < (e.heavy ? 18 : 10); i++) {
        this.particles.push({
          kind: 'flame', x: e.x + (Math.random() - 0.5) * 34, y: e.y + (Math.random() - 0.5) * 30,
          vx: (Math.random() - 0.3) * 4 * dir, vy: 1 + Math.random() * 3, life: 14 + Math.floor(Math.random() * 10), max: 24,
          size: 4 + Math.random() * 5, color: ['#fff3a8', '#ffb347', '#ff5a1f', '#b3180f'][i % 4],
        });
      }
    }
    if (m?.super && e.heavy) {
      // 超必杀的最后一下：两道冲击环 + 一大把火星
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 14, max: 14, size: 12, grow: 11, color: '#ffe27a' });
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 10, max: 10, size: 4, grow: 8, color: '#ffffff' });
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        const sp = 6 + Math.random() * 7;
        this.particles.push({
          x: e.x, y: e.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 18 + Math.floor(Math.random() * 10), max: 28,
          size: 3 + Math.random() * 3, color: ['#ffffff', '#ffe27a', '#ff9a3d'][i % 3],
        });
      }
      this.shake = Math.max(this.shake, 15);
    } else if (m?.multi) {
      // 连打中间的每一下：一个小冲击环
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 6, max: 6, size: 5, grow: 5, color: '#fff3b0' });
    } else if (e.heavy) {
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 8, max: 8, size: 8, grow: 6, color: '#ffd9a0' });
    }
    // 击倒 / 击飞的重击：对手脚下也炸起一圈土
    if (m && (m.knockdown || m.launch) && e.heavy && e.y < 150) this.dust(e.x + dir * 20, 5, dir, 1.2);
  }

  private spawn(e: HitEvent): void {
    if (e.kind === 'finish') {
      // 超级破坏：演出交给 FinishShow（本机关掉了就什么都不做，照常 KO）
      if (loadFinishPref()) this.finish = new FinishShow(e);
      return;
    }
    const call = CALLOUTS[e.kind];
    if (call) this.callouts.push({ x: e.x, y: Math.max(e.y, 150) + 20, text: call[0], color: call[1], t: 40 });
    // 装备被打坏：只要字，火花和震屏是打中的那一下自己带的
    if (e.kind === 'break') return;
    if (e.kind === 'ukemi') {
      // 受身：落地那一下扬起一点土
      this.dust(e.x, 5, 0, 1);
      return;
    }
    if (e.kind === 'auto') {
      // 周期类自动技能：回血冒绿点，护盾 / 飞弹闪一圈青色的雷达光点
      const heal = e.slot === 'auto_heal';
      for (let i = 0; i < 14; i++) {
        this.particles.push({
          x: e.x + (Math.random() - 0.5) * 50, y: e.y + (Math.random() - 0.5) * 110,
          vx: (Math.random() - 0.5) * (heal ? 1.2 : 5), vy: heal ? 1.5 + Math.random() * 2 : (Math.random() - 0.5) * 3,
          life: 16 + Math.floor(Math.random() * 8), max: 24,
          size: 2 + Math.random() * 2, color: heal ? (i % 3 ? '#7dff9a' : '#e9fffb') : i % 3 ? '#4fd8ff' : '#e9fffb',
        });
      }
      return;
    }
    if (e.kind === 'repair') {
      // 过载结束自检修复：全身往上冒一圈绿色的亮点
      for (let i = 0; i < 20; i++) {
        this.particles.push({
          x: e.x + (Math.random() - 0.5) * 50, y: e.y + (Math.random() - 0.5) * 120,
          vx: (Math.random() - 0.5) * 1.5, vy: 1.5 + Math.random() * 2.5, life: 18 + Math.floor(Math.random() * 10), max: 28,
          size: 2 + Math.random() * 2.5, color: i % 3 ? '#7dff9a' : '#e9fffb',
        });
      }
      return;
    }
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
    if (e.kind === 'block' || e.kind === 'justguard') {
      // 防住：身前一道蓝色的弧光
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 7, max: 7, size: 10, grow: 4, color: '#7cc8ff' });
    }
    if (e.kind === 'grab') {
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 9, max: 9, size: 6, grow: 5, color: '#ffffff' });
    }
    if (e.kind === 'hit' && e.zap) {
      // 雷附：打中时冒几道电光、一圈蓝白的环
      for (let i = 0; i < 5; i++) {
        this.particles.push({
          kind: 'bolt', x: e.x, y: e.y, vx: 0, vy: 0, life: 10, max: 10, size: 2.2,
          ang: (i / 5) * Math.PI * 2 + Math.random() * 0.8, len: 26 + Math.random() * 22, seed: Math.floor(Math.random() * 1000), color: '#9fe0ff',
        });
      }
      this.particles.push({ kind: 'ring', x: e.x, y: e.y, vx: 0, vy: 0, life: 9, max: 9, size: 8, grow: 6, color: '#bfeaff' });
    }
    if (e.kind === 'hit') {
      this.flair(e);
      const defender = 1 - e.attacker;
      this.trailDelay[defender] = 30;
      // 第 1 下也记录（不显示），以便连击总伤害包含它
      const prev = e.combo >= 2 && this.combo?.attacker === e.attacker ? this.combo.damage : 0;
      this.combo = { attacker: e.attacker, count: e.combo, damage: prev + e.damage, timer: 90 };
    }
  }
}
