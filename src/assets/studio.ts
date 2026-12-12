import { templateSvg } from '../../scripts/gear-template.mjs';
import { ApiError, api } from '../account/api';
import { refreshOnlineAssets } from '../account/onlineAssets';
import { getSession } from '../account/session';
import { mountAccountBar, openLoginDialog } from '../account/ui';
import { BODIES, bodyById } from '../data/bodies';
import { BUILTIN_ITEMS } from '../data/equipment';
import { GEAR_SLOTS, LIBRARY, assetPart, library, type GearAsset } from '../equipment/assets';
import { buildEquipView } from '../equipment/registry';
import type { EquipItem, EquipSlot } from '../equipment/types';
import { CLIPS } from '../render/animations';
import { PALETTES, drawRig } from '../render/rig';
import { lowestPoint, solvePose } from '../render/skeleton';
import { stanceById, stancePose, stanceTurn } from '../render/stances';
import { tr } from '../i18n/lang';
import { boneName, boneNote } from './names';
import { openPackImport } from './packImport';
import { templateButton } from '../ui/templates';
import { ASSET_ID, autoLayout, chromaKey, dataUrlBytes, fitLayout, suggestId, zoomAt, type Layout } from './bake';

// 素材工作台：在线做一份装备素材。上传图 → 去底色、拖到模板上对位 → 挂在角色身上看 → 保存到在线素材库。
// 导出的图就是「画布 × 倍数」的 PNG，和仓库素材库（public/gear-assets/）里的格式一样。

type ViewName = 'side' | 'quarter';

interface ViewState {
  /** 上传的原图（或者载入的已有素材） */
  img: HTMLImageElement | null;
  /** 去过底色的版本（按原图 + 容差缓存） */
  keyed: HTMLCanvasElement | null;
  keyedTol: number;
  layout: Layout;
  key: boolean;
  tol: number;
  /** 烘出来的成品（data URL）；null = 这个视角没有图 */
  baked: string | null;
  /** 载入已有素材后没动过：保存时不用重新上传这张图 */
  pristine: boolean;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SERVER_IMAGE_BYTES = 600 * 1024;
/** 这些名字是内置装备的图：同名素材会替换它 */
const BUILTIN_NAMES = new Set(
  BUILTIN_ITEMS.flatMap((it) => [...it.parts, ...(it.wield ?? [])]).map((p) => {
    // 原版图：/equipment/<名字>.svg；已经被素材顶掉的：/gear-assets/<名字>/… 或 /api/assets/<名字>/…
    const m = /^\/(?:gear-assets|api\/assets)\/([a-z][a-z0-9_]*)\//.exec(p.image);
    return m ? m[1] : p.image.split('/').pop()!.replace(/\.svg$/, '');
  }),
);
for (const a of LIBRARY) BUILTIN_NAMES.add(a.id);
const BONE_TO_SLOT: Record<string, EquipSlot> = {
  head: 'head', torso: 'torso', pelvis: 'torso', back: 'back', upper_arm_R: 'arms', forearm_R: 'arms',
  hand_R: 'hands', thigh_R: 'legs', shin_R: 'legs', foot_R: 'feet', weapon: 'hands',
};

const blank = (): ViewState => ({ img: null, keyed: null, keyedTol: -1, layout: { x: 0, y: 0, scale: 1, rot: 0, flip: false }, key: false, tol: 36, baked: null, pristine: false });
const views: Record<ViewName, ViewState> = { side: blank(), quarter: blank() };
/** 正在编辑的在线素材（新建的是 null） */
let editing: GearAsset | null = null;
let admin = false;
let size: [number, number] = [24, 20];
let pivot: [number, number] = [4, 10];
let guide: HTMLImageElement | null = null;

const fId = $<HTMLInputElement>('f-id');
const fName = $<HTMLInputElement>('f-name');
const fBone = $<HTMLSelectElement>('f-bone');
const fStyle = $<HTMLInputElement>('f-style');
const fTags = $<HTMLInputElement>('f-tags');
const fRes = $<HTMLSelectElement>('f-res');
const res = () => Number(fRes.value) || 4;

function toast(msg: string, err = false): void {
  const t = $('toast');
  t.textContent = msg;
  t.className = `show${err ? ' err' : ''}`;
  window.clearTimeout((toast as unknown as { timer?: number }).timer);
  (toast as unknown as { timer?: number }).timer = window.setTimeout(() => (t.className = ''), err ? 5000 : 2200);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('load'));
    img.src = src;
  });
}

// ---------------------------------------------------------------- 画布和模板

function setCanvas(nextSize: [number, number], nextPivot: [number, number]): void {
  size = nextSize;
  pivot = nextPivot;
  $<HTMLInputElement>('f-w').value = String(size[0]);
  $<HTMLInputElement>('f-h').value = String(size[1]);
  $<HTMLInputElement>('f-px').value = String(pivot[0]);
  $<HTMLInputElement>('f-py').value = String(pivot[1]);
  const slot = GEAR_SLOTS[fBone.value];
  $('bone-note').textContent = boneNote(fBone.value);
  guide = null;
  void loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(templateSvg(fBone.value, slot, 8, size, pivot))}`).then((img) => {
    guide = img;
    drawViews();
  });
  for (const el of document.querySelectorAll<HTMLCanvasElement>('[data-canvas]')) {
    // 显示用的画布：宽固定 480 像素，高按比例
    el.width = 480;
    el.height = Math.round((480 * size[1]) / size[0]);
  }
  $('out-size').textContent = tr(`导出 ${size[0] * res()}×${size[1] * res()} 像素`, `Exports ${size[0] * res()}×${size[1] * res()} px`);
  rebake();
}

function sourceOf(v: ViewState): CanvasImageSource | null {
  if (!v.img) return null;
  if (!v.key) return v.img;
  if (!v.keyed || v.keyedTol !== v.tol) {
    const c = document.createElement('canvas');
    c.width = v.img.naturalWidth;
    c.height = v.img.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(v.img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    chromaKey(d.data, c.width, c.height, v.tol);
    g.putImageData(d, 0, 0);
    v.keyed = c;
    v.keyedTol = v.tol;
  }
  return v.keyed;
}

/** 把这个视角的图按摆法画进一个「每游戏像素 k 个像素」的画布 */
function paint(g: CanvasRenderingContext2D, v: ViewState, k: number): void {
  const src = sourceOf(v);
  if (!src || !v.img) return;
  const l = v.layout;
  g.save();
  g.translate(l.x * k, l.y * k);
  g.rotate((l.rot * Math.PI) / 180);
  g.scale((l.flip ? -1 : 1) * l.scale * k, l.scale * k);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, -v.img.naturalWidth / 2, -v.img.naturalHeight / 2);
  g.restore();
}

function bake(v: ViewState): string | null {
  if (!v.img) return null;
  const c = document.createElement('canvas');
  c.width = Math.round(size[0] * res());
  c.height = Math.round(size[1] * res());
  paint(c.getContext('2d')!, v, res());
  return c.toDataURL('image/png');
}

let bakeTimer = 0;
/** 改了摆法 / 画布 / 倍数：过一小会儿重新出成品（拖动时不用每一帧都出） */
function rebake(now = false): void {
  drawViews();
  window.clearTimeout(bakeTimer);
  const run = () => {
    for (const v of Object.values(views)) v.baked = bake(v);
    updateStatus();
  };
  if (now) run();
  else bakeTimer = window.setTimeout(run, 180);
}

function drawViews(): void {
  for (const el of document.querySelectorAll<HTMLElement>('.view')) {
    const v = views[el.dataset.view as ViewName];
    const c = el.querySelector<HTMLCanvasElement>('[data-canvas]')!;
    const g = c.getContext('2d')!;
    const k = c.width / size[0];
    g.clearRect(0, 0, c.width, c.height);
    if (guide) {
      g.globalAlpha = v.img ? 0.55 : 1;
      g.drawImage(guide, 0, 0, c.width, c.height);
      g.globalAlpha = 1;
    }
    paint(g, v, k);
    // 挂点画在最上面，图盖住了也看得见
    g.strokeStyle = '#00d8ff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo((pivot[0] - 3) * k, pivot[1] * k);
    g.lineTo((pivot[0] + 3) * k, pivot[1] * k);
    g.moveTo(pivot[0] * k, (pivot[1] - 3) * k);
    g.lineTo(pivot[0] * k, (pivot[1] + 3) * k);
    g.stroke();
    el.querySelector<HTMLElement>('[data-info]')!.textContent = v.img ? tr(`原图 ${v.img.naturalWidth}×${v.img.naturalHeight}`, `original ${v.img.naturalWidth}×${v.img.naturalHeight}`) : tr('还没有图', 'no image yet');
    el.querySelector<HTMLInputElement>('[data-rot]')!.value = String(v.layout.rot);
    el.querySelector<HTMLElement>('[data-rot-v]')!.textContent = `${v.layout.rot}°`;
    el.querySelector<HTMLInputElement>('[data-key]')!.checked = v.key;
    el.querySelector<HTMLInputElement>('[data-tol]')!.value = String(v.tol);
  }
}

function bindView(el: HTMLElement): void {
  const name = el.dataset.view as ViewName;
  const v = () => views[name];
  const c = el.querySelector<HTMLCanvasElement>('[data-canvas]')!;
  const file = el.querySelector<HTMLInputElement>('[data-file]')!;
  const touch = () => {
    v().pristine = false;
    rebake();
  };
  el.querySelector('[data-upload]')!.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const img = await loadImage(URL.createObjectURL(f));
      const s = v();
      Object.assign(s, { img, keyed: null, keyedTol: -1, layout: autoLayout(img.naturalWidth, img.naturalHeight, size), pristine: false });
      rebake(true);
      if (!fName.value) fName.value = f.name.replace(/\.[^.]+$/, '').slice(0, 40);
    } catch {
      toast(tr('读不了这张图片', "Couldn't read this image"), true);
    }
  });
  el.querySelector('[data-fit]')!.addEventListener('click', () => {
    const s = v();
    if (!s.img) return;
    s.layout = { ...fitLayout(s.img.naturalWidth, s.img.naturalHeight, size), flip: s.layout.flip };
    touch();
  });
  el.querySelector('[data-flip]')!.addEventListener('click', () => {
    v().layout.flip = !v().layout.flip;
    touch();
  });
  el.querySelector('[data-clear]')!.addEventListener('click', () => {
    views[name] = blank();
    rebake(true);
  });
  el.querySelector<HTMLInputElement>('[data-rot]')!.addEventListener('input', (e) => {
    v().layout.rot = Number((e.target as HTMLInputElement).value);
    touch();
  });
  el.querySelector<HTMLInputElement>('[data-key]')!.addEventListener('change', (e) => {
    v().key = (e.target as HTMLInputElement).checked;
    touch();
  });
  el.querySelector<HTMLInputElement>('[data-tol]')!.addEventListener('input', (e) => {
    v().tol = Number((e.target as HTMLInputElement).value);
    if (v().key) touch();
  });
  // 拖动移动，滚轮缩放（以鼠标位置为中心）
  let drag: { x: number; y: number } | null = null;
  const world = (e: PointerEvent | WheelEvent) => {
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * size[0], y: ((e.clientY - r.top) / r.height) * size[1] };
  };
  c.addEventListener('pointerdown', (e) => {
    if (!v().img) return;
    drag = world(e);
    c.setPointerCapture(e.pointerId);
  });
  c.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = world(e);
    v().layout.x += p.x - drag.x;
    v().layout.y += p.y - drag.y;
    drag = p;
    touch();
  });
  const end = () => (drag = null);
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  c.addEventListener(
    'wheel',
    (e) => {
      if (!v().img) return;
      e.preventDefault();
      const p = world(e);
      v().layout = zoomAt(v().layout, p.x, p.y, e.deltaY < 0 ? 1.06 : 1 / 1.06);
      touch();
    },
    { passive: false },
  );
}

// ---------------------------------------------------------------- 角色预览

const rig = $<HTMLCanvasElement>('rig');
const rctx = rig.getContext('2d')!;
const pBody = $<HTMLSelectElement>('p-body');
const pClip = $<HTMLSelectElement>('p-clip');
let frame = 0;

/** 把正在做的素材当成一件装备 */
function previewItem(): EquipItem | null {
  const side = views.side.baked;
  if (!side) return null;
  const k = res();
  const asset: GearAsset = {
    id: '_studio', name: '', bone: fBone.value, side, ...(views.quarter.baked ? { quarter: views.quarter.baked } : {}),
    px: [size[0] * k, size[1] * k], size, pivot, style: '', tags: [],
  };
  return { id: '_studio', name: '', slot: BONE_TO_SLOT[fBone.value] ?? 'hands', stats: { str: 0, agi: 0, end: 0, wgt: 0 }, tags: [], parts: [assetPart(asset)] };
}

function drawRigPreview(): void {
  const W = 380;
  const ground = 330;
  const zoom = 1.75;
  const scale = rig.width / W;
  rctx.setTransform(scale, 0, 0, scale, 0, 0);
  rctx.clearRect(0, 0, W, W);
  rctx.fillStyle = '#2a2433';
  rctx.fillRect(0, ground, W, W - ground);
  const st = stanceById('karate');
  const clip = CLIPS[pClip.value] ? pClip.value : 'idle';
  const pose = stancePose(st, clip, frame);
  const sk = solvePose(pose);
  const yaw = stanceTurn(st, clip, frame, pose.yaw ?? 0) + Number($<HTMLInputElement>('p-yaw').value);
  const item = previewItem();
  rctx.save();
  rctx.translate(W / 2, ground);
  rctx.scale(zoom, zoom);
  rctx.translate(pose.rootX ?? 0, -lowestPoint(sk) + (pose.rootY ?? 0));
  drawRig(rctx, sk, PALETTES[0], item ? buildEquipView([item]) : null, { yaw, body: bodyById(pBody.value).shape });
  rctx.restore();
}

function tick(): void {
  if ($<HTMLInputElement>('p-play').checked) {
    const len = CLIPS[pClip.value]?.length ?? 60;
    frame = (frame + 0.5) % Math.max(1, len);
  }
  drawRigPreview();
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- 表单、保存、列表

function updateStatus(): void {
  const id = fId.value.trim();
  const parts: string[] = [];
  for (const [name, label] of [['side', tr('侧面图', 'Side view')], ['quarter', tr('45 度图', '45° view')]] as const) {
    const b = views[name].baked;
    if (b) parts.push(`${label} ${Math.round(dataUrlBytes(b) / 1024)} KB`);
  }
  const big = Object.values(views).some((v) => v.baked && dataUrlBytes(v.baked) > SERVER_IMAGE_BYTES);
  $('status').textContent = parts.length ? tr(`${parts.join('，')}${big ? `（超过 ${SERVER_IMAGE_BYTES / 1024} KB 了，把倍数调低）` : ''}`, `${parts.join(', ')}${big ? ` (over ${SERVER_IMAGE_BYTES / 1024} KB, lower the Scale)` : ''}`) : tr('先上传一张侧面图', 'Upload a side view first');
  const note = $('id-note');
  if (!id) note.textContent = '';
  else if (!ASSET_ID.test(id)) note.textContent = tr('只能用小写字母、数字、下划线，字母开头', 'Lowercase letters, digits and underscores only, starting with a letter');
  else if (BUILTIN_NAMES.has(id)) note.textContent = admin ? tr('和内置图同名：保存后会替换那张图', 'Same name as a built-in image: saving replaces that image') : tr('这是内置图的名字，只有管理员能保存（换个名字就行）', 'This is a built-in image name; only admins can save it (just pick another name)');
  else {
    const taken = library().find((a) => a.id === id && a.source === 'online');
    const me = getSession()?.name.toLowerCase();
    note.textContent = taken && taken.owner?.toLowerCase() !== me && !admin ? tr(`已经被 ${taken.owner} 用了`, `Already used by ${taken.owner}`) : taken ? tr('保存会覆盖原来的', 'Saving overwrites the existing one') : '';
  }
  $<HTMLButtonElement>('delete').disabled = !editing;
}

function resetForm(): void {
  editing = null;
  views.side = blank();
  views.quarter = blank();
  fId.value = '';
  fName.value = '';
  fTags.value = '';
  const slot = GEAR_SLOTS[fBone.value];
  setCanvas([...slot.canvas], [...slot.pivot]);
}

async function loadAsset(a: GearAsset): Promise<void> {
  try {
    const [side, quarter] = await Promise.all([loadImage(a.side), a.quarter ? loadImage(a.quarter) : null]);
    editing = a;
    fId.value = a.id;
    fName.value = a.name;
    fBone.value = a.bone;
    fStyle.value = a.style === '未分类' ? '' : a.style;
    fTags.value = a.tags.join(', ');
    const k = Math.round(a.px[0] / a.size[0]);
    if ([...fRes.options].some((o) => Number(o.value) === k)) fRes.value = String(k);
    for (const [name, img] of [['side', side], ['quarter', quarter]] as const) {
      views[name] = blank();
      if (img) Object.assign(views[name], { img, layout: autoLayout(img.naturalWidth, img.naturalHeight, a.size), pristine: true });
    }
    setCanvas([...a.size], [...a.pivot]);
    rebake(true);
  } catch {
    toast(tr('这份素材的图片加载不了', "Couldn't load this asset's images"), true);
  }
}

function renderList(): void {
  const mine = $<HTMLInputElement>('mine').checked;
  const me = getSession()?.name.toLowerCase();
  const list = library().filter((a) => a.source === 'online' && (!mine || a.owner?.toLowerCase() === me));
  const host = $('list');
  host.innerHTML = list.length ? '' : `<p class="muted">${mine ? tr('你还没有上传过素材。', "You haven't uploaded any assets yet.") : tr('在线素材库还是空的。', 'The online Asset Library is empty.')}</p>`;
  for (const a of list) {
    const b = document.createElement('button');
    b.className = `asset-row${editing?.id === a.id ? ' on' : ''}`;
    b.innerHTML = `<img src="${a.side}" alt="" /><span><b></b><small></small></span>`;
    b.querySelector('b')!.textContent = `${BUILTIN_NAMES.has(a.id) ? '⇄ ' : ''}${a.name}`;
    b.querySelector('small')!.textContent = `${boneName(a.bone)} · ${a.style} · ${a.owner ?? ''}`;
    b.title = `${a.id}${BUILTIN_NAMES.has(a.id) ? tr('（替换了内置图）', ' (replaces a built-in image)') : ''}`;
    b.addEventListener('click', () => void loadAsset(a).then(renderList));
    host.appendChild(b);
  }
}

async function refresh(): Promise<void> {
  await refreshOnlineAssets(6000);
  renderList();
  updateStatus();
}

async function save(): Promise<void> {
  if (!getSession()) {
    toast(tr('先登录再保存', 'Log in to save'), true);
    openLoginDialog();
    return;
  }
  rebake(true);
  if (!fId.value.trim()) fId.value = suggestId(fName.value, fBone.value, Date.now());
  const id = fId.value.trim();
  if (!ASSET_ID.test(id)) return toast(tr('素材名只能用小写字母、数字、下划线，字母开头，2~40 个字符', 'Asset ID: lowercase letters, digits and underscores only, starting with a letter, 2-40 characters'), true);
  if (!views.side.baked) return toast(tr('先上传侧面图', 'Upload a side view first'), true);
  const slot = GEAR_SLOTS[fBone.value];
  const custom = size[0] !== slot.canvas[0] || size[1] !== slot.canvas[1] || pivot[0] !== slot.pivot[0] || pivot[1] !== slot.pivot[1];
  // 载入的素材没动过图、名字也没改：只改说明，不重新上传图片
  const keep = editing?.id === id && views.side.pristine && views.quarter.pristine && editing.px[0] === size[0] * res();
  const btn = $<HTMLButtonElement>('save');
  btn.disabled = true;
  try {
    await api('PUT', `/api/assets/${id}`, {
      name: fName.value.trim() || id,
      bone: fBone.value,
      style: fStyle.value.trim(),
      tags: fTags.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
      ...(custom ? { size, pivot } : {}),
      ...(keep ? {} : { side: views.side.baked, quarter: views.quarter.baked }),
    }, 30000);
    await refresh();
    editing = library().find((a) => a.id === id && a.source === 'online') ?? null;
    for (const v of Object.values(views)) v.pristine = true;
    renderList();
    updateStatus();
    toast(BUILTIN_NAMES.has(id) ? tr(`已保存，「${id}」的图已替换（刷新游戏页面后生效）`, `Saved. The "${id}" image is replaced (takes effect after refreshing the game page)`) : tr('已保存到在线素材库', 'Saved to the online Asset Library'));
  } catch (e) {
    toast(e instanceof ApiError ? e.message : tr('保存失败', 'Save failed'), true);
  } finally {
    btn.disabled = false;
  }
}

async function remove(): Promise<void> {
  if (!editing || !window.confirm(tr(`删除素材「${editing.name}」？用到它的装备会变成没有图。`, `Delete asset "${editing.name}"? Gear that uses it will have no image.`))) return;
  try {
    await api('DELETE', `/api/assets/${editing.id}`);
    resetForm();
    await refresh();
    toast(tr('已删除', 'Deleted'));
  } catch (e) {
    toast(e instanceof ApiError ? e.message : tr('删除失败', 'Delete failed'), true);
  }
}

function download(name: string, href: string): void {
  const a = document.createElement('a');
  a.download = name;
  a.href = href;
  a.click();
}

function downloadFiles(): void {
  rebake(true);
  if (!views.side.baked) return toast(tr('先上传侧面图', 'Upload a side view first'), true);
  const id = fId.value.trim() || suggestId(fName.value, fBone.value, Date.now());
  const slot = GEAR_SLOTS[fBone.value];
  const custom = size[0] !== slot.canvas[0] || size[1] !== slot.canvas[1] || pivot[0] !== slot.pivot[0] || pivot[1] !== slot.pivot[1];
  const meta = {
    name: fName.value.trim() || id, bone: fBone.value, style: fStyle.value.trim() || '未分类', author: getSession()?.name ?? '',
    tags: fTags.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean), ...(custom ? { size, pivot } : {}),
  };
  download('side.png', views.side.baked);
  if (views.quarter.baked) window.setTimeout(() => download('quarter.png', views.quarter.baked!), 300);
  window.setTimeout(() => download('asset.json', `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(meta, null, 2))}`), 600);
  toast(tr(`三个文件放进 public/gear-assets/${id}/，再运行 npm run assets`, `Put the three files in public/gear-assets/${id}/, then run npm run assets`));
}

async function downloadTemplate(): Promise<void> {
  const k = Math.max(4, res());
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(templateSvg(fBone.value, GEAR_SLOTS[fBone.value], k, size, pivot))}`);
  const c = document.createElement('canvas');
  c.width = size[0] * k;
  c.height = size[1] * k;
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  download(`template_${fBone.value}_${c.width}x${c.height}.png`, c.toDataURL('image/png'));
}

// ---------------------------------------------------------------- 启动

fBone.innerHTML = Object.keys(GEAR_SLOTS).map((k) => `<option value="${k}">${boneName(k)} · ${k}</option>`).join('');
fBone.value = 'hand_R';
pBody.innerHTML = BODIES.map((b) => `<option value="${b.id}">${b.name}</option>`).join('');
pClip.innerHTML = ['idle', 'walk', 's_lp', 's_hp', 's_hk', 'crouch', 'sp_spinkick'].filter((c) => CLIPS[c]).map((c) => `<option>${c}</option>`).join('');
for (const el of document.querySelectorAll<HTMLElement>('.view')) bindView(el);

fBone.addEventListener('change', () => {
  const slot = GEAR_SLOTS[fBone.value];
  setCanvas([...slot.canvas], [...slot.pivot]);
  for (const v of Object.values(views)) if (v.img) Object.assign(v, { layout: autoLayout(v.img.naturalWidth, v.img.naturalHeight, size), pristine: false });
  rebake(true);
});
fRes.addEventListener('change', () => {
  for (const v of Object.values(views)) v.pristine = false;
  $('out-size').textContent = tr(`导出 ${size[0] * res()}×${size[1] * res()} 像素`, `Exports ${size[0] * res()}×${size[1] * res()} px`);
  rebake(true);
});
for (const id of ['f-w', 'f-h', 'f-px', 'f-py']) {
  $(id).addEventListener('change', () => {
    const n = (k: string, lo: number, hi: number, d: number) => {
      const v = Number($<HTMLInputElement>(k).value);
      return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
    };
    for (const v of Object.values(views)) v.pristine = false;
    setCanvas([Math.round(n('f-w', 4, 400, size[0])), Math.round(n('f-h', 4, 400, size[1]))], [n('f-px', -800, 800, pivot[0]), n('f-py', -800, 800, pivot[1])]);
  });
}
$('f-reset').addEventListener('click', () => {
  const slot = GEAR_SLOTS[fBone.value];
  for (const v of Object.values(views)) v.pristine = false;
  setCanvas([...slot.canvas], [...slot.pivot]);
});
$('copy-layout').addEventListener('click', () => {
  if (!views.quarter.img) return toast(tr('先上传 45 度图', 'Upload a 45° view first'), true);
  Object.assign(views.quarter, { layout: { ...views.side.layout }, key: views.side.key, tol: views.side.tol, pristine: false });
  rebake(true);
});
fId.addEventListener('input', updateStatus);
$('p-yaw').addEventListener('input', (e) => ($('p-yaw-v').textContent = `${(e.target as HTMLInputElement).value}°`));
$('new').addEventListener('click', () => {
  resetForm();
  renderList();
});
$('mine').addEventListener('change', renderList);
$('save').addEventListener('click', () => void save());
$('delete').addEventListener('click', () => void remove());
$('dl-files').addEventListener('click', downloadFiles);
$('dl-template').addEventListener('click', () => void downloadTemplate());
const importPack = () => openPackImport(() => void refresh());
$('import-pack').addEventListener('click', importPack);
$('import-pack').after(templateButton('gear'));
// assets.html#import：直接打开导入方案包
if (location.hash === '#import') importPack();

mountAccountBar($('account'));
resetForm();
renderList();
requestAnimationFrame(tick);
void refresh();
if (getSession()) {
  void api<{ admin?: boolean }>('GET', '/api/me').then(
    (me) => {
      admin = !!me.admin;
      updateStatus();
    },
    () => undefined,
  );
}
