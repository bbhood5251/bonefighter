import { BODIES, bodyById } from '../data/bodies';
import { selectableKits } from '../data/kits';
import { slotItems } from '../equipment/registry';
import { isStarred, loadInventory, ownedEquip, type OwnedItem } from '../equipment/inventory';
import { MAKERS, filterMaker, makerName, makerOf } from '../equipment/makers';
import { setPref } from '../equipment/skillPrefs';
import type { RuleResult, SkillPrefs } from '../logic/skills';
import { formatSlot, ruleHow, tagName } from './skillText';
import { COSMETIC_SLOTS, EQUIP_SLOTS, GEAR_SLOT_LIST, MOODS, type EquipItem, type EquipSlot, type Loadout, type Mood } from '../equipment/types';
import { tr } from '../i18n/lang';
import { COLOR_KEYS, colorSpec, faceOf, paletteFor, parseColors, type ColorKey } from '../render/colors';
import { FACE_PARTS, defaultFace, type Face, type FacePart } from '../render/face';
import { MENU_IDLES } from '../render/menuIdle';
import { STANCES } from '../render/stances';
import { VICTORIES } from '../render/victory';
import type { Voice } from '../audio/voice';
import { mountFacePhoto, type PhotoResult } from './facePhoto';
import { mountVoicePanel } from './voicePanel';

// 主界面的「自定义角色」面板：捏脸（render/face.ts）、配色、体型、站姿、胜利动作，改了右边的角色立刻跟着变。
// 改的就是 P1 保存的那几项（和对战页配装面板里的是同一份），面板自己不存东西，交给外面存。

export interface LookState {
  /** 配色规格（里面带着自定义的脸） */
  colors: string;
  stance: string;
  victory: string;
  body: string;
  /** 技能取舍：喜好 / 放弃（规则 id） */
  prefs: SkillPrefs;
}

export interface LookHandlers {
  /** 改了任何一项 */
  onChange(next: LookState): void;
  /** 预览表情（undefined = 平时） */
  onMood(mood: Mood | undefined): void;
  /** 播一遍某个片段（胜利动作 / 待机小动作） */
  onPlay(clip: string, win: boolean): void;
  onClose(): void;
  /** 这身装备里盖住代码头的那件叫什么；face = 它是「脸」外观（可以直接摘掉），否则是带头的「躯体」。没有 = null */
  covered(): { name: string; face: boolean } | null;
  /** 传了一张图当脸（每次调整完都会来一次）：存成「脸」外观并穿上 */
  onPhoto(r: PhotoResult): void;
  /** 摘掉「脸」外观（图片脸或者别的），回到代码画的头 */
  onPhotoClear(): void;
  /** P1 现在保存的配装（每个部位穿的哪件） */
  loadout(): Loadout;
  /** 某个部位换了一件（id 空 = 不穿）：存进 P1 的配装 */
  onGear(slot: EquipSlot, id: string): void;
  /** 整套换上（套装）：代替 P1 现在的配装 */
  onLoadout(l: Loadout): void;
  /** 预览时把角色转多少度看（0 = 平时的角度） */
  onTurn(deg: number): void;
  /** 预览时先摘掉脸外观和头上的装备（只影响主界面的预览，不改配装） */
  onBare(on: boolean): void;
  /** 现在这身的喊声音色（试听自己的声音时按它变） */
  voice(): Voice;
  /** 现在这身（装备 + 站姿 + 体型 + 技能取舍）的技能判定结果 */
  skills(): RuleResult[];
  /** 管理员才有：全服停用 / 恢复一条内置技能（平衡用）。没有 = 不是管理员 */
  admin?: {
    /** 现在全服停用着的内置技能 */
    disabled(): { id: string; name: string }[];
    /** 能不能全服停用这条（内置规则才行） */
    can(id: string): boolean;
    set(id: string, off: boolean): Promise<void>;
  };
  /** 摆姿势模式（ui/poseMode.ts）：el = 打开时代替面板内容的那块；onPose = 开 / 关 */
  pose?: { el: HTMLElement; onPose(on: boolean): void };
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function mountLookPanel(root: HTMLElement, initial: LookState, handlers: LookHandlers): { set(s: LookState): void; pose(on: boolean): void; closed(): void } {
  let state = { ...initial };
  let mood: Mood | undefined;
  let bare = false;
  let turn = 0;
  /** 摆姿势模式开着：面板只剩标题栏和摆姿势的控件 */
  let posing = false;
  /** look = 外观（原来那一页），bag = 背包 */
  let tab: 'look' | 'bag' = 'look';
  /** 背包按部位筛选（空 = 全部） */
  let bagSlot: EquipSlot | '' = '';
  /** 装备按生产商筛选（空 = 全部）：外观页的装备下拉框和背包页共用 */
  let maker = '';
  const makerChips = (): string =>
    `<div class="lk-chips">${[{ id: '', name: tr('全部', 'All') }, ...MAKERS].map((m) => `<button data-maker="${m.id}" class="${maker === m.id ? 'on' : ''}">${esc(m.name)}</button>`).join('')}</div>`;
  const bindMaker = (): void =>
    root.querySelectorAll<HTMLElement>('[data-maker]').forEach((b) =>
      b.addEventListener('click', () => {
        maker = b.dataset.maker!;
        render();
      }),
    );
  const setPosing = (on: boolean): void => {
    if (on === posing || !handlers.pose) return;
    posing = on;
    handlers.pose.onPose(on);
    render();
  };
  // 图片脸的裁剪器：面板每次重画都是整个换 HTML，它单独留着，重画完再放回原位
  const photoHost = document.createElement('div');
  const photo = mountFacePhoto(photoHost, (r) => {
    // 正勾着「预览时先摘掉」的话取消掉，不然传上来的脸看不到
    if (bare) {
      bare = false;
      handlers.onBare(false);
    }
    handlers.onPhoto(r);
    render();
  });

  // 声音：和图片脸一样单独留着，录到一半面板重画也不会断
  const voiceHost = document.createElement('div');
  const voice = mountVoicePanel(voiceHost, () => handlers.voice());

  /** 现在的脸：自定义过就是它，没有就是体型原来那个头最接近的搭法（只用来标出选中项） */
  const shownFace = (): Face => {
    const shape = bodyById(state.body).shape;
    return faceOf(state.colors) ?? defaultFace(shape.female, shape.hair);
  };
  const commit = (next: Partial<LookState>): void => {
    state = { ...state, ...next };
    handlers.onChange({ ...state });
    render();
  };
  const setFace = (face: Face | undefined): void => commit({ colors: colorSpec(parseColors(state.colors), face) });

  function render(): void {
    const head = `<div class="lk-head"><button data-close>${tr('← 返回', '← Back')}</button><b>${tr('自定义角色', 'Customize Fighter')}</b>${
      handlers.pose ? `<button data-pose class="${posing ? 'on' : ''}" style="margin-left:auto" title="${tr('临时工具：定住角色手动摆姿势，截图当技能关键帧参考', 'Temporary tool: freeze the fighter and pose it by hand for skill keyframe screenshots')}">${tr('摆姿势', 'Pose')}</button>` : ''
    }</div>`;
    if (posing && handlers.pose) {
      root.innerHTML = `${head}<div data-pose-slot></div>`;
      root.querySelector('[data-pose-slot]')!.replaceWith(handlers.pose.el);
      root.querySelector('[data-close]')!.addEventListener('click', () => handlers.onClose());
      root.querySelector('[data-pose]')!.addEventListener('click', () => setPosing(false));
      return;
    }
    const owned = loadInventory();
    const tabs = `<div class="lk-tabs"><button data-tab="look" class="${tab === 'look' ? 'on' : ''}">${tr('外观', 'Look')}</button><button data-tab="bag" class="${tab === 'bag' ? 'on' : ''}">${tr('背包', 'Inventory')} (${owned.length})</button></div>`;
    if (tab === 'bag') {
      root.innerHTML = `${head}${tabs}${bagHtml(owned, handlers.loadout(), bagSlot, maker, makerChips())}`;
      bindMaker();
      root.querySelector('[data-close]')!.addEventListener('click', () => handlers.onClose());
      root.querySelector('[data-pose]')?.addEventListener('click', () => setPosing(true));
      bindTabs();
      root.querySelectorAll<HTMLElement>('[data-bag-slot]').forEach((b) =>
        b.addEventListener('click', () => {
          bagSlot = b.dataset.bagSlot as EquipSlot | '';
          render();
        }),
      );
      root.querySelectorAll<HTMLElement>('[data-wear]').forEach((b) =>
        b.addEventListener('click', () => {
          const [slot, id] = b.dataset.wear!.split('|');
          handlers.onGear(slot as EquipSlot, id);
          render();
        }),
      );
      return;
    }
    const custom = !!faceOf(state.colors);
    const cover = handlers.covered();
    const face = shownFace();
    const pal = paletteFor(0, state.colors);
    const colors = parseColors(state.colors);
    const chips = (part: FacePart, opts: readonly { id: string; name: string }[]) =>
      opts.map((o) => `<button data-face="${part}:${o.id}" class="${face[part] === o.id ? 'on' : ''}">${esc(o.name)}</button>`).join('');
    const select = (key: 'body' | 'stance' | 'victory', list: readonly { id: string; name: string; desc: string }[]) => {
      const known = list.some((o) => o.id === state[key]);
      const extra = known ? '' : `<option value="${esc(state[key])}" selected>${esc(key === 'body' ? bodyById(state[key]).name : state[key])}</option>`;
      return `<select data-pick="${key}">${extra}${list.map((o) => `<option value="${o.id}" title="${esc(o.desc)}"${o.id === state[key] ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
    };
    const worn = handlers.loadout();
    // 套装：和配装面板的「一键套用」一样，换整套装备（连脸、发型、躯体）和站姿；体型、配色不动。正好穿着哪套就显示哪套
    const kits = selectableKits(!!handlers.admin);
    const wornKit = kits.find((k) => EQUIP_SLOTS.every((s) => (k.loadout[s.id] ?? '') === (worn[s.id] ?? '')));
    const kitRow = `<div class="lk-row"><span>${tr('套装', 'Kit')}</span><select data-kit><option value="">${tr('— 自己搭配 —', '— Custom mix —')}</option>${kits
      .map((k) => `<option value="${k.id}" title="${esc(k.blurb)}"${k === wornKit ? ' selected' : ''}>${k.boss ? '👑 ' : ''}${esc(k.name)}</option>`)
      .join('')}</select></div><p class="lk-tip">${
      wornKit ? esc(wornKit.blurb) : tr('选一套就整套换上：装备、脸、发型、躯体和站姿，换完还能单独改每个部位。', 'Pick a Kit to put on the whole set: gear, face, hair, physique and stance. You can still change each slot afterwards.')
    }</p>`;
    const gearRows = (): string =>
      EQUIP_SLOTS.map((slot) => {
        // 内置装备全都列，加上爬塔拿到的强化装备和自己做的（都标 ★）
        const cur = worn[slot.id] ?? '';
        const list = filterMaker(slotItems(slot.id), maker, cur);
        const opts = list.map((it) => `<option value="${esc(it.id)}"${it.id === cur ? ' selected' : ''}>${isStarred(it) ? '★ ' : ''}${esc(it.name)}</option>`).join('');
        const none = COSMETIC_SLOTS.has(slot.id) ? tr('— 角色原来的 —', '— Default —') : tr('— 不穿 —', '— None —');
        return `<div class="lk-row"><span>${esc(slot.name)}</span><select data-gear="${slot.id}"${list.length ? '' : ' disabled'}><option value="">${list.length ? none : tr('— 还没有 —', '— None yet —')}</option>${opts}</select></div>`;
      }).join('');
    const desc = (list: readonly { id: string; desc: string }[], id: string) => esc(list.find((o) => o.id === id)?.desc ?? '');
    // 技能取舍：列出这身条件够了的技能（放弃了的也在）。谁被谁压住：普通技看引擎给的 shadowedBy，同一个指令的招看先后
    const skillRows = (): string => {
      const rows = handlers.skills().filter((r) => r.rule.grants !== 'quick_slot' && r.checks.every((c) => c.ok || c.kind === 'ban'));
      if (!rows.length) return `<p class="lk-tip">${tr('这身还没有解锁技能。', 'This build has no skills unlocked yet.')}</p>`;
      const first = new Map<string, RuleResult>();
      const key = (r: RuleResult) => (r.rule.kind === 'move' ? `m:${ruleHow(r.rule)}` : r.rule.kind === 'normal' && r.rule.replaces ? `n:${r.rule.replaces}` : '');
      for (const r of rows) if (r.ok && key(r) && !first.has(key(r))) first.set(key(r), r);
      const prefer = state.prefs.prefer ?? [];
      return rows
        .map((r) => {
          const id = r.rule.id;
          const banned = !r.ok;
          const over = banned ? undefined : (r.shadowedBy ?? (key(r) && first.get(key(r)) !== r ? first.get(key(r))!.rule : undefined));
          const rival = !!key(r) && rows.some((o) => o !== r && key(o) === key(r));
          const how = r.rule.kind === 'normal' && r.rule.replaces ? formatSlot(r.rule.replaces) : r.rule.kind === 'passive' ? tr('被动', 'Passive') : r.rule.kind === 'modifier' ? tr('加成', 'Bonus') : ruleHow(r.rule);
          const note = banned
            ? `<em class="off">${tr('已放弃', 'Abandoned')}</em>`
            : over
              ? `<em class="off">${tr(`被「${esc(over.name)}」盖住`, `Covered by “${esc(over.name)}”`)}</em>`
              : rival
                ? `<em class="on">${tr('同位置里用的是它', 'Wins its input')}</em>`
                : '';
          const adminBtn = handlers.admin?.can(id) ? `<button data-global-off="${esc(id)}" title="${tr('管理员：全服停用这条技能，所有人都解锁不了', 'Admin: disable this skill for everyone')}">${tr('全服停用', 'Disable for all')}</button>` : '';
          return `<div class="lk-skill${banned ? ' banned' : over ? ' covered' : ''}" title="${esc(r.rule.desc)}"><b>${esc(r.rule.name)}</b><kbd>${esc(how)}</kbd>${note}<span class="lk-skill-btns">${
            rival || prefer.includes(id) ? `<button data-pref="prefer:${esc(id)}" class="${prefer.includes(id) ? 'on' : ''}">${tr('喜好', 'Prefer')}</button>` : ''
          }<button data-pref="ban:${esc(id)}" class="${banned ? 'on' : ''}">${tr('放弃', 'Abandon')}</button>${adminBtn}</span></div>`;
        })
        .join('');
    };
    const offList = handlers.admin?.disabled() ?? [];
    const adminRows = handlers.admin
      ? `<div class="lk-row lk-admin"><span>${tr('全服停用', 'Disabled')}</span><div class="lk-chips">${
          offList.map((o) => `<button data-global-on="${esc(o.id)}" class="on" title="${tr('点一下恢复', 'Click to restore')}">${esc(o.name)} ✕</button>`).join('') || `<i>${tr('没有', 'None')}</i>`
        }</div></div><p class="lk-tip">${tr('管理员：上面每条技能后面的「全服停用」对所有玩家生效（和技能编辑器「内置技能规则」里的停用是同一个开关），用来做平衡。', 'Admin: “Disable for all” applies to every player (the same switch as Disabled in the skill editor’s built-in rules). Use it for balance.')}</p>`
      : '';
    root.innerHTML = `
      ${head}${tabs}
      <h3>${tr('脸', 'Face')}<small>${custom ? tr('自定义', 'Custom') : tr('体型原来的', 'Body default')}</small>${custom ? `<button data-face-reset>${tr('恢复原来的脸', 'Restore default')}</button>` : ''}</h3>
      ${cover ? `<p class="lk-warn">${tr(`这身配装带着「${esc(cover.name)}」（头的图），下面捏的脸被它盖住，对战里看不到。`, `This loadout wears “${esc(cover.name)}” (a head image), which covers the face built below.`)}<label><input type="checkbox" data-bare${bare ? ' checked' : ''}>${tr('预览时先摘掉它和头上的装备', 'Hide it and headgear in this preview')}</label></p>` : ''}
      ${FACE_PARTS.map((p) => `<div class="lk-row"><span>${esc(p.name)}</span><div class="lk-chips">${chips(p.id, p.options)}</div></div>`).join('')}
      <p class="lk-tip">${tr('表情会跟着对战变：出招皱眉咬牙，挨打闭眼，赢了笑。戴全罩头盔不画头发；这身装备换了「脸」外观（头的图）时看不到这里捏的脸。', 'Expressions follow the fight: scowl when attacking, eyes shut when hit, a smile on a win. Full helmets hide the hair; a Face cosmetic (head image) replaces this face entirely.')}</p>
      <div class="lk-row"><span>${tr('表情预览', 'Expression')}</span><div class="lk-chips"><button data-mood="" class="${mood ? '' : 'on'}">${tr('平时', 'Neutral')}</button>${MOODS.map((m) => `<button data-mood="${m.id}" class="${mood === m.id ? 'on' : ''}">${esc(m.name)}</button>`).join('')}</div></div>
      <h3>${tr('图片脸', 'Photo Face')}<button data-photo-open>${tr('上传图片当脸', 'Upload a picture')}</button>${cover?.face ? `<button data-photo-clear>${tr('摘掉', 'Remove')}</button>` : ''}</h3>
      <p class="lk-tip">${tr('照片、表情包、随手画的都行：传上来拖一拖对到圈里，就是角色的头，还能把头放大。图只存在你的存档里，联机时会发给对手。', 'A photo, a meme, a doodle: upload it, drag it into the circle and it becomes the head — you can enlarge it too. The picture lives in your save and is sent to your opponent online.')}</p>
      <div data-photo-slot></div>
      <div class="lk-row"><span>${tr('角度', 'Angle')}</span><input type="range" data-turn min="-20" max="150" step="5" value="${turn}"><output>${turn}°</output><button data-turn-reset>${tr('复位', 'Reset')}</button></div>
      <h3>${tr('衣服 · 装备', 'Clothes · Gear')}<small>${tr('和对战页配装面板是同一份', 'Same as the Loadout panel')}</small></h3>
      ${kitRow}
      <div class="lk-row"><span>${tr('生产商', 'Maker')}</span>${makerChips()}</div>
      ${gearRows()}
      <p class="lk-tip">${tr('前 7 项是装备：带属性和标签，换了会影响技能和战力，可以按生产商筛选。内置装备随便选；带 ★ 的是爬塔拿到的强化装备和自己做的装备。脸、发型、躯体只改样子，随便选，爬塔里也一直是这三项；爬塔的装备用塔里捡的，默认不显示这里的衣服。', 'The first 7 are Gear: they carry stats and tags, so changing them affects skills and Power, and you can filter them by Maker. All built-in gear is free to pick; ★ marks upgraded gear you earned in the Tower and gear you made yourself. Face, Hair and Physique are looks only, always free, and carry into the Tower; Tower fights use Tower gear, so the clothes here are not shown there by default.')}</p>
      <h3>${tr('配色', 'Colors')}${Object.keys(colors).length ? `<button data-color-reset>${tr('恢复默认', 'Reset')}</button>` : ''}</h3>
      <div class="lk-colors">${COLOR_KEYS.map((c) => `<label title="${esc(c.tip)}"><input type="color" data-color="${c.id}" value="${pal[c.id]}"><i>${esc(c.name)}</i></label>`).join('')}</div>
      <h3>${tr('体型 · 站姿 · 动作', 'Body · Stance · Poses')}</h3>
      <div class="lk-row"><span>${tr('体型', 'Body')}</span>${select('body', BODIES)}</div>
      <p class="lk-tip">${desc(BODIES, state.body)}</p>
      <div class="lk-row"><span>${tr('站姿', 'Stance')}</span>${select('stance', STANCES)}</div>
      <p class="lk-tip">${desc(STANCES, state.stance)}${tr('。站姿和体型会影响属性和能用的招式。', '. Stance and body affect stats and available moves.')}</p>
      <div class="lk-row"><span>${tr('胜利动作', 'Victory')}</span>${select('victory', VICTORIES)}<button data-play-win>${tr('看一遍', 'Play')}</button></div>
      <div class="lk-row"><span>${tr('待机动作', 'Idle')}</span><div class="lk-chips">${MENU_IDLES.map((m) => `<button data-idle="${m.clip}" title="${esc(m.desc)}">${esc(m.name)}</button>`).join('')}</div></div>
      <div data-voice-slot></div>
      <h3>${tr('技能取舍', 'Skill Picks')}<small>${tr('这身现在会的招', 'What this build knows')}</small>${state.prefs.prefer?.length || state.prefs.ban?.length ? `<button data-pref-reset>${tr('全部恢复', 'Reset')}</button>` : ''}</h3>
      <div class="lk-skills">${skillRows()}</div>
      <p class="lk-tip">${tr('喜好：几条技能抢同一个按键 / 指令时，用喜好的那条。放弃：条件够了也不要这条，按出来的是原来那个位置的招（或者被它盖住的那条）。只管你自己的角色（选预设角色时不带），联机时会告诉对手。', 'Prefer: when several skills want the same button or command, the preferred one is used. Abandon: the skill stays locked even when its conditions are met, so the input gives whatever was there before. Applies to your own fighter only (not preset fighters) and is shared with your opponent online.')}</p>
      ${adminRows}
    `;

    bindTabs();
    root.querySelector('[data-photo-slot]')!.replaceWith(photoHost);
    root.querySelector('[data-voice-slot]')!.replaceWith(voiceHost);
    root.querySelector('[data-photo-open]')!.addEventListener('click', () => photo.open());
    root.querySelector('[data-photo-clear]')?.addEventListener('click', () => {
      handlers.onPhotoClear();
      render();
    });
    root.querySelector('[data-close]')!.addEventListener('click', () => handlers.onClose());
    root.querySelector('[data-pose]')?.addEventListener('click', () => setPosing(true));
    root.querySelectorAll<HTMLElement>('[data-face]').forEach((b) =>
      b.addEventListener('click', () => {
        const [part, id] = b.dataset.face!.split(':');
        setFace({ ...shownFace(), [part]: id });
      }),
    );
    root.querySelector('[data-face-reset]')?.addEventListener('click', () => setFace(undefined));
    root.querySelector<HTMLInputElement>('[data-bare]')?.addEventListener('change', (e) => {
      bare = (e.target as HTMLInputElement).checked;
      handlers.onBare(bare);
    });
    root.querySelectorAll<HTMLElement>('[data-mood]').forEach((b) =>
      b.addEventListener('click', () => {
        mood = (b.dataset.mood || undefined) as Mood | undefined;
        handlers.onMood(mood);
        render();
      }),
    );
    const slider = root.querySelector<HTMLInputElement>('[data-turn]')!;
    const setTurn = (v: number): void => {
      turn = v;
      slider.value = String(v);
      slider.nextElementSibling!.textContent = `${v}°`;
      handlers.onTurn(v);
    };
    slider.addEventListener('input', () => setTurn(Number(slider.value)));
    root.querySelector('[data-turn-reset]')!.addEventListener('click', () => setTurn(0));
    // 拖色盘时只换颜色不重画面板（重画会把色盘关掉），松手后才重画
    root.querySelectorAll<HTMLInputElement>('input[data-color]').forEach((inp) => {
      const set = (redraw: boolean): void => {
        const cur = parseColors(state.colors);
        cur[inp.dataset.color as ColorKey] = inp.value;
        state = { ...state, colors: colorSpec(cur, faceOf(state.colors)) };
        handlers.onChange({ ...state });
        if (redraw) render();
      };
      inp.addEventListener('input', () => set(false));
      inp.addEventListener('change', () => set(true));
    });
    root.querySelector('[data-color-reset]')?.addEventListener('click', () => commit({ colors: colorSpec({}, faceOf(state.colors)) }));
    bindMaker();
    root.querySelector<HTMLSelectElement>('select[data-kit]')?.addEventListener('change', (e) => {
      const kit = kits.find((k) => k.id === (e.target as HTMLSelectElement).value);
      if (!kit) return render();
      handlers.onLoadout(structuredClone(kit.loadout));
      commit(kit.stance ? { stance: kit.stance } : {});
    });
    root.querySelectorAll<HTMLSelectElement>('select[data-gear]').forEach((sel) =>
      sel.addEventListener('change', () => {
        handlers.onGear(sel.dataset.gear as EquipSlot, sel.value);
        render();
      }),
    );
    root.querySelectorAll<HTMLSelectElement>('select[data-pick]').forEach((sel) =>
      sel.addEventListener('change', () => {
        const key = sel.dataset.pick as 'body' | 'stance' | 'victory';
        commit({ [key]: sel.value });
        if (key === 'victory') playWin();
      }),
    );
    const playWin = (): void => handlers.onPlay(VICTORIES.find((v) => v.id === state.victory)?.clip ?? VICTORIES[0].clip, true);
    root.querySelector('[data-play-win]')!.addEventListener('click', playWin);
    root.querySelectorAll<HTMLElement>('[data-idle]').forEach((b) => b.addEventListener('click', () => handlers.onPlay(b.dataset.idle!, false)));
    root.querySelectorAll<HTMLElement>('[data-pref]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = b.dataset.pref!.indexOf(':');
        const as = b.dataset.pref!.slice(0, i) as 'prefer' | 'ban';
        // 再点一下亮着的 = 取消
        commit({ prefs: setPref(state.prefs, b.dataset.pref!.slice(i + 1), b.classList.contains('on') ? null : as) });
      }),
    );
    root.querySelector('[data-pref-reset]')?.addEventListener('click', () => commit({ prefs: {} }));
    const globalSet = (id: string, off: boolean, name: string): void => {
      if (off && !confirm(tr(`全服停用「${name}」？所有玩家都会解锁不了这条技能。`, `Disable “${name}” for every player?`))) return;
      handlers.admin!.set(id, off).then(render, (e: Error) => alert(tr(`没改成：${e.message}`, `Failed: ${e.message}`)));
    };
    root.querySelectorAll<HTMLElement>('[data-global-off]').forEach((b) =>
      b.addEventListener('click', () => globalSet(b.dataset.globalOff!, true, b.closest('.lk-skill')?.querySelector('b')?.textContent ?? '')),
    );
    root.querySelectorAll<HTMLElement>('[data-global-on]').forEach((b) => b.addEventListener('click', () => globalSet(b.dataset.globalOn!, false, '')));
  }

  function bindTabs(): void {
    root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        tab = b.dataset.tab as 'look' | 'bag';
        render();
        root.scrollTop = 0;
      }),
    );
  }

  render();
  return {
    set(s: LookState): void {
      state = { ...s };
      bare = false;
      turn = 0;
      if (posing) {
        posing = false;
        handlers.pose?.onPose(false);
      }
      render();
    },
    pose: setPosing,
    /** 面板关了（不管怎么关的）：停掉麦克风 */
    closed: () => voice.stop(),
  };
}

// ---------------------------------------------------------------- 背包

const STAT_NAMES = { str: tr('力', 'STR'), agi: tr('敏', 'AGI'), end: tr('耐', 'END'), wgt: tr('重', 'WT'), mag: tr('魔', 'MAG'), tech: tr('科', 'TECH') };
const statText = (it: EquipItem): string =>
  (Object.keys(STAT_NAMES) as (keyof typeof STAT_NAMES)[])
    .map((k) => (it.stats[k] ? `${STAT_NAMES[k]} ${it.stats[k]! > 0 && k !== 'wgt' ? '+' : ''}${it.stats[k]}` : ''))
    .filter(Boolean)
    .join('　') || tr('没有属性', 'No stats');
const TIER_CLS = ['', 'lk-t1', 'lk-t2', 'lk-t3'];
const SOURCE_NAMES: Record<string, string> = { tower: tr('爬塔', 'Tower') };
const slotLabel = (slot: string) => EQUIP_SLOTS.find((s) => s.id === slot)?.name ?? slot;

function gearCard(it: EquipItem, wornId: string | undefined, tier: number, note: string): string {
  const img = it.parts[0]?.image ?? '';
  const worn = wornId === it.id;
  return `<div class="lk-card${worn ? ' worn' : ''}">
    <div class="lk-pic">${img ? `<img src="${esc(img)}" alt="">` : ''}</div>
    <div class="lk-card-body">
      <b class="${TIER_CLS[tier] ?? ''}">${esc(it.name)}</b>
      <div class="lk-card-sub">${esc(slotLabel(it.slot))} · ${esc(makerName(it))} · ${it.tags.map((t) => esc(tagName(t))).join(' ') || tr('无标签', 'No tags')}</div>
      <div class="lk-card-stats">${statText(it)}${it.carry ? tr(`　助力 ${it.carry}%`, `　Carry ${it.carry}%`) : ''}</div>
      <div class="lk-card-sub">${note}</div>
    </div>
    ${worn ? `<em class="lk-worn">${tr('穿着', 'Worn')}</em>` : `<button data-wear="${it.slot}|${esc(it.id)}">${tr('穿上', 'Wear')}</button>`}
  </div>`;
}

/** 背包页：爬塔拿到的装备，按部位和生产商筛选 */
function bagHtml(owned: readonly OwnedItem[], worn: Loadout, slot: EquipSlot | '', maker: string, makerChips: string): string {
  const order = (s: string) => EQUIP_SLOTS.findIndex((x) => x.id === s);
  const rows = owned
    .map((o) => ({ o, it: ownedEquip(o) }))
    .filter((r): r is { o: OwnedItem; it: EquipItem } => !!r.it)
    .filter((r) => !maker || makerOf(r.it) === maker)
    .sort((a, b) => order(a.it.slot) - order(b.it.slot) || b.o.tier - a.o.tier || a.it.name.localeCompare(b.it.name));
  const count = (s: string) => rows.filter((r) => r.it.slot === s).length;
  const chips = `<div class="lk-row"><span>${tr('生产商', 'Maker')}</span>${makerChips}</div><div class="lk-chips lk-bag-slots"><button data-bag-slot="" class="${slot ? '' : 'on'}">${tr('全部', 'All')} ${rows.length}</button>${GEAR_SLOT_LIST.map(
    (s) => `<button data-bag-slot="${s.id}" class="${slot === s.id ? 'on' : ''}">${esc(s.name)} ${count(s.id)}</button>`,
  ).join('')}</div>`;
  const shown = rows.filter((r) => !slot || r.it.slot === slot);
  const date = (t: number) => (t ? new Date(t).toLocaleDateString() : '');
  const list = !owned.length
    ? `<div class="lk-empty"><b>${tr('背包还是空的', 'Your Inventory is empty')}</b><p>${tr(
        '去爬塔（主菜单 → 爬塔）：一局结束时（登顶或者心扣光），这一局挑到的装备连同强化阶数都会放进这里。强化过的（+1 / +2 / 极品）之后在自定义角色和配装面板里带 ★，随时能穿。以后还会有别的拿装备的方法。',
        'Climb the Tower (main menu → Tower): when a run ends (Summit cleared or hearts lost), every item you picked in it, upgrades included, lands here. Upgraded items (+1 / +2 / Legendary) then show with a ★ in Customize Fighter and the Loadout panel, ready to wear. More ways to earn gear are coming.',
      )}</p><a class="lk-go" href="tower.html">${tr('去爬塔 →', 'Go to the Tower →')}</a></div>`
    : shown.length
      ? shown
          .map(({ o, it }) =>
            gearCard(it, worn[it.slot], o.tier, `${esc(SOURCE_NAMES[o.source] ?? o.source)} · ${date(o.got)}${o.count > 1 ? tr(` · 拿到过 ${o.count} 次`, ` · earned ${o.count}×`) : ''}`),
          )
          .join('')
      : `<p class="lk-tip">${tr('这个筛选下还没有拿到装备。', 'No gear matches this filter yet.')}</p>`;
  return `${chips}<div class="lk-bag">${list}</div><p class="lk-tip">${tr('没强化过的内置装备、自己在装备编辑器里做的装备和脸、发型、躯体不用拿，换装时直接选。', 'Built-in gear without upgrades, gear you made in the Gear Editor, and Face, Hair and Physique are always available when you change outfits.')}</p>`;
}
