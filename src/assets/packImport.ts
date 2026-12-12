import { checkPack, packImageRefs, PORTRAIT_SIZE, type GearPack, type ImageInfo, type PackPart } from '../../scripts/gear-pack-spec.mjs';
import { ApiError, api } from '../account/api';
import { refreshOnlineAssets } from '../account/onlineAssets';
import { getSession } from '../account/session';
import { openLoginDialog } from '../account/ui';
import { BODIES, bodyById, bodySpec, frameLabel } from '../data/bodies';
import { GEAR_SLOTS, type GearAsset } from '../equipment/assets';
import { buildEquipView, itemsBuild, itemsSkills, itemsStats } from '../equipment/registry';
import { POWER_BASE, powerOf, powerTip } from '../logic/power';
import { COSMETIC_SLOTS, type EquipItem } from '../equipment/types';
import { CLIPS } from '../render/animations';
import { PALETTES, drawRig } from '../render/rig';
import { lowestPoint, solvePose } from '../render/skeleton';
import { STANCES, stanceById, stancePose, stanceTurn } from '../render/stances';
import { formatCheck, formatNotation, tagName } from '../ui/skillText';
import { bindNotation } from '../data/customMoves';
import { MOVES, type MoveData } from '../data/moves';
import { STAGES as STAGES_LIST } from '../render/stage';
import { VICTORIES } from '../render/victory';
import { tr } from '../i18n/lang';
import { TEMPLATES, templateLinkHtml, templateUrl } from '../ui/templates';
import { dataUrlBytes } from './bake';
import { boneName, moodName, slotName } from './names';
import { equipPack, localAsset, packFile, packItems, packMoves, pngAlpha, readPackSource, savePackItems, type PackInput, type PackSource } from './pack';

// 导入装备方案包的界面：选文件 → 检查 + 穿在角色身上预览 → 导入（登录了就把图传到在线素材库）。

const SERVER_IMAGE_BYTES = 600 * 1024;
const SERVER_IMAGE_SIDE = 2048;
/** 没登录时图片内嵌在本机的装备里，画小一点省空间 */
const LOCAL_RES = 3;

interface Loaded {
  img: HTMLImageElement;
  info: ImageInfo;
}

const CSS = `
.pk-veil { position: fixed; inset: 0; z-index: 500; background: rgba(6, 7, 12, 0.8); display: flex; align-items: center; justify-content: center; padding: 16px; }
.pk-box { background: #14151e; border: 1px solid #3a3d4a; border-radius: 10px; width: min(1040px, 100%); max-height: 100%; overflow: auto; padding: 16px; }
.pk-box h2 { margin: 0; font-size: 16px; color: #ffd166; }
.pk-head { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
.pk-head .spacer { flex: 1; }
.pk-drop { border: 2px dashed #454a5c; border-radius: 8px; padding: 18px; text-align: center; }
.pk-drop.over { border-color: #ffd166; background: #1c1e28; }
.pk-body { display: grid; grid-template-columns: 340px 1fr; gap: 14px; margin-top: 12px; }
@media (max-width: 800px) { .pk-body { grid-template-columns: 1fr; } }
.pk-rig { width: 100%; aspect-ratio: 1; display: block; border-radius: 6px; background: #1b1d2a; }
.pk-items { display: flex; flex-direction: column; gap: 4px; margin: 8px 0; }
.pk-item { display: grid; grid-template-columns: 44px 1fr; gap: 8px; align-items: center; background: #1c1e28; border-radius: 6px; padding: 4px 8px; }
.pk-item img { max-width: 44px; max-height: 36px; justify-self: center; }
.pk-item small { display: block; color: #8b8fa3; }
.pk-msg { margin: 3px 0; padding-left: 1.4em; text-indent: -1.4em; }
.pk-msg.bad { color: #ff9a9a; }
.pk-msg.warn { color: #e6c36a; }
.pk-ok { color: #7fd6a8; }
.pk-note { color: #b9bdd0; margin: 6px 0; }
`;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('load'));
    img.src = src;
  });
}

/** 把一张图画成 w×h 的 PNG（data URL） */
function bake(img: HTMLImageElement, w: number, h: number): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/png');
}

/** 一个部件的两张图烘成 PNG：倍数取原图的（矢量图 4 倍），超过服务器的限制就往下降 */
function bakePart(part: PackPart, side: Loaded, quarter: Loaded | null, maxRes: number): { side: string; quarter: string | null; px: [number, number] } {
  const natural = side.info.vector ? 4 : side.img.naturalWidth / part.size[0];
  let k = Math.min(natural, maxRes, SERVER_IMAGE_SIDE / Math.max(part.size[0], part.size[1]));
  for (;;) {
    const px: [number, number] = [Math.max(1, Math.round(part.size[0] * k)), Math.max(1, Math.round(part.size[1] * k))];
    const a = bake(side.img, px[0], px[1]);
    const b = quarter ? bake(quarter.img, px[0], px[1]) : null;
    if (k <= 1 || (dataUrlBytes(a) <= SERVER_IMAGE_BYTES && (!b || dataUrlBytes(b) <= SERVER_IMAGE_BYTES))) return { side: a, quarter: b, px };
    k *= 0.8;
  }
}

/** 立绘烘成一张图：宽不超过 maxW，优先 WebP（照片一样的图比 PNG 小得多），超过服务器的大小限制就再缩 */
function bakeArt(img: HTMLImageElement, maxW: number): string {
  let w = Math.min(maxW, img.naturalWidth || maxW);
  for (;;) {
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round((w * PORTRAIT_SIZE[1]) / PORTRAIT_SIZE[0]);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    const webp = c.toDataURL('image/webp', 0.9);
    const url = webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
    if (w <= 240 || dataUrlBytes(url) <= SERVER_IMAGE_BYTES) return url;
    w *= 0.8;
  }
}

let open = false;

/** 打开导入方案包的窗口。onDone：导入完成后（装备库 / 在线素材库变了） */
/** 两个招式是不是同一个指令（同样的搓招 + 键，或同样的方向 + 键），而且都是地上 / 都是空中的 */
export function sameInput(a: MoveData, b: MoveData | undefined): boolean {
  if (!b || (a.stance === 'air') !== (b.stance === 'air')) return false;
  if (a.motion && b.motion) return a.motion.input === b.motion.input && a.motion.button === b.motion.button;
  if (a.command && b.command) return a.command.dir === b.command.dir && a.command.button === b.command.button;
  return false;
}

export function openPackImport(onDone: () => void): void {
  if (open) return;
  open = true;
  if (!document.getElementById('pk-style')) {
    const st = document.createElement('style');
    st.id = 'pk-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const veil = document.createElement('div');
  veil.className = 'pk-veil';
  veil.innerHTML = `
    <div class="pk-box">
      <div class="pk-head">
        <h2>${tr('导入装备方案包', 'Import Gear Pack')}</h2>
        <span class="hint">${tr('一整套装备的图、属性和标签，一次导入', 'Art, Stats and Tags for a whole set of gear, imported in one go')}</span>
        <span class="spacer"></span>
        <a href="${tr('./gear-pack/SKILL.md', templateUrl(TEMPLATES.gear.file))}" target="_blank" title="${tr('给绘图 agent 看的制作说明', 'How-to for drawing agents')}">${tr('制作说明', 'How-to')}</a>
        ${templateLinkHtml('gear')}
        <a href="${tr('./gear-pack/example.gearpack.json', templateUrl(TEMPLATES.gear.example))}" download title="${tr('一个能直接导入的样本', 'A sample you can import as-is')}">${tr('示例包', 'Sample pack')}</a>
        <button data-act="close">${tr('关闭', 'Close')}</button>
      </div>
      <div class="pk-drop">
        <div class="row" style="justify-content:center">
          <button data-act="pick" class="primary">${tr('选择文件…', 'Choose files…')}</button>
          <button data-act="pick-dir">${tr('选择文件夹…', 'Choose folder…')}</button>
        </div>
        <p class="hint" style="margin:8px 0 0">${tr('可以选：一个 .zip；一个打包好的 .gearpack.json；或者 pack.json 连同图片一起选（也可以把文件拖到这里）', 'Choose a .zip, a bundled .gearpack.json, or pack.json together with its images (you can also drop files here)')}</p>
        <input data-file type="file" multiple accept=".json,.zip,.png,.webp,.svg,.jpg,.jpeg" hidden />
        <input data-dir type="file" webkitdirectory hidden />
      </div>
      <div class="pk-body" hidden>
        <div>
          <canvas class="pk-rig" width="680" height="680"></canvas>
          <div class="row">
            <label>${tr('体型', 'Build')} <select data-body></select></label>
            <label>${tr('动作', 'Animation')} <select data-clip></select></label>
            <label><input data-play type="checkbox" checked /> ${tr('播放', 'Play')}</label>
          </div>
          <div class="row"><label style="flex:1">${tr('转身', 'Turn')} <input data-yaw type="range" min="0" max="360" step="1" value="0" /></label></div>
        </div>
        <div>
          <div data-info></div>
          <div class="pk-items" data-items></div>
          <div data-stats class="pk-note"></div>
          <div data-msgs></div>
          <div class="row"><label><input data-equip type="checkbox" checked /> ${tr('导入后穿到 1P 身上（配装、体型、站姿都换成这一套）', 'Put it on 1P after import (Loadout, Build and Stance all switch to this set)')}</label></div>
          <p data-where class="hint"></p>
          <div class="row">
            <button data-act="import" class="primary">${tr('导入', 'Import')}</button>
            <span data-progress class="hint"></span>
          </div>
          <div data-done hidden class="pk-ok"></div>
        </div>
      </div>
      <p data-error class="pk-msg bad" hidden></p>
    </div>`;
  document.body.appendChild(veil);
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => veil.querySelector<T>(sel)!;
  const body = q('.pk-body');
  const rig = q<HTMLCanvasElement>('.pk-rig');
  const rctx = rig.getContext('2d')!;
  const selBody = q<HTMLSelectElement>('[data-body]');
  const selClip = q<HTMLSelectElement>('[data-clip]');
  const btnImport = q<HTMLButtonElement>('[data-act="import"]');
  selBody.innerHTML = BODIES.map((b) => `<option value="${b.id}">${b.name}</option>`).join('');
  selClip.innerHTML = ['idle', 'walk', 's_lp', 's_hp', 's_hk', 'crouch', 'sp_spinkick'].filter((c) => CLIPS[c]).map((c) => `<option>${c}</option>`).join('');

  let src: PackSource | null = null;
  let pack: GearPack | null = null;
  /** 预览用的体型规格：下拉选的体型 + 方案写的体格 */
  const bodyOf = () => bodySpec(selBody.value, pack?.size, pack?.girth);
  let loaded = new Map<string, Loaded>();
  let urls: string[] = [];
  let preview: EquipItem[] = [];
  let frame = 0;
  let alive = true;
  let busy = false;

  const fail = (msg: string) => {
    const el = q('[data-error]');
    el.hidden = !msg;
    el.textContent = msg;
  };

  function close(): void {
    if (busy) return;
    alive = false;
    open = false;
    for (const u of urls) URL.revokeObjectURL(u);
    veil.remove();
  }

  function draw(): void {
    if (!alive) return;
    requestAnimationFrame(draw);
    if (!pack) return;
    const W = 340;
    const ground = 300;
    const scale = rig.width / W;
    rctx.setTransform(scale, 0, 0, scale, 0, 0);
    rctx.clearRect(0, 0, W, W);
    rctx.fillStyle = '#2a2433';
    rctx.fillRect(0, ground, W, W - ground);
    const st = stanceById(pack.stance ?? 'karate');
    const clip = selClip.value;
    if (q<HTMLInputElement>('[data-play]').checked) frame = (frame + 0.5) % Math.max(1, CLIPS[clip]?.length ?? 60);
    const pose = stancePose(st, clip, frame);
    const sk = solvePose(pose);
    const yaw = stanceTurn(st, clip, frame, pose.yaw ?? 0) + Number(q<HTMLInputElement>('[data-yaw]').value);
    rctx.save();
    rctx.translate(W / 2, ground);
    rctx.scale(1.6, 1.6);
    rctx.translate(pose.rootX ?? 0, -lowestPoint(sk) + (pose.rootY ?? 0));
    drawRig(rctx, sk, PALETTES[0], preview.length ? buildEquipView(preview) : null, { yaw, body: bodyById(bodyOf()).shape, rim: 0.55, tick: (performance.now() * 60) / 1000 });
    rctx.restore();
  }

  function renderStats(): void {
    if (!pack) return;
    const s = itemsStats(preview, bodyOf());
    const own = packMoves(pack);
    const report = itemsSkills(preview, own, pack.stance, bodyOf()).report;
    const names = [...new Set(report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.name))];
    q('[data-stats]').innerHTML = '';
    const p1 = document.createElement('div');
    p1.textContent = tr(
      `全套属性（${[bodyById(bodyOf()).name + '体型', frameLabel(bodyById(bodyOf()))].filter(Boolean).join(' · ')}）：力 ${s.str} / 敏 ${s.agi} / 耐 ${s.end} / 魔 ${s.mag ?? 10}${s.tech ? ` / 科 ${s.tech}` : ''} / 重量 ${s.wgt}`,
      `Total Stats (${[`${bodyById(bodyOf()).name} build`, frameLabel(bodyById(bodyOf()))].filter(Boolean).join(' · ')}): STR ${s.str} / AGI ${s.agi} / END ${s.end} / MAG ${s.mag ?? 10}${s.tech ? ` / TECH ${s.tech}` : ''} / Weight ${s.wgt}`,
    );
    const p2 = document.createElement('div');
    p2.textContent = names.length
      ? tr(`解锁的招式（${names.length}）：${names.join('、')}`, `Unlocked moves (${names.length}): ${names.join(', ')}`)
      : tr('这一套没有解锁任何招式（看标签和属性够不够）', 'This set unlocks no moves (check whether its Tags and Stats are enough)');
    const pw = powerOf(itemsBuild(preview, own, undefined, pack.stance, bodyOf()));
    const p3 = document.createElement('div');
    p3.textContent = tr(
      `战力 ${pw.total}（${pw.parts.map((x) => `${x.label} ${x.score}`).join(' · ')}；光着身子的标准角色是 ${POWER_BASE}）`,
      `Power ${pw.total} (${pw.parts.map((x) => `${x.label} ${x.score}`).join(' · ')}; a standard fighter with no gear is ${POWER_BASE})`,
    );
    p3.title = powerTip(pw);
    q('[data-stats]').append(p1, p2, p3);
    // 这一套自带的招式：怎么出、要穿几件、现在解锁了没有
    if (own.length) {
      const p4 = document.createElement('div');
      const list = own
        .map((c) => {
          const r = report.find((x) => x.rule.id === c.id);
          const pm = pack!.moves!.find((m) => m.id === c.id)!;
          const how = c.bind.kind === 'slot' ? tr(`换掉 ${c.bind.slot}`, `replaces ${c.bind.slot}`) : formatNotation(bindNotation(c.bind));
          // 和这一套本来会的招指令一样：两个只出得来一个，提醒换一个
          const clash = report.find((x) => x.ok && !x.shadowedBy && x.rule.id !== c.id && x.rule.grants && sameInput(c.move, own.find((o) => o.id === x.rule.grants)?.move ?? MOVES[x.rule.grants]));
          return tr(
            `${c.move.name}（${how}，穿 ${pm.pieces} 件${r?.ok ? '' : '，现在还没解锁：' + r?.checks.filter((k) => !k.ok).map(formatCheck).join('、')}${clash ? `，⚠ 和「${clash.rule.name}」的指令一样，换一个 input` : ''}）`,
            `${c.move.name} (${how}, wear ${pm.pieces} pieces${r?.ok ? '' : ', not unlocked yet: ' + r?.checks.filter((k) => !k.ok).map(formatCheck).join(', ')}${clash ? `, ⚠ same input as "${clash.rule.name}", pick another input` : ''})`,
          );
        });
      p4.textContent = tr(`自带招式（${own.length}）：${list.join('；')}`, `Own moves (${own.length}): ${list.join('; ')}`);
      q('[data-stats]').append(p4);
    }
    const extra = [
      pack.tagline && tr(`定位：${pack.tagline}`, `Role: ${pack.tagline}`),
      pack.colors && tr(`配色：${pack.colors}`, `Colors: ${pack.colors}`),
      pack.victory && tr(`胜利动作：${VICTORIES.find((v) => v.id === pack!.victory)?.name}`, `Victory Pose: ${VICTORIES.find((v) => v.id === pack!.victory)?.name}`),
      pack.stage && tr(`舞台：${STAGES_LIST.find((s) => s.id === pack!.stage)?.name}`, `Stage: ${STAGES_LIST.find((s) => s.id === pack!.stage)?.name}`),
    ].filter(Boolean);
    if (extra.length || pack.blurb) {
      const p5 = document.createElement('div');
      p5.textContent = [...extra, pack.blurb && tr(`简介：${pack.blurb}`, `About: ${pack.blurb}`)].filter(Boolean).join(' · ');
      q('[data-stats]').append(p5);
    }
  }

  async function load(inputs: PackInput[]): Promise<void> {
    fail('');
    q('[data-done]').hidden = true;
    q('[data-progress]').textContent = '';
    try {
      const next = await readPackSource(inputs);
      for (const u of urls) URL.revokeObjectURL(u);
      urls = [];
      const got = new Map<string, Loaded>();
      await Promise.all(
        packImageRefs(next.raw).map(async (ref) => {
          const f = packFile(next, ref);
          if (!f) return;
          const url = typeof f === 'string' ? f : URL.createObjectURL(f);
          if (typeof f !== 'string') urls.push(url);
          const type = typeof f === 'string' ? (/^data:([^;]+)/.exec(f)?.[1] ?? '') : f.type;
          try {
            const img = await loadImage(url);
            if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) return;
            const alpha = typeof f !== 'string' && type === 'image/png' ? pngAlpha(new Uint8Array(await f.slice(0, 32).arrayBuffer())) : type === 'image/jpeg' ? false : undefined;
            got.set(ref, { img, info: { w: img.naturalWidth, h: img.naturalHeight, vector: type === 'image/svg+xml', ...(alpha === undefined ? {} : { alpha }) } });
          } catch {
            // 读不了的图：检查时会报「找不到」
          }
        }),
      );
      const res = checkPack(next.raw, GEAR_SLOTS, (ref) => got.get(ref)?.info ?? null, MOVES);
      src = next;
      loaded = got;
      pack = res.pack;
      // 预览：读得到图的部件都挂上（原图直接用，不用等烘好）
      const usable: GearPack = { ...pack, items: pack.items.map((it) => ({ ...it, parts: it.parts.filter((p) => loaded.has(p.side)) })).filter((it) => it.parts.length) };
      preview = packItems(usable, (p) => {
        const s = loaded.get(p.side)!;
        const qv = p.quarter ? loaded.get(p.quarter) : undefined;
        return localAsset(p, s.img.src, qv?.img.src ?? null, [s.info.w, s.info.h]);
      }, (p) => Object.fromEntries((p.faces ?? []).filter((f) => loaded.has(f.ref)).map((f) => [f.mood, loaded.get(f.ref)!.img.src])), undefined, (p) => (p.frames ?? []).filter((f) => loaded.has(f.ref)).map((f) => loaded.get(f.ref)!.img.src), (p) => Object.fromEntries((p.worn ?? []).filter((f) => loaded.has(f.ref)).map((f) => [f.key, loaded.get(f.ref)!.img.src])));
      render(res.problems, res.warnings);
    } catch (e) {
      body.hidden = true;
      fail(e instanceof Error ? e.message : tr('读不了这些文件', "Couldn't read these files"));
    }
  }

  function render(problems: string[], warnings: string[]): void {
    if (!pack) return;
    body.hidden = false;
    selBody.value = pack.body ?? 'standard';
    const info = q('[data-info]');
    info.innerHTML = '<b style="font-size:15px"></b> <span class="hint"></span><p class="pk-note"></p>';
    info.querySelector('b')!.textContent = pack.name;
    const stance = STANCES.find((s) => s.id === pack!.stance);
    info.querySelector('span')!.textContent = [pack.id, pack.author && tr(`作者 ${pack.author}`, `by ${pack.author}`), pack.style, pack.body && tr(`体型 ${bodyById(pack.body).name}`, `Build ${bodyById(pack.body).name}`), frameLabel(bodyById(bodySpec('standard', pack.size, pack.girth))), stance && tr(`站姿 ${stance.name}`, `Stance ${stance.name}`)].filter(Boolean).join(' · ');
    info.querySelector('p')!.textContent = pack.note;
    // 立绘：放在说明下面看一眼
    const artSrc = pack.portrait ? loaded.get(pack.portrait.ref)?.img.src : undefined;
    if (artSrc) {
      const art = document.createElement('img');
      art.src = artSrc;
      art.alt = tr('立绘', 'Portrait');
      art.title = tr('立绘：选人界面和胜利画面上用', 'Portrait: shown on character select and the victory screen');
      art.style.cssText = 'float:right;width:84px;height:112px;object-fit:cover;border-radius:6px;border:1px solid #3a3f55;margin:0 0 6px 10px';
      info.prepend(art);
    }
    const host = q('[data-items]');
    host.innerHTML = '';
    for (const it of pack.items) {
      const row = document.createElement('div');
      row.className = 'pk-item';
      row.innerHTML = '<img alt="" /><span><b></b><small></small></span>';
      const thumb = loaded.get(it.parts[0]?.quarter ?? '') ?? loaded.get(it.parts[0]?.side ?? '');
      if (thumb) row.querySelector('img')!.src = thumb.img.src;
      row.querySelector('b')!.textContent = `${slotName(it.slot)} · ${it.name}`;
      const st = it.stats;
      const moods = it.parts.flatMap((p) => p.faces ?? []).map((f) => moodName(f.mood)).join(' ');
      const frames = Math.max(...it.parts.map((p) => (p.frames?.length ?? 0) + (p.frames?.length ? 1 : 0)));
      const faceNote =
        (it.parts.some((p) => p.faces?.length) ? (it.slot === 'face' || it.slot === 'skin' ? tr(` · 表情 ${moods}`, ` · Expressions ${moods}`) : tr(` · 状态图 ${moods}`, ` · State images ${moods}`)) : '') +
        (it.parts.some((p) => p.frames?.length) ? tr(` · 动图 ${frames} 帧`, ` · Animated, ${frames} frames`) : '');
      const bones = it.parts.map((p) => boneName(p.bone)).join(' + ');
      row.querySelector('small')!.textContent = COSMETIC_SLOTS.has(it.slot)
        ? tr(`只改样子，不带属性 · ${bones}${faceNote}`, `Cosmetic only, no Stats · ${bones}${faceNote}`)
        : tr(
            `力 ${st.str} 敏 ${st.agi} 耐 ${st.end}${st.mag ? ` 魔 ${st.mag}` : ''}${st.tech ? ` 科 ${st.tech}` : ''} 重 ${st.wgt} · ${it.tags.map(tagName).join(' ') || '无标签'} · ${bones}`,
            `STR ${st.str} AGI ${st.agi} END ${st.end}${st.mag ? ` MAG ${st.mag}` : ''}${st.tech ? ` TECH ${st.tech}` : ''} Weight ${st.wgt} · ${it.tags.map(tagName).join(' ') || 'No tags'} · ${bones}`,
          );
      host.appendChild(row);
    }
    renderStats();
    const msgs = q('[data-msgs]');
    msgs.innerHTML = '';
    const line = (cls: string, text: string) => {
      const p = document.createElement('p');
      p.className = `pk-msg ${cls}`;
      p.textContent = text;
      msgs.appendChild(p);
    };
    if (pack.missing.length) line('warn', tr(`! 没做的部位：${pack.missing.map((s) => slotName(s)).join('、')}（导入后这些部位空着）`, `! Missing slots: ${pack.missing.map((s) => slotName(s)).join(', ')} (left empty after import)`));
    for (const p of problems) line('bad', `✗ ${p}`);
    for (const w of warnings) line('warn', `! ${w}`);
    if (problems.length) line('bad', tr(`有 ${problems.length} 个问题要先改好才能导入（把上面这些发给做这个包的人 / agent）`, `${problems.length} problem(s) must be fixed before importing (send the list above to whoever made this pack / the agent)`));
    btnImport.disabled = problems.length > 0;
    const s = getSession();
    q('[data-where]').textContent = s
      ? tr(`登录为 ${s.name}：图片上传到在线素材库，装备存进你的账户；联机时对方也看得到。再导入同一个包是覆盖。`, `Logged in as ${s.name}: images upload to the online Asset Library and the gear is saved to your Account; opponents see it Online too. Importing the same pack again overwrites it.`)
      : tr(`没有登录：图片缩到 ${LOCAL_RES} 倍、存在这个浏览器里，换台电脑就没有了。先登录再导入，图片会传到在线素材库。`, `Not logged in: images are scaled to ${LOCAL_RES}× and kept in this browser, so they won't be on other computers. Log in before importing to upload the images to the online Asset Library.`);
  }

  async function run(): Promise<void> {
    if (!pack || !src || busy) return;
    const p0 = pack;
    busy = true;
    btnImport.disabled = true;
    fail('');
    const progress = q('[data-progress]');
    const logged = !!getSession();
    const parts = p0.items.flatMap((it) => it.parts.map((part) => ({ it, part })));
    const assets = new Map<string, GearAsset>();
    const faceUrls = new Map<string, string>();
    try {
      let n = 0;
      for (const { it, part } of parts) {
        n++;
        progress.textContent = tr(`${logged ? '上传' : '处理'} ${n} / ${parts.length}：${it.name}`, `${logged ? 'Uploading' : 'Processing'} ${n} / ${parts.length}: ${it.name}`);
        const side = loaded.get(part.side)!;
        const quarter = part.quarter ? (loaded.get(part.quarter) ?? null) : null;
        const baked = bakePart(part, side, quarter, logged ? Infinity : LOCAL_RES);
        // 表情图：烘成和侧面图一样大；登录了就各传成一份素材（用它的侧面图地址），没登录就内嵌
        for (const f of part.faces ?? []) {
          const img = bake(loaded.get(f.ref)!.img, baked.px[0], baked.px[1]);
          if (!logged) {
            faceUrls.set(f.assetId, img);
            continue;
          }
          const r = await api<{ asset: GearAsset }>('PUT', `/api/assets/${f.assetId}`, {
            name: `${it.name} · ${moodName(f.mood)}`,
            bone: part.bone,
            style: p0.style || p0.name,
            tags: [p0.id, 'face'],
            ...(part.custom ? { size: part.size, pivot: part.pivot } : {}),
            side: img,
            quarter: null,
          }, 30000);
          faceUrls.set(f.assetId, r.asset.side);
        }
        // 动图的每一帧、破损图 / 崩坏图：和表情图一样烘成侧面图那么大，各传成一份素材
        const extras = [...(part.frames ?? []).map((f, i) => ({ ...f, label: tr(`动图 ${i + 2}`, `Frame ${i + 2}`), tag: 'frame' })), ...(part.worn ?? []).map((f) => ({ ...f, label: f.key === 'damaged' ? tr('破损', 'Damaged') : tr('崩坏', 'Broken'), tag: 'worn' }))];
        for (const f of extras) {
          const img = bake(loaded.get(f.ref)!.img, baked.px[0], baked.px[1]);
          if (!logged) {
            faceUrls.set(f.assetId, img);
            continue;
          }
          const r = await api<{ asset: GearAsset }>('PUT', `/api/assets/${f.assetId}`, {
            name: `${it.name} · ${f.label}`,
            bone: part.bone,
            style: p0.style || p0.name,
            tags: [p0.id, f.tag],
            ...(part.custom ? { size: part.size, pivot: part.pivot } : {}),
            side: img,
            quarter: null,
          }, 30000);
          faceUrls.set(f.assetId, r.asset.side);
        }
        if (!logged) {
          assets.set(part.assetId, localAsset(part, baked.side, baked.quarter, baked.px));
          continue;
        }
        const r = await api<{ asset: GearAsset }>('PUT', `/api/assets/${part.assetId}`, {
          name: `${it.name}${it.parts.length > 1 ? ` · ${boneName(part.bone)}` : ''}`,
          bone: part.bone,
          style: p0.style || p0.name,
          tags: [p0.id, ...it.tags],
          ...(part.custom ? { size: part.size, pivot: part.pivot } : {}),
          ...(part.thrusters ? { thrusters: part.thrusters } : {}),
          side: baked.side,
          quarter: baked.quarter,
        }, 30000);
        assets.set(part.assetId, r.asset);
      }
      // 立绘：登录了传成一份素材（借用头的插槽，画布登记成 3:4），没登录缩小后内嵌
      let art: string | undefined;
      const artImg = p0.portrait ? loaded.get(p0.portrait.ref)?.img : undefined;
      if (p0.portrait && artImg) {
        progress.textContent = tr(`${logged ? '上传' : '处理'}立绘`, `${logged ? 'Uploading' : 'Processing'} portrait`);
        const baked = bakeArt(artImg, logged ? 900 : 360);
        if (!logged) art = baked;
        else {
          const r = await api<{ asset: GearAsset }>('PUT', `/api/assets/${p0.portrait.assetId}`, {
            name: `${p0.name} · ${tr('立绘', 'Portrait')}`,
            bone: 'head',
            style: p0.style || p0.name,
            tags: [p0.id, 'portrait'],
            size: PORTRAIT_SIZE,
            pivot: [PORTRAIT_SIZE[0] / 2, PORTRAIT_SIZE[1]],
            side: baked,
            quarter: null,
          }, 30000);
          art = r.asset.side;
        }
      }
      const items = packItems(p0, (p) => assets.get(p.assetId)!, (p) => Object.fromEntries((p.faces ?? []).filter((f) => faceUrls.has(f.assetId)).map((f) => [f.mood, faceUrls.get(f.assetId)!])), art, (p) => (p.frames ?? []).filter((f) => faceUrls.has(f.assetId)).map((f) => faceUrls.get(f.assetId)!), (p) => Object.fromEntries((p.worn ?? []).filter((f) => faceUrls.has(f.assetId)).map((f) => [f.key, faceUrls.get(f.assetId)!])));
      try {
        savePackItems(items, packMoves(p0));
      } catch {
        throw new Error(
          logged
            ? tr('装备存不下：浏览器存储空间不足', "Couldn't save the gear: browser storage is full")
            : tr('装备存不下：浏览器存储空间不足。登录后再导入（图片传到服务器，装备里只存地址）', "Couldn't save the gear: browser storage is full. Log in and import again (images go to the server and the gear only stores their URLs)"),
        );
      }
      if (q<HTMLInputElement>('[data-equip]').checked) equipPack(p0);
      if (logged) await refreshOnlineAssets(6000);
      progress.textContent = '';
      const done = q('[data-done]');
      done.hidden = false;
      done.innerHTML = '';
      const equipped = q<HTMLInputElement>('[data-equip]').checked;
      done.append(
        tr(
          `✓ 已导入「${p0.name}」${items.length} 件装备${equipped ? '，并穿到了 1P 身上' : '（在配装面板里带 ★ 的就是）'}。 `,
          `✓ Imported "${p0.name}": ${items.length} gear${equipped ? ', now worn by 1P' : ' (marked ★ in the Loadout panel)'}. `,
        ),
      );
      for (const [href, text] of [['./play.html?mode=training', tr('去训练场试试', 'Try it in Training')], ['./editor.html', tr('装备编辑器里微调', 'Fine-tune in the Gear Editor')]]) {
        const a = document.createElement('a');
        a.href = href;
        a.textContent = text;
        done.append(a, ' ');
      }
      onDone();
    } catch (e) {
      progress.textContent = '';
      const msg = e instanceof ApiError || e instanceof Error ? e.message : tr('导入失败', 'Import failed');
      fail(
        e instanceof ApiError && e.status === 403
          ? tr(`${msg}（这个方案包的 id「${p0.id}」和别人的撞了：改 pack.json 里的 id 再导入）`, `${msg} (this Gear Pack's id "${p0.id}" clashes with someone else's: change the id in pack.json and import again)`)
          : e instanceof ApiError && e.status === 401
            ? tr('登录过期了，重新登录再导入', 'Your login expired. Log in again and import')
            : msg,
      );
    } finally {
      busy = false;
      btnImport.disabled = false;
    }
  }

  const fileInput = q<HTMLInputElement>('[data-file]');
  const dirInput = q<HTMLInputElement>('[data-dir]');
  const take = (list: FileList | null | undefined) => {
    const files = [...(list ?? [])];
    if (files.length) void load(files.map((f) => ({ name: f.webkitRelativePath || f.name, blob: f })));
  };
  for (const input of [fileInput, dirInput]) {
    input.addEventListener('change', () => {
      take(input.files);
      input.value = '';
    });
  }
  const drop = q('.pk-drop');
  veil.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  veil.addEventListener('dragleave', () => drop.classList.remove('over'));
  veil.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    take(e.dataTransfer?.files);
  });
  veil.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'pick') fileInput.click();
    else if (act === 'pick-dir') dirInput.click();
    else if (act === 'import') {
      if (!getSession() && !window.confirm(tr('没有登录：图片会存在这个浏览器里（换台电脑就没有了）。\n\n确定 = 就这样导入；取消 = 先去登录', "Not logged in: images will be kept in this browser (they won't be on other computers).\n\nOK = import anyway; Cancel = log in first"))) openLoginDialog();
      else void run();
    }
  });
  selBody.addEventListener('change', renderStats);
  requestAnimationFrame(draw);
}
