import { SOUND_CUES, SOUND_PRESETS, isSoundId, type SoundCue } from '../audio/presets';
import type { Resolved } from '../audio/resolve';
import type { Synth } from '../audio/synth';
import { tr } from '../i18n/lang';

// 编辑器里的「声音」选择：每个时机一行 —— 下拉（自动 / 指定某个音效）+ 试听 + 自动时实际会用哪个、来自哪里。

export interface SoundPickerOptions {
  root: HTMLElement;
  cues: readonly SoundCue[];
  get(): Partial<Record<SoundCue, string>> | undefined;
  set(v: Partial<Record<SoundCue, string>> | undefined): void;
  /** 不指定时会用哪个声音（以及原因） */
  auto(cue: SoundCue): Resolved;
  synth: Synth;
}

export function renderSoundPicker(o: SoundPickerOptions): void {
  const cur = o.get() ?? {};
  const name = (id: string | null) => (id && isSoundId(id) ? SOUND_PRESETS[id] : tr('无', 'None'));
  o.root.innerHTML = o.cues
    .map((cue) => {
      const label = SOUND_CUES.find((c) => c.id === cue)!.name;
      const a = o.auto(cue);
      const opts = Object.entries(SOUND_PRESETS)
        .map(([id, n]) => `<option value="${id}" ${cur[cue] === id ? 'selected' : ''}>${n}</option>`)
        .join('');
      return `<div class="snd-row">
        <span>${label}</span>
        <select data-cue="${cue}"><option value="">${tr(`自动：${name(a.id)}`, `Auto: ${name(a.id)}`)}</option>${opts}</select>
        <button data-play="${cue}" title="${tr('试听', 'Preview')}">▶</button>
        <span class="hint">${cur[cue] ? tr('已指定', 'Set manually') : esc(a.source)}</span>
      </div>`;
    })
    .join('');
  o.root.querySelectorAll<HTMLSelectElement>('select[data-cue]').forEach((sel) =>
    sel.addEventListener('change', () => {
      const next = { ...(o.get() ?? {}) };
      const cue = sel.dataset.cue as SoundCue;
      if (sel.value) next[cue] = sel.value;
      else delete next[cue];
      o.set(Object.keys(next).length ? next : undefined);
      renderSoundPicker(o);
      play(o, cue);
    }),
  );
  o.root.querySelectorAll<HTMLButtonElement>('button[data-play]').forEach((btn) =>
    btn.addEventListener('click', () => play(o, btn.dataset.play as SoundCue)),
  );
}

function play(o: SoundPickerOptions, cue: SoundCue): void {
  o.synth.unlock();
  const chosen = o.get()?.[cue];
  const id = isSoundId(chosen) ? chosen : o.auto(cue).id;
  // 刚创建的 AudioContext 要等一下才进入 running
  if (id) setTimeout(() => o.synth.play(id, { heavy: true }), o.synth.ready ? 0 : 60);
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
