import { overridesHash } from '../data/builtinOverrides';
import { playerBody } from '../data/bodies';
import { sanitizeRemoteMoves, type CustomMove } from '../data/customMoves';
import { itemsBuild, sanitizeRemoteItems, usedCustomMoves } from '../equipment/registry';
import { cleanColors } from '../render/colors';
import type { EquipItem } from '../equipment/types';
import { cleanCap, mergeCaps, powerScore } from '../logic/power';
import { createGame } from '../logic/sim';
import { cleanPrefs, type SkillPrefs } from '../logic/skills';
import { PROTOCOL_VERSION, type NetMessage } from './protocol';
import { RollbackSession } from './session';
import type { Role, Transport } from './transport';
import { tr } from '../i18n/lang';

// 联机流程：配对 → 双方发送 hello（配装）→ 房主下发 start（双方配装）→ 双方创建相同的初始状态，进入回滚会话。

export interface NetStart {
  session: RollbackSession;
  localPlayer: 0 | 1;
  items: [EquipItem[], EquipItem[]];
  /** 双方各自带来的自定义招式（各自的招式只按各自的配装判定） */
  moves: [CustomMove[], CustomMove[]];
  /** 双方站姿 id：参与技能解锁（构建数据的一部分）。未知 id 不解锁任何站姿技能，显示端回退为默认站姿 */
  stances: [string, string];
  /** 双方的胜利动作 id（纯外观） */
  wins: [string, string];
  /** 双方的体型 id：带属性修正，是构成的一部分（不认识的 id 当标准体型） */
  bodies: [string, string];
  /** 双方的配色（纯外观） */
  colors: [string, string];
  /** 双方的技能取舍（喜好 / 放弃）：构成的一部分 */
  prefs: [SkillPrefs, SkillPrefs];
}

/**
 * 有战力上限时能不能开局：都没超 = null；有人超了 = [房主这边显示的话, 发给对方显示的话]。
 * host / guest = 房主和对方的战力
 */
export function capVerdict(cap: number, host: number, guest: number): [string, string] | null {
  if (!cap || (host <= cap && guest <= cap)) return null;
  const mine = (v: number) => tr(`你的战力 ${v} 超过了房间上限 ${cap}，换一套配装再来`, `Your Power ${v} exceeds the Room cap ${cap}. Switch Loadouts and try again`);
  const theirs = (v: number) => tr(`对方的战力 ${v} 超过了房间上限 ${cap}`, `Opponent's Power ${v} exceeds the Room cap ${cap}`);
  if (host > cap && guest > cap)
    return [
      tr(`双方战力（${host} / ${guest}）都超过了房间上限 ${cap}`, `Both Powers (${host} / ${guest}) exceed the Room cap ${cap}`),
      tr(`双方战力（${guest} / ${host}）都超过了房间上限 ${cap}`, `Both Powers (${guest} / ${host}) exceed the Room cap ${cap}`),
    ];
  return host > cap ? [mine(host), theirs(host)] : [theirs(guest), mine(guest)];
}

const cleanStance = (s: unknown): string => (typeof s === 'string' ? s.slice(0, 24) : '');
/** 一键技能配置：最多 4 个短字符串（不合法的招式 id 在算构建时自然被忽略） */
export const cleanQuick = (q: unknown): string[] =>
  Array.isArray(q) ? q.slice(0, 4).map((x) => (typeof x === 'string' ? x.slice(0, 40) : '')) : [];

export interface NetplayEvents {
  onStatus(text: string): void;
  onStart(info: NetStart): void;
  onEnd(reason: string): void;
}

export class Netplay {
  session: RollbackSession | null = null;
  role: Role | null = null;
  private ended = false;
  private localMoves: CustomMove[];

  constructor(
    private transport: Transport,
    private localItems: EquipItem[],
    private inputDelay: number,
    private ev: NetplayEvents,
    private localStance = '',
    private localQuick: string[] = [],
    private localWin = '',
    private localBody = '',
    private localColors = '',
    /** 这一边想要的战力上限（0 = 不限）。两边设的不一样时取更严的那个 */
    private localCap = 0,
    /** 这一边的技能取舍（喜好 / 放弃） */
    private localPrefs: SkillPrefs = {},
  ) {
    this.localMoves = usedCustomMoves(localItems);
    transport.onPeer = (role) => {
      this.role = role;
      ev.onStatus(tr(`已配对（你是 ${role === 'host' ? 'P1' : 'P2'}），交换配装中…`, `Paired (you are ${role === 'host' ? 'P1' : 'P2'}), exchanging Loadouts…`));
      transport.send({ t: 'hello', v: PROTOCOL_VERSION, items: localItems, moves: this.localMoves, stance: localStance, quick: localQuick, win: localWin, body: localBody, colors: localColors, cap: cleanCap(localCap), ov: overridesHash(), prefs: cleanPrefs(localPrefs) });
    };
    transport.onMessage = (m) => this.handle(m);
    transport.onClose = (reason) => this.end(reason);
    ev.onStatus(tr('等待对手加入…', 'Waiting for opponent…'));
  }

  close(): void {
    this.transport.send({ t: 'bye' });
    this.transport.close();
    this.end(tr('已断开', 'Disconnected'));
  }

  private handle(m: NetMessage): void {
    if (this.ended) return;
    if (m.t === 'bye') return this.end(typeof m.why === 'string' && m.why ? m.why.slice(0, 80) : tr('对方已离开', 'Opponent left'));
    if (this.session) return this.session.receive(m);

    if (m.t === 'hello') {
      if (m.v !== PROTOCOL_VERSION) {
        this.transport.send({ t: 'bye' });
        return this.end(tr(`版本不一致（对方 ${m.v}，本机 ${PROTOCOL_VERSION}），请双方刷新到同一版本`, `Version mismatch (theirs ${m.v}, yours ${PROTOCOL_VERSION}). Both players: reload to the same version`));
      }
      // 内置招式 / 技能的全服修改：两边拿到的必须是同一份，否则算出来的对局会不一样
      if ((typeof m.ov === 'string' ? m.ov : '') !== overridesHash()) {
        const why = tr('内置招式数据不一致（管理员刚改过），请双方刷新页面', 'Built-in move data differs (an admin just changed it). Both players should reload the page.');
        this.transport.send({ t: 'bye', why });
        return this.end(why);
      }
      if (this.role !== 'host') return;
      // 房主：双方配装都过一遍清洗，再发给对方，保证两边算构建用的是同一份数据
      const items: [EquipItem[], EquipItem[]] = [sanitizeRemoteItems(this.localItems), sanitizeRemoteItems(m.items)];
      const moves: [CustomMove[], CustomMove[]] = [sanitizeRemoteMoves(this.localMoves), sanitizeRemoteMoves(m.moves)];
      const stances: [string, string] = [cleanStance(this.localStance), cleanStance(m.stance)];
      const quick: [string[], string[]] = [cleanQuick(this.localQuick), cleanQuick(m.quick)];
      const wins: [string, string] = [cleanStance(this.localWin), cleanStance(m.win)];
      const bodies: [string, string] = [playerBody(cleanStance(this.localBody)), playerBody(cleanStance(m.body))];
      const colors: [string, string] = [cleanColors(this.localColors), cleanColors(m.colors)];
      const prefs: [SkillPrefs, SkillPrefs] = [cleanPrefs(this.localPrefs), cleanPrefs(m.prefs)];
      // 战力上限：两边各自设的合起来（取更严的），谁超了都开不了局
      const cap = mergeCaps(this.localCap, cleanCap(m.cap));
      if (cap) {
        const power = [0, 1].map((i) => powerScore(itemsBuild(items[i], moves[i], quick[i], stances[i], bodies[i], prefs[i])));
        const over = capVerdict(cap, power[0], power[1]);
        if (over) {
          this.transport.send({ t: 'bye', why: over[1] });
          return this.end(over[0]);
        }
      }
      this.transport.send({ t: 'start', items, moves, stances, quick, wins, bodies, colors, prefs });
      this.begin(items, moves, stances, 0, quick, wins, bodies, colors, prefs);
    } else if (m.t === 'start' && this.role === 'guest') {
      const items: [EquipItem[], EquipItem[]] = [sanitizeRemoteItems(m.items[0]), sanitizeRemoteItems(m.items[1])];
      const moves: [CustomMove[], CustomMove[]] = [sanitizeRemoteMoves(m.moves?.[0]), sanitizeRemoteMoves(m.moves?.[1])];
      this.begin(items, moves, [cleanStance(m.stances?.[0]), cleanStance(m.stances?.[1])], 1, [cleanQuick(m.quick?.[0]), cleanQuick(m.quick?.[1])], [cleanStance(m.wins?.[0]), cleanStance(m.wins?.[1])], [playerBody(cleanStance(m.bodies?.[0])), playerBody(cleanStance(m.bodies?.[1]))], [cleanColors(m.colors?.[0]), cleanColors(m.colors?.[1])], [cleanPrefs(m.prefs?.[0]), cleanPrefs(m.prefs?.[1])]);
    }
  }

  private begin(
    items: [EquipItem[], EquipItem[]],
    moves: [CustomMove[], CustomMove[]],
    stances: [string, string],
    localPlayer: 0 | 1,
    quick: [string[], string[]] = [[], []],
    wins: [string, string] = ['', ''],
    bodies: [string, string] = ['', ''],
    colors: [string, string] = ['', ''],
    prefs: [SkillPrefs, SkillPrefs] = [{}, {}],
  ): void {
    const state = createGame([
      itemsBuild(items[0], moves[0], quick[0], stances[0], bodies[0], prefs[0]),
      itemsBuild(items[1], moves[1], quick[1], stances[1], bodies[1], prefs[1]),
    ]);
    this.session = new RollbackSession(state, {
      localPlayer,
      inputDelay: this.inputDelay,
      send: (m) => this.transport.send(m),
    });
    this.ev.onStatus(tr('对战中', 'In match'));
    this.ev.onStart({ session: this.session, localPlayer, items, moves, stances, wins, bodies, colors, prefs });
  }

  private end(reason: string): void {
    if (this.ended) return;
    this.ended = true;
    this.ev.onEnd(reason);
  }
}
