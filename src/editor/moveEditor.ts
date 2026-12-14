import { openShareDialog } from '../account/ui';
import { movePayload } from '../account/share';
import {
  BUTTONS,
  COMMAND_DIRS,
  EQUIP_SLOTS,
  FOLLOW_BUTTONS,
  LIMITS,
  MAX_HITBOXES,
  NORMAL_SLOTS,
  customFrom,
  newCustomId,
  sanitizeCustomMove,
  slotStance,
  type CustomMove,
  type MoveBind,
} from '../data/customMoves';
import { CHAR, type Box } from '../data/character';
import { MOTIONS, MOVES, MOVE_TABLE, moveTotal, normalAt, type MoveData, type NormalSlot } from '../data/moves';
import { SKILL_RULES, type Requirement } from '../data/skills';
import {
  cleanRequires,
  editRulePatch,
  defaultBind,
  defaultMove,
  defaultRule,
  diffMove,
  isMoveOverridden,
  isRuleOverridden,
  previewMove,
  ruleForMove,
} from '../data/builtinOverrides';
import { isAdmin } from '../account/admin';
import { putOverride, restoreOverride } from '../account/builtinSync';
import { buildEquipViews, deleteCustomMove, getAllItems, getCustomMoves, saveCustomMove } from '../equipment/registry';
import { BASE_BUILD, BASE_STATS, computeBuild, moveOf, type FighterBuild, type Stats } from '../logic/build';
import { SUB } from '../logic/fixed';
import { IN, type ButtonName } from '../logic/input';
import { createGame, hurtboxes, projectileBox, step, worldBox } from '../logic/sim';
import type { GameState } from '../logic/types';
import { resolveSound } from '../audio/resolve';
import { Synth } from '../audio/synth';
import { CLIPS, CLIP_META } from '../render/animations';
import { renderSoundPicker } from '../ui/soundPicker';
import { Fx } from '../render/fx';
import { GROUND_Y, Renderer, VIEW_W } from '../render/renderer';
import { STANCES, stanceById } from '../render/stances';
import { formatSlot, tagName } from '../ui/skillText';
import { isEn, tr } from '../i18n/lang';

// 招式编辑器：以内置招式为模板，改帧数据 / 判定框 / 出招方式 / 解锁条件，
// 右边改左边立刻用真实的模拟器试招（和对局完全同一套逻辑），保存后游戏里按解锁条件生效。

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------------------------------------------------------------- 编辑中的招式

let cur: CustomMove;
/** 解锁条件的可编辑形式（标签改名时不至于丢键） */
let req: { tags: [string, number][]; slots: [string, string][]; stats: Partial<Record<keyof Stats, number>>; stances: string[] };
type Sel = { kind: 'hit'; i: number } | { kind: 'hurt' } | { kind: 'proj' };
let sel: Sel = { kind: 'hit', i: 0 };

/** 正在直接修改的内置招式 id（管理员）；null = 编辑自定义招式 */
let builtinId: string | null = null;
const BUILTIN_TMP_ID = 'cm_builtin';

/**
 * 规范化后的版本：试招、保存都用它；表单里保留用户正在输入的原始值。
 * 改内置招式时：编辑器能改的字段按自定义招式的规则清洗，其余字段保持出厂原样（previewMove），id 是内置招式的 id
 */
function clean(): CustomMove {
  const c = sanitizeCustomMove({ ...cur, id: builtinId ? BUILTIN_TMP_ID : cur.id, requires: toRequirement() })!;
  if (!builtinId) return c;
  return { ...c, id: builtinId, bind: cur.bind, move: previewMove(builtinId, cur.move) };
}

function toRequirement(): Requirement {
  const r: Requirement = {};
  const tags = req.tags.filter(([t]) => t.trim());
  if (tags.length) r.tags = Object.fromEntries(tags.map(([t, n]) => [t.trim(), n]));
  const slots = req.slots
    .map(([s, ts]) => [s, ts.split(/[,，\s]+/).filter(Boolean)] as const)
    .filter(([, ts]) => ts.length);
  if (slots.length) r.slotTags = Object.fromEntries(slots);
  const stats = Object.entries(req.stats).filter(([, v]) => v !== undefined && Number.isFinite(v));
  if (stats.length) r.stats = Object.fromEntries(stats);
  if (req.stances.length) r.stance = STANCES.map((x) => x.id).filter((id) => req.stances.includes(id));
  return r;
}

function fromRequirement(r: Requirement): typeof req {
  return {
    tags: Object.entries(r.tags ?? {}),
    slots: Object.entries(r.slotTags ?? {}).map(([s, ts]) => [s, ts.join(', ')]),
    stats: { ...r.stats },
    stances: [...(r.stance ?? [])],
  };
}

function load(c: CustomMove, builtin: string | null = null): void {
  builtinId = builtin;
  cur = structuredClone(c);
  req = fromRequirement(cur.requires);
  sel = cur.move.hitboxes.length ? { kind: 'hit', i: 0 } : cur.move.projectile ? { kind: 'proj' } : { kind: 'hit', i: 0 };
  renderForm();
  simulate(true);
}

function fromTemplate(id: string): CustomMove {
  return customFrom(MOVES[id], newCustomId(), defaultBind(MOVES[id]));
}

/** 管理员：直接打开一个内置招式（现在生效的版本，可能已经被改过）。出招方式固定为出厂的 */
function loadBuiltin(id: string): void {
  const rule = ruleForMove(id);
  load(
    {
      id: BUILTIN_TMP_ID,
      move: structuredClone(MOVES[id]),
      bind: defaultBind(defaultMove(id) ?? MOVES[id]),
      requires: structuredClone(rule?.requires ?? {}),
      desc: rule?.desc ?? '',
      ...(rule?.unbreakable ? { unbreakable: true } : {}),
      ...(rule?.disabled ? { disabled: true } : {}),
    },
    id,
  );
}

// ---------------------------------------------------------------- 试招（真实模拟）

const ATK_X = 330;
const CROP = { x: 170, y: 250, w: 780, h: 440 };
let snaps: GameState[] = [];
let frame = 0;
let playing = true;
let summary = '';

const BTN_BIT: Record<ButtonName, number> = { LP: IN.LP, HP: IN.HP, LK: IN.LK, HK: IN.HK };
/** 小键盘方向 → 输入位（面朝右） */
const DIR_BIT: Record<number, number> = {
  1: IN.DOWN | IN.LEFT, 2: IN.DOWN, 3: IN.DOWN | IN.RIGHT, 4: IN.LEFT, 5: 0, 6: IN.RIGHT, 7: IN.UP | IN.LEFT, 8: IN.UP, 9: IN.UP | IN.RIGHT,
};

/** 试招用的构成：基础属性 + 只有这一个招式 */
function previewBuild(c: CustomMove): FighterBuild {
  const slot = c.bind.kind === 'slot';
  // 衍生技：把它接的那一串招也放进来（内置必杀技/特殊技/衍生技要解锁才能出）
  const parent = chainOf(c)?.slice(0, -1) ?? [];
  return computeBuild(BASE_STATS, {
    moves: slot ? [] : [...parent, c.id],
    passives: [],
    normals: slot ? { [(c.bind as { slot: NormalSlot }).slot]: c.id } : {},
    mods: [],
    moveDefs: { [c.id]: c.move },
  });
}

/** 出这一招需要的 P1 输入序列 */
/** 内置招式的出招输入（衍生技试招时先出它接的那一招） */
function parentInputs(id: string): number[] | null {
  const m = MOVES[id];
  if (!m || m.stance === 'air') return null;
  if (m.motion) {
    const dirs = [...m.motion.input].map((d) => DIR_BIT[Number(d)]);
    dirs[dirs.length - 1] |= m.motion.button === 'P' ? IN.LP : IN.LK;
    return dirs;
  }
  if (m.command) return [DIR_BIT[m.command.dir] | BTN_BIT[m.command.button]];
  const slot = NORMAL_SLOTS.find((s) => normalAt(MOVE_TABLE, s) === id);
  if (!slot || slotStance(slot) === 'air') return null;
  const [stance, btn] = slot.split('.') as ['stand' | 'crouch', ButtonName];
  return [(stance === 'crouch' ? IN.DOWN : 0) | BTN_BIT[btn]];
}

/**
 * 衍生技试招要先打出它前面的整串招：[起手招, …, 前一招, 这一招]。
 * 前面是自定义招式（不在内置招式表里）时没法试，返回 null。
 */
function chainOf(c: CustomMove): string[] | null {
  if (c.bind.kind !== 'followup') return null;
  const chain = [c.id];
  let after: string | undefined = c.bind.after;
  for (let n = 0; after && n < 6; n++) {
    const m: MoveData | undefined = MOVES[after];
    if (!m) return null;
    chain.unshift(after);
    after = m.followUp?.after[0];
  }
  return chain;
}

/** 某个衍生技的按键与条件（内置的看招式数据，正在编辑的看出招方式） */
function followOf(c: CustomMove, id: string): { button: string; on: 'hit' | 'contact' | 'miss' } | null {
  if (id === c.id && c.bind.kind === 'followup') return { button: c.bind.button, on: c.bind.on };
  const fu = MOVES[id]?.followUp;
  return fu ? { button: fu.button, on: fu.on ?? 'hit' } : null;
}

/** 衍生技按键 → 输入位 */
function followBit(b: string): number {
  return b === 'P' ? IN.LP : b === 'K' ? IN.LK : BTN_BIT[b as ButtonName];
}

function inputsFor(c: CustomMove): { seq: number[]; hold: number } {
  const b = c.bind;
  if (b.kind === 'followup') {
    const chain = chainOf(c);
    return { seq: (chain && parentInputs(chain[0])) ?? [], hold: 0 };
  }
  if (b.kind === 'motion') {
    const dirs = [...b.input].map((d) => DIR_BIT[Number(d)]);
    dirs[dirs.length - 1] |= b.button === 'P' ? IN.LP : IN.LK;
    return { seq: dirs, hold: 0 };
  }
  if (b.kind === 'command') return { seq: [DIR_BIT[b.dir] | BTN_BIT[b.button]], hold: 0 };
  if (b.kind !== 'slot') return { seq: [], hold: 0 };
  const [stance, btn] = b.slot.split('.') as ['stand' | 'crouch' | 'air', ButtonName];
  if (stance === 'crouch') return { seq: [IN.DOWN | BTN_BIT[btn]], hold: IN.DOWN };
  // 空中技：向前跳，起跳后指定帧数再按（模拟跳入攻击，时机可调）
  if (stance === 'air') {
    const delay = Math.min(40, Math.max(1, Number($<HTMLInputElement>('air-delay').value) || 30));
    return { seq: [IN.UP | IN.RIGHT, ...Array<number>(CHAR.jumpSquat + delay - 1).fill(0), BTN_BIT[btn]], hold: 0 };
  }
  return { seq: [BTN_BIT[btn]], hold: 0 };
}

function simulate(restart = false): void {
  const c = clean();
  const s = createGame([previewBuild(c), BASE_BUILD]);
  // 试招时能量是满的（超必杀也能试）
  s.training.fullMeter = true;
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = ATK_X * SUB;
  s.fighters[1].x = (ATK_X + gap()) * SUB;
  const dummy = $<HTMLSelectElement>('dummy').value;
  s.training.p2AutoBlock = dummy === 'auto';
  const p2 = dummy === 'stand' ? IN.RIGHT : dummy === 'crouch' ? IN.DOWN | IN.RIGHT : 0;
  const { seq, hold } = inputsFor(c);
  $('air-row').hidden = c.move.stance !== 'air';

  const out: GameState[] = [];
  let hits = 0;
  let blocks = 0;
  /** 这一招自己打中/被防的次数（衍生技试招时前一招的命中不算） */
  let ownHits = 0;
  let started = false;
  let tail = -1;
  const fb = c.bind.kind === 'followup' ? c.bind : null;
  const chain = chainOf(c) ?? [];
  for (let t = 0; t < 400 && out.length < 260; t++) {
    let input = t < seq.length ? seq[t] : hold;
    const f0 = s.fighters[0];
    // 衍生技：串里的前一招碰到（或打中）对手后，按下一段的键（隔帧按，保证是新按下）
    const at = f0.move ? chain.indexOf(f0.move.id) : -1;
    const next = at >= 0 && at < chain.length - 1 ? followOf(c, chain[at + 1]) : null;
    if (next && t % 2 === 0) {
      const pm = f0.move!;
      const pd = MOVES[pm.id] ?? (pm.id === c.id ? c.move : undefined);
      // 没打中才能接的：前一招判定结束、确实没打中时按
      const ok = next.on === 'miss'
        ? !pm.hit && !!pd && pm.frame >= pd.startup - 1 + pd.active
        : pm.contact && (next.on === 'contact' || pm.hit);
      if (ok) input |= followBit(next.button);
    }
    step(s, [input, p2]);
    const f = s.fighters[0];
    if (!started && f.move && (f.move.id === c.id || chain.includes(f.move.id))) started = true;
    if (!started) continue;
    out.push(structuredClone(s));
    hits += s.events.filter((e) => e.kind === 'hit' && e.attacker === 0).length;
    ownHits += s.events.filter((e) => (e.kind === 'hit' || e.kind === 'block') && e.attacker === 0 && e.move === c.id).length;
    blocks += s.events.filter((e) => e.kind === 'block' && e.attacker === 0).length;
    const busy = (!!f.move && (f.move.id === c.id || chain.includes(f.move.id))) || s.projectiles.length > 0 || s.adv.on;
    if (!busy && tail < 0) tail = 24;
    if (tail >= 0 && --tail <= 0) break;
  }
  snaps = out;
  if (restart || frame >= snaps.length) frame = 0;

  const last = snaps[snaps.length - 1];
  const dmg = last ? BASE_BUILD.maxHp - last.fighters[1].hp : 0;
  const adv = last?.adv.result;
  const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  const advText =
    adv != null
      ? tr(
          `，帧优势 <b class="${adv >= 0 ? 'good' : 'bad'}">${sign(adv)}</b>`,
          `, frame advantage <b class="${adv >= 0 ? 'good' : 'bad'}">${sign(adv)}</b>`,
        )
      : '';
  const m = c.move;
  const frames = tr(
    `发生 ${m.startup} · 持续 ${m.active} · 收招 ${m.recovery} · 共 ${moveTotal(m)} 帧`,
    `Startup ${m.startup} · Active ${m.active} · Recovery ${m.recovery} · Total ${moveTotal(m)}F`,
  );
  const linked = !fb || snaps.some((x) => x.fighters[0].move?.id === c.id);
  if (fb && !chainOf(c)) summary = tr(
      '<span class="muted">接在自定义招式后面的衍生技没法在这里试招，游戏里可以用</span>',
      "<span class=\"muted\">Follow-ups after a custom move can't be tested here, but they work in game</span>",
    );
  else if (!snaps.length) summary = tr('<span class="bad">没能出招（检查出招方式）</span>', '<span class="bad">The move did not come out (check the input type)</span>');
  else if (!linked)
    summary = tr(
      `<span class="bad">没接上：${esc(MOVES[fb!.after]?.name ?? fb!.after)}${fb!.on === 'hit' ? '没打中（木桩在防御？或者拉近距离）' : '没碰到对手（拉近距离试试）'}</span>`,
      `<span class="bad">Did not link: ${esc(MOVES[fb!.after]?.name ?? fb!.after)} ${fb!.on === 'hit' ? 'did not hit (is the dummy blocking? or move closer)' : 'did not touch the opponent (try moving closer)'}</span>`,
    );
  else if (fb && !ownHits)
    summary = tr(
      `<span class="bad">接上了，但衍生技没打到</span>（对手被前一招推远了：加长判定框，或加一段前进）`,
      `<span class="bad">Linked, but the Follow-up missed</span> (the previous move pushed the opponent away: lengthen the hitbox or add forward movement)`,
    );
  else if (hits)
    summary = tr(
      `<span class="good">命中</span>${hits > 1 ? ` ×${hits}` : ''}，伤害 ${dmg}${advText}`,
      `<span class="good">Hit</span>${hits > 1 ? ` ×${hits}` : ''}, damage ${dmg}${advText}`,
    );
  else if (blocks)
    summary = tr(`被防${blocks > 1 ? ` ×${blocks}` : ''}，削血 ${dmg}${advText}`, `Blocked${blocks > 1 ? ` ×${blocks}` : ''}, chip damage ${dmg}${advText}`);
  else summary = tr('<span class="muted">没打到</span>', '<span class="muted">Whiffed</span>');
  $('result').innerHTML = `${summary}　<span class="muted">${frames}</span>`;
  $<HTMLInputElement>('frame').max = String(Math.max(0, snaps.length - 1));
}

function gap(): number {
  return Number($<HTMLInputElement>('gap').value);
}

// ---------------------------------------------------------------- 画面

const preview = $<HTMLCanvasElement>('preview');
const pctx = preview.getContext('2d')!;
const stage = document.createElement('canvas');
const renderer = new Renderer(stage, { camera: false });
const SCALE = 2;
preview.width = CROP.w * SCALE;
preview.height = CROP.h * SCALE;
const looks = () => {
  const v = buildEquipViews([]);
  const st = stanceById($<HTMLSelectElement>('stance').value);
  return [{ ...v, stance: st }, { ...v, stance: st }] as const;
};

/** 舞台坐标（像素，y 向下）→ 预览画布坐标 */
const px = (x: number) => (x - CROP.x) * SCALE;
const py = (y: number) => (y - CROP.y) * SCALE;

interface Rect { x: number; y: number; w: number; h: number }
/** 角色局部判定框 → 预览画布矩形 */
function rectOf(s: GameState, b: Box): Rect {
  const w = worldBox(s.fighters[0], b);
  return { x: px(w.x0 / SUB), y: py(GROUND_Y - w.y1 / SUB), w: ((w.x1 - w.x0) / SUB) * SCALE, h: ((w.y1 - w.y0) / SUB) * SCALE };
}

/** 飞行道具生成框（相对脚底，x 为中心） */
function projBox(m: MoveData): Box | null {
  const p = m.projectile;
  return p ? { x: p.x - Math.trunc(p.w / 2), y: p.y, w: p.w, h: p.h } : null;
}

function selectedBox(m: MoveData): Box | null {
  if (sel.kind === 'hit') return m.hitboxes[sel.i] ?? null;
  if (sel.kind === 'hurt') return m.hurtExtend ?? null;
  return projBox(m);
}

function draw(): void {
  const s = snaps[Math.min(Math.floor(frame), snaps.length - 1)];
  const c = clean();
  const m = c.move;
  if (s) renderer.draw(s, new Fx(), { debug: false, paused: false, p1Label: '', p2Label: '' }, looks());
  const k = stage.width / VIEW_W;
  pctx.clearRect(0, 0, preview.width, preview.height);
  pctx.drawImage(stage, CROP.x * k, CROP.y * k, CROP.w * k, CROP.h * k, 0, 0, preview.width, preview.height);
  if (!s) return;

  const box = (r: Rect, stroke: string, fill: string | null, dashed: boolean, width = 2) => {
    pctx.setLineDash(dashed ? [6, 5] : []);
    pctx.lineWidth = width;
    pctx.strokeStyle = stroke;
    if (fill) {
      pctx.fillStyle = fill;
      pctx.fillRect(r.x, r.y, r.w, r.h);
    }
    pctx.strokeRect(r.x, r.y, r.w, r.h);
  };
  s.fighters.forEach((f, i) => {
    for (const hb of hurtboxes(f, s.builds[i])) {
      const w = worldBox(f, hb);
      box({ x: px(w.x0 / SUB), y: py(GROUND_Y - w.y1 / SUB), w: ((w.x1 - w.x0) / SUB) * SCALE, h: ((w.y1 - w.y0) / SUB) * SCALE }, 'rgba(60,220,120,0.85)', 'rgba(60,220,120,0.12)', false, 1.5);
    }
  });
  const f = s.fighters[0];
  const mv = f.move?.id === c.id ? f.move : null;
  const live = !!mv && mv.frame >= m.startup - 1 && mv.frame < m.startup - 1 + m.active;
  m.hitboxes.forEach((hb, i) => {
    const on = sel.kind === 'hit' && sel.i === i;
    box(rectOf(s, hb), on ? '#ff6b6b' : 'rgba(255,80,80,0.75)', live ? 'rgba(255,60,60,0.3)' : null, !live, on ? 3 : 2);
  });
  if (m.hurtExtend) box(rectOf(s, m.hurtExtend), 'rgba(120,255,170,0.9)', null, true, sel.kind === 'hurt' ? 3 : 1.5);
  const pb = projBox(m);
  if (pb) box(rectOf(s, pb), '#ffa340', null, true, sel.kind === 'proj' ? 3 : 1.5);
  for (const p of s.projectiles) {
    const w = projectileBox(s, p);
    box({ x: px(w.x0 / SUB), y: py(GROUND_Y - w.y1 / SUB), w: ((w.x1 - w.x0) / SUB) * SCALE, h: ((w.y1 - w.y0) / SUB) * SCALE }, '#ffa340', 'rgba(255,160,60,0.25)', false);
  }
  const sb = selectedBox(m);
  if (sb) {
    const r = rectOf(s, sb);
    pctx.setLineDash([]);
    pctx.fillStyle = '#fff';
    pctx.fillRect(r.x + r.w - 6, r.y - 6, 12, 12);
  }
  pctx.setLineDash([]);

  // 帧条与文字
  const mf = mv ? mv.frame : -1;
  for (const [i, el] of [...$('strip').children].entries()) el.classList.toggle('cur', i === mf);
  const phase =
    mf < 0
      ? tr('已收招', 'Recovered')
      : mf < m.startup - 1
        ? tr('发生', 'Startup')
        : mf < m.startup - 1 + m.active
          ? tr('判定', 'Active')
          : tr('收招', 'Recovery');
  $('frame-label').textContent = isEn
    ? `Frame ${Math.floor(frame) + 1}/${snaps.length} · ${mf >= 0 ? `move frame ${mf + 1} (${phase})` : phase}${f.hitstop ? ' · hitstop' : ''}`
    : `画面 ${Math.floor(frame) + 1}/${snaps.length} · ${mf >= 0 ? `招式第 ${mf + 1} 帧（${phase}）` : phase}${f.hitstop ? ' · 顿帧' : ''}`;
  $<HTMLInputElement>('frame').value = String(Math.floor(frame));
}

function renderStrip(): void {
  const m = clean().move;
  const total = moveTotal(m);
  const inv = m.invuln;
  $('strip').innerHTML = Array.from({ length: total }, (_, i) => {
    const cls = i < m.startup - 1 ? 's' : i < m.startup - 1 + m.active ? 'a' : 'r';
    return `<i class="${cls}${inv && i >= inv[0] && i <= inv[1] ? ' inv' : ''}" data-f="${i}"></i>`;
  }).join('');
}

$('strip').addEventListener('click', (e) => {
  const i = Number((e.target as HTMLElement).dataset.f);
  if (!Number.isFinite(i)) return;
  const k = snaps.findIndex((s) => s.fighters[0].move?.frame === i && s.fighters[0].move?.id === cur.id);
  if (k >= 0) {
    frame = k;
    setPlaying(false);
  }
});

// 拖动判定框：拖框身 = 移动，拖右上角 = 改大小（朝右时屏幕 x 与局部 x 同向，y 相反）
let drag: { mode: 'move' | 'size'; x: number; y: number; box: Box } | null = null;

function canvasPoint(e: PointerEvent): { x: number; y: number } {
  const r = preview.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * preview.width, y: ((e.clientY - r.top) / r.height) * preview.height };
}

function boxTarget(m: MoveData, sl: Sel): Box | null {
  if (sl.kind === 'hit') return m.hitboxes[sl.i] ?? null;
  if (sl.kind === 'hurt') return m.hurtExtend ?? null;
  return projBox(m);
}

preview.addEventListener('pointerdown', (e) => {
  const s = snaps[Math.floor(frame)];
  if (!s) return;
  const p = canvasPoint(e);
  const m = clean().move;
  const inside = (r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  const sb = selectedBox(m);
  if (sb) {
    const r = rectOf(s, sb);
    if (Math.abs(p.x - (r.x + r.w)) < 12 && Math.abs(p.y - r.y) < 12) {
      drag = { mode: 'size', ...p, box: { ...sb } };
      preview.setPointerCapture(e.pointerId);
      return;
    }
  }
  const cands: Sel[] = [...m.hitboxes.map((_, i) => ({ kind: 'hit', i }) as Sel), { kind: 'hurt' }, { kind: 'proj' }];
  // 当前选中的优先，其余按顺序
  cands.sort((a, b) => Number(JSON.stringify(b) === JSON.stringify(sel)) - Number(JSON.stringify(a) === JSON.stringify(sel)));
  for (const c of cands) {
    const b = boxTarget(m, c);
    if (b && inside(rectOf(s, b))) {
      if (JSON.stringify(c) !== JSON.stringify(sel)) {
        sel = c;
        renderForm();
      }
      drag = { mode: 'move', ...p, box: { ...b } };
      preview.setPointerCapture(e.pointerId);
      setPlaying(false);
      return;
    }
  }
});

preview.addEventListener('pointermove', (e) => {
  const p = canvasPoint(e);
  if (!drag) {
    const s = snaps[Math.floor(frame)];
    const sb = s && selectedBox(clean().move);
    const r = sb && rectOf(s, sb);
    preview.style.cursor = r && Math.abs(p.x - (r.x + r.w)) < 12 && Math.abs(p.y - r.y) < 12 ? 'nesw-resize' : 'default';
    return;
  }
  const dx = Math.round((p.x - drag.x) / SCALE);
  const dy = Math.round((p.y - drag.y) / SCALE);
  const b = drag.box;
  const next =
    drag.mode === 'move' ? { ...b, x: b.x + dx, y: b.y - dy } : { ...b, w: Math.max(4, b.w + dx), h: Math.max(4, b.h - dy) };
  writeBox(next);
  simulate();
  syncBoxFields();
});

preview.addEventListener('pointerup', () => {
  if (!drag) return;
  drag = null;
  renderStrip();
});

function writeBox(b: Box): void {
  const m = cur.move;
  if (sel.kind === 'hit') m.hitboxes[sel.i] = b;
  else if (sel.kind === 'hurt') m.hurtExtend = b;
  else if (m.projectile) Object.assign(m.projectile, { x: b.x + Math.trunc(b.w / 2), y: b.y, w: b.w, h: b.h });
}

// ---------------------------------------------------------------- 播放控制

function setPlaying(on: boolean): void {
  playing = on;
  $('play').classList.toggle('on', on);
  $('play').textContent = on ? tr('暂停', 'Pause') : tr('播放', 'Play');
}

$('play').addEventListener('click', () => setPlaying(!playing));
$<HTMLInputElement>('frame').addEventListener('input', (e) => {
  frame = Number((e.target as HTMLInputElement).value);
  setPlaying(false);
});
$<HTMLInputElement>('gap').addEventListener('input', () => {
  $('gap-label').textContent = `${gap()}px`;
  simulate();
});
$('dummy').addEventListener('change', () => simulate(true));
$('air-delay').addEventListener('input', () => simulate(true));
$<HTMLSelectElement>('stance').innerHTML = STANCES.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');

let hold = 0;
function tick(): void {
  if (playing && snaps.length) {
    frame += Number($<HTMLSelectElement>('speed').value);
    if (frame >= snaps.length) {
      // 每轮结尾停一下再重播
      if (++hold > 30) {
        frame = 0;
        hold = 0;
      } else frame = snaps.length - 1;
    }
  }
  draw();
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- 表单

const BUTTON_NAMES: Record<ButtonName, string> = { LP: tr('轻拳', 'LP'), HP: tr('重拳', 'HP'), LK: tr('轻脚', 'LK'), HK: tr('重脚', 'HK') };
const LEVEL_NAMES = {
  high: tr('中段（必须站防）', 'High (must block standing)'),
  mid: tr('普通（站蹲都能防）', 'Mid (block standing or crouching)'),
  low: tr('下段（必须蹲防）', 'Low (must block crouching)'),
};
const STAT_NAMES: Record<keyof Stats, string> = { str: tr('力', 'STR'), agi: tr('敏', 'AGI'), end: tr('耐', 'END'), wgt: tr('重', 'Weight'), mag: tr('魔', 'MAG'), tech: tr('科技', 'TECH') };
const SLOT_NAMES: Record<string, string> = {
  head: tr('头', 'Head'),
  torso: tr('躯干', 'Body'),
  back: tr('背', 'Back'),
  arms: tr('手臂', 'Arms'),
  hands: tr('手', 'Hands'),
  legs: tr('腿', 'Legs'),
  feet: tr('脚', 'Feet'),
};
/**
 * 「动画」下拉里能借的动作：和招式同名的片段，加上站姿专属 / 装备换的动作（片段名不是招式 id，CLIP_META 里有 timing）。
 * 后一类标出是哪个站姿的哪一招
 */
const ANIMS: [string, string][] = [
  ...Object.keys(MOVES).filter((id) => CLIPS[id]).map((id): [string, string] => [id, MOVES[id].name]),
  ...Object.keys(CLIP_META)
    .filter((c) => CLIP_META[c].timing && CLIPS[c])
    .map((c): [string, string] => {
      const base = MOVES[CLIP_META[c].timing!]?.name ?? CLIP_META[c].timing!;
      const st = STANCES.find((x) => Object.values(x.clips ?? {}).includes(c));
      return [c, st ? tr(`${st.name}站姿 · ${base}`, `${st.name} stance · ${base}`) : tr(`${base}（${c}）`, `${base} (${c})`)];
    }),
];

function num(path: string, label: string, lim: readonly [number, number], value: number | undefined, title = '', scale = 1): string {
  const v = value === undefined ? '' : value / scale;
  const step = scale === 1 ? 1 : 1 / scale;
  return `<label title="${esc(title)}"><span>${label}</span><input type="number" data-path="${path}" data-scale="${scale}" min="${lim[0] / scale}" max="${lim[1] / scale}" step="${step}" value="${v}" /></label>`;
}

function check(attr: string, label: string, on: boolean, title = ''): string {
  return `<label title="${esc(title)}"><input type="checkbox" ${attr} ${on ? 'checked' : ''} /> ${label}</label>`;
}

function options(list: readonly (readonly [string | number, string])[], value: string | number): string {
  return list.map(([v, t]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('');
}

/** 防反：只能在防御硬直里出，消耗能量 */
function guardField(): string {
  return `<label title="${tr(
    '防反：只能在防御硬直里使出（被防住的时候按），消耗能量。平时同样的输入出别的招',
    'Parry: can only be used during blockstun (press it while blocking) and costs Meter. Otherwise the same input does another move',
  )}">${tr('防反', 'Parry')} <select data-path="move.guardCancel" data-num data-struct>${options(
    [[0, tr('否', 'No')], [500, tr('是 · 半格能量', 'Yes · half a bar of Meter')], [1000, tr('是 · 一格能量', 'Yes · 1 bar of Meter')]],
    cur.move.guardCancel ?? 0,
  )}</select></label>`;
}

function bindFields(b: MoveBind): string {
  if (b.kind === 'slot') {
    return `<label>${tr('按键位置', 'Button slot')} <select data-path="bind.slot" data-struct>${options(
      NORMAL_SLOTS.map((s) => [s, tr(`${formatSlot(s)}（原：${MOVES[normalAt(MOVE_TABLE, s)].name}）`, `${formatSlot(s)} (was: ${MOVES[normalAt(MOVE_TABLE, s)].name})`)]),
      b.slot,
    )}</select></label>`;
  }
  if (b.kind === 'motion') {
    return `<label>${tr('指令', 'Motion')} <select data-path="bind.input" data-struct>${options(MOTIONS.map((m) => [m, m]), b.input)}</select></label>
      <label>${tr('按键', 'Button')} <select data-path="bind.button" data-struct>${options([['P', tr('任意拳', 'Any P')], ['K', tr('任意脚', 'Any K')]], b.button)}</select></label>
      <label title="${tr('超必杀：消耗能量，出招时全场定格。指令建议用 236236 / 214214', 'Super: costs Meter and freezes the screen on activation. Suggested motions: 236236 / 214214')}">${tr('能量', 'Meter')} <select data-path="move.super" data-num data-struct>${options(
        [[0, tr('不消耗（普通必杀技）', 'None (regular Special Move)')], [1, tr('1 格（超必杀）', '1 bar (Super)')], [2, tr('2 格（超必杀）', '2 bars (Super)')]],
        cur.move.super ?? 0,
      )}</select></label>${cur.move.super ? '' : guardField()}`;
  }
  if (b.kind === 'followup') {
    const parents = [
      ...Object.values(MOVES)
        .filter((m) => m.stance !== 'air' && !m.id.startsWith('fx_'))
        .map((m) => [m.id, `${m.name}${m.followUp ? tr('（衍生技）', ' (Follow-up)') : m.motion || m.command ? '' : tr('（普通技）', ' (Normal)')}`] as const),
      ...getCustomMoves()
        .filter((x) => x.id !== cur.id && x.move.stance !== 'air')
        .map((x) => [x.id, `★ ${x.move.name}`] as const),
    ];
    return `<label>${tr('接在', 'After')} <select data-path="bind.after" data-struct>${options(parents, b.after)}</select></label>
      <label>${tr('之后按', 'then press')} <select data-path="bind.button" data-struct>${options(
        FOLLOW_BUTTONS.map((x) => [x, x === 'P' ? tr('任意拳', 'Any P') : x === 'K' ? tr('任意脚', 'Any K') : BUTTON_NAMES[x]]),
        b.button,
      )}</select></label>
      <label>${tr('条件', 'Condition')} <select data-path="bind.on" data-struct>${options([['hit', tr('前一招打中', 'Previous move hits')], ['contact', tr('打中或被防', 'Hits or is blocked')], ['miss', tr('前一招没打中', 'Previous move misses')]], b.on)}</select></label>`;
  }
  return `${guardField()}<label>${tr('方向', 'Direction')} <select data-path="bind.dir" data-num data-struct>${options(COMMAND_DIRS.map((d) => [d, String(d)]), b.dir)}</select></label>
    <label>${tr('按键', 'Button')} <select data-path="bind.button" data-struct>${options(BUTTONS.map((x) => [x, BUTTON_NAMES[x]]), b.button)}</select></label>`;
}

function renderForm(): void {
  const c = clean();
  const m = c.move;
  const b = cur.bind;
  const isSpecial = b.kind === 'motion';
  const boxTabs = [
    ...m.hitboxes.map((_, i) => `<button data-sel="hit:${i}" class="${sel.kind === 'hit' && sel.i === i ? 'on' : ''}">${tr(`判定 ${i + 1}`, `Hitbox ${i + 1}`)}</button>`),
    m.hitboxes.length < MAX_HITBOXES ? `<button data-act="addBox">${tr('＋判定框', '＋Hitbox')}</button>` : '',
    m.hurtExtend ? `<button data-sel="hurt" class="${sel.kind === 'hurt' ? 'on' : ''}">${tr('受击延伸', 'Hurtbox ext.')}</button>` : '',
    m.projectile ? `<button data-sel="proj" class="${sel.kind === 'proj' ? 'on' : ''}">${tr('飞行道具', 'Projectile')}</button>` : '',
  ].join('');
  const sb = selectedBox(cur.move);
  const boxPath = sel.kind === 'hit' ? `move.hitboxes.${sel.i}` : sel.kind === 'hurt' ? 'move.hurtExtend' : '';
  const boxFields =
    sb && boxPath
      ? `<div class="grid" id="box-fields">
          ${num(`${boxPath}.x`, tr('前方 x', 'Forward x'), LIMITS.boxX, sb.x, tr('离脚底中心向前的距离（像素）', 'Distance forward from the center of the feet (px)'))}
          ${num(`${boxPath}.y`, tr('离地 y', 'Elevation y'), LIMITS.boxY, sb.y, tr('框底边离地高度', 'Height of the box bottom above the ground'))}
          ${num(`${boxPath}.w`, tr('宽 w', 'Width w'), LIMITS.boxW, sb.w)}
          ${num(`${boxPath}.h`, tr('高 h', 'Height h'), LIMITS.boxH, sb.h)}
        </div>
        ${sel.kind === 'hit' ? `<div class="row"><button data-act="delBox" class="danger">${tr('删除这个判定框', 'Delete this hitbox')}</button></div>` : ''}`
      : sel.kind === 'proj'
        ? tr(
            '<p class="hint">飞行道具的位置和大小在下方「飞行道具」里改，也可以直接拖橙色框。</p>',
            '<p class="hint">Edit the projectile position and size under "Projectile" below, or drag the orange box.</p>',
          )
        : tr('<p class="hint">没有判定框（纯飞行道具招式可以不要）。</p>', '<p class="hint">No hitbox (pure projectile moves can do without one).</p>');
  const pr = cur.move.projectile;
  const adv = cur.move.advance;
  const inv = cur.move.invuln;
  const ev = cur.move.evade;
  const pa = cur.move.parry;
  const tagHint = [...new Set(getAllItems().flatMap((it) => it.tags))]
    .map((t) => tr(`${t}（${tagName(t)}）`, `${t} (${tagName(t)})`))
    .join(tr('、', ', '));
  const reqEmpty = !Object.keys(toRequirement()).length;

  $('form').innerHTML = `
    ${builtinNote()}
    <h2>${tr('基本', 'Basics')}</h2>
    <div class="row">
      <label>${tr('名称', 'Name')} <input class="wide" data-path="move.name" value="${esc(cur.move.name)}" maxlength="16" /></label>
      ${check('data-toggle="enabled"', tr('启用', 'Enabled'), !cur.disabled, tr('停用后保留在招式库里，但游戏里不会解锁', 'A disabled move stays in the move library but never unlocks in game'))}
    </div>
    <div class="row"><label style="flex:1">${tr('说明', 'Description')} <input class="wide" data-path="desc" value="${esc(cur.desc)}" maxlength="60" placeholder="${tr('显示在配装面板的提示里', 'Shown in the Loadout panel tooltip')}" /></label></div>
    <div class="row">
      <label>${tr('出招方式', 'Input type')} <select data-act="bindKind">${options(
        [
          ['slot', tr('替换普通技', 'Replace a Normal')],
          ['motion', tr('搓招必杀技', 'Motion Special Move')],
          ['command', tr('方向 + 按键（特殊技）', 'Direction + button (Command Normal)')],
          ['followup', tr('衍生技（接在某招后面）', 'Follow-up (after another move)')],
        ],
        b.kind,
      )}</select></label>
      ${bindFields(b)}
      ${b.kind !== 'slot' ? `<label>${tr('姿势', 'Position')} <select data-path="move.stance" data-struct>${options([['stand', tr('站', 'Standing')], ['crouch', tr('蹲', 'Crouching')]], m.stance)}</select></label>` : ''}
    </div>
    <div class="row">
      <label>${tr('动画', 'Animation')} <select data-path="move.anim">${options(ANIMS, m.anim ?? '')}</select></label>
      <span class="hint">${tr(
        '借用内置招式的动作，按帧数据自动拉伸；出招的手脚会自动伸向判定框',
        "Borrows a built-in move's animation, stretched to fit the frame data; the attacking limb reaches for the hitbox automatically",
      )}</span>
    </div>

    <h2>${tr('帧数据', 'Frame data')}</h2>
    <div class="grid">
      ${num('move.startup', tr('发生', 'Startup'), LIMITS.startup, cur.move.startup, tr('第几帧开始出判定', 'The frame the hitbox first comes out'))}
      ${num('move.active', tr('持续', 'Active'), LIMITS.active, cur.move.active, tr('判定持续帧数', 'How many frames the hitbox stays out'))}
      ${num('move.recovery', tr('收招', 'Recovery'), LIMITS.recovery, cur.move.recovery, tr('判定结束后的硬直', 'Frames you are stuck after the active frames end'))}
      ${num('move.damage', tr('伤害', 'Damage'), LIMITS.damage, cur.move.damage)}
      ${num('move.hitstun', tr('命中硬直', 'Hitstun'), LIMITS.hitstun, cur.move.hitstun, tr('对手被打中后不能动的帧数（击倒/击飞招可以填 0）', 'Frames the opponent cannot act after being hit (Knockdown/Launch moves can use 0)'))}
      ${num('move.blockstun', tr('被防硬直', 'Blockstun'), LIMITS.blockstun, cur.move.blockstun)}
      ${num('move.hitstop', tr('顿帧', 'Hitstop'), LIMITS.hitstop, cur.move.hitstop, tr('命中瞬间双方定格的帧数（打击感）', 'Frames both fighters freeze on impact (hit feel)'))}
      ${num('move.push', tr('击退', 'Pushback'), LIMITS.push, cur.move.push, tr('击退初速度（子像素/帧）', 'Initial pushback speed (subpixels/frame)'))}
    </div>
    <div class="row">
      <label>${tr('段位', 'Hit level')} <select data-path="move.level">${options(Object.entries(LEVEL_NAMES), m.level)}</select></label>
      ${check('data-path="move.knockdown"', tr('击倒', 'Knockdown'), !!m.knockdown)}
      ${check('data-path="move.launch"', tr('击飞', 'Launch'), !!m.launch, tr('命中把对手打到空中，可以追打', 'Launches the opponent on hit, allowing a Juggle'))}
      ${check('data-path="move.armor"', tr('霸体', 'Super Armor'), !!m.armor, tr('拥有「霸体」被动时，出判定前能硬吃一击', 'With the Super Armor Passive, absorbs one hit before the active frames'))}
      ${check('data-path="move.hpScale"', tr('破体', 'Sunder'), !!m.hpScale, tr('伤害按对手的最大血量放大（血量 1340 的对手吃 1.34 倍），只放大不缩小，克制血厚的重甲', "Damage scales with the opponent's max HP (×1.34 against 1340 HP); never scales down. Counters high-HP heavy builds"))}
    </div>
    ${
      isSpecial
        ? tr('<p class="hint">必杀技不受敏捷收招修正，也不能再取消。</p>', '<p class="hint">Special Moves ignore the AGI recovery modifier and cannot be canceled further.</p>')
        : `<div class="row">${check('data-path="move.specialCancel"', tr('命中/被防后可取消接必杀技', 'Cancel into Special Moves on hit/block'), !!m.specialCancel)}${
            b.kind === 'command'
              ? check(
                  'data-path="move.chain"',
                  tr('连携小技', 'Chain move'),
                  !!m.chain,
                  tr(
                    '能取消的普通技（轻攻击、站重拳、蹲重拳）打中或被防后可以接这一招；再勾上左边那项，它后面还能接必杀技。连按重拳的一键连招也会用到发生最快的小技',
                    'Cancelable Normals (light attacks, standing HP, crouching HP) can cancel into this move on hit or block; tick the option on the left too and it can cancel into Special Moves as well. The mash-HP auto combo also uses the fastest chain move',
                  ),
                )
              : ''
          }</div>
          <div class="hint">${tr('可取消接的普通技（按键位置）：', 'Can cancel into these Normals (button slots):')}</div>
          <div class="slots">${NORMAL_SLOTS.filter((s) => slotStance(s) !== 'air')
            .map((s) => check(`data-cancel="${s}"`, formatSlot(s), !!m.cancelInto?.includes(s)))
            .join('')}</div>`
    }

    <h2>${tr('判定框', 'Hitboxes')}</h2>
    <div class="tabs">${boxTabs}</div>
    ${boxFields}

    <h2>${tr('附加效果', 'Extra effects')}</h2>
    <div class="opt">
      ${check('data-toggle="invuln"', tr('无敌帧', 'Invincible frames'), !!inv)}
      ${inv ? `<div class="grid">${num('move.invuln.0', tr('从第', 'From frame'), [0, 200], inv[0], tr('招式帧，从 0 开始', 'Move frame, counted from 0'))}${num('move.invuln.1', tr('到第', 'To frame'), [0, 200], inv[1])}</div>` : ''}
    </div>
    <div class="opt">
      ${check('data-toggle="evade"', tr('闪避', 'Evade'), !!ev, tr('这几帧打击和飞行道具都打不到（会被投）；躲开了攻击就可以马上取消出任何招', 'Strikes and Projectiles cannot hit during these frames (Throws still can); after dodging an attack you can cancel into any move right away'))}
      ${
        ev
          ? `<div class="grid">${num('move.evade.frames.0', tr('从第', 'From frame'), [0, 200], ev.frames[0])}${num('move.evade.frames.1', tr('到第', 'To frame'), [0, 200], ev.frames[1])}</div>
            ${check('data-path="move.evade.through"', tr('穿身（期间不和对手推挤，能滚到背后）', 'Pass through (no pushing against the opponent meanwhile; can roll behind them)'), !!ev.through)}`
          : ''
      }
    </div>
    <div class="opt">
      ${check('data-toggle="parry"', tr('当身（招架）', 'Counter (catch)'), !!pa, tr('这几帧被打中就化解，对手陷入硬直', 'A hit during these frames is absorbed and the opponent is left in hitstun'))}
      ${
        pa
          ? `<div class="grid">${num('move.parry.0', tr('从第', 'From frame'), [0, 200], pa[0])}${num('move.parry.1', tr('到第', 'To frame'), [0, 200], pa[1])}</div>
            <label>${tr('接哪些段位', 'Catches')} <select data-act="parryLevels">${options(
              [
                ['all', tr('全部', 'All')],
                ['high,mid', tr('上段 + 中段', 'High + Mid')],
                ['low', tr('只接下段', 'Low only')],
                ['high', tr('只接上段（跳攻）', 'High only (jump attacks)')],
              ],
              m.parryLevels?.join(',') ?? 'all',
            )}</select></label>
            <label>${tr('接住后反击', 'Counterattack')} <select data-act="parryCounter">${options(
              [['', tr('不反击（对手硬直，自己恢复）', 'None (opponent is stunned, you recover)')], ...Object.values(MOVES).filter((x) => !x.id.startsWith('fx_') && !x.parry && !x.super && x.hitboxes.length && x.stance !== 'air').map((x) => [x.id, x.name] as const)],
              m.parryCounter ?? '',
            )}</select></label>`
          : ''
      }
    </div>
    <div class="opt">
      ${check('data-toggle="advance"', tr('出招时移动', 'Move during the attack'), !!adv)}
      ${
        adv
          ? `<div class="grid">${num('move.advance.from', tr('从第', 'From frame'), [0, 200], adv.from)}${num('move.advance.to', tr('到第', 'To frame'), [0, 200], adv.to)}${num('move.advance.vx', tr('速度 px/帧', 'Speed px/frame'), LIMITS.advanceVx, adv.vx, tr('负数为后退', 'Negative = backward'), SUB)}</div>`
          : ''
      }
    </div>
    ${
      m.stance !== 'air'
        ? `<div class="opt">
      ${check('data-toggle="projectile"', tr('飞行道具', 'Projectile'), !!pr, tr('同时只能存在一发', 'Only one on screen at a time'))}
      ${
        pr
          ? `<div class="grid">
          ${num('move.projectile.frame', tr('生成帧', 'Spawn frame'), [0, 200], pr.frame)}
          ${num('move.projectile.x', tr('前方 x', 'Forward x'), LIMITS.projX, pr.x, tr('生成点（中心）离脚底的水平距离', 'Horizontal distance from the feet to the spawn point (center)'))}
          ${num('move.projectile.y', tr('离地 y', 'Elevation y'), LIMITS.projY, pr.y)}
          ${num('move.projectile.w', tr('宽', 'Width'), LIMITS.projSize, pr.w)}
          ${num('move.projectile.h', tr('高', 'Height'), LIMITS.projSize, pr.h)}
          ${num('move.projectile.vx', tr('速度 px/帧', 'Speed px/frame'), LIMITS.projVx, pr.vx, '', SUB)}
          ${num('move.projectile.life', tr('存在帧数', 'Lifetime (frames)'), LIMITS.projLife, pr.life)}
        </div>`
          : ''
      }
    </div>`
        : ''
    }
    <div class="opt">
      ${check('data-toggle="hurtExtend"', tr('受击延伸框', 'Hurtbox extension'), !!cur.move.hurtExtend, tr('出招时伸出去的手脚也能被打（从判定开始到收招结束）', 'The extended limb can be hit too (from the active frames to the end of recovery)'))}
      ${check('data-path="move.wield"', tr('持武器', 'Wield weapon'), !!m.wield, tr('出招时把装备的「手持」部件画在手上', 'Draws the gear\'s "held" part in the hand during the move'))}
      <div class="grid">${num('move.weapon', tr('武器长度', 'Weapon length'), LIMITS.weapon, cur.move.weapon ?? 0, tr('手持武器时 IK 让武器尖端而不是手对准判定框', 'When wielding, IK aims the weapon tip at the hitbox instead of the hand'))}</div>
    </div>

    <h2>${tr('音效', 'Sounds')}</h2>
    <div id="sounds"></div>
    <p class="hint">${tr(
      '招式自带的声音。出招的手脚上有装备时，装备的声音优先（例如铁拳套总是金属撞击）。',
      "The move's own sounds. Gear on the attacking limb takes priority (e.g. iron gauntlets always clang).",
    )}</p>

    <h2>${tr('解锁条件', 'Unlock conditions')}</h2>
    <p class="hint">${
      reqEmpty
        ? tr('没有条件：本地对战双方都会有这一招。想只给某套配装用，就加上标签或属性要求。', 'No conditions: in local matches both players get this move. To limit it to a certain Loadout, add tag or stat requirements.')
        : tr('全部满足才解锁。', 'Unlocks only when all conditions are met.')
    }</p>
    <div>${tr('<b>标签件数</b>（全身带该标签的装备件数）', '<b>Tag count</b> (number of equipped gear items with the tag)')}</div>
    ${req.tags
      .map(
        ([t, n], i) => `<div class="reqrow">
          <input data-req="tag:${i}" value="${esc(t)}" placeholder="${tr('标签', 'Tag')}" list="tag-list" style="width:120px" /> ×
          <input type="number" data-req="tagn:${i}" min="1" max="8" value="${n}" />
          <button data-act="delTag:${i}">✕</button></div>`,
      )
      .join('')}
    <button data-act="addTag">${tr('＋标签', '＋Tag')}</button>
    <div style="margin-top:8px">${tr('<b>部位标签</b>（这个部位的装备带其中任一标签）', '<b>Slot tags</b> (the gear in this slot has any of these tags)')}</div>
    ${req.slots
      .map(
        ([s, ts], i) => `<div class="reqrow">
          <select data-req="slot:${i}">${options(EQUIP_SLOTS.map((x) => [x, SLOT_NAMES[x]]), s)}</select>
          <input data-req="slott:${i}" value="${esc(ts)}" placeholder="${tr('标签，逗号分隔', 'Tags, comma-separated')}" class="wide" />
          <button data-act="delSlot:${i}">✕</button></div>`,
      )
      .join('')}
    <button data-act="addSlot">${tr('＋部位', '＋Slot')}</button>
    <div class="row">${check(
      'data-toggle="unbreakable"',
      tr('不怕部位破坏', 'Survives Gear Break'),
      !!cur.unbreakable,
      tr(
        '照样要穿着上面那个部位的装备才能解锁，但解锁后这件装备被打坏，这一招也不会失效。没写部位标签时用不上（按件数、属性解锁的本来就不怕破坏）',
        'Still needs the gear in the slot above to unlock, but once unlocked the move is not lost when that gear breaks. Has no effect without slot tags (tag-count and stat conditions never break)',
      ),
    )}</div>
    <div style="margin-top:8px">${tr('<b>站姿</b>（勾了就只有这些站姿能用，都不勾 = 不限）', '<b>Stance</b> (if any are ticked, only those stances can use it; none ticked = any)')}</div>
    <div class="slots">${STANCES.map((x) => check(`data-reqstance="${x.id}"`, x.name, req.stances.includes(x.id), x.desc)).join('')}</div>
    <div style="margin-top:8px">${tr('<b>属性下限</b>（总属性，空着 = 不要求）', '<b>Minimum stats</b> (total stats; blank = no requirement)')}</div>
    <div class="grid">${(Object.keys(STAT_NAMES) as (keyof Stats)[])
      .map((k) => `<label><span>${STAT_NAMES[k]} ≥</span><input type="number" data-req="stat:${k}" min="0" max="99" value="${req.stats[k] ?? ''}" /></label>`)
      .join('')}</div>
    <datalist id="tag-list">${[...new Set(getAllItems().flatMap((it) => it.tags))].map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    <p class="hint">${tr('现有标签：', 'Existing tags: ')}${esc(tagHint)}</p>`;
  lockBuiltinFields();
  renderStrip();
  renderSoundPicker({
    root: $('sounds'),
    cues: cur.move.projectile ? ['swing', 'hit', 'projectile'] : ['swing', 'hit'],
    get: () => cur.move.sound,
    set: (v) => {
      if (v) cur.move.sound = v;
      else delete cur.move.sound;
    },
    auto: (cue) => resolveSound(cue, [], { heavy: cur.move.hitstop >= 10 }),
    synth,
  });
}

/** 改内置招式时表单顶上的说明 */
function builtinNote(): string {
  if (!builtinId) return '';
  const rule = ruleForMove(builtinId);
  const changed = isMoveOverridden(builtinId) || (rule && isRuleOverridden(rule.id));
  if (isEn) {
    return `<div class="builtin-note">Editing the built-in move "${esc(MOVES[builtinId].name)}" (<code>${builtinId}</code>) directly${
      changed ? ', <b>already changed</b> ("Restore" goes back to factory data)' : ''
    }. Saving applies <b>server-wide</b>: every player gets it the next time they open the game. The input can't be changed; fields the editor doesn't cover (throws, multi-hit, traps, etc.) stay as they are. ${
      rule
        ? `Unlock conditions edit the rule "${esc(rule.name)}"${rule.requires.statsMax ? ' (stat caps are edited under "Built-in skill rules")' : ''}. `
        : "This move has no unlock rule (basic move or counter), so the description and unlock conditions below won't be saved. "
    }Names and descriptions are edited in the Chinese UI; here only the numbers are saved.</div>`;
  }
  return `<div class="builtin-note">正在直接修改内置招式「${esc(MOVES[builtinId].name)}」（<code>${builtinId}</code>）${
    changed ? '，<b>已改过</b>（「还原」回到出厂数据）' : ''
  }。保存后<b>全服生效</b>，所有玩家下次打开页面时用上。出招方式不能改；编辑器管不到的字段（投技、多段、陷阱等）保持原样。${
    rule
      ? `解锁条件和说明改的是规则「${esc(rule.name)}」${rule.requires.statsMax ? '（属性上限在「内置技能规则」里改）' : ''}。`
      : '这招没有解锁规则（基础招式或反击招），下面的说明和解锁条件改了也不会保存。'
  }</div>`;
}

/** 内置招式：出招方式、姿势、启用开关不能改；没有规则的招，解锁条件也不能改 */
function lockBuiltinFields(): void {
  if (!builtinId) return;
  const noRule = !ruleForMove(builtinId);
  for (const el of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
    `[data-path^="bind."], [data-path="move.stance"], [data-act="bindKind"]${noRule ? ', [data-toggle="enabled"]' : ''}`,
  )) {
    el.disabled = true;
  }
  // 英文界面显示的是翻译：名字和说明只能在中文界面改（保存时也不会写进去）
  if (isEn) for (const el of form.querySelectorAll<HTMLInputElement>('[data-path="move.name"], [data-path="desc"]')) el.disabled = true;
  if (noRule) {
    for (const el of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
      '[data-req], [data-reqstance], [data-toggle="unbreakable"], [data-path="desc"], [data-act="addTag"], [data-act="addSlot"], [data-act^="delTag"], [data-act^="delSlot"]',
    )) {
      el.disabled = true;
    }
  }
}

const synth = new Synth();

function setPath(obj: unknown, path: string, value: unknown): void {
  const keys = path.split('.');
  let o = obj as Record<string, unknown>;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys[keys.length - 1]] = value;
}

/** 字段改了：失焦时把表单同步成规范化后的值，输入过程中不打断 */
function changed(structural: boolean): void {
  if (structural) {
    cur = { ...clean(), id: cur.id };
    req = fromRequirement(cur.requires);
    renderForm();
  } else renderStrip();
  simulate();
}

function syncBoxFields(): void {
  const sb = selectedBox(cur.move);
  const el = document.getElementById('box-fields');
  if (!sb || !el) return;
  for (const input of el.querySelectorAll<HTMLInputElement>('input')) {
    const k = input.dataset.path!.split('.').pop() as keyof Box;
    input.value = String(sb[k]);
  }
}

const form = $('form');
form.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  if (el.dataset.path) {
    let v: unknown;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') v = el.checked || undefined;
    else if (el instanceof HTMLInputElement && el.type === 'number') {
      if (el.value === '') return;
      v = Math.round(Number(el.value) * Number(el.dataset.scale ?? 1));
    } else v = 'num' in el.dataset ? Number(el.value) : el.value;
    setPath(cur, el.dataset.path, v);
    changed('struct' in el.dataset);
  } else if (el.dataset.req) {
    const [k, a] = el.dataset.req.split(':');
    const i = Number(a);
    if (k === 'tag') req.tags[i][0] = el.value;
    if (k === 'tagn') req.tags[i][1] = Number(el.value) || 1;
    if (k === 'slot') req.slots[i][0] = el.value;
    if (k === 'slott') req.slots[i][1] = el.value;
    if (k === 'stat') req.stats[a as keyof Stats] = el.value === '' ? undefined : Number(el.value);
    simulate();
  } else if (el.dataset.reqstance) {
    const id = el.dataset.reqstance;
    req.stances = req.stances.filter((x) => x !== id);
    if ((el as HTMLInputElement).checked) req.stances.push(id);
    changed(true);
  } else if (el.dataset.cancel) {
    const slot = el.dataset.cancel as NormalSlot;
    const list = (cur.move.cancelInto ?? []).filter((s) => s !== slot);
    if ((el as HTMLInputElement).checked) list.push(slot);
    cur.move.cancelInto = NORMAL_SLOTS.filter((s) => list.includes(s));
    changed(false);
  } else if (el.dataset.toggle) {
    toggle(el.dataset.toggle, (el as HTMLInputElement).checked);
  }
});

// 失焦时把数值框改写成规范化后的值（夹到范围内）。只改值不重建表单，免得点下一个输入框时焦点丢失
form.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (!el.dataset.path || el.type !== 'number') return;
  cur = { ...clean(), id: cur.id };
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="number"][data-path]')) {
    const v = getPath(cur, input.dataset.path!);
    if (typeof v === 'number') input.value = String(v / Number(input.dataset.scale ?? 1));
  }
  renderStrip();
});

function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
}

form.addEventListener('change', (e) => {
  const el = e.target as HTMLSelectElement;
  if (el.dataset.act === 'parryLevels') {
    cur.move.parryLevels = el.value === 'all' ? undefined : (el.value.split(',') as MoveData['level'][]);
    changed(true);
    return;
  }
  if (el.dataset.act === 'parryCounter') {
    cur.move.parryCounter = el.value || undefined;
    changed(true);
    return;
  }
  if (el.dataset.act !== 'bindKind') return;
  const kind = el.value as MoveBind['kind'];
  cur.bind =
    kind === 'motion'
      ? { kind, input: '236', button: 'P' }
      : kind === 'command'
        ? { kind, dir: 6, button: 'HP' }
        : kind === 'followup'
          ? { kind, after: 'sp_clawrush', button: 'P', on: 'hit' }
          : { kind, slot: cur.move.stance === 'crouch' ? 'crouch.HP' : 'stand.HP' };
  changed(true);
});

form.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('button');
  if (!el) return;
  const m = cur.move;
  if (el.dataset.sel) {
    const [k, i] = el.dataset.sel.split(':');
    sel = k === 'hit' ? { kind: 'hit', i: Number(i) } : (({ kind: k }) as Sel);
    renderForm();
    return;
  }
  const [act, a] = (el.dataset.act ?? '').split(':');
  if (act === 'addBox') {
    const last = m.hitboxes[m.hitboxes.length - 1];
    m.hitboxes.push(last ? { ...last, x: last.x + 20 } : { x: 40, y: 90, w: 50, h: 30 });
    sel = { kind: 'hit', i: m.hitboxes.length - 1 };
  } else if (act === 'delBox' && sel.kind === 'hit') {
    m.hitboxes.splice(sel.i, 1);
    sel = { kind: 'hit', i: Math.max(0, sel.i - 1) };
  } else if (act === 'addTag') req.tags.push(['', 1]);
  else if (act === 'delTag') req.tags.splice(Number(a), 1);
  else if (act === 'addSlot') req.slots.push(['hands', '']);
  else if (act === 'delSlot') req.slots.splice(Number(a), 1);
  else return;
  // 解锁条件只改 req，不要从 cur.requires 覆盖回来
  if (act.endsWith('Tag') || act.endsWith('Slot')) {
    renderForm();
    simulate();
  } else changed(true);
});

function toggle(what: string, on: boolean): void {
  const m = cur.move;
  const total = moveTotal(clean().move);
  if (what === 'enabled') cur.disabled = !on || undefined;
  if (what === 'unbreakable') cur.unbreakable = on || undefined;
  if (what === 'invuln') m.invuln = on ? [0, Math.max(0, m.startup - 2)] : undefined;
  if (what === 'evade') m.evade = on ? { frames: [1, Math.max(1, m.startup + m.active - 3)] } : undefined;
  if (what === 'parry') m.parry = on ? [1, Math.max(1, m.startup + m.active - 3)] : undefined;
  if (what === 'advance') m.advance = on ? { from: 0, to: m.startup + m.active, vx: 600 } : undefined;
  if (what === 'hurtExtend') {
    const h = m.hitboxes[0];
    m.hurtExtend = on ? (h ? { x: h.x - 20, y: h.y, w: h.w, h: h.h } : { x: 20, y: 90, w: 40, h: 30 }) : undefined;
    if (on) sel = { kind: 'hurt' };
  }
  if (what === 'projectile') {
    m.projectile = on ? { frame: Math.min(total - 1, m.startup - 1), x: 80, y: 90, w: 36, h: 32, vx: 650, life: 150 } : undefined;
    if (on) sel = { kind: 'proj' };
  }
  if (sel.kind === 'hurt' && !m.hurtExtend) sel = { kind: 'hit', i: 0 };
  if (sel.kind === 'proj' && !m.projectile) sel = { kind: 'hit', i: 0 };
  changed(true);
}

// ---------------------------------------------------------------- 招式库

function refreshLoadList(): void {
  const mine = getCustomMoves();
  // fx_ 开头的是替身爆炸、分身的拳这类内部用的，不是能出的招
  const builtin = Object.values(MOVES).filter((m) => !m.id.startsWith('fx_'));
  const admin = isAdmin();
  const mark = (m: MoveData) => {
    const rule = ruleForMove(m.id);
    const dot = isMoveOverridden(m.id) || (rule && isRuleOverridden(rule.id)) ? '● ' : '';
    return rule?.disabled ? `${dot}${tr('（停用）', '(disabled) ')}` : dot;
  };
  $<HTMLSelectElement>('load').innerHTML =
    `<option value="">${tr('— 选择 —', '— Choose —')}</option>` +
    `<optgroup label="${tr('我的招式', 'My moves')}">${mine.map((c) => `<option value="${c.id}">${c.disabled ? tr('（停用）', '(disabled) ') : '✎ '}${esc(c.move.name)}</option>`).join('')}</optgroup>` +
    (admin
      ? `<optgroup label="${tr('内置招式（管理员：直接修改，全服生效；● = 改过）', 'Built-in moves (admin: edits apply server-wide; ● = changed)')}">${builtin.map((m) => `<option value="bi:${m.id}">${mark(m)}${esc(m.name)}</option>`).join('')}</optgroup>`
      : '') +
    `<optgroup label="${tr('以内置招式为模板新建', 'New from a built-in move')}">${builtin.map((m) => `<option value="tpl:${m.id}">${esc(m.name)}</option>`).join('')}</optgroup>`;
  $<HTMLSelectElement>('load').value = builtinId && admin ? `bi:${builtinId}` : mine.some((c) => c.id === cur?.id) ? cur.id : '';
  updateHeader();
}

/** 顶栏按钮：改内置招式时换成「保存到全服」和「还原」 */
function updateHeader(): void {
  const bi = !!builtinId;
  const rule = builtinId ? ruleForMove(builtinId) : undefined;
  $('save').textContent = bi ? tr('保存修改（全服）', 'Save changes (server-wide)') : tr('保存到招式库', 'Save to move library');
  $<HTMLButtonElement>('delete').hidden = bi;
  $<HTMLButtonElement>('export').disabled = bi;
  $<HTMLButtonElement>('share').disabled = bi;
  $<HTMLButtonElement>('restore').hidden = !bi || !(isMoveOverridden(builtinId!) || (!!rule && isRuleOverridden(rule.id)));
  $<HTMLButtonElement>('rules').hidden = !isAdmin();
}

$<HTMLSelectElement>('load').addEventListener('change', (e) => {
  const v = (e.target as HTMLSelectElement).value;
  if (v.startsWith('tpl:')) load(fromTemplate(v.slice(4)));
  else if (v.startsWith('bi:') && isAdmin() && MOVES[v.slice(3)]) loadBuiltin(v.slice(3));
  else {
    const c = getCustomMoves().find((x) => x.id === v);
    if (c) load(c);
  }
  refreshLoadList();
});

/** 管理员：把改好的内置招式（和它的规则的说明、解锁条件）存到服务器 */
async function saveBuiltin(id: string): Promise<void> {
  const patch = diffMove(id, cur.move);
  const rule = ruleForMove(id);
  try {
    await putOverride('move', id, patch);
    if (rule) {
      const requires = cleanRequires({ ...toRequirement(), statsMax: rule.requires.statsMax });
      await putOverride('rule', rule.id, editRulePatch(rule.id, { name: rule.name, notation: rule.notation ?? '', desc: cur.desc, requires, unbreakable: !!cur.unbreakable, disabled: !!cur.disabled }));
    }
  } catch (e) {
    return toast(tr(`保存失败：${(e as Error).message}`, `Save failed: ${(e as Error).message}`), true);
  }
  loadBuiltin(id);
  refreshLoadList();
  toast(
    isMoveOverridden(id) || (rule && isRuleOverridden(rule.id))
      ? tr(`已保存「${MOVES[id].name}」的修改（全服）`, `Saved changes to "${MOVES[id].name}" (server-wide)`)
      : tr(`「${MOVES[id].name}」和出厂数据一样，没有修改`, `"${MOVES[id].name}" matches factory data; nothing changed`),
  );
}

$('restore').addEventListener('click', async () => {
  const id = builtinId;
  if (!id) return;
  const rule = ruleForMove(id);
  if (
    !confirm(
      tr(
        `把「${defaultMove(id)?.name ?? id}」${rule ? `和规则「${defaultRule(rule.id)?.name ?? rule.id}」` : ''}还原成出厂数据？全服生效。`,
        `Restore "${defaultMove(id)?.name ?? id}"${rule ? ` and the rule "${defaultRule(rule.id)?.name ?? rule.id}"` : ''} to factory data? Applies server-wide.`,
      ),
    )
  )
    return;
  try {
    if (isMoveOverridden(id)) await restoreOverride('move', id);
    if (rule && isRuleOverridden(rule.id)) await restoreOverride('rule', rule.id);
  } catch (e) {
    return toast(tr(`还原失败：${(e as Error).message}`, `Restore failed: ${(e as Error).message}`), true);
  }
  loadBuiltin(id);
  refreshLoadList();
  toast(tr('已还原成出厂数据', 'Restored to factory data'));
});

$('save').addEventListener('click', () => {
  if (builtinId) return void saveBuiltin(builtinId);
  const c = clean();
  try {
    saveCustomMove(c);
  } catch {
    return toast(tr('保存失败：浏览器存储空间不足', 'Save failed: browser storage is full'), true);
  }
  cur = structuredClone(c);
  refreshLoadList();
  toast(tr(`已保存「${c.move.name}」，游戏页会自动重开并用上它`, `Saved "${c.move.name}"; the game page will restart and use it automatically`));
});

$('delete').addEventListener('click', () => {
  if (builtinId) return;
  if (!getCustomMoves().some((c) => c.id === cur.id)) return toast(tr('这个招式还没保存过', 'This move has not been saved yet'), true);
  if (!confirm(tr(`删除「${cur.move.name}」？`, `Delete "${cur.move.name}"?`))) return;
  deleteCustomMove(cur.id);
  load(getCustomMoves()[0] ?? fromTemplate('s_hp'));
  refreshLoadList();
  toast(tr('已删除', 'Deleted'));
});

$('export').addEventListener('click', () => {
  const c = clean();
  const blob = new Blob([JSON.stringify(c, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${c.move.name || 'move'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('share').addEventListener('click', () => {
  const c = clean();
  openShareDialog('move', c.move.name, () => movePayload(c));
});

$('import').addEventListener('click', () => $('import-file').click());
$<HTMLInputElement>('import-file').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = (Array.isArray(data) ? data : [data]).map((d) => sanitizeCustomMove(d));
    if (!list.length || list.some((c) => !c)) throw new Error('bad');
    for (const c of list) saveCustomMove(c!);
    load(list[0]!);
    refreshLoadList();
    toast(tr(`已导入 ${list.length} 个招式`, `Imported ${list.length} move${list.length === 1 ? '' : 's'}`));
  } catch {
    toast(tr('导入失败：不是有效的招式 JSON', 'Import failed: not a valid move JSON'), true);
  }
});

// ---------------------------------------------------------------- 内置技能规则（管理员）

const KIND_NAMES: Record<string, string> = isEn
  ? { move: 'Move', normal: 'Normal replacement', modifier: 'Modifier', passive: 'Passive' }
  : { move: '招式', normal: '替换普通技', modifier: '修正', passive: '被动' };
const ruleSel = $<HTMLSelectElement>('rule-sel');

/** 「fire:2, wind:1」这类文字 ↔ 对象 */
const pairsText = (o: Record<string, number | string[]> | undefined, sep = ', ') =>
  Object.entries(o ?? {})
    .map(([k, v]) => `${k}:${Array.isArray(v) ? v.join('|') : v}`)
    .join(sep);
function parsePairs(s: string, re = /[,，]/): [string, string][] {
  return s
    .split(re)
    .map((x) => x.split(/[:：]/).map((y) => y.trim()))
    .filter((p) => p[0] && p[1] !== undefined)
    .map((p) => [p[0], p[1]] as [string, string]);
}

function refreshRuleList(selectId?: string): void {
  ruleSel.innerHTML = SKILL_RULES.map(
    (r) => `<option value="${r.id}">${isRuleOverridden(r.id) ? '● ' : ''}${esc(r.name)}${tr('（', ' (')}${KIND_NAMES[r.kind] ?? r.kind} · ${r.id}${tr('）', ')')}</option>`,
  ).join('');
  if (selectId) ruleSel.value = selectId;
  showRule();
}

function showRule(): void {
  const r = SKILL_RULES.find((x) => x.id === ruleSel.value);
  if (!r) return;
  const d = defaultRule(r.id);
  const q = r.requires;
  $<HTMLInputElement>('rule-name').value = r.name;
  $<HTMLInputElement>('rule-notation').value = r.notation ?? '';
  $<HTMLInputElement>('rule-desc').value = r.desc;
  $<HTMLInputElement>('rule-tags').value = pairsText(q.tags);
  $<HTMLInputElement>('rule-slots').value = pairsText(q.slotTags, '; ');
  $<HTMLInputElement>('rule-stats').value = pairsText(q.stats as Record<string, number>);
  $<HTMLInputElement>('rule-statsmax').value = pairsText(q.statsMax as Record<string, number>);
  $<HTMLInputElement>('rule-stance').value = (q.stance ?? []).join(', ');
  $<HTMLInputElement>('rule-unbreakable').checked = !!r.unbreakable;
  $<HTMLInputElement>('rule-disabled').checked = !!r.disabled;
  $('rule-info').textContent = isEn
    ? `${KIND_NAMES[r.kind] ?? r.kind}${r.grants ? ` · grants ${r.grants}` : ''}${r.replaces ? ` · replaces ${formatSlot(r.replaces)}` : ''}${
        isRuleOverridden(r.id) ? ` · changed (factory: ${d?.name}, conditions ${JSON.stringify(d?.requires ?? {})})` : ''
      }`
    : `${KIND_NAMES[r.kind] ?? r.kind}${r.grants ? ` · 给 ${r.grants}` : ''}${r.replaces ? ` · 替换 ${formatSlot(r.replaces)}` : ''}${
        isRuleOverridden(r.id) ? ` · 已改过（出厂：${d?.name}，条件 ${JSON.stringify(d?.requires ?? {})}）` : ''
      }`;
  // 英文界面显示的是翻译：名称、记法、说明只能在中文界面改
  for (const f of ['rule-name', 'rule-notation', 'rule-desc']) $<HTMLInputElement>(f).disabled = isEn;
  $<HTMLButtonElement>('rule-restore').disabled = !isRuleOverridden(r.id);
}

function readRuleForm(): { name: string; notation: string; desc: string; requires: Requirement; unbreakable: boolean; disabled: boolean } {
  const num = (s: string) => Object.fromEntries(parsePairs(s).map(([k, v]) => [k, Number(v)]));
  const slotTags = Object.fromEntries(parsePairs($<HTMLInputElement>('rule-slots').value, /[;；]/).map(([k, v]) => [k, v.split(/[|,，\s]+/).filter(Boolean)]));
  const stance = $<HTMLInputElement>('rule-stance').value.split(/[,，\s]+/).filter(Boolean);
  return {
    name: $<HTMLInputElement>('rule-name').value,
    notation: $<HTMLInputElement>('rule-notation').value,
    desc: $<HTMLInputElement>('rule-desc').value,
    requires: cleanRequires({
      tags: num($<HTMLInputElement>('rule-tags').value),
      slotTags,
      stats: num($<HTMLInputElement>('rule-stats').value),
      statsMax: num($<HTMLInputElement>('rule-statsmax').value),
      ...(stance.length ? { stance } : {}),
    }),
    unbreakable: $<HTMLInputElement>('rule-unbreakable').checked,
    disabled: $<HTMLInputElement>('rule-disabled').checked,
  };
}

/** 规则改了以后：编辑器里正打开着这条规则的内置招式就重新载入 */
function afterRuleChange(id: string): void {
  refreshRuleList(id);
  if (builtinId && ruleForMove(builtinId)?.id === id) loadBuiltin(builtinId);
  refreshLoadList();
}

$('rules').addEventListener('click', () => {
  if (!isAdmin()) return;
  refreshRuleList(builtinId ? ruleForMove(builtinId)?.id : undefined);
  $<HTMLDialogElement>('rule-dlg').showModal();
});
ruleSel.addEventListener('change', showRule);
$('rule-close').addEventListener('click', () => $<HTMLDialogElement>('rule-dlg').close());
$('rule-save').addEventListener('click', async () => {
  const id = ruleSel.value;
  const patch = editRulePatch(id, readRuleForm());
  try {
    await putOverride('rule', id, patch);
  } catch (e) {
    return toast(tr(`保存失败：${(e as Error).message}`, `Save failed: ${(e as Error).message}`), true);
  }
  afterRuleChange(id);
  toast(Object.keys(patch).length ? tr('规则已保存（全服）', 'Rule saved (server-wide)') : tr('和出厂数据一样，没有修改', 'Matches factory data; nothing changed'));
});
$('rule-restore').addEventListener('click', async () => {
  const id = ruleSel.value;
  if (!confirm(tr(`把规则「${defaultRule(id)?.name ?? id}」还原成出厂数据？全服生效。`, `Restore the rule "${defaultRule(id)?.name ?? id}" to factory data? Applies server-wide.`))) return;
  try {
    await restoreOverride('rule', id);
  } catch (e) {
    return toast(tr(`还原失败：${(e as Error).message}`, `Restore failed: ${(e as Error).message}`), true);
  }
  afterRuleChange(id);
  toast(tr('已还原', 'Restored'));
});

let toastTimer = 0;
function toast(msg: string, err = false): void {
  const t = $('toast');
  t.textContent = msg;
  t.className = err ? 'show err' : 'show';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = ''), 2600);
}

// ---------------------------------------------------------------- 启动

$('gap-label').textContent = `${gap()}px`;
setPlaying(true);
load(getCustomMoves()[0] ?? fromTemplate('s_hp'));
refreshLoadList();
requestAnimationFrame(tick);
// 便于调试：moveEditor.cur / moveEditor.snaps
Object.assign(window, { moveEditor: { get cur() { return cur; }, get snaps() { return snaps; }, moveOf } });
