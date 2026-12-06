import { DIFFICULTY_NAMES, randomSeed } from '../ai/personality';
import { dataKey, getSession } from '../account/session';
import { loadBodies } from '../data/bodies';
import { BUILTIN_ITEMS } from '../data/equipment';
import { SKILL_RULES } from '../data/skills';
import { itemsSkills, itemsStats, saveCustomItem } from '../equipment/registry';
import { loadPrefs } from '../equipment/skillPrefs';
import { DEFAULT_STANCE, STANCES } from '../render/stances';
import { EQUIP_SLOTS, GEAR_SLOT_LIST, type EquipItem, type EquipSlot } from '../equipment/types';
import { WEIGHT_LIMIT, computeBuild } from '../logic/build';
import { formatCheck, ruleHow, tagName } from '../ui/skillText';
import {
  FLOORS,
  LEGEND_TIER,
  LORD_FLOORS,
  MAX_HEARTS,
  MAX_TIER,
  NODE_INFO,
  type TowerItem,
  type TowerMap,
  type TowerNode,
  type TowerRun,
  type Drop,
  currentFloor,
  dropName,
  nodeLoot,
  enemyOf,
  enter,
  equip,
  equippedItems,
  findNode,
  finishFight,
  generateMap,
  newRun,
  reachable,
  rest,
  takeReward,
  toEquip,
} from './run';
import { type TowerLook, type TowerSave, loadTower, loadTowerLook, saveTower, saveTowerLook } from './store';
import { tr } from '../i18n/lang';

// 爬塔页：地图、装备、奖励。战斗在 play.html?mode=tower 里打，打完回到这里。

const app = document.getElementById('app')!;
const statusEl = document.getElementById('status')!;
let save: TowerSave = loadTower();
let map: TowerMap | null = save.run ? generateMap(save.run.seed) : null;

const LIST_SEP = tr('、', ', ');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const slotName = (slot: string) => EQUIP_SLOTS.find((s) => s.id === slot)?.name ?? slot;
const tierCls = (t: number) => (t >= LEGEND_TIER ? 't3' : t >= 2 ? 't2' : t === 1 ? 't1' : '');
const heartsHtml = (n: number) => `<span class="hearts">${'❤'.repeat(n)}<i>${'♡'.repeat(Math.max(0, MAX_HEARTS - n))}</i></span>`;

function persist(): void {
  saveTower(save);
}

// 对战页打到一半就离开了（关页面、后退）：算认输
if (save.run?.fighting && map) {
  finishFight(save.run, map, false);
  persist();
  setTimeout(() => toast(tr('上一场没打完就离开了，算作认输，扣 1 颗心', 'You left the last fight before it ended. It counts as a loss: −1 heart.')), 300);
}

document.getElementById('acct')!.textContent = getSession()
  ? tr(`👤 ${getSession()!.name}（存档跟着账户走）`, `👤 ${getSession()!.name} (progress saved to your account)`)
  : tr('游客（存档只在这台设备上）', 'Guest (progress saved on this device only)');

/** 配装面板里 1P 保存的站姿（开局默认选它；老存档的局也用它） */
function savedStance(): string {
  try {
    const st = JSON.parse(localStorage.getItem(dataKey('bf.stances')) ?? 'null');
    if (Array.isArray(st) && typeof st[0] === 'string' && STANCES.some((s) => s.id === st[0])) return st[0];
  } catch {
    /* 读不到就用默认的 */
  }
  return DEFAULT_STANCE;
}
/** 开局界面上正选着的站姿 */
let pickStance = savedStance();
/** 这一局用的站姿 */
const runStance = (run: TowerRun): string => run.stance ?? savedStance();
/** 玩家穿着这些装备会的招：站姿用这一局选的，体型和技能取舍（喜好 / 放弃）用自己保存的 */
function mySkills(run: TowerRun, items: readonly EquipItem[]) {
  return itemsSkills(items, [], runStance(run), loadBodies(dataKey('bf.bodies'))[0], undefined, loadPrefs()[0]);
}

function stancePickHtml(): string {
  const cards = STANCES.map((s) => {
    const own = SKILL_RULES.filter((r) => !r.disabled && r.kind === 'move' && r.requires.stance?.includes(s.id) && !r.requires.tags && !r.requires.slotTags && !r.requires.stats).map((r) => r.name);
    return `<button class="st-pick${s.id === pickStance ? ' on' : ''}" data-stance="${s.id}"><b>${esc(s.name)}</b><span>${esc(s.desc)}</span>${own.length ? `<em>${tr('自带：', 'Built in: ')}${esc(own.join(tr('、', ', ')))}</em>` : ''}</button>`;
  }).join('');
  return `<h3 class="st-head">${tr('选一个站姿', 'Pick a stance')} <small>${tr('这一局都用它：决定普通技、连携小技和自带的招牌技能', 'Used for the whole run: it decides your normals, chain moves and signature skills')}</small></h3><div class="st-picks">${cards}</div>`;
}

function render(): void {
  const run = save.run;
  const best = save.best;
  const record = tr(
    `<span class="chip">最高 <b>${best.floor}</b> 层 · 登顶 <b>${best.clears}</b> 次</span>`,
    `<span class="chip">Best: Floor <b>${best.floor}</b> · Summit <b>${best.clears}</b>×</span>`,
  );
  if (!run || !map) {
    statusEl.innerHTML = record;
    app.innerHTML = introHtml();
    return;
  }
  const stName = esc(STANCES.find((s) => s.id === runStance(run))?.name ?? runStance(run));
  statusEl.innerHTML = `${heartsHtml(run.hearts)}　${tr(`<span class="chip">站姿 <b>${stName}</b></span>`, `<span class="chip">Stance <b>${stName}</b></span>`)}　${tr(`<span class="chip">第 <b>${currentFloor(run)}</b> / ${FLOORS} 层</span>`, `<span class="chip">Floor <b>${currentFloor(run)}</b> / ${FLOORS}</span>`)}　${record}`;
  app.innerHTML = `<main>
    <section class="card map-wrap" id="map-wrap">${mapHtml(run, map)}${legendHtml()}</section>
    <aside class="side">${sideHtml(run)}</aside>
  </main>`;
  // 滚到当前所在的层
  const nextFloor = Math.min(FLOORS, currentFloor(run) + 1);
  const here = app.querySelector<HTMLElement>(`.node.open, .node.here, [data-node^="${nextFloor}-"]`);
  here?.scrollIntoView({ block: 'center' });
  // 塔顶打完先挑极品，再看结算
  if (run.reward) showReward(run);
  else if (run.result) showEnd(run);
}

// ---------------------------------------------------------------- 开局介绍

function introHtml(): string {
  return tr(
    `<div class="intro">
    <h2>爬塔</h2>
    <p class="muted">从塔底空手出发，一路捡装备、凑技能，打到第 ${FLOORS} 层塔顶。</p>
    <ul>
      <li>每层有 2~3 个节点可选：<b>⚔ 战斗</b>、<b>💀 精英</b>（更强，掉强化装备）、<b>🔥 休整</b>（回心或强化装备）、<b>🎁 宝箱</b>（白拿一件强化装备）。只能走连着的路，地图上会标出每条路掉什么装备</li>
      <li>第 ${LORD_FLOORS.join('、')} 层各有一个 <b>👹 首领</b>：可以绕开，打赢了从 3 件<b class="t3">极品</b>装备里挑 1 件。塔顶守卫也掉极品，挑中的那件能<b>带出塔</b>，放进装备库，所有模式都能用</li>
      <li>每场赢了从 3 件装备里挑 1 件。装备进背包，随时换着穿，装备的标签和属性凑齐了就解锁技能——右边会提示「还差一点」的技能</li>
      <li>装备有 +1 / +2 强化版：主属性更高，+2 还更轻；<span class="t3">极·</span>极品更强（主属性 +6、副属性 +2、轻 2）</li>
      <li>一共 ${MAX_HEARTS} 颗心：输一场扣一颗，可以换装备再打同一个对手；心扣光这一局就结束了</li>
      <li>对手越往上越强：难度从简单到大师，装备越来越多。塔顶守卫穿一整套 +2 装备</li>
      <li>爬塔只用内置装备和招式（自定义招式不带进来）。对战里角色只穿塔里的装备，开局什么都不穿；脸、发型、躯体、体型和配色一直是你自己的（主界面「自定义角色」里设的）。想让空着的部位显示自己配装里的衣服，在右边「对战里的样子」里换</li>
    </ul>
    ${stancePickHtml()}
    <p><button class="pri" data-act="start" style="font-size:17px;padding:10px 28px">开始爬塔</button></p>
  </div>`,
    `<div class="intro">
    <h2>Tower</h2>
    <p class="muted">Start at the bottom empty-handed, collect gear and build skills on the way, and fight your way to the Summit on Floor ${FLOORS}.</p>
    <ul>
      <li>Each floor offers 2–3 nodes: <b>⚔ Fight</b>, <b>💀 Elite</b> (tougher, drops upgraded gear), <b>🔥 Rest</b> (recover a heart or upgrade gear) and <b>🎁 Treasure</b> (a free piece of upgraded gear). You can only follow connected paths; the map shows what gear each path drops</li>
      <li>Floors ${LORD_FLOORS.join(', ')} each hold a <b>👹 Lord</b>: you can go around, but beat it to pick 1 of 3 <b class="t3">Legendary</b> items. The Summit guardian drops Legendaries too, and the one you pick <b>leaves the Tower with you</b> — it goes into your gear library for every mode</li>
      <li>Win a fight, pick 1 of 3 items. Gear goes into your bag and can be swapped any time; once your gear's tags and stats line up, skills unlock — the right panel lists skills you're "almost there" on</li>
      <li>Gear comes in +1 / +2 upgrades: higher main stat, and +2 is lighter too; <span class="t3">Legendary</span> items are stronger still (main stat +6, secondary +2, 2 lighter)</li>
      <li>You have ${MAX_HEARTS} hearts: each loss costs one, and you can change gear and retry the same opponent; lose them all and the run is over</li>
      <li>Opponents get stronger as you climb: difficulty rises from Easy to Master and they wear more gear. The Summit guardian wears a full +2 set</li>
      <li>The Tower only uses built-in gear and moves (custom moves are left behind). In fights your fighter only wears Tower gear, so you start bare; Face, Hair, Physique, body and colors are always your own (set in Customize Fighter on the main menu). To show your own loadout in empty slots, switch “Look in fights” on the right</li>
    </ul>
    ${stancePickHtml()}
    <p><button class="pri" data-act="start" style="font-size:17px;padding:10px 28px">Start the Tower</button></p>
  </div>`,
  );
}

// ---------------------------------------------------------------- 掉落

function dropsHtml(drops: Drop[], sep = LIST_SEP): string {
  return drops.map((d) => `<span class="${tierCls(d.tier)}">${esc(dropName(d))}</span>`).join(sep);
}

function nodeSummary(run: TowerRun, n: TowerNode): string {
  const loot = nodeLoot(run.seed, n);
  return loot.length
    ? tr(`掉落：${loot.map(dropName).join('、')}`, `Drops: ${loot.map(dropName).join(', ')}`)
    : tr('回 1 颗心，或强化一件装备', 'Recover 1 heart, or upgrade a piece of gear');
}

// ---------------------------------------------------------------- 地图

const ROW = 78;
const PAD = 50;
const yOf = (floor: number) => PAD + (FLOORS - floor) * ROW;

function mapHtml(run: TowerRun, m: TowerMap): string {
  const open = new Set(reachable(run, m).map((n) => n.id));
  const walked = new Set(run.path);
  const here = run.path[run.path.length - 1];
  const fighting = run.fighting;
  // 底部多留一点：第 1 层中间节点的掉落写在它下面
  const h = PAD * 2 + (FLOORS - 1) * ROW + 44;
  const lines: string[] = [];
  for (const row of m) {
    for (const n of row) {
      for (const id of n.next) {
        const t = findNode(m, id)!;
        const cls = walked.has(n.id) && walked.has(id) ? 'walked' : n.id === here && open.has(id) ? 'open' : '';
        lines.push(`<line class="${cls}" x1="${n.x * 100}%" y1="${yOf(n.floor)}" x2="${t.x * 100}%" y2="${yOf(t.floor)}"/>`);
      }
    }
  }
  const labels = m
    .map((row) => {
      const f = row[0].floor;
      return `<div class="floor-label ${f === currentFloor(run) + 1 ? 'here' : ''}" style="top:${yOf(f)}px">${f}</div>`;
    })
    .join('');
  const nodes = m
    .flat()
    .map((n) => {
      const info = NODE_INFO[n.kind];
      const cls = [n.kind, walked.has(n.id) ? 'done' : '', n.id === here ? 'here' : '', open.has(n.id) ? 'open' : '', n.id === fighting ? 'open' : ''];
      const lost = run.losses[n.id] ? tr(`（输过 ${run.losses[n.id]} 次）`, ` (lost ${run.losses[n.id]}×)`) : '';
      const tip = walked.has(n.id)
        ? tr(`第 ${n.floor} 层 · ${info.name}（走过了）`, `Floor ${n.floor} · ${info.name} (cleared)`)
        : tr(`第 ${n.floor} 层 · ${info.name}${lost}\n${info.desc}\n${nodeSummary(run, n)}`, `Floor ${n.floor} · ${info.name}${lost}\n${info.desc}\n${nodeSummary(run, n)}`);
      const btn = `<button class="node ${cls.join(' ')}" data-node="${n.id}" style="left:${n.x * 100}%;top:${yOf(n.floor)}px" title="${esc(tip)}" ${
        open.has(n.id) ? '' : 'tabindex="-1"'
      }>${info.icon}</button>`;
      if (!open.has(n.id)) return btn;
      // 现在能去的节点旁边直接写出掉落（靠右的写在左边，免得出界）
      const loot = nodeLoot(run.seed, n);
      // 靠左的写在右边、靠右的写在左边；中间的写在下面（下面是走过的层），三个并排时不会挤在一起
      const pos =
        n.x > 0.6
          ? `right:calc(${(1 - n.x) * 100}% + 34px);top:${yOf(n.floor)}px;text-align:right`
          : n.x < 0.4
            ? `left:calc(${n.x * 100}% + 34px);top:${yOf(n.floor)}px`
            : `left:${n.x * 100}%;top:${yOf(n.floor) + 30}px;transform:translateX(-50%);text-align:center`;
      const body = loot.length ? dropsHtml(loot, '<br>') : tr('<span class="muted">回心 / 强化</span>', '<span class="muted">Heal / Upgrade</span>');
      return `${btn}<div class="drop-tag" style="${pos}">${body}</div>`;
    })
    .join('');
  return `<div class="map" style="height:${h}px"><svg>${lines.join('')}</svg>${labels}${nodes}</div>`;
}

function legendHtml(): string {
  return `<div class="legend">${Object.values(NODE_INFO)
    .map((i) => `<span title="${esc(i.desc)}">${i.icon} ${i.name}</span>`)
    .join('')}<span>${tr('发光的是现在能去的', 'Glowing nodes are reachable now')}</span></div>`;
}

// ---------------------------------------------------------------- 右边：状态、装备、技能、背包

function sideHtml(run: TowerRun): string {
  const items = equippedItems(run);
  const look = loadTowerLook();
  // 爬塔里玩家用的是配装面板里 P1 的体型（带属性修正）
  const body = loadBodies(dataKey('bf.bodies'))[0];
  const st = itemsStats(items, body);
  const b = computeBuild(st);
  const slots = GEAR_SLOT_LIST.map((slot) => {
    const own = run.inventory.filter((t) => toEquip(t)?.slot === slot.id);
    const cur = run.equipped[slot.id];
    const opts = own
      .map((t) => {
        const e = toEquip(t)!;
        return `<option value="${t.uid}" ${t.uid === cur ? 'selected' : ''}>${esc(e.name)}　${statLine(e)}</option>`;
      })
      .join('');
    return `<label><span>${slot.name}</span><select data-slot="${slot.id}" ${own.length ? '' : 'disabled'}><option value="">${own.length ? tr('— 不穿 —', '— None —') : tr('— 还没有 —', '— None yet —')}</option>${opts}</select></label>`;
  }).join('');
  const over = st.wgt > WEIGHT_LIMIT;
  // 站姿也参与解锁（各站姿自己的普通技、连携小技、招牌技能）：用这一局开局选的那个
  const { report } = mySkills(run, items);
  const got = report.filter((r) => r.ok && !r.shadowedBy);
  const near = report
    .filter((r) => !r.ok && r.checks.filter((c) => !c.ok).length === 1 && r.checks.some((c) => c.ok) && !r.checks.some((c) => c.kind === 'ban' || (c.kind === 'stance' && !c.ok)))
    .slice(0, 6);
  const bag = run.inventory.filter((t) => !Object.values(run.equipped).includes(t.uid));
  const routes = map ? reachable(run, map) : [];
  const routeCard = routes.length
    ? `<div class="card"><h2>${tr('下一步', 'Next')} <span class="muted" style="font-size:12px;font-weight:normal">${tr('（点一条路，或点地图上发光的节点）', '(pick a path, or click a glowing node on the map)')}</span></h2><div class="routes">${routes
        .map((n) => {
          const info = NODE_INFO[n.kind];
          const loot = nodeLoot(run.seed, n);
          const fight = n.kind === 'fight' || n.kind === 'elite' || n.kind === 'lord' || n.kind === 'boss';
          const foe = fight ? enemyOf(run, n) : null;
          const lootHtml = loot.length ? dropsHtml(loot) : tr('<span class="muted">回 1 颗心，或强化一件装备</span>', '<span class="muted">Recover 1 heart, or upgrade a piece of gear</span>');
          return `<button class="route ${n.kind}" data-node="${n.id}"><b>${info.icon} ${info.name}${
            foe ? `　<span class="muted">${esc(foe.name)} · ${DIFFICULTY_NAMES[foe.difficulty]}</span>` : ''
          }</b><span class="loot">${lootHtml}</span></button>`;
        })
        .join('')}</div></div>`
    : '';
  return `${routeCard}
    <div class="card"><h2>${tr('装备', 'Gear')}</h2>
      <div class="slots">${slots}</div>
      <div class="look"><span>${tr('对战里的样子', 'Look in fights')}</span><select data-look title="${tr('只改样子：属性和技能永远按上面塔里穿的算', 'Looks only: stats and skills always come from the Tower gear above')}">${(
        [
          ['gear', tr('只显示塔里穿的（没穿就空着）', 'Tower gear only (empty slots stay bare)')],
          ['mix', tr('塔里的装备，空着的部位用我的', 'Tower gear; my own where a slot is empty')],
          ['mine', tr('整身都用我的配装', 'My loadout all over')],
        ] as const
      )
        .map(([id, name]) => `<option value="${id}"${look === id ? ' selected' : ''}>${name}</option>`)
        .join('')}</select><a href="./index.html">${tr('去改样子', 'Edit look')}</a></div>
      <div class="stats">
        <span>${tr('力', 'STR')} <b>${st.str}</b></span><span>${tr('敏', 'AGI')} <b>${st.agi}</b></span><span>${tr('耐', 'END')} <b>${st.end}</b></span><span>${tr('魔', 'MAG')} <b>${st.mag}</b></span>${st.tech ? `<span>${tr('科', 'TECH')} <b>${st.tech}</b></span>` : ''}
        <span class="${over ? 'over' : ''}">${tr('重量', 'Weight')} <b>${st.wgt}</b> / ${WEIGHT_LIMIT}</span><span>${tr('体力', 'HP')} <b>${b.maxHp}</b></span>
      </div>
    </div>
    <div class="card"><h2>${tr('技能', 'Skills')}</h2>
      <div class="skills">${
        got.length
          ? got.map((r) => `<div class="sk"><b>${esc(r.rule.name)}</b> <kbd>${esc(ruleHow(r.rule))}</kbd></div>`).join('')
          : tr('<div class="muted">还没有技能。装备的标签和属性凑齐了就会解锁</div>', '<div class="muted">No skills yet. They unlock once your gear\'s tags and stats line up</div>')
      }</div>
      ${
        near.length
          ? `<div class="skills" style="margin-top:8px"><div class="muted">${tr('还差一点：', 'Almost there:')}</div>${near
              .map((r) => tr(
                  `<div class="near">${esc(r.rule.name)} — 还差 <em>${esc(formatCheck(r.checks.find((c) => !c.ok)!))}</em></div>`,
                  `<div class="near">${esc(r.rule.name)} — needs <em>${esc(formatCheck(r.checks.find((c) => !c.ok)!))}</em></div>`,
                ))
              .join('')}</div>`
          : ''
      }
    </div>
    <div class="card"><h2>${tr('背包', 'Bag')} <span class="muted" style="font-size:12px;font-weight:normal">${tr('（没穿上的）', '(not equipped)')}</span></h2>
      <div class="bag">${bag.length ? bag.map((t) => `<i class="${tierCls(t.tier)}">${esc(toEquip(t)!.name)} · ${slotName(toEquip(t)!.slot)}</i>`).join('') : tr('<span class="muted">空</span>', '<span class="muted">Empty</span>')}</div>
    </div>
    <div class="card" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <span class="muted" style="flex:1">${tr('种子', 'Seed')} ${esc(run.seed)}</span>
      <button data-act="abandon">${tr('放弃这一局', 'Abandon run')}</button>
    </div>`;
}

function statLine(e: EquipItem): string {
  const s = e.stats;
  return [
    s.str && tr(`力${s.str > 0 ? '+' : ''}${s.str}`, `STR${s.str > 0 ? '+' : ''}${s.str}`),
    s.agi && tr(`敏${s.agi > 0 ? '+' : ''}${s.agi}`, `AGI${s.agi > 0 ? '+' : ''}${s.agi}`),
    s.end && tr(`耐${s.end > 0 ? '+' : ''}${s.end}`, `END${s.end > 0 ? '+' : ''}${s.end}`),
    s.wgt && tr(`重${s.wgt}`, `WT${s.wgt}`),
    s.mag && tr(`魔+${s.mag}`, `MAG+${s.mag}`),
    s.tech && tr(`科+${s.tech}`, `TECH+${s.tech}`),
    e.carry && tr(`助力${e.carry}%`, `Carry ${e.carry}%`),
  ]
    .filter(Boolean)
    .join(' ');
}

// ---------------------------------------------------------------- 弹窗

let veil: HTMLElement | null = null;
function dialog(html: string, closable = true): HTMLElement {
  closeDialog();
  veil = document.createElement('div');
  veil.className = 'veil';
  veil.innerHTML = `<div class="dlg">${html}</div>`;
  if (closable) veil.addEventListener('mousedown', (e) => e.target === veil && closeDialog());
  document.body.append(veil);
  return veil.firstElementChild as HTMLElement;
}
function closeDialog(): void {
  veil?.remove();
  veil = null;
}

function toast(text: string): void {
  const d = dialog(`<p>${esc(text)}</p><div class="row"><button class="pri" data-close>${tr('知道了', 'OK')}</button></div>`);
  d.querySelector('[data-close]')!.addEventListener('click', closeDialog);
}

/** 装上这件装备（替换同部位）后技能有什么变化 */
function unlockDiff(run: TowerRun, cand: EquipItem): { gain: string[]; lose: string[] } {
  const names = (items: EquipItem[]) =>
    new Set(
      mySkills(run, items)
        .report.filter((r) => r.ok && !r.shadowedBy)
        .map((r) => r.rule.name),
    );
  const now = equippedItems(run);
  const before = names(now);
  const after = names([...now.filter((e) => e.slot !== cand.slot), cand]);
  return { gain: [...after].filter((n) => !before.has(n)), lose: [...before].filter((n) => !after.has(n)) };
}

function itemCard(run: TowerRun, t: TowerItem): string {
  const e = toEquip(t)!;
  const cur = equippedItems(run).find((x) => x.slot === e.slot);
  const base = BUILTIN_ITEMS.find((b) => b.id === t.base)!;
  const img = base.parts[0]?.image ?? '';
  const keys = ['str', 'agi', 'end', 'wgt', 'mag', 'tech'] as const;
  const names = { str: tr('力', 'STR'), agi: tr('敏', 'AGI'), end: tr('耐', 'END'), wgt: tr('重', 'WT'), mag: tr('魔', 'MAG'), tech: tr('科', 'TECH') };
  const delta = keys
    .map((k) => {
      const v = e.stats[k] ?? 0;
      const d = v - (cur?.stats[k] ?? 0);
      if (!v && !d) return '';
      const good = k === 'wgt' ? d < 0 : d > 0;
      return `${names[k]} ${v}${d ? ` <span class="${good ? 'up' : 'down'}">(${d > 0 ? '+' : ''}${d})</span>` : ''}`;
    })
    .filter(Boolean)
    .join('　');
  const { gain, lose } = unlockDiff(run, e);
  return `<div class="item-card">
    <div class="pic">${img ? `<img src="${esc(img)}" alt="">` : ''}</div>
    <h3 class="${tierCls(t.tier)}">${esc(e.name)}</h3>
    <div class="slot">${slotName(e.slot)} · ${e.tags.map(tagName).join(' ') || tr('无标签', 'No tags')}${cur ? tr(`　对比身上的 ${esc(cur.name)}`, ` · vs. your ${esc(cur.name)}`) : tr('　（这个部位空着，拿了直接穿上）', ' · (slot is empty — equips right away)')}</div>
    <div class="delta">${delta || tr('<span class="muted">没有属性</span>', '<span class="muted">No stats</span>')}</div>
    ${gain.length ? tr(`<div class="unlock">穿上解锁：${gain.map(esc).join('、')}</div>`, `<div class="unlock">Unlocks: ${gain.map(esc).join(', ')}</div>`) : ''}
    ${lose.length ? tr(`<div class="lose">换上它会失去：${lose.map(esc).join('、')}</div>`, `<div class="lose">You'd lose: ${lose.map(esc).join(', ')}</div>`) : ''}
    <button class="pri" data-pick="${t.uid}">${tr('拿这件', 'Take it')}</button>
  </div>`;
}

function showReward(run: TowerRun): void {
  const r = run.reward!;
  if (r.kind === 'forge') {
    const forgeable = run.inventory.filter((t) => t.tier < MAX_TIER);
    const d = dialog(
      `<h2>${tr('🔥 休整', '🔥 Rest')}</h2><p class="muted">${tr('二选一：', 'Choose one:')}</p>
      <div class="forge">
        <button data-heal ${run.hearts >= MAX_HEARTS ? 'disabled' : ''}>${tr('回复 1 颗心', 'Recover 1 heart')}　${heartsHtml(run.hearts)} → ${heartsHtml(Math.min(MAX_HEARTS, run.hearts + 1))}${
          run.hearts >= MAX_HEARTS ? tr('（已经满了）', ' (already full)') : ''
        }</button>
        <div class="muted" style="margin-top:6px">${tr('或者强化一件装备（主属性 +2，+2 阶还会更轻）：', 'Or upgrade a piece of gear (main stat +2; the +2 tier is also lighter):')}</div>
        ${
          forgeable.length
            ? forgeable
                .map((t) => {
                  const a = toEquip(t)!;
                  const b = toEquip({ ...t, tier: t.tier + 1 })!;
                  return `<button data-forge="${t.uid}"><span class="${tierCls(t.tier)}">${esc(a.name)}</span> → <span class="${tierCls(t.tier + 1)}">${esc(b.name)}</span>　<span class="muted">${statLine(b)}</span></button>`;
                })
                .join('')
            : tr('<div class="muted">没有能强化的装备</div>', '<div class="muted">No gear to upgrade</div>')
        }
      </div>`,
      false,
    );
    d.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('button');
      if (!el) return;
      if (el.hasAttribute('data-heal')) rest(run, { heal: true });
      else if (el.dataset.forge) rest(run, { forge: el.dataset.forge });
      else return;
      persist();
      closeDialog();
      render();
    });
    // 心满了又没有能强化的：直接过
    if (run.hearts >= MAX_HEARTS && !forgeable.length) d.insertAdjacentHTML('beforeend', `<div class="row"><button data-skipforge>${tr('继续', 'Continue')}</button></div>`);
    d.querySelector('[data-skipforge]')?.addEventListener('click', () => {
      run.reward = null;
      persist();
      closeDialog();
      render();
    });
    return;
  }
  const node = r.from === 'start' ? null : findNode(map!, r.from);
  const titles: Record<string, string> = {
    boss: tr('👑 塔顶战利品：挑一件极品带出塔', '👑 Summit spoils: pick a Legendary to take out of the Tower'),
    lord: tr('👹 首领掉落：挑一件极品', '👹 Lord drop: pick a Legendary'),
    treasure: tr('🎁 宝箱：挑一件', '🎁 Treasure: pick one'),
    elite: tr('💀 精英掉落：挑一件', '💀 Elite drop: pick one'),
  };
  const title = r.from === 'start' ? tr('挑一件起手装备', 'Pick your starting gear') : titles[node?.kind ?? ''] ?? tr('战利品：挑一件', 'Spoils: pick one');
  const hint =
    node?.kind === 'boss'
      ? tr('挑中的这件会放进你的装备库（★ 开头），对战电脑、双人、联机都能穿。', 'Your pick goes into your gear library (marked ★) and can be worn in vs CPU, Versus and Online.')
      : tr('拿到的装备进背包，同部位空着会自动穿上；之后随时可以在右边换。', 'New gear goes into your bag and is equipped automatically if that slot is empty; swap it any time on the right.');
  const d = dialog(
    `<h2>${title}</h2><p class="muted">${hint}</p>
    <div class="cards">${r.choices.map((t) => itemCard(run, t)).join('')}</div>
    <div class="row"><button data-skip>${tr('都不要', 'Skip all')}</button></div>`,
    false,
  );
  d.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest('button');
    if (!el) return;
    if (el.dataset.pick) {
      takeReward(run, el.dataset.pick);
      if (node?.kind === 'boss' && run.trophy) exportTrophy(run.trophy);
    } else if (el.hasAttribute('data-skip')) takeReward(run, null);
    else return;
    persist();
    closeDialog();
    render();
  });
}

/** 塔顶的极品带出塔：存成装备库里的自定义装备 */
function exportTrophy(t: TowerItem): void {
  const e = toEquip(t)!;
  try {
    saveCustomItem({ ...e, id: `custom_tower_${Date.now().toString(36)}`, custom: true });
  } catch {
    toast(tr('装备库存不下了（浏览器存储空间不足）', 'Could not save to your gear library (browser storage is full)'));
  }
}

function showNode(run: TowerRun, node: TowerNode): void {
  const info = NODE_INFO[node.kind];
  if (node.kind === 'rest' || node.kind === 'treasure') {
    enter(run, map!, node.id);
    persist();
    render();
    return;
  }
  const enemy = enemyOf(run, node);
  const skills = itemsSkills(enemy.items, [])
    .report.filter((r) => r.ok && !r.shadowedBy)
    .map((r) => r.rule.name);
  const lost = run.losses[node.id];
  const d = dialog(`<h2>${info.icon} ${tr(`第 ${node.floor} 层`, `Floor ${node.floor}`)} · ${info.name}</h2>
    <p><b style="color:#fff;font-size:16px">${esc(enemy.name)}</b>　<span class="muted">${tr('难度：', 'Difficulty: ')}${DIFFICULTY_NAMES[enemy.difficulty]}</span>${lost ? `　<span class="muted">${tr(`输过 ${lost} 次`, `Lost ${lost}×`)}</span>` : ''}</p>
    <div class="muted">${tr('装备：', 'Gear:')}</div>
    <div class="enemy-gear">${enemy.items.map((e) => `<i>${esc(e.name)}</i>`).join('') || tr('<span class="muted">空手</span>', '<span class="muted">Bare-handed</span>')}</div>
    <div class="muted">${tr('技能：', 'Skills: ')}${skills.length ? skills.map(esc).join(LIST_SEP) : tr('无', 'None')}</div>
    <p>${tr('赢了从这 3 件里挑 1 件：', 'Win to pick 1 of these 3: ')}${dropsHtml(nodeLoot(run.seed, node))}${
      node.kind === 'boss' ? tr('<br><span class="muted">（挑中的极品会带出塔，放进装备库）</span>', '<br><span class="muted">(the Legendary you pick leaves the Tower with you, into your gear library)</span>') : ''
    }</p>
    <p class="muted">${tr('三局两胜。输了扣 1 颗心，可以回来换装备再打。', 'Best of 3 rounds. A loss costs 1 heart; you can come back, change gear and try again.')}</p>
    <div class="row"><button data-close>${tr('再想想', 'Not yet')}</button><button class="pri" data-go>${tr('开战', 'Fight!')}</button></div>`);
  d.querySelector('[data-close]')!.addEventListener('click', closeDialog);
  d.querySelector('[data-go]')!.addEventListener('click', () => {
    enter(run, map!, node.id);
    persist();
    location.href = './play.html?mode=tower';
  });
}

function showEnd(run: TowerRun): void {
  const won = run.result === 'won';
  const floor = currentFloor(run);
  const fights = run.path.filter((id) => {
    const k = findNode(map!, id)?.kind;
    return k === 'fight' || k === 'elite' || k === 'boss';
  }).length;
  const losses = Object.values(run.losses).reduce((a, b) => a + b, 0);
  const d = dialog(
    `<h2>${won ? tr('👑 登顶！', '👑 Summit!') : tr('这一局结束了', 'Run over')}</h2>
    <p>${won ? tr(`你打穿了全部 ${FLOORS} 层。`, `You cleared all ${FLOORS} floors.`) : tr(`止步第 ${floor} 层（还差 ${FLOORS - floor} 层）。`, `Stopped at Floor ${floor} (${FLOORS - floor} short of the Summit).`)}</p>
    <p class="muted">${tr(`赢了 ${fights} 场 · 输了 ${losses} 场 · 收集了 ${run.inventory.length} 件装备`, `${fights} won · ${losses} lost · ${run.inventory.length} gear collected`)}</p>
    <p class="muted">${tr('最终装备：', 'Final gear: ')}${equippedItems(run).map((e) => esc(e.name)).join(LIST_SEP) || tr('无', 'None')}</p>
    ${
      run.trophy
        ? tr(
            `<p>带出塔的极品：<b class="t3">${esc(toEquip(run.trophy)!.name)}</b>　<span class="muted">已放进装备库，在配装面板里选（★ 开头）</span></p>`,
            `<p>Legendary taken out of the Tower: <b class="t3">${esc(toEquip(run.trophy)!.name)}</b> <span class="muted">— added to your gear library; pick it in the Loadout panel (marked ★)</span></p>`,
          )
        : ''
    }
    <div class="row"><button data-close>${tr('看看地图', 'View map')}</button><button class="pri" data-act="start">${tr('再来一局', 'New run')}</button></div>`,
  );
  d.querySelector('[data-close]')!.addEventListener('click', closeDialog);
}

// ---------------------------------------------------------------- 操作

function start(): void {
  save.run = newRun(randomSeed(), pickStance);
  save.best.runs++;
  map = generateMap(save.run.seed);
  persist();
  closeDialog();
  render();
}

document.addEventListener('click', (e) => {
  const st = (e.target as HTMLElement).closest<HTMLElement>('[data-stance]');
  if (st && !save.run) {
    pickStance = st.dataset.stance!;
    render();
    return;
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act], [data-node]');
  if (!el) return;
  const run = save.run;
  if (el.dataset.act === 'start') {
    if (run && !run.result && !confirm(tr('放弃当前这一局，重新开始？', 'Abandon the current run and start over?'))) return;
    if (run) {
      // 已经有一局（打完了或者不要了）：先回开局界面，选好站姿再出发
      save.run = null;
      map = null;
      pickStance = runStance(run);
      persist();
      closeDialog();
      render();
    } else start();
  } else if (el.dataset.act === 'abandon' && run) {
    if (!confirm(tr(`放弃这一局？（目前在第 ${currentFloor(run)} 层，纪录会保留）`, `Abandon this run? (You're on Floor ${currentFloor(run)}; your records are kept)`))) return;
    save.run = null;
    map = null;
    persist();
    render();
  } else if (el.dataset.node && run && map) {
    const node = reachable(run, map).find((n) => n.id === el.dataset.node);
    if (node) showNode(run, node);
  }
});

app.addEventListener('change', (e) => {
  const el = e.target as HTMLSelectElement;
  if (el.hasAttribute('data-look')) {
    saveTowerLook(el.value as TowerLook);
    return;
  }
  const run = save.run;
  if (!el.dataset.slot || !run) return;
  equip(run, el.dataset.slot as EquipSlot, el.value || null);
  persist();
  render();
});

render();
