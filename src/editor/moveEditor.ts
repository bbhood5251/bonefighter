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
  cleanRulePatch,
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
function followOf(c: CustomMove, id: string): { button: string; on: 'hit' | 'contact' } | null {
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
    if (next && f0.move!.contact && (next.on === 'contact' || f0.move!.hit) && t % 2 === 0) input |= followBit(next.button);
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
  const advText = adv != null ? `，帧优势 <b class="${adv >= 0 ? 'good' : 'bad'}">${sign(adv)}</b>` : '';
  const m = c.move;
  const frames = `发生 ${m.startup} · 持续 ${m.active} · 收招 ${m.recovery} · 共 ${moveTotal(m)} 帧`;
  const linked = !fb || snaps.some((x) => x.fighters[0].move?.id === c.id);
  if (fb && !chainOf(c)) summary = '<span class="muted">接在自定义招式后面的衍生技没法在这里试招，游戏里可以用</span>';
  else if (!snaps.length) summary = '<span class="bad">没能出招（检查出招方式）</span>';
  else if (!linked)
    summary = `<span class="bad">没接上：${esc(MOVES[fb!.after]?.name ?? fb!.after)}${fb!.on === 'hit' ? '没打中（木桩在防御？或者拉近距离）' : '没碰到对手（拉近距离试试）'}</span>`;
  else if (fb && !ownHits)
    summary = `<span class="bad">接上了，但衍生技没打到</span>（对手被前一招推远了：加长判定框，或加一段前进）`;
  else if (hits) summary = `<span class="good">命中</span>${hits > 1 ? ` ×${hits}` : ''}，伤害 ${dmg}${advText}`;
  else if (blocks) summary = `被防${blocks > 1 ? ` ×${blocks}` : ''}，削血 ${dmg}${advText}`;
  else summary = '<span class="muted">没打到</span>';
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
  const phase = mf < 0 ? '已收招' : mf < m.startup - 1 ? '发生' : mf < m.startup - 1 + m.active ? '判定' : '收招';
  $('frame-label').textContent = `画面 ${Math.floor(frame) + 1}/${snaps.length} · ${mf >= 0 ? `招式第 ${mf + 1} 帧（${phase}）` : phase}${f.hitstop ? ' · 顿帧' : ''}`;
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
  $('play').textContent = on ? '暂停' : '播放';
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

const BUTTON_NAMES: Record<ButtonName, string> = { LP: '轻拳', HP: '重拳', LK: '轻脚', HK: '重脚' };
const LEVEL_NAMES = { high: '中段（必须站防）', mid: '普通（站蹲都能防）', low: '下段（必须蹲防）' };
const STAT_NAMES: Record<keyof Stats, string> = { str: '力', agi: '敏', end: '耐', wgt: '重', mag: '魔' };
const SLOT_NAMES: Record<string, string> = { head: '头', torso: '躯干', back: '背', arms: '手臂', hands: '手', legs: '腿', feet: '脚' };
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
      return [c, st ? `${st.name}站姿 · ${base}` : `${base}（${c}）`];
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
  return `<label title="防反：只能在防御硬直里使出（被防住的时候按），消耗能量。平时同样的输入出别的招">防反 <select data-path="move.guardCancel" data-num data-struct>${options(
    [[0, '否'], [500, '是 · 半格能量'], [1000, '是 · 一格能量']],
    cur.move.guardCancel ?? 0,
  )}</select></label>`;
}

function bindFields(b: MoveBind): string {
  if (b.kind === 'slot') {
    return `<label>按键位置 <select data-path="bind.slot" data-struct>${options(
      NORMAL_SLOTS.map((s) => [s, `${formatSlot(s)}（原：${MOVES[normalAt(MOVE_TABLE, s)].name}）`]),
      b.slot,
    )}</select></label>`;
  }
  if (b.kind === 'motion') {
    return `<label>指令 <select data-path="bind.input" data-struct>${options(MOTIONS.map((m) => [m, m]), b.input)}</select></label>
      <label>按键 <select data-path="bind.button" data-struct>${options([['P', '任意拳'], ['K', '任意脚']], b.button)}</select></label>
      <label title="超必杀：消耗能量，出招时全场定格。指令建议用 236236 / 214214">能量 <select data-path="move.super" data-num data-struct>${options(
        [[0, '不消耗（普通必杀技）'], [1, '1 格（超必杀）'], [2, '2 格（超必杀）']],
        cur.move.super ?? 0,
      )}</select></label>${cur.move.super ? '' : guardField()}`;
  }
  if (b.kind === 'followup') {
    const parents = [
      ...Object.values(MOVES)
        .filter((m) => m.stance !== 'air')
        .map((m) => [m.id, `${m.name}${m.followUp ? '（衍生技）' : m.motion || m.command ? '' : '（普通技）'}`] as const),
      ...getCustomMoves()
        .filter((x) => x.id !== cur.id && x.move.stance !== 'air')
        .map((x) => [x.id, `★ ${x.move.name}`] as const),
    ];
    return `<label>接在 <select data-path="bind.after" data-struct>${options(parents, b.after)}</select></label>
      <label>之后按 <select data-path="bind.button" data-struct>${options(
        FOLLOW_BUTTONS.map((x) => [x, x === 'P' ? '任意拳' : x === 'K' ? '任意脚' : BUTTON_NAMES[x]]),
        b.button,
      )}</select></label>
      <label>条件 <select data-path="bind.on" data-struct>${options([['hit', '前一招打中'], ['contact', '打中或被防']], b.on)}</select></label>`;
  }
  return `${guardField()}<label>方向 <select data-path="bind.dir" data-num data-struct>${options(COMMAND_DIRS.map((d) => [d, String(d)]), b.dir)}</select></label>
    <label>按键 <select data-path="bind.button" data-struct>${options(BUTTONS.map((x) => [x, BUTTON_NAMES[x]]), b.button)}</select></label>`;
}

function renderForm(): void {
  const c = clean();
  const m = c.move;
  const b = cur.bind;
  const isSpecial = b.kind === 'motion';
  const boxTabs = [
    ...m.hitboxes.map((_, i) => `<button data-sel="hit:${i}" class="${sel.kind === 'hit' && sel.i === i ? 'on' : ''}">判定 ${i + 1}</button>`),
    m.hitboxes.length < MAX_HITBOXES ? `<button data-act="addBox">＋判定框</button>` : '',
    m.hurtExtend ? `<button data-sel="hurt" class="${sel.kind === 'hurt' ? 'on' : ''}">受击延伸</button>` : '',
    m.projectile ? `<button data-sel="proj" class="${sel.kind === 'proj' ? 'on' : ''}">飞行道具</button>` : '',
  ].join('');
  const sb = selectedBox(cur.move);
  const boxPath = sel.kind === 'hit' ? `move.hitboxes.${sel.i}` : sel.kind === 'hurt' ? 'move.hurtExtend' : '';
  const boxFields =
    sb && boxPath
      ? `<div class="grid" id="box-fields">
          ${num(`${boxPath}.x`, '前方 x', LIMITS.boxX, sb.x, '离脚底中心向前的距离（像素）')}
          ${num(`${boxPath}.y`, '离地 y', LIMITS.boxY, sb.y, '框底边离地高度')}
          ${num(`${boxPath}.w`, '宽 w', LIMITS.boxW, sb.w)}
          ${num(`${boxPath}.h`, '高 h', LIMITS.boxH, sb.h)}
        </div>
        ${sel.kind === 'hit' ? `<div class="row"><button data-act="delBox" class="danger">删除这个判定框</button></div>` : ''}`
      : sel.kind === 'proj'
        ? '<p class="hint">飞行道具的位置和大小在下方「飞行道具」里改，也可以直接拖橙色框。</p>'
        : '<p class="hint">没有判定框（纯飞行道具招式可以不要）。</p>';
  const pr = cur.move.projectile;
  const adv = cur.move.advance;
  const inv = cur.move.invuln;
  const ev = cur.move.evade;
  const pa = cur.move.parry;
  const tagHint = [...new Set(getAllItems().flatMap((it) => it.tags))].map((t) => `${t}（${tagName(t)}）`).join('、');
  const reqEmpty = !Object.keys(toRequirement()).length;

  $('form').innerHTML = `
    ${builtinNote()}
    <h2>基本</h2>
    <div class="row">
      <label>名称 <input class="wide" data-path="move.name" value="${esc(cur.move.name)}" maxlength="16" /></label>
      ${check('data-toggle="enabled"', '启用', !cur.disabled, '停用后保留在招式库里，但游戏里不会解锁')}
    </div>
    <div class="row"><label style="flex:1">说明 <input class="wide" data-path="desc" value="${esc(cur.desc)}" maxlength="60" placeholder="显示在配装面板的提示里" /></label></div>
    <div class="row">
      <label>出招方式 <select data-act="bindKind">${options(
        [['slot', '替换普通技'], ['motion', '搓招必杀技'], ['command', '方向 + 按键（特殊技）'], ['followup', '衍生技（接在某招后面）']],
        b.kind,
      )}</select></label>
      ${bindFields(b)}
      ${b.kind !== 'slot' ? `<label>姿势 <select data-path="move.stance" data-struct>${options([['stand', '站'], ['crouch', '蹲']], m.stance)}</select></label>` : ''}
    </div>
    <div class="row">
      <label>动画 <select data-path="move.anim">${options(ANIMS, m.anim ?? '')}</select></label>
      <span class="hint">借用内置招式的动作，按帧数据自动拉伸；出招的手脚会自动伸向判定框</span>
    </div>

    <h2>帧数据</h2>
    <div class="grid">
      ${num('move.startup', '发生', LIMITS.startup, cur.move.startup, '第几帧开始出判定')}
      ${num('move.active', '持续', LIMITS.active, cur.move.active, '判定持续帧数')}
      ${num('move.recovery', '收招', LIMITS.recovery, cur.move.recovery, '判定结束后的硬直')}
      ${num('move.damage', '伤害', LIMITS.damage, cur.move.damage)}
      ${num('move.hitstun', '命中硬直', LIMITS.hitstun, cur.move.hitstun, '对手被打中后不能动的帧数（击倒/击飞招可以填 0）')}
      ${num('move.blockstun', '被防硬直', LIMITS.blockstun, cur.move.blockstun)}
      ${num('move.hitstop', '顿帧', LIMITS.hitstop, cur.move.hitstop, '命中瞬间双方定格的帧数（打击感）')}
      ${num('move.push', '击退', LIMITS.push, cur.move.push, '击退初速度（子像素/帧）')}
    </div>
    <div class="row">
      <label>段位 <select data-path="move.level">${options(Object.entries(LEVEL_NAMES), m.level)}</select></label>
      ${check('data-path="move.knockdown"', '击倒', !!m.knockdown)}
      ${check('data-path="move.launch"', '击飞', !!m.launch, '命中把对手打到空中，可以追打')}
      ${check('data-path="move.armor"', '霸体', !!m.armor, '拥有「霸体」被动时，出判定前能硬吃一击')}
    </div>
    ${
      isSpecial
        ? '<p class="hint">必杀技不受敏捷收招修正，也不能再取消。</p>'
        : `<div class="row">${check('data-path="move.specialCancel"', '命中/被防后可取消接必杀技', !!m.specialCancel)}${
            b.kind === 'command'
              ? check('data-path="move.chain"', '连携小技', !!m.chain, '能取消的普通技（轻攻击、站重拳、蹲重拳）打中或被防后可以接这一招；再勾上左边那项，它后面还能接必杀技。连按重拳的一键连招也会用到发生最快的小技')
              : ''
          }</div>
          <div class="hint">可取消接的普通技（按键位置）：</div>
          <div class="slots">${NORMAL_SLOTS.filter((s) => slotStance(s) !== 'air')
            .map((s) => check(`data-cancel="${s}"`, formatSlot(s), !!m.cancelInto?.includes(s)))
            .join('')}</div>`
    }

    <h2>判定框</h2>
    <div class="tabs">${boxTabs}</div>
    ${boxFields}

    <h2>附加效果</h2>
    <div class="opt">
      ${check('data-toggle="invuln"', '无敌帧', !!inv)}
      ${inv ? `<div class="grid">${num('move.invuln.0', '从第', [0, 200], inv[0], '招式帧，从 0 开始')}${num('move.invuln.1', '到第', [0, 200], inv[1])}</div>` : ''}
    </div>
    <div class="opt">
      ${check('data-toggle="evade"', '闪避', !!ev, '这几帧打击和飞行道具都打不到（会被投）；躲开了攻击就可以马上取消出任何招')}
      ${
        ev
          ? `<div class="grid">${num('move.evade.frames.0', '从第', [0, 200], ev.frames[0])}${num('move.evade.frames.1', '到第', [0, 200], ev.frames[1])}</div>
            ${check('data-path="move.evade.through"', '穿身（期间不和对手推挤，能滚到背后）', !!ev.through)}`
          : ''
      }
    </div>
    <div class="opt">
      ${check('data-toggle="parry"', '当身（招架）', !!pa, '这几帧被打中就化解，对手陷入硬直')}
      ${
        pa
          ? `<div class="grid">${num('move.parry.0', '从第', [0, 200], pa[0])}${num('move.parry.1', '到第', [0, 200], pa[1])}</div>
            <label>接哪些段位 <select data-act="parryLevels">${options(
              [['all', '全部'], ['high,mid', '上段 + 中段'], ['low', '只接下段'], ['high', '只接上段（跳攻）']],
              m.parryLevels?.join(',') ?? 'all',
            )}</select></label>
            <label>接住后反击 <select data-act="parryCounter">${options(
              [['', '不反击（对手硬直，自己恢复）'], ...Object.values(MOVES).filter((x) => !x.parry && !x.super && x.hitboxes.length && x.stance !== 'air').map((x) => [x.id, x.name] as const)],
              m.parryCounter ?? '',
            )}</select></label>`
          : ''
      }
    </div>
    <div class="opt">
      ${check('data-toggle="advance"', '出招时移动', !!adv)}
      ${
        adv
          ? `<div class="grid">${num('move.advance.from', '从第', [0, 200], adv.from)}${num('move.advance.to', '到第', [0, 200], adv.to)}${num('move.advance.vx', '速度 px/帧', LIMITS.advanceVx, adv.vx, '负数为后退', SUB)}</div>`
          : ''
      }
    </div>
    ${
      m.stance !== 'air'
        ? `<div class="opt">
      ${check('data-toggle="projectile"', '飞行道具', !!pr, '同时只能存在一发')}
      ${
        pr
          ? `<div class="grid">
          ${num('move.projectile.frame', '生成帧', [0, 200], pr.frame)}
          ${num('move.projectile.x', '前方 x', LIMITS.projX, pr.x, '生成点（中心）离脚底的水平距离')}
          ${num('move.projectile.y', '离地 y', LIMITS.projY, pr.y)}
          ${num('move.projectile.w', '宽', LIMITS.projSize, pr.w)}
          ${num('move.projectile.h', '高', LIMITS.projSize, pr.h)}
          ${num('move.projectile.vx', '速度 px/帧', LIMITS.projVx, pr.vx, '', SUB)}
          ${num('move.projectile.life', '存在帧数', LIMITS.projLife, pr.life)}
        </div>`
          : ''
      }
    </div>`
        : ''
    }
    <div class="opt">
      ${check('data-toggle="hurtExtend"', '受击延伸框', !!cur.move.hurtExtend, '出招时伸出去的手脚也能被打（从判定开始到收招结束）')}
      ${check('data-path="move.wield"', '持武器', !!m.wield, '出招时把装备的「手持」部件画在手上')}
      <div class="grid">${num('move.weapon', '武器长度', LIMITS.weapon, cur.move.weapon ?? 0, '手持武器时 IK 让武器尖端而不是手对准判定框')}</div>
    </div>

    <h2>音效</h2>
    <div id="sounds"></div>
    <p class="hint">招式自带的声音。出招的手脚上有装备时，装备的声音优先（例如铁拳套总是金属撞击）。</p>

    <h2>解锁条件</h2>
    <p class="hint">${
      reqEmpty
        ? '没有条件：本地对战双方都会有这一招。想只给某套配装用，就加上标签或属性要求。'
        : '全部满足才解锁。'
    }</p>
    <div><b>标签件数</b>（全身带该标签的装备件数）</div>
    ${req.tags
      .map(
        ([t, n], i) => `<div class="reqrow">
          <input data-req="tag:${i}" value="${esc(t)}" placeholder="标签" list="tag-list" style="width:120px" /> ×
          <input type="number" data-req="tagn:${i}" min="1" max="8" value="${n}" />
          <button data-act="delTag:${i}">✕</button></div>`,
      )
      .join('')}
    <button data-act="addTag">＋标签</button>
    <div style="margin-top:8px"><b>部位标签</b>（这个部位的装备带其中任一标签）</div>
    ${req.slots
      .map(
        ([s, ts], i) => `<div class="reqrow">
          <select data-req="slot:${i}">${options(EQUIP_SLOTS.map((x) => [x, SLOT_NAMES[x]]), s)}</select>
          <input data-req="slott:${i}" value="${esc(ts)}" placeholder="标签，逗号分隔" class="wide" />
          <button data-act="delSlot:${i}">✕</button></div>`,
      )
      .join('')}
    <button data-act="addSlot">＋部位</button>
    <div style="margin-top:8px"><b>站姿</b>（勾了就只有这些站姿能用，都不勾 = 不限）</div>
    <div class="slots">${STANCES.map((x) => check(`data-reqstance="${x.id}"`, x.name, req.stances.includes(x.id), x.desc)).join('')}</div>
    <div style="margin-top:8px"><b>属性下限</b>（总属性，空着 = 不要求）</div>
    <div class="grid">${(Object.keys(STAT_NAMES) as (keyof Stats)[])
      .map((k) => `<label><span>${STAT_NAMES[k]} ≥</span><input type="number" data-req="stat:${k}" min="0" max="99" value="${req.stats[k] ?? ''}" /></label>`)
      .join('')}</div>
    <datalist id="tag-list">${[...new Set(getAllItems().flatMap((it) => it.tags))].map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    <p class="hint">现有标签：${esc(tagHint)}</p>`;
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
  return `<div class="builtin-note">正在直接修改内置招式「${esc(MOVES[builtinId].name)}」（<code>${builtinId}</code>）${
    isMoveOverridden(builtinId) || (rule && isRuleOverridden(rule.id)) ? '，<b>已改过</b>（「还原」回到出厂数据）' : ''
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
    '[data-path^="bind."], [data-path="move.stance"], [data-act="bindKind"], [data-toggle="enabled"]',
  )) {
    el.disabled = true;
  }
  if (noRule) {
    for (const el of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
      '[data-req], [data-reqstance], [data-path="desc"], [data-act="addTag"], [data-act="addSlot"], [data-act^="delTag"], [data-act^="delSlot"]',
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
  const builtin = Object.values(MOVES);
  const admin = isAdmin();
  const mark = (m: MoveData) => {
    const rule = ruleForMove(m.id);
    return isMoveOverridden(m.id) || (rule && isRuleOverridden(rule.id)) ? '● ' : '';
  };
  $<HTMLSelectElement>('load').innerHTML =
    `<option value="">— 选择 —</option>` +
    `<optgroup label="我的招式">${mine.map((c) => `<option value="${c.id}">${c.disabled ? '（停用）' : '✎ '}${esc(c.move.name)}</option>`).join('')}</optgroup>` +
    (admin
      ? `<optgroup label="内置招式（管理员：直接修改，全服生效；● = 改过）">${builtin.map((m) => `<option value="bi:${m.id}">${mark(m)}${esc(m.name)}</option>`).join('')}</optgroup>`
      : '') +
    `<optgroup label="以内置招式为模板新建">${builtin.map((m) => `<option value="tpl:${m.id}">${esc(m.name)}</option>`).join('')}</optgroup>`;
  $<HTMLSelectElement>('load').value = builtinId && admin ? `bi:${builtinId}` : mine.some((c) => c.id === cur?.id) ? cur.id : '';
  updateHeader();
}

/** 顶栏按钮：改内置招式时换成「保存到全服」和「还原」 */
function updateHeader(): void {
  const bi = !!builtinId;
  const rule = builtinId ? ruleForMove(builtinId) : undefined;
  $('save').textContent = bi ? '保存修改（全服）' : '保存到招式库';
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
      await putOverride('rule', rule.id, cleanRulePatch(rule.id, { name: rule.name, notation: rule.notation ?? '', desc: cur.desc, requires }));
    }
  } catch (e) {
    return toast(`保存失败：${(e as Error).message}`, true);
  }
  loadBuiltin(id);
  refreshLoadList();
  toast(isMoveOverridden(id) || (rule && isRuleOverridden(rule.id)) ? `已保存「${MOVES[id].name}」的修改（全服）` : `「${MOVES[id].name}」和出厂数据一样，没有修改`);
}

$('restore').addEventListener('click', async () => {
  const id = builtinId;
  if (!id) return;
  const rule = ruleForMove(id);
  if (!confirm(`把「${defaultMove(id)?.name ?? id}」${rule ? `和规则「${defaultRule(rule.id)?.name ?? rule.id}」` : ''}还原成出厂数据？全服生效。`)) return;
  try {
    if (isMoveOverridden(id)) await restoreOverride('move', id);
    if (rule && isRuleOverridden(rule.id)) await restoreOverride('rule', rule.id);
  } catch (e) {
    return toast(`还原失败：${(e as Error).message}`, true);
  }
  loadBuiltin(id);
  refreshLoadList();
  toast('已还原成出厂数据');
});

$('save').addEventListener('click', () => {
  if (builtinId) return void saveBuiltin(builtinId);
  const c = clean();
  try {
    saveCustomMove(c);
  } catch {
    return toast('保存失败：浏览器存储空间不足', true);
  }
  cur = structuredClone(c);
  refreshLoadList();
  toast(`已保存「${c.move.name}」，游戏页会自动重开并用上它`);
});

$('delete').addEventListener('click', () => {
  if (builtinId) return;
  if (!getCustomMoves().some((c) => c.id === cur.id)) return toast('这个招式还没保存过', true);
  if (!confirm(`删除「${cur.move.name}」？`)) return;
  deleteCustomMove(cur.id);
  load(getCustomMoves()[0] ?? fromTemplate('s_hp'));
  refreshLoadList();
  toast('已删除');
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
    toast(`已导入 ${list.length} 个招式`);
  } catch {
    toast('导入失败：不是有效的招式 JSON', true);
  }
});

// ---------------------------------------------------------------- 内置技能规则（管理员）

const KIND_NAMES: Record<string, string> = { move: '招式', normal: '替换普通技', modifier: '修正', passive: '被动' };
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
    (r) => `<option value="${r.id}">${isRuleOverridden(r.id) ? '● ' : ''}${esc(r.name)}（${KIND_NAMES[r.kind] ?? r.kind} · ${r.id}）</option>`,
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
  $('rule-info').textContent = `${KIND_NAMES[r.kind] ?? r.kind}${r.grants ? ` · 给 ${r.grants}` : ''}${r.replaces ? ` · 替换 ${formatSlot(r.replaces)}` : ''}${
    isRuleOverridden(r.id) ? ` · 已改过（出厂：${d?.name}，条件 ${JSON.stringify(d?.requires ?? {})}）` : ''
  }`;
  $<HTMLButtonElement>('rule-restore').disabled = !isRuleOverridden(r.id);
}

function readRuleForm(): { name: string; notation: string; desc: string; requires: Requirement } {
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
  const patch = cleanRulePatch(id, readRuleForm());
  try {
    await putOverride('rule', id, patch);
  } catch (e) {
    return toast(`保存失败：${(e as Error).message}`, true);
  }
  afterRuleChange(id);
  toast(Object.keys(patch).length ? '规则已保存（全服）' : '和出厂数据一样，没有修改');
});
$('rule-restore').addEventListener('click', async () => {
  const id = ruleSel.value;
  if (!confirm(`把规则「${defaultRule(id)?.name ?? id}」还原成出厂数据？全服生效。`)) return;
  try {
    await restoreOverride('rule', id);
  } catch (e) {
    return toast(`还原失败：${(e as Error).message}`, true);
  }
  afterRuleChange(id);
  toast('已还原');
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
