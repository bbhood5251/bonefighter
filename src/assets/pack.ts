import { normRef, packSetTag, type GearPack, type PackPart } from '../../scripts/gear-pack-spec.mjs';
import { sanitizeCustomMove, type CustomMove } from '../data/customMoves';
import { MOVES, type MoveData } from '../data/moves';
import { loadColors, saveColors } from '../render/colors';
import { saveStagePref } from '../render/stage';
import { loadVictories, saveVictories } from '../render/victory';
import { dataKey, noteLocalChange } from '../account/session';
import { bodyById, bodySpec, loadBodies, saveBodies } from '../data/bodies';
import { assetPart, type GearAsset } from '../equipment/assets';
import { loadLoadouts, saveCustomItem, saveCustomMove, saveLoadouts } from '../equipment/registry';
import { COSMETIC_SLOTS, type EquipItem, type EquipPart, type Loadout } from '../equipment/types';
import { tr } from '../i18n/lang';
import { unzip } from './zip';

// 装备方案包的导入（和画面无关的部分）：把选的文件读成「pack.json + 图片」，把检查过的方案包变成装备、穿到角色身上。
// 格式和检查在 scripts/gear-pack-spec.mjs（命令行脚本也用）。

export interface PackInput {
  /** 文件名；选文件夹时是带文件夹的相对路径 */
  name: string;
  blob: Blob;
}

export interface PackSource {
  /** pack.json 的内容（还没检查） */
  raw: unknown;
  /** 包里的图：相对路径 → 文件，或者内嵌的 data URL */
  files: Map<string, Blob | string>;
}

const MIME: Record<string, string> = { png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const extOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const dirOf = (name: string) => (name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '');

function parse(text: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error(tr('pack.json 不是合法的 JSON', 'pack.json is not valid JSON'));
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(tr('这不是装备方案包（如果是装备编辑器导出的 JSON，请到装备编辑器里导入）', "This isn't a Gear Pack (if it's JSON exported from the Gear Editor, import it in the Gear Editor)"));
  return v as Record<string, unknown>;
}

/**
 * 把选的文件读成方案包。三种给法都行：
 * 一个 zip（pack.json + 图，可以整个套在一层文件夹里）；一个打包好的 .json（图内嵌在 files 里）；
 * 或者 pack.json 和图片一起选（选整个文件夹也行）
 */
export async function readPackSource(inputs: readonly PackInput[]): Promise<PackSource> {
  let list = inputs.map((f) => ({ name: normRef(f.name), blob: f.blob }));
  if (list.length === 1 && extOf(list[0].name) === 'zip') {
    const entries = await unzip(new Uint8Array(await list[0].blob.arrayBuffer()));
    list = [...entries].map(([name, data]) => ({ name: normRef(name), blob: new Blob([data as BlobPart], { type: MIME[extOf(name)] ?? '' }) }));
  }
  const jsons = list.filter((f) => extOf(f.name) === 'json');
  // pack.json（层级最浅的那个）；没有就认唯一的那个 .json
  const main = jsons.filter((f) => f.name.split('/').pop() === 'pack.json').sort((a, b) => a.name.length - b.name.length)[0] ?? (jsons.length === 1 ? jsons[0] : undefined);
  if (!main) throw new Error(jsons.length ? tr('有好几个 .json，不知道哪个是方案包：把它命名为 pack.json', 'There are several .json files and none is clearly the Gear Pack: name it pack.json') : tr('没找到 pack.json', 'pack.json not found'));
  const raw = parse(await main.blob.text());
  const files = new Map<string, Blob | string>();
  const base = dirOf(main.name);
  for (const f of list) {
    if (f === main || !f.name.startsWith(base) || !MIME[extOf(f.name)]) continue;
    files.set(f.name.slice(base.length), f.blob.type ? f.blob : new Blob([f.blob], { type: MIME[extOf(f.name)] }));
  }
  // 打包好的单文件：图内嵌在 files 里
  if (raw.files && typeof raw.files === 'object') {
    for (const [name, url] of Object.entries(raw.files as Record<string, unknown>)) {
      if (typeof url === 'string' && /^data:image\/(png|webp|svg\+xml|jpeg);base64,/.test(url)) files.set(normRef(name), url);
    }
  }
  return { raw, files };
}

/** 包里的一张图（文件名或内嵌的 data URL）；找不到返回 null */
export function packFile(src: PackSource, ref: string): Blob | string | null {
  if (ref.startsWith('data:')) return /^data:image\/(png|webp|svg\+xml|jpeg);base64,/.test(ref) ? ref : null;
  return src.files.get(normRef(ref)) ?? null;
}

/** PNG 文件头里有没有透明通道（不是 PNG / 看不出来返回 undefined） */
export function pngAlpha(head: Uint8Array): boolean | undefined {
  if (head.length < 26 || head[0] !== 0x89 || head[1] !== 0x50 || head[2] !== 0x4e || head[3] !== 0x47) return undefined;
  // 调色板图（3）有没有透明要看后面的块，这里不判断
  return head[25] === 4 || head[25] === 6 ? true : head[25] === 3 ? undefined : false;
}

/**
 * 方案包 → 自制装备。assetOf 给出每个部件对应的素材（上传到在线素材库后的那条，或者本机内嵌图片的临时素材）；
 * facesOf 给出部件的表情图地址（没有表情图的包不用传）；art 是立绘的地址，挂在脸上，没有脸就挂在躯体上、再没有挂在身体上，再没有就挂在第一件上。
 * framesOf 给出部件动图各帧的地址（按顺序；没有动图的包不用传）；wornOf 给出破损图 / 崩坏图的地址。
 * 包里带了招式时，每件装备（不含外观）多一个这一套共有的标签（packSetTag），招式靠它解锁；包的名字、定位、简介和立绘挂在同一件上
 */
export function packItems(pack: GearPack, assetOf: (part: PackPart) => GearAsset, facesOf?: (part: PackPart) => EquipPart['faces'], art?: string, framesOf?: (part: PackPart) => string[], wornOf?: (part: PackPart) => Partial<Record<'damaged' | 'broken', string>>): EquipItem[] {
  const artSlot = (pack.items.find((it) => it.slot === 'face') ?? pack.items.find((it) => it.slot === 'skin') ?? pack.items.find((it) => it.slot === 'torso') ?? pack.items[0])?.slot;
  const setTag = pack.moves?.length ? packSetTag(pack.id) : '';
  const bio = pack.tagline || pack.blurb ? { name: pack.name, ...(pack.tagline ? { tagline: pack.tagline } : {}), ...(pack.blurb ? { blurb: pack.blurb } : {}) } : null;
  return pack.items.map((it) => ({
    id: it.id,
    name: it.name,
    slot: it.slot,
    stats: { ...it.stats },
    tags: setTag && !COSMETIC_SLOTS.has(it.slot) && !it.tags.includes(setTag) ? [...it.tags, setTag] : [...it.tags],
    parts: it.parts.map((p) => {
      const faces = p.faces?.length ? facesOf?.(p) : undefined;
      // 动图：每一帧的地址都拿得到才挂上（缺帧的动图会跳）
      const frames = p.frames?.length ? (framesOf?.(p) ?? []) : [];
      const anim = p.frames?.length && frames.length === p.frames.length ? { frames, ...(p.fps ? { fps: p.fps } : {}) } : {};
      const worn = p.worn?.length ? (wornOf?.(p) ?? {}) : {};
      return assetPart(assetOf(p), { ...p.extra, ...(faces && Object.keys(faces).length ? { faces } : {}), ...anim, ...(worn.damaged ? { damaged: worn.damaged } : {}), ...(worn.broken ? { broken: worn.broken } : {}) });
    }),
    ...(art && it.slot === artSlot ? { art } : {}),
    ...(bio && it.slot === artSlot ? { bio } : {}),
    custom: true,
  }));
}

/** 没上传的图（data URL）直接当素材用：预览，以及没登录时存在本机的装备 */
export function localAsset(part: PackPart, side: string, quarter: string | null, px: readonly [number, number]): GearAsset {
  return {
    id: part.assetId, name: '', bone: part.bone, side, ...(quarter ? { quarter } : {}),
    px: [px[0], px[1]], size: part.size, pivot: part.pivot, style: '', tags: [],
    ...(part.thrusters ? { thrusters: part.thrusters } : {}),
  };
}

/**
 * 包里自带的招式 → 自定义招式：拿 like 指的内置招式当底（动作、没写的数值都用它的），盖上包里改的数值，
 * 换上包里写的出招方式；解锁条件 = 穿了这一套里的 pieces 件（靠 packSetTag）+ 属性门槛。
 * 和招式编辑器做出来的一样要过 sanitizeCustomMove，数值夹在同一套范围里；like 不认识的丢掉
 */
export function packMoves(pack: GearPack): CustomMove[] {
  const out: CustomMove[] = [];
  for (const pm of pack.moves ?? []) {
    const tpl = MOVES[pm.like];
    if (!tpl) continue;
    const move: MoveData = { ...structuredClone(tpl), ...(pm.over as Partial<MoveData>), id: pm.id, name: pm.name, anim: tpl.anim ?? tpl.id };
    // 出招方式用包里写的，不用内置招式自己的
    delete move.motion;
    delete move.command;
    delete move.special;
    delete move.followUp;
    if (!pm.over.super) delete move.super;
    const c = sanitizeCustomMove({
      id: pm.id,
      move,
      bind: pm.bind,
      requires: { tags: { [packSetTag(pack.id)]: pm.pieces }, ...(Object.keys(pm.stats).length ? { stats: pm.stats } : {}) },
      desc: pm.desc,
    });
    if (c) out.push(c);
  }
  return out;
}

/** 存进装备库（装备）和招式库（包里自带的招式）。存不下（浏览器空间不够）会抛错 */
export function savePackItems(items: readonly EquipItem[], moves: readonly CustomMove[] = []): void {
  for (const it of items) saveCustomItem(it);
  for (const m of moves) saveCustomMove(m);
}

/** 穿到 1P 身上：配装换成这一套（方案里没有的装备部位空着；没带发型 / 外观的，玩家原来的留着），体型、站姿、配色、胜利动作、舞台换成方案建议的（没写的不动） */
export function equipPack(pack: GearPack): void {
  const loadout: Loadout = {};
  const cur = loadLoadouts()[0];
  for (const slot of COSMETIC_SLOTS) if (cur[slot as keyof Loadout]) loadout[slot as keyof Loadout] = cur[slot as keyof Loadout];
  for (const it of pack.items) loadout[it.slot] = it.id;
  saveLoadouts([loadout, loadLoadouts()[1]]);
  if (pack.body || pack.size || pack.girth) {
    // 方案没写体型就保留玩家现在的体型，只换体格；写了体型没写体格的，体格回到 100%
    const key = dataKey('bf.bodies');
    const cur = loadBodies(key);
    saveBodies([bodySpec(pack.body ?? bodyById(cur[0]).base, pack.size ?? 100, pack.girth ?? 100), cur[1]], key);
  }
  if (pack.stance) {
    try {
      const key = dataKey('bf.stances');
      const st = JSON.parse(localStorage.getItem(key) ?? 'null');
      const pair = Array.isArray(st) && st.length === 2 ? st : [pack.stance, 'karate'];
      pair[0] = pack.stance;
      localStorage.setItem(key, JSON.stringify(pair));
    } catch {
      /* 站姿存不了就算了 */
    }
  }
  if (pack.colors) {
    const key = dataKey('bf.colors');
    saveColors([pack.colors, loadColors(key)[1]], key);
  }
  if (pack.victory) {
    const key = dataKey('bf.victory');
    saveVictories([pack.victory, loadVictories(key)[1]], key);
  }
  if (pack.stage) saveStagePref(pack.stage);
  noteLocalChange();
}
