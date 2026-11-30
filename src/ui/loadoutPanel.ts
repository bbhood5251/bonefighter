import { GEAR_SLOTS } from '../logic/gear';
import type { GearWear } from '../logic/build';
import { SLOT_SHORT } from '../render/wear';
import { powerOf, powerTip } from '../logic/power';
import { RIM_COLORS } from '../equipment/rim';
import { getSession } from '../account/session';
import { kitPayload } from '../account/share';
import { openShareDialog } from '../account/ui';
import { KITS } from '../data/kits';
import { COSMETIC_SLOTS, EQUIP_SLOTS, type EquipSlot, type Loadout } from '../equipment/types';
import { carryRelief, findItem, loadoutItems, loadoutSkills, loadoutStats, slotItems } from '../equipment/registry';
import { QUICK_DMG_PCT, WEIGHT_LIMIT, computeBuild, quickCandidates } from '../logic/build';
import { MOVES } from '../data/moves';
import { loadoutBuild } from '../equipment/registry';
import { STANCES } from '../render/stances';
import { COLOR_KEYS, cleanColors, colorSpec, paletteFor, parseColors, type ColorKey } from '../render/colors';
import { STAGES, loadStagePref, saveStagePref } from '../render/stage';
import { VICTORIES, victoryById } from '../render/victory';
import { BODIES, FRAME_RANGE, bodyById, bodySpec } from '../data/bodies';
import { formatCheck, ruleHow, tagName } from './skillText';

// 配装面板（DOM）。改动立即反映到画面上的外观；属性在「应用并重开」后进入对局。

/** 一键技能槽的按法（下标 = 槽） */
export const QUICK_KEYS = ['技能键', '→ + 技能键', '↓ + 技能键', '← + 技能键'];

export interface LoadoutPanelHandlers {
  onPreview(loadouts: [Loadout, Loadout], stances: [string, string]): void;
  onApply(loadouts: [Loadout, Loadout], stances: [string, string], quick: [string[], string[]], bodies: [string, string]): void;
  onClose(): void;
  /** 换了胜利动作（纯外观，立刻生效并保存，不用重开） */
  onVictory?(victories: [string, string]): void;
  /** 舞台改了（'auto' 或主题 id；纯外观，立刻生效） */
  onStage?(id: string): void;
  /** 配色改了（纯外观，改了立刻生效并保存） */
  onColors?(colors: [string, string]): void;
  /** 换了体型：外观立刻预览；属性要「应用并重开」后才生效 */
  onBody?(bodies: [string, string]): void;
}

export class LoadoutPanel {
  private loadouts: [Loadout, Loadout];
  private stances: [string, string];
  private quick: [string[], string[]];
  private victories: [string, string];
  private colors: [string, string];
  private bodies: [string, string];

  constructor(
    private root: HTMLElement,
    initial: [Loadout, Loadout],
    initialStances: [string, string],
    initialQuick: [string[], string[]],
    private handlers: LoadoutPanelHandlers,
    initialVictories: [string, string] = ['', ''],
    initialBodies: [string, string] = ['', ''],
    initialColors: [string, string] = ['', ''],
  ) {
    this.bodies = [bodyById(initialBodies[0]).id, bodyById(initialBodies[1]).id];
    this.victories = [victoryById(initialVictories[0]).id, victoryById(initialVictories[1]).id];
    this.colors = [cleanColors(initialColors[0]), cleanColors(initialColors[1])];
    this.loadouts = structuredClone(initial);
    this.stances = [...initialStances];
    this.quick = [[...initialQuick[0]], [...initialQuick[1]]];
    this.render();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
  }

  /** 装备库变化（编辑器保存了新装备）时刷新选项 */
  refresh(): void {
    if (this.isOpen) this.render();
  }

  private render(): void {
    this.root.innerHTML = `
      <div class="lp-head">
        <h2>配装</h2>
        <span class="lp-hint">外观即时预览，属性在「应用并重开」后生效</span>
        <a href="./editor.html" target="_blank" class="lp-link">打开装备编辑器 ↗</a>
        <a href="./moves.html" target="_blank" class="lp-link" style="margin-left:12px">打开招式编辑器 ↗</a>
      </div>
      <div class="lp-cols">${[0, 1].map((i) => this.column(i as 0 | 1)).join('')}</div>
      <div class="lp-actions">
        <button data-act="apply" class="primary">应用并重开</button>
        <button data-act="close">关闭（6）</button>
        <label class="lp-stage" title="对战的舞台，只是好看，换了立刻生效。自动 = 按双方的配装挑一个（联机时双方一致）">舞台 <select data-stage>
          <option value="auto">自动</option>${STAGES.map((s) => `<option value="${s.id}"${s.id === loadStagePref() ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select></label>
      </div>`;
    // 装备卡片：鼠标停在某个部位上（或者键盘选到它），旁边浮出这件装备的图、属性、标签和它带来的招式
    const card = document.createElement('div');
    card.className = 'lp-card';
    card.hidden = true;
    this.root.append(card);
    this.root.querySelectorAll<HTMLSelectElement>('select[data-slot]').forEach((sel) => {
      const label = sel.closest('label')!;
      const show = () => {
        const html = itemCard(this.loadouts[Number(sel.dataset.p)], sel.dataset.slot as EquipSlot, this.stances[Number(sel.dataset.p)], this.bodies[Number(sel.dataset.p)]);
        card.hidden = !html;
        if (!html) return;
        card.innerHTML = html;
        // 按窗口定位（面板本身会滚动、会裁掉超出去的部分）：默认在这一行下面，下面放不下就放到上面
        const r = label.getBoundingClientRect();
        card.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - 268))}px`;
        const below = r.bottom + 4;
        card.style.top = `${below + card.offsetHeight > window.innerHeight - 4 ? Math.max(4, r.top - card.offsetHeight - 4) : below}px`;
      };
      const hide = () => (card.hidden = true);
      label.addEventListener('mouseenter', show);
      label.addEventListener('mouseleave', hide);
      sel.addEventListener('focus', show);
      sel.addEventListener('blur', hide);
      // 下拉展开时卡片会挡住选项：按下就收起来
      sel.addEventListener('mousedown', hide);
    });
    this.root.querySelector<HTMLSelectElement>('select[data-stage]')?.addEventListener('change', (e) => {
      const id = (e.target as HTMLSelectElement).value;
      saveStagePref(id);
      this.handlers.onStage?.(id);
    });

    this.root.querySelectorAll<HTMLSelectElement>('select[data-p]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const p = Number(sel.dataset.p) as 0 | 1;
        const slot = sel.dataset.slot as keyof Loadout;
        if (sel.value) this.loadouts[p][slot] = sel.value;
        else delete this.loadouts[p][slot];
        this.handlers.onPreview(structuredClone(this.loadouts), [...this.stances]);
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-kit]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const kit = KITS.find((k) => k.id === sel.value);
        if (!kit) return;
        this.loadouts[Number(sel.dataset.kit)] = structuredClone(kit.loadout);
        this.handlers.onPreview(structuredClone(this.loadouts), [...this.stances]);
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-frame]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const [p, key] = sel.dataset.frame!.split(':');
        const cur = bodyById(this.bodies[Number(p)]);
        const v = Number(sel.value);
        this.bodies[Number(p)] = bodySpec(cur.base, key === 'size' ? v : cur.size, key === 'girth' ? v : cur.girth);
        this.handlers.onBody?.([...this.bodies]);
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-stance]').forEach((sel) => {
      sel.addEventListener('change', () => {
        this.stances[Number(sel.dataset.stance)] = sel.value;
        this.handlers.onPreview(structuredClone(this.loadouts), [...this.stances]);
        // 站姿也参与技能解锁，技能表要跟着变
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-body]').forEach((sel) => {
      sel.addEventListener('change', () => {
        // 换体型不动体格（大小 / 胖瘦）
        const p = Number(sel.dataset.body);
        const cur = bodyById(this.bodies[p]);
        this.bodies[p] = bodySpec(sel.value, cur.size, cur.girth);
        this.handlers.onBody?.([...this.bodies]);
        // 体型带属性修正，属性和技能表都要跟着变
        this.render();
      });
    });
    // 配色：拖色盘时只换颜色不重画面板（重画会把色盘关掉），松手后才重画
    this.root.querySelectorAll<HTMLInputElement>('input[data-color]').forEach((inp) => {
      const set = (redraw: boolean) => {
        const [p, key] = inp.dataset.color!.split(':');
        const cur = parseColors(this.colors[Number(p)]);
        cur[key as ColorKey] = inp.value;
        this.colors[Number(p)] = colorSpec(cur);
        this.handlers.onColors?.([...this.colors]);
        if (redraw) this.render();
      };
      inp.addEventListener('input', () => set(false));
      inp.addEventListener('change', () => set(true));
    });
    this.root.querySelectorAll<HTMLButtonElement>('button[data-color-reset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.colors[Number(btn.dataset.colorReset)] = '';
        this.handlers.onColors?.([...this.colors]);
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-victory]').forEach((sel) => {
      sel.addEventListener('change', () => {
        this.victories[Number(sel.dataset.victory)] = sel.value;
        this.handlers.onVictory?.([...this.victories]);
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-quick]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const [p, i] = sel.dataset.quick!.split(':').map(Number);
        const q = this.quick[p];
        q[i] = sel.value;
        // 同一招只能放一个槽：别的槽手动选了同一招就改回自动
        q.forEach((v, j) => {
          if (j !== i && v === sel.value && v && v !== '-') q[j] = '';
        });
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-share]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = Number(btn.dataset.share) as 0 | 1;
        const owner = getSession()?.name;
        const title = prompt('给这套配装起个名字', owner ? `${owner} 的配装` : '我的配装');
        if (title == null) return;
        openShareDialog('kit', title.trim() || '我的配装', () => kitPayload(this.loadouts[p], this.stances[p]));
      });
    });
    this.root.querySelector('[data-act="apply"]')!.addEventListener('click', () => {
      this.handlers.onApply(structuredClone(this.loadouts), [...this.stances], [[...this.quick[0]], [...this.quick[1]]], [...this.bodies]);
    });
    this.root.querySelector('[data-act="close"]')!.addEventListener('click', () => this.handlers.onClose());
  }

  private column(p: 0 | 1): string {
    const l = this.loadouts[p];
    const rows = EQUIP_SLOTS.map((slot) => {
      const opts = slotItems(slot.id)
        .map((it) => {
          const sel = l[slot.id] === it.id ? ' selected' : '';
          return `<option value="${esc(it.id)}"${sel}>${it.custom ? '★ ' : ''}${esc(it.name)}${COSMETIC_SLOTS.has(slot.id) ? '' : `　${statLine(it.stats)}${it.carry ? ` 助力${it.carry}%` : ''}`}</option>`;
        })
        .join('');
      // 外观部位：只改样子。没有内置的，从素材工作台导入方案包，或者在装备编辑器里自己做
      const tip = slot.id === 'hair' ? '发型：代替角色自带的头发，不带属性' : slot.id === 'face' ? '脸：头本身的样子（带表情），不带属性。男女老少主要看这里，和躯体、体型随便搭' : slot.id === 'skin' ? '躯体：脖子以下的身体（躯干、四肢的图），不带属性。跟着体型收细、跟着体格变宽，配哪种体型都行' : '';
      return `<label${tip ? ` title="${tip}"` : ''}><span>${slot.name}</span><select data-p="${p}" data-slot="${slot.id}"><option value="">— 无 —</option>${opts}</select></label>`;
    }).join('');
    const stanceOpts = STANCES.map(
      (s) => `<option value="${s.id}" title="${esc(s.desc)}"${s.id === this.stances[p] ? ' selected' : ''}>${esc(s.name)}</option>`,
    ).join('');
    const cur = STANCES.find((s) => s.id === this.stances[p]);
    const kitOpts = KITS.map((k) => `<option value="${k.id}" title="${esc(k.blurb)}">${esc(k.name)}：${esc(k.blurb)}</option>`).join('');
    const kitRow = `<label><span>套装</span><select data-kit="${p}"><option value="">一键套用…</option>${kitOpts}</select></label>`;
    const stanceRow = `<label title="${esc(cur?.desc ?? '')}"><span>站姿</span><select data-stance="${p}">${stanceOpts}</select></label>`;

    const winOpts = VICTORIES.map(
      (v) => `<option value="${v.id}" title="${esc(v.desc)}"${v.id === this.victories[p] ? ' selected' : ''}>${esc(v.name)}</option>`,
    ).join('');
    const winRow = `<label title="赢下一回合后摆的姿势（只是好看，换了立刻生效）"><span>胜利动作</span><select data-victory="${p}">${winOpts}</select></label>`;

    const body = bodyById(this.bodies[p]);
    const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
    const bodyOpts = BODIES.map((x) => {
      const d = (['str', 'agi', 'end', 'wgt', 'mag'] as const).filter((k) => x.stats[k]).map((k) => `${{ str: '力', agi: '敏', end: '耐', wgt: '重', mag: '魔' }[k]}${sign(x.stats[k] ?? 0)}`);
      return `<option value="${x.id}" title="${esc(x.desc)}"${x.id === body.base ? ' selected' : ''}>${esc(x.name)}${d.length ? `　${d.join(' ')}` : ''}</option>`;
    }).join('');
    const bodyRow = `<label title="${esc(body.desc)}"><span>体型</span><select data-body="${p}">${bodyOpts}</select></label>`;

    // 体格：大小 / 胖瘦，各一个下拉（每档 5%）。真的会改判定，属性修正写在提示里
    const frameSel = (key: 'size' | 'girth', label: string, tip: string) => {
      const [lo, hi]: readonly [number, number] = FRAME_RANGE[key];
      let opts = '';
      for (let v = lo; v <= hi; v += FRAME_RANGE.step) opts += `<option value="${v}"${v === body[key] ? ' selected' : ''}>${v}%${v === 100 ? '（标准）' : ''}</option>`;
      return `<label title="${esc(tip)}"><span>${label}</span><select data-frame="${p}:${key}">${opts}</select></label>`;
    };
    const frameRow =
      frameSel('size', '大小', '整个人等比放大 / 缩小，判定跟着变：大个子手长脚长、投得远，但靶子也大；小个子难打中，有些高处的招会从头顶挥空，但自己够不着人。每 10% 力 ±1、敏 ∓1，每 5% 重量 ±1') +
      frameSel('girth', '胖瘦', '只改身体的宽度：胖的更容易被打中、更占位置，但更重更耐打；瘦的反过来。攻击距离不变。每 5% 耐 ±1、重量 ±1，每 10% 敏 ∓1');

    // 配色：身体几种主要颜色，各一个色盘；没改的显示这一侧默认的颜色
    const pal = paletteFor(p, this.colors[p]);
    const custom = parseColors(this.colors[p]);
    const colorRow = `<div class="lp-colors" title="身体的配色，只是好看，换了立刻生效。换了「外观」的部位不用这些颜色"><span>配色</span>${COLOR_KEYS.map(
      (c) => `<label title="${esc(c.tip)}${custom[c.id] ? '' : '（默认）'}"><input type="color" data-color="${p}:${c.id}" value="${pal[c.id]}" />${c.name}</label>`,
    ).join('')}${this.colors[p] ? `<button type="button" data-color-reset="${p}" title="恢复这一侧默认的配色">默认</button>` : ''}</div>`;

    const st = loadoutStats(l, body.id);
    const b = computeBuild(st, undefined, undefined, body);
    const full = loadoutBuild(l, this.quick[p], this.stances[p], this.bodies[p]);
    const pw = powerOf(full);
    const tags = [...new Set(loadoutItems(l).flatMap((it) => it.tags))];
    const over = st.wgt > WEIGHT_LIMIT;
    const relief = carryRelief(loadoutItems(l));
    const pct = (v: number) => `<b class="${v > 100 ? 'up' : v < 100 ? 'down' : ''}">${v}%</b>`;
    return `
      <section class="lp-col">
        <h3>P${p + 1} <button data-share="${p}" class="lp-share" title="生成分享码，朋友可以一键导入这套配装（连同用到的自定义装备和招式）">分享这套</button></h3>
        <div class="lp-slots">${rows}${bodyRow}${frameRow}${stanceRow}${winRow}${kitRow}</div>
        ${colorRow}
        <div class="lp-power" title="${esc(powerTip(pw))}">战力 <b>${pw.total}</b><small>${pw.parts.map((x) => `${x.label} ${x.score}`).join(' · ')}</small></div>
        ${gearRow(full.gear)}
        <div class="lp-stats">
          <span title="主要加力的装备，轮廓泛这个颜色的光"><i style="color:${RIM_COLORS.str}">力</i> <b>${st.str}</b></span><span title="主要加敏的装备，轮廓泛这个颜色的光"><i style="color:${RIM_COLORS.agi}">敏</i> <b>${st.agi}</b></span><span title="主要加耐的装备，轮廓泛这个颜色的光"><i style="color:${RIM_COLORS.end}">耐</i> <b>${st.end}</b></span><span title="魔法招式的伤害、魔法技能的解锁门槛。主要加魔的装备，轮廓泛这个颜色的光"><i style="color:${RIM_COLORS.mag}">魔</i> <b>${st.mag}</b></span>
          <span${relief ? ' title="带助力的装备减掉了其他装备的一部分重量"' : ''}>重量 <b class="${over ? 'down' : ''}">${st.wgt}</b> / ${WEIGHT_LIMIT}${over ? '（超重）' : ''}${relief ? `<small>（助力 −${relief}）</small>` : ''}</span>
        </div>
        <div class="lp-derived">
          <span>体力 <b>${b.maxHp}</b></span>
          <span>伤害 ${pct(b.dmgPct)}</span>
          <span title="魔法招式（波动、炎柱、地雷……）的伤害，看魔不看力">魔法 ${pct(b.magPct)}</span>
          <span>移速 ${pct(b.speedPct)}</span>
          <span>跳跃 ${pct(b.jumpPct)}</span>
          <span>奔跑 ${pct(b.runPct)}</span>
          <span title="后跳距离 / 总帧数 / 起手无敌帧">后跳 <b>${b.backdashDist}</b>px · <b>${b.backdashFrames}</b> 帧 · 无敌 <b>${b.backdashInvuln}</b></span>
          <span title="松开前进后滑行的帧数">刹车 <b>${b.runStop}</b> 帧</span>
          <span>普通技收招 <b class="${b.recoveryCut ? 'up' : ''}">-${b.recoveryCut} 帧</b></span>
          <span>受击退 ${pct(b.pushTakenPct)}</span>
          <span>受击飞 ${pct(b.launchTakenPct)}</span>
          <span title="站着时的受击框（宽 × 高，像素）。标准体格是 48 × 156">受击框 <b class="${b.sizePct !== 100 || b.girthPct !== 100 ? 'up' : ''}">${b.hurt.stand[0].w} × ${b.hurt.stand[1].y + b.hurt.stand[1].h}</b></span>
          <span title="攻击框、投技距离按大小缩放">攻击距离 ${pct(b.sizePct)}</span>
        </div>
        <div class="lp-tags">${tags.map((t) => `<i>${esc(tagName(t))}</i>`).join('') || '<em>无标签</em>'}</div>
        ${this.quickRows(p)}
        <div class="lp-skills">${skillRows(l, this.stances[p], this.bodies[p])}</div>
      </section>`;
  }

  /** 一键技能：槽数由装备/属性决定，每个槽可以选放哪招（自动 = 按必杀技优先顺序补上） */
  private quickRows(p: 0 | 1): string {
    const b = loadoutBuild(this.loadouts[p], this.quick[p], this.stances[p], this.bodies[p]);
    const cands = quickCandidates(b);
    const name = (id: string) => (b.moveData[id] ?? MOVES[id])?.name ?? id;
    const rows = b.quick.map((cur, i) => {
      const want = this.quick[p][i] ?? '';
      const opts = [
        `<option value="">自动${want === '' && cur ? `（${esc(name(cur))}）` : ''}</option>`,
        `<option value="-"${want === '-' ? ' selected' : ''}>— 空 —</option>`,
        ...cands.map((id) => `<option value="${esc(id)}"${want === id ? ' selected' : ''}>${esc(name(id))}</option>`),
      ].join('');
      return `<label><span>${QUICK_KEYS[i]}</span><select data-quick="${p}:${i}">${opts}</select></label>`;
    });
    const hint = b.quickSlots
      ? `按法见左边，直接使出，伤害 ×${QUICK_DMG_PCT / 100}。敏捷 ≥ 18、科技装备可以多开槽`
      : '没有一键技能槽';
    return `
        <div class="lp-quick">
          <div class="lp-quick-head"><b>一键技能</b> <span>${b.quickSlots} 槽</span> <em>${hint}</em></div>
          ${cands.length ? `<div class="lp-slots lp-quick-slots">${rows.join('')}</div>` : '<em>还没有解锁可以放进槽里的必杀技</em>'}
        </div>`;
  }
}

/** 技能解锁表：已解锁的显示指令，未解锁的显示还差什么 */
function skillRows(l: Loadout, stance: string, body: string): string {
  return loadoutSkills(l, stance, body)
    .report.map(({ rule, ok, checks, shadowedBy }) => {
      const need = checks
        .map((c) => `<span class="${c.ok ? 'ok' : 'miss'}">${c.ok ? '✓' : '✗'} ${esc(formatCheck(c))}</span>`)
        .join('');
      const on = ok && !shadowedBy;
      const shadow = shadowedBy ? `<span class="miss">被「${esc(shadowedBy.name)}」覆盖</span>` : '';
      return `
        <div class="lp-skill ${on ? 'on' : 'off'}" title="${esc(rule.desc)}">
          <b>${on ? '★' : '☆'} ${esc(rule.name)}${rule.custom ? ' <small>✎</small>' : ''}</b><kbd>${esc(ruleHow(rule))}</kbd>${shadow}
          <span class="lp-need">${need}</span>
        </div>`;
    })
    .join('');
}

/**
 * 一件装备的卡片：图、名字、属性、标签，以及「这件带来的招式」（脱掉它就没了的那些）。
 * 这个部位没穿东西返回空串
 */
export function itemCard(l: Loadout, slot: EquipSlot, stance: string, body: string): string {
  const it = findItem(l[slot]);
  if (!it) return '';
  const imgs = it.parts.slice(0, 4).map((p) => `<img src="${esc(p.image45 ?? p.image)}" alt="" />`).join('');
  const slotName = EQUIP_SLOTS.find((s) => s.id === slot)?.name ?? slot;
  const head = `<div class="lp-card-art">${imgs}</div><b>${it.custom ? '★ ' : ''}${esc(it.name)}</b><small>${esc(slotName)}${it.art ? ' · 带立绘' : ''}</small>`;
  if (COSMETIC_SLOTS.has(slot)) return `${head}<p>只改样子，不带属性和标签。</p>`;
  const names = (lo: Loadout) => new Set(loadoutSkills(lo, stance, body).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.name));
  const without = { ...l };
  delete without[slot];
  const base = names(without);
  const gained = [...names(l)].filter((n) => !base.has(n));
  const tags = it.tags.map((t) => `<i>${esc(tagName(t))}</i>`).join('') || '<em>无标签</em>';
  return `${head}<p>${statLine(it.stats)}${it.carry ? `　<span title="穿着它时，其他装备的重量合计减这么多">助力 ${it.carry}%</span>` : ''}</p><div class="lp-tags">${tags}</div><p class="lp-card-skills">${
    gained.length ? `这件带来的招式：${gained.map(esc).join('、')}` : '脱掉它不会少招式（它的标签 / 属性没有凑成别的条件）'
  }</p>`;
}

function statLine(s: { str: number; agi: number; end: number; wgt: number; mag?: number }): string {
  const f = (k: string, v: number) => (v ? `${k}${v > 0 ? '+' : ''}${v}` : '');
  return [f('力', s.str), f('敏', s.agi), f('耐', s.end), f('重', s.wgt), f('魔', s.mag ?? 0)].filter(Boolean).join(' ');
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** 装备耐久：每个穿了装备的部位能挨多少（越重、耐越高越抗打）。带 ★ 的部位绑着技能，被打坏了会丢招 */
function gearRow(g: GearWear | undefined): string {
  if (!g) return '';
  const cells = GEAR_SLOTS.map((slot, i) => (g.max[i] > 0 ? `<span${g.bound.includes(slot) ? ' class="bound" title="这个部位绑着技能：被打坏了那些招就用不了"' : ''}>${SLOT_SHORT[slot]}${g.bound.includes(slot) ? '★' : ''} <b>${g.max[i]}</b></span>` : '')).join('');
  return `<div class="lp-gear" title="装备耐久：挨打（按打在多高）和防御（站防磨手臂、蹲防磨腿）都会扣，扣完就被打坏。打坏了属性不变，但这个部位绑着的技能失效，整场比赛不恢复">耐久 ${cells}</div>`;
}
