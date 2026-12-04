import { BODIES, bodyById } from '../data/bodies';
import { slotItems } from '../equipment/registry';
import { COSMETIC_SLOTS, EQUIP_SLOTS, MOODS, type EquipSlot, type Loadout, type Mood } from '../equipment/types';
import { tr } from '../i18n/lang';
import { COLOR_KEYS, colorSpec, faceOf, paletteFor, parseColors, type ColorKey } from '../render/colors';
import { FACE_PARTS, defaultFace, type Face, type FacePart } from '../render/face';
import { MENU_IDLES } from '../render/menuIdle';
import { STANCES } from '../render/stances';
import { VICTORIES } from '../render/victory';
import { mountFacePhoto, type PhotoResult } from './facePhoto';

// 主界面的「自定义角色」面板：捏脸（render/face.ts）、配色、体型、站姿、胜利动作，改了右边的角色立刻跟着变。
// 改的就是 P1 保存的那几项（和对战页配装面板里的是同一份），面板自己不存东西，交给外面存。

export interface LookState {
  /** 配色规格（里面带着自定义的脸） */
  colors: string;
  stance: string;
  victory: string;
  body: string;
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
  /** 预览时把角色转多少度看（0 = 平时的角度） */
  onTurn(deg: number): void;
  /** 预览时先摘掉脸外观和头上的装备（只影响主界面的预览，不改配装） */
  onBare(on: boolean): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function mountLookPanel(root: HTMLElement, initial: LookState, handlers: LookHandlers): { set(s: LookState): void } {
  let state = { ...initial };
  let mood: Mood | undefined;
  let bare = false;
  let turn = 0;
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
    const gearRows = (): string =>
      EQUIP_SLOTS.map((slot) => {
        const list = slotItems(slot.id);
        const cur = worn[slot.id] ?? '';
        const opts = list.map((it) => `<option value="${esc(it.id)}"${it.id === cur ? ' selected' : ''}>${it.custom ? '★ ' : ''}${esc(it.name)}</option>`).join('');
        const none = COSMETIC_SLOTS.has(slot.id) ? tr('— 角色原来的 —', '— Default —') : tr('— 不穿 —', '— None —');
        return `<div class="lk-row"><span>${esc(slot.name)}</span><select data-gear="${slot.id}"${list.length ? '' : ' disabled'}><option value="">${list.length ? none : tr('— 还没有 —', '— None yet —')}</option>${opts}</select></div>`;
      }).join('');
    const desc = (list: readonly { id: string; desc: string }[], id: string) => esc(list.find((o) => o.id === id)?.desc ?? '');
    root.innerHTML = `
      <div class="lk-head"><button data-close>${tr('← 返回', '← Back')}</button><b>${tr('自定义角色', 'Customize Fighter')}</b></div>
      <h3>${tr('脸', 'Face')}<small>${custom ? tr('自定义', 'Custom') : tr('体型原来的', 'Body default')}</small>${custom ? `<button data-face-reset>${tr('恢复原来的脸', 'Restore default')}</button>` : ''}</h3>
      ${cover ? `<p class="lk-warn">${tr(`这身配装带着「${esc(cover.name)}」（头的图），下面捏的脸被它盖住，对战里看不到。`, `This loadout wears “${esc(cover.name)}” (a head image), which covers the face built below.`)}<label><input type="checkbox" data-bare${bare ? ' checked' : ''}>${tr('预览时先摘掉它和头上的装备', 'Hide it and headgear in this preview')}</label></p>` : ''}
      ${FACE_PARTS.map((p) => `<div class="lk-row"><span>${esc(p.name)}</span><div class="lk-chips">${chips(p.id, p.options)}</div></div>`).join('')}
      <p class="lk-tip">${tr('表情会跟着对战变：出招皱眉咬牙，挨打闭眼，赢了笑。戴全罩头盔不画头发；这身装备换了「脸」外观（头的图）时看不到这里捏的脸。', 'Expressions follow the fight: scowl when attacking, eyes shut when hit, a smile on a win. Full helmets hide the hair; a Face cosmetic (head image) replaces this face entirely.')}</p>
      <div class="lk-row"><span>${tr('表情预览', 'Expression')}</span><div class="lk-chips"><button data-mood="" class="${mood ? '' : 'on'}">${tr('平时', 'Neutral')}</button>${MOODS.map((m) => `<button data-mood="${m.id}" class="${mood === m.id ? 'on' : ''}">${esc(m.name)}</button>`).join('')}</div></div>
      <h3>${tr('图片脸', 'Photo Face')}<button data-photo-open>${tr('上传图片当脸', 'Upload a picture')}</button>${cover?.face ? `<button data-photo-clear>${tr('摘掉', 'Remove')}</button>` : ''}</h3>
      <p class="lk-tip">${tr('照片、表情包、随手画的都行：传上来拖一拖对到圈里，就是角色的头，还能把头放大。图只存在你的存档里，联机时会发给对手。', 'A photo, a meme, a doodle: upload it, drag it into the circle and it becomes the head — you can enlarge it too. The picture lives in your save and is sent to your opponent online.')}</p>
      <div data-photo-slot></div>
      <div class="lk-row"><span>${tr('角度', 'Angle')}</span><input type="range" data-turn min="-180" max="180" step="5" value="${turn}"><output>${turn}°</output><button data-turn-reset>${tr('复位', 'Reset')}</button></div>
      <h3>${tr('衣服 · 装备', 'Clothes · Gear')}<small>${tr('和对战页配装面板是同一份', 'Same as the Loadout panel')}</small></h3>
      ${gearRows()}
      <p class="lk-tip">${tr('前 7 项是装备：带属性和标签，换了会影响技能和战力。脸、发型、躯体只改样子，爬塔里也一直是这三项；爬塔的装备用塔里捡的，默认不显示这里的衣服。', 'The first 7 are Gear: they carry stats and tags, so changing them affects skills and Power. Face, Hair and Physique are looks only and carry into the Tower; Tower fights use Tower gear, so the clothes here are not shown there by default.')}</p>
      <h3>${tr('配色', 'Colors')}${Object.keys(colors).length ? `<button data-color-reset>${tr('恢复默认', 'Reset')}</button>` : ''}</h3>
      <div class="lk-colors">${COLOR_KEYS.map((c) => `<label title="${esc(c.tip)}"><input type="color" data-color="${c.id}" value="${pal[c.id]}"><i>${esc(c.name)}</i></label>`).join('')}</div>
      <h3>${tr('体型 · 站姿 · 动作', 'Body · Stance · Poses')}</h3>
      <div class="lk-row"><span>${tr('体型', 'Body')}</span>${select('body', BODIES)}</div>
      <p class="lk-tip">${desc(BODIES, state.body)}</p>
      <div class="lk-row"><span>${tr('站姿', 'Stance')}</span>${select('stance', STANCES)}</div>
      <p class="lk-tip">${desc(STANCES, state.stance)}${tr('。站姿和体型会影响属性和能用的招式。', '. Stance and body affect stats and available moves.')}</p>
      <div class="lk-row"><span>${tr('胜利动作', 'Victory')}</span>${select('victory', VICTORIES)}<button data-play-win>${tr('看一遍', 'Play')}</button></div>
      <div class="lk-row"><span>${tr('待机动作', 'Idle')}</span><div class="lk-chips">${MENU_IDLES.map((m) => `<button data-idle="${m.clip}" title="${esc(m.desc)}">${esc(m.name)}</button>`).join('')}</div></div>
    `;

    root.querySelector('[data-photo-slot]')!.replaceWith(photoHost);
    root.querySelector('[data-photo-open]')!.addEventListener('click', () => photo.open());
    root.querySelector('[data-photo-clear]')?.addEventListener('click', () => {
      handlers.onPhotoClear();
      render();
    });
    root.querySelector('[data-close]')!.addEventListener('click', () => handlers.onClose());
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
  }

  render();
  return {
    set(s: LookState): void {
      state = { ...s };
      bare = false;
      turn = 0;
      render();
    },
  };
}
