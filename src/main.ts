import {
  buildEquipViews,
  itemsBuild,
  itemsSkills,
  loadLoadouts,
  loadoutBuild,
  cosmeticItems,
  itemsArt,
  loadoutItems,
  saveLoadouts,
  withoutBossGear,
} from './equipment/registry';
import { isAdmin } from './account/admin';
import { putKitStage } from './account/builtinSync';
import { kitStage, kitStageOverride } from './data/kitStages';
import { drawFromDeck, loadDeck, saveDeck } from './data/opponentDeck';
import type { EquipItem, EquipViews, Loadout } from './equipment/types';
import { DUMMY_LABELS, InputDevices } from './input/devices';
import { TouchControls, isTouchDevice } from './input/touch';
import { dataKey, noteLocalChange } from './account/session';
import { moveOf, quickCandidates, resolveQuick, type FighterBuild } from './logic/build';
import { MATCH_END_FRAMES, createGame, hashState, resetMatch, step } from './logic/sim';
import type { GameState } from './logic/types';
import { Netplay, cleanQuick, type NetplayEvents } from './net/netplay';
import type { RollbackSession } from './net/session';
import { BroadcastTransport, LaggyTransport, WebSocketTransport, type Transport } from './net/transport';
import { Fx } from './render/fx';
import { Renderer, type UiState } from './render/renderer';
import { DEFAULT_STANCE, stanceById } from './render/stances';
import { loadColors, paletteFor, saveColors } from './render/colors';
import { STAGES, autoStage, loadStagePref, saveStagePref } from './render/stage';
import { loadVictories, saveVictories } from './render/victory';
import { bodyById, loadBodies, saveBodies } from './data/bodies';
import { loadPrefs } from './equipment/skillPrefs';
import type { SkillPrefs } from './logic/skills';
import { mountInfoToggles } from './ui/infoToggles';
import { LoadoutPanel, QUICK_KEYS } from './ui/loadoutPanel';
import { NetPanel, type NetConnectOptions } from './ui/netPanel';
import { ruleHow, SKILL_CATEGORIES, skillCategory } from './ui/skillText';
import type { CustomMove } from './data/customMoves';
import { createController, type Controller } from './ai/controller';
import type { OwnVoice } from './audio/clone';
import { loadOwnVoice } from './audio/cloneStore';
import { SoundDirector } from './audio/director';
import { Synth } from './audio/synth';
import { CpuPanel, cpuLabel, loadCpuConfig, type CpuConfig } from './ui/cpuPanel';
import { WatchPanel, loadWatchSettings, type WatchSettings } from './ui/watchPanel';
import { Spectator } from './ai/spectator';
import { AdvisedController, Advisor, backendFor, thoughtText } from './ai/llm/advisor';
import { llmReady, loadLlmConfig } from './ai/llm/jev';
import { CpuController } from './ai/cpu';
import { DIFFICULTIES, DIFFICULTY_NAMES, randomSeed, type Difficulty } from './ai/personality';
import { Rng } from './ai/rng';
import { BOSS_KITS, KITS, kitLook, type Kit, type KitLook } from './data/kits';
import { CharSelect, type SelectSeat } from './ui/charSelect';
import { Caster, type CasterSide } from './ui/caster';
import { enemyOf, equippedItems, findNode, finishFight, generateMap, MAX_HEARTS } from './tower/run';
import { loadTower, loadTowerLook, saveTower, towerLookItems } from './tower/store';
import { tr } from './i18n/lang';
import { drawPortrait } from './render/portrait';
import { Director } from './story/director';
import { DEFAULT_ENDING, arcadeBossAt, routeAfterMatch, winsToNextBoss, isFinalBoss, storyOf, tauntOf, type BossStory, type Cutscene } from './story/scenes';

// ---------------------------------------------------------------- 模式（主菜单通过 ?mode= 进来）

type Mode = 'training' | 'cpu' | 'versus' | 'online' | 'watch' | 'tower';
const MODE_NAMES: Record<Mode, string> = {
  tower: tr('爬塔', 'Tower'),
  training: tr('训练场', 'Training'),
  cpu: tr('对战电脑', 'vs CPU'),
  versus: tr('双人对战', 'Versus'),
  online: tr('联机对战', 'Online'),
  watch: tr('观战：电脑 vs 电脑', 'Watch: CPU vs CPU'),
};
const params = new URLSearchParams(location.search);
const MODE: Mode = (params.get('mode') ?? '') in MODE_NAMES ? (params.get('mode') as Mode) : 'training';
document.body.dataset.mode = MODE;
document.getElementById('mode-name')!.textContent = MODE_NAMES[MODE];
document.title = `Bone Fighter · ${MODE_NAMES[MODE]}`;

/** 电脑对手：种子决定性格，也决定穿哪套装备 */
interface Opponent {
  cfg: CpuConfig;
  kit: Kit;
}
const urlDifficulty = params.get('difficulty') as Difficulty;
const cpuBase: CpuConfig = {
  ...loadCpuConfig(),
  kind: 'cpu',
  preset: '',
  ...(DIFFICULTIES.includes(urlDifficulty) ? { difficulty: urlDifficulty } : MODE === 'watch' ? { difficulty: 'hard' as const } : {}),
};
/** 电脑对手：性格和难度按种子；套装不指定就按种子抽（网址里带了 seed 的，同一个种子总是同一个人） */
function newOpponent(seed = randomSeed(), kit?: Kit): Opponent {
  return { cfg: { ...cpuBase, seed }, kit: kit ?? KITS[new Rng(`${seed}#kit`).int(0, KITS.length - 1)] };
}
/** 观战时在设置里固定的种子（'' = 随机）；地址里的 seed1 / seed 优先 */
let watchSeeds: [string, string] = MODE === 'watch' ? [loadWatchSettings().seed1, loadWatchSettings().seed2] : ['', ''];
/** 换新对手：套装像发牌一样抽（data/opponentDeck.ts），一轮里不重复 */
function dealOpponent(): Opponent {
  const { id, deck } = drawFromDeck(loadDeck(), KITS.map((k) => k.id), Math.random);
  saveDeck(deck);
  return newOpponent(undefined, KITS.find((k) => k.id === id));
}
/** 这个位置的新电脑：固定了种子就按种子定人，没固定就发一张牌。0 号位只有观战时是电脑在打，别的模式用不到它的套装，不占牌 */
function rollSeat(i: 0 | 1, urlSeed?: string | null): Opponent {
  const fixed = urlSeed || watchSeeds[i];
  if (fixed) return newOpponent(fixed);
  return i === 1 || MODE === 'watch' ? dealOpponent() : newOpponent();
}
let opponents: [Opponent, Opponent] = [rollSeat(0, params.get('seed1')), rollSeat(1, params.get('seed'))];

/** 选人界面选的套装（null = 我的配装，即配装面板里保存的那一套）。只用于这一局，不写进保存的配置 */
let picks: [Kit | null, Kit | null] = [null, null];
/** 这一局这一边用哪个套装：观战两边、对战电脑的对手用电脑抽到的；其他按选人结果（null = 自己的配装） */
function pickedKit(i: 0 | 1): Kit | null {
  const kit = MODE === 'watch' ? opponents[i].kit : MODE === 'cpu' && i === 1 ? opponents[1].kit : picks[i];
  return kit && kit.id !== 'tower' ? kit : null;
}

// ---------------------------------------------------------------- 爬塔：这一场的对手由塔里的节点决定

const toTower = () => (location.href = './tower.html');
const tower = MODE === 'tower' ? loadTowerFight() : null;
function loadTowerFight() {
  const save = loadTower();
  const run = save.run;
  const map = run ? generateMap(run.seed) : null;
  const node = run?.fighting && map ? findNode(map, run.fighting) : null;
  if (!run || !map || !node) {
    location.replace('./tower.html');
    return null;
  }
  const enemy = enemyOf(run, node);
  return { save, run, map, node, enemy };
}
if (tower) {
  const { node, enemy } = tower;
  opponents[1] = {
    cfg: { ...cpuBase, seed: enemy.seed, difficulty: enemy.difficulty },
    kit: { id: 'tower', name: enemy.name, blurb: '', loadout: {} },
  };
  document.getElementById('mode-name')!.textContent = tr(`爬塔 · 第 ${node.floor} 层`, `Tower · Floor ${node.floor}`);
}

/** 这一局双方的装备：爬塔用塔里的装备（不带自定义招式），其他模式按配装 */
function curItems(): [EquipItem[], EquipItem[]] {
  return tower ? [[...equippedItems(tower.run), ...cosmeticItems(loadouts[0])], [...tower.enemy.items, ...tower.enemy.looks]] : itemsOf(active());
}
/** 这一局拿去画的装备：一般就是上面那些；爬塔时玩家身上塔里没穿的部位画自己保存的配装（tower/store.ts 的 towerLookItems；属性、技能、声音还是按塔里的） */
function viewItems(): [EquipItem[], EquipItem[]] {
  const items = curItems();
  if (tower) items[0] = towerLookItems(loadTowerLook(), loadoutItems(loadouts[0]), equippedItems(tower.run));
  return items;
}
function curBuilds(): [FighterBuild, FighterBuild] {
  const q = activeQuick();
  const l = [look(0), look(1)] as const;
  const pf = curPrefs();
  if (!tower) return buildsOf(active(), q, [l[0].stance, l[1].stance], [l[0].body, l[1].body], pf);
  const [a, b] = curItems();
  return [itemsBuild(a, [], q[0], l[0].stance, l[0].body, pf[0]), itemsBuild(b, [], q[1], l[1].stance, l[1].body)];
}
/** 这一局双方的技能取舍（喜好 / 放弃）：只有用自己配装的玩家带；选了预设角色的、电脑、爬塔敌人都没有 */
function curPrefs(): [SkillPrefs, SkillPrefs] {
  if (MODE === 'watch') return [{}, {}];
  return [pickedKit(0) ? {} : prefs[0], MODE === 'cpu' || tower || pickedKit(1) ? {} : prefs[1]];
}
/** 这一局双方的一键技能配置：电脑 / 爬塔敌人 / 观战用自动 */
function activeQuick(): [string[], string[]] {
  if (MODE === 'watch') return [[], []];
  if (MODE === 'cpu' || tower) return [quicks[0], []];
  return quicks;
}
const oppLabel = (o: Opponent) =>
  // 爬塔的对手种子很长，只显示名字和难度
  MODE === 'tower' && o === opponents[1] ? `${o.kit.name} · ${DIFFICULTY_NAMES[o.cfg.difficulty]}` : `${o.kit.name} · ${cpuLabel(o.cfg)}`;

/** 这一局实际用的配装：对战电脑时 P2 穿对手的套装，观战时两边都是 */
function active(): [Loadout, Loadout] {
  return [pickedKit(0)?.loadout ?? loadouts[0], pickedKit(1)?.loadout ?? loadouts[1]];
}

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
const devices = new InputDevices();

// 手机/平板：触屏摇杆和按键给 P1；观战模式只需要菜单键
const touch = new TouchControls();
touch.visible = false;
document.querySelector('.stage')!.append(touch.topBar);
function enableTouch(): void {
  document.body.classList.add('touch');
  touch.visible = true;
  document.body.classList.toggle('touch-watch', MODE === 'watch');
}
if (isTouchDevice()) enableTouch();
window.addEventListener('touchstart', () => document.body.classList.contains('touch') || enableTouch(), { once: true, passive: true });
devices.extraP1 = () => touch.bits;
touch.onMenu = () => togglePause();
let fx = new Fx();

// 训练场里谁都能穿 BOSS 装备（套用大师马），别的模式只有管理员
let loadouts = loadLoadouts(MODE === 'training');
// 技能取舍（喜好 / 放弃）：主界面「自定义角色」里设的，每位玩家一份
const prefs = loadPrefs();
/** 当前画面（出招表）用的技能取舍：联机时是双方交换来的 */
let shownPrefs: [SkillPrefs, SkillPrefs] = [{}, {}];
const buildsOf = (l: [Loadout, Loadout], q: [string[], string[]], st: [string, string], bd: [string, string], pf: [SkillPrefs, SkillPrefs] = [{}, {}]): [FighterBuild, FighterBuild] => [
  loadoutBuild(l[0], q[0], st[0], bd[0], pf[0]),
  loadoutBuild(l[1], q[1], st[1], bd[1], pf[1]),
];
// 体型：身体的样子 + 一组属性修正。和站姿一样本地保存、联机时交换；shownBodies 是当前画面用的
const BODY_KEY = dataKey('bf.bodies');
let bodies = loadBodies(BODY_KEY);
let shownBodies: [string, string] = [...bodies];
const itemsOf = (l: [Loadout, Loadout]): [EquipItem[], EquipItem[]] => [loadoutItems(l[0]), loadoutItems(l[1])];
// 画的装备还要按站姿处理背部（剑客低架只背剑，空着背一把没有属性的剑）。站姿和装备分开更新，
// 所以这里只记下装备，画的时候按当时的站姿现算（stanceViews，按装备和站姿缓存）
let viewSrc: [EquipItem[], EquipItem[]] = [[], []];
const viewsOf = (items: [EquipItem[], EquipItem[]]): void => {
  viewSrc = items;
};
const viewCache: { src?: EquipItem[]; stance?: string; views?: EquipViews }[] = [{}, {}];
function stanceViews(i: 0 | 1, stance: string): EquipViews {
  const c = viewCache[i];
  if (c.src !== viewSrc[i] || c.stance !== stance || !c.views) {
    c.src = viewSrc[i];
    c.stance = stance;
    c.views = buildEquipViews(viewSrc[i], stance);
  }
  return c.views;
}
viewsOf(viewItems());

// 站姿：决定动作的样子，也和装备一样参与技能解锁。本地配置存浏览器，联机时用双方交换来的
const STANCE_KEY = dataKey('bf.stances');
function loadStances(): [string, string] {
  try {
    const v = JSON.parse(localStorage.getItem(STANCE_KEY) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return [String(v[0]), String(v[1])];
  } catch {
    /* 用默认值 */
  }
  return [DEFAULT_STANCE, DEFAULT_STANCE];
}
let stances = loadStances();

// 一键技能配置（每个槽放哪招，'' = 自动）：和站姿一样存浏览器、跟账户同步
const QUICK_KEY = dataKey('bf.quick');
function loadQuicks(): [string[], string[]] {
  try {
    const v = JSON.parse(localStorage.getItem(QUICK_KEY) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return [cleanQuick(v[0]), cleanQuick(v[1])];
  } catch {
    /* 用默认值 */
  }
  return [[], []];
}
let quicks = loadQuicks();
/** 当前画面使用的站姿（配装面板预览 / 联机时可能与本地保存的不同） */
let shownStances: [string, string] = [...stances];
// 胜利动作（纯外观）：本地配置存浏览器，联机时用双方交换来的
const VICTORY_KEY = dataKey('bf.victory');
let victories = loadVictories(VICTORY_KEY);
let shownVictories: [string, string] = [...victories];

// 舞台（纯外观）：这台设备上选的，'auto' = 按双方的配装挑；联机时一律自动，两边看到的才一样
let stagePref = loadStagePref();
/** 训练场顶栏上的舞台选择：和配装面板里的那个是同一个设置，换了立刻生效 */
function syncStagePick(): void {
  const pick = document.querySelector<HTMLSelectElement>('#stage-pick');
  if (!pick) return;
  if (!pick.options.length) {
    pick.append(new Option(tr('自动', 'Auto'), 'auto'), ...STAGES.map((s) => new Option(s.name, s.id)));
    pick.addEventListener('change', () => {
      stagePref = pick.value;
      saveStagePref(stagePref);
      const inPanel = document.querySelector<HTMLSelectElement>('#loadout select[data-stage]');
      if (inPanel) inPanel.value = stagePref;
      pick.blur();
    });
  }
  pick.value = stagePref;
}
queueMicrotask(syncStagePick);

// 配色（纯外观）：身体几种主要颜色，本地配置存浏览器，联机时用双方交换来的
const COLORS_KEY = dataKey('bf.colors');
let colors = loadColors(COLORS_KEY);
let shownColors: [string, string] = [...colors];

/** 一位玩家这一局的完整样子：选了套装就用套装绑定的，否则用自己保存的配置 */
function look(i: 0 | 1): KitLook {
  const kit = pickedKit(i);
  return kit ? kitLook(kit) : savedLook(i);
}
function savedLook(i: 0 | 1): KitLook {
  // 爬塔：这一局开局选的站姿（老存档没有就用保存的）
  const stance = tower && i === 0 && tower.run.stance ? tower.run.stance : stances[i];
  return { loadout: loadouts[i], stance, victory: victories[i], body: bodies[i], colors: colors[i] };
}
/** 画面用的站姿 / 胜利动作 / 体型跟这一局的样子对齐（联机时用双方交换来的，不动） */
function syncShown(): void {
  if (!net) showLooks();
}
function showLooks(): void {
  const l = [look(0), look(1)] as const;
  shownStances = [l[0].stance, l[1].stance];
  shownVictories = [l[0].victory, l[1].victory];
  shownBodies = [l[0].body, l[1].body];
  shownColors = [l[0].colors, l[1].colors];
  shownPrefs = curPrefs();
}
// 页面刚打开时 net 还没声明，直接对齐（这时也不可能在联机）
showLooks();

// ---------------------------------------------------------------- 音效

const SOUND_KEY = 'bf.sound';
const synth = new Synth();
try {
  synth.muted = JSON.parse(localStorage.getItem(SOUND_KEY) ?? '{}').muted === true;
} catch {
  /* 默认开 */
}
const sound = new SoundDirector(synth);
sound.setItems(curItems(), shownBodies);
// 浏览器要求用户先交互才能出声
for (const ev of ['keydown', 'pointerdown'] as const) window.addEventListener(ev, () => synth.unlock());

/** 玩家自己的声音（主界面「自定义角色」里录的），只在本机听得到 */
let ownVoice: OwnVoice | null = null;
/** 双方的声音：装备材质 + 喊声音色。自己操作的那一边用自己的声音（双人对战是 P1，观战没有） */
function setSound(items: [EquipItem[], EquipItem[]], bodies: [string, string]): void {
  sound.setOwn(net ? net.local : MODE === 'watch' ? null : 0, ownVoice);
  sound.setItems(items, bodies);
}
void loadOwnVoice().then((v) => {
  ownVoice = v;
  sound.setOwn(net ? net.local : MODE === 'watch' ? null : 0, v);
});

function toggleSound(): void {
  synth.muted = !synth.muted;
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify({ muted: synth.muted }));
  } catch {
    /* 存不了就算了 */
  }
  renderSoundButton();
  showNotice(synth.muted ? tr('音效：关', 'Sound: off') : tr('音效：开', 'Sound: on'));
}

function renderSoundButton(): void {
  for (const b of document.querySelectorAll('#toggle-sound, .sound-btn')) b.textContent = synth.muted ? tr('🔇 音效关', '🔇 Sound off') : tr('🔊 音效开', '🔊 Sound on');
}
for (const b of document.querySelectorAll('#toggle-sound, .sound-btn')) b.addEventListener('click', toggleSound);
renderSoundButton();

/** 本地对战的状态；联机时换成会话里的状态 */
let state: GameState = createGame(curBuilds());
const ui = { debug: false, paused: false, stepOnce: false };

/** 联机中 */
interface NetEntry {
  play: Netplay;
  session: RollbackSession | null;
  local: 0 | 1 | null;
}
let net: NetEntry | null = null;
let notice = { text: '', until: 0 };

function showNotice(text: string, ms = 3000): void {
  notice = { text, until: performance.now() + ms };
}

/** 页面下方的出招表：只列出各自配装解锁的技能 */
function renderMoveList(items: [EquipItem[], EquipItem[]], moves?: [CustomMove[], CustomMove[]]): void {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const html = [0, 1]
    .map((i) => {
      const got = itemsSkills(items[i], moves?.[i] ?? (tower ? [] : undefined), shownStances[i], shownBodies[i], undefined, shownPrefs[i]).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule);
      // 按分类分组：必杀 / 超必杀 / 特殊技 / 被动，每组可以在信息栏顶部单独隐藏（data-cat）
      const list = got.length
        ? SKILL_CATEGORIES.map((c) => {
            const rs = got.filter((r) => skillCategory(r) === c.id);
            if (!rs.length) return '';
            const sks = rs.map((r) => `<span class="sk">${esc(r.name)} <kbd>${esc(ruleHow(r))}</kbd></span>`).join('');
            return `<div class="sk-cat" data-cat="${c.id}"><i>${c.name}</i><span>${sks}</span></div>`;
          }).join('')
        : `<div class="sk-cat"><span class="none">${tr('无（在配装里凑齐标签解锁）', 'None (collect tags in your Loadout to unlock)')}</span></div>`;
      // 一键技能：当前对局实际生效的槽
      const b = state.builds[i];
      const quick = b.quick
        .map((id, k) => (id ? `<span class="sk">${esc(moveOf(b, id).name)} <kbd>${esc(QUICK_KEYS[k])}</kbd></span>` : ''))
        .join('');
      // 每位玩家一栏、每类一行；技能和一键分开标记，下方信息栏可以分别隐藏（src/ui/infoToggles.ts）
      const p = i + 1;
      return (
        `<div class="ml-player" data-p="${p}"><div data-info="skills" data-p="${p}"><b>${tr(`P${p} 技能`, `P${p} Skills`)}</b>${list}</div>` +
        (quick ? `<div class="sk-cat" data-info="quick" data-p="${p}"><i>${tr('一键', 'Quick')}</i><span>${quick}</span></div>` : '') +
        `</div>`
      );
    })
    .join('');
  document.getElementById('movelist')!.innerHTML = `${html}<div data-info="tips"><span class="none">${tr('（指令方向以面朝右为准）', '(Directions assume facing right)')}</span></div>`;
}
renderMoveList(curItems());
mountInfoToggles(document.querySelector<HTMLElement>('.help')!);

// ---------------------------------------------------------------- 解说员：对局里隔一阵念一条这名角色的关键连招（ui/caster.ts）

const caster = new Caster(document.getElementById('caster')!);
/**
 * 这一局解说谁：人操作的那几边（对战电脑 / 爬塔 / 联机是自己，双人对战和观战两边轮着说）；训练场不念连招，只喊场景解说（方便试）。
 * 每局开始、换配装之后调一次。连招只从这一边这一局真正解锁的技能里挑
 */
function castMatch(items: [EquipItem[], EquipItem[]], moves?: [CustomMove[], CustomMove[]]): void {
  const who: (0 | 1)[] = MODE === 'training' ? [] : net ? (net.local == null ? [] : [net.local]) : MODE === 'versus' || MODE === 'watch' ? [0, 1] : [0];
  // 没经过选人（训练场的配装面板、联机）就按身上穿的认：七个部位和哪一套完全一样就算那一套
  const worn = (list: EquipItem[]): string | null => {
    const ids = new Set(list.map((it) => it.id));
    const slots = ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'] as const;
    return [...KITS, ...BOSS_KITS].find((k) => slots.every((sl) => !k.loadout[sl] || ids.has(k.loadout[sl]!)))?.id ?? null;
  };
  const kits = ([0, 1] as const).map((i) => (net ? null : pickedKit(i)?.id) ?? worn(items[i]));
  caster.setSides(
    who.map((i): CasterSide => {
      const kit = net ? null : pickedKit(i);
      const unlocked = itemsSkills(items[i], moves?.[i] ?? (tower ? [] : undefined), shownStances[i], shownBodies[i], undefined, shownPrefs[i]).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.id);
      return { side: i, label: kit ? `P${i + 1} ${kit.name}` : `P${i + 1}`, kitId: kit?.id ?? null, unlocked: new Set(unlocked) };
    }),
    kits,
    true,
  );
}
castMatch(curItems());

// ---------------------------------------------------------------- 配装面板

const panel = new LoadoutPanel(document.getElementById('loadout')!, loadouts, stances, quicks, {
  allowBoss: MODE === 'training',
  onPreview(l, st) {
    viewsOf(itemsOf(l));
    shownStances = st;
  },
  onApply(l, st, q, bd) {
    picks = [null, null];
    loadouts = l;
    saveLoadouts(l);
    stances = st;
    quicks = q;
    bodies = bd;
    shownBodies = [...bd];
    saveBodies(bd, BODY_KEY);
    shownStances = [...st];
    try {
      localStorage.setItem(STANCE_KEY, JSON.stringify(st));
      localStorage.setItem(QUICK_KEY, JSON.stringify(q));
      noteLocalChange();
    } catch {
      /* 存不了就算了 */
    }
    syncShown();
    viewsOf(viewItems());
    setSound(curItems(), shownBodies);
    resetMatch(state, curBuilds());
    fx = new Fx();
    renderMoveList(curItems());
    castMatch(curItems());
    closePanel();
  },
  onClose() {
    viewsOf(viewItems());
    syncShown();
    closePanel();
  },
  onBody(bd) {
    shownBodies = bd;
  },
  onStage(id) {
    stagePref = id;
    syncStagePick();
  },
  onColors(c) {
    colors = c;
    syncShown();
    saveColors(c, COLORS_KEY);
    noteLocalChange();
  },
  onVictory(v) {
    victories = v;
    syncShown();
    saveVictories(v, VICTORY_KEY);
    noteLocalChange();
  },
}, victories, bodies, colors);

function openPanel(): void {
  if (net) return showNotice(tr('联机中不能更换配装', "Can't change Loadout while online"));
  netPanel.close();
  cpuPanel.close();
  panel.open();
  ui.paused = true;
}

function closePanel(): void {
  panel.close();
  ui.paused = false;
}

document.getElementById('open-loadout')!.addEventListener('click', () => (panel.isOpen ? closePanel() : openPanel()));

// 编辑器（另一个标签页）保存装备后同步
window.addEventListener('storage', (e) => {
  if (net) return;
  if (e.key === dataKey('bf.customItems')) {
    viewsOf(viewItems());
    setSound(curItems(), shownBodies);
    panel.refresh();
  } else if (e.key === dataKey('bf.customMoves')) {
    // 招式编辑器保存了招式：用新的招式库重开，回到这个页面就能直接试
    resetMatch(state, curBuilds());
    fx = new Fx();
    renderMoveList(curItems());
    panel.refresh();
    showNotice(tr('招式库已更新，已重开', 'Moves updated, match restarted'));
  }
});
panel.prefs = prefs;

// ---------------------------------------------------------------- 电脑对手

const controllerOf = (c: CpuConfig): Controller =>
  createController(c.kind, { seed: c.seed, difficulty: c.difficulty, preset: c.preset || undefined });

const cpuPanel = new CpuPanel(document.getElementById('cpupanel')!, {
  onApply(cfg) {
    cpu = controllerOf(cfg);
    devices.dummy = 'cpu';
    resetMatch(state);
    fx = new Fx();
    cpuPanel.close();
    ui.paused = false;
    showNotice(tr(`P2：${cpuLabel(cfg)}`, `P2: ${cpuLabel(cfg)}`));
  },
  onClose: () => cpuPanel.close(),
});
/**
 * 观战时配了小模型（观战设置里勾了「用于决策」）：给电脑套上顾问，立回层按小模型的回答加权。
 * 每边各一个顾问（各问各的，局面文字是从自己那边看的）。别的模式、没配好时原样返回
 */
function advised(c: Controller): Controller {
  if (c instanceof AdvisedController) {
    c.advisor.reset();
    c.cpu.advice = null;
    c = c.cpu;
  }
  const cfg = loadLlmConfig();
  if (MODE !== 'watch' || !llmReady(cfg) || !(c instanceof CpuController)) return c;
  return new AdvisedController(c, new Advisor(backendFor(cfg)));
}
let cpu: Controller = advised(controllerOf(MODE === 'training' ? cpuPanel.config : opponents[1].cfg));
/** 观战模式的 P1 */
let cpu0: Controller = advised(controllerOf(opponents[0].cfg));
if (MODE === 'cpu' || MODE === 'watch' || MODE === 'tower') devices.dummy = 'cpu';

document.getElementById('open-cpu')!.addEventListener('click', toggleCpuPanel);

// ---------------------------------------------------------------- 观战设置：运行速率、攻击力增幅、小模型接口

/** 观战的设置面板（别的模式没有） */
const watchPanel =
  MODE === 'watch'
    ? new WatchPanel(document.getElementById('watchpanel')!, {
        onChange(w) {
          applyWatch(w);
          showNotice(tr(`速率 ${w.speed / 100}× · 攻击力 ${w.dmgPct}%`, `Speed ${w.speed / 100}× · Damage ${w.dmgPct}%`));
        },
        onLlm() {
          cpu = advised(cpu);
          cpu0 = advised(cpu0);
        },
        onSeeds(w) {
          watchSeeds = [w.seed1, w.seed2];
          // 只换种子变了的那一边；清空（改回随机）、固定成现在这个的不用重开，下一场起生效
          const next = opponents.map((o, i) => (watchSeeds[i] && watchSeeds[i] !== o.cfg.seed ? newOpponent(watchSeeds[i]) : o)) as [Opponent, Opponent];
          if (next[0] === opponents[0] && next[1] === opponents[1]) return;
          opponents = next;
          newMatch(false);
          applyWatch(w);
          showNotice(tr(`P1：${oppLabel(opponents[0])}　P2：${oppLabel(opponents[1])}`, `P1: ${oppLabel(opponents[0])}  P2: ${oppLabel(opponents[1])}`), 4000);
        },
        seeds: () => [opponents[0].cfg.seed, opponents[1].cfg.seed],
        onClose: () => watchPanel?.close(),
      })
    : null;
/** 观战者技能（ai/spectator.ts）：按键让某一边放它的一键技能，冷却按雷达周期 */
const spectator = new Spectator();
let watchSkills = false;
const SPECTATOR_KEY_LABELS: [string[], string[]] = [['U', 'I', 'J', 'K'], ['4', '5', '1', '2']];
/** 逻辑步进的快慢（1 = 正常）。只有观战能调 */
let simSpeed = 1;
/** 等回答：小模型的请求在路上时对局停住 */
let waitForLlm = false;
const advisors = (): [Advisor | null, Advisor | null] => [cpu0 instanceof AdvisedController ? cpu0.advisor : null, cpu instanceof AdvisedController ? cpu.advisor : null];
/** 舞台下面的两行：两边的小模型各在想什么（没接小模型时不显示） */
const thoughtsEl = document.createElement('div');
thoughtsEl.id = 'thoughts';
thoughtsEl.hidden = true;
document.querySelector('.stage')!.after(thoughtsEl);
let thoughtsShown = '';
function drawThoughts(): void {
  const lines = advisors().map((a, i) => (a ? `P${i + 1} ${tr('小模型', 'model')}：${thoughtText(a, state, i as 0 | 1)}` : ''));
  const text = lines.filter(Boolean).join('\n');
  if (text === thoughtsShown) return;
  thoughtsShown = text;
  thoughtsEl.hidden = !text;
  thoughtsEl.textContent = text;
}
/** 把观战设置用到这一局上：速率改主循环，攻击力增幅写进对局规则（重开、换对手都带着） */
function applyWatch(w: WatchSettings): void {
  simSpeed = w.speed / 100;
  waitForLlm = w.wait;
  watchSkills = w.skills;
  if (w.dmgPct === 100) delete state.rules;
  else state.rules = { dmgPct: w.dmgPct };
}
if (watchPanel) {
  applyWatch(watchPanel.settings);
  const open = document.createElement('button');
  open.textContent = tr('⚙ 观战设置', '⚙ Watch settings');
  open.addEventListener('click', toggleWatchPanel);
  document.querySelector('.topbar .not-training')?.after(open);
}
function toggleWatchPanel(): void {
  if (!watchPanel) return;
  if (watchPanel.isOpen) return watchPanel.close();
  closePause();
  watchPanel.open();
}

function toggleCpuPanel(): void {
  if (cpuPanel.isOpen) return cpuPanel.close();
  if (net) return showNotice(tr('联机中不能使用电脑对手', "Can't use a CPU opponent while online"));
  if (panel.isOpen) closePanel();
  netPanel.close();
  cpuPanel.open();
}

// ---------------------------------------------------------------- 联机

const netPanel = new NetPanel(document.getElementById('netpanel')!, {
  onConnect: connect,
  onDisconnect: () => net?.play.close(),
  onClose: () => netPanel.close(),
});

document.getElementById('open-net')!.addEventListener('click', toggleNetPanel);

function toggleNetPanel(): void {
  if (netPanel.isOpen) return netPanel.close();
  if (panel.isOpen) closePanel();
  cpuPanel.close();
  netPanel.open();
}

function connect(opts: NetConnectOptions): void {
  if (net) return;
  let transport: Transport;
  try {
    transport = opts.kind === 'relay' ? new WebSocketTransport(opts.url, opts.room) : new BroadcastTransport(opts.room);
  } catch {
    netPanel.setStatus(tr('地址无效', 'Invalid address'), false);
    return;
  }
  if (opts.lag.latencyMs || opts.lag.jitterMs || opts.lag.loss) transport = new LaggyTransport(transport, opts.lag);

  const entry: NetEntry = { play: null!, session: null, local: null };
  net = entry;
  netPanel.setStatus(tr('连接中…', 'Connecting…'), true);
  const events: NetplayEvents = {
    onStatus: (text) => netPanel.setStatus(text, true),
    onStart({ session, localPlayer, items, moves, stances: netStances, wins, bodies: netBodies, colors: netColors, prefs: netPrefs }) {
      entry.session = session;
      entry.local = localPlayer;
      state = session.state;
      viewsOf(items);
      setSound(items, netBodies);
      sound.reset();
      shownStances = netStances;
      shownVictories = wins;
      shownBodies = netBodies;
      shownColors = netColors;
      shownPrefs = netPrefs;
      renderMoveList(items, moves);
      castMatch(items, moves);
      fx = new Fx();
      ui.paused = false;
      netPanel.close();
      showNotice(tr(`联机开始，你是 P${localPlayer + 1}`, `Online match started, you are P${localPlayer + 1}`));
    },
    onEnd(reason) {
      const wasPlaying = !!entry.session;
      net = null;
      netPanel.setStatus(tr(`未连接（${reason}）`, `Not connected (${reason})`), false);
      if (wasPlaying) backToLocal(tr(`联机结束：${reason}`, `Online match ended: ${reason}`));
    },
  };
  const me = look(0);
  // 训练场里穿的 BOSS 装备不带到联机对局（管理员调试除外）
  entry.play = new Netplay(transport, loadoutItems(isAdmin() ? me.loadout : withoutBossGear(me.loadout)), opts.inputDelay, events, me.stance, quicks[0], me.victory, me.body, me.colors, opts.cap, curPrefs()[0]);
}

function backToLocal(msg: string): void {
  state = createGame(curBuilds());
  viewsOf(viewItems());
  syncShown();
  setSound(curItems(), shownBodies);
  sound.reset();
  renderMoveList(curItems());
  castMatch(curItems());
  fx = new Fx();
  showNotice(msg, 4000);
}

window.addEventListener('beforeunload', () => net?.play.close());

// ---------------------------------------------------------------- 热键与主循环

devices.onHotkey = (code) => {
  if (MODE !== 'training') {
    if (code === 'Escape') togglePause();
    else if (code === 'Digit9') toggleSound();
    return;
  }
  if (code === 'Escape') return;
  if (code === 'Digit1') {
    ui.debug = !ui.debug;
    return;
  }
  if (code === 'Digit7') return toggleNetPanel();
  if (code === 'Digit0' && !net) {
    state.training.fullMeter = !state.training.fullMeter;
    return showNotice(state.training.fullMeter ? tr('能量：一直满（练超必杀）', 'Meter: always full (Super practice)') : tr('能量：正常攒', 'Meter: normal'));
  }
  if (code === 'Digit8') return toggleCpuPanel();
  if (code === 'Digit9') return toggleSound();
  if (net) return showNotice(tr('联机中只能使用 1（判定框）和 7（联机面板）', 'Online: only 1 (Hitboxes) and 7 (Online panel) work'));
  switch (code) {
    case 'Digit2':
      devices.cycleDummy();
      break;
    case 'Digit3':
      ui.paused = !ui.paused;
      break;
    case 'Digit4':
      ui.stepOnce = true;
      break;
    case 'Digit5':
      resetMatch(state);
      fx = new Fx();
      break;
    case 'Digit6':
      if (panel.isOpen) {
        viewsOf(viewItems());
        syncShown();
        closePanel();
      } else {
        openPanel();
      }
      break;
  }
};

function tick(): void {
  if (net) {
    if (!net.session) return;
    // 联机：本机玩家用 P1 键位/第 1 个手柄
    for (const fe of net.session.tick(devices.read()[0])) {
      fx.ingest(fe.frame, fe.events);
      sound.ingest(fe.frame, fe.events, state);
      caster.react(fe.events, state.phase === 'fight');
    }
    fx.update(state);
    sound.observe(state);
    caster.tick(state.phase === 'fight');
    return;
  }
  if (cut && !cut.done) return cutTick();
  if (bossFight && !bossFight.ended && state.phase === 'matchEnd' && state.phaseFrame >= 40) bossMatchEnd();
  if (cut && !cut.done) return;
  if (MODE !== 'training' && matchOver()) return;
  if (waitForLlm && advisors().some((a) => a?.waiting)) return;
  state.training.p2AutoBlock = devices.dummy === 'block';
  let inputs = devices.read();
  // 电脑只读局面、只给按键，和人按键盘走同一条路
  if (devices.dummy === 'cpu') inputs[1] = cpu.decide(state, 1);
  if (MODE === 'watch') {
    inputs[0] = cpu0.decide(state, 0);
    // 观战者按的技能键盖在电脑这一帧的按键上
    if (watchSkills) inputs = spectator.apply(state, devices.readRaw(), inputs);
  }
  step(state, inputs);
  fx.step(state);
  sound.ingest(state.frame, state.events, state);
  sound.observe(state);
  caster.react(state.events, state.phase === 'fight');
  caster.tick(state.phase === 'fight');
}

function uiState(): UiState {
  const s = net?.session;
  const base: UiState = {
    debug: ui.debug,
    paused: MODE === 'training' && ui.paused && !panel.isOpen && !net,
    p1Label: MODE === 'watch' ? `P1 · ${oppLabel(opponents[0])}` : 'P1',
    p2Label:
      MODE === 'training'
        ? `P2 · ${devices.dummy === 'cpu' ? cpuLabel(cpuPanel.config) : DUMMY_LABELS[devices.dummy]}`
        : MODE === 'versus'
          ? 'P2'
          : `P2 · ${oppLabel(opponents[1])}`,
    notice: performance.now() < notice.until && !cut?.active ? notice.text : undefined,
    cinema: cut?.active ? cut.view(state) : undefined,
    spectator: MODE === 'watch' && watchSkills ? { sides: [spectator.view(state, 0), spectator.view(state, 1)], keys: SPECTATOR_KEY_LABELS } : undefined,
  };
  if (!s || net?.local == null) return base;
  const you = net.local;
  const st = s.stats;
  return {
    ...base,
    p1Label: you === 0 ? tr('P1 · 你', 'P1 · You') : tr('P1 · 对手', 'P1 · Opponent'),
    p2Label: you === 1 ? tr('P2 · 你', 'P2 · You') : tr('P2 · 对手', 'P2 · Opponent'),
    net: {
      lines: [
        tr(
          `联机 · ping ${Math.round(s.rtt)}ms · 输入延迟 ${s.inputDelay} 帧 · 帧 ${s.frame}（对方确认到 ${s.lastRemoteFrame}）`,
          `Online · ping ${Math.round(s.rtt)}ms · input delay ${s.inputDelay}f · frame ${s.frame} (peer confirmed ${s.lastRemoteFrame})`,
        ),
        tr(
          `回滚 ${st.rollbacks} 次 · 共重算 ${st.rolledFrames} 帧 · 单次最多 ${st.maxRollback} 帧 · 等待 ${st.stalls + st.syncWaits} 拍`,
          `Rollbacks ${st.rollbacks} · resimulated ${st.rolledFrames}f · max ${st.maxRollback}f · stalls ${st.stalls + st.syncWaits}`,
        ),
      ],
      warn: s.desync
        ? tr(`状态不同步！（帧 ${s.desync.frame}）请双方刷新页面并确认版本一致`, `Desync! (frame ${s.desync.frame}) Both players: reload and make sure you're on the same version`)
        : undefined,
    },
  };
}

/** 这一场的舞台：对战电脑 / 观战时对手配了舞台（data/kitStages.ts）就用它，否则照自己选的；联机按双方构成算 */
function currentStage(): string {
  if (net) return autoStage(state.builds);
  const opp = MODE === 'cpu' || MODE === 'watch' ? kitStage(pickedKit(1)) : undefined;
  if (opp && STAGES.some((st) => st.id === opp)) return opp;
  return stagePref === 'auto' ? autoStage(state.builds) : stagePref;
}

function draw(): void {
  // 两边配色一模一样（同一套装打镜像）时，2P 退回它那一侧默认的配色，不然分不清谁是谁
  renderer.setStage(currentStage());
  const mirror = !!shownColors[0] && shownColors[0] === shownColors[1];
  renderer.draw(state, fx, uiState(), [
    { ...stanceViews(0, shownStances[0]), stance: stanceById(shownStances[0]), victory: shownVictories[0], body: bodyById(shownBodies[0]).shape, palette: paletteFor(0, shownColors[0]) },
    { ...stanceViews(1, shownStances[1]), stance: stanceById(shownStances[1]), victory: shownVictories[1], body: bodyById(shownBodies[1]).shape, palette: paletteFor(1, mirror ? '' : shownColors[1]) },
  ]);
  if (cut?.active) cut.draw(canvas.getContext('2d')!, state, (x, y) => renderer.toScreen(x, y));
}

// ---------------------------------------------------------------- 暂停菜单与结算（训练场以外的模式）

const pauseEl = document.getElementById('pausemenu')!;
const resultEl = document.getElementById('result')!;
const STREAK_KEY = 'bf.streak';
/** 这一轮已经打赢了路线上的几个 BOSS（通关从 0 算；输了不清零）。胜场存在 STREAK_KEY（名字是老的，现在是这一轮的总胜场） */
const ROUTE_KEY = 'bf.routeBeat';

function menuBox(title: string, note: string, buttons: [string, () => void, boolean?][]): HTMLElement {
  const box = document.createElement('div');
  box.className = 'menu-box';
  box.innerHTML = `<h2>${title}</h2>${note ? `<p>${note}</p>` : ''}`;
  for (const [label, fn, primary] of buttons) {
    const b = document.createElement('button');
    b.textContent = label;
    if (primary) b.className = 'primary';
    b.addEventListener('click', fn);
    box.append(b);
  }
  return box;
}

const toMenu = () => (location.href = './index.html');

/**
 * 暂停菜单里的一键技能配置：每个槽放哪招。改了立刻对这一局生效（不用重开），并和配装面板里的设置存在一起。
 * 只在本地对局里有（联机时双方的构成开局就定了，不能中途改）
 */
function quickSection(players: readonly (0 | 1)[]): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'menu-quick';
  const render = (): void => {
    wrap.replaceChildren();
    for (const p of players) {
      const b = state.builds[p];
      const cands = quickCandidates(b);
      const head = document.createElement('div');
      head.className = 'menu-quick-head';
      head.textContent = tr(`${players.length > 1 ? `P${p + 1} ` : ''}一键技能 · ${b.quickSlots} 槽`, `${players.length > 1 ? `P${p + 1} ` : ''}Quick Skills · ${b.quickSlots} slot${b.quickSlots === 1 ? '' : 's'}`);
      wrap.append(head);
      if (!b.quickSlots || !cands.length) {
        const none = document.createElement('em');
        none.textContent = b.quickSlots ? tr('还没有解锁可以放进槽里的必杀技', 'No Special Moves unlocked for Quick Slots yet') : tr('没有一键技能槽', 'No Quick Slots');
        wrap.append(none);
        continue;
      }
      const name = (id: string) => moveOf(b, id)?.name ?? id;
      b.quick.forEach((cur, i) => {
        const want = quicks[p][i] ?? '';
        const row = document.createElement('label');
        const key = document.createElement('span');
        key.textContent = QUICK_KEYS[i];
        const sel = document.createElement('select');
        const opt = (value: string, text: string) => sel.add(new Option(text, value, false, want === value));
        opt('', tr(`自动${want === '' && cur ? `（${name(cur)}）` : ''}`, `Auto${want === '' && cur ? ` (${name(cur)})` : ''}`));
        opt('-', tr('— 空 —', '— Empty —'));
        for (const id of cands) opt(id, name(id));
        sel.addEventListener('change', () => {
          const q = quicks[p];
          for (let j = 0; j <= i; j++) q[j] ??= '';
          q[i] = sel.value;
          // 同一招只能放一个槽：别的槽手动选了同一招就改回自动
          q.forEach((v, j) => {
            if (j !== i && v === sel.value && v && v !== '-') q[j] = '';
          });
          b.quick = resolveQuick(b.quickSlots, cands, q);
          try {
            localStorage.setItem(QUICK_KEY, JSON.stringify(quicks));
            noteLocalChange();
          } catch {
            /* 存不了就算了，这一局照样生效 */
          }
          renderMoveList(curItems());
          render();
        });
        row.append(key, sel);
        wrap.append(row);
      });
    }
  };
  render();
  return wrap;
}

/** 把一键技能配置插到暂停菜单的按钮前面 */
function withQuick(box: HTMLElement, players: readonly (0 | 1)[]): HTMLElement {
  box.insertBefore(quickSection(players), box.querySelector('button'));
  return box;
}

function togglePause(): void {
  if (cut && !cut.done) return cut.skip(state);
  if (selecting || !resultEl.hidden) return;
  if (panel.isOpen) {
    viewsOf(viewItems());
    syncShown();
    closePanel();
    return;
  }
  if (netPanel.isOpen) return netPanel.close();
  if (watchPanel?.isOpen) return watchPanel.close();
  if (!pauseEl.hidden) return closePause();
  ui.paused = !net;
  const vsCpu = MODE === 'cpu' || MODE === 'watch';
  const buttons: [string, () => void, boolean?][] = [[tr('继续', 'Resume'), closePause, true]];
  if (tower) {
    buttons.push([tr(`认输（扣 1 颗心，剩 ${tower.run.hearts - 1}）`, `Forfeit (lose 1 heart, ${tower.run.hearts - 1} left)`), () => towerResult(false, true)]);
    pauseEl.replaceChildren(
      withQuick(
        menuBox(
          tr('暂停', 'Paused'),
          tr(
            `爬塔 · 第 ${tower.node.floor} 层　对手：${oppLabel(opponents[1])}<br>${'❤'.repeat(tower.run.hearts)}　中途离开也算认输`,
            `Tower · Floor ${tower.node.floor}　Opponent: ${oppLabel(opponents[1])}<br>${'❤'.repeat(tower.run.hearts)}　Leaving mid-fight counts as a forfeit`,
          ),
          buttons,
        ),
        [0],
      ),
    );
    pauseEl.hidden = false;
    return;
  }
  if (MODE === 'online') buttons.push([tr('联机面板', 'Online panel'), () => (closePause(), toggleNetPanel())]);
  else {
    buttons.push([tr('重开本局', 'Restart match'), () => newMatch(false)]);
    if (HAS_SELECT) buttons.push([tr('重新选人', 'Character select'), openSelect]);
    if (MODE !== 'watch') buttons.push([tr('配装', 'Loadout'), () => (closePause(), openPanel())]);
    if (vsCpu) buttons.push([tr('换个对手', 'New opponent'), () => newMatch(true)]);
    if (watchPanel) buttons.push([tr('观战设置（速率 / 攻击力 / 小模型）', 'Watch settings (speed / damage / model)'), toggleWatchPanel]);
  }
  buttons.push([tr('返回主菜单', 'Main menu'), toMenu]);
  const box = menuBox(
    tr('暂停', 'Paused'),
    MODE === 'cpu' ? tr(`对手：${oppLabel(opponents[1])}<br>${opponents[1].kit.blurb}`, `Opponent: ${oppLabel(opponents[1])}<br>${opponents[1].kit.blurb}`) : '',
    buttons,
  );
  // 管理员：给这个对手定舞台（全服生效）
  const oppKit = MODE === 'cpu' || MODE === 'watch' ? pickedKit(1) : null;
  if (oppKit && isAdmin()) box.append(kitStagePicker(oppKit));
  // 一键技能：对战电脑只配自己的，双人对战两边都能配；观战和联机不能改
  if (MODE === 'cpu') withQuick(box, [0]);
  else if (MODE === 'versus') withQuick(box, [0, 1]);
  pauseEl.replaceChildren(box);
  pauseEl.hidden = false;
}

/** 管理员用：这个对手的舞台下拉框，改了马上存到服务器、全服生效（「出厂」= 用 data/kits.ts 里写的） */
function kitStagePicker(kit: Kit): HTMLElement {
  const row = document.createElement('label');
  row.className = 'kit-stage-pick';
  row.style.cssText = 'display:flex;gap:8px;align-items:center;justify-content:center;margin:8px 0;font-size:13px;';
  const name = (id: string | undefined) => (id ? (STAGES.find((st) => st.id === id)?.name ?? id) : tr('跟随玩家设置', "Player's choice"));
  const sel = document.createElement('select');
  sel.append(
    new Option(tr(`出厂（${name(kit.stage)}）`, `Default (${name(kit.stage)})`), ''),
    ...STAGES.map((st) => new Option(st.name, st.id)),
  );
  sel.value = kitStageOverride(kit.id) ?? '';
  const status = document.createElement('span');
  sel.addEventListener('change', () => {
    sel.disabled = true;
    status.textContent = tr('保存中…', 'Saving…');
    putKitStage(kit.id, sel.value || null)
      .then(() => (status.textContent = tr('已保存（全服）', 'Saved (all players)')))
      .catch((e: unknown) => (status.textContent = tr(`保存失败：${(e as Error).message}`, `Save failed: ${(e as Error).message}`)))
      .finally(() => (sel.disabled = false));
  });
  row.append(tr(`🛠 ${kit.name} 的舞台`, `🛠 ${kit.name}'s stage`), sel, status);
  return row;
}

function closePause(): void {
  pauseEl.hidden = true;
  ui.paused = false;
}

/** 重开；换对手时重新抽种子和套装 */
function newMatch(newOpponents: boolean): void {
  cut = null;
  if (newOpponents) {
    // 对战电脑：这一轮胜场够了、路线上下一个 BOSS 还没打赢，下一个对手就换成它（乱入）
    const bossId = routeBoss();
    opponents = [rollSeat(0), bossId ? opponents[1] : rollSeat(1)];
    bossFight = bossId ? startBoss(bossId, true) : null;
  }
  if (bossFight) bossFight.ended = false;
  syncShown();
  cpu = advised(controllerOf(opponents[1].cfg));
  cpu0 = advised(controllerOf(opponents[0].cfg));
  const items = curItems();
  viewsOf(viewItems());
  setSound(items, shownBodies);
  sound.reset();
  resetMatch(state, curBuilds());
  fx = new Fx();
  renderMoveList(items);
  castMatch(items);
  pauseEl.hidden = true;
  resultEl.hidden = true;
  ui.paused = false;
  if (bossFight) {
    // 换上 BOSS 的那一场先乱入，再开场；重开只演开场
    const { story } = bossFight;
    // 选人界面里换上的路线 BOSS 也还没乱入过：照样先演乱入
    if (newOpponents || bossFight.fresh) playCut(story.challenge, () => playCut(story.intro));
    else playCut(story.intro);
    bossFight.fresh = false;
  } else if (MODE === 'cpu' && newOpponents) showNotice(tr(`新对手：${oppLabel(opponents[1])}`, `New opponent: ${oppLabel(opponents[1])}`));
}

// ---------------------------------------------------------------- BOSS 战的剧情演出（数据在 story/scenes.ts）

/** 这一场是 BOSS 战：它的剧情；route = 按路线打到的（打赢最后一个才算通关），ended = 比赛结束的演出已经开始 */
let bossFight: { story: BossStory; route: boolean; ended: boolean; portrait: HTMLCanvasElement; fresh?: boolean } | null = null;
/** 正在播的演出（播完、但画面还黑着 / 黑边还在时也留着） */
let cut: Director | null = null;
let cutThen: (() => void) | null = null;

function readNum(key: string): number {
  try {
    return Number(localStorage.getItem(key) ?? 0) || 0;
  } catch {
    return 0;
  }
}

function writeNum(key: string, n: number): void {
  try {
    localStorage.setItem(key, String(n));
  } catch {
    /* 存不了就算了 */
  }
}

/** 结算框里的一行：这一轮赢了几场，离下一个 BOSS 还差几场（够了 = 下一场就是它） */
function routeProgress(p: { wins: number; beaten: number }): string {
  const head = tr(`本轮胜场 ${p.wins}`, `Wins this run: ${p.wins}`);
  const next = winsToNextBoss(p);
  if (!next) return head;
  const name = BOSS_KITS.find((k) => k.id === next.kit)?.name ?? next.kit;
  return next.left > 0
    ? `${head}${tr(`　·　再赢 ${next.left} 场遇到 👑 ${name}`, `　·　${next.left} more ${next.left === 1 ? 'win' : 'wins'} to 👑 ${name}`)}`
    : `${head}${tr(`　·　下一场：👑 ${name}`, `　·　Next: 👑 ${name}`)}`;
}

/** 对战电脑：现在该打的路线 BOSS（胜场够了、还没打赢它） */
function routeBoss(): string | undefined {
  return MODE === 'cpu' ? arcadeBossAt(readNum(STREAK_KEY), readNum(ROUTE_KEY)) : undefined;
}

/** 把电脑对手换成这个 BOSS（性格照样随机，难度至少「困难」），备好乱入横幅用的立绘 */
function startBoss(id: string, route: boolean): typeof bossFight {
  const kit = BOSS_KITS.find((k) => k.id === id);
  if (!kit) return null;
  const o = newOpponent(undefined, kit);
  opponents[1] = { cfg: { ...o.cfg, difficulty: o.cfg.difficulty === 'master' ? 'master' : 'hard' }, kit };
  const story = storyOf(id) ?? { kit: id };
  const portrait = document.createElement('canvas');
  portrait.width = portrait.height = 440;
  if (story.portrait) {
    // 剧本指定了立绘图：加载好就画上去（铺满、上对齐）
    const img = new Image();
    img.onload = () => {
      const k = Math.max(440 / img.naturalWidth, 440 / img.naturalHeight);
      portrait.getContext('2d')?.drawImage(img, (440 - img.naturalWidth * k) / 2, 0, img.naturalWidth * k, img.naturalHeight * k);
    };
    img.src = story.portrait;
  } else {
    const l = kitLook(kit);
    void drawPortrait(portrait, { loadout: l.loadout, stance: l.stance, body: l.body, colors: l.colors, side: 1 });
  }
  return { story, route, ended: false, portrait };
}

/** 播一段演出，播完调 then；没有这一段就直接调 then */
function playCut(scene: Cutscene | undefined, then?: () => void): void {
  if (!scene?.length || !bossFight) {
    then?.();
    return;
  }
  cut = new Director(scene, {
    roles: { player: 0, boss: 1 },
    names: { player: tr('你', 'You'), boss: opponents[1].kit.name },
    portraits: { boss: bossFight.portrait },
    sfx: (id) => synth.play(id),
    stepSim: cutStepSim,
  });
  cutThen = then ?? null;
}

/** 演出期间对局照样往前走（人在呼吸、倒地的还躺着），只是开场不倒计时、结束不重开 */
function cutStepSim(): void {
  step(state, [0, 0]);
  if (state.phase === 'intro') state.phaseFrame = 0;
  if (state.phase === 'matchEnd') state.phaseFrame = Math.min(state.phaseFrame, MATCH_END_FRAMES - 2);
  fx.step(state);
  sound.ingest(state.frame, state.events, state);
  sound.observe(state);
}

function cutTick(): void {
  const c = cut!;
  c.tick(state);
  if (!c.done) return;
  if (!c.active) cut = null;
  const then = cutThen;
  cutThen = null;
  then?.();
}

/** BOSS 战比赛结束：BOSS 输了演「被打败」（路线上最后一个再接通关），赢了演它的胜利台词；之后照常出结算 */
function bossMatchEnd(): void {
  const b = bossFight!;
  b.ended = true;
  const won = state.fighters[0].roundWins > state.fighters[1].roundWins;
  const scene: Cutscene = won
    ? [...(b.story.defeat ?? []), ...(b.route && isFinalBoss(b.story.kit) ? (b.story.ending ?? DEFAULT_ENDING) : [])]
    : (b.story.victory ?? []);
  playCut(scene);
}

// 演出中：Enter / 点画面跳过（Esc 也行，走暂停键那条路）
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && cut && !cut.done) cut.skip(state);
});
canvas.addEventListener('pointerdown', () => {
  if (cut && !cut.done) cut.skip(state);
});

/** 结算框里对手的一句挑衅：名字 + 台词 */
function tauntEl(name: string, line: readonly [string, string]): HTMLElement {
  const el = document.createElement('div');
  el.className = 'result-taunt';
  el.style.cssText = 'margin:2px 0 8px;padding:8px 12px;border-radius:10px;background:#fffdf6;color:#141414;font-size:16px;font-weight:bold;text-align:left;position:relative;';
  const who = document.createElement('span');
  who.textContent = name;
  who.style.cssText = 'display:block;color:#b3261e;font-size:12px;margin-bottom:2px;';
  el.append(who, tr(`「${line[0]}」`, `"${line[1]}"`));
  return el;
}

/** 爬塔：记下这一场的结果，显示结算（赢了回地图领奖，输了可以再打一次） */
function towerResult(won: boolean, forfeit: boolean): void {
  if (!tower) return;
  const { save, run, map, node } = tower;
  finishFight(run, map, won);
  if (run.result === 'won') save.best.clears++;
  saveTower(save);
  pauseEl.hidden = true;
  ui.paused = true;
  const hearts = `${'❤'.repeat(run.hearts)}${'♡'.repeat(Math.max(0, MAX_HEARTS - run.hearts))}`;
  const buttons: [string, () => void, boolean?][] = [];
  let title: string;
  let note: string;
  if (won) {
    title = node.kind === 'boss' ? tr('登顶！', 'Summit!') : tr('胜利！', 'Victory!');
    note = node.kind === 'boss' ? tr(`你打到了第 ${node.floor} 层塔顶`, `You reached the top: Floor ${node.floor}`) : tr(`第 ${node.floor} 层通过　${hearts}`, `Floor ${node.floor} cleared　${hearts}`);
    buttons.push([node.kind === 'boss' || node.kind === 'lord' ? tr('挑选极品', 'Pick a rare') : tr('领取奖励', 'Claim reward'), toTower, true]);
  } else {
    title = forfeit ? tr('认输', 'Forfeit') : tr('败北', 'Defeat');
    note = run.result === 'lost' ? tr(`心用完了，这一局止步第 ${node.floor} 层`, `Out of hearts. This run ends on Floor ${node.floor}`) : tr(`扣 1 颗心　${hearts}`, `Lost 1 heart　${hearts}`);
    if (run.result !== 'lost') {
      buttons.push([
        tr('再打一次', 'Try again'),
        () => {
          run.fighting = node.id;
          saveTower(save);
          newMatch(false);
        },
        true,
      ]);
      buttons.push([tr('回地图换装备', 'Back to map (change Gear)'), toTower]);
    } else buttons.push([tr('查看结算', 'See results'), toTower, true]);
  }
  resultEl.replaceChildren(menuBox(title, note, buttons));
  resultEl.hidden = false;
}

/** 比赛结束：停在结算画面（观战模式自动换下一场） */
function matchOver(): boolean {
  if (state.phase !== 'matchEnd' || state.phaseFrame < 150) return false;
  if (!resultEl.hidden) return true;
  if (MODE === 'watch') {
    newMatch(true);
    return true;
  }
  const w = state.fighters[0].roundWins > state.fighters[1].roundWins ? 0 : 1;
  if (tower) {
    towerResult(w === 0, false);
    return true;
  }
  let title = tr(`P${w + 1} 获胜`, `P${w + 1} Wins`);
  let note = `${state.fighters[0].roundWins} : ${state.fighters[1].roundWins}`;
  // 按路线打赢了最后一个 BOSS：通关，胜场从头算（再来一轮又会遇到 BOSS）
  const cleared = MODE === 'cpu' && w === 0 && !!bossFight?.route && isFinalBoss(bossFight.story.kit);
  if (MODE === 'cpu') {
    // 这一轮的胜场：输了不清零（再打就是了），只有通关才从头算；打赢路线上该打的那个 BOSS，进度往前一个
    const r = routeAfterMatch({ wins: readNum(STREAK_KEY), beaten: readNum(ROUTE_KEY) }, w === 0, bossFight?.route ? bossFight.story.kit : undefined);
    writeNum(STREAK_KEY, r.wins);
    writeNum(ROUTE_KEY, r.beaten);
    title = cleared ? tr('通关！', 'All Clear!') : w === 0 ? tr('胜利！', 'Victory!') : tr('败北', 'Defeat');
    note += tr(`　对手：${oppLabel(opponents[1])}`, `　Opponent: ${oppLabel(opponents[1])}`);
    if (!cleared) note += `<br>${routeProgress(r)}`;
  }
  const buttons: [string, () => void, boolean?][] = [];
  if (cleared) buttons.push([tr('再来一轮', 'New run'), () => newMatch(true), true]);
  else if (MODE === 'cpu') buttons.push([tr('下一个对手', 'Next opponent'), () => newMatch(true), w === 0], [tr('再战一次', 'Rematch'), () => newMatch(false), w !== 0]);
  else buttons.push([tr('再来一局', 'Rematch'), () => newMatch(false), true]);
  if (HAS_SELECT) buttons.push([tr('重新选人', 'Character select'), openSelect]);
  buttons.push([tr('配装', 'Loadout'), () => (newMatch(false), openPanel())], [tr('返回主菜单', 'Main menu'), toMenu]);
  const box = menuBox(title, note, buttons);
  // 对战电脑输了：对手挑衅一句（story/scenes.ts 的 TAUNTS，没指定的人物从默认的几句里抽）
  if (MODE === 'cpu' && w === 1) box.querySelector('p')?.after(tauntEl(opponents[1].kit.name, tauntOf(opponents[1].kit.id, Math.random())));
  // 赢的那一方带了立绘：放在结算框上面。BOSS 赢了、自己没有立绘：用乱入横幅那张头像
  const art = itemsArt(viewItems()[w]) ?? (w === 1 && bossFight ? bossFight.portrait.toDataURL() : undefined);
  if (art) {
    const img = document.createElement('img');
    img.className = 'result-art';
    img.src = art;
    img.alt = '';
    box.prepend(img);
  }
  resultEl.replaceChildren(box);
  resultEl.hidden = false;
  return true;
}

// ---------------------------------------------------------------- 选人

/** 这些模式开打前先选人（训练场用配装面板，观战和爬塔的角色是定好的） */
const HAS_SELECT = MODE === 'versus' || MODE === 'cpu' || MODE === 'online';
let selecting: CharSelect | null = null;

function openSelect(): void {
  if (net || selecting) return;
  pauseEl.hidden = true;
  resultEl.hidden = true;
  ui.paused = true;
  const seats: [SelectSeat, SelectSeat] = MODE === 'versus' ? ['human', 'human'] : MODE === 'cpu' ? ['human', 'cpu'] : ['human', 'none'];
  // 该打路线 BOSS 了（例如打到第 4 胜后刷新了页面、或者回到选人）：电脑那一边直接是它，开打前照样乱入
  const due = routeBoss();
  if (due && opponents[1].kit.id !== due) {
    bossFight = startBoss(due, true);
    if (bossFight) bossFight.fresh = true;
  }
  selecting = new CharSelect(document.getElementById('charselect')!, {
    seats,
    mine: [savedLook(0), savedLook(1)],
    cpuKit: MODE === 'cpu' ? opponents[1].kit : undefined,
    onReroll: () => {
      opponents[1] = dealOpponent();
      bossFight = null;
      return opponents[1].kit;
    },
    // BOSS：性格照样随机，难度至少「困难」；有剧情的照样演开场和被打败（不算通关）
    onBoss: (kit) => {
      bossFight = startBoss(kit.id, false);
      return kit;
    },
    onDone: (p) => {
      selecting = null;
      picks = p;
      if (!opponents[1].kit.boss) bossFight = null;
      newMatch(false);
      if (MODE === 'online') {
        ui.paused = true;
        toggleNetPanel();
      }
      if (MODE === 'cpu') showNotice(tr(`对手：${oppLabel(opponents[1])}`, `Opponent: ${oppLabel(opponents[1])}`), 4000);
    },
    onBack: toMenu,
  });
}

if (HAS_SELECT) openSelect();
if (tower) showNotice(tr(`第 ${tower.node.floor} 层 · ${oppLabel(opponents[1])}`, `Floor ${tower.node.floor} · ${oppLabel(opponents[1])}`), 4000);

// 固定 60Hz 逻辑步进，渲染跟随显示器刷新
const DT = 1000 / 60;
let acc = 0;
let last = performance.now();

function loop(now: number): void {
  acc += Math.min(now - last, 250) * simSpeed;
  last = now;
  while (acc >= DT) {
    acc -= DT;
    if (!ui.paused || net) tick();
    else if (ui.stepOnce) {
      tick();
      ui.stepOnce = false;
    }
  }
  draw();
  // 观战者的按键每个画面帧都记（放慢速率时模拟帧隔得久，只在模拟帧读会漏掉短按）
  if (MODE === 'watch' && watchSkills && !ui.paused) spectator.note(devices.readRaw());
  if (MODE === 'watch') drawThoughts();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// 便于在控制台调试：game.state / game.hash() / game.advance(n) 手动推进 n 帧 / game.net
Object.assign(window, {
  game: {
    get state() {
      return state;
    },
    get net() {
      return net;
    },
    ui,
    spectator,
    devices,
    hash: () => hashState(state),
    advance(n: number) {
      for (let i = 0; i < n; i++) tick();
      draw();
    },
  },
});
