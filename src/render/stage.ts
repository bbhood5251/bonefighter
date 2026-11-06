// 场景：末世废土城市。黄昏的污染天空、倒塌的高楼剪影（零星亮着窗）、电线、龟裂的柏油地和积水里的霓虹倒影。
// 不动的部分只画一次缓存成图（每帧贴一张图），每帧只画会动的：闪烁的霓虹招牌、飘的沙尘、地上的倒影。
// 发光同样用叠描边，不用 filter / shadowBlur。

const MARGIN = 20;

/** 固定种子的伪随机（每次打开场景都一样） */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class Stage {
  private cache: HTMLCanvasElement | null = null;

  constructor(
    private w: number,
    private h: number,
    private ground: number,
    private dpr: number,
  ) {}

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    if (!this.cache) this.cache = this.bake();
    ctx.drawImage(this.cache, -MARGIN, -MARGIN, this.w + MARGIN * 2, this.h + MARGIN * 2);
    this.drawSign(ctx, now);
    this.drawReflections(ctx, now);
    this.drawDust(ctx, now);
  }

  // ---------------------------------------------------------------- 不动的部分

  private bake(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = (this.w + MARGIN * 2) * this.dpr;
    c.height = (this.h + MARGIN * 2) * this.dpr;
    const ctx = c.getContext('2d')!;
    ctx.scale(this.dpr, this.dpr);
    ctx.translate(MARGIN, MARGIN);
    const { w, ground: G } = this;
    const rnd = lcg(20261106);

    // 天空：顶上发紫的夜色 → 地平线附近被烟尘染成橙红
    const sky = ctx.createLinearGradient(0, -MARGIN, 0, G);
    sky.addColorStop(0, '#0d0918');
    sky.addColorStop(0.45, '#2c1230');
    sky.addColorStop(0.78, '#7a2b2e');
    sky.addColorStop(1, '#c4562c');
    ctx.fillStyle = sky;
    ctx.fillRect(-MARGIN, -MARGIN, w + MARGIN * 2, G + MARGIN);

    // 低垂的大太阳：被横向切开几道（烟尘层）
    const sx = w * 0.62;
    const sy = G - 150;
    const sun = ctx.createRadialGradient(sx, sy, 10, sx, sy, 170);
    sun.addColorStop(0, 'rgba(255,190,110,0.95)');
    sun.addColorStop(0.45, 'rgba(255,120,60,0.55)');
    sun.addColorStop(1, 'rgba(255,90,50,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(sx - 180, sy - 180, 360, 360);
    ctx.fillStyle = 'rgba(255,170,90,0.85)';
    ctx.beginPath();
    ctx.arc(sx, sy, 72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7a2b2e';
    for (let i = 0; i < 6; i++) ctx.fillRect(sx - 80, sy + 8 + i * 11, 160, 2 + i * 1.3);

    // 远处的高楼剪影（有的楼顶塌了一半）
    this.skyline(ctx, rnd, G - 70, 220, '#2a1428', 0.35, 'rgba(255,170,90,0.22)');
    // 薄雾
    const haze = ctx.createLinearGradient(0, G - 260, 0, G);
    haze.addColorStop(0, 'rgba(196,86,44,0)');
    haze.addColorStop(1, 'rgba(196,86,44,0.35)');
    ctx.fillStyle = haze;
    ctx.fillRect(-MARGIN, G - 260, w + MARGIN * 2, 260);
    // 近处的废墟（更暗、更高、窗户偶尔亮着霓虹色）
    this.skyline(ctx, rnd, G, 330, '#170c18', 0.35, null);
    // 近景前面再罩一层烟尘：让角色（偏暗）在亮一点的背景前站得出来
    const smog = ctx.createLinearGradient(0, G - 230, 0, G);
    smog.addColorStop(0, 'rgba(150,62,48,0)');
    smog.addColorStop(0.6, 'rgba(150,62,48,0.32)');
    smog.addColorStop(1, 'rgba(176,80,50,0.5)');
    ctx.fillStyle = smog;
    ctx.fillRect(-MARGIN, G - 230, w + MARGIN * 2, 230);

    // 电线：在近处的楼之间垂下来
    ctx.strokeStyle = 'rgba(10,6,12,0.85)';
    ctx.lineWidth = 1.5;
    for (const [x0, y0, x1, y1, sag] of [
      [-20, 300, 260, 350, 50],
      [260, 350, 520, 290, 40],
      [760, 300, 1050, 330, 60],
      [1050, 330, 1300, 280, 35],
      [-20, 340, 300, 380, 30],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + sag, x1, y1);
      ctx.stroke();
    }

    // 地面：龟裂的柏油 + 沙
    const floor = ctx.createLinearGradient(0, G, 0, this.h + MARGIN);
    floor.addColorStop(0, '#3a2724');
    floor.addColorStop(0.35, '#22171a');
    floor.addColorStop(1, '#0e0a0d');
    ctx.fillStyle = floor;
    ctx.fillRect(-MARGIN, G, w + MARGIN * 2, this.h - G + MARGIN);
    // 透视的路面接缝
    ctx.strokeStyle = 'rgba(255,200,160,0.06)';
    ctx.lineWidth = 1;
    for (let x = -640; x <= w + 640; x += 80) {
      ctx.beginPath();
      ctx.moveTo(w / 2 + (x - w / 2) * 0.55, G);
      ctx.lineTo(x, this.h);
      ctx.stroke();
    }
    // 裂缝
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 14; i++) {
      let x = rnd() * w;
      let y = G + 8 + rnd() * (this.h - G - 10);
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (rnd() - 0.5) * 70;
        y += (rnd() - 0.3) * 14;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // 沙堆
    ctx.fillStyle = 'rgba(150,95,60,0.18)';
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.ellipse(rnd() * w, G + 6 + rnd() * 50, 60 + rnd() * 90, 5 + rnd() * 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 两侧的杂物：油桶、轮胎
    this.barrel(ctx, 28, G, '#5a2f22');
    this.barrel(ctx, 62, G + 6, '#3e3a2c');
    this.barrel(ctx, w - 40, G + 2, '#4a2a26');
    ctx.fillStyle = '#0d0a0d';
    ctx.beginPath();
    ctx.ellipse(w - 96, G + 14, 20, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22191b';
    ctx.beginPath();
    ctx.ellipse(w - 96, G + 13, 8, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 地平线的一道亮边
    ctx.strokeStyle = 'rgba(255,170,120,0.28)';
    ctx.beginPath();
    ctx.moveTo(-MARGIN, G + 0.5);
    ctx.lineTo(w + MARGIN, G + 0.5);
    ctx.stroke();
    return c;
  }

  /** 一排楼：底在 base，最高 maxH；windows = 窗户亮的概率 */
  private skyline(ctx: CanvasRenderingContext2D, rnd: () => number, base: number, maxH: number, color: string, windows: number, warm: string | null): void {
    const NEON = ['rgba(255,60,170,0.7)', 'rgba(40,230,255,0.65)', 'rgba(255,170,60,0.7)'];
    let x = -MARGIN - rnd() * 40;
    while (x < this.w + MARGIN) {
      const bw = 50 + rnd() * 110;
      const bh = maxH * (0.35 + rnd() * 0.65);
      const top = base - bh;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.lineTo(x, top);
      // 塌掉一半的楼顶：锯齿
      if (rnd() < 0.5) {
        const n = 3 + Math.floor(rnd() * 4);
        for (let i = 1; i <= n; i++) ctx.lineTo(x + (bw * i) / n, top + rnd() * bh * 0.25);
      } else {
        ctx.lineTo(x + bw * 0.3, top);
        ctx.lineTo(x + bw * 0.3, top - 14 - rnd() * 20);
        ctx.lineTo(x + bw * 0.34, top - 14 - rnd() * 20);
        ctx.lineTo(x + bw * 0.34, top);
        ctx.lineTo(x + bw, top);
      }
      ctx.lineTo(x + bw, base);
      ctx.closePath();
      ctx.fill();
      // 窗户
      for (let wy = top + 14; wy < base - 10; wy += 13) {
        for (let wx = x + 7; wx < x + bw - 8; wx += 11) {
          if (rnd() > windows * 0.18) continue;
          ctx.fillStyle = warm ?? NEON[Math.floor(rnd() * NEON.length)];
          ctx.fillRect(wx, wy, 4, 6);
        }
      }
      x += bw + rnd() * 18;
    }
  }

  private barrel(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
    ctx.fillStyle = '#0b0a10';
    ctx.fillRect(x - 15, y - 44, 30, 44);
    ctx.fillStyle = color;
    ctx.fillRect(x - 13, y - 42, 26, 40);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - 13, y - 30, 26, 3);
    ctx.fillRect(x - 13, y - 16, 26, 3);
    ctx.fillRect(x + 4, y - 42, 9, 40);
    ctx.fillStyle = 'rgba(255,160,90,0.18)';
    ctx.fillRect(x - 11, y - 42, 3, 40);
  }

  // ---------------------------------------------------------------- 会动的部分

  /** 斜挂在左边废楼上的霓虹招牌，偶尔闪一下 */
  private drawSign(ctx: CanvasRenderingContext2D, now: number): void {
    const t = now / 1000;
    // 大部分时间亮着，偶尔连闪两下
    const phase = t % 6.3;
    const on = !(phase > 5.6 && phase < 5.75) && !(phase > 5.85 && phase < 5.95);
    ctx.save();
    ctx.translate(178, 360);
    ctx.rotate(-0.06);
    ctx.fillStyle = 'rgba(8,5,10,0.9)';
    ctx.fillRect(-70, -26, 140, 46);
    ctx.strokeStyle = '#2a2230';
    ctx.lineWidth = 3;
    ctx.strokeRect(-70, -26, 140, 46);
    ctx.font = 'bold 30px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const glow = (color: string, text: string, x: number) => {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color.replace('1)', '0.18)');
      ctx.lineWidth = 9;
      ctx.strokeText(text, x, -2);
      ctx.strokeStyle = color.replace('1)', '0.45)');
      ctx.lineWidth = 4;
      ctx.strokeText(text, x, -2);
      ctx.fillStyle = '#fff4fb';
      ctx.fillText(text, x, -2);
    };
    if (on) glow('rgba(255,50,170,1)', '废土', -20);
    else {
      ctx.fillStyle = 'rgba(120,40,90,0.6)';
      ctx.fillText('废土', -20, -2);
    }
    // 第二块小牌子不闪
    ctx.font = 'bold 15px Consolas, monospace';
    glow('rgba(40,230,255,1)', '24H', 42);
    ctx.restore();
  }

  /** 积水里的霓虹倒影：随时间轻微晃动 */
  private drawReflections(ctx: CanvasRenderingContext2D, now: number): void {
    const t = now / 1000;
    const G = this.ground;
    const pools: [number, number, number, string][] = [
      [190, G + 34, 120, '255,50,170'],
      [930, G + 52, 160, '40,230,255'],
      [560, G + 70, 90, '255,150,60'],
    ];
    for (const [x, y, rw, rgb] of pools) {
      ctx.fillStyle = 'rgba(10,8,14,0.55)';
      ctx.beginPath();
      ctx.ellipse(x, y, rw, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let k = 0; k < 3; k++) {
        const wob = Math.sin(t * 2 + k * 1.7 + x) * 6;
        ctx.fillStyle = `rgba(${rgb},${0.22 - k * 0.06})`;
        ctx.fillRect(x - rw * 0.55 + wob, y - 3 + k * 2.5, rw * (0.7 - k * 0.15), 1.6);
      }
    }
  }

  /** 风吹过的沙尘：按时间算位置，不存状态 */
  private drawDust(ctx: CanvasRenderingContext2D, now: number): void {
    const t = now / 1000;
    ctx.fillStyle = 'rgba(230,170,120,0.35)';
    for (let i = 0; i < 26; i++) {
      const speed = 30 + (i % 7) * 14;
      const x = ((i * 97 + t * speed) % (this.w + 80)) - 40;
      const y = this.ground - 20 - ((i * 53) % 260) + Math.sin(t * 1.3 + i) * 8;
      const r = 0.8 + (i % 3) * 0.5;
      ctx.fillRect(x, y, r * 2, r);
    }
  }
}
