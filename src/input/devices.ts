import { IN } from '../logic/input';
import { tr } from '../i18n/lang';

// 设备层：键盘/手柄 → 每帧输入位掩码。逻辑层只认位掩码，不知道设备存在。

const KEYMAP: Record<string, [0 | 1, number]> = {
  KeyW: [0, IN.UP],
  KeyS: [0, IN.DOWN],
  KeyA: [0, IN.LEFT],
  KeyD: [0, IN.RIGHT],
  KeyU: [0, IN.LP],
  KeyI: [0, IN.HP],
  KeyJ: [0, IN.LK],
  KeyK: [0, IN.HK],
  // 投技快捷键 = 轻拳 + 轻脚同时按
  KeyL: [0, IN.LP | IN.LK],
  // 技能键：方向 + 技能键 = 一键技能
  KeyO: [0, IN.SP],
  ArrowUp: [1, IN.UP],
  ArrowDown: [1, IN.DOWN],
  ArrowLeft: [1, IN.LEFT],
  ArrowRight: [1, IN.RIGHT],
  Numpad4: [1, IN.LP],
  Numpad5: [1, IN.HP],
  Numpad1: [1, IN.LK],
  Numpad2: [1, IN.HK],
  Numpad3: [1, IN.LP | IN.LK],
  Numpad6: [1, IN.SP],
};

/** cpu：P2 由电脑控制器操作（按键由 main 里的控制器给出，这里输出 0） */
export type DummyMode = 'human' | 'cpu' | 'stand' | 'crouch' | 'jump' | 'block';

export const DUMMY_MODES: readonly DummyMode[] = ['human', 'cpu', 'stand', 'crouch', 'jump', 'block'];

export const DUMMY_LABELS: Record<DummyMode, string> = {
  human: tr('玩家', 'Player'),
  cpu: tr('电脑', 'CPU'),
  stand: tr('木桩·站立', 'Dummy·Stand'),
  crouch: tr('木桩·下蹲', 'Dummy·Crouch'),
  jump: tr('木桩·连跳', 'Dummy·Jump'),
  block: tr('木桩·自动防御', 'Dummy·Auto Block'),
};

/**
 * 左右同时按着时只留后按下的那个（键盘上换方向常常是新方向先按下、旧方向后松开）。
 * 不这样的话逻辑层两个都收到，一律当成「前」：跑着按后没反应，要等松开前才认。
 * last = 左 / 右里最后按下的那一位（0 = 不知道，这时两个都去掉）
 */
export function cleanSides(bits: number, last: number): number {
  const both = IN.LEFT | IN.RIGHT;
  if ((bits & both) !== both) return bits;
  return (bits & ~both) | (last & both);
}

export class InputDevices {
  private keys: [number, number] = [0, 0];
  /** 每位玩家键盘上左 / 右里最后按下的那一个 */
  private lastSide: [number, number] = [0, 0];
  dummy: DummyMode = 'human';
  onHotkey: (code: string) => void = () => {};
  /** 额外的 P1 输入源（触屏键） */
  extraP1: () => number = () => 0;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat || isFormField(e.target)) return;
      const m = KEYMAP[e.code];
      if (m) {
        this.keys[m[0]] |= m[1];
        if (m[1] === IN.LEFT || m[1] === IN.RIGHT) this.lastSide[m[0]] = m[1];
        e.preventDefault();
      } else if (/^Digit[0-9]$/.test(e.code) || e.code === 'Escape') {
        this.onHotkey(e.code);
      }
    });
    window.addEventListener('keyup', (e) => {
      const m = KEYMAP[e.code];
      if (m) this.keys[m[0]] &= ~m[1];
    });
    window.addEventListener('blur', () => {
      this.keys = [0, 0];
    });
  }

  /** 两组键位 / 手柄现在按着的键，不管 P2 是不是木桩、电脑（观战者技能用：观战时两边都是电脑，键盘用来指挥） */
  readRaw(): [number, number] {
    return [cleanSides(this.keys[0], this.lastSide[0]) | readPad(0) | this.extraP1(), cleanSides(this.keys[1], this.lastSide[1]) | readPad(1)];
  }

  read(): [number, number] {
    let [p1, p2] = this.readRaw();
    switch (this.dummy) {
      case 'cpu':
      case 'stand':
      case 'block':
        p2 = 0;
        break;
      case 'crouch':
        p2 = IN.DOWN;
        break;
      case 'jump':
        p2 = IN.UP;
        break;
    }
    return [p1, p2];
  }

  cycleDummy(): void {
    this.dummy = DUMMY_MODES[(DUMMY_MODES.indexOf(this.dummy) + 1) % DUMMY_MODES.length];
  }
}

/** 在下拉框/输入框里打字时不当作游戏输入 */
function isFormField(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);
}

/**
 * 标准手柄：十字键/左摇杆移动，X=轻拳 Y=重拳 A=轻脚 B=重脚，RB / RT=技能键，LB / LT=投（轻拳 + 轻脚）。
 * 肩键和扳机都认：手机上接的手柄有的只有一排肩键，有的把肩键报在扳机的位置上。
 * index = 第几个接着的手柄（跳过空槽：手机上第一个手柄不一定在 0 号槽）
 */
function readPad(index: number): number {
  const pad = Array.from(navigator.getGamepads?.() ?? []).filter((p) => p && p.connected)[index];
  if (!pad) return 0;
  // 扳机在有的手柄上是模拟量，pressed 不一定置位，按下一半以上就算
  const btn = (i: number) => (pad.buttons[i]?.pressed ?? false) || (pad.buttons[i]?.value ?? 0) > 0.5;
  const ax = pad.axes[0] ?? 0;
  const ay = pad.axes[1] ?? 0;
  let bits = 0;
  if (btn(12) || ay < -0.5) bits |= IN.UP;
  if (btn(13) || ay > 0.5) bits |= IN.DOWN;
  if (btn(14) || ax < -0.5) bits |= IN.LEFT;
  if (btn(15) || ax > 0.5) bits |= IN.RIGHT;
  if (btn(2)) bits |= IN.LP;
  if (btn(3)) bits |= IN.HP;
  if (btn(0)) bits |= IN.LK;
  if (btn(1)) bits |= IN.HK;
  if (btn(5) || btn(7)) bits |= IN.SP;
  if (btn(4) || btn(6)) bits |= IN.LP | IN.LK;
  return bits;
}
