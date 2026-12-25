import { openShareDialog } from '../account/ui';
import { itemPayload } from '../account/share';
import { resolveSound } from '../audio/resolve';
import { Synth } from '../audio/synth';
import { BUILTIN_ITEMS } from '../data/equipment';
import { DEFAULT_MAKER, MAKERS, makerOf } from '../equipment/makers';
import { boneName } from '../assets/names';
import { GEAR_SLOTS, allAssets, applyAsset, boneKey, type GearAsset } from '../equipment/assets';
import { renderSoundPicker } from '../ui/soundPicker';
import {
  buildEquipView,
  deleteCustomItem,
  getAllItems,
  sanitizeItem,
  saveCustomItem,
} from '../equipment/registry';
import {
  EQUIP_LAYERS,
  EQUIP_SLOTS,
  SKELETON_SLOT_NAMES,
  type EquipItem,
  type EquipPart,
  type EquipSlot,
} from '../equipment/types';
import { CLIPS } from '../render/animations';
import { STANCES, stanceById, stancePose, stanceTurn } from '../render/stances';
import { getImage } from '../render/images';
import { PALETTES, drawRig } from '../render/rig';
import { BODIES, bodyById } from '../data/bodies';
import { BONES, lowestPoint, solvePose, yawView } from '../render/skeleton';
import { isEn, tr } from '../i18n/lang';
import { templateButton } from '../ui/templates';

// 装备编辑器：把任意图片贴到骨骼插槽上，调锚点/偏移/旋转/缩放，在动画中预览，保存为自定义装备。

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const RAD = Math.PI / 180;
const MAX_IMAGE = 256;

/** 每个装备部位默认贴到哪个骨骼插槽 */
const DEFAULT_SLOT: Record<EquipSlot, string> = {
  head: 'head', torso: 'torso', back: 'back', arms: 'forearm_R', hands: 'hand_R', legs: 'shin_R', feet: 'foot_R', face: 'head', hair: 'head', skin: 'torso',
};

/** 自动适配：目标尺寸（世界像素）、旋转、锚点在图片中的相对位置、按宽还是按高 */
function fitFor(slot: string): { size: number; rotation: number; pivot: [number, number]; byHeight: boolean } {
  const base = slot.replace(/_[LR]$/, '');
  const bone = BONES.find((b) => b.name === slot);
  switch (base) {
    case 'head': return { size: 40, rotation: 90, pivot: [0.5, 0.85], byHeight: true };
    case 'torso': return { size: 58, rotation: 90, pivot: [0.5, 0.93], byHeight: true };
    case 'neck': return { size: 16, rotation: 90, pivot: [0.5, 1], byHeight: true };
    case 'back': return { size: 80, rotation: -90, pivot: [0.7, 0.3], byHeight: true };
    case 'pelvis': return { size: 40, rotation: 0, pivot: [0.5, 0.5], byHeight: false };
    case 'hand': return { size: 20, rotation: 0, pivot: [0.2, 0.5], byHeight: false };
    case 'foot': return { size: 26, rotation: 0, pivot: [0.2, 0.6], byHeight: false };
    default: return { size: (bone?.length ?? 30) + 4, rotation: 0, pivot: [0.05, 0.5], byHeight: false };
  }
}

function blankItem(): EquipItem {
  return { id: '', name: tr('新装备', 'New gear'), slot: 'head', stats: { str: 0, agi: 0, end: 0, wgt: 1 }, tags: [], parts: [], custom: true };
}

function newPart(slot: string): EquipPart {
  // 后背插槽没有身体部件，默认放到整个角色后面
  const layer = slot === 'back' ? 'behind' : 'over';
  return { slot, image: '', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer, symmetric: /_[LR]$/.test(slot) };
}

let item: EquipItem = blankItem();
let sel = -1;
let facing: 1 | -1 = 1;
let playing = true;
let frame = 0;

// ---------------------------------------------------------------- 预览

const preview = $<HTMLCanvasElement>('preview');
const pctx = preview.getContext('2d')!;
const PREVIEW = 600;
const ZOOM = 2.6;
const GROUND = 540;

function resizePreview(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  preview.width = PREVIEW * dpr;
  preview.height = PREVIEW * dpr;
  pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

$<HTMLSelectElement>('body').innerHTML = BODIES.map((b) => `<option value="${b.id}">${b.name}</option>`).join('');
const stanceSel = $<HTMLSelectElement>('stance');
stanceSel.innerHTML = STANCES.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');

function currentPose() {
  const name = CLIPS[$<HTMLSelectElement>('anim').value] ? $<HTMLSelectElement>('anim').value : 'idle';
  const pose = stancePose(stanceById(stanceSel.value), name, frame);
  const sk = solvePose(pose);
  return { pose, sk };
}

function drawPreview(): void {
  const scale = preview.width / PREVIEW;
  pctx.setTransform(scale, 0, 0, scale, 0, 0);
  pctx.clearRect(0, 0, PREVIEW, PREVIEW);
  pctx.fillStyle = '#2a2433';
  pctx.fillRect(0, GROUND, PREVIEW, PREVIEW - GROUND);
  pctx.strokeStyle = 'rgba(255,220,180,0.3)';
  pctx.beginPath();
  pctx.moveTo(0, GROUND + 0.5);
  pctx.lineTo(PREVIEW, GROUND + 0.5);
  pctx.stroke();

  const { pose, sk } = currentPose();
  // 转身：动作自己带的（旋风腿这类）加上滑块手动拧的
  const clipName = CLIPS[animSel.value] ? animSel.value : 'idle';
  const yaw = stanceTurn(stanceById(stanceSel.value), clipName, frame, pose.yaw ?? 0) + turnYaw();
  pctx.save();
  pctx.translate(PREVIEW / 2, GROUND);
  pctx.scale(ZOOM * facing, ZOOM);
  pctx.translate(pose.rootX ?? 0, -lowestPoint(sk) + (pose.rootY ?? 0));
  const part = item.parts[sel];
  drawRig(pctx, sk, PALETTES[0], buildEquipView([item]), {
    highlight: $<HTMLInputElement>('show-bone').checked && part ? part.slot : undefined,
    hideBody: $<HTMLInputElement>('hide-body').checked,
    yaw,
    body: bodyById($<HTMLSelectElement>('body').value).shape,
    rim: 0.55,
    tick: (performance.now() * 60) / 1000,
  });
  pctx.restore();
}

/** 预览里手动转身的角度（度） */
function turnYaw(): number {
  return Number($<HTMLInputElement>('yaw').value) || 0;
}

/** 屏幕位移（CSS 像素）→ 当前部件所在骨骼的局部位移 */
function screenToBone(dx: number, dy: number): [number, number] {
  const part = item.parts[sel];
  const k = PREVIEW / preview.getBoundingClientRect().width;
  const wx = (dx * k * facing) / ZOOM;
  const wy = (dy * k) / ZOOM;
  const angle = currentPose().sk[part.slot]?.angle ?? 0;
  const c = Math.cos(angle * RAD);
  const s = Math.sin(angle * RAD);
  return [wx * c + wy * s, -wx * s + wy * c];
}

let drag: { x: number; y: number } | null = null;
preview.addEventListener('pointerdown', (e) => {
  if (!item.parts[sel]) return;
  drag = { x: e.clientX, y: e.clientY };
  preview.setPointerCapture(e.pointerId);
});
preview.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const [lx, ly] = screenToBone(e.clientX - drag.x, e.clientY - drag.y);
  drag = { x: e.clientX, y: e.clientY };
  const p = item.parts[sel];
  p.offset = [round1(p.offset[0] + lx), round1(p.offset[1] + ly)];
  syncPartFields();
});
preview.addEventListener('pointerup', () => (drag = null));
preview.addEventListener(
  'wheel',
  (e) => {
    const p = item.parts[sel];
    if (!p) return;
    e.preventDefault();
    const dir = e.deltaY > 0 ? 1 : -1;
    if (e.shiftKey) p.scale = round2(Math.max(0.05, p.scale * (dir > 0 ? 0.95 : 1.05)));
    else p.rotation = round1(p.rotation + dir * 3);
    syncPartFields();
  },
  { passive: false },
);

// ---------------------------------------------------------------- 动画控制

const animSel = $<HTMLSelectElement>('anim');
animSel.innerHTML = Object.keys(CLIPS)
  .map((k) => `<option value="${k}">${k}</option>`)
  .join('');
animSel.addEventListener('change', () => {
  frame = 0;
  $<HTMLInputElement>('frame').max = String(CLIPS[animSel.value].length);
});
$<HTMLInputElement>('frame').addEventListener('input', (e) => {
  frame = Number((e.target as HTMLInputElement).value);
  playing = false;
  $('play').classList.remove('on');
});
$('play').addEventListener('click', () => {
  playing = !playing;
  $('play').classList.toggle('on', playing);
});
$<HTMLInputElement>('yaw').addEventListener('input', () => {
  const v = turnYaw();
  $('yaw-label').textContent = isEn
    ? `${v}°${v === 0 ? ' (side)' : v === 90 ? ' (front)' : v === 180 ? ' (other side)' : v === 270 ? ' (back)' : ''}`
    : `${v}°${v === 0 ? '（侧面）' : v === 90 ? '（正面）' : v === 180 ? '（另一侧）' : v === 270 ? '（背面）' : ''}`;
});
$('flip').addEventListener('click', () => {
  facing = facing === 1 ? -1 : 1;
  $('flip').textContent = facing === 1 ? tr('朝向：右', 'Facing: right') : tr('朝向：左', 'Facing: left');
});

function tick(): void {
  if (playing) {
    const clip = CLIPS[animSel.value];
    frame = clip.loop ? frame + 1 : (frame + 1) % (clip.length + 20);
    $<HTMLInputElement>('frame').value = String(Math.min(frame, clip.length));
  }
  $('frame-label').textContent = String(frame);
  drawPreview();
  drawPivot();
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- 装备表单

const slotSel = $<HTMLSelectElement>('slot');
slotSel.innerHTML = EQUIP_SLOTS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');

function bindItemFields(): void {
  $<HTMLInputElement>('name').value = item.name;
  slotSel.value = item.slot;
  for (const k of ['str', 'agi', 'end', 'wgt', 'mag', 'tech'] as const) $<HTMLInputElement>(`st-${k}`).value = String(item.stats[k] ?? 0);
  $<HTMLInputElement>('tags').value = item.tags.join(', ');
  bindMaker();
  $<HTMLButtonElement>('delete').disabled = !item.custom || !item.id;
  renderSounds();
}

/** 生产商：外观部位没有，选不了 */
function bindMaker(): void {
  const sel = $<HTMLSelectElement>('maker');
  if (!sel.options.length) sel.innerHTML = MAKERS.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
  sel.value = makerOf(item) || DEFAULT_MAKER;
  sel.disabled = !makerOf(item);
}

// ---------------------------------------------------------------- 音效

const synth = new Synth();

/** 只列和这个部位有关的时机：手/手臂管出招与打中，脚/腿管踢、落地，身体类管防住与挨打 */
function soundCues(): ('swing' | 'hit' | 'projectile' | 'block' | 'hurt' | 'jump' | 'land')[] {
  switch (item.slot) {
    case 'hands':
    case 'arms':
      return ['swing', 'hit', 'projectile', 'block', 'hurt'];
    case 'feet':
      return ['swing', 'hit', 'land'];
    case 'legs':
      return ['swing', 'hit', 'block', 'hurt', 'jump', 'land'];
    case 'back':
      // 背上的东西只有能拔到手里的武器（有手持部件）才管出招的声音
      return item.wield?.length ? ['swing', 'hit', 'jump'] : ['jump'];
    case 'face':
    case 'hair':
    case 'skin':
      // 外观部位不带声音
      return [];
    default:
      return ['block', 'hurt'];
  }
}

function renderSounds(): void {
  const leg = item.slot === 'feet' || item.slot === 'legs';
  renderSoundPicker({
    root: $('sounds'),
    cues: soundCues(),
    get: () => item.sounds,
    set: (v) => {
      if (v) item.sounds = v;
      else delete item.sounds;
    },
    // 自动：只按这件装备的标签算（背上的武器按「手持武器出招」算）
    auto: (cue) =>
      resolveSound(cue, [{ name: item.name, slot: item.slot, tags: item.tags }], {
        limb: leg ? 'leg' : 'arm',
        move: item.slot === 'back' ? ({ wield: true } as never) : undefined,
        heavy: true,
      }),
    synth,
  });
}

$('name').addEventListener('input', (e) => (item.name = (e.target as HTMLInputElement).value));
slotSel.addEventListener('change', () => {
  item.slot = slotSel.value as EquipSlot;
  bindMaker();
  renderSounds();
});
$('maker').addEventListener('change', (e) => (item.maker = (e.target as HTMLSelectElement).value));
for (const k of ['str', 'agi', 'end', 'wgt', 'mag', 'tech'] as const) {
  $(`st-${k}`).addEventListener('input', (e) => {
    item.stats[k] = Math.trunc(Number((e.target as HTMLInputElement).value) || 0);
  });
}
$('tags').addEventListener('input', (e) => {
  item.tags = (e.target as HTMLInputElement).value
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  renderSounds();
});

function renderPartList(): void {
  const box = $('parts');
  box.innerHTML = '';
  item.parts.forEach((p, i) => {
    const b = document.createElement('button');
    b.textContent = `${i + 1}. ${SKELETON_SLOT_NAMES[p.slot] ?? p.slot}${p.symmetric ? tr('（对称）', ' (mirrored)') : ''}`;
    if (i === sel) b.classList.add('on');
    b.addEventListener('click', () => selectPart(i));
    box.appendChild(b);
  });
  const add = document.createElement('button');
  add.textContent = tr('＋ 添加部件', '＋ Add part');
  add.addEventListener('click', () => {
    item.parts.push(newPart(DEFAULT_SLOT[item.slot]));
    selectPart(item.parts.length - 1);
  });
  box.appendChild(add);
}

const slotOptions = Object.entries(SKELETON_SLOT_NAMES)
  .map(([k, v]) => `<option value="${k}">${v} · ${k}</option>`)
  .join('');

function selectPart(i: number): void {
  sel = i;
  renderPartList();
  const host = $('part-edit');
  const p = item.parts[sel];
  if (!p) {
    host.innerHTML = tr(
      '<p class="muted">还没有部件。点「添加部件」，再上传一张图片（PNG / SVG / JPG，透明背景最佳）。</p>',
      '<p class="muted">No parts yet. Click "Add part", then upload an image (PNG / SVG / JPG; a transparent background works best).</p>',
    );
    return;
  }
  host.innerHTML = `
    <div class="part-edit">
      <div>
        <canvas id="pivot" width="440" height="440"></canvas>
        <p class="hint">${tr('点击图片设置锚点（青色十字 = 贴到骨骼关节的位置）', 'Click the image to set the pivot (cyan cross = where it attaches to the bone joint)')}</p>
      </div>
      <div class="fields">
        <span>${tr('骨骼插槽', 'Bone slot')}</span><select id="p-slot">${slotOptions}</select>
        <span>${tr('图片', 'Image')}</span>
        <div class="row" style="margin:0">
          <button id="p-upload" class="primary">${tr('上传图片…', 'Upload image…')}</button>
          <input id="p-file" type="file" accept="image/*" hidden />
<button id="p-library" title="${tr('从素材库里挑一张现成的图（素材库里的 + 内置装备的原版图）', 'Pick a ready-made image from the Asset Library (library assets + original built-in gear images)')}">${tr('从素材库选…', 'From Asset Library…')}</button>
        </div>
        <span title="${tr('角色转身、斜对着镜头时用这张图代替上面那张。画的是这件装备从斜前方看的样子', 'Used instead of the image above when the fighter turns at an angle to the camera. Draw this gear as seen from the front three-quarter view')}">${tr('45 度图', '45° image')}</span>
        <div class="row" style="margin:0">
          <button id="p-upload45">${tr('上传 45 度图…', 'Upload 45° image…')}</button>
          <input id="p-file45" type="file" accept="image/*" hidden />
          <button id="p-clear45" class="danger">${tr('去掉', 'Remove')}</button>
          <span id="p-state45" class="muted"></span>
        </div>
        <span>${tr('锚点', 'Pivot')}</span><div class="row" style="margin:0"><input id="p-px" type="number" step="0.5" /><input id="p-py" type="number" step="0.5" /></div>
        <span>${tr('偏移', 'Offset')}</span><div class="row" style="margin:0"><input id="p-ox" type="number" step="0.5" /><input id="p-oy" type="number" step="0.5" /></div>
        <span>${tr('旋转', 'Rotation')}</span><div class="row" style="margin:0"><input id="p-rot" type="number" step="1" /><span class="muted">${tr('度（头/身体通常 90，后背 -90）', 'degrees (head/body usually 90, back -90)')}</span></div>
        <span>${tr('缩放', 'Scale')}</span><input id="p-scale" type="number" step="0.05" min="0.05" />
        <span>${tr('层级', 'Layer')}</span><select id="p-layer">${EQUIP_LAYERS.map((l) => `<option value="${l.id}">${l.name}</option>`).join('')}</select>
        <span>${tr('对称', 'Mirror')}</span><label><input id="p-sym" type="checkbox" /> ${tr('同时贴到另一侧（_R ↔ _L）', 'Also attach to the other side (_R ↔ _L)')}</label>
        <span></span>
        <p class="hint" style="margin:0">${tr(
          '45 度图要和上面那张<b>一样大、朝向一样</b>（共用锚点、旋转和缩放）。把预览下面的「转身」拖到 45° 左右就能看到它，这时左边的锚点图也会换成 45 度图。不传的话转身时一直用侧面图。',
          'The 45° image must be <b>the same size and facing the same way</b> as the one above (it shares pivot, rotation and scale). Drag "Turn" under the preview to about 45° to see it; the pivot image on the left switches to the 45° image too. Without one, the side image is used while turning.',
        )}</p>
        <span></span>
        <div class="row" style="margin:0">
          <button id="p-fit">${tr('自动适配', 'Auto fit')}</button>
          <button id="p-del" class="danger">${tr('删除部件', 'Delete part')}</button>
        </div>
      </div>
    </div>`;

  const num = (id: string, set: (v: number) => void) =>
    $(id).addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(v)) set(v);
    });
  $<HTMLSelectElement>('p-slot').addEventListener('change', (e) => {
    p.slot = (e.target as HTMLSelectElement).value;
    renderPartList();
  });
  num('p-px', (v) => (p.pivot[0] = v));
  num('p-py', (v) => (p.pivot[1] = v));
  num('p-ox', (v) => (p.offset[0] = v));
  num('p-oy', (v) => (p.offset[1] = v));
  num('p-rot', (v) => (p.rotation = v));
  num('p-scale', (v) => (p.scale = Math.max(0.05, v)));
  $<HTMLSelectElement>('p-layer').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    p.layer = EQUIP_LAYERS.find((l) => l.id === v)?.id ?? 'over';
  });
  $<HTMLInputElement>('p-sym').addEventListener('change', (e) => {
    p.symmetric = (e.target as HTMLInputElement).checked;
    renderPartList();
  });
  $('p-upload').addEventListener('click', () => $('p-file').click());
  $<HTMLInputElement>('p-file').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      p.image = await readImageFile(file);
      await autoFit(p);
      syncPartFields();
    } catch {
      toast(tr('无法读取这张图片', "Couldn't read this image"), true);
    }
  });
  $('p-upload45').addEventListener('click', () => $('p-file45').click());
  $<HTMLInputElement>('p-file45').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      p.image45 = await readImageFile(file);
      delete p.pivot45;
      syncPartFields();
      const [a, b] = await Promise.all([loadImage(p.image45), p.image ? loadImage(p.image) : null]);
      if (b && (a.naturalWidth !== b.naturalWidth || a.naturalHeight !== b.naturalHeight)) {
        toast(
          tr(
            `45 度图是 ${a.naturalWidth}×${a.naturalHeight}，侧面图是 ${b.naturalWidth}×${b.naturalHeight}：大小不一样，转身时位置会对不上`,
            `The 45° image is ${a.naturalWidth}×${a.naturalHeight} but the side image is ${b.naturalWidth}×${b.naturalHeight}: different sizes, so they won't line up when turning`,
          ),
          true,
        );
      }
    } catch {
      toast(tr('无法读取这张图片', "Couldn't read this image"), true);
    }
  });
  $('p-clear45').addEventListener('click', () => {
    delete p.image45;
    delete p.pivot45;
    syncPartFields();
  });
  $('p-library').addEventListener('click', () =>
    openAssetPicker(p.slot, async (a) => {
      applyAsset(p, a, BUILTIN_ITEMS);
      renderPartList();
      selectPart(sel);
      toast(tr(`已换成素材「${a.name}」`, `Switched to asset "${a.name}"`));
    }),
  );
  $('p-fit').addEventListener('click', async () => {
    await autoFit(p);
    syncPartFields();
  });
  $('p-del').addEventListener('click', () => {
    item.parts.splice(sel, 1);
    selectPart(Math.min(sel, item.parts.length - 1));
  });
  $<HTMLCanvasElement>('pivot').addEventListener('click', (e) => {
    const img = p.image ? getImage(p.image) : null;
    if (!img) return;
    const c = e.currentTarget as HTMLCanvasElement;
    const r = c.getBoundingClientRect();
    const { fit, ox, oy } = pivotLayout(img, c);
    const x = ((e.clientX - r.left) * (c.width / r.width) - ox) / fit;
    const y = ((e.clientY - r.top) * (c.height / r.height) - oy) / fit;
    p.pivot = [round1(x), round1(y)];
    syncPartFields();
  });
  syncPartFields();
}

/**
 * 素材选择器：列出素材库里的图和内置装备的原版图，按骨骼插槽和风格筛选，点一张就套到当前部件上
 */
function openAssetPicker(slot: string, pick: (a: GearAsset) => void): void {
  const assets = allAssets(BUILTIN_ITEMS);
  const styles = [...new Set(assets.map((a) => a.style))];
  const bones = Object.keys(GEAR_SLOTS);
  const dlg = document.createElement('dialog');
  dlg.className = 'asset-picker';
  dlg.innerHTML = `
    <div class="ap-head">
      <b>${tr('素材库', 'Asset Library')}</b>
      <select id="ap-bone"><option value="">${tr('全部插槽', 'All slots')}</option>${bones.map((b) => `<option value="${b}">${boneName(b)}</option>`).join('')}</select>
      <select id="ap-style"><option value="">${tr('全部风格', 'All styles')}</option>${styles.map((st) => `<option>${st}</option>`).join('')}</select>
      <input id="ap-q" placeholder="${tr('搜名字 / 标签', 'Search name / tag')}" />
      <span id="ap-count" class="muted"></span>
      <button id="ap-close">${tr('关闭', 'Close')}</button>
    </div>
    <div id="ap-grid" class="ap-grid"></div>
    <p class="hint">${tr(
      '素材库在 <code>public/gear-assets/</code>，加新素材见 <code>docs/gear-assets.md</code>。☁ 是在线上传的（<a href="/assets.html">素材工作台</a>），★ 是仓库素材库里的，其余是内置装备的原版图。',
      'The Asset Library lives in <code>public/gear-assets/</code>; see <code>docs/gear-assets.md</code> for adding assets. ☁ = uploaded online (<a href="/assets.html">Asset Workbench</a>), ★ = from the repo Asset Library, the rest are original built-in gear images.',
    )}</p>`;
  document.body.appendChild(dlg);
  const q = <T extends HTMLElement>(id: string) => dlg.querySelector<T>(`#${id}`)!;
  const boneSel = q<HTMLSelectElement>('ap-bone');
  const styleSel = q<HTMLSelectElement>('ap-style');
  const search = q<HTMLInputElement>('ap-q');
  boneSel.value = GEAR_SLOTS[boneKey(slot)] ? boneKey(slot) : '';
  const close = () => {
    dlg.close();
    dlg.remove();
  };
  const render = () => {
    const word = search.value.trim().toLowerCase();
    const list = assets.filter(
      (a) =>
        (!boneSel.value || a.bone === boneSel.value) &&
        (!styleSel.value || a.style === styleSel.value) &&
        (!word || `${a.id} ${a.name} ${a.tags.join(' ')} ${a.author ?? ''}`.toLowerCase().includes(word)),
    );
    q('ap-count').textContent = tr(`${list.length} 张`, `${list.length} images`);
    const grid = q('ap-grid');
    grid.innerHTML = list.length ? '' : tr('<p class="muted">这个筛选下没有素材。</p>', '<p class="muted">No assets match this filter.</p>');
    for (const a of list) {
      const b = document.createElement('button');
      b.className = 'ap-item';
      b.title = `${a.id}${a.author ? ` · ${a.author}` : ''}${a.px[0] ? ` · ${a.px[0]}×${a.px[1]}` : ''}`;
      b.innerHTML = `<span class="ap-thumbs"><img src="${a.side}" alt="" />${a.quarter ? `<img src="${a.quarter}" alt="" />` : ''}</span>
        <span class="ap-name">${a.source === 'library' ? '★ ' : a.source === 'online' ? '☁ ' : ''}${a.name}</span>
        <span class="muted">${boneName(a.bone)} · ${a.style}</span>`;
      b.addEventListener('click', () => {
        close();
        pick(a);
      });
      grid.appendChild(b);
    }
  };
  for (const el of [boneSel, styleSel]) el.addEventListener('change', render);
  search.addEventListener('input', render);
  q('ap-close').addEventListener('click', close);
  dlg.addEventListener('cancel', close);
  render();
  dlg.showModal();
}

function syncPartFields(): void {
  const p = item.parts[sel];
  if (!p || !document.getElementById('p-slot')) return;
  const set = (id: string, v: string | number) => {
    const el = $<HTMLInputElement>(id);
    if (document.activeElement !== el) el.value = String(v);
  };
  set('p-slot', p.slot);
  set('p-px', p.pivot[0]);
  set('p-py', p.pivot[1]);
  set('p-ox', p.offset[0]);
  set('p-oy', p.offset[1]);
  set('p-rot', p.rotation);
  set('p-scale', p.scale);
  set('p-layer', p.layer);
  $<HTMLInputElement>('p-sym').checked = !!p.symmetric;
  $('p-state45').textContent = p.image45
    ? p.image45.startsWith('data:')
      ? tr('已上传', 'Uploaded')
      : p.image45.split('/').pop()!
    : tr('没有（转身时用侧面图）', 'None (side image used when turning)');
  $<HTMLButtonElement>('p-clear45').disabled = !p.image45;
}

function pivotLayout(img: HTMLImageElement, c: HTMLCanvasElement) {
  const pad = 30;
  const fit = Math.min((c.width - pad * 2) / img.naturalWidth, (c.height - pad * 2) / img.naturalHeight);
  return { fit, ox: (c.width - img.naturalWidth * fit) / 2, oy: (c.height - img.naturalHeight * fit) / 2 };
}

function drawPivot(): void {
  const c = document.getElementById('pivot') as HTMLCanvasElement | null;
  const p = item.parts[sel];
  if (!c || !p) return;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  // 预览转到斜向时，锚点图跟着换成 45 度图，方便核对两张图的锚点是不是同一个位置
  const q = p.image45 && yawView(stanceById(stanceSel.value).yaw + turnYaw()).quarter ? getImage(p.image45) : null;
  const img = q ?? (p.image ? getImage(p.image) : null);
  if (!img) {
    g.fillStyle = '#6b6f80';
    g.font = '24px sans-serif';
    g.textAlign = 'center';
    g.fillText(p.image ? tr('加载中…', 'Loading…') : tr('尚未选择图片', 'No image yet'), c.width / 2, c.height / 2);
    return;
  }
  const { fit, ox, oy } = pivotLayout(img, c);
  g.drawImage(img, ox, oy, img.naturalWidth * fit, img.naturalHeight * fit);
  if (q) {
    g.fillStyle = '#ffd166';
    g.font = '22px sans-serif';
    g.textAlign = 'left';
    g.fillText(tr('45 度图', '45° image'), 10, 26);
  }
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.strokeRect(ox, oy, img.naturalWidth * fit, img.naturalHeight * fit);
  const px = ox + p.pivot[0] * fit;
  const py = oy + p.pivot[1] * fit;
  g.strokeStyle = '#00e5ff';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(px - 14, py);
  g.lineTo(px + 14, py);
  g.moveTo(px, py - 14);
  g.lineTo(px, py + 14);
  g.stroke();
  // 骨骼方向示意（旋转后的 +x）
  const a = -p.rotation * RAD;
  g.strokeStyle = 'rgba(0,229,255,0.5)';
  g.setLineDash([6, 4]);
  g.beginPath();
  g.moveTo(px, py);
  g.lineTo(px + Math.cos(a) * 60, py + Math.sin(a) * 60);
  g.stroke();
  g.setLineDash([]);
}

// ---------------------------------------------------------------- 图片

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** 读取用户图片为 data URL；过大的图片缩到 MAX_IMAGE 以内，避免撑爆 localStorage */
async function readImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  const img = await loadImage(dataUrl);
  const big = Math.max(img.naturalWidth, img.naturalHeight);
  if (big <= MAX_IMAGE && file.size < 200_000) return dataUrl;
  const k = Math.min(1, MAX_IMAGE / big);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

async function autoFit(p: EquipPart): Promise<void> {
  if (!p.image) return;
  const img = await loadImage(p.image);
  const f = fitFor(p.slot);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  p.scale = round2(f.size / (f.byHeight ? h : w));
  p.rotation = f.rotation;
  p.pivot = [round1(w * f.pivot[0]), round1(h * f.pivot[1])];
  p.offset = [0, 0];
}

// ---------------------------------------------------------------- 装备库

// 装备列表的筛选：按部位、标签、生产商、来源（内置/我的）。选择记在浏览器里，下次打开还在
const FILTER_KEY = 'bf.editor.gearFilter';
type GearFilter = { slot: string; tag: string; maker: string; source: '' | 'builtin' | 'custom' };
function loadFilter(): GearFilter {
  try {
    const f = JSON.parse(localStorage.getItem(FILTER_KEY) ?? '{}');
    return { slot: String(f.slot ?? ''), tag: String(f.tag ?? ''), maker: MAKERS.some((m) => m.id === f.maker) ? f.maker : '', source: f.source === 'builtin' || f.source === 'custom' ? f.source : '' };
  } catch {
    return { slot: '', tag: '', maker: '', source: '' };
  }
}
const gearFilter = loadFilter();
const fSlot = $<HTMLSelectElement>('f-slot');
const fTag = $<HTMLSelectElement>('f-tag');
const fMaker = $<HTMLSelectElement>('f-maker');
fMaker.innerHTML = `<option value="">${tr('全部生产商', 'All makers')}</option>` + MAKERS.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
const fSource = $<HTMLSelectElement>('f-source');
fSlot.innerHTML = `<option value="">${tr('全部部位', 'All slots')}</option>` + EQUIP_SLOTS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');

function matchesFilter(it: EquipItem): boolean {
  if (gearFilter.slot && it.slot !== gearFilter.slot) return false;
  if (gearFilter.tag && !it.tags.includes(gearFilter.tag)) return false;
  if (gearFilter.maker && makerOf(it) !== gearFilter.maker) return false;
  if (gearFilter.source === 'builtin' && it.custom) return false;
  if (gearFilter.source === 'custom' && !it.custom) return false;
  return true;
}

function refreshFilterControls(): void {
  // 标签下拉只列当前部位/来源下真有的标签
  const tags = new Set<string>();
  for (const it of getAllItems()) {
    if (gearFilter.slot && it.slot !== gearFilter.slot) continue;
    if (gearFilter.source === 'builtin' && it.custom) continue;
    if (gearFilter.source === 'custom' && !it.custom) continue;
    for (const t of it.tags) tags.add(t);
  }
  if (gearFilter.tag) tags.add(gearFilter.tag);
  fTag.innerHTML = `<option value="">${tr('全部标签', 'All tags')}</option>` + [...tags].sort().map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
  fSlot.value = gearFilter.slot;
  fTag.value = gearFilter.tag;
  fMaker.value = gearFilter.maker;
  fSource.value = gearFilter.source;
}

for (const el of [fSlot, fTag, fMaker, fSource]) {
  el.addEventListener('change', () => {
    gearFilter.slot = fSlot.value;
    gearFilter.tag = fTag.value;
    gearFilter.maker = fMaker.value;
    gearFilter.source = fSource.value as GearFilter['source'];
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(gearFilter));
    } catch {
      /* 存不了就只在这次有效 */
    }
    refreshLoadList(item.id && matchesFilter(item) ? item.id : undefined);
  });
}

function refreshLoadList(selectId?: string): void {
  refreshFilterControls();
  const all = getAllItems();
  // 正在编辑的那件即使不符合筛选也留在列表里，免得保存后下拉框变空
  const shown = all.filter((it) => matchesFilter(it) || it.id === selectId);
  const opt = (it: EquipItem) => `<option value="${it.id}">${it.custom ? '★ ' : ''}${escapeHtml(it.name)}</option>`;
  const builtin = shown.filter((it) => !it.custom);
  const mine = shown.filter((it) => it.custom);
  const count = all.filter(matchesFilter).length;
  $<HTMLSelectElement>('load').innerHTML =
    `<option value="">${tr(`— 选择装备（${count} 件）—`, `— Choose gear (${count}) —`)}</option>` +
    (builtin.length ? `<optgroup label="${tr('内置（另存为副本）', 'Built-in (saved as a copy)')}">${builtin.map(opt).join('')}</optgroup>` : '') +
    (mine.length ? `<optgroup label="${tr('我的装备', 'My gear')}">${mine.map(opt).join('')}</optgroup>` : '');
  $<HTMLSelectElement>('load').value = selectId ?? '';
}

function loadItem(it: EquipItem): void {
  item = structuredClone(it);
  bindItemFields();
  selectPart(item.parts.length ? 0 : -1);
}

$<HTMLSelectElement>('load').addEventListener('change', (e) => {
  const it = getAllItems().find((x) => x.id === (e.target as HTMLSelectElement).value);
  if (it) loadItem(it);
});

$('new').addEventListener('click', () => {
  loadItem(blankItem());
  item.parts.push(newPart(DEFAULT_SLOT[item.slot]));
  selectPart(0);
  refreshLoadList();
});

$('save').addEventListener('click', () => {
  if (!item.name.trim()) return toast(tr('请填写名称', 'Please enter a name'), true);
  if (!item.parts.some((p) => p.image)) return toast(tr('至少需要一个带图片的部件', 'Needs at least one part with an image'), true);
  // 内置装备另存为副本
  if (!item.custom || !item.id) {
    item.id = `custom_${Date.now().toString(36)}`;
    item.custom = true;
  }
  try {
    saveCustomItem(item);
  } catch {
    return toast(tr('保存失败：浏览器存储空间不足，试试更小的图片', 'Save failed: browser storage is full; try smaller images'), true);
  }
  bindItemFields();
  refreshLoadList(item.id);
  toast(tr(`已保存「${item.name}」`, `Saved "${item.name}"`));
});

$('delete').addEventListener('click', () => {
  if (!item.custom || !item.id) return;
  if (!confirm(tr(`删除「${item.name}」？`, `Delete "${item.name}"?`))) return;
  deleteCustomItem(item.id);
  refreshLoadList();
  loadItem(blankItem());
  toast(tr('已删除', 'Deleted'));
});

$('export').addEventListener('click', () => {
  const { custom: _custom, ...data } = item;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${item.name || 'equipment'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('share').addEventListener('click', () => {
  if (!item.name.trim()) return toast(tr('请先填写名称', 'Please enter a name first'), true);
  if (!item.parts.some((p) => p.image)) return toast(tr('至少需要一个带图片的部件', 'Needs at least one part with an image'), true);
  openShareDialog('item', item.name, () => itemPayload(structuredClone(item)));
});

$('import').addEventListener('click', () => $('import-file').click());
// 做一整套装备（方案包）的英文说明；方案包在素材工作台导入
$('share').after(templateButton('gear'));
$<HTMLInputElement>('import-file').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data && data.format === 'bone-fighter-gear-pack') {
      // 整套的方案包（图 + 属性）要先把图处理好，在素材工作台导入
      if (confirm(tr('这是装备方案包（一整套装备），要在素材工作台导入。现在过去？', 'This is a Gear Pack (a full set of gear); it has to be imported in the Asset Workbench. Go there now?'))) location.href = './assets.html#import';
      return;
    }
    const list: EquipItem[] = (Array.isArray(data) ? data : [data]).map((d) => ({
      ...sanitizeItem(d),
      id: d.id && String(d.id).startsWith('custom_') ? String(d.id) : `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      custom: true,
    }));
    for (const it of list) {
      if (!EQUIP_SLOTS.some((s) => s.id === it.slot)) throw new Error('bad slot');
      saveCustomItem(it);
    }
    refreshLoadList(list[0].id);
    loadItem(list[0]);
    toast(tr(`已导入 ${list.length} 件装备`, `Imported ${list.length} gear item${list.length === 1 ? '' : 's'}`));
  } catch {
    toast(tr('导入失败：不是有效的装备 JSON', 'Import failed: not a valid gear JSON'), true);
  }
});

// ---------------------------------------------------------------- 杂项

let toastTimer = 0;
function toast(msg: string, err = false): void {
  const t = $('toast');
  t.textContent = msg;
  t.className = err ? 'show err' : 'show';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = ''), 2200);
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

resizePreview();
// 打开时默认载入火焰王冠；它不在当前筛选里就载入筛选出的第一件
const crown = getAllItems().find((it) => it.id === 'crown_flame');
const start = crown && matchesFilter(crown) ? crown : (getAllItems().filter(matchesFilter)[0] ?? crown);
if (start) loadItem(start);
refreshLoadList(start?.id);
$<HTMLInputElement>('frame').max = String(CLIPS.idle.length);
requestAnimationFrame(tick);
