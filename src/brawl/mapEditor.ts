import { DIFFICULTIES, type Difficulty } from '../ai/personality';
import { tr } from '../i18n/lang';
import { STAGES as THEMES } from '../render/stage';
import { MAP_VIEW, MAX_FRAMES, mapLength, newId, newLayer, newMap, newObstacle, sanitizeMap, type BrawlMap, type MapLayer, type MapObstacle, type MapPart, type MapSprite } from './map';
import { layerBox, partBox } from './mapDraw';
import { LAYER_LIMIT, PART_LIMIT, imageSize, importImages, splitSheet, type Limit } from './mapImport';
import { deleteMap, listMaps, loadMap, saveMap, type MapInfo } from './mapStore';
import { BrawlRenderer } from './render';

// 地图编辑器：给横板过关做地图。左边是和游戏里一模一样的预览，右边四页：地图、背景层、障碍、敌人。
// 改了就自动存到这台设备上（brawl/mapStore.ts）；「试玩」直接拿这张地图开一局。

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const view = $<HTMLCanvasElement>('view');
const timeline = $<HTMLCanvasElement>('timeline');
const side = $('side');
const tabsEl = $('tabs');
const loadSel = $<HTMLSelectElement>('load');
const scrollIn = $<HTMLInputElement>('scroll');
const statusEl = $('status');
const pickFile = $<HTMLInputElement>('pick-file');
const renderer = new BrawlRenderer(view);

type Tab = 'map' | 'layers' | 'obstacles' | 'waves';
const TABS: [Tab, string][] = [
  ['map', tr('地图', 'Map')],
  ['layers', tr('背景层', 'Layers')],
  ['obstacles', tr('障碍', 'Obstacles')],
  ['waves', tr('敌人', 'Enemies')],
];

let maps: MapInfo[] = [];
let map: BrawlMap = newMap(tr('我的地图', 'My map'));
let tab: Tab = 'layers';
let selLayer = '';
let selOb = '';
let scroll = 0;
let animate = true;
let guides = true;
let frame = 0;

// ---------------------------------------------------------------- 小工具

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function btn(text: string, fn: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    fn();
  });
  return b;
}

let toastT = 0;
function toast(text: string, err = false): void {
  const el = $('toast');
  el.textContent = text;
  el.className = `show${err ? ' err' : ''}`;
  clearTimeout(toastT);
  toastT = window.setTimeout(() => (el.className = ''), 2400);
}

/** 数字框；slider = 再配一条滑杆 */
function num(get: () => number, set: (v: number) => void, min: number, max: number, step = 1, slider = false): HTMLElement {
  const box = h('div');
  const n = h('input');
  n.type = 'number';
  Object.assign(n, { min: String(min), max: String(max), step: String(step), value: String(get()) });
  const apply = (raw: string, from: HTMLInputElement) => {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    set(Math.min(max, Math.max(min, v)));
    if (from !== n) n.value = String(get());
    changed();
  };
  n.addEventListener('input', () => apply(n.value, n));
  if (slider) {
    const r = h('input');
    r.type = 'range';
    Object.assign(r, { min: String(min), max: String(max), step: String(step), value: String(get()) });
    r.addEventListener('input', () => apply(r.value, r));
    n.addEventListener('input', () => (r.value = n.value));
    box.append(r);
  }
  box.append(n);
  return box;
}

function check(get: () => boolean, set: (v: boolean) => void, text: string): HTMLElement {
  const l = h('label');
  const c = h('input');
  c.type = 'checkbox';
  c.checked = get();
  c.addEventListener('change', () => {
    set(c.checked);
    changed();
  });
  l.append(c, ` ${text}`);
  return l;
}

function text(get: () => string, set: (v: string) => void, relist = false): HTMLInputElement {
  const i = h('input', 'wide');
  i.value = get();
  i.addEventListener('input', () => {
    set(i.value);
    changed();
  });
  if (relist) i.addEventListener('change', () => renderSide());
  return i;
}

function select<T extends string>(get: () => T, set: (v: T) => void, opts: readonly (readonly [T, string])[]): HTMLSelectElement {
  const s = h('select');
  for (const [v, label] of opts) s.append(new Option(label, v));
  s.value = get();
  s.addEventListener('change', () => {
    set(s.value as T);
    changed();
  });
  return s;
}

function fields(rows: [string, HTMLElement][]): HTMLElement {
  const box = h('div', 'fields');
  for (const [label, el] of rows) {
    const wrap = el.tagName === 'DIV' ? el : h('div');
    if (wrap !== el) wrap.append(el);
    box.append(h('span', '', label), wrap);
  }
  return box;
}

/** 让用户选图片文件 */
function pickImages(lim: Limit, done: (frames: string[], fps?: number) => void): void {
  pickFile.value = '';
  pickFile.onchange = () => {
    const files = [...(pickFile.files ?? [])];
    if (!files.length) return;
    statusEl.textContent = tr('读图片…', 'Reading images…');
    importImages(files, lim)
      .then((r) => (r.frames.length ? done(r.frames, r.fps) : toast(tr('没读出图片', 'No image found'), true)))
      .catch(() => toast(tr('这张图读不了', 'Could not read that image'), true))
      .finally(() => (statusEl.textContent = ''));
  };
  pickFile.click();
}

// ---------------------------------------------------------------- 存取

let saveT = 0;
/** 改了东西：过一会儿自动存 */
function changed(): void {
  statusEl.textContent = tr('有改动…', 'Editing…');
  clearTimeout(saveT);
  saveT = window.setTimeout(() => void saveNow(), 700);
  syncScrollRange();
}

async function saveNow(): Promise<boolean> {
  clearTimeout(saveT);
  try {
    await saveMap(map);
    statusEl.textContent = tr('已保存在这台设备上', 'Saved on this device');
    const known = maps.find((m) => m.id === map.id);
    if (!known || known.name !== map.name) await refreshList();
    return true;
  } catch {
    statusEl.textContent = '';
    toast(tr('保存失败：浏览器的存储空间不够，或者禁用了本地存储', 'Save failed: storage is full or disabled'), true);
    return false;
  }
}

async function refreshList(): Promise<void> {
  maps = await listMaps().catch(() => []);
  loadSel.replaceChildren(...maps.map((m) => new Option(m.name, m.id)));
  if (!maps.some((m) => m.id === map.id)) loadSel.prepend(new Option(map.name, map.id));
  loadSel.value = map.id;
}

function open(m: BrawlMap): void {
  map = m;
  selLayer = m.layers[0]?.id ?? '';
  selOb = m.obstacles[0]?.id ?? '';
  scroll = 0;
  localStorage.setItem('bf.mapedit.last', m.id);
  syncScrollRange();
  renderSide();
  void refreshList();
}

function syncScrollRange(): void {
  const max = mapLength(map) - MAP_VIEW.w;
  scrollIn.max = String(max);
  scroll = Math.max(0, Math.min(max, scroll));
  scrollIn.value = String(scroll);
  $('scroll-label').textContent = `${Math.round(scroll)} / ${max}`;
}

function setScroll(v: number): void {
  scroll = v;
  syncScrollRange();
}

// ---------------------------------------------------------------- 右边的面板

function renderTabs(): void {
  tabsEl.replaceChildren(
    ...TABS.map(([id, label]) =>
      btn(label, () => {
        tab = id;
        renderSide();
      }, tab === id ? 'on' : ''),
    ),
  );
}

function renderSide(): void {
  renderTabs();
  side.replaceChildren();
  if (tab === 'map') sideMap();
  else if (tab === 'layers') sideLayers();
  else if (tab === 'obstacles') sideObstacles();
  else sideWaves();
}

const AI_NAMES: Record<Difficulty, string> = { easy: tr('简单', 'Easy'), normal: tr('普通', 'Normal'), hard: tr('困难', 'Hard'), master: tr('大师', 'Master') };
const aiOpts = DIFFICULTIES.map((d) => [d, AI_NAMES[d]] as const);

function sideMap(): void {
  side.append(
    fields([
      [tr('名字', 'Name'), text(() => map.name, (v) => (map.name = v.trim() || tr('地图', 'Map')), true)],
      [
        tr('垫底舞台', 'Base stage'),
        select(() => map.theme, (v) => (map.theme = v), [['none', tr('不垫（只用自己的背景层）', 'None (my layers only)')], ...THEMES.map((t) => [t.id, t.name] as const)]),
      ],
      [tr('长度', 'Length'), h('span', 'hint', tr(`${mapLength(map)} 像素（最后一波的位置 + 一屏，在「敌人」页改）`, `${mapLength(map)} px (last wave + one screen; edit under Enemies)`))],
    ]),
    h('p', 'hint', tr(
      '画面是 1280 × 720。地面（人能走的那一带）从 y = 570 到 700。背景图想正好铺满就做成 720 高；要跟着走很远，宽一点或者打开「横向重复」。',
      'The view is 1280 × 720. The walkable floor runs from y = 570 to 700. Make backgrounds 720 px tall to fill the view; for long maps use a wide image or turn on Repeat.',
    )),
  );
}

/** 一串帧的缩略图 + 加帧 / 切帧 / 速度 */
function spriteEditor(sp: MapSprite, lim: Limit): HTMLElement {
  const box = h('div');
  const strip = h('div', 'frames');
  sp.frames.forEach((src, i) => {
    const fr = h('div', 'fr');
    const img = h('img', 'thumb');
    img.src = src;
    fr.append(img, btn('×', () => {
      sp.frames.splice(i, 1);
      changed();
      renderSide();
    }));
    strip.append(fr);
  });
  const row = h('div', 'row');
  row.append(
    btn(sp.frames.length ? tr('＋加帧', '+ Frames') : tr('选图片', 'Choose image'), () =>
      pickImages(lim, (frames, fps) => {
        sp.frames = [...sp.frames, ...frames].slice(0, MAX_FRAMES);
        if (fps) sp.fps = fps;
        changed();
        renderSide();
      }),
    ),
    btn(tr('换图', 'Replace'), () =>
      pickImages(lim, (frames, fps) => {
        sp.frames = frames.slice(0, MAX_FRAMES);
        if (fps) sp.fps = fps;
        changed();
        renderSide();
      }),
    ),
  );
  if (sp.frames.length === 1) {
    const cols = h('input');
    const rows = h('input');
    for (const [el, v] of [[cols, '4'], [rows, '1']] as const) Object.assign(el, { type: 'number', min: '1', max: '16', value: v, title: tr('列 / 行', 'Columns / rows') });
    cols.style.width = rows.style.width = '48px';
    row.append(
      btn(tr('按格子切成帧', 'Split sheet'), () => {
        void splitSheet(sp.frames[0], Math.max(1, Number(cols.value) || 1), Math.max(1, Number(rows.value) || 1), lim).then((frames) => {
          sp.frames = frames.slice(0, MAX_FRAMES);
          changed();
          renderSide();
        });
      }),
      cols, h('span', 'hint', '×'), rows,
    );
  }
  box.append(strip, row);
  if (sp.frames.length > 1) box.append(fields([[tr('每秒几帧', 'Frames / sec'), num(() => sp.fps, (v) => (sp.fps = v), 1, 30, 1, true)]]));
  return box;
}

function move<T>(list: T[], i: number, d: number): void {
  const j = i + d;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  changed();
  renderSide();
}

function sideLayers(): void {
  const add = btn(tr('＋上传背景图（可以一次选几张，每张一层；GIF 自动变动图）', '+ Upload backgrounds (one layer per file; GIFs animate)'), () => {
    pickFile.value = '';
    pickFile.onchange = async () => {
      const files = [...(pickFile.files ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      statusEl.textContent = tr('读图片…', 'Reading images…');
      for (const f of files) {
        try {
          const r = await importImages([f], LAYER_LIMIT);
          const l = newLayer(f.name.replace(/\.[^.]+$/, '').slice(0, 30) || tr('背景', 'Layer'), r.frames.slice(0, MAX_FRAMES));
          if (r.fps) l.sprite.fps = r.fps;
          // 新来的层：等比缩到正好一屏高，越靠后（越远）卷得越慢
          const size = await imageSize(l.sprite.frames[0]);
          l.scale = Math.round((MAP_VIEW.h / size.h) * 1000) / 1000;
          map.layers.push(l);
          selLayer = l.id;
        } catch {
          toast(tr(`${f.name} 读不了`, `Could not read ${f.name}`), true);
        }
      }
      statusEl.textContent = '';
      changed();
      renderSide();
    };
    pickFile.click();
  }, 'primary');
  side.append(add, h('p', 'hint', tr('列表从上到下 = 从远到近：上面的先画，下面的盖在上面。', 'Top of the list is farthest: later layers draw over earlier ones.')));

  const list = h('div', 'list');
  map.layers.forEach((l, i) => {
    const row = h('div', `item${l.id === selLayer ? ' sel' : ''}`);
    const img = h('img', 'thumb');
    if (l.sprite.frames[0]) img.src = l.sprite.frames[0];
    row.append(
      img, h('span', 'name', l.name),
      h('span', 'tag', `${l.front ? tr('前景 ', 'front ') : ''}×${l.parallax}${l.sprite.frames.length > 1 ? tr(` 动${l.sprite.frames.length}`, ` ${l.sprite.frames.length}f`) : ''}`),
      btn('↑', () => move(map.layers, i, -1), 'mini'), btn('↓', () => move(map.layers, i, 1), 'mini'),
      btn('×', () => {
        map.layers.splice(i, 1);
        if (selLayer === l.id) selLayer = map.layers[Math.min(i, map.layers.length - 1)]?.id ?? '';
        changed();
        renderSide();
      }, 'mini danger'),
    );
    row.addEventListener('click', () => {
      selLayer = l.id;
      renderSide();
    });
    list.append(row);
  });
  side.append(list);

  const l = map.layers.find((x) => x.id === selLayer);
  if (!l) {
    side.append(h('p', 'hint', tr('还没有背景层。上传几张图：比如一张天空、一张远山、一张街道、一张前景栏杆。', 'No layers yet. Upload a few images: sky, far hills, the street, a foreground fence.')));
    return;
  }
  side.append(
    h('h3', '', tr('这一层', 'This layer')),
    fields([
      [tr('名字', 'Name'), text(() => l.name, (v) => (l.name = v), true)],
      [tr('跟着卷', 'Parallax'), num(() => l.parallax, (v) => (l.parallax = v), 0, 3, 0.05, true)],
      [tr('位置 x', 'X'), num(() => Math.round(l.x), (v) => (l.x = v), -20000, 20000, 1)],
      [tr('位置 y', 'Y'), num(() => Math.round(l.y), (v) => (l.y = v), -2000, 2000, 1, true)],
      [tr('缩放', 'Scale'), num(() => l.scale, (v) => (l.scale = v), 0.05, 10, 0.01)],
      [tr('不透明', 'Opacity'), num(() => l.alpha, (v) => (l.alpha = v), 0, 1, 0.05, true)],
      ['', (() => {
        const d = h('div');
        d.append(
          check(() => l.repeat, (v) => (l.repeat = v), tr('横向重复', 'Repeat')),
          check(() => l.front, (v) => {
            l.front = v;
            queueMicrotask(renderSide);
          }, tr('前景（挡在人前面）', 'Foreground (over fighters)')),
        );
        return d;
      })()],
    ]),
    h('p', 'hint', tr('跟着卷：0 = 不动（天空），0.3 = 远景，1 = 和地面一样，大于 1 = 贴着镜头的前景。', 'Parallax: 0 = fixed (sky), 0.3 = distant, 1 = moves with the floor, above 1 = close foreground.')),
    (() => {
      const row = h('div', 'row');
      const fit = (fn: (s: { w: number; h: number }) => void) => () => {
        if (l.sprite.frames[0]) void imageSize(l.sprite.frames[0]).then((s) => {
          fn(s);
          changed();
          renderSide();
        });
      };
      row.append(
        btn(tr('铺满一屏高', 'Fit height'), fit((s) => {
          l.scale = Math.round((MAP_VIEW.h / s.h) * 1000) / 1000;
          l.y = 0;
        })),
        btn(tr('铺满一屏宽', 'Fit width'), fit((s) => {
          l.scale = Math.round((MAP_VIEW.w / s.w) * 1000) / 1000;
        })),
        btn(tr('底边贴到画面底', 'Bottom-align'), fit((s) => {
          l.y = Math.round(MAP_VIEW.h - s.h * l.scale);
        })),
        btn(tr('底边贴到地平线', 'Sit on horizon'), fit((s) => {
          l.y = Math.round(MAP_VIEW.floorY - s.h * l.scale);
        })),
      );
      return row;
    })(),
    h('h3', '', tr('图（多帧 = 动图）', 'Image (several frames = animated)')),
    spriteEditor(l.sprite, LAYER_LIMIT),
  );
}

function partEditor(o: MapObstacle, p: MapPart, i: number): HTMLElement {
  const box = h('div', 'part');
  const head = h('div', 'row');
  head.append(
    h('b', '', tr(`第 ${i + 1} 块图`, `Piece ${i + 1}`)), h('span', 'spacer'),
    btn('↑', () => move(o.parts, i, -1), 'mini'), btn('↓', () => move(o.parts, i, 1), 'mini'),
    btn('×', () => {
      o.parts.splice(i, 1);
      changed();
      renderSide();
    }, 'mini danger'),
  );
  box.append(
    head,
    spriteEditor(p.sprite, PART_LIMIT),
    fields([
      [tr('左右', 'Offset X'), num(() => p.dx, (v) => (p.dx = v), -600, 600, 1, true)],
      [tr('抬高', 'Raise'), num(() => p.dy, (v) => (p.dy = v), -300, 600, 1, true)],
      [tr('缩放', 'Scale'), num(() => p.scale, (v) => (p.scale = v), 0.05, 10, 0.01)],
      ['', check(() => p.flip, (v) => (p.flip = v), tr('左右翻转', 'Flip'))],
    ]),
  );
  return box;
}

function addObstacle(): MapObstacle {
  const o = newObstacle(tr(`障碍 ${map.obstacles.length + 1}`, `Obstacle ${map.obstacles.length + 1}`), Math.round(scroll + MAP_VIEW.w / 2), Math.round(MAP_VIEW.depth / 2));
  map.obstacles.push(o);
  selOb = o.id;
  return o;
}

function sideObstacles(): void {
  const top = h('div', 'row');
  top.append(
    btn(tr('＋放一个障碍', '+ Obstacle'), () => {
      addObstacle();
      changed();
      renderSide();
    }, 'primary'),
    btn(tr('＋上传图片直接做成障碍', '+ Obstacle from image'), () =>
      pickImages(PART_LIMIT, (frames, fps) => {
        const o = addObstacle();
        o.parts.push({ sprite: { frames: frames.slice(0, MAX_FRAMES), fps: fps ?? 8 }, dx: 0, dy: 0, scale: 1, flip: false });
        void fitFootprint(o).then(() => {
          changed();
          renderSide();
        });
      }),
    ),
  );
  side.append(top);
  const list = h('div', 'list');
  map.obstacles.forEach((o, i) => {
    const row = h('div', `item${o.id === selOb ? ' sel' : ''}`);
    const img = h('img', 'thumb');
    const first = o.parts[0]?.sprite.frames[0];
    if (first) img.src = first;
    row.append(
      img, h('span', 'name', o.name),
      h('span', 'tag', `x ${Math.round(o.x)}${o.hp ? tr(' 可打坏', ' breakable') : ''}${o.solid ? '' : tr(' 不挡路', ' passable')}`),
      btn(tr('复制', 'Copy'), () => {
        const c: MapObstacle = { ...structuredClone(o), id: newId('ob'), x: o.x + o.w + 30 };
        map.obstacles.push(c);
        selOb = c.id;
        changed();
        renderSide();
      }, 'mini'),
      btn('×', () => {
        map.obstacles.splice(i, 1);
        if (selOb === o.id) selOb = map.obstacles[Math.min(i, map.obstacles.length - 1)]?.id ?? '';
        changed();
        renderSide();
      }, 'mini danger'),
    );
    row.addEventListener('click', () => {
      selOb = o.id;
      // 镜头挪过去看着它
      if (o.x < scroll + 80 || o.x > scroll + MAP_VIEW.w - 80) setScroll(o.x - MAP_VIEW.w / 2);
      renderSide();
    });
    list.append(row);
  });
  side.append(list);

  const o = map.obstacles.find((x) => x.id === selOb);
  if (!o) {
    side.append(h('p', 'hint', tr('障碍是摆在路上的东西：箱子、路障、火堆、机器。一个障碍可以由几块图叠起来，每块图都可以是动图。', 'Obstacles sit on the road: crates, barricades, fires, machines. One obstacle can stack several images, and each can be animated.')));
    return;
  }
  side.append(
    h('h3', '', tr('这个障碍', 'This obstacle')),
    fields([
      [tr('名字', 'Name'), text(() => o.name, (v) => (o.name = v), true)],
      [tr('位置 x', 'X'), num(() => Math.round(o.x), (v) => (o.x = v), 0, 30000, 1)],
      [tr('纵深', 'Depth'), num(() => Math.round(o.z), (v) => (o.z = v), 0, MAP_VIEW.depth, 1, true)],
      [tr('占地宽', 'Width'), num(() => Math.round(o.w), (v) => (o.w = v), 10, 600, 1, true)],
      [tr('占地深', 'Thickness'), num(() => Math.round(o.d), (v) => (o.d = v), 6, MAP_VIEW.depth, 1, true)],
      [tr('高', 'Height'), num(() => Math.round(o.h), (v) => (o.h = v), 0, 400, 1, true)],
      [tr('耐打', 'Toughness'), num(() => o.hp, (v) => (o.hp = Math.round(v)), 0, 9999, 10)],
      [tr('打坏了掉', 'Drops'), select(() => o.drop, (v) => (o.drop = v), [['none', tr('不掉东西', 'Nothing')], ['heal', tr('回血', 'Health')], ['gear', tr('一件装备', 'A piece of gear')]])],
      ['', (() => {
        const d = h('div');
        d.append(check(() => o.solid, (v) => (o.solid = v), tr('挡路', 'Blocks the way')), btn(tr('占地按图来', 'Footprint from image'), () => void fitFootprint(o).then(() => {
          changed();
          renderSide();
        })));
        return d;
      })()],
    ]),
    h('p', 'hint', tr(
      '挡路的障碍走不过去，跳得比它高才过得去（普通跳大约 150 高）；占地深拉满就是一堵得跳过去的墙。耐打填 0 = 打不坏；一记轻拳大约 30，重击 80 上下。',
      'A blocking obstacle must be walked around or jumped over (a normal jump clears about 150). Full thickness makes a wall you have to jump. Toughness 0 = unbreakable; a jab deals about 30, a heavy hit about 80.',
    )),
    h('h3', '', tr('拼起来的图（按顺序画，后面的盖前面的）', 'Pieces (drawn in order)')),
    ...o.parts.map((p, i) => partEditor(o, p, i)),
    btn(tr('＋加一块图', '+ Add a piece'), () =>
      pickImages(PART_LIMIT, (frames, fps) => {
        if (o.parts.length >= 8) return toast(tr('一个障碍最多 8 块图', 'Up to 8 pieces per obstacle'), true);
        o.parts.push({ sprite: { frames: frames.slice(0, MAX_FRAMES), fps: fps ?? 8 }, dx: 0, dy: 0, scale: 1, flip: false });
        changed();
        renderSide();
      }),
    ),
  );
  if (!o.parts.length) side.append(h('p', 'hint', tr('还没放图：先用一个木箱子占着位置。', 'No image yet: a wooden crate stands in.')));
}

/** 占地和高按第一块图的大小定（图一般比真正挡路的地方大一圈） */
async function fitFootprint(o: MapObstacle): Promise<void> {
  const p = o.parts[0];
  if (!p?.sprite.frames[0]) return;
  const s = await imageSize(p.sprite.frames[0]);
  // 太大的图先缩到差不多一人高
  if (o.parts.length === 1 && p.scale === 1 && s.h > 260) p.scale = Math.round((220 / s.h) * 100) / 100;
  o.w = Math.max(10, Math.min(600, Math.round(s.w * p.scale * 0.8)));
  o.h = Math.max(0, Math.min(400, Math.round(s.h * p.scale * 0.85)));
}

function sideWaves(): void {
  side.append(
    fields([
      [tr('小兵强度', 'Grunt level'), num(() => map.gruntFloor, (v) => (map.gruntFloor = Math.round(v)), 1, 12, 1, true)],
      [tr('头目强度', 'Boss level'), num(() => map.bossFloor, (v) => (map.bossFloor = Math.round(v)), 1, 15, 1, true)],
      [tr('小兵打法', 'Grunt AI'), select(() => map.gruntAi, (v) => (map.gruntAi = v), aiOpts)],
      [tr('头目打法', 'Boss AI'), select(() => map.bossAi, (v) => (map.bossAi = v), aiOpts)],
      [tr('同时上', 'Attack at once'), num(() => map.engage, (v) => (map.engage = Math.round(v)), 1, 4, 1, true)],
      [tr('攻击欲望', 'Aggression'), num(() => map.aggro, (v) => (map.aggro = Math.round(v)), 0, 100, 5, true)],
    ]),
    h('p', 'hint', tr('强度 = 按爬塔第几层的对手生成：层数越高穿得越多、越强。攻击欲望 = 敌人打完一套之后退开歇多久：0 大约歇四秒，100 一直压上来；内置三关是 30 / 50 / 70。', 'Level = which Tower floor the enemies are generated from: higher floors wear more and stronger gear. Aggression = how long enemies back off after an attack string: 0 rests about four seconds, 100 never lets up; the built-in stages use 30 / 50 / 70.')),
    h('h3', '', tr('一波一波的敌人', 'Waves')),
  );
  map.waves.forEach((wv, i) => {
    const row = h('div', 'wave');
    const at = num(() => wv.at, (v) => (wv.at = Math.round(v)), 0, 20000, 20);
    at.title = tr('往右走了多远就锁屏开打', 'How far right before the screen locks');
    row.append(
      h('b', '', tr(`第 ${i + 1} 波`, `Wave ${i + 1}`)),
      h('span', 'hint', tr('位置', 'at')), at,
      h('span', 'hint', tr('小兵', 'grunts')), num(() => wv.n, (v) => (wv.n = Math.round(v)), 0, 12, 1),
      select<'' | 'elite' | 'boss'>(() => wv.boss ?? '', (v) => (v ? (wv.boss = v) : delete wv.boss), [['', tr('没有头目', 'No boss')], ['elite', tr('＋精英', '+ Elite')], ['boss', tr('＋大头目（全身强化装备）', '+ Boss (full upgraded gear)')]]),
      btn(tr('看', 'View'), () => setScroll(wv.at), 'mini'),
      btn('×', () => {
        if (map.waves.length <= 1) return toast(tr('至少留一波', 'Keep at least one wave'), true);
        map.waves.splice(i, 1);
        changed();
        renderSide();
      }, 'mini danger'),
    );
    side.append(row);
  });
  side.append(
    btn(tr('＋加一波', '+ Add wave'), () => {
      const last = map.waves[map.waves.length - 1];
      map.waves.push({ at: (last?.at ?? 0) + 600, n: 3 });
      changed();
      renderSide();
    }),
    btn(tr('按位置排好', 'Sort by position'), () => {
      tidyWaves();
      changed();
      renderSide();
    }),
    h('p', 'hint', tr('走到一波的位置画面就锁住，这一波打完才能接着走；最后一波打完就过关。', 'Reaching a wave locks the screen until it is cleared; clearing the last wave finishes the map.')),
  );
}

/** 波次按位置排好；没人的波去掉；两波不能锁在同一个位置 */
function tidyWaves(): void {
  const clean = sanitizeMap({ ...map, layers: [], obstacles: [] });
  if (clean) map.waves = clean.waves;
}

// ---------------------------------------------------------------- 预览

function overlay(ctx: CanvasRenderingContext2D, floorY: number): void {
  const W = MAP_VIEW.w;
  if (guides) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = 'rgba(126,226,160,0.8)';
    for (const y of [floorY, floorY + MAP_VIEW.depth]) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
      ctx.stroke();
    }
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(126,226,160,0.9)';
    ctx.fillText(tr('能走的范围', 'Walkable'), 8, floorY - 6);
    // 每一波锁屏时画面的左右边
    map.waves.forEach((wv, i) => {
      for (const edge of [0, W]) {
        const x = wv.at + edge - scroll;
        if (x < -2 || x > W + 2) continue;
        ctx.strokeStyle = 'rgba(255,107,107,0.9)';
        ctx.beginPath();
        ctx.moveTo(x, 40);
        ctx.lineTo(x, MAP_VIEW.h);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,107,107,0.95)';
        ctx.textAlign = edge ? 'right' : 'left';
        ctx.fillText(tr(`第 ${i + 1} 波${edge ? '右' : '左'}边`, `Wave ${i + 1} ${edge ? 'right' : 'left'} edge`), x + (edge ? -6 : 6), 54);
      }
    });
    ctx.restore();
    // 障碍占的地
    for (const o of map.obstacles) {
      const sx = o.x - scroll;
      if (sx < -400 || sx > W + 400) continue;
      const sy = floorY + o.z;
      const on = tab === 'obstacles' && o.id === selOb;
      ctx.save();
      ctx.lineWidth = on ? 2 : 1;
      ctx.strokeStyle = on ? '#ffd166' : o.solid ? 'rgba(124,200,255,0.8)' : 'rgba(124,200,255,0.35)';
      ctx.fillStyle = on ? 'rgba(255,209,102,0.16)' : 'rgba(124,200,255,0.08)';
      ctx.fillRect(sx - o.w / 2, sy - o.d / 2, o.w, o.d);
      ctx.strokeRect(sx - o.w / 2, sy - o.d / 2, o.w, o.d);
      // 高
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(sx - o.w / 2, sy - o.h, o.w, o.h);
      ctx.restore();
    }
  }
  const l = tab === 'layers' ? map.layers.find((x) => x.id === selLayer) : undefined;
  const b = l && layerBox(l, scroll, animate ? frame : 0);
  if (l && b) {
    ctx.save();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 6]);
    const x = l.repeat ? b.x + b.w * Math.max(0, Math.ceil(-b.x / b.w) - (b.x + b.w > 0 ? 1 : 0)) : b.x;
    ctx.strokeRect(x, b.y, b.w, b.h);
    ctx.restore();
  }
}

function drawTimeline(): void {
  const c = timeline;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = c.clientWidth;
  const hgt = c.clientHeight;
  if (c.width !== Math.round(w * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(hgt * dpr);
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hgt);
  const len = mapLength(map);
  const k = w / len;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(scroll * k, 0, MAP_VIEW.w * k, hgt);
  ctx.font = '11px system-ui, sans-serif';
  map.waves.forEach((wv, i) => {
    ctx.fillStyle = wv.boss ? '#ff9a1f' : '#ff6b6b';
    ctx.fillRect(wv.at * k, 0, 2, hgt);
    ctx.fillText(`${i + 1}: ${wv.n}${wv.boss ? (wv.boss === 'boss' ? '+B' : '+E') : ''}`, wv.at * k + 5, 12);
  });
  for (const o of map.obstacles) {
    ctx.fillStyle = o.id === selOb ? '#ffd166' : '#7cc8ff';
    ctx.fillRect(o.x * k - Math.max(2, (o.w * k) / 2), 22 + (o.z / MAP_VIEW.depth) * 14, Math.max(4, o.w * k), 5);
  }
}

function loop(): void {
  frame++;
  renderer.drawMap(map, scroll, animate ? frame : 0, overlay);
  drawTimeline();
  requestAnimationFrame(loop);
}

// 在预览上拖：障碍 / 选中的背景层 / 镜头
function viewPos(e: PointerEvent): { x: number; y: number } {
  const r = view.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * MAP_VIEW.w, y: ((e.clientY - r.top) / r.height) * MAP_VIEW.h };
}

/** 点在哪个障碍上（靠外面的先算） */
function obstacleAt(x: number, y: number): MapObstacle | undefined {
  return [...map.obstacles]
    .sort((a, b) => b.z - a.z)
    .find((o) => {
      const sx = o.x - scroll;
      const sy = MAP_VIEW.floorY + o.z;
      const boxes = o.parts.flatMap((p) => {
        const b = partBox(p, sx, sy, 0);
        return b ? [b] : [];
      });
      if (!boxes.length) boxes.push({ img: view as unknown as HTMLImageElement, x: sx - o.w / 2, y: sy - Math.max(24, o.h), w: o.w, h: Math.max(24, o.h) });
      const inFoot = Math.abs(x - sx) <= o.w / 2 && Math.abs(y - sy) <= o.d / 2;
      return inFoot || boxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    });
}

type Drag = { kind: 'ob'; o: MapObstacle } | { kind: 'layer'; l: MapLayer } | { kind: 'pan' };
let drag: (Drag & { x: number; y: number; moved: boolean }) | null = null;

view.addEventListener('pointerdown', (e) => {
  const p = viewPos(e);
  const o = obstacleAt(p.x, p.y);
  const l = tab === 'layers' ? map.layers.find((x) => x.id === selLayer) : undefined;
  if (o && tab !== 'layers') {
    if (selOb !== o.id || tab !== 'obstacles') {
      selOb = o.id;
      tab = 'obstacles';
      renderSide();
    }
    drag = { kind: 'ob', o, ...p, moved: false };
  } else if (l) drag = { kind: 'layer', l, ...p, moved: false };
  else drag = { kind: 'pan', ...p, moved: false };
  view.setPointerCapture(e.pointerId);
  view.classList.add('drag');
});
view.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = viewPos(e);
  const dx = p.x - drag.x;
  const dy = p.y - drag.y;
  if (!dx && !dy) return;
  drag.x = p.x;
  drag.y = p.y;
  drag.moved = true;
  if (drag.kind === 'ob') {
    drag.o.x = Math.max(0, Math.min(30000, drag.o.x + dx));
    drag.o.z = Math.max(0, Math.min(MAP_VIEW.depth, drag.o.z + dy));
  } else if (drag.kind === 'layer') {
    drag.l.x += dx;
    drag.l.y += dy;
  } else setScroll(scroll - dx);
});
const endDrag = (): void => {
  if (!drag) return;
  const d = drag;
  drag = null;
  view.classList.remove('drag');
  if (!d.moved || d.kind === 'pan') return;
  if (d.kind === 'ob') {
    d.o.x = Math.round(d.o.x);
    d.o.z = Math.round(d.o.z);
  } else {
    d.l.x = Math.round(d.l.x);
    d.l.y = Math.round(d.l.y);
  }
  changed();
  renderSide();
};
view.addEventListener('pointerup', endDrag);
view.addEventListener('pointercancel', endDrag);
view.addEventListener('wheel', (e) => {
  e.preventDefault();
  setScroll(scroll + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
}, { passive: false });

let tlDown = false;
const tlSeek = (e: PointerEvent): void => {
  const r = timeline.getBoundingClientRect();
  setScroll(((e.clientX - r.left) / r.width) * mapLength(map) - MAP_VIEW.w / 2);
};
timeline.addEventListener('pointerdown', (e) => {
  tlDown = true;
  timeline.setPointerCapture(e.pointerId);
  tlSeek(e);
});
timeline.addEventListener('pointermove', (e) => tlDown && tlSeek(e));
timeline.addEventListener('pointerup', () => (tlDown = false));
timeline.addEventListener('pointercancel', () => (tlDown = false));
scrollIn.addEventListener('input', () => setScroll(Number(scrollIn.value)));

// ---------------------------------------------------------------- 顶上的按钮

function toggle(id: string, get: () => boolean, set: (v: boolean) => void): void {
  const b = $(id);
  b.addEventListener('click', () => {
    set(!get());
    b.classList.toggle('on', get());
  });
}
toggle('anim', () => animate, (v) => (animate = v));
toggle('guides', () => guides, (v) => (guides = v));

loadSel.addEventListener('change', () => {
  void saveNow().then(() => loadMap(loadSel.value)).then((m) => m && open(m));
});
$('new').addEventListener('click', () => {
  void saveNow().then(() => {
    open(newMap(tr(`我的地图 ${maps.length + 1}`, `My map ${maps.length + 1}`)));
    changed();
  });
});
$('copy').addEventListener('click', () => {
  void saveNow().then(() => {
    open({ ...structuredClone(map), id: newId('map'), name: tr(`${map.name} 副本`, `${map.name} copy`) });
    changed();
  });
});
$('delete').addEventListener('click', () => {
  if (!confirm(tr(`删除地图「${map.name}」？删了找不回来。`, `Delete the map "${map.name}"? This cannot be undone.`))) return;
  clearTimeout(saveT);
  void deleteMap(map.id)
    .catch(() => undefined)
    .then(() => listMaps().catch(() => []))
    .then(async (list) => {
      const next = list[0] && (await loadMap(list[0].id));
      open(next || newMap(tr('我的地图', 'My map')));
      if (!next) changed();
    });
});
$('export').addEventListener('click', () => {
  const a = h('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(map)], { type: 'application/json' }));
  a.download = `${map.name.replace(/[\\/:*?"<>|]/g, '_') || 'map'}.bfmap.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
const importFile = $<HTMLInputElement>('import-file');
$('import').addEventListener('click', () => {
  importFile.value = '';
  importFile.click();
});
importFile.addEventListener('change', () => {
  const f = importFile.files?.[0];
  if (!f) return;
  void f
    .text()
    .then((t) => sanitizeMap(JSON.parse(t)))
    .catch(() => null)
    .then(async (m) => {
      if (!m) return toast(tr('这个文件不是地图', 'That file is not a map'), true);
      await saveNow();
      // 和已有的撞了名就当成一张新的，不盖掉原来的
      if (maps.some((x) => x.id === m.id)) m.id = newId('map');
      open(m);
      changed();
      toast(tr(`导入了 ${m.name}`, `Imported ${m.name}`));
    });
});
$('play').addEventListener('click', () => {
  tidyWaves();
  void saveNow().then((ok) => ok && window.open(`./brawl.html?map=${encodeURIComponent(map.id)}`, '_blank'));
});
window.addEventListener('beforeunload', () => void saveMap(map).catch(() => undefined));

// ---------------------------------------------------------------- 开始

void (async () => {
  maps = await listMaps().catch(() => []);
  const last = localStorage.getItem('bf.mapedit.last');
  const pick = maps.find((m) => m.id === last) ?? maps[0];
  const m = pick && (await loadMap(pick.id).catch(() => null));
  open(m || map);
  if (!m) statusEl.textContent = tr('新地图：改了就自动存在这台设备上', 'New map: changes save on this device automatically');
  requestAnimationFrame(loop);
})();

declare global {
  interface Window {
    mapEditor?: { map: () => BrawlMap; open: (m: BrawlMap) => void };
  }
}
window.mapEditor = { map: () => map, open: (m) => {
  open(m);
  changed();
} };
