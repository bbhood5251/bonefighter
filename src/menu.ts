import { createController, type Controller } from './ai/controller';
import { DIFFICULTIES, DIFFICULTY_NAMES, randomSeed, type Difficulty } from './ai/personality';
import { Rng } from './ai/rng';
import { KITS, type Kit } from './data/kits';
import { buildEquipViews, loadoutBuild, loadoutItems } from './equipment/registry';
import { createGame, resetMatch, step } from './logic/sim';
import { Fx } from './render/fx';
import { Renderer, type FighterLook } from './render/renderer';
import { DEFAULT_STANCE, STANCES, stanceById } from './render/stances';
import { paletteFor } from './render/colors';
import { STAGES } from './render/stage';
import { VICTORIES } from './render/victory';
import { BODIES, bodyById } from './data/bodies';
import { loadCpuConfig } from './ui/cpuPanel';
import { mountAccountBar, openImportDialog } from './account/ui';
import { loadTower } from './tower/store';
import { currentFloor } from './tower/run';
import { tr } from './i18n/lang';

// 主菜单：左边选模式，背景是两个随机电脑对手的实况对打（不出声）。

// ---------------------------------------------------------------- 账户与分享链接

mountAccountBar(document.getElementById('account')!);
{
  // 爬塔：有进行中的一局就显示在第几层
  const t = loadTower();
  const el = document.getElementById('tower-rec')!;
  if (t.run && !t.run.result) el.textContent = tr(`进行中 · 第 ${currentFloor(t.run)} 层`, `In progress · Floor ${currentFloor(t.run)}`);
  else if (t.best.floor) el.textContent = tr(
      `最高 ${t.best.floor} 层${t.best.clears ? ` · 登顶 ${t.best.clears} 次` : ''}`,
      `Best: Floor ${t.best.floor}${t.best.clears ? ` · Summit ×${t.best.clears}` : ''}`,
    );
}
{
  // 分享链接 index.html?share=CODE：直接弹出导入框，然后把参数从地址栏去掉
  const url = new URL(location.href);
  const code = url.searchParams.get('share');
  if (code) {
    url.searchParams.delete('share');
    history.replaceState(null, '', url);
    openImportDialog(code);
  }
}

// ---------------------------------------------------------------- 选难度

const DIFF_KEY = 'bf.menuDifficulty';
let difficulty: Difficulty = loadCpuConfig().difficulty;
try {
  const v = localStorage.getItem(DIFF_KEY) as Difficulty;
  if (DIFFICULTIES.includes(v)) difficulty = v;
} catch {
  /* 用默认值 */
}

const diffs = document.getElementById('diffs')!;
for (const d of DIFFICULTIES) {
  const b = document.createElement('button');
  b.textContent = DIFFICULTY_NAMES[d];
  b.title = tr(`以「${DIFFICULTY_NAMES[d]}」难度开始`, `Start on ${DIFFICULTY_NAMES[d]}`);
  if (d === difficulty) b.className = 'on';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    try {
      localStorage.setItem(DIFF_KEY, d);
    } catch {
      /* 存不了就算了 */
    }
    location.href = `./play.html?mode=cpu&difficulty=${d}`;
  });
  diffs.append(b);
}

const hero = document.querySelector<HTMLElement>('.mode.hero')!;
const go = () => (location.href = `./play.html?mode=cpu&difficulty=${difficulty}`);
hero.addEventListener('click', go);
hero.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') go();
});

try {
  const streak = Number(localStorage.getItem('bf.streak') ?? 0);
  if (streak > 1) document.getElementById('streak')!.textContent = tr(`连胜 ${streak}`, `Win streak ${streak}`);
} catch {
  /* 没有记录 */
}

// ---------------------------------------------------------------- 背景实况

const canvas = document.getElementById('bg') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
// 主菜单背景的实况：每次打开随机一个舞台
renderer.setStage(STAGES[Math.floor(Math.random() * STAGES.length)].id);
let fx = new Fx();

interface Side {
  kit: Kit;
  cpu: Controller;
  stance: string;
  victory: string;
  body: string;
}

function side(): Side {
  const seed = randomSeed();
  const rng = new Rng(seed);
  return {
    kit: KITS[rng.int(0, KITS.length - 1)],
    cpu: createController('cpu', { seed, difficulty: 'hard' }),
    stance: STANCES[rng.int(0, STANCES.length - 1)]?.id ?? DEFAULT_STANCE,
    victory: VICTORIES[rng.int(0, VICTORIES.length - 1)].id,
    body: BODIES[rng.int(0, BODIES.length - 1)].id,
  };
}

let sides: [Side, Side] = [side(), side()];
const state = createGame([loadoutBuild(sides[0].kit.loadout, undefined, sides[0].stance, sides[0].body), loadoutBuild(sides[1].kit.loadout, undefined, sides[1].stance, sides[1].body)]);
let looks = makeLooks();

function makeLooks(): [FighterLook, FighterLook] {
  const look = (sd: Side): FighterLook => ({ ...buildEquipViews(loadoutItems(sd.kit.loadout)), stance: stanceById(sd.stance), victory: sd.victory, body: bodyById(sd.body).shape, palette: paletteFor(sides.indexOf(sd), sd.kit.colors) });
  return [look(sides[0]), look(sides[1])];
}

function caption(): void {
  document.getElementById('now')!.textContent = tr(`正在对打：${sides[0].kit.name} vs ${sides[1].kit.name}`, `Now fighting: ${sides[0].kit.name} vs ${sides[1].kit.name}`);
}
caption();

function nextMatch(): void {
  sides = [side(), side()];
  resetMatch(state, [loadoutBuild(sides[0].kit.loadout, undefined, sides[0].stance, sides[0].body), loadoutBuild(sides[1].kit.loadout, undefined, sides[1].stance, sides[1].body)]);
  looks = makeLooks();
  fx = new Fx();
  caption();
}

const DT = 1000 / 60;
let acc = 0;
let last = performance.now();
function loop(now: number): void {
  acc += Math.min(now - last, 250);
  last = now;
  while (acc >= DT) {
    acc -= DT;
    step(state, [sides[0].cpu.decide(state, 0), sides[1].cpu.decide(state, 1)]);
    fx.step(state);
    if (state.phase === 'matchEnd' && state.phaseFrame >= 150) nextMatch();
  }
  renderer.draw(state, fx, { debug: false, paused: false, p1Label: sides[0].kit.name, p2Label: sides[1].kit.name }, looks);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
