import { GEAR_SLOTS } from '../logic/gear';
import type { GearWear } from '../logic/build';
import { SLOT_SHORT } from '../render/wear';
import { powerOf, powerTip } from '../logic/power';
import { RIM_COLORS } from '../equipment/rim';
import { getSession } from '../account/session';
import { kitPayload } from '../account/share';
import { openShareDialog } from '../account/ui';
import { selectableKits } from '../data/kits';
import { isAdmin } from '../account/admin';
import { COSMETIC_SLOTS, EQUIP_SLOTS, type EquipSlot, type Loadout } from '../equipment/types';
import { carryRelief, findItem, loadoutItems, loadoutSkills, loadoutStats, slotItems, stanceAllows, wearSet, wearingSet } from '../equipment/registry';
import { isStarred } from '../equipment/inventory';
import { MAKERS, filterMaker, makerName } from '../equipment/makers';
import { QUICK_DMG_PCT, WEIGHT_LIMIT, computeBuild, quickCandidates } from '../logic/build';
import { MOVES } from '../data/moves';
import { loadoutBuild } from '../equipment/registry';
import type { SkillPrefs } from '../logic/skills';
import { STANCES } from '../render/stances';
import { COLOR_KEYS, cleanColors, colorSpec, faceOf, paletteFor, parseColors, type ColorKey } from '../render/colors';
import { STAGES, loadStagePref, saveStagePref } from '../render/stage';
import { loadFinishPref, saveFinishPref } from '../render/finish';
import { VICTORIES, victoryById } from '../render/victory';
import { BODIES, FRAME_RANGE, bodyById, bodySpec } from '../data/bodies';
import { formatCheck, ruleHow, tagName } from './skillText';
import { tr } from '../i18n/lang';

// 配装面板（DOM）。改动立即反映到画面上的外观；属性在「应用并重开」后进入对局。

/** 一键技能槽的按法（下标 = 槽） */
export const QUICK_KEYS = [tr('技能键', 'Skill'), tr('→ + 技能键', '→ + Skill'), tr('↓ + 技能键', '↓ + Skill'), tr('← + 技能键', '← + Skill')];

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
  /** 训练场：谁都能套用 BOSS 套装、穿 BOSS 装备（别的模式只有管理员能） */
  allowBoss?: boolean;
}

export class LoadoutPanel {
  private loadouts: [Loadout, Loadout];
  private stances: [string, string];
  private quick: [string[], string[]];
  private victories: [string, string];
  private colors: [string, string];
  private bodies: [string, string];
  /** 装备列表按生产商筛选（空 = 全部），两边各选各的 */
  private makers: [string, string] = ['', ''];
  /** 双方的技能取舍（喜好 / 放弃，主界面「自定义角色」里设的）：这里只照着算，不在这里改 */
  prefs: [SkillPrefs, SkillPrefs] = [{}, {}];

  /** 能不能选 BOSS 套装和装备：训练场谁都能，别的模式只有管理员 */
  private get boss(): boolean {
    return isAdmin() || !!this.handlers.allowBoss;
  }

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

  /** 站姿锁定背部（剑客低架只能背剑）：穿着不让穿的就脱掉 */
  private fitStance(p: 0 | 1): void {
    const id = this.loadouts[p].back;
    const it = id ? findItem(id) : undefined;
    if (it && !stanceAllows(it, this.stances[p])) delete this.loadouts[p].back;
  }

  private render(): void {
    this.fitStance(0);
    this.fitStance(1);
    this.root.innerHTML = `
      <div class="lp-head">
        <h2>${tr('配装', 'Loadout')}</h2>
        <span class="lp-hint">${tr('外观即时预览，属性在「应用并重开」后生效', 'Looks preview instantly; stats take effect after "Apply & Restart"')}</span>
        <a href="./editor.html" target="_blank" class="lp-link">${tr('打开装备编辑器 ↗', 'Open Gear Editor ↗')}</a>
        <a href="./moves.html" target="_blank" class="lp-link" style="margin-left:12px">${tr('打开招式编辑器 ↗', 'Open Move Editor ↗')}</a>
      </div>
      <div class="lp-cols">${[0, 1].map((i) => this.column(i as 0 | 1)).join('')}</div>
      <div class="lp-actions">
        <button data-act="apply" class="primary">${tr('应用并重开', 'Apply & Restart')}</button>
        <button data-act="close">${tr('关闭（6）', 'Close (6)')}</button>
        <label class="lp-stage" title="${tr('对战的舞台，只是好看，换了立刻生效。自动 = 按双方的配装挑一个（联机时双方一致）', "The fight's Stage, purely cosmetic, applies instantly. Auto = picked from both Loadouts (same for both players online)")}">${tr('舞台', 'Stage')} <select data-stage>
          <option value="auto">${tr('自动', 'Auto')}</option>${STAGES.map((s) => `<option value="${s.id}"${s.id === loadStagePref() ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select></label>
        <label class="lp-stage" title="${tr('重的一击打倒对手时：定格特写，打中那一段的装备整件崩飞（超必杀崩飞全身的）。只是演出，不影响对局；只管自己这边的画面，联机时双方各选各的', 'When a heavy blow KOs the opponent: a freeze-frame close-up, and the gear on the part that was hit flies off (all of it for a Super). Purely cosmetic and local: online, each player chooses for themselves')}"><input type="checkbox" data-finish${loadFinishPref() ? ' checked' : ''} /> ${tr('超级破坏', 'Super Break')}</label>
      </div>`;
    // 装备卡片：鼠标停在某个部位上（或者键盘选到它），旁边浮出这件装备的图、属性、标签和它带来的招式
    const card = document.createElement('div');
    card.className = 'lp-card';
    card.hidden = true;
    this.root.append(card);
    this.root.querySelectorAll<HTMLSelectElement>('select[data-slot]').forEach((sel) => {
      const label = sel.closest('label')!;
      const show = () => {
        const html = itemCard(this.loadouts[Number(sel.dataset.p)], sel.dataset.slot as EquipSlot, this.stances[Number(sel.dataset.p)], this.bodies[Number(sel.dataset.p)], this.prefs[Number(sel.dataset.p)]);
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
    this.root.querySelector<HTMLInputElement>('input[data-finish]')?.addEventListener('change', (e) => saveFinishPref((e.target as HTMLInputElement).checked));

    this.root.querySelectorAll<HTMLSelectElement>('select[data-p]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const p = Number(sel.dataset.p) as 0 | 1;
        const slot = sel.dataset.slot as keyof Loadout;
        if (sel.value) this.loadouts[p][slot] = sel.value;
        else delete this.loadouts[p][slot];
        // 换了躯体：它的绑定套装（脸、发型、拆出来的衣服）一起穿上
        if (slot === 'skin' && sel.value) this.wearSetOf(p);
        this.handlers.onPreview(structuredClone(this.loadouts), [...this.stances]);
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('button[data-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.wearSetOf(Number(btn.dataset.set) as 0 | 1);
        this.handlers.onPreview(structuredClone(this.loadouts), [...this.stances]);
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-kit]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const kit = selectableKits(this.boss).find((k) => k.id === sel.value);
        if (!kit) return;
        const p = Number(sel.dataset.kit);
        this.loadouts[p] = structuredClone(kit.loadout);
        // 套装自带站姿（大师马是太极）：一起换上
        if (kit.stance) this.stances[Number(sel.dataset.kit)] = kit.stance;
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
    this.root.querySelectorAll<HTMLSelectElement>('select[data-maker]').forEach((sel) => {
      sel.addEventListener('change', () => {
        this.makers[Number(sel.dataset.maker)] = sel.value;
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('select[data-stance]').forEach((sel) => {
      sel.addEventListener('change', () => {
        this.stances[Number(sel.dataset.stance)] = sel.value;
        this.fitStance(Number(sel.dataset.stance) as 0 | 1);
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
        this.colors[Number(p)] = colorSpec(cur, faceOf(this.colors[Number(p)]));
        this.handlers.onColors?.([...this.colors]);
        if (redraw) this.render();
      };
      inp.addEventListener('input', () => set(false));
      inp.addEventListener('change', () => set(true));
    });
    this.root.querySelectorAll<HTMLButtonElement>('button[data-color-reset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        // 只清颜色，自定义的脸留着
        this.colors[Number(btn.dataset.colorReset)] = colorSpec({}, faceOf(this.colors[Number(btn.dataset.colorReset)]));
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
        const title = prompt(tr('给这套配装起个名字', 'Name this Loadout'), owner ? tr(`${owner} 的配装`, `${owner}'s Loadout`) : tr('我的配装', 'My Loadout'));
        if (title == null) return;
        openShareDialog('kit', title.trim() || tr('我的配装', 'My Loadout'), () => kitPayload(this.loadouts[p], this.stances[p]));
      });
    });
    this.root.querySelector('[data-act="apply"]')!.addEventListener('click', () => {
      this.handlers.onApply(structuredClone(this.loadouts), [...this.stances], [[...this.quick[0]], [...this.quick[1]]], [...this.bodies]);
    });
    this.root.querySelector('[data-act="close"]')!.addEventListener('click', () => this.handlers.onClose());
  }

  /** 这一边能选到的装备（站姿不让背的不算） */
  private options(p: 0 | 1, slot: EquipSlot) {
    return slotItems(slot, this.boss).filter((it) => stanceAllows(it, this.stances[p]));
  }

  /** 穿上现在这个躯体的绑定套装（选不到的那几件跳过） */
  private wearSetOf(p: 0 | 1): void {
    const skin = findItem(this.loadouts[p].skin ?? '');
    this.loadouts[p] = wearSet(this.loadouts[p], skin, (slot, id) => this.options(p, slot).some((it) => it.id === id));
  }

  private column(p: 0 | 1): string {
    const l = this.loadouts[p];
    const rows = EQUIP_SLOTS.map((slot) => {
      // 剑客低架的背部只列剑（stanceAllows）
      const opts = filterMaker(slotItems(slot.id, this.boss), this.makers[p], l[slot.id])
        .filter((it) => stanceAllows(it, this.stances[p]))
        .map((it) => {
          const sel = l[slot.id] === it.id ? ' selected' : '';
          return `<option value="${esc(it.id)}"${sel}>${isStarred(it) ? '★ ' : ''}${esc(it.name)}${COSMETIC_SLOTS.has(slot.id) ? '' : `　${statLine(it.stats)}${it.carry ? tr(` 助力${it.carry}%`, ` Carry ${it.carry}%`) : ''}`}</option>`;
        })
        .join('');
      // 外观部位：只改样子。没有内置的，从素材工作台导入方案包，或者在装备编辑器里自己做
      const tip =
        slot.id === 'hair'
          ? tr('发型：代替角色自带的头发，不带属性', "Hair: replaces the character's own hair, no stats")
          : slot.id === 'face'
            ? tr('脸：头本身的样子（带表情），不带属性。男女老少主要看这里，和躯体、体型随便搭', 'Face: the look of the head itself (with expressions), no stats. Sets age and gender at a glance; mixes with any Physique and Build')
            : slot.id === 'skin'
              ? tr('躯体：脖子以下的身体（躯干、四肢的图），不带属性。跟着体型收细、跟着体格变宽，配哪种体型都行', 'Physique: the body below the neck (torso and limb art), no stats. Slims and widens with the Build, fits any Build')
              : '';
      // 躯体带绑定套装、现在又没穿齐：给一个「穿回原配」
      const skin = slot.id === 'skin' ? findItem(l.skin ?? '') : undefined;
      const setBtn =
        skin?.set && !wearingSet(l, skin)
          ? `<button type="button" class="set-back" data-set="${p}" title="${esc(
              tr('穿回这个躯体原配的：', "Put this physique's own set back on: ") +
                Object.values(skin.set)
                  .map((id) => findItem(id)?.name ?? id)
                  .join(tr('、', ', ')),
            )}">${tr('穿回原配', 'Wear its set')}</button>`
          : '';
      return `<label${tip ? ` title="${esc(tip)}"` : ''}><span>${slot.name}</span><select data-p="${p}" data-slot="${slot.id}"><option value="">${tr('— 无 —', '— None —')}</option>${opts}</select></label>${setBtn}`;
    }).join('');
    const stanceOpts = STANCES.map(
      (s) => `<option value="${s.id}" title="${esc(s.desc)}"${s.id === this.stances[p] ? ' selected' : ''}>${esc(s.name)}</option>`,
    ).join('');
    const cur = STANCES.find((s) => s.id === this.stances[p]);
    // 训练场、管理员（调试用）连 BOSS 的套装也能一键套用
    const kitOpts = selectableKits(this.boss)
      .map((k) => `<option value="${k.id}" title="${esc(k.blurb)}">${k.boss ? '👑 ' : ''}${esc(k.name)}：${esc(k.blurb)}</option>`)
      .join('');
    const kitRow = `<label><span>${tr('套装', 'Kit')}</span><select data-kit="${p}"><option value="">${tr('一键套用…', 'Apply a Kit…')}</option>${kitOpts}</select></label>`;
    const makerRow = `<label title="${tr('装备列表只列这家生产商的（正穿着的那件一直在）。脸、发型、躯体不筛', 'Only list gear from this Maker (what you wear always stays listed). Face, Hair and Physique are not filtered')}"><span>${tr('生产商', 'Maker')}</span><select data-maker="${p}"><option value="">${tr('全部', 'All')}</option>${MAKERS.map((m) => `<option value="${m.id}"${m.id === this.makers[p] ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>`;
    const stanceRow = `<label title="${esc(cur?.desc ?? '')}"><span>${tr('站姿', 'Stance')}</span><select data-stance="${p}">${stanceOpts}</select></label>`;

    const winOpts = VICTORIES.map(
      (v) => `<option value="${v.id}" title="${esc(v.desc)}"${v.id === this.victories[p] ? ' selected' : ''}>${esc(v.name)}</option>`,
    ).join('');
    const winRow = `<label title="${tr('赢下一回合后摆的姿势（只是好看，换了立刻生效）', 'Pose struck after winning a Round (cosmetic, applies instantly)')}"><span>${tr('胜利动作', 'Victory Pose')}</span><select data-victory="${p}">${winOpts}</select></label>`;

    const body = bodyById(this.bodies[p]);
    const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
    const bodyOpts = BODIES.map((x) => {
      const d = (['str', 'agi', 'end', 'wgt', 'mag', 'tech'] as const).filter((k) => x.stats[k]).map((k) => `${STAT_SHORT[k]}${sign(x.stats[k] ?? 0)}`);
      return `<option value="${x.id}" title="${esc(x.desc)}"${x.id === body.base ? ' selected' : ''}>${esc(x.name)}${d.length ? `　${d.join(' ')}` : ''}</option>`;
    }).join('');
    const bodyRow = `<label title="${esc(body.desc)}"><span>${tr('体型', 'Build')}</span><select data-body="${p}">${bodyOpts}</select></label>`;

    // 体格：大小 / 胖瘦，各一个下拉（每档 5%）。真的会改判定，属性修正写在提示里
    const frameSel = (key: 'size' | 'girth', label: string, tip: string) => {
      const [lo, hi]: readonly [number, number] = FRAME_RANGE[key];
      let opts = '';
      for (let v = lo; v <= hi; v += FRAME_RANGE.step) opts += `<option value="${v}"${v === body[key] ? ' selected' : ''}>${v}%${v === 100 ? tr('（标准）', ' (std)') : ''}</option>`;
      return `<label title="${esc(tip)}"><span>${label}</span><select data-frame="${p}:${key}">${opts}</select></label>`;
    };
    const frameRow =
      frameSel(
        'size',
        tr('大小', 'Size'),
        tr(
          '整个人等比放大 / 缩小，判定跟着变：大个子手长脚长、投得远，但靶子也大；小个子难打中，有些高处的招会从头顶挥空，但自己够不着人。每 10% 力 ±1、敏 ∓1，每 5% 重量 ±1',
          'Scales the whole fighter, hitboxes included: big fighters have longer reach and Throw range but are bigger targets; small ones are hard to hit and some high attacks whiff over them, but their own reach is short. Per 10%: STR ±1, AGI ∓1; per 5%: Weight ±1',
        ),
      ) +
      frameSel(
        'girth',
        tr('胖瘦', 'Girth'),
        tr(
          '只改身体的宽度：胖的更容易被打中、更占位置，但更重更耐打；瘦的反过来。攻击距离不变。每 5% 耐 ±1、重量 ±1，每 10% 敏 ∓1',
          'Changes body width only: wide fighters are easier to hit and take more space, but are heavier and tougher; slim ones the opposite. Reach is unchanged. Per 5%: END ±1, Weight ±1; per 10%: AGI ∓1',
        ),
      );

    // 配色：身体几种主要颜色，各一个色盘；没改的显示这一侧默认的颜色
    const pal = paletteFor(p, this.colors[p]);
    const custom = parseColors(this.colors[p]);
    const colorRow = `<div class="lp-colors" title="${tr('身体的配色，只是好看，换了立刻生效。换了「外观」的部位不用这些颜色', 'Body Colors, cosmetic, apply instantly. Slots with Cosmetic gear ignore them')}"><span>${tr('配色', 'Colors')}</span>${COLOR_KEYS.map(
      (c) => `<label title="${esc(c.tip)}${custom[c.id] ? '' : tr('（默认）', ' (default)')}"><input type="color" data-color="${p}:${c.id}" value="${pal[c.id]}" />${c.name}</label>`,
    ).join('')}${this.colors[p] ? `<button type="button" data-color-reset="${p}" title="${tr('恢复这一侧默认的配色', "Restore this side's default Colors")}">${tr('默认', 'Default')}</button>` : ''}</div>`;

    const st = loadoutStats(l, body.id);
    const b = computeBuild(st, undefined, undefined, { size: body.size, girth: body.girth, stance: this.stances[p] });
    const full = loadoutBuild(l, this.quick[p], this.stances[p], this.bodies[p], this.prefs[p]);
    const pw = powerOf(full);
    const tags = [...new Set(loadoutItems(l).flatMap((it) => it.tags))];
    const over = st.wgt > WEIGHT_LIMIT;
    const relief = carryRelief(loadoutItems(l));
    const pct = (v: number) => `<b class="${v > 100 ? 'up' : v < 100 ? 'down' : ''}">${v}%</b>`;
    return `
      <section class="lp-col">
        <h3>P${p + 1} <button data-share="${p}" class="lp-share" title="${tr('生成分享码，朋友可以一键导入这套配装（连同用到的自定义装备和招式）', 'Make a Share code so friends can import this Loadout in one click (custom Gear and moves included)')}">${tr('分享这套', 'Share')}</button></h3>
        <div class="lp-slots">${kitRow}${makerRow}${rows}${bodyRow}${frameRow}${stanceRow}${winRow}</div>
        ${colorRow}
        <div class="lp-power" title="${esc(powerTip(pw))}">${tr('战力', 'Power')} <b>${pw.total}</b><small>${pw.parts.map((x) => `${x.label} ${x.score}`).join(' · ')}</small></div>
        ${gearRow(full.gear)}
        <div class="lp-stats">
          <span title="${tr('主要加力的装备，轮廓泛这个颜色的光', 'Gear that mainly adds STR glows this color')}"><i style="color:${RIM_COLORS.str}">${STAT_SHORT.str}</i> <b>${st.str}</b></span><span title="${tr('主要加敏的装备，轮廓泛这个颜色的光', 'Gear that mainly adds AGI glows this color')}"><i style="color:${RIM_COLORS.agi}">${STAT_SHORT.agi}</i> <b>${st.agi}</b></span><span title="${tr('主要加耐的装备，轮廓泛这个颜色的光', 'Gear that mainly adds END glows this color')}"><i style="color:${RIM_COLORS.end}">${STAT_SHORT.end}</i> <b>${st.end}</b></span><span title="${tr('魔法招式的伤害、魔法技能的解锁门槛。主要加魔的装备，轮廓泛这个颜色的光', 'Magic move damage and magic Skill unlocks. Gear that mainly adds MAG glows this color')}"><i style="color:${RIM_COLORS.mag}">${STAT_SHORT.mag}</i> <b>${st.mag}</b></span>${st.tech ? `<span title="${tr('科技：高科技装备的属性，科技技能的解锁门槛。主要加科技的装备，轮廓泛这个颜色的光', 'TECH: stat of high-tech gear, the unlock threshold for tech skills. Gear that mainly adds TECH glows this color')}"><i style="color:${RIM_COLORS.tech}">${STAT_SHORT.tech}</i> <b>${st.tech}</b></span>` : ''}
          <span${relief ? ` title="${tr('带助力的装备减掉了其他装备的一部分重量', 'Carry gear offsets part of the other Gear\'s Weight')}"` : ''}>${tr('重量', 'Weight')} <b class="${over ? 'down' : ''}">${st.wgt}</b> / ${WEIGHT_LIMIT}${over ? tr('（超重）', ' (over)') : ''}${relief ? `<small>${tr(`（助力 −${relief}）`, ` (carry −${relief})`)}</small>` : ''}</span>
        </div>
        <div class="lp-derived">
          <span>${tr('体力', 'HP')} <b>${b.maxHp}</b></span>
          <span>${tr('伤害', 'Damage')} ${pct(b.dmgPct)}</span>
          <span title="${tr('魔法招式（波动、炎柱、地雷……）的伤害，看魔不看力', 'Damage of magic moves (fireballs, flame pillars, mines…), scales with MAG, not STR')}">${tr('魔法', 'Magic')} ${pct(b.magPct)}</span>
          <span>${tr('移速', 'Walk')} ${pct(b.speedPct)}</span>
          <span>${tr('跳跃', 'Jump')} ${pct(b.jumpPct)}</span>
          <span>${tr('奔跑', 'Run')} ${pct(b.runPct)}</span>
          <span title="${tr('后跳距离 / 总帧数 / 起手无敌帧', 'Backdash distance / total frames / Invincible frames at start')}">${tr('后跳', 'Backdash')} <b>${b.backdashDist}</b>px · <b>${b.backdashFrames}</b>${tr(' 帧 · 无敌 ', 'f · inv ')}<b>${b.backdashInvuln}</b></span>
          <span title="${tr('松开前进后滑行的帧数', 'Frames you slide after releasing forward')}">${tr('刹车', 'Brake')} <b>${b.runStop}</b>${tr(' 帧', 'f')}</span>
          <span>${tr('普通技收招', 'Normal Recovery')} <b class="${b.recoveryCut ? 'up' : ''}">-${b.recoveryCut}${tr(' 帧', 'f')}</b></span>
          <span>${tr('受击退', 'Pushback taken')} ${pct(b.pushTakenPct)}</span>
          <span>${tr('受击飞', 'Launch taken')} ${pct(b.launchTakenPct)}</span>
          <span title="${tr('站着时的受击框（宽 × 高，像素）。标准体格是 48 × 156', 'Standing hurtbox (width × height, px). Standard is 48 × 156')}">${tr('受击框', 'Hurtbox')} <b class="${b.sizePct !== 100 || b.girthPct !== 100 ? 'up' : ''}">${b.hurt.stand[0].w} × ${b.hurt.stand[1].y + b.hurt.stand[1].h}</b></span>
          <span title="${tr('攻击框、投技距离按大小缩放', 'Hitboxes and Throw range scale with Size')}">${tr('攻击距离', 'Reach')} ${pct(b.sizePct)}</span>
        </div>
        <div class="lp-tags">${tags.map((t) => `<i>${esc(tagName(t))}</i>`).join('') || `<em>${tr('无标签', 'No tags')}</em>`}</div>
        ${this.quickRows(p)}
        <div class="lp-skills">${skillRows(l, this.stances[p], this.bodies[p], this.prefs[p])}</div>
      </section>`;
  }

  /** 一键技能：槽数由装备/属性决定，每个槽可以选放哪招（自动 = 按必杀技优先顺序补上） */
  private quickRows(p: 0 | 1): string {
    const b = loadoutBuild(this.loadouts[p], this.quick[p], this.stances[p], this.bodies[p], this.prefs[p]);
    const cands = quickCandidates(b);
    const name = (id: string) => (b.moveData[id] ?? MOVES[id])?.name ?? id;
    const rows = b.quick.map((cur, i) => {
      const want = this.quick[p][i] ?? '';
      const opts = [
        `<option value="">${tr(`自动${want === '' && cur ? `（${esc(name(cur))}）` : ''}`, `Auto${want === '' && cur ? ` (${esc(name(cur))})` : ''}`)}</option>`,
        `<option value="-"${want === '-' ? ' selected' : ''}>${tr('— 空 —', '— Empty —')}</option>`,
        ...cands.map((id) => `<option value="${esc(id)}"${want === id ? ' selected' : ''}>${esc(name(id))}</option>`),
      ].join('');
      return `<label><span>${QUICK_KEYS[i]}</span><select data-quick="${p}:${i}">${opts}</select></label>`;
    });
    const hint = b.quickSlots
      ? tr(
          `按法见左边，直接使出，伤害 ×${QUICK_DMG_PCT / 100}。敏捷 ≥ 18、科技装备可以多开槽`,
          `Input on the left fires it instantly at ×${QUICK_DMG_PCT / 100} damage. AGI ≥ 18 and tech Gear add slots`,
        )
      : tr('没有一键技能槽', 'No Quick Slots');
    return `
        <div class="lp-quick">
          <div class="lp-quick-head"><b>${tr('一键技能', 'Quick Skills')}</b> <span>${tr(`${b.quickSlots} 槽`, `${b.quickSlots} slot${b.quickSlots === 1 ? '' : 's'}`)}</span> <em>${hint}</em></div>
          ${cands.length ? `<div class="lp-slots lp-quick-slots">${rows.join('')}</div>` : `<em>${tr('还没有解锁可以放进槽里的必杀技', 'No Special Moves unlocked for Quick Slots yet')}</em>`}
        </div>`;
  }
}

/** 技能解锁表：已解锁的显示指令，未解锁的显示还差什么 */
function skillRows(l: Loadout, stance: string, body: string, prefs?: SkillPrefs): string {
  return loadoutSkills(l, stance, body, prefs)
    .report.map(({ rule, ok, checks, shadowedBy }) => {
      const need = checks
        .map((c) => `<span class="${c.ok ? 'ok' : 'miss'}">${c.ok ? '✓' : '✗'} ${esc(formatCheck(c))}</span>`)
        .join('');
      const on = ok && !shadowedBy;
      const shadow = shadowedBy ? `<span class="miss">${tr(`被「${esc(shadowedBy.name)}」覆盖`, `Overridden by "${esc(shadowedBy.name)}"`)}</span>` : '';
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
export function itemCard(l: Loadout, slot: EquipSlot, stance: string, body: string, prefs?: SkillPrefs): string {
  const it = findItem(l[slot]);
  if (!it) return '';
  const imgs = it.parts.slice(0, 4).map((p) => `<img src="${esc(p.image45 ?? p.image)}" alt="" />`).join('');
  const slotName = EQUIP_SLOTS.find((s) => s.id === slot)?.name ?? slot;
  const head = `<div class="lp-card-art">${imgs}</div><b>${isStarred(it) ? '★ ' : ''}${esc(it.name)}</b><small>${esc(slotName)}${makerName(it) ? ` · ${esc(makerName(it))}` : ''}${it.art ? tr(' · 带立绘', ' · with portrait') : ''}</small>`;
  if (COSMETIC_SLOTS.has(slot)) return `${head}<p>${tr('只改样子，不带属性和标签。', 'Looks only, no stats or tags.')}</p>`;
  const names = (lo: Loadout) => new Set(loadoutSkills(lo, stance, body, prefs).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.name));
  const without = { ...l };
  delete without[slot];
  const base = names(without);
  const gained = [...names(l)].filter((n) => !base.has(n));
  const tags = it.tags.map((t) => `<i>${esc(tagName(t))}</i>`).join('') || `<em>${tr('无标签', 'No tags')}</em>`;
  return `${head}<p>${statLine(it.stats)}${it.carry ? `　<span title="${tr('穿着它时，其他装备的重量合计减这么多', "While worn, the other Gear's total Weight drops by this much")}">${tr(`助力 ${it.carry}%`, `Carry ${it.carry}%`)}</span>` : ''}</p><div class="lp-tags">${tags}</div><p class="lp-card-skills">${
    gained.length
      ? tr(`这件带来的招式：${gained.map(esc).join('、')}`, `Moves from this piece: ${gained.map(esc).join(', ')}`)
      : tr('脱掉它不会少招式（它的标签 / 属性没有凑成别的条件）', "Removing it loses no moves (its tags / stats don't complete any other condition)")
  }</p>`;
}

function statLine(s: { str: number; agi: number; end: number; wgt: number; mag?: number; tech?: number }): string {
  const f = (k: string, v: number) => (v ? `${k}${v > 0 ? '+' : ''}${v}` : '');
  return [f(STAT_SHORT.str, s.str), f(STAT_SHORT.agi, s.agi), f(STAT_SHORT.end, s.end), f(STAT_SHORT.wgt, s.wgt), f(STAT_SHORT.mag, s.mag ?? 0), f(STAT_SHORT.tech, s.tech ?? 0)].filter(Boolean).join(' ');
}

/** 属性的短名：力 / 敏 / 耐 / 重 / 魔 */
const STAT_SHORT = {
  str: tr('力', 'STR'),
  agi: tr('敏', 'AGI'),
  end: tr('耐', 'END'),
  wgt: tr('重', 'WGT'),
  mag: tr('魔', 'MAG'),
  tech: tr('科', 'TECH'),
} as const;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** 装备耐久：每个穿了装备的部位能挨多少（越重、耐越高越抗打）。带 ★ 的部位绑着技能，被打坏了会丢招 */
function gearRow(g: GearWear | undefined): string {
  if (!g) return '';
  const cells = GEAR_SLOTS.map((slot, i) => (g.max[i] > 0 ? `<span${g.bound.includes(slot) ? ` class="bound" title="${tr('这个部位绑着技能：被打坏了那些招就用不了', 'Skills depend on this Slot: if it breaks, those moves are lost')}"` : ''}>${SLOT_SHORT[slot]}${g.bound.includes(slot) ? '★' : ''} <b>${g.max[i]}</b></span>` : '')).join('');
  return `<div class="lp-gear" title="${tr(
    '装备耐久：挨打（按打在多高）和防御（站防磨手臂、蹲防磨腿）都会扣，扣完就被打坏。打坏了属性不变，但这个部位绑着的技能失效，整场比赛不恢复',
    'Gear durability: drained by hits (by hit height) and by blocking (standing Block wears Arms, crouching Block wears Legs). At zero the piece breaks: stats stay, but Skills tied to that Slot stop working for the rest of the match',
  )}">${tr('耐久', 'Durability')} ${cells}</div>`;
}
