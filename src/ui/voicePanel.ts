import { OWN_RANGE, RATE, cloneJob, cloneShout, extractClips, type ClipIssue, type OwnVoice } from '../audio/clone';
import { deleteOwnVoice, loadOwnVoice, saveOwnVoice } from '../audio/cloneStore';
import type { ShoutId, Voice } from '../audio/voice';
import { tr } from '../i18n/lang';

// 「自定义角色」面板里的「声音」：录一段（或上传）→ 剪出三声 → 试听、调整 → 对局里用自己的声音喊。
// 全在浏览器里做：录音不上传，用完就丢，只存剪出来的三声（audio/cloneStore.ts）。

const MAX_SEC = 20;
const REC_SEC = 12;
const MAX_FILE = 20e6;

const ISSUES: Record<ClipIssue, string> = {
  silent: tr('几乎没有声音，检查一下麦克风，或者换一段录音', 'Almost silent. Check your mic or try another recording'),
  none: tr('没找到人声，试着大声喊「啊——」', 'No voice found. Try shouting a loud “Aaah”'),
  noisy: tr('背景声比较大，会有杂音', 'There is a lot of background noise'),
  clipped: tr('录音爆音了，离麦克风远一点', 'The recording clipped. Move back from the mic'),
  muddy: tr('声音不够干净，可能有音乐、回声或别人说话', 'Not very clean: maybe music, echo or other voices'),
  short: tr('「啊——」不够长，KO 的长喊声会比较假', 'The “Aaah” is short, so the long KO cry may sound fake'),
};

const TRY: readonly { ids: readonly ShoutId[]; name: string }[] = [
  { ids: ['ha', 'ya', 'hei', 'ora'], name: tr('出招', 'Attack') },
  { ids: ['e', 'a', 'wu', 'gua'], name: tr('挨打', 'Hurt') },
  { ids: ['ko1', 'ko2', 'ko3'], name: 'KO' },
];

/** 浏览器能解的任何音频 → 单声道 44100 Hz，只取前 20 秒 */
async function decode(data: ArrayBuffer): Promise<Float32Array> {
  const b = await new OfflineAudioContext(1, RATE, RATE).decodeAudioData(data);
  const d = new Float32Array(Math.min(b.length, MAX_SEC * RATE));
  for (let c = 0; c < b.numberOfChannels; c++) {
    const s = b.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] += s[i] / b.numberOfChannels;
  }
  return d;
}

/** character：角色现在的音色，试听时按这个身形和装备变 */
export function mountVoicePanel(root: HTMLElement, character: () => Voice): { stop(): void } {
  let saved: OwnVoice | null = null;
  /** 刚录好、还没点「用这个声音」的 */
  let draft: OwnVoice | null = null;
  let agreed = false;
  let status = '';
  let bad = false;
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let timer = 0;
  let ctx: AudioContext | null = null;
  let playing: AudioBufferSourceNode | null = null;
  let turn = 0;
  /** 每次开始新的录音 / 上传 / 删除都加一：处理到一半又换了的，旧的结果不要 */
  let job = 0;

  const say = (text: string, warn = false): void => {
    status = text;
    bad = warn;
    const el = root.querySelector<HTMLElement>('[data-voice-status]');
    if (el) {
      el.textContent = text;
      el.className = warn ? 'lk-warn' : 'lk-tip';
      el.hidden = !text;
    }
  };

  function play(own: OwnVoice, id: ShoutId): void {
    ctx ??= new AudioContext();
    void ctx.resume();
    try {
      playing?.stop();
    } catch {
      /* 已经停了 */
    }
    const pcm = cloneShout(cloneJob(own, character()), id);
    const b = ctx.createBuffer(1, pcm.length, RATE);
    b.copyToChannel(pcm, 0);
    playing = ctx.createBufferSource();
    playing.buffer = b;
    playing.connect(ctx.destination);
    playing.start();
  }

  async function take(get: () => Promise<ArrayBuffer>, fail: string): Promise<void> {
    const mine = ++job;
    say(tr('正在处理…', 'Processing…'));
    let pcm: Float32Array;
    try {
      pcm = await decode(await get());
    } catch {
      if (mine === job) say(fail, true);
      return;
    }
    if (mine !== job) return;
    const r = extractClips(pcm);
    const notes = r.issues.map((i) => ISSUES[i]).join(tr('；', '; '));
    if (!r.clips) return say(notes, true);
    draft = { rev: newRev(), on: true, pitch: 1, size: 1, rough: 0, clips: r.clips };
    status = notes ? tr(`找到 ${r.count} 声。${notes}`, `Found ${r.count} shouts. ${notes}`) : tr(`找到 ${r.count} 声，录音质量不错。先试听，满意就点「用这个声音」。`, `Found ${r.count} shouts, good quality. Listen, then press “Use this voice”.`);
    bad = !!notes;
    render();
  }

  async function record(): Promise<void> {
    if (recorder) return recorder.stop();
    const mine = ++job;
    try {
      // 降噪、自动增益会把大喊压扁，全关掉
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      return say(
        (e as Error).name === 'NotAllowedError'
          ? tr('没有麦克风权限：在浏览器地址栏里允许后再试，或者上传一段音频', 'Microphone blocked: allow it in the address bar, or upload a recording')
          : tr('这里用不了麦克风，可以上传一段音频', 'No microphone available here. Upload a recording instead'),
        true,
      );
    }
    // 等授权的时候面板关了
    if (mine !== job) return release();
    const parts: Blob[] = [];
    const r = new MediaRecorder(stream);
    recorder = r;
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = () => {
      release();
      render();
      if (mine === job) void take(() => new Blob(parts).arrayBuffer(), tr('没录好，再试一次', 'Recording failed, try again'));
    };
    const t0 = Date.now();
    r.start();
    render();
    const tick = (): void => {
      const s = (Date.now() - t0) / 1000;
      say(tr(`正在录音 ${Math.floor(s)} 秒：啊——　哈！　呃！`, `Recording ${Math.floor(s)}s: Aaah…  Ha!  Uh!`));
      if (s >= REC_SEC && r.state === 'recording') r.stop();
    };
    tick();
    timer = window.setInterval(tick, 250);
  }

  function release(): void {
    window.clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    recorder = null;
  }

  async function store(v: OwnVoice): Promise<boolean> {
    try {
      await saveOwnVoice(v);
      return true;
    } catch {
      say(tr('浏览器不让存（隐私窗口，或者空间满了），这个声音没有保存', 'The browser refused to store it (private window or storage full), so it was not saved'), true);
      return false;
    }
  }

  function render(): void {
    const cur = draft ?? saved;
    const slider = (k: 'pitch' | 'size' | 'rough', name: string): string =>
      `<div class="lk-row"><span>${name}</span><input type="range" data-voice-set="${k}" min="${OWN_RANGE[k][0]}" max="${OWN_RANGE[k][1]}" step="0.01" value="${cur![k]}" aria-label="${name}"><output>${percent(cur![k])}</output></div>`;
    root.innerHTML = `
      <h3>${tr('声音', 'Voice')}<small>${draft ? tr('还没保存', 'Not saved yet') : saved ? (saved.on ? tr('自己的声音', 'Your own') : tr('合成的（自己的已关）', 'Synthesized (yours is off)')) : tr('合成的', 'Synthesized')}</small>${saved && !draft ? `<button data-voice-delete>${tr('删除我的声音', 'Delete my voice')}</button>` : ''}</h3>
      <p class="lk-tip">${tr(
        '录下自己的喊声，对局里你的角色就用你的声音喊；换身形、穿重甲会跟着变低沉。录音不上传，只在这台电脑的浏览器里存剪出来的三小声；联机时对手听到的还是合成的声音。',
        'Record yourself and your fighter shouts in your voice, deeper with a bigger body or heavy armor. Nothing is uploaded: only three short clips are kept in this browser, and online opponents still hear the synthesized voice.',
      )}</p>
      ${
        cur
          ? `${saved && !draft ? `<div class="lk-row"><label><input type="checkbox" data-voice-on${saved.on ? ' checked' : ''}> ${tr('对局里用我的声音', 'Use my voice in fights')}</label></div>` : ''}
      <div class="lk-row"><span>${tr('试听', 'Listen')}</span><div class="lk-chips">${TRY.map((t, i) => `<button data-voice-try="${i}">${t.name}</button>`).join('')}</div></div>
      ${slider('pitch', tr('音高', 'Pitch'))}${slider('size', tr('粗细', 'Thinness'))}${slider('rough', tr('沙哑', 'Rough'))}
      ${draft ? `<div class="lk-row"><div class="lk-chips"><button class="on" data-voice-save>${tr('用这个声音', 'Use this voice')}</button><button data-voice-drop>${tr('不要了', 'Discard')}</button></div></div>` : ''}`
          : ''
      }
      <p class="lk-tip">${tr('在安静的地方大声喊三次，中间停一下：「啊——」（拖长一秒）、「哈！」、「呃！」', 'Somewhere quiet, shout three times with a pause between: “Aaah” (hold it a second), “Ha!”, “Uh!”')}</p>
      <div class="lk-row"><label><input type="checkbox" data-voice-agree${agreed ? ' checked' : ''}> ${tr('这是我本人的声音，或已获得对方授权', 'This is my own voice, or I have permission to use it')}</label></div>
      <div class="lk-row"><div class="lk-chips"><button data-voice-rec class="${recorder ? 'on' : ''}"${agreed ? '' : ' disabled'}>${recorder ? tr('停止', 'Stop') : cur ? tr('重新录音', 'Record again') : tr('开始录音', 'Record')}</button><button data-voice-upload${agreed && !recorder ? '' : ' disabled'}>${tr('上传音频', 'Upload audio')}</button></div><input type="file" data-voice-file accept="audio/*,video/webm,video/mp4" hidden></div>
      <p data-voice-status aria-live="polite" class="${bad ? 'lk-warn' : 'lk-tip'}"${status ? '' : ' hidden'}></p>`;
    root.querySelector('[data-voice-status]')!.textContent = status;

    const on = (sel: string, type: string, fn: (el: HTMLInputElement) => void): void =>
      root.querySelectorAll<HTMLInputElement>(sel).forEach((el) => el.addEventListener(type, () => fn(el)));
    on('[data-voice-agree]', 'change', (el) => {
      agreed = el.checked;
      render();
      root.querySelector<HTMLElement>('[data-voice-agree]')!.focus();
    });
    on('[data-voice-rec]', 'click', () => void record());
    const file = root.querySelector<HTMLInputElement>('[data-voice-file]')!;
    on('[data-voice-upload]', 'click', () => file.click());
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f || !agreed) return;
      if (f.size > MAX_FILE) return say(tr('文件太大了，换 20 MB 以内的', 'File too large, use one under 20 MB'), true);
      void take(() => f.arrayBuffer(), tr('读不了这个文件，换成 mp3、wav 或 m4a 试试', 'Can’t read this file. Try mp3, wav or m4a'));
    });
    on('[data-voice-try]', 'click', (el) => {
      const { ids } = TRY[Number(el.dataset.voiceTry)];
      if (cur) play(cur, ids[turn++ % ids.length]);
    });
    on('[data-voice-set]', 'input', (el) => {
      if (!cur) return;
      cur[el.dataset.voiceSet as 'pitch' | 'size' | 'rough'] = Number(el.value);
      el.nextElementSibling!.textContent = percent(Number(el.value));
    });
    on('[data-voice-set]', 'change', () => {
      if (!cur) return;
      play(cur, 'ha');
      if (cur === saved) {
        saved = { ...cur, rev: newRev() };
        void store(saved);
        render();
      }
    });
    on('[data-voice-on]', 'change', (el) => {
      if (!saved) return;
      saved = { ...saved, on: el.checked };
      void store(saved);
      render();
    });
    on('[data-voice-save]', 'click', async () => {
      const v = draft;
      if (!v || !(await store(v)) || draft !== v) return;
      saved = v;
      draft = null;
      say(tr('存好了，开一局就能听到。', 'Saved. Start a fight to hear it.'));
      render();
    });
    on('[data-voice-drop]', 'click', () => {
      draft = null;
      status = '';
      render();
    });
    on('[data-voice-delete]', 'click', async () => {
      if (!window.confirm(tr('删除存在这台电脑上的声音？删了找不回来，角色会换回合成的声音。', 'Delete your voice from this browser? This can’t be undone; your fighter goes back to the synthesized voice.'))) return;
      try {
        await deleteOwnVoice();
      } catch {
        return say(tr('没删掉，再试一次', 'Could not delete it, try again'), true);
      }
      job++;
      saved = null;
      status = tr('已删除', 'Deleted');
      bad = false;
      render();
    });
  }

  render();
  void loadOwnVoice().then((v) => {
    saved = v;
    render();
  });
  return {
    /** 面板关了：停掉麦克风和正在放的声音 */
    stop() {
      job++;
      if (recorder?.state === 'recording') recorder.stop();
      try {
        playing?.stop();
      } catch {
        /* 已经停了 */
      }
      if (status) {
        status = '';
        render();
      }
    },
  };
}

const newRev = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const percent = (v: number): string => `${Math.round(v * 100)}%`;
