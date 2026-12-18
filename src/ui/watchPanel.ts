import { MockBackend } from '../ai/llm/advisor';
import { DEFAULT_LLM, LLM_PRESETS, LlmError, MOCK_ENDPOINT, askJev, endpointError, loadLlmConfig, saveLlmConfig, type JevQuestion, type LlmConfig } from '../ai/llm/jev';
import { tr } from '../i18n/lang';

// 观战设置面板（DOM）：
// - 运行速率、攻击力增幅：小模型决策慢，把对局放慢、把伤害调高，慢节奏的出招也能打出格斗的样子；
// - 小模型接口（第一版照 Jev）：地址、密钥、模型，测试连接；勾上「用于决策」后两边的电脑都按它的回答加权出招（ai/llm/advisor.ts）。

export interface WatchSettings {
  /** 运行速率 %：100 = 正常（60 帧 / 秒），10 = 十分之一速 */
  speed: number;
  /** 攻击力增幅 %：所有伤害乘这么多 */
  dmgPct: number;
  /** 等回答：小模型的请求还在路上时对局停住，回答到了再走（看它每一步想了什么；不勾就是边打边问） */
  wait: boolean;
  /** 观战者技能：按键让某一边使出它的一键技能（ai/spectator.ts） */
  skills: boolean;
  /** 两边电脑的种子（决定性格和穿哪套装备）。'' = 每场随机 */
  seed1: string;
  seed2: string;
}

export const WATCH_DEFAULTS: WatchSettings = { speed: 100, dmgPct: 100, wait: false, skills: true, seed1: '', seed2: '' };

export const SPEED_RANGE = [5, 300] as const;
export const DMG_RANGE = [25, 1000] as const;
export const SPEED_STEPS = [10, 25, 50, 100, 200] as const;
export const DMG_STEPS = [50, 100, 200, 300, 500] as const;
const KEY = 'bf.watch';

export function sanitizeWatch(v: unknown): WatchSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const n = (x: unknown, [lo, hi]: readonly [number, number]) => (Number.isFinite(Number(x)) ? Math.min(hi, Math.max(lo, Math.round(Number(x)))) : 100);
  const seed = (x: unknown) => (typeof x === 'string' ? x.trim().slice(0, 32) : '');
  return { speed: n(o.speed, SPEED_RANGE), dmgPct: n(o.dmgPct, DMG_RANGE), wait: o.wait === true, skills: o.skills !== false, seed1: seed(o.seed1), seed2: seed(o.seed2) };
}

export function loadWatchSettings(): WatchSettings {
  try {
    return sanitizeWatch(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return { ...WATCH_DEFAULTS };
  }
}

function saveWatchSettings(w: WatchSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(w));
  } catch {
    /* 存不了就算了 */
  }
}

/** 测试连接时发的样本：一小段局面 + 一道选择题，和以后真正决策时发的东西是一个样子 */
export const TEST_STATE = '第 1 回合，剩 62 秒。我方：体力 70%，能量 1 格，站立。对手：体力 45%，能量 0 格，在 180 像素外跳过来，正在空中。';
export const TEST_QUESTIONS: Record<string, JevQuestion> = {
  action: {
    type: 'choice',
    instructions: '我方下一步做什么最好？',
    criteria: {
      anti_air: '对空：用上升的招把跳过来的对手打下来',
      guard: '防守：站着防住',
      retreat: '后撤：退开拉远距离',
      rush: '压上去：冲到对手落点抢攻',
    },
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (v?: number) => (v === undefined ? '' : `${Math.round(v * 100)}%`);

export interface WatchPanelHandlers {
  /** 速率 / 增幅改了（马上对这一局生效） */
  onChange(w: WatchSettings): void;
  /** 小模型的配置改了（马上换到这一局的电脑上） */
  onLlm(c: LlmConfig): void;
  /** 种子改了：按新种子换对手、重开 */
  onSeeds(w: WatchSettings): void;
  /** 这一场两边实际用的种子（没填的那边是随机抽的，显示出来方便照抄） */
  seeds(): [string, string];
  onClose(): void;
}

export class WatchPanel {
  private w: WatchSettings;
  private llm: LlmConfig;
  private testing: AbortController | null = null;
  private result = '';
  private resultBad = false;

  constructor(
    private root: HTMLElement,
    private handlers: WatchPanelHandlers,
  ) {
    this.w = loadWatchSettings();
    this.llm = loadLlmConfig();
  }

  get settings(): WatchSettings {
    return this.w;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.render();
    this.root.hidden = false;
  }

  close(): void {
    this.testing?.abort();
    this.root.hidden = true;
  }

  private set(patch: Partial<WatchSettings>): void {
    const seeds = 'seed1' in patch || 'seed2' in patch;
    this.w = sanitizeWatch({ ...this.w, ...patch });
    saveWatchSettings(this.w);
    if (seeds) this.handlers.onSeeds(this.w);
    else this.handlers.onChange(this.w);
    this.render();
  }

  private render(): void {
    const { w, llm } = this;
    const steps = (list: readonly number[], cur: number, k: string, fmt: (v: number) => string) =>
      list.map((v) => `<button data-set="${k}" data-v="${v}" class="${v === cur ? 'primary' : ''}">${fmt(v)}</button>`).join('');
    const preset = Object.entries(LLM_PRESETS).find(([, p]) => p.endpoint === llm.endpoint)?.[0] ?? '';
    const bad = endpointError(llm.endpoint);
    const now = this.handlers.seeds();
    const seedRow = (k: 'seed1' | 'seed2', i: 0 | 1) => `
        <span>${tr(`P${i + 1} 种子`, `P${i + 1} seed`)}</span>
        <div class="np-row">
          <input data-s="${k}" value="${esc(w[k])}" placeholder="${esc(tr(`随机（这一场：${now[i]}）`, `Random (now: ${now[i]})`))}" maxlength="32" style="width:200px" spellcheck="false" />
          <button data-pin="${k}" data-v="${esc(now[i])}" ${w[k] ? 'disabled' : ''}>${tr('固定这一场的', 'Keep current')}</button>
          <button data-pin="${k}" data-v="" ${w[k] ? '' : 'disabled'}>${tr('随机', 'Random')}</button>
        </div>`;
    this.root.innerHTML = `
      <div class="lp-head">
        <h2>${tr('观战设置', 'Watch settings')}</h2>
        <span class="lp-hint">${tr('改了马上生效，存在这台设备上', 'Applies immediately, saved on this device')}</span>
      </div>
      <div class="np-grid" style="grid-template-columns: 96px 1fr">
        <span>${tr('运行速率', 'Speed')}</span>
        <div class="np-row">
          <input type="range" data-k="speed" min="${SPEED_RANGE[0]}" max="${SPEED_RANGE[1]}" step="5" value="${w.speed}" style="width:180px" />
          <b style="min-width:52px">${(w.speed / 100).toFixed(2)}×</b>
          ${steps(SPEED_STEPS, w.speed, 'speed', (v) => `${v / 100}×`)}
        </div>
        <span>${tr('攻击力增幅', 'Damage boost')}</span>
        <div class="np-row">
          <input type="range" data-k="dmgPct" min="${DMG_RANGE[0]}" max="${DMG_RANGE[1]}" step="25" value="${w.dmgPct}" style="width:180px" />
          <b style="min-width:52px">${w.dmgPct}%</b>
          ${steps(DMG_STEPS, w.dmgPct, 'dmgPct', (v) => `${v}%`)}
        </div>
        <span></span>
        <div class="lp-hint">${tr(
          '决策慢的 AI 出手少：把速率调低给它时间想，把增幅调高让每一下都有分量。两边一起乘，不改谁强谁弱。',
          'A slow-thinking AI lands few hits: lower the speed to give it time, raise the boost so each hit matters. Both sides scale together.',
        )}</div>
      </div>
      <div class="cp-profile">
        <div class="cp-title">${tr('电脑的种子', 'CPU seeds')}</div>
        <div class="np-grid" style="grid-template-columns: 96px 1fr">
          ${seedRow('seed1', 0)}
          ${seedRow('seed2', 1)}
          <span></span>
          <div class="lp-hint">${tr(
            '种子决定这个电脑的性格（打法、习惯）和穿哪套装备，同一个种子每次都一样。留空 = 每场随机抽。两边都固定时，没人插手的对局每场打得一模一样。填了新种子马上换上那个对手重开；改回随机从下一场起生效。',
            'The seed decides a CPU’s personality (style, habits) and which kit it wears; the same seed is always the same. Empty = random every match. With both fixed, an untouched match plays out identically every time. A new seed swaps that opponent in and restarts; back to random applies from the next match.',
          )}</div>
        </div>
      </div>
      <div class="cp-profile">
        <div class="cp-title">${tr('观战者技能', 'Spectator skills')}</div>
        <div class="np-row">
          <label><input type="checkbox" data-w="skills" ${w.skills ? 'checked' : ''} /> ${tr('观战时可以按键让角色放技能', 'Press keys to make a fighter use its skills')}</label>
        </div>
        <div class="lp-hint">${tr(
          'P1 用 U / I / J / K，P2 用小键盘 4 / 5 / 1 / 2（手柄是四个攻击键），对应血条下面的四个技能（角色的一键技能槽）。走位和防御还是电脑自己来。每个技能用一次要等一个雷达周期（默认 20 秒，科技缩短，最短 8 秒）；头部装备被打坏就拉长到 60 秒。角色正在挨打、倒地、出招时先留着，2 秒内能动了马上放，放不出来不扣冷却。超必杀照样要能量。',
          'P1 uses U / I / J / K, P2 uses numpad 4 / 5 / 1 / 2 (the four attack buttons on a pad) for the four skills under the health bar (the fighter’s quick slots). Movement and defense stay with the CPU. Each skill recharges over one radar cycle (20 s by default, shorter with Tech, minimum 8 s); broken headgear stretches it to 60 s. If the fighter is being hit, down or mid-move the order is held for up to 2 seconds and used as soon as possible; an order that never comes out costs no cooldown. Supers still need Meter.',
        )}</div>
      </div>
      <div class="cp-profile">
        <div class="cp-title">${tr('小模型辅助决策（Jev 接口）', 'Small-model decisions (Jev API)')}</div>
        <div class="lp-hint">${tr(
          'Jev 是判断模型：发过去一段局面和几道选择题（用哪种打法、出哪一招、对手会不会出手、该多主动），回来的是各选项的概率，电脑按这些概率给自己的候选动作加权——反应、防御、连段仍然是规则 AI 自己来，请求没回来也不等。密钥只存在这台设备的浏览器里，请求从浏览器直接发到你填的地址。没有密钥可以选「演示」看效果。',
          'Jev is a judgment model: it gets the situation plus a few multiple-choice questions (which approach, which move, will the opponent attack, how aggressive to be) and returns probabilities, which weight the CPU’s own candidate actions. Reactions, blocking and combos stay with the rule AI, and it never waits for an answer. Your key stays in this browser and requests go straight to the endpoint you enter. No key? Pick “Demo” to see it work.',
        )}</div>
        <div class="np-grid" style="grid-template-columns: 96px 1fr">
          <span>${tr('服务商', 'Provider')}</span>
          <div class="np-row">
            <select data-act="preset">
              ${Object.entries(LLM_PRESETS).map(([k, p]) => `<option value="${k}" ${k === preset ? 'selected' : ''}>${p.name}</option>`).join('')}
              <option value="" ${preset ? '' : 'selected'}>${tr('自己填', 'Custom')}</option>
            </select>
          </div>
          <span>${tr('接口地址', 'Endpoint')}</span>
          <div class="np-row"><input data-l="endpoint" value="${esc(llm.endpoint)}" maxlength="300" style="width:min(420px,100%)" spellcheck="false" />${bad ? `<span style="color:#e08a8a">${esc(bad)}</span>` : ''}</div>
          <span>${tr('密钥', 'API key')}</span>
          <div class="np-row">
            <input data-l="key" type="password" value="${esc(llm.key)}" maxlength="300" style="width:260px" autocomplete="off" spellcheck="false" />
            <select data-l="auth">
              <option value="bearer" ${llm.auth === 'bearer' ? 'selected' : ''}>Authorization: Bearer</option>
              <option value="x-api-key" ${llm.auth === 'x-api-key' ? 'selected' : ''}>X-API-Key</option>
            </select>
          </div>
          <span>${tr('模型', 'Model')}</span>
          <div class="np-row">
            <input data-l="model" value="${esc(llm.model)}" maxlength="80" style="width:160px" spellcheck="false" />
            <span class="lp-hint">${tr('地址里已经带模型的可以留空', 'Leave empty if the endpoint already names the model')}</span>
          </div>
          <span>${tr('超时', 'Timeout')}</span>
          <div class="np-row"><input data-l="timeoutMs" type="number" min="500" max="60000" step="500" value="${llm.timeoutMs}" style="width:90px" /> ${tr('毫秒', 'ms')}</div>
          <span>${tr('连接方式', 'Route')}</span>
          <div class="np-row">
            <label><input type="checkbox" data-l="proxy" ${llm.proxy ? 'checked' : ''} /> ${tr('经本站服务器转发', 'Relay through this site’s server')}</label>
            <span class="lp-hint">${tr('浏览器直连被拦（跨域）时勾上；密钥会经过这台游戏服务器，不保存', 'Tick if the browser is blocked (CORS); your key passes through this game server, not stored')}</span>
          </div>
          <span>${tr('用于决策', 'Use for AI')}</span>
          <div class="np-row">
            <label><input type="checkbox" data-l="enabled" ${llm.enabled ? 'checked' : ''} /> ${tr('观战时让小模型辅助决策', 'Let the model assist decisions in Watch')}</label>
            <label><input type="checkbox" data-w="wait" ${w.wait ? 'checked' : ''} /> ${tr('等回答', 'Wait for answers')}</label>
            <span class="lp-hint">${tr('两边都用这份配置，画面下方显示它在想什么。「等回答」= 请求在路上时对局停住', 'Both sides use this config; their thinking shows under the stage. “Wait” pauses the match while a request is in flight')}</span>
          </div>
        </div>
        <div class="np-row" style="margin-top:8px">
          <button data-act="test" ${this.testing ? 'disabled' : ''}>${this.testing ? tr('测试中…', 'Testing…') : tr('测试连接', 'Test connection')}</button>
          <span class="${this.resultBad ? '' : 'np-status'}" style="${this.resultBad ? 'color:#e08a8a' : ''}">${this.result}</span>
        </div>
      </div>
      <div class="lp-actions">
        <button data-act="close" class="primary">${tr('关闭', 'Close')}</button>
      </div>`;

    this.root.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((el) =>
      el.addEventListener('change', () => this.set({ [el.dataset.k!]: Number(el.value) })),
    );
    this.root.querySelectorAll<HTMLInputElement>('input[data-w]').forEach((el) => el.addEventListener('change', () => this.set({ [el.dataset.w!]: el.checked })));
    this.root.querySelectorAll<HTMLInputElement>('input[data-s]').forEach((el) => el.addEventListener('change', () => this.set({ [el.dataset.s!]: el.value })));
    this.root.querySelectorAll<HTMLElement>('[data-pin]').forEach((el) => el.addEventListener('click', () => this.set({ [el.dataset.pin!]: el.dataset.v ?? '' })));
    this.root.querySelectorAll<HTMLElement>('[data-set]').forEach((el) =>
      el.addEventListener('click', () => this.set({ [el.dataset.set!]: Number(el.dataset.v) })),
    );
    this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-l]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.l as keyof LlmConfig;
        const v = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el instanceof HTMLInputElement && el.type === 'number' ? Number(el.value) : el.value;
        this.llm = { ...this.llm, [k]: v };
        saveLlmConfig(this.llm);
        this.llm = loadLlmConfig();
        this.handlers.onLlm(this.llm);
        this.render();
      }),
    );
    this.root.querySelector<HTMLSelectElement>('[data-act="preset"]')!.addEventListener('change', (e) => {
      const p = LLM_PRESETS[(e.target as HTMLSelectElement).value];
      if (!p) return;
      this.llm = { ...this.llm, endpoint: p.endpoint, model: p.model, auth: p.auth };
      saveLlmConfig(this.llm);
      this.handlers.onLlm(this.llm);
      this.render();
    });
    this.root.querySelector('[data-act="test"]')!.addEventListener('click', () => void this.test());
    this.root.querySelector('[data-act="close"]')!.addEventListener('click', () => this.handlers.onClose());
  }

  private async test(): Promise<void> {
    if (this.testing) return;
    this.testing = new AbortController();
    this.result = '';
    this.resultBad = false;
    this.render();
    try {
      const t0 = performance.now();
      const r =
        this.llm.endpoint === MOCK_ENDPOINT
          ? { answers: await new MockBackend().ask(TEST_STATE, TEST_QUESTIONS, this.testing.signal), ms: Math.round(performance.now() - t0), model: tr('演示', 'demo') }
          : await askJev(this.llm, TEST_STATE, TEST_QUESTIONS, this.testing.signal);
      const a = r.answers.action;
      const said = a?.type === 'choice' ? `${a.choice}${a.confidence !== undefined ? `（${pct(a.confidence)}）` : ''}` : tr('（没有回答这道题）', '(no answer to the test question)');
      this.result = esc(tr(`连上了 · ${r.ms} 毫秒 · ${r.model ?? this.llm.model} · 样本题的回答：${said}`, `Connected · ${r.ms} ms · ${r.model ?? this.llm.model} · sample answer: ${said}`));
    } catch (e) {
      this.resultBad = true;
      this.result = esc(tr('没连上：', 'Failed: ') + (e instanceof LlmError || e instanceof Error ? e.message : String(e)));
    } finally {
      this.testing = null;
      if (this.isOpen) this.render();
    }
  }
}

export { DEFAULT_LLM };
