import { DIFFICULTIES, DIFFICULTY_NAMES, type Difficulty } from './ai/personality';
import { buildEquipViews, loadLoadouts, loadoutBuild, loadoutItems, loadoutSkills, saveCustomItem, saveLoadouts } from './equipment/registry';
import { loadPrefs, savePrefs } from './equipment/skillPrefs';
import { SKILL_RULES } from './data/skills';
import { editRulePatch } from './data/builtinOverrides';
import { isAdmin } from './account/admin';
import { putOverride } from './account/builtinSync';
import { PHOTO_FACE_ID, photoFaceItem } from './ui/facePhoto';
import { createGame } from './logic/sim';
import { powerScore } from './logic/power';
import { poseFighter } from './render/fighterPose';
import { drawFighter } from './render/fighterView';
import { installFighter3d } from './render/rig3d';
import { RIM_REST } from './render/light';
import { MENU_IDLES, menuIdleAt, nextMenuIdle } from './render/menuIdle';
import { DEFAULT_STANCE, stanceById } from './render/stances';
import { loadColors, paletteFor, saveColors } from './render/colors';
import { loadVictories, saveVictories } from './render/victory';
import { CLIPS } from './render/animations';
import { bodyById, loadBodies, saveBodies } from './data/bodies';
import type { Mood } from './equipment/types';
import { mountLookPanel, type LookState } from './ui/lookPanel';
import { BG_FILL, createPoseMode, jointPoints } from './ui/poseMode';
import { loadCpuConfig } from './ui/cpuPanel';
import { mountAccountBar, openImportDialog } from './account/ui';
import { dataKey, noteLocalChange } from './account/session';
import { loadTower } from './tower/store';
import { currentFloor } from './tower/run';
import { tr } from './i18n/lang';
import { voiceFor } from './audio/voice';

// 主菜单：左边选模式，右边是 P1 现在这身配装的角色在待机（render/menuIdle.ts），不显示对战画面。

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

// ---------------------------------------------------------------- 角色展示

// 3D 人物画法：只登记一个占位，遇到整套都有模型的角色才去下载（render/rig3d）
installFighter3d();
const canvas = document.getElementById('bg') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

/** 站着的角色大约多高（游戏里的像素，头顶到脚底），用来算放多大 */
const BODY_H = 165;

function loadStance(): string {
  try {
    const v = JSON.parse(localStorage.getItem(dataKey('bf.stances')) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return String(v[0]);
  } catch {
    /* 用默认值 */
  }
  return DEFAULT_STANCE;
}

/** P1 现在保存的外观：配色（带自定义的脸）、站姿、胜利动作、体型 */
function loadLook(): LookState {
  return {
    colors: loadColors(dataKey('bf.colors'))[0],
    stance: loadStance(),
    victory: loadVictories(dataKey('bf.victory'))[0],
    body: loadBodies(dataKey('bf.bodies'))[0],
    prefs: loadPrefs()[0],
  };
}

/** 存回去（只动 P1 那一份，P2 的原样留着），并通知账户同步 */
function saveLook(s: LookState): void {
  saveColors([s.colors, loadColors(dataKey('bf.colors'))[1]], dataKey('bf.colors'));
  saveVictories([s.victory, loadVictories(dataKey('bf.victory'))[1]], dataKey('bf.victory'));
  saveBodies([s.body, loadBodies(dataKey('bf.bodies'))[1]], dataKey('bf.bodies'));
  savePrefs([s.prefs, loadPrefs()[1]]);
  try {
    const key = dataKey('bf.stances');
    const old = JSON.parse(localStorage.getItem(key) ?? 'null');
    localStorage.setItem(key, JSON.stringify([s.stance, Array.isArray(old) && old.length === 2 ? String(old[1]) : DEFAULT_STANCE]));
  } catch {
    /* 存不了就算了 */
  }
  noteLocalChange();
}

let look = loadLook();
/** 换上图片脸之前戴的「脸」外观（只记在这台设备上） */
const PREV_FACE_KEY = 'bf.facePrev';
/** 面板里勾了「预览时先摘掉脸外观和头上的装备」 */
let bare = false;

/** P1 现在保存的那一身：装备 + 上面的外观 */
function loadShow() {
  const loadout = loadLoadouts()[0];
  const stanceId = look.stance;
  const bodyId = look.body;
  const all = loadoutItems(loadout);
  // 盖住代码头的那件：「脸」外观，或者带头的「躯体」外观
  const cover = all.find((it) => it.parts.some((p) => p.slot === 'head' && p.layer === 'body'));
  const items = bare ? all.filter((it) => it !== cover && it.slot !== 'face' && it.slot !== 'hair' && it.slot !== 'head') : all;
  const build = loadoutBuild(loadout, undefined, stanceId, bodyId, look.prefs);
  return {
    build,
    stance: stanceById(stanceId),
    body: bodyById(bodyId).shape,
    equip: buildEquipViews(items, stanceId).equip,
    palette: paletteFor(0, look.colors),
    // 面朝左，对着菜单
    fighter: { ...createGame().fighters[0], x: 0, facing: -1 as const },
    power: powerScore(build),
    cover: cover ? { name: cover.name, face: cover.slot === 'face' } : null,
  };
}

let show = loadShow();
// 在别的标签页改了配装、或者从对战页退回来：换成新的
const reload = () => {
  look = loadLook();
  show = loadShow();
  shownIdle = '-';
  panel.set(look);
};
window.addEventListener('storage', reload);
window.addEventListener('pageshow', reload);

let W = 0;
let H = 0;
let dpr = 1;
function resize(): void {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
}
resize();
window.addEventListener('resize', resize);

function hexA(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(255,255,255,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

let tick = 0;
let shownIdle = '-';
/** 面板里选的表情预览 */
let mood: Mood | undefined;
/** 面板里点了「看一遍」：先播这个片段（胜利动作播完多停一会儿），播完回到待机 */
let preview: { clip: string; at: number; win: boolean } | null = null;
/** 面板里的「角度」：预览时多转多少度 */
let turn = 0;
/** 面板开着 */
let editing = false;

// ---------------------------------------------------------------- 自定义角色面板

const panelEl = document.getElementById('look')!;
/** 摆姿势模式（临时工具，给技能关键帧截图用）：画面每帧都重画，改了不用另外通知 */
const poseMode = createPoseMode(() => {});
const panel = mountLookPanel(panelEl, look, {
  pose: {
    el: poseMode.el,
    onPose(on) {
      if (on) poseMode.open(show.stance);
      else poseMode.close();
    },
  },
  onChange(next) {
    look = next;
    saveLook(look);
    show = loadShow();
    shownIdle = '-';
  },
  onMood(m) {
    mood = m;
  },
  onPlay(clip, win) {
    if (CLIPS[clip]) preview = { clip, at: 0, win };
  },
  onClose: () => openPanel(false),
  onTurn(deg) {
    turn = deg;
  },
  covered: () => show.cover,
  onPhoto(r) {
    // 存成一件「脸」外观装备，穿到 P1 身上
    const item = photoFaceItem(r.image, r.size, r.top);
    saveCustomItem(item);
    const l = loadLoadouts();
    // 原来戴着别的「脸」外观：记下来，摘掉图片脸时换回去
    try {
      if (l[0].face && l[0].face !== item.id) localStorage.setItem(PREV_FACE_KEY, l[0].face);
    } catch {
      /* 记不了就算了 */
    }
    saveLoadouts([{ ...l[0], face: item.id }, l[1]]);
    noteLocalChange();
    show = loadShow();
  },
  onPhotoClear() {
    const l = loadLoadouts();
    const { face: worn, ...rest } = l[0];
    let prev: string | null = null;
    try {
      prev = worn === PHOTO_FACE_ID ? localStorage.getItem(PREV_FACE_KEY) : null;
      localStorage.removeItem(PREV_FACE_KEY);
    } catch {
      /* 没记就直接摘掉 */
    }
    saveLoadouts([prev ? { ...rest, face: prev } : rest, l[1]]);
    noteLocalChange();
    show = loadShow();
  },
  loadout: () => loadLoadouts()[0],
  voice: () => voiceFor(look.body, loadoutItems(loadLoadouts()[0])),
  skills: () => loadoutSkills(loadLoadouts()[0], look.stance, look.body, look.prefs).report,
  // 管理员：全服停用 / 恢复一条内置技能（和技能编辑器「内置技能规则」里的停用是同一个开关）
  ...(isAdmin()
    ? {
        admin: {
          disabled: () => SKILL_RULES.filter((r) => r.disabled).map((r) => ({ id: r.id, name: r.name })),
          can: (id: string) => SKILL_RULES.some((r) => r.id === id),
          async set(id: string, off: boolean) {
            const r = SKILL_RULES.find((x) => x.id === id);
            if (!r) return;
            await putOverride('rule', id, editRulePatch(id, { name: r.name, notation: r.notation ?? '', desc: r.desc, requires: r.requires, unbreakable: !!r.unbreakable, disabled: off }));
            show = loadShow();
          },
        },
      }
    : {}),
  onGear(slot, id) {
    const l = loadLoadouts();
    const next = { ...l[0] };
    if (id) next[slot] = id;
    else delete next[slot];
    saveLoadouts([next, l[1]]);
    noteLocalChange();
    show = loadShow();
    shownIdle = '-';
  },
  onLoadout(next) {
    saveLoadouts([next, loadLoadouts()[1]]);
    noteLocalChange();
    show = loadShow();
    shownIdle = '-';
  },
  onBare(on) {
    bare = on;
    show = loadShow();
  },
});
function openPanel(on: boolean): void {
  if (!on) panel.closed();
  editing = on;
  document.body.classList.toggle('looking', on);
  if (!on) {
    turn = 0;
    bare = false;
    show = loadShow();
    mood = undefined;
    preview = null;
    panel.set(look);
  }
}
{
  const btn = document.getElementById('look-open')!;
  btn.addEventListener('click', () => openPanel(true));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') openPanel(true);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editing) {
      // 摆姿势时先退出摆姿势
      if (poseMode.active) panel.pose(false);
      else openPanel(false);
    }
  });
}

function caption(name: string): void {
  if (name === shownIdle) return;
  shownIdle = name;
  const base = tr(`当前配装 · ${show.stance.name} · 战力 ${show.power}`, `Current loadout · ${show.stance.name} · Power ${show.power}`);
  document.getElementById('now')!.textContent = name ? `${base} · ${name}` : base;
}

/** 摆姿势时画布到骨盆坐标系（投影后）的换算，拖关节用 */
let poseXf: { cx: number; ground: number; s: number; px: number; py: number } | null = null;

/** 摆姿势：角色定住、朝右、放大放在面板右边空出来的地方，可以换纯色背景、不画装备，画上能拖的关节点 */
function drawPose(): void {
  const { body, equip, palette } = show;
  const v = poseMode.view();
  const half = W < 760;
  const pw = half ? 0 : Math.min(440, W);
  const cx = pw + (W - pw) * 0.5;
  const ground = half ? H * 0.44 : H * 0.9;
  const size = body.scale;
  const k = Math.min((H * (half ? 0.36 : 0.74)) / BODY_H, ((W - pw) * 0.8) / BODY_H);
  const s = k * size;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (poseMode.bg === 'scene') {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#171322');
    bg.addColorStop(1, '#08080d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const gy = ground - BODY_H * k * 0.55;
    const glow = ctx.createRadialGradient(cx, gy, 10, cx, gy, H * 0.62);
    glow.addColorStop(0, hexA(palette.neon, 0.26));
    glow.addColorStop(1, hexA(palette.neon, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = hexA(palette.neon, 0.5);
    ctx.fillRect(0, ground - 1, W, 1.5);
  } else {
    ctx.fillStyle = BG_FILL[poseMode.bg];
    ctx.fillRect(0, 0, W, H);
  }
  ctx.save();
  ctx.translate(cx, ground);
  ctx.scale(s, s);
  ctx.translate(v.px, -v.py);
  drawFighter(ctx, v.sk, palette, poseMode.gear ? equip : null, { yaw: v.yaw, body, rim: RIM_REST, tick: 0, wind: [-0.22, 0] });
  if (poseMode.joints) {
    for (const p of jointPoints(v.sk, v.yaw)) {
      const on = p.bone === poseMode.selected;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (on ? 7 : 5.5) / s, 0, Math.PI * 2);
      // 选中的橙色，近侧黄色，远侧蓝色
      ctx.fillStyle = on ? 'rgba(255,110,50,0.95)' : p.bone.endsWith('_L') ? 'rgba(110,170,255,0.9)' : 'rgba(255,215,100,0.9)';
      ctx.fill();
      ctx.lineWidth = 2 / s;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.stroke();
    }
  }
  ctx.restore();
  poseXf = { cx, ground, s, px: v.px, py: v.py };
}

/** 屏幕坐标 → 摆姿势画面里投影后的骨盆坐标系 */
function posePoint(e: PointerEvent): { x: number; y: number } | null {
  if (!poseXf) return null;
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left - poseXf.cx) / poseXf.s - poseXf.px, y: (e.clientY - r.top - poseXf.ground) / poseXf.s + poseXf.py };
}
canvas.addEventListener('pointerdown', (e) => {
  if (!(editing && poseMode.active)) return;
  const p = posePoint(e);
  if (p && poseMode.pointer('down', p.x, p.y, 14 / poseXf!.s)) canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!(editing && poseMode.active)) return;
  const p = posePoint(e);
  if (p) poseMode.pointer('move', p.x, p.y, 0);
});
const poseUp = (): void => void poseMode.pointer('up', 0, 0, 0);
canvas.addEventListener('pointerup', poseUp);
canvas.addEventListener('pointercancel', poseUp);

function draw(): void {
  if (editing && poseMode.active) {
    canvas.style.cursor = 'crosshair';
    canvas.style.touchAction = 'none';
    drawPose();
    return;
  }
  canvas.style.cursor = '';
  canvas.style.touchAction = '';
  poseXf = null;
  const { stance, build, body, equip, palette, fighter } = show;
  const idle = menuIdleAt(tick, stance);
  const a = preview ? { clip: preview.clip, frame: Math.min(preview.at, CLIPS[preview.clip].length), idle: null } : idle;
  caption(preview ? '' : (idle.idle?.name ?? ''));
  const { sk, pose, px, py, yaw } = poseFighter(fighter, build, stance, { clip: a.clip, frame: a.frame });

  // 窄屏（菜单占满）时角色站中间，否则站在右边空出来的地方
  const cx = W < 760 ? W * 0.5 : Math.max(W * 0.68, Math.min(W - 220, 560 + (W - 560) * 0.5));
  // 手机上开着面板：面板占下半屏，角色挪到上半屏
  const half = editing && W < 760;
  const ground = half ? H * 0.44 : H * 0.87;
  const size = body.scale;
  const k = Math.min((H * (half ? 0.36 : 0.64)) / BODY_H, (W * 0.9) / BODY_H);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // 背景：深色底，角色身后一团这身配色的霓虹光，脚下一圈地面的光
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#171322');
  bg.addColorStop(1, '#08080d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const pulse = 0.5 + 0.5 * Math.sin(tick / 70);
  const gy = ground - BODY_H * k * 0.55;
  const glow = ctx.createRadialGradient(cx, gy, 10, cx, gy, H * 0.62);
  glow.addColorStop(0, hexA(palette.neon, 0.26 + 0.06 * pulse));
  glow.addColorStop(0.5, hexA(palette.neon, 0.08));
  glow.addColorStop(1, hexA(palette.neon, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // 地面：一条亮线 + 往下淡出的反光
  const floor = ctx.createLinearGradient(0, ground, 0, H);
  floor.addColorStop(0, hexA(palette.neon, 0.16));
  floor.addColorStop(0.25, 'rgba(20,18,30,0.9)');
  floor.addColorStop(1, '#07070b');
  ctx.fillStyle = floor;
  ctx.fillRect(0, ground, W, H - ground);
  ctx.fillStyle = hexA(palette.neon, 0.5);
  ctx.fillRect(0, ground - 1, W, 1.5);
  // 脚下的影子：跳起来时变小变淡
  const lift = Math.max(0, -(pose.rootY ?? 0));
  ctx.save();
  ctx.translate(cx, ground + 5 * k * 0.3);
  ctx.scale(1, 0.2);
  ctx.fillStyle = `rgba(0,0,0,${0.55 - lift * 0.02})`;
  ctx.beginPath();
  ctx.arc(0, 0, (58 - lift * 1.2) * k * size, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, ground);
  ctx.scale(fighter.facing * k * size, k * size);
  ctx.translate(px, -py);
  // 一点微风，披风、头巾这些软的部件会飘
  const wind: [number, number] = [-0.22 - 0.1 * Math.sin(tick / 47), 0.05 * Math.sin(tick / 31)];
  drawFighter(ctx, sk, palette, equip, { yaw: yaw + turn, body, rim: RIM_REST + 0.15 * pulse, tick, wind, mood: mood ?? (preview?.win ? 'win' : undefined) });
  ctx.restore();
}

// 点一下角色（右边空着的地方）：直接看下一段小动作
canvas.addEventListener('click', () => {
  if (editing && poseMode.active) return;
  if (preview) preview = null;
  else if (!menuIdleAt(tick, show.stance).idle) tick = nextMenuIdle(tick, show.stance);
});
canvas.title = tr(`点一下看下一段待机动作（${MENU_IDLES.map((m) => m.name).join(' / ')}）`, `Click for the next idle animation (${MENU_IDLES.map((m) => m.name).join(' / ')})`);

const DT = 1000 / 60;
let acc = 0;
let last = performance.now();
function loop(now: number): void {
  acc += Math.min(now - last, 250);
  last = now;
  while (acc >= DT) {
    acc -= DT;
    tick++;
    if (preview) {
      preview.at++;
      // 胜利动作播完停住一秒多再回去；待机小动作播完就回去。回去时从呼吸的开头接上
      if (preview.at > CLIPS[preview.clip].length + (preview.win ? 80 : 0)) {
        preview = null;
        tick = 0;
      }
    }
  }
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
