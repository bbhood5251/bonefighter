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

export class InputDevices {
  private keys: [number, number] = [0, 0];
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

  read(): [number, number] {
    const p1 = this.keys[0] | readPad(0) | this.extraP1();
    let p2 = this.keys[1] | readPad(1);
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

/** 标准手柄：十字键/左摇杆移动，X=轻拳 Y=重拳 A=轻脚 B=重脚，RB=技能键 */
function readPad(index: number): number {
  const pad = navigator.getGamepads?.()[index];
  if (!pad) return 0;
  const btn = (i: number) => pad.buttons[i]?.pressed ?? false;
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
  if (btn(5)) bits |= IN.SP;
  return bits;
}
