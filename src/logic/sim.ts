import { CHAR, type Box } from '../data/character';
import {
  isActiveFrame,
  motionWindow,
  moveTotal,
  type MoveData,
  type NormalSlot, hitboxesAt, holdSpec } from '../data/moves';
import { BASE_BUILD, QUICK_DMG_PCT, moveOf, scaleBox, scalePx, withOverload, withWeight, type FighterBuild } from './build';
import { moveHurtBoxes } from './moveHurt';
import { GEAR_SLOTS, brokenBuild, brokenMask, finishRegion, freshBuild, gearCuts } from './gear';
import { FPS, SUB } from './fixed';
import {
  BUFFER_FRAMES,
  BUTTON_PRIORITY,
  IN,
  INPUT_HISTORY,
  backBit,
  cleanInput,
  forwardBit,
  type ButtonName,
} from './input';
import { matchMotion, numpad } from './motion';
import { callHook, hasScripts, hooksOf, type HitInfoArg, type ScriptSkill } from './scripts';
import type { AdvantageTracker, Decoy, Fighter, GameState, Projectile, StateKind } from './types';

// 确定性模拟：step(state, inputs) 只依赖 state 与输入，不读时间/随机数/引擎对象。
// 同样的初始状态 + 同样的输入序列 => 逐位相同的结果（见 tests/sim.test.ts）。

export const STAGE_WIDTH = 1280;
export const STAGE_LEFT = 0;
export const STAGE_RIGHT = STAGE_WIDTH * SUB;
export const ROUND_TIME = 99 * FPS;
export const INTRO_FRAMES = 80;
export const ROUND_END_FRAMES = 180;
export const MATCH_END_FRAMES = 240;
export const ROUNDS_TO_WIN = 2;
const START_X: readonly [number, number] = [500, 780];

/** 四个攻击键（受身：按哪个都行） */
const ATTACK_BUTTONS = IN.LP | IN.LK | IN.HP | IN.HK;

const ACTIONABLE: ReadonlySet<StateKind> = new Set<StateKind>(['idle', 'walkF', 'walkB', 'run', 'crouch']);
const AUTO_FACE: ReadonlySet<StateKind> = new Set<StateKind>([
  'idle', 'walkF', 'walkB', 'run', 'crouch', 'jumpSquat', 'land',
]);

export function isActionable(f: Fighter): boolean {
  return ACTIONABLE.has(f.state);
}

function newFighter(x: number, facing: 1 | -1, roundWins: number, maxHp: number, meter = 0): Fighter {
  return {
    x: x * SUB, y: 0, vx: 0, vy: 0, facing, hp: maxHp,
    state: 'idle', stateFrame: 0, stun: 0, crouching: false,
    move: null, airActionUsed: false, airJumped: false, slide: 0, hitstop: 0, combo: 0,
    inputs: new Array<number>(INPUT_HISTORY).fill(0), consumed: -1, roundWins, calm: 0, meter,
  };
}

function newAdv(): AdvantageTracker {
  return { on: false, attacker: 0, kind: 'hit', t: 0, aFree: -1, dFree: -1, result: null, resultKind: 'hit' };
}

export function createGame(builds: [FighterBuild, FighterBuild] = [BASE_BUILD, BASE_BUILD]): GameState {
  return {
    frame: 0, phase: 'intro', phaseFrame: 0, round: 1, timer: ROUND_TIME, winner: -1,
    fighters: [
      newFighter(START_X[0], 1, 0, builds[0].maxHp),
      newFighter(START_X[1], -1, 0, builds[1].maxHp),
    ],
    // 上一场被打坏、丢了招的构成换回完好的
    builds: [freshBuild(builds[0]), freshBuild(builds[1])],
    gear: [gearFull(builds[0]), gearFull(builds[1])],
    projectiles: [],
    adv: newAdv(), training: { p2AutoBlock: false }, events: [], freeze: 0,
  };
}

/** 开局时各部位的耐久：满的。构成没带耐久数据（测试、没穿装备）就全是 0 */
function gearFull(b: FighterBuild): number[] {
  return b.gear ? [...b.gear.max] : GEAR_SLOTS.map(() => 0);
}

/**
 * 装备挨打：按打在多高扣那一段各部位的耐久（防住了只磨防御的部位）。
 * 有部位耐久归零 = 被打坏：发一个 break 事件；坏的是带绑定技能的部位时，构成换成少了那些招的（属性不变）
 */
function wearGear(s: GameState, ai: 0 | 1, h: HitInfo, amount: number, blocked: boolean, projectile: boolean): void {
  const di = ai === 0 ? 1 : 0;
  const b = s.builds[di];
  const g = b.gear;
  if (!g) return;
  const d = s.fighters[di];
  const left = s.gear[di];
  const height = Math.trunc(((h.y - Math.trunc(d.y / SUB)) * 100) / b.sizePct);
  // 从背后挨打（才扣后背）：飞行道具看它往哪飞（顺着挨打的人面朝的方向飞 = 从背后来）；
  // 拳脚看出招的人站在哪一边（在挨打的人身后 = 背后，正好重叠时看击退方向）
  const side = s.fighters[ai].x - d.x;
  const fromBehind = projectile || side === 0 ? h.dir === d.facing : Math.sign(side) === -d.facing;
  let broke = false;
  for (const [i, cut] of gearCuts(height, amount, blocked, d.crouching, fromBehind)) {
    if (g.max[i] <= 0 || left[i] <= 0) continue;
    left[i] = Math.max(0, left[i] - cut);
    if (left[i] > 0) continue;
    broke = true;
    s.events.push({ kind: 'break', attacker: ai, x: h.x, y: h.y, heavy: true, combo: 0, damage: 0, slot: GEAR_SLOTS[i] });
  }
  if (!broke) return;
  const next = brokenBuild(g, brokenMask(g, left));
  if (!next) return;
  next.gear = g;
  // 正在出的招、还在飞的飞行道具可能正是刚丢掉的（自定义招式的数据只在构成里）：这一下还让它打完
  const keep = [d.move?.id, ...s.projectiles.filter((p) => p.owner === di).map((p) => p.moveId)];
  for (const id of keep) if (id && b.moveData[id] && !next.moveData[id]) next.moveData[id] = b.moveData[id];
  // 过载中：换上的构成也照样提速（按新构成的重量算）
  s.builds[di] = d.overload ? withOverload(next, d.overloadPct ?? 100) : next;
}

/**
 * 超级破坏：这一下把对手打倒了，而且够重（重攻击、投出去的那一下、超必杀）→ 发一个 finish 事件，
 * slot 是打飞哪一段的装备（high / mid / low / all）。纯演出，逻辑上什么都不改（见 logic/gear.ts 的 finishRegion）
 */
function finishBreak(s: GameState, ai: 0 | 1, h: HitInfo, heavy: boolean): void {
  const di = ai === 0 ? 1 : 0;
  const b = s.builds[di];
  const height = Math.trunc(((h.y - Math.trunc(s.fighters[di].y / SUB)) * 100) / b.sizePct);
  const region = finishRegion(b.gear?.max, height, heavy || !!h.release, !!h.m.super);
  if (region) s.events.push({ kind: 'finish', attacker: ai, x: h.x, y: h.y, heavy: true, combo: 0, damage: 0, slot: region, move: h.m.id });
}

/**
 * 修装备（过载结束）：每个部位回复满耐久的 pct%，不超过满值。打坏的部位修回来，丢的技能跟着回来（构成换回那一份）
 */
function repairGear(s: GameState, i: 0 | 1, pct: number): void {
  const b = s.builds[i];
  const g = b.gear;
  if (!g) return;
  const left = s.gear[i];
  const before = brokenMask(g, left);
  let fixed = false;
  g.max.forEach((max, k) => {
    if (max <= 0 || left[k] >= max) return;
    left[k] = Math.min(max, left[k] + Math.max(1, Math.trunc((max * pct) / 100)));
    fixed = true;
  });
  if (!fixed) return;
  const f = s.fighters[i];
  s.events.push({ kind: 'repair', attacker: i, x: Math.trunc(f.x / SUB), y: Math.trunc(f.y / SUB) + 90, heavy: false, combo: 0, damage: 0 });
  const mask = brokenMask(g, left);
  if (mask === before) return;
  const next = brokenBuild(g, mask);
  if (!next) return;
  next.gear = g;
  // 正在出的招的数据（自定义招式只在构成里）留着，这一下还让它打完
  const id = f.move?.id;
  if (id && b.moveData[id] && !next.moveData[id]) next.moveData[id] = b.moveData[id];
  s.builds[i] = next;
}

function resetRound(s: GameState): void {
  const [a, b] = s.fighters;
  s.fighters = [
    // 能量跨回合保留
    newFighter(START_X[0], 1, a.roundWins, s.builds[0].maxHp, a.meter),
    newFighter(START_X[1], -1, b.roundWins, s.builds[1].maxHp, b.meter),
  ];
  s.projectiles = [];
  s.decoys = [];
  // 过载不带到下一回合：跟重量走的参数换回原样
  s.builds = [withWeight(s.builds[0], s.builds[0].stats.wgt), withWeight(s.builds[1], s.builds[1].stats.wgt)];
  s.freeze = 0;
  s.phase = 'intro';
  s.phaseFrame = 0;
  s.timer = ROUND_TIME;
  s.winner = -1;
  s.adv = newAdv();
}

/** 重开整场比赛（保留训练设置与全局帧号）；传入 builds 则同时更换配装 */
export function resetMatch(s: GameState, builds: [FighterBuild, FighterBuild] = s.builds): void {
  const { training, frame, rules } = s;
  Object.assign(s, createGame(builds));
  s.training = training;
  s.frame = frame;
  if (rules) s.rules = rules;
}

export function step(s: GameState, rawInputs: readonly [number, number]): void {
  s.frame++;
  s.events = [];
  const canAct = s.phase === 'fight';
  for (let i = 0; i < 2; i++) {
    const f = s.fighters[i];
    f.inputs.unshift(canAct ? cleanInput(rawInputs[i]) : 0);
    f.inputs.length = INPUT_HISTORY;
    if (s.training.fullMeter) f.meter = METER_MAX;
  }
  // 超必杀定格：只记录输入（可以趁机输入下一招），其他都不动
  if (s.freeze > 0) {
    s.freeze--;
    return;
  }

  updateFighter(s, 0, canAct);
  updateFighter(s, 1, canAct);

  const [a, b] = s.fighters;
  clampX(a, s.builds[0]);
  clampX(b, s.builds[1]);
  if (!passing(s, 0) && !passing(s, 1)) separate(a, b, s.builds[0], s.builds[1]);
  faceOpponent(a, b);
  faceOpponent(b, a);

  trackAdvantage(s);
  // 替身 / 分身先结算：打到替身 / 分身上的那一下就不会再打到主人
  updateDecoys(s);
  if (s.phase === 'fight') detectHits(s);
  updateProjectiles(s);
  regenerate(s);
  updatePhase(s);
}

/**
 * 周期类自动技能（被动）：不用按键，每过一个雷达周期自己放一次，不占出招动作。
 * 周期看头上的雷达：默认 base，每点科技 -perTech，被动「雷达增幅」再 -boost，最短 min；
 * 头部装备被打坏（或者没戴）= 没有雷达，固定 broken，什么都缩不短。构成不带耐久数据（测试、打不坏的敌人）按默认算
 */
export const AUTO = {
  base: 20 * FPS,
  broken: 60 * FPS,
  min: 8 * FPS,
  perTech: 30,
  boost: 4 * FPS,
  /** 几个自动技能开局各错开这么多帧，不会同一帧全放 */
  stagger: 60,
  /** 自动飞弹放的飞行道具（招式 id） */
  missile: 'fx_auto_missile',
  /** 自动护盾持续帧 */
  shieldLife: 3 * FPS,
  /** 自动修复：每个部位回复满耐久的百分之几 */
  repairPct: 8,
  /** 自动回血：一次回多少 */
  heal: 70,
} as const;

/** 周期类自动技能的被动 id，下标就是 Fighter.auto 的下标 */
export const AUTO_SKILLS = ['auto_missile', 'auto_shield', 'auto_repair', 'auto_heal'] as const;

/** 雷达没了：头部装备被打坏，或者没戴头部装备 */
export function radarBroken(s: GameState, i: number): boolean {
  return !!s.builds[i].gear && (s.gear[i]?.[0] ?? 0) <= 0;
}

/** 这个角色现在的雷达周期（帧） */
export function radarPeriod(s: GameState, i: number): number {
  if (radarBroken(s, i)) return AUTO.broken;
  const b = s.builds[i];
  const cut = Math.max(0, b.stats.tech) * AUTO.perTech + (b.passives.includes('radar_boost') ? AUTO.boost : 0);
  return Math.max(AUTO.min, AUTO.base - cut);
}

/** 这些状态下飞弹放不出来（挨打、倒地、被抓），顺延到能动的那一帧 */
const NO_FIRE: ReadonlySet<StateKind> = new Set<StateKind>(['hitstun', 'airHit', 'knockdown', 'getup', 'ko', 'thrown']);

/** 周期类自动技能：各自计时，到点就放；这一帧放不了的（没东西可修、满血、正在挨打）先留着，能放了马上放 */
function autoSkills(s: GameState, i: 0 | 1): void {
  const f = s.fighters[i];
  const b = s.builds[i];
  if (s.phase !== 'fight' || f.hp <= 0 || !AUTO_SKILLS.some((id) => b.passives.includes(id))) return;
  const t = (f.auto ??= AUTO_SKILLS.map((_, k) => -k * AUTO.stagger));
  const period = radarPeriod(s, i);
  const px = Math.trunc(f.x / SUB);
  const py = Math.trunc(f.y / SUB) + 90;
  AUTO_SKILLS.forEach((id, k) => {
    if (!b.passives.includes(id)) return;
    if (++t[k] < period) return;
    let fired = false;
    if (id === 'auto_missile') {
      const m = moveOf(b, AUTO.missile);
      const pr = m?.projectile;
      if (pr && !NO_FIRE.has(f.state)) {
        // 从肩上放出去；蹲着的时候跟着矮下来
        const y = f.crouching ? pr.y - 34 : pr.y;
        s.projectiles.push({
          owner: i, moveId: m.id,
          x: f.x + scalePx(pr.x, b.sizePct) * SUB * f.facing,
          y: f.y + scalePx(y, b.sizePct) * SUB,
          vx: pr.vx * f.facing,
          ...(pr.vy ? { vy: pr.vy } : {}),
          life: pr.life,
        });
        fired = true;
      }
    } else if (id === 'auto_shield') {
      f.shield = Math.max(f.shield ?? 0, AUTO.shieldLife);
      fired = true;
    } else if (id === 'auto_repair') {
      const g = b.gear;
      if (g && g.max.some((max, n) => max > 0 && s.gear[i][n] < max)) {
        repairGear(s, i, AUTO.repairPct);
        fired = true;
      }
    } else if (f.hp < b.maxHp) {
      f.hp = Math.min(b.maxHp, f.hp + AUTO.heal);
      fired = true;
    }
    if (!fired) return;
    t[k] = 0;
    if (id !== 'auto_repair') s.events.push({ kind: 'auto', slot: id, attacker: i, x: px, y: py, heavy: false, combo: 0, damage: 0 });
  });
}

/** 周期招式能自己出手的状态：站着、走着、蹲着（跑、跳、挨打、出招中都等着） */
const CYCLE_READY: ReadonlySet<StateKind> = new Set<StateKind>(['idle', 'walkF', 'walkB', 'crouch']);

/** 这一招现在的周期（帧）：雷达没了 × 3/2；带 BOSS 气场、体力掉到一半以下 × 7/10 */
export function cyclePeriod(s: GameState, i: 0 | 1, m: MoveData): number {
  let p = m.cycle!.period;
  if (radarBroken(s, i)) p = Math.trunc((p * 3) / 2);
  const b = s.builds[i];
  if (b.passives.includes('boss_aura') && s.fighters[i].hp * 2 < b.maxHp) p = Math.trunc((p * 7) / 10);
  return Math.max(1, p);
}

/**
 * 周期招式（MoveData.cycle）：各自计时，到点而且能动就自己出这一招；同一帧有几招到点，按解锁的顺序放第一个，其余的接着等。
 * 部位打坏换了构成，那一招不在 moves 里了就不再计时
 */
function cycleMoves(s: GameState, i: 0 | 1): void {
  const f = s.fighters[i];
  const b = s.builds[i];
  if (s.phase !== 'fight' || f.hp <= 0) return;
  const ids = b.moves.filter((id) => moveOf(b, id).cycle);
  if (!ids.length) return;
  const t = (f.cycle ??= {});
  const n = (f.cycleN ??= {});
  let fired = false;
  for (const id of ids) {
    const m = moveOf(b, id);
    const period = cyclePeriod(s, i, m);
    // 第一次在 first 帧后：起点往回拨
    t[id] ??= period - (m.cycle!.first ?? period);
    if (++t[id] < period || fired) continue;
    if (!CYCLE_READY.has(f.state) || f.y !== 0 || f.move) continue;
    const k = n[id] ?? 0;
    const alt = m.cycle!.alt;
    const go = alt && k % 2 === 1 && moveOf(b, alt) ? alt : id;
    f.crouching = false;
    beginMove(s, i, go);
    t[id] = 0;
    n[id] = k + 1;
    fired = true;
  }
}

function regenerate(s: GameState): void {
  s.fighters.forEach((f, i) => {
    f.calm++;
    if (f.shield && --f.shield === 0) {
      f.shieldHits = undefined;
      f.shieldBreak = undefined;
    }
    if (f.wakeInv) f.wakeInv--;
    if (f.awaken && --f.awaken === 0) {
      f.awakenCut = undefined;
      f.awakenMove = undefined;
      f.haste = undefined;
      f.zap = undefined;
    }
    if (f.magnet) {
      // 磁力牵引：把对手往自己这边拉；贴到身边、自己被破甲 / 倒下、对手已经倒下就不拉
      f.magnet--;
      const d = s.fighters[1 - i];
      if (s.phase === 'fight' && f.hp > 0 && d.hp > 0 && !f.armorBreak) {
        const gap = Math.abs(d.x - f.x) - (s.builds[i].pushHalf + s.builds[1 - i].pushHalf + 16) * SUB;
        if (gap > 0) {
          d.x += Math.sign(f.x - d.x) * Math.min(f.magnetVx ?? 0, gap);
          clampX(d, s.builds[1 - i]);
        }
      }
      if (!f.magnet) f.magnetVx = undefined;
    }
    if (f.overload && --f.overload === 0) {
      f.overloadPct = undefined;
      s.builds[i] = withWeight(s.builds[i], s.builds[i].stats.wgt);
      if (f.overloadRepair) repairGear(s, i as 0 | 1, f.overloadRepair);
      f.overloadRepair = undefined;
    }
    if (f.ironBody) f.ironBody--;
    // 装甲机体：破甲倒计时；没破甲时破甲槽每帧回落 1
    if (f.armorBreak) f.armorBreak--;
    else if (f.armorDmg) f.armorDmg--;
    autoSkills(s, i as 0 | 1);
    cycleMoves(s, i as 0 | 1);
  });
}

// ---------------------------------------------------------------- 角色状态机

function enter(f: Fighter, st: StateKind): void {
  if (st !== 'air') f.jetDash = 0;
  // 等着转身出的落地招：一离开落地状态（被打、自己出了别的招）就作废
  if (st !== 'land') delete f.landNext;
  f.state = st;
  f.stateFrame = 0;
  if (st === 'crouch') f.crouching = true;
  else if (st === 'idle' || st === 'walkF' || st === 'walkB' || st === 'jumpSquat' || st === 'air') {
    f.crouching = false;
  }
}

/** 招式实际总帧数：普通技受敏捷收招修正，至少保留 2 帧收招 */
export function moveDuration(m: MoveData, b: FighterBuild): number {
  const cut = m.special ? 0 : Math.max(0, Math.min(b.recoveryCut, m.recovery - 2));
  return moveTotal(m) - cut;
}

function updateFighterCore(s: GameState, i: 0 | 1, canAct: boolean): void {
  const f = s.fighters[i];
  const b = s.builds[i];
  if (f.hitstop > 0) {
    f.hitstop--;
    // 顿帧期间允许输入取消（等价于把取消输入缓冲到顿帧结束）
    if (canAct && f.state === 'attack') tryCancel(s, i);
    else if (canAct && f.state === 'air') tryAirCancel(s, i);
    return;
  }
  if (f.slide !== 0) {
    f.x += f.slide;
    f.slide = Math.trunc((f.slide * 80) / 100);
  }
  f.stateFrame++;
  if (f.move && !holdCharge(s, i)) f.move.frame++;

  switch (f.state) {
    case 'jumpSquat':
      if (f.stateFrame >= CHAR.jumpSquat) {
        // 起跳那一帧还按着上 = 普通跳；已经松开了（轻点一下上）= 小跳
        const hop = !(f.inputs[0] & IN.UP);
        enter(f, 'air');
        f.vy = hop ? Math.trunc((b.jumpVy * CHAR.hopPct) / 100) : b.jumpVy;
        f.hop = hop || undefined;
      }
      break;
    case 'air': {
      const dm = f.move ? moveOf(b, f.move.id) : null;
      if (dm?.vault && f.move!.vault) {
        vaultStep(s, i, dm.vault.frames);
        break;
      }
      // 空中的扑袭：先悬着振翅蓄力（hover），到了那一帧往前上方弹出去，之后跟着重力落
      const hang = !!dm?.leap?.hover && f.move!.frame < dm.leap.frame;
      if (hang) {
        f.vx = 0;
        f.vy = 0;
      }
      if (dm?.leap && f.move!.frame === dm.leap.frame) {
        f.vx = dm.leap.vx * f.facing;
        f.vy = dm.leap.vy;
      }
      if (dm?.dive && f.move!.frame >= dm.startup - 1) {
        f.jetDash = 0;
        f.vx = dm.dive.vx * f.facing;
        f.vy = -dm.dive.vy;
      }
      if (dm?.projectile) {
        const n = volleyIndex(dm, f.move!.frame);
        if (n >= 0) spawnProjectile(s, i, dm, n);
      }
      if (dm?.closeIn && f.move!.close) closeStep(s, i, dm.closeIn);
      if (dm?.extraShot && f.move!.frame === extraShotFrame(dm)) spawnExtraShot(s, i, dm);
      // 御风：空中按着左右微微挪动（下冲、喷射冲刺时不管）
      if (b.passives.includes('air_drift') && !f.jetDash && !dm?.dive && !hang) {
        const held = f.inputs[0];
        f.x += held & IN.RIGHT ? CHAR.airDrift : held & IN.LEFT ? -CHAR.airDrift : 0;
      }
      if (f.jetDash) {
        // 喷射冲刺：悬空平飞（可以在途中出空中攻击），结束后留三分之一的速度继续落
        f.x += f.vx;
        if (--f.jetDash === 0) f.vx = Math.trunc(f.vx / 3);
      } else if (!hang) airPhysics(f, b);
      // 打满段数就收招的空中招（空旋刃）：最后一段打完、顿帧过去，就变回普通的跳跃往下落，落地也不接 landInto
      if (dm?.multi?.end && f.move && (f.move.hitN ?? 0) >= dm.multi.count) f.move = null;
      if (f.y <= 0) {
        // 跳起来的招没走完就落地（扑空）：落地硬直加长
        const lag = f.move && !f.move.hit ? (dm?.leap?.landing ?? 0) : 0;
        // 落地接着出一招（压制砸地）
        const into = f.move && dm?.landInto ? landMove(b, dm.landInto) : undefined;
        land(f);
        if (lag) f.stateFrame = CHAR.landing - lag;
        if (into) {
          // 对手跑到了身后（滚着穿过去了）：先转身，转完再出脚，不然脚是朝着背后踢的
          const o = s.fighters[i === 0 ? 1 : 0];
          if (o.x !== f.x && (o.x > f.x ? 1 : -1) !== f.facing) f.landNext = into;
          else beginMove(s, i, into);
        }
      }
      else if (f.move && f.move.frame >= moveDuration(moveOf(b, f.move.id), b)) f.move = null;
      break;
    }
    case 'land':
      // 落地先转身（落地状态会自动面向对手），转完接着出落地的那一招
      if (f.landNext) {
        if (f.stateFrame >= CHAR.turnFrames) {
          const id = f.landNext;
          delete f.landNext;
          beginMove(s, i, id);
        }
        break;
      }
      if (f.stateFrame >= CHAR.landing) enter(f, 'idle');
      break;
    case 'runStop':
      if (f.stateFrame >= b.runStop) enter(f, 'idle');
      break;
    case 'backdash':
      // 前段后移，最后 backdashLand 帧落地缓冲；起手 backdashInvuln 帧无敌（见 hurtboxes）
      if (f.stateFrame <= b.backdashFrames - CHAR.backdashLand) f.x -= spd(f, b.backdashVx) * f.facing;
      if (f.stateFrame >= b.backdashFrames) enter(f, 'idle');
      break;
    case 'attack': {
      const mv = f.move!;
      const m = moveOf(b, mv.id);
      if (m.leap && mv.frame === m.leap.frame) {
        // 跳起来的招（扑袭）：离地，接下来按空中状态走（招式保留）
        enter(f, 'air');
        f.vx = m.leap.vx * f.facing;
        f.vy = m.leap.vy;
        f.y += f.vy;
        break;
      }
      if (m.advance && mv.frame >= m.advance.from && mv.frame < m.advance.to) f.x += m.advance.vx * f.facing;
      // 吸收架势里可以走（接化发）：按着前 / 后照走路的速度移动
      if (m.absorb?.walk && mv.frame >= m.absorb.frames[0] && mv.frame <= m.absorb.frames[1]) {
        if (f.inputs[0] & forwardBit(f.facing)) f.x += spd(f, b.walkFwd) * f.facing;
        else if (f.inputs[0] & backBit(f.facing)) f.x -= spd(f, b.walkBack) * f.facing;
      }
      if (m.projectile) {
        const n = volleyIndex(m, mv.frame);
        if (n >= 0) spawnProjectile(s, i, m, n);
      }
      if (mv.slip && m.slipBehind) slipStep(s, i, m.slipBehind);
      if (mv.close && m.closeIn) closeStep(s, i, m.closeIn);
      if (m.shield && mv.frame === m.shield.frame) {
        f.shield = m.shield.life;
        f.shieldHits = m.shield.hits;
        f.shieldBreak = m.shield.breakStun;
      }
      if (m.ironBody && mv.frame === m.ironBody.frame) f.ironBody = m.ironBody.life;
      if (m.overload && mv.frame === m.overload.frame) startOverload(s, i, m.overload);
      if (m.magnet && mv.frame === m.magnet.frame) {
        f.magnet = Math.max(1, m.magnet.life);
        f.magnetVx = m.magnet.vx;
      }
      if (m.awaken && mv.frame === m.awaken.frame) {
        f.awaken = Math.max(1, m.awaken.life);
        f.awakenCut = m.awaken.cut;
        f.awakenMove = m.id;
        f.haste = m.awaken.speedPct || undefined;
        f.zap = m.awaken.dmgPct || undefined;
      }
      if (m.extraShot && mv.frame === extraShotFrame(m)) spawnExtraShot(s, i, m);
      if (m.decoy && mv.frame === m.decoy.frame) spawnDecoy(s, i, m.decoy.kind);
      if (mv.frame >= (mv.until ?? moveDuration(m, b))) {
        f.move = null;
        enter(f, m.stance === 'crouch' ? 'crouch' : 'idle');
      }
      break;
    }
    case 'blockstun':
      if (canAct && tryGuardCancel(s, i)) break;
      if (--f.stun <= 0) enter(f, f.crouching ? 'crouch' : 'idle');
      break;
    case 'hitstun':
      // 空中的受击硬直（硬吃的骨头踢）：照常往下落，落地接着站着硬直
      if (f.y > 0) {
        airPhysics(f, b);
        if (f.y <= 0) stopOnGround(f);
      }
      // 硬直完了人还在半空（在高处挨的打、构成轻落得慢）：变回普通的跳跃接着往下落，不然站着的状态没有重力，人就悬在空中
      if (--f.stun <= 0) enter(f, f.y > 0 ? 'air' : f.crouching ? 'crouch' : 'idle');
      break;
    case 'thrown':
      // 拆投窗口内按投技 = 拆投；窗口结束就被投出去
      if (canAct && !grabNoTech(s, i === 0 ? 1 : 0) && throwPressed(s, f)) techThrow(s, i);
      else {
        f.stun--;
        grabBeat(s, i === 0 ? 1 : 0);
        if (f.stun <= 0) landThrow(s, i === 0 ? 1 : 0);
      }
      break;
    case 'airHit': {
      // 受身：落地前按任意攻击键，落地时翻滚起身，不倒地
      if (canAct && !f.ukemi && b.passives.includes('air_tech') && f.inputs[0] & ATTACK_BUTTONS & ~f.inputs[1]) f.ukemi = true;
      const vx = f.vx;
      airPhysics(f, b);
      if (f.y <= 0) {
        stopOnGround(f);
        if (f.ukemi) {
          f.ukemi = undefined;
          enter(f, 'getup');
          f.stun = CHAR.techRoll;
          // 顺着被打飞的方向滚开
          f.techRoll = vx > 0 ? 1 : vx < 0 ? -1 : f.facing === 1 ? -1 : 1;
          s.events.push({ kind: 'ukemi', attacker: i, x: Math.trunc(f.x / SUB), y: 40, heavy: false, combo: 0, damage: 0 });
        } else {
          enter(f, 'knockdown');
          f.stun = CHAR.knockdownLie;
        }
      }
      break;
    }
    case 'knockdown':
      if (--f.stun <= 0) {
        enter(f, 'getup');
        f.stun = CHAR.getup;
      }
      break;
    case 'getup':
      if (f.techRoll && f.stateFrame <= CHAR.techRoll - CHAR.techRollLand) {
        f.x += f.techRoll * Math.trunc((CHAR.techRollDist * SUB) / (CHAR.techRoll - CHAR.techRollLand));
      }
      if (--f.stun <= 0) {
        f.techRoll = undefined;
        enter(f, 'idle');
        f.wakeInv = CHAR.wakeInvuln;
      }
      break;
    case 'ko':
      if (f.y > 0 || f.vy > 0) {
        airPhysics(f, b);
        if (f.y <= 0) stopOnGround(f);
      }
      break;
    default:
      break;
  }

  if (isActionable(f)) {
    f.combo = 0;
    if (canAct) groundControl(s, i);
    else if (f.state === 'walkF' || f.state === 'walkB' || f.state === 'run') enter(f, 'idle');
  } else if (canAct && f.state === 'attack') {
    if (!lightToThrow(s, i)) tryCancel(s, i);
  } else if (canAct && f.state === 'air' && !f.move) {
    if (!tryDoubleJump(f, b) && canAirAct(f, b)) tryAirAttack(s, f);
  } else if (canAct && f.state === 'air') {
    tryAirCancel(s, i);
  }
}

/** 一跳能喷射几次：构成里有几个 jet_jump（背包、腿甲各给一个；部位打坏就少一个） */
export function jetCharges(b: FighterBuild): number {
  return b.passives.filter((p) => p === 'jet_jump').length;
}

/** 被动「二段跳」：空中重新按下上（需先松开）。喷射跳可以按喷射的次数连着用 */
function tryDoubleJump(f: Fighter, b: FighterBuild): boolean {
  const jets = jetCharges(b);
  const jet = jets > 0;
  if (jet ? (f.jetsUsed ?? 0) >= jets : f.airJumped || !b.passives.includes('double_jump')) return false;
  // 喷射冲刺：空中「前前」/「后后」，和地面奔跑/后跳同样的按法。和向上的喷射跳共用一次
  if (jet && f.stateFrame >= 2) {
    const d = doubleTap(f, 6) ? 1 : doubleTap(f, 4) ? -1 : 0;
    if (d) {
      const speed = Math.trunc((spd(f, b.runSpeed) * CHAR.jetDashPct) / 100);
      f.vx = d * f.facing * (d > 0 ? speed : Math.trunc((speed * CHAR.jetBackPct) / 100));
      f.vy = 0;
      f.jetDash = CHAR.jetDashFrames;
      f.jetDir = d;
      f.airJumped = true;
      f.jetsUsed = (f.jetsUsed ?? 0) + 1;
      f.stateFrame = 0;
      return true;
    }
  }
  if (!(f.inputs[0] & IN.UP) || f.inputs[1] & IN.UP) return false;
  f.jetDir = 0;
  const held = f.inputs[0];
  const dir = held & forwardBit(f.facing) ? 1 : held & backBit(f.facing) ? -1 : 0;
  f.vy = Math.trunc((b.jumpVy * (jet ? 95 : 85)) / 100);
  f.vx = dir * spd(f, b.jumpVx) * f.facing;
  f.airJumped = true;
  if (jet) f.jetsUsed = (f.jetsUsed ?? 0) + 1;
  f.stateFrame = 0;
  return true;
}

function groundControl(s: GameState, i: 0 | 1): void {
  const f = s.fighters[i];
  const b = s.builds[i];
  if (throwPressed(s, f)) {
    startMove(f, b, f.inputs[0] & backBit(f.facing) ? 'throw_b' : 'throw_f');
    return;
  }
  const q = takeQuick(s, i, () => true);
  if (q) {
    beginMove(s, i, q, true);
    return;
  }
  const id = takePress(s, f, (btn, k) => chooseGroundMove(s, i, btn, k, () => true));
  if (id) {
    beginMove(s, i, id);
    return;
  }
  const held = f.inputs[0];
  const fwd = (held & forwardBit(f.facing)) !== 0;
  const back = (held & backBit(f.facing)) !== 0;
  const running = f.state === 'run';
  // 被动「重型机体」：太重了跳不起来，按上当没按
  if (held & IN.UP && !b.passives.includes('heavy_frame')) {
    enter(f, 'jumpSquat');
    // 在起跳时重置（被打落地不会经过 land()）
    f.airActionUsed = false;
    f.airActs = 0;
    f.airUsed = [];
    f.airJumped = false;
    f.jetsUsed = 0;
    // 跑动中起跳跳得更远
    f.vx = spd(f, fwd ? (running ? b.runJumpVx : b.jumpVx) : back ? -b.jumpVx : 0) * f.facing;
    return;
  }
  if (held & IN.DOWN) {
    if (f.state !== 'crouch') enter(f, 'crouch');
    return;
  }
  if (fwd) {
    if (running || doubleTap(f, 6)) {
      if (!running) enter(f, 'run');
      f.x += spd(f, b.runSpeed) * f.facing;
    } else {
      if (f.state !== 'walkF') enter(f, 'walkF');
      f.x += spd(f, b.walkFwd) * f.facing;
    }
    return;
  }
  if (running) {
    // 松开前进：带着惯性滑行刹车，期间不能行动（越重刹得越久）
    enter(f, 'runStop');
    f.slide = Math.trunc(spd(f, b.runSpeed) / 2) * f.facing;
    return;
  }
  if (back) {
    if (doubleTap(f, 4)) {
      enter(f, 'backdash');
      return;
    }
    if (f.state !== 'walkB') enter(f, 'walkB');
    f.x -= spd(f, b.walkBack) * f.facing;
    return;
  }
  if (f.state !== 'idle') enter(f, 'idle');
}

/** 「前前」/「后后」：方向刚按下的这一帧，且 dashWindow 帧内有过 方向-松开-方向 */
function doubleTap(f: Fighter, dir: 4 | 6): boolean {
  const bit = dir === 6 ? forwardBit(f.facing) : backBit(f.facing);
  if (!(f.inputs[0] & bit) || f.inputs[1] & bit) return false;
  return matchMotion(f.inputs, f.facing, `${dir}5${dir}`, 0, CHAR.dashWindow);
}

function buttonMatches(group: 'P' | 'K', b: ButtonName): boolean {
  return group === 'P' ? b === 'LP' || b === 'HP' : b === 'LK' || b === 'HK';
}

/** 变身（誓言觉醒）中每招少花多少能量 */
function meterCut(f: Fighter): number {
  return (f.awaken ?? 0) > 0 ? (f.awakenCut ?? 0) : 0;
}

/** 这一招实际要花多少能量（超必杀的格数 + cost，变身中减掉 awakenCut，最少 0）。防反另算（guardCost） */
export function meterCost(f: Fighter, m: MoveData): number {
  const raw = (m.super ?? 0) * CHAR.meterBar + (m.cost ?? 0);
  return raw ? Math.max(0, raw - meterCut(f)) : 0;
}

function guardCost(f: Fighter, m: MoveData): number {
  return Math.max(0, (m.guardCancel ?? 0) - meterCut(f));
}

/** 这一方现在的普通技表：变身中按变身招的 normals 换掉几个位置 */
export function normalsOf(s: GameState, i: 0 | 1): FighterBuild['normals'] {
  const b = s.builds[i];
  const f = s.fighters[i];
  if (!f || !(f.awaken ?? 0) || !f.awakenMove) return b.normals;
  const swap = moveOf(b, f.awakenMove).awaken?.normals;
  if (!swap) return b.normals;
  const out = { stand: { ...b.normals.stand }, crouch: { ...b.normals.crouch }, air: { ...b.normals.air } } as FighterBuild['normals'];
  for (const [slot, id] of Object.entries(swap)) {
    const [st, btn] = slot.split('.') as [keyof FighterBuild['normals'], ButtonName];
    if (id) (out[st] as Record<string, string>)[btn] = id;
  }
  return out;
}

export function canUseMove(s: GameState, i: 0 | 1, id: string): boolean {
  const m = moveOf(s.builds[i], id);
  // 超必杀：能量不够就当没这招（同样的指令会落到普通必杀技上）
  if ((m.super || m.cost) && s.fighters[i].meter < meterCost(s.fighters[i], m)) return false;
  // 变身中不能再变身（写了 refresh 的可以：时间重新算满，雷附）
  if (m.awaken && !m.awaken.refresh && (s.fighters[i].awaken ?? 0) > 0) return false;
  // 空中的招要离地够高才放得出来（扑袭）
  if (m.minHeight && s.fighters[i].y < m.minHeight * SUB) return false;
  // 自己的飞行道具还在场上时不能再发（陷阱不算：随时可以重新埋，旧的那个作废）
  if (m.projectile && !m.projectile.trap && !m.projectile.free) return !s.projectiles.some((p) => p.owner === i && limited(s, p));
  return true;
}

const METER_MAX = CHAR.meterBar * CHAR.meterBars;

/** 攒能量（封顶两格） */
function gainMeter(s: GameState, i: 0 | 1, amount: number): void {
  const f = s.fighters[i];
  f.meter = Math.min(METER_MAX, f.meter + Math.max(0, Math.trunc(amount)));
}

/** 放超必杀：扣能量、全场定格 */
function startSuper(s: GameState, i: 0 | 1, m: MoveData): void {
  const f = s.fighters[i];
  f.meter -= meterCost(f, m);
  s.freeze = CHAR.superFreeze;
  s.events.push({ kind: 'super', attacker: i, x: Math.trunc(f.x / SUB), y: 120, heavy: true, combo: 0, damage: 0, move: m.id });
}

/** 按键 → 招式：必杀技 > 特殊技 > 普通技。k 为按键所在的输入历史下标 */
function chooseGroundMove(
  s: GameState,
  i: 0 | 1,
  b: ButtonName,
  k: number,
  allow: (id: string, slot?: NormalSlot) => boolean,
): string | null {
  const f = s.fighters[i];
  const build = s.builds[i];
  // 构成里的必杀技/特殊技列表只含已解锁的招式，并已按指令优先级排好
  for (const id of build.specials) {
    const sm = moveOf(build, id);
    const mo = sm.motion!;
    if (
      sm.stance !== 'air' &&
      buttonMatches(mo.button, b) &&
      motionOk(s, f, mo, k) &&
      canUseMove(s, i, id) &&
      allow(id)
    ) {
      return id;
    }
  }
  const dir = numpad(f.inputs[k], f.facing);
  for (const id of build.commands) {
    const c = moveOf(build, id).command!;
    // 能量不够的（瞬身要半格）当没这招，落到同一个指令的下一招或普通技
    if (moveOf(build, id).stance !== 'air' && c.button === b && c.dir === dir && canUseMove(s, i, id) && allow(id)) return id;
  }
  const stance = dir <= 3 ? 'crouch' : 'stand';
  const id = normalsOf(s, i)[stance][b];
  return allow(id, `${stance}.${b}`) ? id : null;
}

/** 从输入缓冲中找出最近一次按下且 pick 认可的按键，并标记为已消耗 */
function takePress(
  s: GameState,
  f: Fighter,
  pick: (b: ButtonName, k: number) => string | null,
): string | null {
  for (let k = 0; k < BUFFER_FRAMES; k++) {
    const at = s.frame - k;
    if (at <= f.consumed) break;
    const now = f.inputs[k];
    const before = f.inputs[k + 1];
    for (const b of BUTTON_PRIORITY) {
      const bit = IN[b];
      if (now & bit && !(before & bit)) {
        const id = pick(b, k);
        if (id) {
          f.consumed = at;
          return id;
        }
      }
    }
  }
  return null;
}

function startMove(f: Fighter, b: FighterBuild, id: string): void {
  f.move = { id, frame: 0, contact: false, hit: false, armored: false };
  // 起身无敌只护着投技（起身投不被压制的轻拳打断），出别的招就没了
  if (f.wakeInv && !moveOf(b, id).grab) f.wakeInv = 0;
  enter(f, 'attack');
  f.crouching = moveOf(b, id).stance === 'crouch';
  f.vx = 0;
}

/** 衍生技：当前招式之后、按下 b 键（输入历史下标 k）能接的衍生技 */
function pickFollowUp(s: GameState, i: 0 | 1, b: ButtonName, k: number): string | null {
  const f = s.fighters[i];
  const build = s.builds[i];
  const mv = f.move!;
  for (const id of build.followUps) {
    const fu = moveOf(build, id).followUp!;
    if (!fu.after.includes(mv.id)) continue;
    // 带时间窗的：那几帧里随时能接，不管打没打中；不带的要先碰到对手
    if (fu.window) {
      if (mv.frame < fu.window[0] || mv.frame > fu.window[1]) continue;
    } else if (fu.on === 'miss') {
      // 没打中才能接：判定结束（打空、被防都定了）以后的收招里
      const pm = moveOf(build, mv.id);
      if (mv.hit || mv.frame < pm.startup - 1 + pm.active) continue;
    } else if (!mv.contact || ((fu.on ?? 'hit') === 'hit' && !mv.hit)) continue;
    if (fu.button === 'P' || fu.button === 'K' ? !buttonMatches(fu.button, b) : fu.button !== b) continue;
    const pad = numpad(f.inputs[k], f.facing);
    if (fu.dir !== undefined && pad !== fu.dir) continue;
    if (fu.dirs && !fu.dirs.includes(pad)) continue;
    if (!canUseMove(s, i, id)) continue;
    return id;
  }
  return null;
}

function tryCancel(s: GameState, i: 0 | 1): void {
  const f = s.fighters[i];
  const mv = f.move;
  if (!mv) return;
  const b = s.builds[i];
  // 闪避成功：剩下的帧可以取消出任何招（不能接着再闪避）。替身躲着的时候（freeFrom 之后）也一样
  const fm = moveOf(b, mv.id);
  if (mv.evaded || (fm.freeFrom !== undefined && mv.frame >= fm.freeFrom)) {
    const q = takeQuick(s, i, (id) => !moveOf(b, id).evade);
    if (q) return beginMove(s, i, q, true);
    const id = takePress(s, f, (btn, k) => chooseGroundMove(s, i, btn, k, (id) => !moveOf(b, id).evade));
    if (id) beginMove(s, i, id);
    return;
  }
  // 衍生技优先于普通取消（带时间窗的衍生技没碰到对手也能接）
  if (b.followUps.length) {
    const fu = takePress(s, f, (btn, k) => pickFollowUp(s, i, btn, k));
    if (fu) return beginMove(s, i, fu);
  }
  if (!mv.contact) return;
  const cur = moveOf(b, mv.id);
  // 一键连招接衍生技：这一招后面有能接的衍生技，按重拳就接，不用管它本来要按哪个键、哪个方向
  const autoFollow = (): boolean => {
    if (!b.followUps.length) return false;
    const fu = takePress(s, f, (btn) => (btn === AUTO_BUTTON ? autoFollowUp(s, i) : null));
    if (!fu) return false;
    beginMove(s, i, fu);
    f.move!.auto = 2;
    return true;
  };
  if (!cur.cancelInto && !cur.specialCancel && !cur.cancelTo) {
    autoFollow();
    return;
  }
  // 技能键也能取消：和搓招一样，只有能取消接必杀技的招才行（cancelTo 只接点名的几招）
  if (cur.specialCancel || cur.cancelTo) {
    const q = takeQuick(s, i, (id) => !!moveOf(b, id).special && (!!cur.specialCancel || !!cur.cancelTo?.includes(id)));
    if (q) return beginMove(s, i, q, true);
  }
  // 普通技按按键位置判断能否接续，所以被装备替换过的位置照样能连
  // 连携小技（chain）：接在能取消的普通技后面；小技、必杀技后面不能再接小技
  const allow = (id: string, slot?: NormalSlot) => {
    const m = moveOf(b, id);
    if (m.special) return !!cur.specialCancel || !!cur.cancelTo?.includes(id);
    if (m.chain && !slot) return !cur.chain && !cur.special && !cur.command && !cur.followUp;
    return !!slot && !!cur.cancelInto?.includes(slot);
  };
  const id = takePress(s, f, (b, k) => chooseGroundMove(s, i, b, k, allow));
  if (id) return beginMove(s, i, id);
  if (autoFollow()) return;
  // 一键连招：上面什么都接不出来时，再按重拳就自动接下一步
  const auto = takePress(s, f, (btn) => (btn === AUTO_BUTTON ? autoNext(s, i) : null));
  if (auto) {
    const step = !cur.chain && moveOf(b, auto).chain ? 1 : 2;
    // 收尾的必杀技 / 超必杀和技能键一样伤害打折；中间的小技不打折
    beginMove(s, i, auto, step === 2 && !!moveOf(b, auto).special);
    f.move!.auto = step;
  }
}

/** 一键连招按哪个键 */
export const AUTO_BUTTON: ButtonName = 'HP';

/**
 * 一键连招的下一步（当前招已经碰到对手）：
 *   能取消的普通技 → 最快的连携小技 → 收尾。
 * 收尾：能量够就放超必杀（挑最贵的），不够就放普通必杀技（挑接得上的里面最疼的）；够不着对手的招排在最后；
 * 一招必杀技都没有时用另一个小技收尾。手动接的小技（→ + 键）后面同样可以按重拳收尾。
 */
function autoNext(s: GameState, i: 0 | 1): string | null {
  const f = s.fighters[i];
  const b = s.builds[i];
  const mv = f.move!;
  const cur = moveOf(b, mv.id);
  // 必杀技接必杀技（四鞭 → 五鞭）：收尾之后再按重拳接点名的那一招
  if (cur.cancelTo) {
    const next = cur.cancelTo.find((id) => b.specials.includes(id) && canUseMove(s, i, id));
    if (next) return next;
  }
  if (cur.special || cur.followUp || (cur.command && !cur.chain) || cur.stance === 'air') return null;
  // 同一个指令被排在前面的招占着的小技（大师马的三鞭占了崩掌的 → + 轻拳）手动按不出来，一键连招也不用
  const sameCmd = (x: string, y: string) => {
    const cx = moveOf(b, x).command;
    const cy = moveOf(b, y).command;
    return !!cx && !!cy && cx.dir === cy.dir && cx.button === cy.button;
  };
  const chains = b.commands.filter((id, n) => moveOf(b, id).chain && !b.commands.slice(0, n).some((o) => sameCmd(o, id)));
  if (!cur.chain) {
    if (!cur.specialCancel) return null;
    let link: string | null = null;
    for (const id of chains) if (!link || moveOf(b, id).startup < moveOf(b, link).startup) link = id;
    return link ?? autoEnder(s, i, cur);
  }
  if ((mv.auto ?? 0) >= 2) return null;
  const ender = autoEnder(s, i, cur);
  if (ender) return ender;
  let last: string | null = null;
  for (const id of chains) if (id !== mv.id && (!last || moveOf(b, id).damage > moveOf(b, last).damage)) last = id;
  return last;
}

/**
 * 一键连招接衍生技：当前招已经碰到对手，后面挂着的衍生技里第一个接得上的（按规则顺序）。
 * 只管「打中 / 碰到才能接」的；带时间窗的（盾牌冲锋跑起来后的滑铲 / 跃击）是自己选的岔路，不替玩家选
 */
function autoFollowUp(s: GameState, i: 0 | 1): string | null {
  const build = s.builds[i];
  const mv = s.fighters[i].move!;
  for (const id of build.followUps) {
    const fu = moveOf(build, id).followUp!;
    if (fu.window || fu.on === 'miss' || !fu.after.includes(mv.id)) continue;
    if (!mv.contact || ((fu.on ?? 'hit') === 'hit' && !mv.hit)) continue;
    if (canUseMove(s, i, id)) return id;
  }
  return null;
}

/** 一键连招的收尾招：见 autoNext */
function autoEnder(s: GameState, i: 0 | 1, cur: MoveData): string | null {
  const b = s.builds[i];
  // 对手身体最近的一侧离自己多远（像素）：前面几下会把对手推开，够不着的招不选
  // 再留 24 像素：对手挨了上一下还在往后滑，等收尾招出判定时会更远一点
  const gap = Math.trunc(Math.abs(s.fighters[1 - i].x - s.fighters[i].x) / SUB) - s.builds[1 - i].pushHalf + 24;
  let best: string | null = null;
  let bestScore = -1;
  for (const id of b.specials) {
    const m = moveOf(b, id);
    // 空中技、当身、闪避、投技（硬直里抓不到）不适合收尾；能量不够的超必杀、还在场上的飞行道具出不了
    // 花能量的必杀技（cost）也不选：一键连招不偷偷用掉能量，能量留给超必杀
    if (m.stance === 'air' || m.parry || m.evade || m.grab || m.cost || m.awaken || m.noAuto || !canUseMove(s, i, id)) continue;
    // 这个构成的一键连招不放超必杀（横板过关：能量留给技能键）
    if (m.super && b.autoSuper === false) continue;
    // 超必杀永远优先于普通必杀技，越贵越优先；其次是接得上的（发生不超过上一招的命中硬直）；最后比伤害
    const links = m.startup <= cur.hitstun ? 1 : 0;
    // 够得着最要紧（飞行道具一定够得着；其余看判定框最远处加上出招时的前冲）
    const adv = m.advance ? Math.trunc(((m.advance.to - m.advance.from) * m.advance.vx) / SUB) : 0;
    const reach = m.projectile || m.hitboxes.some((h) => scalePx(h.x + h.w, b.sizePct) + adv >= gap) ? 1 : 0;
    // 接得上的招里，后面还能再取消接一招的（四鞭 → 五鞭）优先：一键连招能多打一下
    const extend = m.cancelTo?.some((x) => b.specials.includes(x)) ? 1 : 0;
    const score = reach * 100_000_000 + (m.super ?? 0) * 1_000_000 + links * 100_000 + extend * 50_000 + m.damage;
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

/** 出招（超必杀另外扣能量、定格）。quick = 用技能键一键使出 */
function beginMove(s: GameState, i: 0 | 1, id: string, quick = false): void {
  const b = s.builds[i];
  startMove(s.fighters[i], b, id);
  if (quick) s.fighters[i].move!.quick = true;
  const m = moveOf(b, id);
  // 先转身面向对手（倒地追击：抱摔把人摔到了身后）
  if (m.faceFoe) {
    const f = s.fighters[i];
    const o = s.fighters[i === 0 ? 1 : 0];
    if (o.x !== f.x) f.facing = o.x > f.x ? 1 : -1;
  }
  if (m.super) startSuper(s, i, m);
  else if (m.cost) s.fighters[i].meter -= meterCost(s.fighters[i], m);
}

/**
 * 蓄力招（MoveData.charge）：到了蓄力帧还按着出招的键，就停在这一帧（返回 true，招式帧不前进），
 * 蓄满 full 帧或松开键就接着放
 */
function holdCharge(s: GameState, i: 0 | 1): boolean {
  const f = s.fighters[i];
  if (f.state !== 'attack' || !f.move) return false;
  const m = moveOf(s.builds[i], f.move.id);
  if (!m.charge || f.move.frame !== m.charge.at) return false;
  const n = f.move.charge ?? 0;
  if (n >= m.charge.full) return false;
  const bits = f.move.quick ? IN.SP : m.motion?.button === 'K' ? IN.LK | IN.HK : IN.LP | IN.HP;
  if (!(f.inputs[0] & bits)) return false;
  f.move.charge = n + 1;
  return true;
}

/** 这一招是蓄满了的蓄力招（不能防御） */
export function fullyCharged(f: Fighter, m: MoveData): boolean {
  return !!m.charge && !!f.move && (f.move.charge ?? 0) >= m.charge.full;
}

/** 技能键：方向 → 第几个槽（按面朝方向）。不按方向 / 上 = 0，前 = 1，下 = 2，后 = 3 */
export function quickSlotOf(dir: number): number {
  if (dir === 6 || dir === 9) return 1;
  if (dir <= 3) return 2;
  if (dir === 4 || dir === 7) return 3;
  return 0;
}

/**
 * 从输入缓冲里找技能键（刚按下、没被用过），取出对应槽的招式。
 * 地面只出地面招、空中只出空中招；能量不够、飞行道具还在等情况和搓招一样不出。
 */
function takeQuick(s: GameState, i: 0 | 1, allow: (id: string) => boolean): string | null {
  const f = s.fighters[i];
  const b = s.builds[i];
  if (!b.quick.length) return null;
  const air = f.state === 'air';
  for (let k = 0; k < BUFFER_FRAMES; k++) {
    const at = s.frame - k;
    if (at <= f.consumed) break;
    if (!(f.inputs[k] & IN.SP) || f.inputs[k + 1] & IN.SP) continue;
    const id = b.quick[quickSlotOf(numpad(f.inputs[k], f.facing))];
    if (!id) continue;
    const m = moveOf(b, id);
    if ((m.stance === 'air') !== air || !canUseMove(s, i, id) || !allow(id)) continue;
    f.consumed = at;
    return id;
  }
  return null;
}

/**
 * 搓招：招式数据里写的窗口比按指令长度给的窗口小，就按长度给的（老数据跟着放宽）。
 * 上一次用掉按键（出了招）那一帧以前的方向不算：一招的指令用过就作废，
 * 不然连着两次 236K 会被认成 236236K 的超必杀
 */
function motionOk(s: GameState, f: Fighter, mo: NonNullable<MoveData['motion']>, k: number): boolean {
  const window = Math.min(Math.max(mo.window, motionWindow(mo.input)), s.frame - f.consumed - k);
  return window > 0 && matchMotion(f.inputs, f.facing, mo.input, k, window);
}

/** 防反招能不能化解这段防御硬直里防住的攻击（guardLevels 限段位；拆投的硬直没有段位，限了段位的就不行） */
export function guardLevelOk(m: MoveData, f: Fighter): boolean {
  return !m.guardLevels || (!!f.blockedLevel && m.guardLevels.includes(f.blockedLevel));
}

/** 防反：防御硬直里按出已解锁的防反招，扣能量后立刻出招 */
function tryGuardCancel(s: GameState, i: 0 | 1): boolean {
  const f = s.fighters[i];
  const b = s.builds[i];
  if (!b.guards.length) return false;
  const id = takePress(s, f, (btn, k) => {
    for (const gid of b.guards) {
      const m = moveOf(b, gid);
      if (f.meter < guardCost(f, m)) continue;
      if (!guardLevelOk(m, f)) continue;
      if (m.command) {
        if (m.command.button === btn && m.command.dir === numpad(f.inputs[k], f.facing)) return gid;
      } else if (m.motion && buttonMatches(m.motion.button, btn) && motionOk(s, f, m.motion, k)) {
        return gid;
      }
    }
    return null;
  });
  if (!id) return false;
  const m = moveOf(b, id);
  f.meter -= guardCost(f, m);
  f.stun = 0;
  startMove(f, b, id);
  s.events.push({ kind: 'guardcancel', attacker: i, x: Math.trunc(f.x / SUB), y: 110, heavy: true, combo: 0, damage: 0, move: id });
  return true;
}

/** 正在闪避（招式的闪避帧内；或拥有「见切」时后跳的无敌帧） */
function evading(f: Fighter, b: FighterBuild): boolean {
  if (f.state === 'backdash') return f.stateFrame <= b.backdashInvuln && b.passives.includes('mikiri');
  if (f.state !== 'attack' || !f.move) return false;
  const ev = moveOf(b, f.move.id).evade;
  return !!ev && f.move.frame >= ev.frames[0] && f.move.frame <= ev.frames[1];
}

/** 翻滚穿身：闪避帧内不和对手推挤 */
function passing(s: GameState, i: 0 | 1): boolean {
  const f = s.fighters[i];
  if (!f.move || (f.state !== 'attack' && f.state !== 'air')) return false;
  const m = moveOf(s.builds[i], f.move.id);
  // 穿身的招（地上、空中都行）：这几帧不推挤
  if (m.passThrough && f.move.frame >= m.passThrough[0] && f.move.frame <= m.passThrough[1]) return true;
  if (f.state !== 'attack') return false;
  // 穿身招打中后正往对手身后穿
  if (f.move.slip) return true;
  const ev = m.evade;
  return !!ev?.through && f.move.frame >= ev.frames[0] && f.move.frame <= ev.frames[1];
}

/** 不算无敌/闪避时本来的受击框（用来判断闪避有没有「躲开」东西） */
function bodyBoxes(f: Fighter, b: FighterBuild): Box[] {
  const stance = hurtStance(f, b);
  // 闪避、擦身这类「本来会不会打到」的判断按平时的身体算，不跟着招式的动作挪（不然闪身一后仰就连擦都擦不到了）
  return stance === 'none' ? [] : b.hurt[stance];
}

/** 闪避成功：攒能量，招式剩下的帧可以取消；见切的后跳直接恢复行动 */
function evadeSuccess(s: GameState, di: 0 | 1, x: number, y: number): void {
  const d = s.fighters[di];
  if (d.state === 'backdash') enter(d, 'idle');
  else if (d.move) {
    if (d.move.evaded) return;
    d.move.evaded = true;
  }
  gainMeter(s, di, CHAR.evadeMeter);
  s.events.push({ kind: 'evade', attacker: di === 0 ? 1 : 0, x, y, heavy: false, combo: 0, damage: 0 });
}

/** 打击判定碰到了正在闪避的人的身体 → 闪避成功（招式照样打空） */
function checkEvade(s: GameState, ai: 0 | 1): void {
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  const bd = s.builds[di];
  if (!evading(d, bd) || d.move?.evaded) return;
  const a = s.fighters[ai];
  for (const hb of activeHitboxes(a, s.builds[ai])) {
    const A = worldBox(a, hb);
    for (const hu of bodyBoxes(d, bd)) {
      const o = overlap(A, worldBox(d, hu));
      if (o) {
        const c = center(o);
        a.move!.dodged = true;
        evadeSuccess(s, di, c.x, c.y);
        return;
      }
    }
  }
}

/** 这个键（输入历史下标 k）搓出来的空中必杀技：已解锁、指令对得上、能量和飞行道具条件满足 */
function airSpecial(s: GameState, i: 0 | 1, b: ButtonName, k: number): string | null {
  const f = s.fighters[i];
  const build = s.builds[i];
  for (const sid of build.specials) {
    const m = moveOf(build, sid);
    if (
      m.stance === 'air' &&
      !f.airUsed?.includes(sid) &&
      buttonMatches(m.motion!.button, b) &&
      motionOk(s, f, m.motion!, k) &&
      canUseMove(s, i, sid)
    ) {
      return sid;
    }
  }
  return null;
}

/** 空中出招（超必杀另外扣能量、定格） */
function beginAirMove(s: GameState, i: 0 | 1, id: string, quick: boolean): void {
  const f = s.fighters[i];
  f.move = { id, frame: 0, contact: false, hit: false, armored: false, ...(quick ? { quick: true } : {}) };
  f.airActionUsed = true;
  f.airActs = (f.airActs ?? 0) + 1;
  f.airUsed = [...(f.airUsed ?? []), id];
  const m = moveOf(s.builds[i], id);
  // 转身招（背刺）：一出手就转过去，判定框按转过去以后的方向
  if (m.turnAround) f.facing = (-f.facing) as 1 | -1;
  if (m.super) startSuper(s, i, m);
  else if (m.cost) f.meter -= meterCost(f, m);
}

function tryAirAttack(s: GameState, f: Fighter): void {
  const i = s.fighters[0] === f ? 0 : 1;
  const q = takeQuick(s, i, (id) => !f.airUsed?.includes(id));
  if (q) return beginAirMove(s, i, q, true);
  airPress(s, i, true);
}

/** 这一跳还能不能再出空中攻击：平时一次；被动「风舞」一跳能出 CHAR.airDanceActs 次 */
export function canAirAct(f: Fighter, b: FighterBuild): boolean {
  if (!f.airActionUsed) return true;
  return b.passives.includes('air_dance') && (f.airActs ?? 1) < CHAR.airDanceActs;
}

/**
 * 空中取消：空中普通技碰到对手（打中或被防）之后，可以取消接空中必杀技 / 空中超必杀，
 * 搓招或者技能键都行。空中必杀技本身不能再取消。
 * 被动「风舞」：还可以取消接别的空中普通技；一跳里每一招只能出一次，取消也算在一跳的次数里
 */
function tryAirCancel(s: GameState, i: 0 | 1): void {
  const f = s.fighters[i];
  const b = s.builds[i];
  const mv = f.move;
  if (!mv || !mv.contact || moveOf(b, mv.id).special) return;
  const dance = b.passives.includes('air_dance');
  if (dance && !canAirAct(f, b)) return;
  const q = takeQuick(s, i, (id) => !!moveOf(b, id).special && !f.airUsed?.includes(id));
  if (q) return beginAirMove(s, i, q, true);
  airPress(s, i, dance);
}

/**
 * 空中按键出招：搓出来的空中必杀技 > 这个键的空中普通技（normals = false 时不出普通技）。
 * 风舞：同一招一跳只能出一次；这个键的招用过了、按的是重拳，就是空中的一键连招（airAutoNext）
 */
function airPress(s: GameState, i: 0 | 1, normals: boolean): void {
  const f = s.fighters[i];
  const b = s.builds[i];
  const dance = b.passives.includes('air_dance');
  const unused = (id: string | undefined) => (id && !f.airUsed?.includes(id) ? id : null);
  let auto = false;
  const id = takePress(s, f, (btn, k) => {
    const sp = airSpecial(s, i, btn, k);
    if (sp) return sp;
    const cmd = airCommand(s, i, btn, k);
    if (cmd) return cmd;
    if (!normals) return null;
    const n = unused(normalsOf(s, i).air[btn]);
    if (n || !dance || btn !== AUTO_BUTTON) return n;
    const next = airAutoNext(s, i);
    auto = !!next;
    return next;
  });
  // 一键连招接出来的必杀技和地面的一样伤害打折
  if (id) beginAirMove(s, i, id, auto && !!moveOf(b, id).special);
}

/**
 * 空中的特殊技（方向 + 键，招式 stance 为 air）：按的是同一组键（拳 / 脚，轻重都行）就算；
 * 方向只看左右：写 4 的，按着 ← / ↖ / ↙ 都行（写 6 同理）。空中特殊技和空中必杀技一样算一次空中攻击
 */
function airCommand(s: GameState, i: 0 | 1, btn: ButtonName, k: number): string | null {
  const f = s.fighters[i];
  const b = s.builds[i];
  const dir = numpad(f.inputs[k], f.facing);
  const side = (d: number) => (d % 3 === 1 ? 4 : d % 3 === 0 ? 6 : 5);
  for (const id of b.commands) {
    const m = moveOf(b, id);
    if (m.stance !== 'air' || f.airUsed?.includes(id)) continue;
    const c = m.command!;
    const group = c.button === 'LP' || c.button === 'HP' ? 'P' : 'K';
    if (buttonMatches(group, btn) && side(dir) === side(c.dir) && canUseMove(s, i, id)) return id;
  }
  return null;
}

/**
 * 空中的一键连招（风舞，连按重拳）：按 轻拳 → 轻脚 → 重拳 → 重脚 挑这一跳还没用过的空中普通技；
 * 次数只剩最后一次（或普通技都用过了）就用空中必杀技收尾：先挑飞行道具、再挑下冲，超必杀不用
 */
export function airAutoNext(s: GameState, i: 0 | 1): string | null {
  const f = s.fighters[i];
  const b = s.builds[i];
  if (!canAirAct(f, b)) return null;
  const used = (id: string) => !!f.airUsed?.includes(id);
  const last = (f.airActs ?? 0) >= CHAR.airDanceActs - 1;
  const air = normalsOf(s, i).air;
  const normal = AIR_ROUTE.map((k) => air[k]).find((id) => id && !used(id)) ?? null;
  if (normal && !last) return normal;
  const enders = b.specials.filter((id) => {
    const m = moveOf(b, id);
    return m.stance === 'air' && !m.super && !m.reverse && !used(id) && canUseMove(s, i, id);
  });
  const score = (id: string) => (moveOf(b, id).projectile ? 2 : moveOf(b, id).dive ? 1 : 0);
  const ender = enders.sort((x, y) => score(y) - score(x))[0] ?? null;
  return ender ?? normal;
}

/** 空中一键连招挑普通技的顺序 */
export const AIR_ROUTE: readonly ButtonName[] = ['LP', 'LK', 'HP', 'HK'];

function airPhysics(f: Fighter, b: FighterBuild): void {
  f.x += f.vx;
  f.y += f.vy;
  f.vy -= b.gravity;
}

function stopOnGround(f: Fighter): void {
  f.y = 0;
  f.vx = 0;
  f.vy = 0;
}

/** landInto 写的是招式 id 或普通技的位置（'crouch.HK'）：位置就取这个构成在那里的普通技 */
function landMove(b: FighterBuild, into: string): string {
  const [stance, btn] = into.split('.');
  return btn ? b.normals[stance as keyof FighterBuild['normals']][btn as ButtonName] : into;
}

function land(f: Fighter): void {
  stopOnGround(f);
  f.move = null;
  f.airActionUsed = false;
  f.airActs = 0;
  f.airUsed = [];
  f.airJumped = false;
  f.jetsUsed = 0;
  enter(f, 'land');
}

// ---------------------------------------------------------------- 替身 / 分身

/** 替身 / 分身的身体（相对脚底，像素），被这个框碰到就算被打中 */
const DECOY_BODY = { x0: -22, x1: 22, y0: 0, y1: 150 };
/** 替身往前大跳：水平速度（子像素/帧）、起跳速度是主人跳跃的这么多 % */
const SUB_LEAP_VX = 480;
const SUB_LEAP_PCT = 105;
/** 替身炸开：炸到多大范围（离替身中心，像素） */
const SUB_BLAST = { half: 90, top: 170 };
/** 分身：持续帧数、走路速度（子像素/帧）、离对手多近开始乱拳（像素）、两拳之间隔几帧、刚到跟前先架几帧 */
export const CLONE = { life: 180, walk: 550, range: 74, gap: 5, windup: 8 } as const;
/** 变成树枝以后还画多少帧 */
const LOG_FRAMES = 40;

function spawnDecoy(s: GameState, i: 0 | 1, kind: 'sub' | 'clone'): void {
  const f = s.fighters[i];
  const b = s.builds[i];
  // 同一个人同一种只留一个（还在变树枝的不算）
  const list = (s.decoys ?? []).filter((d) => d.owner !== i || d.kind !== kind || d.log !== undefined);
  if (kind === 'sub') {
    list.push({ owner: i, kind, x: f.x, y: 0, vx: SUB_LEAP_VX * f.facing, vy: Math.trunc((b.jumpVy * SUB_LEAP_PCT) / 100), facing: f.facing, t: 0, life: 0 });
  } else {
    list.push({ owner: i, kind, x: f.x + 30 * SUB * f.facing, y: 0, vx: 0, vy: 0, facing: f.facing, t: 0, life: CLONE.life, nextHit: 0 });
  }
  s.decoys = list;
}

function decoyBox(d: Decoy): WorldBox {
  return { x0: d.x + DECOY_BODY.x0 * SUB, x1: d.x + DECOY_BODY.x1 * SUB, y0: d.y + DECOY_BODY.y0 * SUB, y1: d.y + DECOY_BODY.y1 * SUB };
}

/** 对手身上有没有哪块受击框碰到 box（闪避中的不算） */
function foeIn(s: GameState, di: 0 | 1, box: WorldBox): WorldBox | null {
  const d = s.fighters[di];
  if (evading(d, s.builds[di])) return null;
  for (const hu of hurtboxes(d, s.builds[di])) {
    const o = overlap(box, worldBox(d, hu));
    if (o) return o;
  }
  return null;
}

/** 替身 / 分身变成树枝。替身被打中时炸开，炸到附近的对手 */
function toLog(s: GameState, d: Decoy, blast: boolean): void {
  d.log = LOG_FRAMES;
  d.blast = blast || undefined;
  d.punching = undefined;
  if (!blast || s.phase !== 'fight') return;
  const di = d.owner === 0 ? 1 : 0;
  const box = { x0: d.x - SUB_BLAST.half * SUB, x1: d.x + SUB_BLAST.half * SUB, y0: d.y - 20 * SUB, y1: d.y + SUB_BLAST.top * SUB };
  const o = foeIn(s, di, box);
  if (!o) return;
  const dir = s.fighters[di].x >= d.x ? 1 : -1;
  applyHit(s, d.owner, { m: moveOf(s.builds[d.owner], 'fx_sub_blast'), ...center(o), dir }, true);
}

/** 分身打一拳：拳头的框碰到对手就算打中（能防） */
function clonePunch(s: GameState, d: Decoy): void {
  const di = d.owner === 0 ? 1 : 0;
  const m = moveOf(s.builds[d.owner], 'fx_clone_punch');
  const h = m.hitboxes[0];
  const near = d.x + h.x * SUB * d.facing;
  const far = d.x + (h.x + h.w) * SUB * d.facing;
  const box = { x0: Math.min(near, far), x1: Math.max(near, far), y0: d.y + h.y * SUB, y1: d.y + (h.y + h.h) * SUB };
  const o = foeIn(s, di, box);
  if (o) applyHit(s, d.owner, { m, ...center(o), dir: d.facing }, true);
}

function updateDecoys(s: GameState): void {
  const ds = s.decoys;
  if (!ds?.length) return;
  for (const d of ds) {
    d.t++;
    if (d.log !== undefined) {
      d.log--;
      continue;
    }
    const ei = d.owner === 0 ? 1 : 0;
    const e = s.fighters[ei];
    if (d.kind === 'sub') {
      // 替身：照主人的重力往前大跳，落地变树枝
      d.x += d.vx;
      d.y += d.vy;
      d.vy -= s.builds[d.owner].gravity;
      if (d.y <= 0) {
        d.y = 0;
        toLog(s, d, false);
        continue;
      }
    } else {
      // 分身：朝着对手走，够得着就每隔几帧打一拳；时间到了变树枝
      if (--d.life <= 0) {
        toLog(s, d, false);
        continue;
      }
      if (e.x !== d.x) d.facing = e.x > d.x ? 1 : -1;
      const dist = Math.abs(e.x - d.x) / SUB;
      if (dist > CLONE.range - 6) d.x += CLONE.walk * d.facing;
      const inRange = dist <= CLONE.range + 16;
      // 刚冲到跟前先架一下（windup 帧）再开始乱拳：对手有机会先打掉它
      if (inRange && !d.punching) d.nextHit = Math.max(d.nextHit ?? 0, d.t + CLONE.windup);
      d.punching = inRange;
      if (d.punching && s.phase === 'fight' && d.t >= (d.nextHit ?? 0)) {
        clonePunch(s, d);
        d.nextHit = d.t + CLONE.gap;
      }
    }
    d.x = Math.max(STAGE_LEFT + 20 * SUB, Math.min(STAGE_RIGHT - 20 * SUB, d.x));
    if (s.phase !== 'fight') continue;
    // 被对手打中（拳脚或飞行道具）：变树枝。那一下算打空了，不会再打到别人
    const body = decoyBox(d);
    let struck = false;
    for (const hb of activeHitboxes(e, s.builds[ei])) {
      if (overlap(worldBox(e, hb), body)) {
        e.move!.dodged = true;
        struck = true;
        break;
      }
    }
    if (!struck) {
      for (const p of s.projectiles) {
        if (p.owner !== ei || p.life <= 0 || isTrap(s, p) || !overlap(projectileBox(s, p), body)) continue;
        p.life = 0;
        struck = true;
        break;
      }
    }
    if (struck) toLog(s, d, d.kind === 'sub');
  }
  s.decoys = ds.filter((d) => d.log === undefined || d.log > 0);
}

// ---------------------------------------------------------------- 飞行道具

function isTrap(s: GameState, p: Projectile): boolean {
  return !!projMove(s, p).projectile?.trap;
}

/** 占「场上只能有一个自己的飞行道具」名额的：陷阱和附带的小飞行道具（free）不占 */
function limited(s: GameState, p: Projectile): boolean {
  const pr = projMove(s, p).projectile;
  return !pr?.trap && !pr?.free;
}

/** 附加飞行道具在第几帧放出（默认发生帧后 2 帧：拳头打出去之后，打中时会在顿帧之后才喷） */
function extraShotFrame(m: MoveData): number {
  return m.extraShot!.frame ?? m.startup + 2;
}

/** 附加飞行道具（MoveData.extraShot）：从这一招判定框的中间往前放出（后端压在拳头上，贴身打中被推开后也接得上），高度对准判定框中间 */
function spawnExtraShot(s: GameState, i: 0 | 1, host: MoveData): void {
  const b = s.builds[i];
  const shot = moveOf(b, host.extraShot!.move);
  const pr = shot?.projectile;
  const box = hitboxesAt(host, host.startup)[0];
  if (!pr || !box) return;
  const f = s.fighters[i];
  const front = scalePx(box.x + Math.trunc(box.w / 2), b.sizePct) + Math.trunc(pr.w / 2);
  const mid = scalePx(box.y + Math.trunc(box.h / 2), b.sizePct) - Math.trunc(pr.h / 2);
  s.projectiles.push({
    owner: i,
    moveId: shot.id,
    x: f.x + front * SUB * f.facing,
    y: Math.max(0, f.y + mid * SUB),
    vx: pr.vx * f.facing,
    ...(pr.vy ? { vy: pr.vy } : {}),
    life: pr.life,
    ...(f.move?.quick ? { quick: true } : {}),
  });
}

/** 雷电伤害：变身带 dmgPct 时（雷附）打中的伤害多这么多 %（打中才算，被防不算） */
function zapDmg(a: Fighter, raw: number): number {
  return a.zap ? Math.trunc((raw * (100 + a.zap)) / 100) : raw;
}

/** 移动速度（走、跑、后跳、跳跃的水平速度）：变身带 speedPct 时（雷附）按百分比加快 */
function spd(f: Fighter, v: number): number {
  return f.haste ? Math.trunc((v * (100 + f.haste)) / 100) : v;
}

/** 过载开始（MoveData.overload）：移动速度按 pct% 的重量重算，overload 帧后换回来 */
function startOverload(s: GameState, i: 0 | 1, o: NonNullable<MoveData['overload']>): void {
  const f = s.fighters[i];
  f.overload = Math.max(1, o.life);
  f.overloadPct = o.pct;
  f.overloadRepair = o.repair;
  s.builds[i] = withOverload(s.builds[i], o.pct);
}

/** 飞行道具的招式数据：被反射过的还是按原来那一方的构成读 */
export function projMove(s: GameState, p: Projectile): MoveData {
  return moveOf(s.builds[p.src ?? p.owner], p.moveId);
}

/** 刃反：反射帧内，飞行道具碰到身体或这一招的判定框 */
function reflecting(s: GameState, i: 0 | 1, box: WorldBox): boolean {
  const f = s.fighters[i];
  if (f.state !== 'attack' || !f.move) return false;
  const b = s.builds[i];
  const m = moveOf(b, f.move.id);
  if (!m.reflect || f.move.frame < m.reflect[0] || f.move.frame > m.reflect[1]) return false;
  const zone = [...bodyBoxes(f, b), ...hitboxesAt(m, f.move.frame).map((x) => (b.sizePct === 100 ? x : scaleBox(x, b.sizePct)))];
  return zone.some((z) => !!overlap(box, worldBox(f, z)));
}

/** 回受：吸收帧内、还没吸满（打击和飞行道具共用） */
function absorbing(s: GameState, i: 0 | 1): MoveData | null {
  const f = s.fighters[i];
  if (f.state !== 'attack' || !f.move) return null;
  const m = moveOf(s.builds[i], f.move.id);
  const a = m.absorb;
  if (!a || f.move.frame < a.frames[0] || f.move.frame > a.frames[1] || (f.move.absorbed ?? 0) >= a.max) return null;
  return m;
}

/** 回受吸收了一下：计数，跳到出手那一帧（写了 release 吸到一下就跳；没写就吸满才跳到吸收帧的最后一帧） */
function absorbOne(s: GameState, i: 0 | 1, m: MoveData, x: number, y: number, by: string): void {
  const f = s.fighters[i];
  const a = m.absorb!;
  const n = (f.move!.absorbed ?? 0) + 1;
  f.move!.absorbed = n;
  if (a.keep) {
    // 吸到了也照常走完（五鞭）
  } else if (a.release !== undefined) f.move!.frame = Math.max(f.move!.frame, a.release);
  else if (n >= a.max) f.move!.frame = Math.max(f.move!.frame, a.frames[1]);
  s.events.push({ kind: 'parry', attacker: i === 0 ? 1 : 0, x, y, heavy: true, combo: 0, damage: 0, move: by });
}

/** 招式的第 frame 帧投出第几枚飞行道具（连投 volley 有好几枚）；这一帧不投是 -1 */
function volleyIndex(m: MoveData, frame: number): number {
  const pr = m.projectile!;
  const v = pr.volley;
  const d = frame - pr.frame;
  if (!v) return d === 0 ? 0 : -1;
  return d >= 0 && d % v.gap === 0 && d / v.gap < v.count ? d / v.gap : -1;
}

function spawnProjectile(s: GameState, i: 0 | 1, m: MoveData, n = 0): void {
  const pr = m.projectile!;
  if (pr.trap) s.projectiles = s.projectiles.filter((p) => p.owner !== i || !isTrap(s, p));
  // 同一招连投的后几枚不受「场上只能有一个」限制
  else if (n === 0 && !pr.free && !pr.always && s.projectiles.some((p) => p.owner === i && limited(s, p))) return;
  const f = s.fighters[i];
  // 回受：吸收了几下，推出去的波动就加几成伤害
  const boost = m.absorb && f.move?.absorbed ? f.move.absorbed * m.absorb.bonus : 0;
  const dy = pr.volley && n % 2 ? (pr.volley.dy ?? 0) : 0;
  // 蓄力压枪（重狙）：出生点、竖直速度、伤害按蓄了几帧从「不蓄」过渡到「蓄满」，蓄满的那一发不能防御
  const aim = m.charge?.aim;
  const full = m.charge?.full ?? 1;
  const ch = aim ? Math.min(full, f.move?.charge ?? 0) : 0;
  const mix = (a: number, b: number) => a + Math.trunc(((b - a) * ch) / full);
  const sx = aim?.x !== undefined ? mix(pr.x, aim.x) : pr.x;
  const sy = aim?.y !== undefined ? mix(pr.y, aim.y) : pr.y;
  const svy = aim ? mix(pr.vy ?? 0, aim.vy) : (pr.vy ?? 0);
  const chargeBoost = aim && m.damage > 0 ? Math.trunc((m.charge!.damage * 100 * ch) / (full * m.damage)) : 0;
  // 从天上落下来（机甲的背部导弹）：落点以对手为中心排开，一个比一个高一点，先后砸下来
  if (pr.rain) {
    const foe = s.fighters[i === 0 ? 1 : 0];
    const { count, spread, height, step } = pr.rain;
    for (let k = 0; k < count; k++) {
      const x = foe.x + Math.trunc(((2 * k - (count - 1)) * spread * SUB) / 2);
      s.projectiles.push({ owner: i, moveId: m.id, x, y: (height + k * step) * SUB, vx: 0, vy: pr.vy ?? -600, life: pr.life + Math.trunc((k * step * SUB) / Math.max(1, -(pr.vy ?? -600))) });
    }
    return;
  }
  // 前后各放一个（机甲的腿部喷火）
  if (pr.both) {
    s.projectiles.push({
      owner: i, moveId: m.id,
      x: f.x - scalePx(pr.x, s.builds[i].sizePct) * SUB * f.facing,
      y: f.y + scalePx(pr.y, s.builds[i].sizePct) * SUB,
      vx: -pr.vx * f.facing,
      life: pr.life,
    });
  }
  s.projectiles.push({
    owner: i,
    moveId: m.id,
    x: f.x + scalePx(sx, s.builds[i].sizePct) * SUB * f.facing,
    y: f.y + scalePx(sy + dy, s.builds[i].sizePct) * SUB,
    ...(pr.volley ? { n } : {}),
    vx: pr.vx * f.facing,
    ...(svy ? { vy: svy } : {}),
    life: pr.life,
    ...(f.move?.quick ? { quick: true } : {}),
    ...(boost + chargeBoost ? { boost: boost + chargeBoost } : {}),
    ...(aim && ch >= full ? { charged: true } : {}),
  });
}

export function projectileBox(s: GameState, p: Projectile): WorldBox {
  const pr = projMove(s, p).projectile!;
  const hw = (pr.w * SUB) / 2;
  return { x0: p.x - hw, x1: p.x + hw, y0: p.y, y1: p.y + pr.h * SUB };
}

function overlap(A: WorldBox, B: WorldBox): WorldBox | null {
  const x0 = Math.max(A.x0, B.x0);
  const x1 = Math.min(A.x1, B.x1);
  const y0 = Math.max(A.y0, B.y0);
  const y1 = Math.min(A.y1, B.y1);
  return x0 < x1 && y0 < y1 ? { x0, x1, y0, y1 } : null;
}

function center(o: WorldBox): { x: number; y: number } {
  return { x: Math.trunc((o.x0 + o.x1) / 2 / SUB), y: Math.trunc((o.y0 + o.y1) / 2 / SUB) };
}

/** 会和对方的飞行道具相撞抵消的（附带的小飞行道具不会） */
function clashes(s: GameState, p: Projectile): boolean {
  const pr = projMove(s, p).projectile;
  return !pr?.free && !pr?.drone;
}

/** 抛出去的飞行道具落地：在落点放下 trap 那一招的陷阱（主人原来的陷阱换成这一个） */
function landTrap(s: GameState, p: Projectile, trap: string): void {
  const tm = moveOf(s.builds[p.src ?? p.owner], trap);
  const tp = tm?.projectile;
  if (!tp?.trap) return;
  s.projectiles = s.projectiles.filter((q) => q === p || q.owner !== p.owner || !isTrap(s, q));
  s.projectiles.push({ owner: p.owner, moveId: trap, x: p.x, y: 0, vx: 0, life: tp.life, ...(p.src !== undefined ? { src: p.src } : {}) });
}

/** 浮游炮朝对手当时的位置打一发：速度按横竖距离之和摊开（整数，不开方） */
function droneShot(s: GameState, p: Projectile, shot: string): void {
  const sm = moveOf(s.builds[p.src ?? p.owner], shot);
  const spr = sm?.projectile;
  if (!spr) return;
  const d = s.fighters[p.owner === 0 ? 1 : 0];
  const dx = d.x - p.x;
  const dy = d.y + 70 * SUB - p.y;
  const n = Math.abs(dx) + Math.abs(dy) || 1;
  const vy = Math.trunc((dy * spr.vx) / n);
  s.projectiles.push({
    owner: p.owner, moveId: shot, x: p.x, y: p.y,
    vx: Math.trunc((dx * spr.vx) / n) || (dx >= 0 ? 1 : -1),
    ...(vy ? { vy } : {}),
    life: spr.life,
    ...(p.src !== undefined ? { src: p.src } : {}),
  });
}

function updateProjectiles(s: GameState): void {
  for (const p of [...s.projectiles]) {
    const pr0 = projMove(s, p).projectile;
    // 浮游炮：停在原地，到点朝对手打一发
    if (pr0?.drone) {
      const age = pr0.life - p.life - pr0.drone.first;
      if (s.phase === 'fight' && age >= 0 && age % pr0.drone.gap === 0 && age / pr0.drone.gap < pr0.drone.shots) droneShot(s, p, pr0.drone.shot);
      p.life--;
      continue;
    }
    // 飞出去再飞回来（火箭飞拳）：到点调头，回到主人身边就收回去
    if (pr0?.back !== undefined) {
      if (!p.ret && pr0.life - p.life >= pr0.back) {
        p.ret = true;
        p.vx = -p.vx;
        p.dodged = false;
      } else if (p.ret && (s.fighters[p.owner].x - p.x) * Math.sign(p.vx) <= 0) p.life = 0;
    }
    // 到了最远距离就停住（波动剑的剑气）
    const stop = pr0?.stop;
    if (p.latch) {
      // 缠住对手（炎龙波）：贴着对手走，对手被托高就跟着往上；对手顿帧时不算间隔，免得一路下来升不高
      const t = s.fighters[p.owner === 0 ? 1 : 0];
      const dir = Math.sign(p.vx) || 1;
      p.x = t.x - dir * 30 * SUB;
      p.y = Math.max(0, t.y - 40 * SUB);
      if (p.cd && t.hitstop <= 0) p.cd--;
      p.life--;
      continue;
    }
    if (stop === undefined || projMove(s, p).projectile!.life - p.life < stop) p.x += p.vx;
    // 多段的飞行道具（炎龙波）打中一下后隔几帧才判定下一下
    if (p.cd) p.cd--;
    if (p.vy || pr0?.gravity) {
      // 抛出去的（甩弹匣）：越落越快
      if (pr0?.gravity) p.vy = (p.vy ?? 0) - pr0.gravity;
      p.y += p.vy ?? 0;
      // 斜着飞的碰到地面就没了；抛出去的落地没打中人，在落点留下一个陷阱
      if (p.y <= 0) {
        p.life = 0;
        if (pr0?.lands && s.phase === 'fight') landTrap(s, p, pr0.lands);
      }
    }
    p.life--;
  }
  const ps = s.projectiles;
  // 双方飞行道具相撞互相抵消
  for (let a = 0; a < ps.length; a++) {
    for (let c = a + 1; c < ps.length; c++) {
      if (ps[a].owner === ps[c].owner || ps[a].life <= 0 || ps[c].life <= 0) continue;
      if (!clashes(s, ps[a]) || !clashes(s, ps[c])) continue;
      const o = overlap(projectileBox(s, ps[a]), projectileBox(s, ps[c]));
      if (o) {
        // 破坏飞行道具的（波动剑）：只打掉对方的，自己接着走；两边都是就一起没
        const pa = !!projMove(s, ps[a]).projectile?.pierce;
        const pc = !!projMove(s, ps[c]).projectile?.pierce;
        // 不会被抵消的（回受的大波动）：撞上什么都接着飞
        const ua = !!projMove(s, ps[a]).projectile?.unstoppable;
        const uc = !!projMove(s, ps[c]).projectile?.unstoppable;
        if (!ua && (!pa || pc)) ps[a].life = 0;
        if (!uc && (!pc || pa)) ps[c].life = 0;
        const { x, y } = center(o);
        s.events.push({ kind: 'clash', attacker: ps[a].owner, x, y, heavy: false, combo: 0, damage: 0 });
      }
    }
  }
  if (s.phase === 'fight') {
    for (const p of ps) {
      if (p.life <= 0) continue;
      const di = p.owner === 0 ? 1 : 0;
      const d = s.fighters[di];
      if (p.dodged || p.cd) continue;
      const pm = projMove(s, p);
      if (pm.projectile!.drone) continue;
      // 陷阱刚放下的一小会儿还没生效
      if (pm.projectile!.trap && pm.projectile!.life - p.life < (pm.projectile!.arm ?? 0)) continue;
      const box = projectileBox(s, p);
      // 回受：碰到身体就被吸收掉
      const am = !pm.projectile!.trap ? absorbing(s, di) : null;
      if (am && bodyBoxes(d, s.builds[di]).some((hu) => !!overlap(box, worldBox(d, hu)))) {
        p.life = 0;
        const c = center(box);
        absorbOne(s, di, am, c.x, c.y, p.moveId);
        continue;
      }
      // 刃反：打回去，归反射的人所有，调头加速（陷阱不管）
      if (!pm.projectile!.trap && reflecting(s, di, box)) {
        if (p.src === undefined) p.src = p.owner;
        p.owner = di;
        // 朝对手飞回去，至少比原来快一半；斜着飞的拉平
        const toward = Math.sign(s.fighters[1 - di].x - d.x) || -Math.sign(p.vx) || d.facing;
        p.vx = toward * Math.trunc((Math.max(Math.abs(p.vx), 600) * 3) / 2);
        delete p.vy;
        p.dodged = false;
        p.life = pm.projectile!.life;
        delete p.quick;
        const c = center(box);
        s.events.push({ kind: 'parry', attacker: di, x: c.x, y: c.y, heavy: true, combo: 0, damage: 0, move: d.move!.id });
        continue;
      }
      if (evading(d, s.builds[di])) {
        for (const hu of bodyBoxes(d, s.builds[di])) {
          const o = overlap(box, worldBox(d, hu));
          if (o) {
            const c = center(o);
            p.dodged = true;
            evadeSuccess(s, di, c.x, c.y);
            break;
          }
        }
        if (p.dodged) continue;
      }
      // 缠住对手的多段飞行道具（炎龙波）：被托在空中的对手不受「空中最多挨几下」的限制，一路打完
      const hurts = p.latch && d.state === 'airHit' ? stanceBoxes(d, s.builds[di], 'air') : hurtboxes(d, s.builds[di]);
      for (const hu of hurts) {
        const o = overlap(box, worldBox(d, hu));
        if (o) {
          // 不动的陷阱：把人往远离主人的方向炸
          const dir = p.vx > 0 || (p.vx === 0 && d.x >= s.fighters[p.owner].x) ? 1 : -1;
          // 连投：前面几枚伤害低、不击倒，最后一枚才是招式本身的
          const v = pm.projectile!.volley;
          // 多段（炎龙波）：前面几下伤害低、几乎不推、不击倒，最后一下才是招式本身的
          const mh = pm.projectile!.hits;
          const more = !!mh && (p.hit ?? 0) < mh.count - 1;
          const hm = v && (p.n ?? 0) < v.count - 1
            ? { ...pm, damage: v.damage, hitstun: v.hitstun, knockdown: false, launch: false, hitstop: Math.min(pm.hitstop, 6) }
            : more
              ? mh!.lift
                ? { ...pm, damage: mh!.damage, hitstun: mh!.hitstun, blockstun: mh!.hitstun - 4, knockdown: false, launch: true, launchVy: mh!.lift, launchVx: mh!.carry ?? 0, hitstop: 5, push: 150 }
                : { ...pm, damage: mh!.damage, hitstun: mh!.hitstun, blockstun: mh!.hitstun - 4, knockdown: false, launch: false, hitstop: 5, push: 150 }
              : pm;
          const boosted = p.boost ? { ...hm, damage: Math.trunc((hm.damage * (100 + p.boost)) / 100) } : hm;
          // 蓄满的重狙：这一发不能防御
          const bm = p.charged ? { ...boosted, unblockable: true } : boosted;
          // 多段（炎龙波）整招用第一下打中时的连击修正（这一下是第 combo + 1 下）
          if (mh && p.scale === undefined) p.scale = Math.max(30, 100 - 10 * Math.max(0, d.combo + 1 - 2));
          applyHit(s, p.owner, { m: bm, ...center(o), dir, quick: p.quick, ...(mh ? { scale: p.scale } : {}) }, true);
          // 附带的小飞行道具（腕炮喷射）打中了也接着喷完（画得出来），只是不再打第二下
          if (more) {
            p.hit = (p.hit ?? 0) + 1;
            p.cd = mh!.gap;
            // 打中（不是被防）就缠住对手，直到打完；剩下的时间至少够打完
            if (mh!.lift && d.state === 'airHit') {
              p.latch = true;
              p.life = Math.max(p.life, (mh!.count - p.hit) * (mh!.gap + 8) + 4);
            }
          } else if (pm.projectile!.free || (pm.projectile!.back !== undefined && !p.ret)) p.dodged = true;
          else p.life = 0;
          break;
        }
      }
    }
  }
  s.projectiles = ps.filter((p) => p.life > 0 && p.x > STAGE_LEFT - 100 * SUB && p.x < STAGE_RIGHT + 100 * SUB);
}

// ---------------------------------------------------------------- 位置/朝向

function clampX(f: Fighter, b: FighterBuild): void {
  const hw = b.pushHalf * SUB;
  if (f.x < STAGE_LEFT + hw) f.x = STAGE_LEFT + hw;
  if (f.x > STAGE_RIGHT - hw) f.x = STAGE_RIGHT - hw;
}

function atWall(f: Fighter, b: FighterBuild): boolean {
  const hw = b.pushHalf * SUB;
  return f.x <= STAGE_LEFT + hw || f.x >= STAGE_RIGHT - hw;
}

/** 推挤盒：两人不能重叠，贴墙时由另一方让开 */
function separate(a: Fighter, b: Fighter, ba: FighterBuild, bb: FighterBuild): void {
  // 两人的推挤盒各按自己的体格：半宽相加才是两人中心最近能靠多近
  const both = (ba.pushHalf + bb.pushHalf) * SUB;
  if (!(a.y < b.y + bb.pushHeight * SUB && b.y < a.y + ba.pushHeight * SUB)) return;
  const dx = b.x - a.x;
  const ov = both - Math.abs(dx);
  if (ov <= 0) return;
  const dir = dx > 0 ? 1 : dx < 0 ? -1 : a.facing;
  const half = Math.trunc(ov / 2);
  a.x -= dir * half;
  b.x += dir * (ov - half);
  clampX(a, ba);
  clampX(b, bb);
  const rest = both - Math.abs(b.x - a.x);
  if (rest > 0) {
    if (atWall(a, ba)) b.x += dir * rest;
    else a.x -= dir * rest;
  }
}

/** a 转过来面对 d，d 被转成背对 a（d 在硬直里不会自己转回来） */
function faceBack(a: Fighter, d: Fighter): void {
  if (a.x === d.x) return;
  a.facing = d.x > a.x ? 1 : -1;
  d.facing = a.facing;
}

/** 穿身招：往对手身后穿一帧；穿到对手身后 gap 像素（或被版边挡住）就停，穿过去了就转身、让对手背对自己 */
function slipStep(s: GameState, i: 0 | 1, sb: { vx: number; gap: number }): void {
  const f = s.fighters[i];
  const o = s.fighters[i === 0 ? 1 : 0];
  const dir = f.move!.slip!;
  f.x += sb.vx * dir;
  clampX(f, s.builds[i]);
  const past = (f.x - o.x) * dir;
  if (past >= sb.gap * SUB || atWall(f, s.builds[i])) {
    if (past > 0) faceBack(f, o);
    delete f.move!.slip;
  }
}

/**
 * 撑头翻越：从现在的位置出发，经过「手按在对手头顶」的那一点，落到对手身后 gap 像素的地上。
 * 最高点（t = 一半）骨盆正好在对手头顶上方一个「躯干 + 手臂」的高度，倒立的手按在头上
 */
function startVault(s: GameState, ai: 0 | 1, v: { frames: number; gap: number }): void {
  const a = s.fighters[ai];
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  const ab = s.builds[ai];
  // 往自己面朝的方向翻（从高处扑下来时人可能已经到了对手头顶，按位置判断会翻回来）
  const dir = a.facing;
  let head = 0;
  for (const h of s.builds[di].hurt.stand) head = Math.max(head, h.y + h.h);
  // 骨盆到倒立的指尖：躯干到肩 42 + 手臂 61；画的时候空中骨盆离逻辑 y 高 72（都按自己的体格缩放）
  const midY = (head + scalePx(VAULT_REACH, ab.sizePct) - scalePx(VAULT_HIP, ab.sizePct)) * SUB;
  const x2 = d.x + dir * v.gap * SUB;
  a.move!.vault = {
    t: 0, x0: a.x, y0: a.y, x2, hx: d.x, hy: head * SUB,
    x1: 2 * d.x - Math.trunc((a.x + x2) / 2),
    y1: 2 * midY - Math.trunc(a.y / 2),
  };
  a.vx = 0;
  a.vy = 0;
}

/** 撑头翻越走一帧；走满就落地 */
function vaultStep(s: GameState, i: 0 | 1, frames: number): void {
  const f = s.fighters[i];
  const v = f.move!.vault!;
  v.t++;
  const n = frames;
  const t = Math.min(v.t, n);
  const u = n - t;
  f.x = Math.trunc((u * u * v.x0 + 2 * u * t * v.x1 + t * t * v.x2) / (n * n));
  f.y = Math.trunc((u * u * v.y0 + 2 * u * t * v.y1) / (n * n));
  clampX(f, s.builds[i]);
  if (t >= n) land(f);
}

/** 贴近（MoveData.closeIn）：打中后往对手那边靠一帧，靠到中心相距 gap 像素以内就停 */
function closeStep(s: GameState, i: 0 | 1, ci: { vx: number; gap: number }): void {
  const f = s.fighters[i];
  const o = s.fighters[i === 0 ? 1 : 0];
  const dir = f.move!.close!;
  const left = (o.x - f.x) * dir - ci.gap * SUB;
  if (left <= 0) {
    delete f.move!.close;
    return;
  }
  f.x += Math.min(ci.vx, left) * dir;
  clampX(f, s.builds[i]);
}

/** 躺在地上的身体（倒地追击用）：贴着地面、前后各一大截 */
const DOWN_BOX: Box = { x: -62, y: 0, w: 124, h: 30 };

function faceOpponent(f: Fighter, o: Fighter): void {
  if (!AUTO_FACE.has(f.state) || f.x === o.x) return;
  f.facing = o.x > f.x ? 1 : -1;
}

// ---------------------------------------------------------------- 判定

export type HurtStance = 'stand' | 'crouch' | 'air' | 'none';

export function hurtStance(f: Fighter, b: FighterBuild): HurtStance {
  switch (f.state) {
    case 'knockdown':
    case 'getup':
    case 'ko':
    case 'thrown':
      return 'none';
    case 'airHit':
      return f.combo >= CHAR.maxJuggle ? 'none' : 'air';
    case 'air':
      return 'air';
    case 'crouch':
    case 'land':
      return 'crouch';
    case 'attack':
      return moveOf(b, f.move!.id).stance === 'crouch' ? 'crouch' : 'stand';
    case 'hitstun':
    case 'blockstun':
      return f.crouching ? 'crouch' : 'stand';
    default:
      return 'stand';
  }
}

/**
 * 这个姿态现在的身体框：平时是站姿自己的；出招时跟着这一招的动作挪（前倾、后仰、压低、腾空），
 * 挪多少在 data/moveHurt.json 里（logic/moveHurt.ts）
 */
function stanceBoxes(f: Fighter, b: FighterBuild, stance: 'stand' | 'crouch' | 'air'): Box[] {
  const own = b.hurt[stance];
  if (!f.move) return own;
  return moveHurtBoxes(f.move.id, moveOf(b, f.move.id)?.anim, f.move.frame, stance, own, b.sizePct);
}

/** b：该角色的配装（修正过的招式会改变受击延伸框） */
export function hurtboxes(f: Fighter, b: FighterBuild): Box[] {
  const stance = hurtStance(f, b);
  if (stance === 'none' || f.wakeInv) return [];
  const boxes = stanceBoxes(f, b, stance);
  if (f.state === 'backdash' && f.stateFrame <= b.backdashInvuln) return [];
  if (f.move) {
    const m = moveOf(b, f.move.id);
    if (m.invuln && f.move.frame >= m.invuln[0] && f.move.frame <= m.invuln[1]) return [];
    if (m.evade && f.move.frame >= m.evade.frames[0] && f.move.frame <= m.evade.frames[1]) return [];
    if (m.hurtExtend && f.move.frame >= m.startup - 1) return [...boxes, scaleBox(m.hurtExtend, b.sizePct)];
  }
  return boxes;
}

/** 当前生效的攻击判定（未出判定或已命中时为空）。已按体格的大小缩放，直接交给 worldBox */
export function activeHitboxes(f: Fighter, b: FighterBuild): Box[] {
  const mv = f.move;
  if (!mv || mv.dodged) return [];
  const m = moveOf(b, mv.id);
  // 每招只判定一次；多段招式打完一段后隔 gap 帧再出下一段，直到打满 count 段
  if (mv.contact && !(m.multi && (mv.hitN ?? 0) < m.multi.count && mv.frame >= (mv.nextHit ?? 0))) return [];
  if (!isActiveFrame(m, mv.frame)) return [];
  const boxes = hitboxesAt(m, mv.frame);
  return b.sizePct === 100 ? boxes : boxes.map((x) => scaleBox(x, b.sizePct));
}

export interface WorldBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** 局部判定框 → 世界坐标（子像素） */
export function worldBox(f: Fighter, b: Box): WorldBox {
  const near = b.x * SUB;
  const far = (b.x + b.w) * SUB;
  const x0 = f.facing === 1 ? f.x + near : f.x - far;
  const x1 = f.facing === 1 ? f.x + far : f.x - near;
  return { x0, x1, y0: f.y + b.y * SUB, y1: f.y + (b.y + b.h) * SUB };
}

interface HitInfo {
  m: MoveData;
  x: number;
  y: number;
  /** 击退方向（世界方向） */
  dir: 1 | -1;
  /** 一键使出的招（伤害打折） */
  quick?: boolean;
  /** 投出去 / 甩出去的那一下（landThrow）：穿刺招这一下不再挑人 */
  release?: boolean;
  /** 多段飞行道具（炎龙波）：整招按第一下打中时的连击修正算，不用这一下的 */
  scale?: number;
}

function findHit(s: GameState, ai: 0 | 1): HitInfo | null {
  const a = s.fighters[ai];
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  const hits = activeHitboxes(a, s.builds[ai]);
  if (hits.length === 0) return null;
  // 倒地追击只打躺在地上的人（按躺着的身体算），别的招打不到倒地的人
  const otg = moveOf(s.builds[ai], a.move!.id).otg;
  const hurts = otg ? (d.state === 'knockdown' && d.y === 0 ? [scaleBox(DOWN_BOX, s.builds[di].sizePct)] : []) : hurtboxes(d, s.builds[di]);
  for (const hb of hits) {
    const A = worldBox(a, hb);
    for (const hu of hurts) {
      const o = overlap(A, worldBox(d, hu));
      if (o) {
        const m = moveOf(s.builds[ai], a.move!.id);
        // 身后的判定（回身踢）往自己身后打
        return { m, ...center(o), dir: m.reverse ? (-a.facing as 1 | -1) : a.facing, quick: a.move!.quick };
      }
    }
  }
  return null;
}

function detectHits(s: GameState): void {
  // 投技先结算：双方同帧互抓 = 拆投；被抓住的一方本帧的打击不再生效
  const g0 = canGrab(s, 0);
  const g1 = canGrab(s, 1);
  if (g0 && g1) {
    const n0 = grabNoTech(s, 0, true);
    const n1 = grabNoTech(s, 1, true);
    if (n0 !== n1) {
      startGrab(s, n0 ? 0 : 1);
      return;
    }
    startGrab(s, 0);
    techThrow(s, 1);
    return;
  }
  if (g0 || g1) {
    startGrab(s, g0 ? 0 : 1);
    return;
  }
  checkEvade(s, 0);
  checkEvade(s, 1);
  // 同时检测再结算，双方同帧命中即为相杀
  const h0 = findHit(s, 0);
  const h1 = findHit(s, 1);
  if (h0) applyHit(s, 0, h0, false);
  if (h1) applyHit(s, 1, h1, false);
}

// ---------------------------------------------------------------- 投技

/** 能被投的状态：站在地上、没在硬直/倒地里（防御中、蹲着、出招中都能被投） */
const THROWABLE: ReadonlySet<StateKind> = new Set<StateKind>([
  'idle', 'walkF', 'walkB', 'run', 'runStop', 'crouch', 'land', 'attack', 'jumpSquat', 'backdash',
]);

/** 投技输入：轻拳 + 轻脚都按着，且其中至少一个是最近 throwLeniency 帧内刚按下的（没被用过） */
function throwPressed(s: GameState, f: Fighter): boolean {
  const both = IN.LP | IN.LK;
  if ((f.inputs[0] & both) !== both) return false;
  for (let k = 0; k < CHAR.throwLeniency; k++) {
    if (s.frame - k <= f.consumed) break;
    if (f.inputs[k] & both & ~f.inputs[k + 1]) {
      f.consumed = s.frame;
      return true;
    }
  }
  return false;
}

/** 轻拳/轻脚出手的头两帧又按下了另一个键：改成投技（两键不必同一帧按下） */
function lightToThrow(s: GameState, i: 0 | 1): boolean {
  const f = s.fighters[i];
  const b = s.builds[i];
  const mv = f.move;
  if (!mv || mv.frame > 2 || mv.contact) return false;
  const nm = normalsOf(s, i);
  const lights = [nm.stand.LP, nm.stand.LK, nm.crouch.LP, nm.crouch.LK];
  if (!lights.includes(mv.id)) return false;
  // 轻攻击已经消耗了先按的那个键，这里只要求两键都按着、且另一个是这一帧刚按下的
  const both = IN.LP | IN.LK;
  if ((f.inputs[0] & both) !== both || !(f.inputs[0] & both & ~f.inputs[1])) return false;
  f.consumed = s.frame;
  startMove(f, b, f.inputs[0] & backBit(f.facing) ? 'throw_b' : 'throw_f');
  return true;
}

function canGrab(s: GameState, ai: 0 | 1): boolean {
  const a = s.fighters[ai];
  if (a.state !== 'attack' || !a.move || a.move.contact || a.hitstop > 0) return false;
  const m = moveOf(s.builds[ai], a.move.id);
  if (!m.grab || !isActiveFrame(m, a.move.frame)) return false;
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  if (d.y !== 0 || !THROWABLE.has(d.state)) return false;
  // 带 BOSS 气场的「重型机体」抓不动，只有散热的时候能投
  if (unthrowable(s, di)) return false;
  // 无敌中（后跳起手、升龙等）抓不到
  const bd = s.builds[di];
  if ((hurtboxes(d, bd).length === 0 && !(evading(d, bd) && d.state === 'attack')) || inInvuln(d, bd)) return false;
  return Math.abs(d.x - a.x) <= grabRange(m.grab.range, s.builds[ai], bd) * SUB;
}

/** 抓不动：带 BOSS 气场的「重型机体」，散热破绽（MoveData.vent）以外的时候 */
export function unthrowable(s: GameState, i: 0 | 1): boolean {
  const p = s.builds[i].passives;
  return p.includes('heavy_frame') && p.includes('boss_aura') && !venting(s, i) && !(s.fighters[i].armorBreak ?? 0);
}

/** 装甲机体（被动 mech_armor）：破甲槽攒到这么多伤害就破甲 */
export const ARMOR_BREAK_DMG = 220;
/** 破甲后瘫多少帧（期间没有霸体、能被连段和投、受伤加成） */
export const ARMOR_BREAK_STUN = 120;
/** 破甲期间受伤 × 这么多 % */
export const ARMOR_BREAK_PCT = 150;

/** 现在是不是全程霸体：有被动「装甲机体」，没破甲、没在散热、还没倒下 */
export function mechArmor(s: GameState, i: 0 | 1): boolean {
  const f = s.fighters[i];
  return (
    s.builds[i].passives.includes('mech_armor') &&
    !(f.armorBreak ?? 0) &&
    !venting(s, i) &&
    f.state !== 'knockdown' &&
    f.state !== 'ko' &&
    f.state !== 'thrown'
  );
}

/** 正在散热（MoveData.vent 的那几帧）：挨打加伤、能被投。返回加伤的百分比，不在散热 = 0 */
export function venting(s: GameState, i: 0 | 1): number {
  const f = s.fighters[i];
  if (f.state !== 'attack' || !f.move) return 0;
  const v = moveOf(s.builds[i], f.move.id).vent;
  return v && f.move.frame >= v.frames[0] && f.move.frame <= v.frames[1] ? v.pct : 0;
}

/**
 * 投技实际够得着多远（像素，两人脚底中心之间）：招式写的距离按投方的大小缩放，
 * 再补上两人身体比标准体格宽出来的部分（不然胖子之间站得再近也抓不到）
 */
export function grabRange(range: number, a: FighterBuild, d: FighterBuild): number {
  return scalePx(range, a.sizePct) + (a.pushHalf - scalePx(CHAR.pushHalfWidth, a.sizePct)) + (d.pushHalf - CHAR.pushHalfWidth);
}

/** 撑头翻越：骨盆到倒立时指尖的距离、空中骨盆离逻辑 y 的高度（像素，标准体格；和 render 的骨架 / AIR_HIP 对上） */
const VAULT_REACH = 103;
const VAULT_HIP = 72;

/** 抓住时把被投方拉到离投方多远（像素）：不小于两人的推挤盒之和，免得抓住的一瞬间被挤开 */
function holdDist(a: FighterBuild, d: FighterBuild): number {
  return Math.max(scalePx(CHAR.throwHold, a.sizePct), a.pushHalf + d.pushHalf + 4);
}

/** ai 正在用的是不能拆的投（指令投）。pending = 还没抓住（判定中） */
function grabNoTech(s: GameState, ai: 0 | 1, pending = false): boolean {
  const a = s.fighters[ai];
  if (!a.move || (!pending && a.state !== 'attack')) return false;
  return !!holdSpec(moveOf(s.builds[ai], a.move.id))?.noTech;
}

function inInvuln(f: Fighter, b: FighterBuild): boolean {
  if (f.state !== 'attack' || !f.move) return false;
  const inv = moveOf(b, f.move.id).invuln;
  return !!inv && f.move.frame >= inv[0] && f.move.frame <= inv[1];
}

/** 抓住：被投方定住进入拆投窗口，投方也定住（用顿帧实现） */
function startGrab(s: GameState, ai: 0 | 1): void {
  const a = s.fighters[ai];
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  a.move!.contact = true;
  // 定住的时间：普通投是拆投窗口；有的指令投自己定（举起来、烧一会儿）
  const hold = moveOf(s.builds[ai], a.move!.id).grab?.hold ?? CHAR.throwTech;
  a.hitstop = hold;
  a.slide = 0;
  d.move = null;
  enter(d, 'thrown');
  d.stun = hold;
  d.crouching = false;
  d.slide = 0;
  d.hitstop = 0;
  d.x = a.x + a.facing * holdDist(s.builds[ai], s.builds[di]) * SUB;
  s.events.push({ kind: 'grab', attacker: ai, x: Math.trunc((a.x + d.x) / 2 / SUB), y: 100, heavy: false, combo: 0, damage: 0 });
}

/** 抓住期间的连打（grab.beats）：抓住后第 gap、2gap……帧各打一下。打不死人，最后投出去那一下才结算击倒 */
function grabBeat(s: GameState, ai: 0 | 1): void {
  const a = s.fighters[ai];
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  if (!a.move) return;
  const m = moveOf(s.builds[ai], a.move.id);
  const bt = m.grab?.beats;
  if (!bt) return;
  const t = (m.grab!.hold ?? CHAR.throwTech) - d.stun;
  if (t <= 0 || t % bt.gap !== 0 || t / bt.gap > bt.count) return;
  let raw = zapDmg(a, Math.trunc((bt.damage * ruleDmg(s, s.builds[ai].dmgPct)) / 100));
  if (a.move.quick) raw = Math.trunc((raw * QUICK_DMG_PCT) / 100);
  const dmg = Math.min(d.hp - 1, guardCut(s, di, Math.max(1, raw)));
  if (dmg <= 0) return;
  d.hp -= dmg;
  d.calm = 0;
  drain(s, ai, dmg, m);
  // 超必杀（血杀）不攒能量
  if (!m.super) gainMeter(s, ai, (dmg * 12 * s.builds[ai].meterPct) / 1000);
  gainMeter(s, di, dmg / 2);
  s.events.push({ kind: 'hit', attacker: ai, x: Math.trunc((a.x + d.x) / 2 / SUB), y: 96, heavy: false, combo: 0, damage: dmg, move: m.id, ...(a.zap ? { zap: true } : {}) });
  if (hasScripts()) scriptEvents(s, s.events.length - 1);
}

/** 拆投：双方弹开，硬直相同 */
function techThrow(s: GameState, di: 0 | 1): void {
  const d = s.fighters[di];
  const a = s.fighters[di === 0 ? 1 : 0];
  for (const f of [a, d]) {
    f.move = null;
    f.hitstop = 0;
    f.crouching = false;
    enter(f, 'blockstun');
    f.blockedLevel = undefined;
    f.stun = CHAR.techStun;
  }
  const dir = d.x >= a.x ? 1 : -1;
  d.slide = dir * CHAR.techPush;
  a.slide = -dir * CHAR.techPush;
  s.events.push({ kind: 'tech', attacker: di === 0 ? 1 : 0, x: Math.trunc((a.x + d.x) / 2 / SUB), y: 100, heavy: false, combo: 0, damage: 0 });
}

/** 拆投窗口结束：投出去（后投先交换位置），按普通命中结算伤害与击倒 */
function landThrow(s: GameState, ai: 0 | 1): void {
  const a = s.fighters[ai];
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  if (!a.move) {
    enter(d, 'idle');
    return;
  }
  const m = moveOf(s.builds[ai], a.move.id);
  // 投技（grab）或者穿刺招（impale，问天）：都是抓住 / 挑住之后从这里放出去
  const spec = holdSpec(m);
  let dir = a.facing;
  if (spec?.back) {
    d.x = a.x - a.facing * holdDist(s.builds[ai], s.builds[di]) * SUB;
    dir = (-a.facing) as 1 | -1;
  }
  // 从被举着的位置扔出去（头顶、身后……），不然动画和落点对不上
  const rel = spec?.release;
  if (rel) {
    d.x = a.x + a.facing * scalePx(rel.x, s.builds[ai].sizePct) * SUB;
    d.y = scalePx(rel.y, s.builds[ai].sizePct) * SUB;
    clampX(d, s.builds[di]);
  }
  a.hitstop = 0;
  applyHit(s, ai, { m, x: Math.trunc((a.x + d.x) / 2 / SUB), y: 90, dir, quick: a.move.quick, release: true }, false);
}

function canBlock(s: GameState, di: 0 | 1, m: MoveData): boolean {
  if (m.unblockable) return false;
  const d = s.fighters[di];
  if (!isActionable(d) && d.state !== 'blockstun') return false;
  if (di === 1 && s.training.p2AutoBlock) return true;
  const held = d.inputs[0];
  if (!(held & backBit(d.facing))) return false;
  const crouch = (held & IN.DOWN) !== 0;
  if (m.level === 'low' && !crouch) return false;
  if (m.level === 'high' && crouch) return false;
  return true;
}

/** 精准格挡：现在按着后，且最近 justGuardWindow 帧内有一帧没按（刚按下去） */
function justGuard(d: Fighter): boolean {
  const back = backBit(d.facing);
  if (!(d.inputs[0] & back)) return false;
  for (let k = 1; k <= CHAR.justGuardWindow; k++) if (!(d.inputs[k] & back)) return true;
  return false;
}

function applyPush(s: GameState, ai: 0 | 1, h: HitInfo, projectile: boolean): void {
  const a = s.fighters[ai];
  const di = ai === 0 ? 1 : 0;
  const d = s.fighters[di];
  const v = Math.trunc((h.m.push * h.dir * s.builds[di].pushTakenPct) / 100);
  const hw = s.builds[di].pushHalf * SUB;
  const nearWall = v > 0 ? d.x >= STAGE_RIGHT - hw - 8 * SUB : d.x <= STAGE_LEFT + hw + 8 * SUB;
  // 防守方贴墙时由攻击方后退（飞行道具不推攻击方）
  if (nearWall && !projectile) a.slide = -v;
  else d.slide = v;
}

function launch(s: GameState, di: 0 | 1, dir: 1 | -1, vy: number, vx: number = CHAR.airHitVx): void {
  const d = s.fighters[di];
  d.vy = Math.trunc((vy * s.builds[di].launchTakenPct) / 100);
  d.vx = vx * dir;
  d.slide = 0;
}

function applyHitCore(s: GameState, ai: 0 | 1, h: HitInfo, projectile: boolean): void {
  const di = ai === 0 ? 1 : 0;
  const a = s.fighters[ai];
  const d = s.fighters[di];
  const m = h.m;
  // 多段招式：more = 这一下后面还有（中间的一段：伤害、顿帧用 multi 的，不击退不击倒）
  let more = false;
  if (!projectile && a.move && m.multi && !m.grab) {
    const n = (a.move.hitN ?? 0) + 1;
    a.move.hitN = n;
    a.move.nextHit = a.move.frame + m.multi.gap;
    more = n < m.multi.count;
  }
  const stop = more ? (m.multi!.hitstop ?? 5) : m.hitstop;
  // 蓄满的蓄力招：不能防御，伤害更高
  const charged = !projectile && fullyCharged(a, m);
  // 吸收招（五鞭）：没有飞行道具的，吸了几下这一招的打击就加几成
  const absorbBoost = !projectile && m.absorb && !m.projectile && a.move?.absorbed ? a.move.absorbed * m.absorb.bonus : 0;
  const plain = (more ? m.multi!.damage : m.damage) + (charged ? m.charge!.damage : 0);
  const base = absorbBoost ? Math.trunc((plain * (100 + absorbBoost)) / 100) : plain;
  if (!projectile) {
    if (a.move) a.move.contact = true;
    a.hitstop = stop;
  }
  d.hitstop = stop;
  const heavy = stop >= 10;

  // 当身：架势中被打中 → 化解，打过来的一方陷入硬直（飞行道具只是被弹掉）
  const pm = d.move && d.state === 'attack' ? moveOf(s.builds[di], d.move.id) : null;
  if (
    pm?.parry &&
    d.move!.frame >= pm.parry[0] &&
    d.move!.frame <= pm.parry[1] &&
    (!pm.parryLevels || pm.parryLevels.includes(m.level))
  ) {
    const counter = pm.parryCounter && moveOf(s.builds[di], pm.parryCounter) ? pm.parryCounter : null;
    if (counter) startMove(d, s.builds[di], counter);
    else {
      d.move = null;
      enter(d, 'idle');
    }
    d.hitstop = 14;
    if (!projectile) {
      a.move = null;
      a.crouching = false;
      a.hitstop = 14;
      if (a.y > 0) {
        // 空中的招被化解：直接被弹落——往后小小地弹一下再掉下去，落地倒地。
        // （不能进地面的受击硬直：那个状态不下落，硬直完了人就站在半空里能走来走去）
        enter(a, 'airHit');
        a.combo = 0;
        a.vx = -a.facing * CHAR.parryAirVx;
        a.vy = CHAR.parryAirVy;
        a.jetDash = 0;
      } else {
        enter(a, 'hitstun');
        a.stun = CHAR.parryStun;
      }
    }
    s.events.push({ kind: 'parry', attacker: ai, x: h.x, y: h.y, heavy: true, combo: 0, damage: 0, move: m.id });
    return;
  }

  // 回受：打过来的打击被吸收（不掉血、不进硬直），打的一方照常收招；投技不管
  const am = !m.grab ? absorbing(s, di) : null;
  if (am) {
    d.hitstop = Math.min(d.hitstop, 10);
    if (!projectile && a.move) {
      a.hitstop = Math.min(a.hitstop, 10);
      // 被吸掉的打击算打空：剩下的判定帧不再生效，也不能取消（不然连按轻拳能抢在大波动推出去之前打到）
      a.move.contact = false;
      a.move.dodged = true;
    }
    absorbOne(s, di, am, h.x, h.y, m.id);
    return;
  }

  // 魔法招式的伤害看魔，其余看力
  const basePct = ruleDmg(s, m.magic ? s.builds[ai].magPct : s.builds[ai].dmgPct);
  // 喷气加成（天地摔）：喷射的次数每多一次（第一次以外），伤害 +jetBonus%
  const jetPct = m.jetBonus ? Math.trunc((basePct * (100 + m.jetBonus * Math.max(0, jetCharges(s.builds[ai]) - 1))) / 100) : basePct;
  // 破体（法术）：按对手的最大血量放大，克制血厚的重甲
  const pct = m.hpScale ? hpScalePct(jetPct, s.builds[di].maxHp) : jetPct;

  // 举盾（盾牌冲锋）：正面来的飞行道具和轻攻击被盾弹开，不掉血、不进硬直，招式照常进行
  const fm = d.move && d.state === 'attack' ? moveOf(s.builds[di], d.move.id) : null;
  if (
    fm?.frontGuard &&
    d.move!.frame >= fm.frontGuard[0] &&
    d.move!.frame <= fm.frontGuard[1] &&
    h.dir !== d.facing &&
    !m.grab &&
    (projectile || lightAttack(normalsOf(s, ai), m.id))
  ) {
    d.hitstop = Math.min(d.hitstop, 4);
    if (!projectile && a.move && m.endOnContact) endRun(a, m);
    s.events.push({ kind: 'block', attacker: ai, x: h.x, y: h.y, heavy: false, combo: 0, damage: 0, move: m.id });
    return;
  }

  // 魔法护盾：吃掉一下打击（只掉四分之一的血、不进硬直），护盾碎掉。投技和超必杀不管它
  if ((d.shield ?? 0) > 0 && !m.grab && !m.super) {
    // 能挨好几下的护盾（机甲的力场护盾）：重击算 2 下，挨满才碎；碎的时候写了 breakStun 就被震得硬直
    const left = (d.shieldHits ?? 1) - (heavy && !projectile ? 2 : 1);
    d.shieldHits = left;
    if (left <= 0) {
      d.shield = 0;
      if (d.shieldBreak && d.y === 0) {
        d.move = null;
        enter(d, 'hitstun');
        d.crouching = false;
        d.stun = d.shieldBreak;
        s.events.push({ kind: 'clash', attacker: ai, x: h.x, y: h.y, heavy: true, combo: 0, damage: 0, move: m.id });
      }
    }
    const dmg = Math.max(1, Math.trunc((base * pct) / 400));
    d.hp = Math.max(0, d.hp - dmg);
    d.calm = 0;
    s.events.push({ kind: 'armor', attacker: ai, x: h.x, y: h.y, heavy, combo: 0, damage: dmg, move: m.id });
    if (d.hp > 0) return;
    d.move = null;
    launch(s, di, h.dir, CHAR.airHitVy);
    enter(d, 'ko');
    endRound(s, ai);
    return;
  }

  // 被动「霸体」：带 armor 标记的招式在出判定前硬吃一击，照常扣血但不进入硬直
  const dm = d.move && d.state === 'attack' ? moveOf(s.builds[di], d.move.id) : null;
  // 限时霸体（机甲的超载霸体）：出招中挨打都硬吃，每一招吃一下；散热的招（肩炮）不算
  const iron = !!dm && (d.ironBody ?? 0) > 0 && !dm.vent && !m.grab;
  if (
    dm &&
    !d.move!.armored &&
    (iron || (dm.armor && d.move!.frame < dm.startup - 1 && s.builds[di].passives.includes('armor')))
  ) {
    d.move!.armored = true;
    const dmg = guardCut(s, di, Math.max(1, Math.trunc((base * pct) / 100)));
    d.hp = Math.max(0, d.hp - dmg);
    d.calm = 0;
    drain(s, ai, dmg, m);
    s.events.push({ kind: 'armor', attacker: ai, x: h.x, y: h.y, heavy, combo: 0, damage: dmg, move: m.id });
    wearGear(s, ai, h, dmg, false, projectile);
    if (d.hp > 0) return;
    d.move = null;
    launch(s, di, h.dir, CHAR.airHitVy);
    enter(d, 'ko');
    endRound(s, ai);
    return;
  }

  if (!charged && canBlock(s, di, m)) {
    const auto = di === 1 && s.training.p2AutoBlock;
    d.move = null;
    enter(d, 'blockstun');
    d.crouching = auto ? m.level === 'low' : (d.inputs[0] & IN.DOWN) !== 0;
    d.stun = m.blockstun;
    d.blockedLevel = m.level;
    d.combo = 0;
    // 被动「精准格挡」：刚按下后就挡住 → 防御硬直减半、不被推开、多攒能量
    const just = !auto && s.builds[di].passives.includes('just_guard') && justGuard(d);
    if (just) d.stun = Math.max(1, Math.trunc(m.blockstun / 2));
    else if (!more) applyPush(s, ai, h, projectile);
    // 能量：被防住也攒一点；防住的一方也攒一点
    if (!m.super && !m.guardCancel && !m.cost) gainMeter(s, ai, (base * 6 * s.builds[ai].meterPct) / 1000);
    gainMeter(s, di, (base * 3) / 10 + (just ? CHAR.justGuardMeter : 0));
    s.events.push({ kind: just ? 'justguard' : 'block', attacker: ai, x: h.x, y: h.y, heavy, combo: 0, damage: 0, move: m.id });
    // 防住了也磨装备：站着防磨手臂，蹲着防磨腿（精准格挡不磨；被动「格挡」用盾挡，也不磨）
    if (!just && !s.builds[di].passives.includes('shield_guard')) wearGear(s, ai, h, Math.trunc((base * pct) / 100), true, projectile);
    if (!projectile && a.move && m.endOnContact) endRun(a, m);
    startAdv(s, ai, 'block');
    return;
  }

  // 装甲机体（巨像）：全程霸体——防不住的打击照常掉血，但不进硬直、不倒、不被击飞，所以接不上连段。
  // 挨的伤害攒进破甲槽，攒满就破甲：瘫 ARMOR_BREAK_STUN 帧，期间没有霸体、受伤加成
  if (!m.grab && mechArmor(s, di)) {
    let raw = zapDmg(a, Math.trunc((base * pct) / 100));
    if (h.quick) raw = Math.trunc((raw * QUICK_DMG_PCT) / 100);
    const dmg = guardCut(s, di, Math.max(1, raw));
    d.hp = Math.max(0, d.hp - dmg);
    d.calm = 0;
    if (!projectile && a.move) a.move.hit = true;
    if (!projectile && a.move && m.endOnContact) endRun(a, m);
    drain(s, ai, dmg, m);
    if (!m.super && !m.guardCancel && !m.cost) gainMeter(s, ai, (dmg * 12 * s.builds[ai].meterPct) / 1000);
    gainMeter(s, di, dmg / 2);
    s.events.push({ kind: 'armor', attacker: ai, x: h.x, y: h.y, heavy, combo: 0, damage: dmg, move: m.id });
    wearGear(s, ai, h, dmg, false, projectile);
    if (d.hp === 0) {
      d.move = null;
      launch(s, di, h.dir, CHAR.airHitVy);
      enter(d, 'ko');
      endRound(s, ai);
      return;
    }
    d.armorDmg = (d.armorDmg ?? 0) + dmg;
    if (d.armorDmg >= ARMOR_BREAK_DMG && d.y === 0) {
      d.armorDmg = 0;
      d.armorBreak = ARMOR_BREAK_STUN;
      d.move = null;
      enter(d, 'hitstun');
      d.crouching = false;
      d.stun = ARMOR_BREAK_STUN;
      d.combo = 0;
      s.events.push({ kind: 'clash', attacker: ai, x: h.x, y: h.y, heavy: true, combo: 0, damage: 0, move: m.id });
    }
    return;
  }

  // 穿刺（问天）：打中就把人挑住，和投技抓住一样定住，到时候由 landThrow 甩出去、结算伤害和击飞
  if (m.impale && !h.release && !projectile && a.move) {
    a.hitstop = m.impale.hold;
    a.slide = 0;
    d.move = null;
    enter(d, 'thrown');
    d.stun = m.impale.hold;
    d.crouching = false;
    d.slide = 0;
    d.hitstop = 0;
    d.vx = 0;
    d.vy = 0;
    s.events.push({ kind: 'grab', attacker: ai, x: h.x, y: h.y, heavy: true, combo: 0, damage: 0, move: m.id });
    return;
  }

  // 倒地追击：对手接着躺、照常起身；自己的收招对齐到对手恢复行动的那一帧
  if (m.otg && d.state === 'knockdown') {
    d.combo++;
    const scale = Math.max(30, 100 - 10 * Math.max(0, d.combo - 2));
    let raw = zapDmg(a, Math.trunc((base * pct) / 100));
    if (h.quick) raw = Math.trunc((raw * QUICK_DMG_PCT) / 100);
    const dmg = guardCut(s, di, Math.max(1, Math.trunc((raw * scale) / 100)));
    d.hp = Math.max(0, d.hp - dmg);
    d.calm = 0;
    if (a.move) {
      a.move.hit = true;
      a.move.until = a.move.frame + d.stun + CHAR.getup;
    }
    drain(s, ai, dmg, m);
    gainMeter(s, ai, (dmg * 12 * s.builds[ai].meterPct) / 1000);
    gainMeter(s, di, dmg / 2);
    s.events.push({ kind: 'hit', attacker: ai, x: h.x, y: h.y, heavy, combo: d.combo, damage: dmg, move: m.id, ...(a.zap ? { zap: true } : {}) });
    wearGear(s, ai, h, dmg, false, projectile);
    if (d.hp === 0) {
      enter(d, 'ko');
      endRound(s, ai);
      finishBreak(s, ai, h, heavy);
    }
    return;
  }

  const wasCrouching = hurtStance(d, s.builds[di]) === 'crouch';
  const airborne = d.y > 0;
  // repeatKnockdown（四鞭）：长硬直一轮连段只给一次，同一连段再中这一招就击倒
  const again = !!m.repeatKnockdown && !!d.longStun?.includes(m.id);
  // 硬吃（骨头踢）：飞着挨打不倒地，只吃一记轻拳的硬直，照常落下来
  const tm = d.move ? moveOf(s.builds[di], d.move.id) : null;
  const tough = tm?.tough && !m.grab && d.move!.frame >= tm.tough.frames[0] && d.move!.frame <= tm.tough.frames[1] ? tm.tough : null;
  d.combo++;
  if (d.combo === 1) d.longStun = undefined;
  if (m.repeatKnockdown && !again) d.longStun = [...(d.longStun ?? []), m.id];
  // 连击伤害修正：第 3 下起每下 -10%，最低 30%
  let scale = h.scale ?? Math.max(30, 100 - 10 * Math.max(0, d.combo - 2));
  // 多段招式整招只按第一段打中时的修正算，不然段数越多越亏
  if (m.multi && !projectile && a.move) {
    scale = a.move.scale ?? scale;
    a.move.scale = scale;
  }
  let raw = zapDmg(a, Math.trunc((base * pct) / 100));
  if (h.quick) raw = Math.trunc((raw * QUICK_DMG_PCT) / 100);
  const dmg = guardCut(s, di, Math.max(1, Math.trunc((raw * scale) / 100)));
  d.hp = Math.max(0, d.hp - dmg);
  d.calm = 0;
  d.move = null;
  if (!projectile && a.move) a.move.hit = true;
  if (!projectile && a.move && m.endOnContact) endRun(a, m);
  drain(s, ai, dmg, m);
  // 能量：打中攒得最多（力量越高越快）；挨打的一方也攒一些。超必杀本身不攒
  if (!m.super && !m.guardCancel && !m.cost) gainMeter(s, ai, (dmg * 12 * s.builds[ai].meterPct) / 1000);
  gainMeter(s, di, dmg / 2);

  if (d.hp === 0) {
    launch(s, di, h.dir, CHAR.airHitVy);
    enter(d, 'ko');
    endRound(s, ai);
  } else if (tough) {
    enter(d, 'hitstun');
    d.crouching = false;
    d.stun = tough.stun;
    d.jetDash = 0;
    d.vx = 0;
    if (d.vy > 0) d.vy = 0;
    applyPush(s, ai, h, projectile);
  } else if (more) {
    // 多段招式中间的一段：把对手钉在原地等下一段（空中的对手小小地托一下）
    if (airborne) {
      launch(s, di, h.dir, CHAR.sweepVy);
      d.vx = 0;
      enter(d, 'airHit');
    } else {
      enter(d, 'hitstun');
      d.crouching = wasCrouching;
      d.stun = Math.max(m.hitstun, m.multi!.gap + 8);
      d.slide = 0;
    }
  } else if (airborne || m.knockdown || m.launch || again) {
    // 风舞的空中连段：空中普通技 / 空中必杀技打中空中的对手，不把人往上打飞，而是让对手跟着自己一起飘（竖直速度和自己一样，
    // 自己照常下落、不会被托高），推得近，自己跟着往前一点，好接下一招，落地后还能追打
    const dance = airborne && !projectile && a.state === 'air' && !m.knockdown && !m.launch && m.launchVy === undefined && s.builds[ai].passives.includes('air_dance');
    if (dance) {
      launch(s, di, h.dir, 0, CHAR.airDanceLaunchVx);
      d.vy = a.vy;
      a.vx = h.dir * CHAR.airDanceLaunchVx;
    } else launch(s, di, h.dir, m.launchVy ?? (airborne || m.launch ? CHAR.airHitVy : CHAR.sweepVy), m.launchVx);
    enter(d, 'airHit');
  } else {
    enter(d, 'hitstun');
    d.crouching = wasCrouching;
    d.stun = m.hitstun;
    applyPush(s, ai, h, projectile);
  }
  // 破甲中挨打：硬直不比剩下的破甲时间短（不然被轻拳一碰反而提前缓过来）
  if ((d.armorBreak ?? 0) > 0 && d.state === 'hitstun') d.stun = Math.max(d.stun, d.armorBreak!);
  // 打背后：回身踢打中就转过来、对手背对自己；穿身招先穿过去，到了对手身后再转（slipStep）
  if (!projectile && a.move && d.hp > 0) {
    if (m.turnFoe) faceBack(a, d);
    if (m.slipBehind) a.move.slip = d.x >= a.x ? 1 : -1;
    if (m.vault && a.state === 'air' && d.y === 0) startVault(s, ai, m.vault);
    if (m.closeIn) {
      a.move.close = d.x >= a.x ? 1 : -1;
      // 空中：不再往外飘，只按贴近的速度靠过去
      if (a.state === 'air') a.vx = 0;
    }
  }
  s.events.push({ kind: 'hit', attacker: ai, x: h.x, y: h.y, heavy, combo: d.combo, damage: dmg, move: m.id, ...(a.zap ? { zap: true } : {}) });
  wearGear(s, ai, h, dmg, false, projectile);
  if (d.hp === 0 && !more) finishBreak(s, ai, h, heavy);
  startAdv(s, ai, 'hit');
}

/** 被动「格挡」：挨打的伤害少 10%（至少 1） */
/** 破体的伤害倍率：× 对手最大血量 / CHAR.maxHp，只放大不缩小 */
export function hpScalePct(pct: number, foeMaxHp: number): number {
  return Math.trunc((pct * Math.max(CHAR.maxHp, foeMaxHp)) / CHAR.maxHp);
}

function guardCut(s: GameState, di: 0 | 1, dmg: number): number {
  // 散热破绽（机甲的肩炮打完）：挨打伤害 × vent.pct%
  const vent = venting(s, di) || ((s.fighters[di].armorBreak ?? 0) > 0 ? ARMOR_BREAK_PCT : 0);
  const d = vent ? Math.trunc((dmg * vent) / 100) : dmg;
  return s.builds[di].passives.includes('shield_guard') ? Math.max(1, Math.trunc((d * 9) / 10)) : d;
}

/** 碰到就停的招（冲锋）：直接跳到收招第一帧，不再前冲 */
function endRun(a: Fighter, m: MoveData): void {
  a.move!.frame = Math.max(a.move!.frame, m.startup - 1 + m.active);
}

/** 轻攻击：攻击方普通技表里轻拳 / 轻脚位置上的招 */
function lightAttack(normals: FighterBuild['normals'], id: string): boolean {
  for (const row of Object.values(normals)) if (row.LP === id || row.LK === id) return true;
  return false;
}

/** 吸血：被动「吸血」回复造成伤害的 20%，招式自带的（MoveData.drain）再加上它的 % */
function drain(s: GameState, ai: 0 | 1, dmg: number, m?: MoveData): void {
  const a = s.fighters[ai];
  if (a.hp <= 0) return;
  const pct = (s.builds[ai].passives.includes('vampire') ? 20 : 0) + (m?.drain ?? 0);
  if (pct > 0) a.hp = Math.min(s.builds[ai].maxHp, a.hp + Math.trunc((dmg * pct) / 100));
}

// ---------------------------------------------------------------- 训练：帧优势

function startAdv(s: GameState, attacker: 0 | 1, kind: 'hit' | 'block'): void {
  Object.assign(s.adv, { on: true, attacker, kind, t: 0, aFree: -1, dFree: -1 });
}

function trackAdvantage(s: GameState): void {
  const adv = s.adv;
  if (!adv.on) return;
  adv.t++;
  if (adv.aFree < 0 && isActionable(s.fighters[adv.attacker])) adv.aFree = adv.t;
  if (adv.dFree < 0 && isActionable(s.fighters[adv.attacker === 0 ? 1 : 0])) adv.dFree = adv.t;
  if (adv.aFree >= 0 && adv.dFree >= 0) {
    adv.result = adv.dFree - adv.aFree;
    adv.resultKind = adv.kind;
    adv.on = false;
  }
}

// ---------------------------------------------------------------- 回合流程

function endRound(s: GameState, winner: -1 | 0 | 1): void {
  if (s.phase !== 'fight') return;
  s.phase = 'roundEnd';
  s.phaseFrame = 0;
  s.winner = winner;
  if (winner !== -1) s.fighters[winner].roundWins++;
}

function updatePhase(s: GameState): void {
  switch (s.phase) {
    case 'intro':
      if (++s.phaseFrame >= INTRO_FRAMES) {
        s.phase = 'fight';
        s.phaseFrame = 0;
      }
      break;
    case 'fight': {
      s.phaseFrame++;
      if (--s.timer <= 0) {
        s.timer = 0;
        const [a, b] = s.fighters;
        const ra = a.hp * s.builds[1].maxHp;
        const rb = b.hp * s.builds[0].maxHp;
        // 按剩余体力百分比判定（交叉相乘避免除法）
        endRound(s, ra === rb ? -1 : ra > rb ? 0 : 1);
      }
      break;
    }
    case 'roundEnd':
      if (++s.phaseFrame >= ROUND_END_FRAMES) {
        if (s.fighters.some((f) => f.roundWins >= ROUNDS_TO_WIN)) {
          s.phase = 'matchEnd';
          s.phaseFrame = 0;
        } else {
          s.round++;
          resetRound(s);
        }
      }
      break;
    case 'matchEnd':
      if (++s.phaseFrame >= MATCH_END_FRAMES) resetMatch(s);
      break;
  }
}

// ---------------------------------------------------------------- 对局规则（观战的伤害增幅）

/** 伤害倍率再乘上这一局的规则（GameState.rules.dmgPct，观战模式的「攻击力增幅」）。没设 = 原样 */
function ruleDmg(s: GameState, pct: number): number {
  const k = s.rules?.dmgPct;
  return k && k !== 100 ? Math.trunc((pct * k) / 100) : pct;
}

// ---------------------------------------------------------------- 脚本技能（logic/scripts.ts）
//
// 玩家上传的技能 JS 在这几个时机被回调：招式开始 / 每帧 / 打中 / 被防 / 结束，被动每帧 / 挨打 / 防住。
// 钩子拿到的 api 既有包好的常用操作，也直接给了状态本身（api.state / api.self / api.foe），想怎么改都行；
// 脚本技能只在本机对局里有（联机不带），所以不要求它确定。没登记脚本时这里一步都不走。

function updateFighter(s: GameState, i: 0 | 1, canAct: boolean): void {
  updateFighterCore(s, i, canAct);
  if (hasScripts()) scriptTick(s, i);
}

function applyHit(s: GameState, ai: 0 | 1, h: HitInfo, projectile: boolean): void {
  const n0 = s.events.length;
  applyHitCore(s, ai, h, projectile);
  if (hasScripts()) scriptEvents(s, n0);
}

/** 每个角色每帧一次：招式的开始 / 每帧 / 结束，被动的每帧 */
function scriptTick(s: GameState, i: 0 | 1): void {
  const f = s.fighters[i];
  const cur = f.move;
  // 上一帧在放的脚本招式没了、换了、或者重新出了一次 = 结束
  if (f.sk && (!cur || cur.id !== f.sk.id || cur.frame < f.sk.frame)) {
    const id = f.sk.id;
    const old = hooksOf(id);
    f.sk = undefined;
    if (old) callHook(old, 'onEnd', scriptApi(s, i, old, id));
  }
  const sk = cur ? hooksOf(cur.id) : undefined;
  if (cur && sk) {
    if (!f.sk) {
      f.sk = { id: cur.id, frame: cur.frame };
      callHook(sk, 'onStart', scriptApi(s, i, sk, cur.id));
      if (f.move === cur) callHook(sk, 'onFrame', scriptApi(s, i, sk, cur.id));
    } else if (cur.frame !== f.sk.frame) callHook(sk, 'onFrame', scriptApi(s, i, sk, cur.id));
    // 记钩子跑完之后的帧：脚本自己把帧往回拨（蓄力：停在这一帧）不算重新出招
    if (f.sk && f.move === cur) f.sk.frame = cur.frame;
  }
  for (const p of s.builds[i].passives) {
    const ps = hooksOf(p);
    if (ps?.hooks.onTick) callHook(ps, 'onTick', scriptApi(s, i, ps, p));
  }
}

/** 这一步新出的打中 / 被防事件（下标 from 起）：回调出招那一方的招式和被动，以及挨打那一方的被动 */
function scriptEvents(s: GameState, from: number): void {
  const to = s.events.length;
  for (let k = from; k < to; k++) {
    const ev = s.events[k];
    const hit = ev.kind === 'hit';
    if (!hit && ev.kind !== 'block' && ev.kind !== 'justguard') continue;
    const ai = ev.attacker;
    const di = ai === 0 ? 1 : 0;
    const info: HitInfoArg = { damage: ev.damage, combo: ev.combo, x: ev.x, y: ev.y, move: ev.move ?? '', kind: ev.kind };
    const own = ev.move && s.builds[ai].moveData[ev.move] ? hooksOf(ev.move) : undefined;
    // api.move 一直是技能自己的那一招；附属招式打中的看 info.move
    if (own) callHook(own, hit ? 'onHit' : 'onBlock', scriptApi(s, ai, own, own.id), info);
    for (const p of s.builds[ai].passives) {
      const ps = hooksOf(p);
      if (ps && ps !== own) callHook(ps, hit ? 'onHit' : 'onBlock', scriptApi(s, ai, ps, p), info);
    }
    for (const p of s.builds[di].passives) {
      const ps = hooksOf(p);
      if (ps) callHook(ps, hit ? 'onHurt' : 'onGuard', scriptApi(s, di, ps, p), info);
    }
  }
}

/** 脚本放出来的飞行道具：每人场上最多这么多（写错了每帧都放也不至于卡死） */
const SCRIPT_SHOTS = 16;
const FX_KINDS = ['hit', 'block', 'clash', 'parry', 'evade', 'super'] as const;

/** 钩子收到的接口。who 不写：回血、攒能量是自己，扣血、硬直、击飞是对手 */
function scriptApi(s: GameState, i: 0 | 1, sk: ScriptSkill, id: string) {
  const o: 0 | 1 = i === 0 ? 1 : 0;
  const f = s.fighters[i];
  const side = (who: unknown, d: 0 | 1): 0 | 1 => (who === 'self' ? i : who === 'foe' ? o : d);
  const int = (v: unknown): number => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
  /** 附属招式可以只写名字（blast → sk_xxx_blast） */
  const moveId = (name: unknown): string => {
    const n = String(name ?? id);
    return sk.parts.includes(`${sk.id}_${n}`) ? `${sk.id}_${n}` : n;
  };
  let calls = 0;
  return {
    /** 整个对局状态、双方的角色和构成：直接读、直接改都可以（位置 / 速度是子像素，1 像素 = SUB） */
    state: s,
    index: i,
    self: f,
    foe: s.fighters[o],
    build: s.builds[i],
    foeBuild: s.builds[o],
    /** 这一招的数据、已经到第几帧（被动没有） */
    move: (moveOf(s.builds[i], id) as MoveData | undefined) ?? null,
    frame: f.move?.frame ?? 0,
    /** 自己的变量（数字），一回合内一直留着，换回合清空 */
    vars: (f.vars ??= {}),
    SUB,
    /** 两人的水平距离（像素）；对手在面前是正的 */
    dist: (): number => Math.trunc(((s.fighters[o].x - f.x) * f.facing) / SUB),
    /** 离地高度（像素） */
    height: (who?: string): number => Math.trunc(s.fighters[side(who, i)].y / SUB),
    heal(n: number, who?: string): void {
      const t = side(who, i);
      const tf = s.fighters[t];
      if (tf.hp > 0) tf.hp = Math.max(1, Math.min(s.builds[t].maxHp, tf.hp + int(n)));
    },
    /** 直接扣血（不看防御、不算连击修正）；扣到 0 就 KO */
    damage(n: number, who?: string): void {
      const t = side(who, o);
      const tf = s.fighters[t];
      if (s.phase !== 'fight' || tf.hp <= 0) return;
      tf.hp = Math.max(0, tf.hp - Math.max(0, int(n)));
      tf.calm = 0;
      if (tf.hp === 0) {
        tf.move = null;
        enter(tf, 'ko');
        endRound(s, t === 0 ? 1 : 0);
      }
    },
    /** 能量：一格 = 1000。addMeter 可以是负的；useMeter 够就扣掉并返回 true */
    addMeter(n: number, who?: string): void {
      const tf = s.fighters[side(who, i)];
      tf.meter = Math.max(0, Math.min(METER_MAX, tf.meter + int(n)));
    },
    useMeter(n: number): boolean {
      if (f.meter < int(n)) return false;
      f.meter -= int(n);
      return true;
    },
    /** 速度（子像素 / 帧）：vx 朝面朝方向为正，vy 向上为正；不想改的那个传 null */
    setVel(vx: number | null, vy: number | null, who?: string): void {
      const tf = s.fighters[side(who, i)];
      if (vx !== null) tf.vx = int(vx) * f.facing;
      if (vy !== null) tf.vy = int(vy);
    },
    /** 挪位置（像素，朝面朝方向为正），不会出场地 */
    moveBy(dx: number, who?: string): void {
      const t = side(who, i);
      s.fighters[t].x += int(dx) * SUB * f.facing;
      clampX(s.fighters[t], s.builds[t]);
    },
    /** 让对手进受击硬直（地上）；空中的对手不管 */
    stun(frames: number, who?: string): void {
      const tf = s.fighters[side(who, o)];
      if (tf.hp <= 0 || tf.y > 0 || tf.state === 'knockdown' || tf.state === 'thrown') return;
      tf.move = null;
      enter(tf, 'hitstun');
      tf.stun = Math.max(1, int(frames));
    },
    /** 击飞：vy 向上的速度（默认普通击飞），vx 水平速度（往自己面朝的方向推） */
    launch(vy?: number, vx?: number, who?: string): void {
      const t = side(who, o);
      const tf = s.fighters[t];
      if (tf.hp <= 0 || tf.state === 'thrown') return;
      tf.move = null;
      launch(s, t, f.facing, vy === undefined ? CHAR.airHitVy : int(vy), vx === undefined ? CHAR.airHitVx : int(vx));
      if (tf.y <= 0) tf.y = 1;
      enter(tf, 'airHit');
    },
    /**
     * 放一个飞行道具。样子、大小、伤害看 move 那一招的 projectile（不写 = 这一招自己；附属招式写名字），
     * x / y（像素，相对自己）、vx / vy（子像素 / 帧）、life（帧）不写就用那一招里写的。不占「场上只能有一发」的名额
     */
    shoot(opts: { move?: string; x?: number; y?: number; vx?: number; vy?: number; life?: number } = {}): boolean {
      const mid = moveId(opts.move);
      const pr = (moveOf(s.builds[i], mid) as MoveData | undefined)?.projectile;
      if (!pr) throw new Error(`shoot: move ${mid} has no projectile`);
      if (s.projectiles.filter((p) => p.owner === i).length >= SCRIPT_SHOTS) return false;
      const size = s.builds[i].sizePct;
      const vy = opts.vy ?? pr.vy;
      s.projectiles.push({
        owner: i,
        moveId: mid,
        x: f.x + scalePx(int(opts.x ?? pr.x), size) * SUB * f.facing,
        y: Math.max(0, f.y + scalePx(int(opts.y ?? pr.y), size) * SUB),
        vx: int(opts.vx ?? pr.vx) * f.facing,
        ...(vy ? { vy: int(vy) } : {}),
        life: Math.max(1, int(opts.life ?? pr.life)),
      });
      return true;
    },
    /** 马上改出另一招（内置招式 id、自己的招式或附属招式）；不看指令和能量 */
    startMove(name: string): void {
      const mid = moveId(name);
      if (!moveOf(s.builds[i], mid)) throw new Error(`startMove: no move ${mid}`);
      if (f.y > 0) f.move = { id: mid, frame: 0, contact: false, hit: false, armored: false };
      else startMove(f, s.builds[i], mid);
    },
    /** 这一招到此为止，马上能动 */
    endMove(): void {
      f.move = null;
      enter(f, f.y > 0 ? 'air' : 'idle');
    },
    /** 画一个命中特效（纯表现）：hit / block / clash / parry / evade / super；x 相对自己（像素），y 离地 */
    fx(kind = 'hit', x = 0, y = 90, heavy = false): void {
      const k = (FX_KINDS as readonly string[]).includes(kind) ? (kind as (typeof FX_KINDS)[number]) : 'hit';
      s.events.push({ kind: k, attacker: i, x: Math.trunc(f.x / SUB) + int(x) * f.facing, y: Math.trunc(f.y / SUB) + int(y), heavy: !!heavy, combo: 0, damage: 0, move: id });
    },
    /** 0 ~ n-1 的整数。同一个局面、同一次调用永远是同一个数 */
    rand(n: number): number {
      const m = Math.max(1, int(n));
      let x = (Math.imul(s.frame + 1, 0x9e3779b1) ^ Math.imul(i + 1 + 7 * calls++, 0x85ebca6b)) >>> 0;
      x ^= x >>> 15;
      x = Math.imul(x, 0x2c1b3c6d) >>> 0;
      x ^= x >>> 12;
      return (x >>> 0) % m;
    },
  };
}

// ---------------------------------------------------------------- 回滚支持

export function cloneState(s: GameState): GameState {
  return structuredClone(s);
}

/** FNV-1a 哈希，用于校验确定性 / 联机不同步检测 */
export function hashState(s: GameState): string {
  const str = JSON.stringify(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------- 横板过关（src/brawl）

/**
 * 横板过关模式用：把一帧里的几步单独拿出去。那边场上不止两个人，做法是每次拿「自己 + 一个对手」拼一个两人局面，
 * 在上面调这几步（出招、判定、结算都还是这里的同一套规则），再把结果收回去。step() 自己不用这个
 */
export const SIM_PARTS = { newFighter, updateFighter, regenerate, canGrab, startGrab, findHit, applyHit, overlap, center };
export type { HitInfo };
