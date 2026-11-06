import { CONTROLLER_KINDS, type ControllerKind } from '../ai/controller';
import {
  DIFFICULTIES,
  DIFFICULTY_NAMES,
  PRESETS,
  SKILL_NAMES,
  STYLE_NAMES,
  describe,
  makePersonality,
  randomSeed,
  type Difficulty,
  type Skill,
  type Style,
} from '../ai/personality';

// 电脑设置面板（DOM）：控制器类型、种子、难度、原型；实时显示种子解析出的性格。

export interface CpuConfig {
  kind: ControllerKind;
  seed: string;
  difficulty: Difficulty;
  preset: string;
}

export interface CpuPanelHandlers {
  onApply(cfg: CpuConfig): void;
  onClose(): void;
}

const KEY = 'bf.cpu';

export function loadCpuConfig(): CpuConfig {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.seed === 'string') {
      return {
        kind: v.kind in CONTROLLER_KINDS ? v.kind : 'cpu',
        seed: v.seed.slice(0, 32) || '龙1',
        difficulty: DIFFICULTIES.includes(v.difficulty) ? v.difficulty : 'normal',
        preset: v.preset in PRESETS ? v.preset : '',
      };
    }
  } catch {
    /* 用默认值 */
  }
  return { kind: 'cpu', seed: '龙1', difficulty: 'normal', preset: '' };
}

function saveCpuConfig(c: CpuConfig): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* 存不了就算了 */
  }
}

/** HUD 上的简称，例如「电脑·龙1·普通」 */
export function cpuLabel(c: CpuConfig): string {
  if (c.kind === 'mash') return '乱按';
  const preset = c.preset ? `${PRESETS[c.preset].name}·` : '';
  return `电脑·${preset}${c.seed}·${DIFFICULTY_NAMES[c.difficulty]}`;
}

export class CpuPanel {
  private cfg: CpuConfig;

  constructor(
    private root: HTMLElement,
    private handlers: CpuPanelHandlers,
  ) {
    this.cfg = loadCpuConfig();
    this.render();
  }

  get config(): CpuConfig {
    return this.cfg;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.render();
    this.root.hidden = false;
  }

  close(): void {
    this.root.hidden = true;
  }

  private render(): void {
    const c = this.cfg;
    const opt = (v: string, t: string, cur: string) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
    this.root.innerHTML = `
      <div class="lp-head">
        <h2>电脑对手（P2）</h2>
        <span class="lp-hint">同一个种子永远是同一个性格；难度只改变水平（反应、防守、对空、连段、搓招），不改变打法</span>
      </div>
      <div class="np-grid">
        <span>控制器</span>
        <div class="np-row"><select data-k="kind">${Object.entries(CONTROLLER_KINDS).map(([k, t]) => opt(k, t, c.kind)).join('')}</select></div>
        <span>种子</span>
        <div class="np-row">
          <input data-k="seed" value="${esc(c.seed)}" maxlength="32" style="width:140px" />
          <button data-act="dice">🎲 随机</button>
          <span class="lp-hint">任意文字都行，比如你的名字</span>
        </div>
        <span>难度</span>
        <div class="np-row"><select data-k="difficulty">${DIFFICULTIES.map((d) => opt(d, DIFFICULTY_NAMES[d], c.difficulty)).join('')}</select></div>
        <span>原型</span>
        <div class="np-row">
          <select data-k="preset">${opt('', '无（完全由种子决定）', c.preset)}${Object.entries(PRESETS).map(([k, p]) => opt(k, p.name, c.preset)).join('')}</select>
          <span class="lp-hint">固定打法风格，种子仍决定习惯和细节</span>
        </div>
      </div>
      <div class="cp-profile"></div>
      <div class="lp-actions">
        <button data-act="apply" class="primary">P2 交给电脑并重开</button>
        <button data-act="close">关闭（8）</button>
      </div>`;
    this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((el) =>
      el.addEventListener('input', () => {
        (this.cfg as unknown as Record<string, string>)[el.dataset.k!] = el.value;
        this.renderProfile();
      }),
    );
    this.root.querySelector('[data-act="dice"]')!.addEventListener('click', () => {
      this.cfg.seed = randomSeed();
      this.root.querySelector<HTMLInputElement>('[data-k="seed"]')!.value = this.cfg.seed;
      this.renderProfile();
    });
    this.root.querySelector('[data-act="apply"]')!.addEventListener('click', () => {
      this.cfg.seed = this.cfg.seed.trim() || randomSeed();
      saveCpuConfig(this.cfg);
      this.handlers.onApply({ ...this.cfg });
    });
    this.root.querySelector('[data-act="close"]')!.addEventListener('click', () => this.handlers.onClose());
    this.renderProfile();
  }

  /** 性格卡：一句话描述 + 风格/水平条 + 关键参数 */
  private renderProfile(): void {
    const box = this.root.querySelector<HTMLElement>('.cp-profile')!;
    if (this.cfg.kind === 'mash') {
      box.innerHTML = '<p class="lp-hint">乱按：随机方向和按键，不看局面。种子决定按键序列。</p>';
      return;
    }
    const p = makePersonality({ seed: this.cfg.seed.trim() || '?', difficulty: this.cfg.difficulty, preset: this.cfg.preset || undefined });
    const d = describe(p);
    const bar = (name: string, v: number, cls: string) =>
      `<div class="cp-bar"><span>${name}</span><i class="${cls}" style="width:${Math.round(v * 100)}%"></i></div>`;
    const P = p.params;
    box.innerHTML = `
      <div class="cp-title">${esc(d.title)}</div>
      <div class="cp-tags">${d.tags.map((t) => `<i>${esc(t)}</i>`).join('')}</div>
      <div class="cp-cols">
        <div><b>风格</b>${(Object.keys(STYLE_NAMES) as (keyof Style)[]).map((k) => bar(STYLE_NAMES[k], p.style[k], 'st')).join('')}</div>
        <div><b>水平</b>${(Object.keys(SKILL_NAMES) as (keyof Skill)[]).map((k) => bar(SKILL_NAMES[k], p.skill[k], 'sk')).join('')}</div>
      </div>
      <div class="lp-hint">反应 ${P.reactionFrames} 帧 · 理想距离 ${P.preferredGap}px · 防御率 ${pct(P.blockRate)} · 对空率 ${pct(P.antiAirRate)} · 连段率 ${pct(P.comboRate)} · 拆投率 ${pct(P.techRate)} · 搓招失误 ${pct(P.motionError)}</div>`;
  }
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
