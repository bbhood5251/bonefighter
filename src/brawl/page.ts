import { dataKey } from '../account/session';
import { randomSeed } from '../ai/personality';
import { loadOwnVoice } from '../audio/cloneStore';
import { SoundDirector } from '../audio/director';
import { Synth } from '../audio/synth';
import { voiceFor } from '../audio/voice';
import { loadBodies } from '../data/bodies';
import { SKILL_RULES } from '../data/skills';
import { cosmeticItems, itemsSkills, loadLoadouts } from '../equipment/registry';
import { loadPrefs } from '../equipment/skillPrefs';
import type { EquipItem } from '../equipment/types';
import { tr } from '../i18n/lang';
import { InputDevices } from '../input/devices';
import { TouchControls, isTouchDevice } from '../input/touch';
import { moveOf } from '../logic/build';
import { IN } from '../logic/input';
import type { GameState } from '../logic/types';
import { loadColors } from '../render/colors';
import { Fx } from '../render/fx';
import { DEFAULT_STANCE, STANCES } from '../render/stances';
import { loadVictories } from '../render/victory';
import { BrawlRenderer, type BrawlUi } from './render';
import { preloadImages } from '../render/images';
import type { BrawlMap } from './map';
import { mapImages } from './mapDraw';
import { listMaps, loadMap, type MapInfo } from './mapStore';
import { BRAWL_STANCES, STARTERS, createWorld, enemies, playerBuild, quickAt, starterItem, step, viewOf, type BrawlConfig, type World } from './world';

// 横板过关的页面：开局选站姿（自带一件绑定装备和技能） → 打三关 → 结算。逻辑在 brawl/world.ts，画面在 brawl/render.ts。

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new BrawlRenderer(canvas);
const devices = new InputDevices();
const selectEl = document.getElementById('select')!;
const pauseEl = document.getElementById('pausemenu')!;
const resultEl = document.getElementById('result')!;

// 触屏：摇杆 + 拳、脚、跳、技能
const touch = new TouchControls(document.body, [
  { label: tr('拳', 'Punch'), bits: IN.LP, cls: 'lp' },
  { label: tr('脚', 'Kick'), bits: IN.LK, cls: 'lk' },
  { label: tr('跳', 'Jump'), bits: IN.HK, cls: 'hk' },
  { label: tr('技能', 'Skill'), bits: IN.SP, cls: 'sp' },
]);
touch.visible = false;
document.querySelector('.stage')!.append(touch.topBar);
let touching = false;
function enableTouch(): void {
  document.body.classList.add('touch');
  touch.visible = true;
  touching = true;
}
if (isTouchDevice()) enableTouch();
window.addEventListener('touchstart', () => touching || enableTouch(), { once: true, passive: true });
touch.onMenu = () => togglePause();

// 空格也是跳
let spaceJump = 0;
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target instanceof HTMLButtonElement) return;
  spaceJump = IN.HK;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') spaceJump = 0;
});
window.addEventListener('blur', () => (spaceJump = 0));

/** 这一帧的按键：两套键位、两个手柄、触屏都算这一个玩家的 */
function readInput(): number {
  const [a, b] = devices.read();
  return a | b | touch.bits | spaceJump;
}

// ---------------------------------------------------------------- 声音

const synth = new Synth();
try {
  synth.muted = JSON.parse(localStorage.getItem('bf.sound') ?? '{}').muted === true;
} catch {
  /* 默认开 */
}
const sound = new SoundDirector(synth);
// 玩家自己的声音（主界面「自定义角色」里录的）
void loadOwnVoice().then((v) => sound.setOwn(0, v));
for (const ev of ['keydown', 'pointerdown'] as const) window.addEventListener(ev, () => synth.unlock());

// ---------------------------------------------------------------- 存档：上次选的、最好成绩

const SAVE_KEY = 'bf.brawl';
interface Save {
  stance: string;
  item: string;
  best: number;
  clears: number;
}
function loadSave(): Save {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    if (v && typeof v === 'object') return { stance: String(v.stance ?? DEFAULT_STANCE), item: String(v.item ?? ''), best: Number(v.best) || 0, clears: Number(v.clears) || 0 };
  } catch {
    /* 用默认值 */
  }
  return { stance: DEFAULT_STANCE, item: '', best: 0, clears: 0 };
}
const save = loadSave();
const writeSave = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));

// ---------------------------------------------------------------- 开局：选站姿

// 样子用玩家自己的（脸、发型、躯体、体型、配色），和爬塔一样
const mine = {
  cosmetics: cosmeticItems(loadLoadouts()[0]),
  body: loadBodies(dataKey('bf.bodies'))[0],
  colors: loadColors(dataKey('bf.colors'))[0],
  victory: loadVictories(dataKey('bf.victory'))[0],
  prefs: loadPrefs()[0],
};
const pick = { stance: BRAWL_STANCES.some((s) => s.id === save.stance) ? save.stance : DEFAULT_STANCE };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

const STAT_NAMES: [keyof EquipItem['stats'], string][] = [
  ['str', tr('力', 'STR')], ['agi', tr('敏', 'AGI')], ['end', tr('耐', 'END')], ['wgt', tr('重', 'WGT')], ['mag', tr('魔', 'MAG')], ['tech', tr('科', 'TEC')],
];
const statLine = (it: EquipItem) =>
  STAT_NAMES.filter(([k]) => it.stats[k])
    .map(([k, n]) => `${n}${it.stats[k]! > 0 ? '+' : ''}${it.stats[k]}`)
    .join(' ');

function renderSelect(): void {
  selectEl.replaceChildren();
  const wrap = h('div', 'bs-wrap');
  wrap.append(h('h2', '', tr('横板过关', 'Brawl')));
  wrap.append(
    h(
      'p', 'bs-note',
      tr(
        '选一个战斗姿态出发。每个姿态自带一件绑定的装备（换不掉）和几招技能。路上敌人掉的装备可以捡来穿在别的部位，穿上就一直在，打不坏；同一个部位再捡一件，原来那件掉在地上。',
        'Pick a stance. Each one comes with a bound piece of gear (it cannot be swapped) and its own skills. Gear dropped by enemies can be worn in the other slots and never breaks; picking up a piece for an occupied slot drops the old one.',
      ),
    ),
  );
  const cols = h('div', 'bs-cols');
  const lineup = (stance: string) => {
    const item = starterItem(stance);
    const items = [item, ...mine.cosmetics];
    const b = playerBuild(items, stance, mine.body, mine.prefs);
    return { item, items, b };
  };

  const c1 = h('div', 'bs-col wide');
  c1.append(h('h3', '', tr('战斗姿态', 'Stance')));
  for (const s of BRAWL_STANCES) {
    const it = starterItem(s.id);
    const b = h('button', `bs-stance${s.id === pick.stance ? ' on' : ''}`);
    const img = h('img');
    img.src = it.parts[0]?.image ?? '';
    img.alt = '';
    const names = STARTERS[s.id]?.skills.map((id) => SKILL_RULES.find((r) => r.id === id)?.name ?? id) ?? [];
    const txt = h('div');
    txt.append(h('b', '', s.name), h('span', '', `${it.name} · ${names.join(tr('、', ', '))}`));
    b.append(img, txt);
    b.addEventListener('click', () => {
      pick.stance = s.id;
      renderSelect();
    });
    c1.append(b);
  }

  const cur = lineup(pick.stance);
  const st = STANCES.find((s) => s.id === pick.stance)!;
  const c3 = h('div', 'bs-col');
  c3.append(h('h3', '', st.name), h('p', 'bs-stats', st.desc));
  c3.append(h('h4', '', tr('绑定装备', 'Bound gear')));
  c3.append(h('p', 'bs-stats', `${cur.item.name}　${statLine(cur.item)}`));
  c3.append(h('h4', '', tr('会的招', 'Skills')));
  const own = new Set((STARTERS[pick.stance]?.skills ?? []).filter((id) => !mine.prefs.ban?.includes(id)));
  const rules = itemsSkills(cur.items, [], pick.stance, mine.body, undefined, mine.prefs).report.filter((r) => (own.has(r.rule.id) || (r.ok && !r.shadowedBy)) && r.rule.grants !== 'quick_slot');
  const ul = h('ul', 'bs-skills');
  for (const r of rules) {
    const li = h('li', '', r.rule.name);
    if (r.rule.kind === 'passive') li.classList.add('passive');
    ul.append(li);
  }
  c3.append(ul);
  const b = cur.b;
  const names = (g: number) => [0, 1, 2, 3].map((k) => quickAt(b, k, g)).filter(Boolean).map((id) => moveOf(b, id).name);
  const quick = names(0);
  const kick = names(1);
  c3.append(h('p', 'bs-quick', quick.length ? tr(`技能键：${quick.join('、')}`, `Skill key: ${quick.join(', ')}`) : tr('技能键：暂时没有招可放，捡到装备会有', 'Skill key: nothing yet — pick up gear to unlock skills')));
  if (kick.length) c3.append(h('p', 'bs-quick', tr(`脚键：${kick.join('、')}`, `Kick key: ${kick.join(', ')}`)));
  if (save.best) c3.append(h('p', 'bs-best', tr(`最高分 ${save.best}　通关 ${save.clears} 次`, `Best ${save.best} · Clears ${save.clears}`)));
  c3.append(mapPicker());
  const go = h('button', 'primary bs-go', tr('出发', 'Start'));
  go.addEventListener('click', () => void start());
  c3.append(go);

  cols.append(c1, c3);
  wrap.append(cols);
  selectEl.append(wrap);
}

// ---------------------------------------------------------------- 一局

let world: World | null = null;
let fx = new Fx();
let paused = false;
let lookSeen = -1;
/** 正在给谁配喊声：眼前的对手换了，喊声的音色跟着换 */
let foeSeen = -1;
let resultShown = false;

/** 自己做的地图（地图编辑器里存的）；选了哪张：'' = 内置的三关 */
let maps: MapInfo[] = [];
let mapId = new URLSearchParams(location.search).get('map') ?? '';
let map: BrawlMap | null = null;

function mapPicker(): HTMLElement {
  const box = h('div', 'bs-map');
  const sel = document.createElement('select');
  sel.append(new Option(tr('内置三关', 'Built-in: three stages'), ''));
  for (const m of maps) sel.append(new Option(tr(`自制 · ${m.name}`, `Custom · ${m.name}`), m.id));
  sel.value = maps.some((m) => m.id === mapId) ? mapId : '';
  sel.addEventListener('change', () => (mapId = sel.value));
  const edit = document.createElement('a');
  edit.href = './mapedit.html';
  edit.textContent = tr('地图编辑器', 'Map editor');
  box.append(h('span', '', tr('地图', 'Map')), sel, edit);
  return box;
}

void listMaps()
  .then((list) => {
    maps = list;
    if (!world) renderSelect();
  })
  .catch(() => undefined);

async function start(): Promise<void> {
  save.stance = pick.stance;
  writeSave();
  if (map?.id !== mapId) map = mapId ? await loadMap(mapId).catch(() => null) : null;
  if (map) await preloadImages(mapImages(map));
  const cfg: BrawlConfig = { seed: randomSeed(), stance: pick.stance, cosmetics: mine.cosmetics, body: mine.body, colors: mine.colors, prefs: mine.prefs, ...(map ? { map } : {}) };
  world = createWorld(cfg);
  fx = new Fx();
  sound.reset();
  lookSeen = -1;
  foeSeen = -1;
  paused = false;
  resultShown = false;
  selectEl.hidden = true;
  pauseEl.hidden = true;
  resultEl.hidden = true;
}

function openSelect(): void {
  world = null;
  paused = false;
  pauseEl.hidden = true;
  resultEl.hidden = true;
  selectEl.hidden = false;
  renderSelect();
}

function tick(): void {
  const w = world;
  if (!w || paused) return;
  if (w.phase === 'won' || w.phase === 'lost') {
    // 结束了：画面再走一会儿（倒地、胜利动作），然后出结算
    if (w.phaseFrame > 150) {
      showResult(w);
      return;
    }
  }
  step(w, readInput());
  const p = w.actors[0];
  // 特效和声音吃的是格斗模式的两人局面：玩家 + 眼前的对手
  const foe = enemies(w).find((a) => a.id === w.focus) ?? enemies(w)[0] ?? null;
  if (p.look !== lookSeen || (foe && foe.id !== foeSeen)) {
    lookSeen = p.look;
    if (foe) foeSeen = foe.id;
    sound.setItems([p.items, []]);
    sound.setVoices([voiceFor(p.body, p.items), foe ? voiceFor(foe.body, foe.items) : undefined]);
  }
  const v = viewOf(w, p, foe);
  fx.ingest(w.frame, w.events);
  fx.update(v);
  for (const e of w.events) sound.ingest(w.frame, [e], { builds: [e.src.build, e.src.build] } as unknown as GameState);
  sound.observe(v);
}

function uiState(): BrawlUi {
  return { paused, victory: mine.victory, keys: touching ? { punch: tr('拳', 'Punch'), skill: tr('技能', 'Skill'), kick: tr('脚', 'Kick') } : { punch: 'U', skill: 'O', kick: 'J' } };
}

function menuBox(title: string, note: string, buttons: [string, () => void, boolean?][]): HTMLElement {
  const box = h('div', 'menu-box');
  box.append(h('h2', '', title));
  if (note) box.append(h('p', '', note));
  for (const [label, fn, primary] of buttons) {
    const b = h('button', primary ? 'primary' : '', label);
    b.addEventListener('click', fn);
    box.append(b);
  }
  return box;
}

const toMenu = () => (location.href = './index.html');

function togglePause(): void {
  if (!world || resultShown) return;
  paused = !paused;
  pauseEl.hidden = !paused;
  if (!paused) return;
  pauseEl.replaceChildren(
    menuBox(tr('暂停', 'Paused'), '', [
      [tr('继续', 'Resume'), togglePause, true],
      [tr('重新开始', 'Restart'), start],
      [tr('重新选择', 'Change loadout'), openSelect],
      [tr('返回主菜单', 'Main menu'), toMenu],
    ]),
  );
}
devices.onHotkey = (code) => {
  if (code === 'Escape') togglePause();
};

function showResult(w: World): void {
  if (resultShown) return;
  resultShown = true;
  const won = w.phase === 'won';
  const record = !w.cfg.map && w.score > save.best;
  if (record) save.best = w.score;
  if (won && !w.cfg.map) save.clears++;
  writeSave();
  const stName = w.stages[w.stage].name;
  const where = w.cfg.map
    ? won ? tr(`打通了 ${stName}`, `Cleared ${stName}`) : tr(`倒在 ${stName}`, `Fell on ${stName}`)
    : won ? tr('三关全部打通', 'All three stages cleared') : tr(`倒在第 ${w.stage + 1} 关 · ${stName}`, `Fell on Stage ${w.stage + 1} · ${stName}`);
  const note = `${where}　${tr(`分数 ${w.score}　击倒 ${w.kos}`, `Score ${w.score} · KOs ${w.kos}`)}${record ? tr('　新纪录！', ' · New record!') : ''}`;
  resultEl.replaceChildren(
    menuBox(won ? tr('通关！', 'Cleared!') : tr('失败', 'Defeated'), note, [
      [tr('再来一局', 'Play again'), () => void start(), true],
      [tr('重新选择', 'Change loadout'), openSelect],
      [tr('返回主菜单', 'Main menu'), toMenu],
    ]),
  );
  resultEl.hidden = false;
}

// ---------------------------------------------------------------- 主循环：固定 60Hz 逻辑，画面跟显示器

const DT = 1000 / 60;
let acc = 0;
let last = performance.now();

function loop(now: number): void {
  acc += Math.min(now - last, 250);
  last = now;
  while (acc >= DT) {
    acc -= DT;
    tick();
  }
  if (world) renderer.drawWorld(world, fx, uiState());
  requestAnimationFrame(loop);
}

openSelect();
requestAnimationFrame(loop);

// 控制台调试：game.world / game.advance(n, 按键) 手动推进 n 帧
Object.assign(window, {
  game: {
    get world() {
      return world;
    },
    start,
    advance(n: number, bits = 0) {
      if (!world) return;
      for (let i = 0; i < n; i++) step(world, bits);
      renderer.drawWorld(world, fx, uiState());
    },
  },
});
