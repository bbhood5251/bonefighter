import { CHAR } from '../data/character';
import { bodyById } from '../data/bodies';
import { buildEquipViews } from '../equipment/registry';
import { rimColor } from '../equipment/rim';
import { tr } from '../i18n/lang';
import { moveOf } from '../logic/build';
import { SUB } from '../logic/fixed';
import { GEAR_SLOTS } from '../logic/gear';
import { fullyCharged } from '../logic/sim';
import type { GameState } from '../logic/types';
import { paletteFor } from '../render/colors';
import type { Fx } from '../render/fx';
import { getImage } from '../render/images';
import { GROUND_Y, Renderer, VIEW_H, type FighterLook } from '../render/renderer';
import { stanceById } from '../render/stances';
import { SLOT_SHORT } from '../render/wear';
import type { BrawlMap } from './map';
import { drawLayers, drawObstacle } from './mapDraw';
import { DEPTH, LIVES, PICKUP_BLINK, PICKUP_LIFE, VIEW_W, blockX, enemies, nearPickup, quickAt, stageScroll, viewOf, type Actor, type Pickup, type World } from './world';

// 横板过关的画面：背景跟着往右卷，地面是一条有纵深的带子，人按纵轴从里到外画。
// 人、飞行道具、粒子都用格斗模式的那一套画法（Renderer），这里只管摆在哪、先画谁，和这个模式自己的界面。

/** 背景整个往上挪这么多像素，腾出一条宽一点的地面 */
const LIFT = 70;
/** 地面最里面那条线在画面上的 y */
const FLOOR_Y = GROUND_Y - LIFT;
const FONT = '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif';

export interface BrawlUi {
  paused: boolean;
  /** 拳 / 脚 / 跳 / 技能键在这台设备上叫什么（提示用） */
  keys: { punch: string; skill: string; kick: string };
  /** 胜利动作 */
  victory?: string;
}

export class BrawlRenderer extends Renderer {
  private looks = new Map<number, { ver: number; look: FighterLook }>();
  /** 血条的残影（慢慢掉下去的那一截），按角色 id */
  private trails = new Map<number, number>();

  constructor(canvas: HTMLCanvasElement) {
    super(canvas, { camera: false });
    // 一群人共用两个位置画，半物理倒地是按位置记的，用不了
    this.falls = null;
  }

  private lookOf(a: Actor, victory?: string): FighterLook {
    const c = this.looks.get(a.id);
    if (c && c.ver === a.look) return c.look;
    const look: FighterLook = {
      ...buildEquipViews(a.items, a.stance),
      stance: stanceById(a.stance),
      body: bodyById(a.body).shape,
      palette: paletteFor(a.team, a.colors),
      ...(a.team === 0 && victory ? { victory } : {}),
    };
    this.looks.set(a.id, { ver: a.look, look });
    return look;
  }

  drawWorld(w: World, fx: Fx, ui: BrawlUi): void {
    const ctx = this.ctx;
    const map = w.stages[w.stage].map;
    ctx.save();
    if (fx.shake) ctx.translate((Math.random() - 0.5) * fx.shake, (Math.random() - 0.5) * fx.shake);
    this.drawBackdrop(w.stages[w.stage].theme, map, w.scroll, stageScroll(w), w.frame);
    if (w.freeze > 0) {
      ctx.fillStyle = `rgba(6,2,14,${0.62 * Math.min(1, w.freeze / 8)})`;
      ctx.fillRect(-50, -50, VIEW_W + 100, VIEW_H + 100);
    }

    const at = (z: number, fn: () => void) => {
      ctx.save();
      ctx.translate(0, z / SUB - LIFT);
      fn();
      ctx.restore();
    };
    for (const a of w.actors) at(a.z, () => this.drawShadow(a.f, a.build));

    // 从里到外画；同一条线上正在出招的画在上面
    const things: { z: number; top: number; draw: () => void }[] = [];
    for (const b of w.blocks) {
      const sx = blockX(w, b) / SUB;
      if (sx < -700 || sx > VIEW_W + 700) continue;
      things.push({ z: b.def.z * SUB, top: -2, draw: () => drawObstacle(ctx, b.def, sx, FLOOR_Y + b.def.z, w.frame, b.hitT > 0) });
    }
    for (const k of w.pickups) things.push({ z: k.z, top: -1, draw: () => this.drawPickup(w, k) });
    for (const a of w.actors) things.push({ z: a.z, top: a.f.move ? 1 : 0, draw: () => at(a.z, () => this.drawActor(w, a, ui)) });
    things.sort((x, y) => x.z - y.z || x.top - y.top);
    for (const t of things) t.draw();

    const p = w.actors[0];
    at(p.z, () => this.drawDebris(viewOf(w, p, null)));
    for (const s of w.shots) {
      at(s.z, () => {
        // 颜色按队伍分；招式数据按主人的构成读
        const v = viewOf(w, s.owner, null);
        v.builds = [s.owner.build, s.owner.build];
        const keep = s.p.owner;
        s.p.owner = s.owner.team;
        this.drawProjectile(v, s.p);
        s.p.owner = keep;
      });
    }
    for (const a of enemies(w)) this.drawEnemyBar(a);
    // 粒子、飘字：打击都发生在玩家站的这条线附近
    at(p.z, () => this.drawParticles(fx));
    if (map) drawLayers(ctx, map, stageScroll(w), w.frame, true);
    const near = nearPickup(w);
    if (near) this.drawPrompt(w, near, ui);
    ctx.restore();

    this.drawHudBrawl(w, ui);
    this.drawBanners(w, ui);
  }

  /**
   * 只画一张地图（地图编辑器的预览）：背景、障碍、前景，和游戏里摆得一模一样。
   * over 在同一套坐标里接着画（辅助线、选中框）；floorY = 地面最里面那条线在画面上的 y
   */
  drawMap(map: BrawlMap, scroll: number, frame: number, over?: (ctx: CanvasRenderingContext2D, floorY: number) => void): void {
    const ctx = this.ctx;
    ctx.save();
    this.drawBackdrop(map.theme, map, scroll, scroll, frame);
    for (const o of [...map.obstacles].sort((x, y) => x.z - y.z)) {
      const sx = o.x - scroll;
      if (sx > -700 && sx < VIEW_W + 700) drawObstacle(ctx, o, sx, FLOOR_Y + o.z, frame);
    }
    drawLayers(ctx, map, scroll, frame, true);
    over?.(ctx, FLOOR_Y);
    ctx.restore();
  }

  /** 背景：内置舞台横着接起来跟着卷（scroll = 一共走了多远），上面是地图自己的背景层（local = 这一关走了多远） */
  private drawBackdrop(theme: string, map: BrawlMap | undefined, scroll: number, local: number, frame: number): void {
    const ctx = this.ctx;
    if (map?.theme === 'none') {
      // 不垫内置舞台：一块素底，上面全靠地图自己的背景层
      const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
      g.addColorStop(0, '#1a1c2a');
      g.addColorStop(FLOOR_Y / VIEW_H, '#2b2d3c');
      g.addColorStop(1, '#3a3b46');
      ctx.fillStyle = g;
      ctx.fillRect(-50, -50, VIEW_W + 100, VIEW_H + 100);
    } else if ((this.setStage(theme), this.drawStageScrolling(scroll, FLOOR_Y))) {
      // 图层舞台 / 3D 舞台：自己会跟着卷，地面也是它画的
      if (map) drawLayers(ctx, map, local, frame, false);
      return;
    } else {
      const off = -(scroll % VIEW_W);
      for (const k of [0, 1]) {
        ctx.save();
        ctx.translate(off + k * VIEW_W, -LIFT);
        this.drawStage();
        ctx.restore();
      }
      // 地面：背景自己的地面只有窄窄一条，从地平线往下拉长，铺满能走的这一带
      ctx.save();
      ctx.beginPath();
      ctx.rect(-50, FLOOR_Y, VIEW_W + 100, VIEW_H - FLOOR_Y + 50);
      ctx.clip();
      for (const k of [0, 1]) {
        ctx.save();
        ctx.translate(off + k * VIEW_W, FLOOR_Y);
        ctx.scale(1, (VIEW_H - FLOOR_Y + 20) / (VIEW_H - GROUND_Y));
        ctx.translate(0, -GROUND_Y);
        this.drawStage();
        ctx.restore();
      }
      ctx.restore();
    }
    if (map) drawLayers(ctx, map, local, frame, false);
    if (!map?.layers.length) this.drawFloor(scroll);
  }

  // ---------------------------------------------------------------- 场景

  /** 地面上压一点明暗，再画几条往里收的线显出纵深 */
  private drawFloor(scroll: number): void {
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(0, FLOOR_Y, 0, VIEW_H);
    g.addColorStop(0, 'rgba(8,8,14,0.18)');
    g.addColorStop(0.5, 'rgba(8,8,14,0)');
    g.addColorStop(1, 'rgba(8,8,14,0.3)');
    ctx.fillStyle = g;
    ctx.fillRect(-50, FLOOR_Y, VIEW_W + 100, VIEW_H - FLOOR_Y + 50);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    // 两条和路平行的线：能走的范围
    for (const y of [FLOOR_Y, FLOOR_Y + DEPTH]) {
      ctx.beginPath();
      ctx.moveTo(-50, y + 0.5);
      ctx.lineTo(VIEW_W + 50, y + 0.5);
      ctx.stroke();
    }
    // 地砖缝：往消失点收，跟着卷
    const gap = 160;
    const shift = scroll % gap;
    for (let x = -gap * 2; x < VIEW_W + gap * 3; x += gap) {
      const top = x - shift;
      const bottom = VIEW_W / 2 + (top - VIEW_W / 2) * 1.35;
      ctx.beginPath();
      ctx.moveTo(top, FLOOR_Y);
      ctx.lineTo(bottom, VIEW_H);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- 人

  private drawActor(w: World, a: Actor, ui: BrawlUi): void {
    const f = a.f;
    // 倒下的敌人闪几下再消失
    if (a.team === 1 && a.dead > 30 && w.frame % 6 < 3) return;
    const holder = a.heldBy !== undefined ? w.actors.find((x) => x.id === a.heldBy) : undefined;
    const other = holder ?? w.dummy;
    // 格斗模式的画法按「0 号 / 1 号」读局面和自己的缓存：这里每个人用自己的 id 当编号，另一个位置放抓着他的人（没有就是假人）
    const idx = a.id;
    const pair = <T>(mine: T, theirs: T): [T, T] => {
      const o: Record<number, T> = {};
      o[idx] = mine;
      o[1 - idx] = theirs;
      return o as unknown as [T, T];
    };
    const won = a.team === 0 && (w.phase === 'clear' || w.phase === 'won');
    const v: GameState = {
      ...viewOf(w, a, other),
      fighters: pair(f, other.f),
      builds: pair(a.build, other.build),
      gear: pair(a.gear, other.gear),
      ...(won ? { phase: 'roundEnd' as const, winner: idx as 0 | 1, phaseFrame: w.phaseFrame } : {}),
    };
    const m = f.move && f.state === 'attack' ? moveOf(a.build, f.move.id) : null;
    if (m?.vanish && f.move!.frame >= m.vanish[0] && f.move!.frame < m.vanish[1]) return;
    const awake = (f.awaken ?? 0) > 0 && ((f.awaken ?? 0) > 120 || w.frame % 8 < 5);
    const glow = !!m && (!!m.super || fullyCharged(f, m));
    // 刚站起来无敌的那两秒一闪一闪
    const ctx = this.ctx;
    const blink = a.team === 0 && (f.wakeInv ?? 0) > 10 && w.frame % 6 < 2;
    if (blink) ctx.globalAlpha = 0.45;
    this.drawFighter(v, f, idx, this.lookOf(a, ui.victory), glow || awake, awake);
    ctx.globalAlpha = 1;
  }

  /** 敌人头顶的小血条 */
  private drawEnemyBar(a: Actor): void {
    const ctx = this.ctx;
    const w = a.kind === 'grunt' ? 54 : 80;
    const x = a.f.x / SUB - w / 2;
    const y = FLOOR_Y + a.z / SUB - a.f.y / SUB - (182 * a.build.sizePct) / 100;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x - 1, y - 1, w + 2, 6);
    ctx.fillStyle = a.kind === 'grunt' ? '#ff5d6c' : '#ffb21f';
    ctx.fillRect(x, y, Math.max(0, (w * a.f.hp) / a.hpMax), 4);
  }

  // ---------------------------------------------------------------- 掉落物

  private drawPickup(w: World, k: Pickup): void {
    if (!k.perm && k.age > PICKUP_LIFE - PICKUP_BLINK && w.frame % 8 < 4) return;
    const ctx = this.ctx;
    const x = k.x / SUB;
    const y = FLOOR_Y + k.z / SUB;
    const bob = Math.sin((w.frame + k.id * 17) * 0.09) * 4;
    const color = k.kind === 'heal' ? '#5dffa8' : k.perm ? '#ffd166' : (rimColor(k.item?.stats) ?? '#cfd6e6');
    ctx.save();
    // 地上一圈光
    ctx.fillStyle = hexA(color, 0.22 + Math.sin(w.frame * 0.12) * 0.08);
    ctx.beginPath();
    ctx.ellipse(x, y + 2, 30, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexA(color, 0.8);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const cy = y - 30 + bob;
    if (k.kind === 'heal') {
      ctx.fillStyle = '#0d1a14';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, cy, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(x - 3.5, cy - 9, 7, 18);
      ctx.fillRect(x - 9, cy - 3.5, 18, 7);
    } else if (k.item) {
      const part = k.item.parts[0];
      const img = part ? getImage(part.image) : null;
      const S = 46;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      if (img) {
        const s = Math.min(S / img.naturalWidth, S / img.naturalHeight);
        ctx.drawImage(img, x - (img.naturalWidth * s) / 2, cy - (img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(x - 12, cy - 12, 24, 24);
      }
    }
    ctx.restore();
  }

  private drawPrompt(w: World, k: Pickup, ui: BrawlUi): void {
    if (!k.item) return;
    const ctx = this.ctx;
    const slot = k.item.slot as (typeof GEAR_SLOTS)[number];
    const old = w.worn[slot];
    const text = `[${ui.keys.punch}] ${old ? tr('换上', 'Swap to') : tr('捡起', 'Pick up')} ${k.item.name}（${SLOT_SHORT[slot]}）`;
    ctx.save();
    ctx.font = `bold 15px ${FONT}`;
    ctx.textAlign = 'center';
    const x = Math.max(120, Math.min(VIEW_W - 120, k.x / SUB));
    const y = FLOOR_Y + k.z / SUB - 74;
    const tw = ctx.measureText(text).width + 18;
    ctx.fillStyle = 'rgba(8,6,12,0.82)';
    ctx.fillRect(x - tw / 2, y - 17, tw, 24);
    ctx.fillStyle = '#ffd166';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  // ---------------------------------------------------------------- 界面

  private bar(id: number, x: number, y: number, w: number, h: number, hp: number, max: number, color: string, rtl = false): void {
    const ctx = this.ctx;
    const k = Math.max(0, Math.min(1, hp / max));
    let t = this.trails.get(id) ?? k;
    t = k >= t ? k : Math.max(k, t - 0.006);
    this.trails.set(id, t);
    ctx.fillStyle = 'rgba(8,6,12,0.82)';
    ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    ctx.fillStyle = '#b3243a';
    ctx.fillRect(rtl ? x + w * (1 - t) : x, y, w * t, h);
    ctx.fillStyle = color;
    ctx.fillRect(rtl ? x + w * (1 - k) : x, y, w * k, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
  }

  private drawHudBrawl(w: World, ui: BrawlUi): void {
    const ctx = this.ctx;
    const p = w.actors[0];
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // 玩家：血条、几条命、能量、身上的装备
    const X = 24;
    this.bar(0, X, 26, 420, 20, p.f.hp, p.hpMax, p.f.hp * 4 <= p.hpMax ? '#ff7a3c' : '#ffd166');
    ctx.font = `bold 14px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.fillText(`${Math.max(0, p.f.hp)} / ${p.hpMax}`, X + 6, 42);
    ctx.textAlign = 'right';
    ctx.font = `16px ${FONT}`;
    for (let i = 0; i < LIVES; i++) {
      ctx.fillStyle = i < w.lives ? '#ff4d6d' : '#4a3540';
      ctx.fillText('♥', X + 420 - i * 18, 20);
    }
    const max = CHAR.meterBar * CHAR.meterBars;
    ctx.fillStyle = 'rgba(8,6,12,0.82)';
    ctx.fillRect(X - 2, 52, 304, 12);
    ctx.fillStyle = p.f.meter >= CHAR.meterBar ? '#1fe4ff' : '#2f7f95';
    ctx.fillRect(X, 54, (300 * p.f.meter) / max, 8);
    ctx.fillStyle = 'rgba(8,6,12,0.9)';
    for (let i = 1; i < CHAR.meterBars; i++) ctx.fillRect(X + (300 * i) / CHAR.meterBars - 1, 54, 2, 8);

    const B = 34;
    ctx.textAlign = 'center';
    GEAR_SLOTS.forEach((slot, i) => {
      const x = X + i * (B + 5);
      const y = 72;
      const wn = w.worn[slot];
      // 金框 = 站姿绑定的那一件（换不掉）
      const color = !wn ? '#3b3f50' : wn.perm ? '#ffd166' : '#aeb7c8';
      ctx.fillStyle = 'rgba(8,6,12,0.82)';
      ctx.fillRect(x, y, B, B);
      if (wn) {
        ctx.fillStyle = hexA(color, 0.3);
        ctx.fillRect(x, y, B, B);
        const part = wn.item.parts[0];
        const img = part ? getImage(part.image) : null;
        if (img) {
          const s = Math.min((B - 8) / img.naturalWidth, (B - 8) / img.naturalHeight);
          ctx.drawImage(img, x + B / 2 - (img.naturalWidth * s) / 2, y + B / 2 - (img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
        }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = wn?.perm ? 2 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, B - 1, B - 1);
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = wn ? '#f2f4ff' : '#5b6072';
      ctx.fillText(SLOT_SHORT[slot], x + B / 2, y + B + 13);
    });

    // 一键技能：四个方向各放的是哪招
    const dirs = ['', '→', '↓', '↑'];
    ctx.textAlign = 'left';
    ctx.font = `13px ${FONT}`;
    // 两排：技能键那组，脚键那组（脚键上一招都没有就不画，脚键还是踢）
    for (let g = 0; g < 2; g++) {
      let qx = X;
      const qy = 126 + g * 26;
      for (let k = 0; k < 4; k++) {
        const id = quickAt(p.build, k, g);
        if (!id) continue;
        const m = moveOf(p.build, id);
        const cost = (m.super ?? 0) * CHAR.meterBar + (m.cost ?? 0);
        const text = `${dirs[k]}${g ? ui.keys.kick : ui.keys.skill} ${m.name}`;
        const tw = ctx.measureText(text).width + 14;
        ctx.fillStyle = 'rgba(8,6,12,0.7)';
        ctx.fillRect(qx, qy, tw, 22);
        ctx.fillStyle = cost > p.f.meter ? '#6d7286' : m.stance === 'air' ? '#9ee7ff' : g ? '#ffd9a8' : '#d9c8ff';
        ctx.fillText(text, qx + 7, qy + 16);
        qx += tw + 6;
      }
    }

    // 对手：头目一直显示，没有头目就显示刚打的那个
    const list = enemies(w);
    const boss = list.find((a) => a.kind !== 'grunt');
    const e = boss ?? list.find((a) => a.id === w.focus);
    if (e) {
      const W = boss ? 480 : 300;
      const x = VIEW_W - 24 - W;
      this.bar(e.id, x, 26, W, boss ? 20 : 14, e.f.hp, e.hpMax, boss ? '#ff9a1f' : '#ff5d6c', true);
      ctx.font = `bold 14px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.strokeText(e.name, VIEW_W - 24, 18);
      ctx.fillText(e.name, VIEW_W - 24, 18);
    }

    // 中间：第几关、走到哪了、分数
    const st = w.stages[w.stage];
    ctx.textAlign = 'center';
    ctx.font = `bold 15px ${FONT}`;
    ctx.fillStyle = '#e8e8f0';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    const title = st.map ? st.name : tr(`第 ${w.stage + 1} 关 · ${st.name}`, `Stage ${w.stage + 1} · ${st.name}`);
    ctx.strokeText(title, VIEW_W / 2, 22);
    ctx.fillText(title, VIEW_W / 2, 22);
    const total = st.waves[st.waves.length - 1].at;
    const PW = 180;
    ctx.fillStyle = 'rgba(8,6,12,0.82)';
    ctx.fillRect(VIEW_W / 2 - PW / 2 - 2, 30, PW + 4, 8);
    ctx.fillStyle = '#7ee2a0';
    ctx.fillRect(VIEW_W / 2 - PW / 2, 32, PW * Math.min(1, stageScroll(w) / total), 4);
    st.waves.forEach((wv, i) => {
      ctx.fillStyle = i < w.wave ? '#7ee2a0' : wv.boss ? '#ff9a1f' : '#8b8fa3';
      ctx.fillRect(VIEW_W / 2 - PW / 2 + (PW * wv.at) / total - 2, 29, 4, 10);
    });
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = '#ffd166';
    const score = tr(`分数 ${w.score}　击倒 ${w.kos}`, `Score ${w.score}   KOs ${w.kos}`);
    ctx.strokeText(score, VIEW_W / 2, 56);
    ctx.fillText(score, VIEW_W / 2, 56);

    // 提示：捡到了什么、什么坏了
    ctx.font = `bold 16px ${FONT}`;
    w.notices.forEach((n, i) => {
      ctx.globalAlpha = Math.min(1, n.t / 30);
      ctx.strokeText(n.text, VIEW_W / 2, 96 + i * 22);
      ctx.fillStyle = '#fff';
      ctx.fillText(n.text, VIEW_W / 2, 96 + i * 22);
    });
    ctx.restore();
  }

  private drawBanners(w: World, ui: BrawlUi): void {
    const st = w.stages[w.stage];
    if (w.phase === 'intro') {
      this.banner(tr(`第 ${w.stage + 1} 关`, `STAGE ${w.stage + 1}`), 300, 64, '#ffd166');
      this.banner(st.name, 350, 26, '#fff');
    } else if (w.phase === 'advance' && w.phaseFrame % 50 < 32) {
      const ctx = this.ctx;
      ctx.save();
      ctx.font = `bold 44px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#000';
      ctx.fillStyle = '#7ee2a0';
      ctx.strokeText('GO ▶', VIEW_W - 40, 240);
      ctx.fillText('GO ▶', VIEW_W - 40, 240);
      ctx.restore();
    } else if (w.phase === 'fight' && w.phaseFrame < 70 && st.waves[w.wave]?.boss) {
      this.banner(tr('头目出现！', 'BOSS!'), 300, 56, '#ff9a1f');
    } else if (w.phase === 'clear') {
      this.banner(w.stage + 1 >= w.stages.length ? tr('全部通关！', 'ALL CLEAR!') : tr('过关！', 'STAGE CLEAR!'), 300, 64, '#7ee2a0');
    } else if (w.phase === 'won') {
      this.banner(tr('胜利', 'VICTORY'), 300, 72, '#ffd166');
    } else if (w.phase === 'lost') {
      this.banner('GAME OVER', 300, 72, '#ff5d6c');
    }
    if (ui.paused) this.banner(tr('暂停', 'Paused'), 420, 30, '#ffd166');
  }
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
