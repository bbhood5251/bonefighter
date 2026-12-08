import { ApiError, api } from './api';
import { getSession, keyFor, setSession } from './session';
import {
  KIND_NAMES,
  type ShareKind,
  type ShareMeta,
  type SharePayload,
  createShare,
  deleteShare,
  describeShare,
  fetchShare,
  importShare,
  myShares,
  shareUrl,
} from './share';
import { type SyncStatus, applyData, collect, flush, forgetLocal, hasData, onSyncStatus, pull, syncStatus } from './sync';
import { tr } from '../i18n/lang';

// 账户相关的弹窗（登录/注册、分享、导入、我的分享）和主菜单上的账户条。
// 各页面样式不同，这里自带一份样式。

const CSS = `
.acc-veil { position: fixed; inset: 0; z-index: 1000; background: rgba(6, 7, 12, 0.72); display: flex; align-items: center; justify-content: center; padding: 16px; }
.acc-box { width: min(420px, 100%); max-height: calc(100svh - 32px); overflow: auto; box-sizing: border-box; background: #14151e; color: #d8d8e0;
  border: 1px solid #3a3d4a; border-radius: 12px; padding: 18px 20px; font: 14px/1.6 "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  box-shadow: 0 0 0 1px rgba(255, 60, 170, 0.15), 0 20px 60px rgba(0, 0, 0, 0.6); }
.acc-box h2 { margin: 0 0 10px; font-size: 19px; color: #ffd166; }
.acc-box p { margin: 6px 0; color: #9aa0b4; font-size: 13px; }
.acc-box label { display: block; margin: 10px 0 0; font-size: 13px; color: #9aa0b4; }
.acc-box input { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 8px 10px; font: inherit; font-size: 16px;
  color: #fff; background: #1c1e28; border: 1px solid #3a3d4a; border-radius: 6px; }
.acc-box input:focus { outline: none; border-color: #ff3caa; }
.acc-row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; margin-top: 16px; }
.acc-box button { font: inherit; color: #e8e8f0; background: #2a2d3a; border: 1px solid #454a5c; border-radius: 6px; padding: 7px 14px; cursor: pointer; }
.acc-box button:hover { background: #343848; }
.acc-box button.pri { background: #c8532e; border-color: #e0703f; color: #fff; }
.acc-box button:disabled { opacity: 0.5; cursor: default; }
.acc-tabs { display: flex; gap: 6px; margin-bottom: 4px; }
.acc-tabs button.on { background: #3a2a46; border-color: #ff3caa; color: #fff; }
.acc-err { color: #ff8a8a !important; min-height: 1.6em; }
.acc-ok { color: #7ee2a0 !important; }
.acc-code { font: bold 34px/1.2 Consolas, monospace; letter-spacing: 6px; color: #1fe4ff; text-align: center; margin: 8px 0 4px;
  text-shadow: 0 0 12px rgba(31, 228, 255, 0.5); user-select: all; }
.acc-link { font-size: 12px !important; word-break: break-all; text-align: center; }
.acc-list { display: grid; gap: 6px; margin-top: 8px; }
.acc-item { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; align-items: center; padding: 6px 10px; background: #1c1e28; border-radius: 6px; }
.acc-item b { color: #fff; font-weight: normal; }
.acc-item small { color: #8b8fa3; grid-column: 1; }
.acc-item code { color: #1fe4ff; font-family: Consolas, monospace; }
.acc-item .acc-acts { grid-row: 1 / span 2; grid-column: 2; display: flex; gap: 4px; }
.acc-item .acc-acts button { padding: 3px 8px; font-size: 12px; }
.acc-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13px; }
.acc-bar b { color: #fff; }
.acc-bar button { font: inherit; font-size: 13px; color: #e8e8f0; background: rgba(42, 45, 58, 0.9); border: 1px solid #454a5c; border-radius: 14px; padding: 3px 12px; cursor: pointer; }
.acc-bar button:hover { border-color: #ff3caa; }
.acc-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
`;

let styled = false;
function style(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.append(s);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Dialog {
  box: HTMLElement;
  close(): void;
  $<T extends HTMLElement = HTMLElement>(sel: string): T;
}

function dialog(html: string, onClose?: () => void): Dialog {
  style();
  const veil = document.createElement('div');
  veil.className = 'acc-veil';
  const box = document.createElement('div');
  box.className = 'acc-box';
  box.innerHTML = html;
  veil.append(box);
  document.body.append(veil);
  const close = () => {
    veil.remove();
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
  };
  // Esc 关闭；挡住按键，免得游戏页把它当成暂停或出招
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey, true);
  veil.addEventListener('mousedown', (e) => e.target === veil && close());
  box.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  return { box, close, $: (sel) => box.querySelector(sel)! };
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function copy(text: string, input?: HTMLInputElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 局域网 http 地址下没有剪贴板接口：选中后用老办法
    if (!input) return false;
    input.select();
    return document.execCommand('copy');
  }
}

// ---------------------------------------------------------------- 登录 / 注册

/** 登录或注册；成功后整页刷新（存档换成这个账户的） */
export function openLoginDialog(mode: 'login' | 'register' = 'login'): void {
  const d = dialog(`
    <h2>${tr('账户', 'Account')}</h2>
    <div class="acc-tabs"><button data-tab="login">${tr('登录', 'Log in')}</button><button data-tab="register">${tr('注册', 'Sign up')}</button></div>
    <p data-hint></p>
    <form>
      <label>${tr('用户名', 'Username')}<input name="name" autocomplete="username" maxlength="16" required></label>
      <label>${tr('密码', 'Password')}<input name="password" type="password" minlength="6" maxlength="64" required></label>
      <p class="acc-err" data-err></p>
      <div class="acc-row"><button type="button" data-close>${tr('取消', 'Cancel')}</button><button class="pri" data-submit></button></div>
    </form>`);
  const form = d.$<HTMLFormElement>('form');
  const setMode = (m: typeof mode) => {
    mode = m;
    d.box.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === m));
    d.$('[data-submit]').textContent = m === 'login' ? tr('登录', 'Log in') : tr('注册', 'Sign up');
    d.$<HTMLInputElement>('input[name=password]').autocomplete = m === 'login' ? 'current-password' : 'new-password';
    d.$('[data-hint]').textContent =
      m === 'login'
        ? tr('登录后，你的自定义装备、招式和配装会存到账户里，换设备也能用。', 'Once you log in, your custom gear, moves and loadouts are saved to your account and follow you to any device.')
        : tr(
            `用户名 2–16 个字，密码至少 6 位。${hasData(collect(null)) ? '这台设备上现有的自定义装备和招式会存进新账户。' : ''}`,
            `Username: 2–16 characters. Password: at least 6.${hasData(collect(null)) ? ' The custom gear and moves on this device will be saved to your new account.' : ''}`,
          );
  };
  d.box.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.tab as typeof mode)));
  setMode(mode);
  d.$<HTMLInputElement>('input[name=name]').focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = d.$<HTMLButtonElement>('[data-submit]');
    const err = d.$('[data-err]');
    btn.disabled = true;
    err.textContent = '';
    const fd = new FormData(form);
    try {
      const r = await api<{ token: string; name: string; admin?: boolean }>('POST', `/api/${mode}`, {
        name: String(fd.get('name') ?? ''),
        password: String(fd.get('password') ?? ''),
      });
      setSession(r);
      await afterLogin(r.name);
      location.reload();
    } catch (ex) {
      err.textContent = errText(ex);
      btn.disabled = false;
    }
  });
}

/** 登录后：拉服务器存档；账户还是空的就把游客存档带进去 */
async function afterLogin(user: string): Promise<void> {
  const me = await api<{ data: Record<string, unknown> | null; updated: number }>('GET', '/api/me');
  if (!hasData(me.data) && hasData(collect(null))) {
    applyData(user, collect(null));
    localStorage.setItem(keyFor(user, 'bf.sync'), JSON.stringify({ updated: me.updated, dirty: true }));
    await flush();
  } else {
    await pull();
  }
}

export async function logout(): Promise<void> {
  const s = getSession();
  if (!s) return;
  await flush();
  if (syncStatus() === 'pending' || syncStatus() === 'offline') {
    if (!confirm(
        tr(
          '还有改动没传到服务器（服务器连不上）。现在退出的话，这些改动会丢失。仍然退出？',
          "Some changes haven't reached the server yet (it can't be reached). If you log out now, they will be lost. Log out anyway?",
        ),
      )) return;
  }
  try {
    await api('POST', '/api/logout', {});
  } catch {
    /* 服务器连不上也照样在本机退出 */
  }
  forgetLocal(s.name);
  setSession(null);
  location.reload();
}

// ---------------------------------------------------------------- 分享

/** 生成分享码。没登录时提示去主菜单登录 */
export function openShareDialog(kind: ShareKind, title: string, payload: () => SharePayload): void {
  if (!getSession()) {
    dialog(`
      <h2>${tr(`分享${KIND_NAMES[kind]}`, `Share ${KIND_NAMES[kind]}`)}</h2>
      <p>${tr('分享需要先登录账户（分享码存在服务器上，别人凭码导入）。', 'Sharing requires an account (share codes are stored on the server; others import with the code).')}</p>
      <div class="acc-row"><button data-close>${tr('取消', 'Cancel')}</button><button class="pri" data-login>${tr('登录 / 注册', 'Log in / Sign up')}</button></div>`).$(
      '[data-login]',
    ).addEventListener('click', (e) => {
      (e.target as HTMLElement).closest('.acc-veil')?.remove();
      openLoginDialog();
    });
    return;
  }
  const d = dialog(`
    <h2>${tr(`分享${KIND_NAMES[kind]}：${esc(title)}`, `Share ${KIND_NAMES[kind]}: ${esc(title)}`)}</h2>
    <p data-msg>${tr('正在生成分享码…', 'Generating share code…')}</p>
    <div data-out hidden>
      <div class="acc-code" data-code></div>
      <p class="acc-link" data-link></p>
      <input data-copybox readonly style="position:absolute;left:-9999px">
      <p>${tr('把分享码或链接发给朋友：在主菜单点「导入分享码」输入，或直接打开链接。', 'Send the code or link to a friend: they can enter it under "Import share code" on the main menu, or just open the link.')}</p>
    </div>
    <div class="acc-row"><button data-close>${tr('关闭', 'Close')}</button><button class="pri" data-copy hidden>${tr('复制链接', 'Copy link')}</button></div>`);
  createShare(kind, title, payload())
    .then((code) => {
      const url = shareUrl(code);
      d.$('[data-msg]').hidden = true;
      d.$('[data-out]').hidden = false;
      d.$('[data-code]').textContent = code;
      d.$('[data-link]').textContent = url;
      const box = d.$<HTMLInputElement>('[data-copybox]');
      box.value = url;
      const btn = d.$<HTMLButtonElement>('[data-copy]');
      btn.hidden = false;
      btn.addEventListener('click', async () => {
        btn.textContent = (await copy(url, box)) ? tr('已复制 ✓', 'Copied ✓') : tr('复制失败，请手动复制', 'Copy failed — please copy it manually');
      });
    })
    .catch((e) => {
      const msg = d.$('[data-msg]');
      msg.className = 'acc-err';
      msg.textContent = errText(e);
    });
}

/** 输入分享码 → 预览 → 导入 */
export function openImportDialog(initialCode = '', onImported?: () => void): void {
  const d = dialog(`
    <h2>${tr('导入分享码', 'Import share code')}</h2>
    <form><label>${tr('分享码', 'Share code')}<input name="code" maxlength="12" autocomplete="off" style="text-transform:uppercase;letter-spacing:3px"></label>
    <div class="acc-row"><button type="button" data-close>${tr('取消', 'Cancel')}</button><button class="pri">${tr('查看', 'Look up')}</button></div></form>
    <div data-preview hidden></div>
    <p class="acc-err" data-err></p>`);
  const input = d.$<HTMLInputElement>('input[name=code]');
  input.value = initialCode;
  const err = d.$('[data-err]');
  const preview = d.$('[data-preview]');

  const look = async () => {
    err.textContent = '';
    preview.hidden = true;
    try {
      const s = await fetchShare(input.value);
      preview.hidden = false;
      preview.innerHTML = `
        <div class="acc-item" style="margin-top:12px"><b>${esc(s.title)}</b><small>${tr(`${KIND_NAMES[s.kind]} · 来自 ${esc(s.owner)} · 被查看 ${s.views} 次`, `${KIND_NAMES[s.kind]} · by ${esc(s.owner)} · ${s.views} views`)}</small></div>
        <p>${esc(describeShare(s))}</p>
        <p>${
          getSession()
            ? tr(`会存进你的账户（${esc(getSession()!.name)}）。`, `It will be saved to your account (${esc(getSession()!.name)}).`)
            : tr('你还没登录，会存在这台设备上（游客）。', "You're not logged in, so it will be saved on this device (Guest).")
        }</p>
        <div class="acc-row"><button class="pri" data-import>${tr('导入', 'Import')}</button></div>`;
      d.$('[data-import]').addEventListener('click', () => {
        try {
          const r = importShare(s);
          preview.innerHTML = tr(
            `<p class="acc-ok">已导入${r.items.length ? ` ${r.items.length} 件装备` : ''}${r.moves.length ? ` ${r.moves.length} 个招式` : ''}${
              r.loadout ? '，并设为 P1 的配装' : ''
            }。${
              s.kind === 'kit' ? '开一局就能用上。' : s.kind === 'item' ? '在配装面板里就能选到（带 ★）。' : '装备满足它的解锁条件时自动生效，可以在招式编辑器里查看。'
            }</p>`,
            `<p class="acc-ok">Imported${[r.items.length ? ` ${r.items.length} gear` : '', r.moves.length ? ` ${r.moves.length} move${r.moves.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and')}${
              r.loadout ? ', set as P1\'s loadout' : ''
            }. ${
              s.kind === 'kit'
                ? 'Ready to use in your next match.'
                : s.kind === 'item'
                  ? 'Pick it in the Loadout panel (marked ★).'
                  : 'It takes effect automatically when your gear meets its unlock conditions; view it in the Move Editor.'
            }</p>`,
          );
          onImported?.();
        } catch (e) {
          err.textContent = errText(e);
        }
      });
    } catch (e) {
      err.textContent = e instanceof ApiError && e.status === 404 ? tr('找不到这个分享码，检查一下有没有输错', 'Share code not found — check for typos') : errText(e);
    }
  };
  d.$('form').addEventListener('submit', (e) => {
    e.preventDefault();
    void look();
  });
  input.focus();
  if (initialCode) void look();
}

export function openMySharesDialog(): void {
  const d = dialog(`<h2>${tr('我的分享', 'My shares')}</h2><p data-msg>${tr('加载中…', 'Loading…')}</p><div class="acc-list" data-list></div>
    <input data-copybox readonly style="position:absolute;left:-9999px">
    <div class="acc-row"><button data-close>${tr('关闭', 'Close')}</button></div>`);
  const list = d.$('[data-list]');
  const render = (shares: ShareMeta[]) => {
    d.$('[data-msg]').textContent = shares.length
      ? tr('在装备编辑器、招式编辑器或配装面板里点「分享」可以生成新的分享码。', 'Click "Share" in the Gear Editor, Move Editor or Loadout panel to create a new share code.')
      : tr('还没有分享过。在装备编辑器、招式编辑器或配装面板里点「分享」。', 'Nothing shared yet. Click "Share" in the Gear Editor, Move Editor or Loadout panel.');
    list.innerHTML = shares
      .map(
        (s) => `<div class="acc-item" data-code="${s.code}"><b>${esc(s.title)}</b>
          <small>${KIND_NAMES[s.kind]} · <code>${s.code}</code> · ${tr(`查看 ${s.views} 次`, `${s.views} views`)} · ${new Date(s.created).toLocaleDateString()}</small>
          <span class="acc-acts"><button data-act="copy">${tr('复制链接', 'Copy link')}</button><button data-act="del">${tr('删除', 'Delete')}</button></span></div>`,
      )
      .join('');
  };
  myShares()
    .then(render)
    .catch((e) => {
      const m = d.$('[data-msg]');
      m.className = 'acc-err';
      m.textContent = errText(e);
    });
  list.addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
    const row = btn?.closest<HTMLElement>('[data-code]');
    if (!btn || !row) return;
    const code = row.dataset.code!;
    if (btn.dataset.act === 'copy') {
      btn.textContent = (await copy(shareUrl(code), d.$<HTMLInputElement>('[data-copybox]'))) ? tr('已复制 ✓', 'Copied ✓') : code;
    } else if (confirm(
        tr(
          `删除分享 ${code}？删除后别人就不能再用这个码导入了（已经导入的不受影响）。`,
          `Delete share ${code}? Nobody will be able to import with this code anymore (existing imports are unaffected).`,
        ),
      )) {
      try {
        await deleteShare(code);
        row.remove();
      } catch (ex) {
        alert(errText(ex));
      }
    }
  });
}

// ---------------------------------------------------------------- 账户条（主菜单）

const STATUS_TEXT: Record<SyncStatus, [string, string]> = {
  guest: ['#8b8fa3', ''],
  synced: ['#7ee2a0', tr('已同步', 'Synced')],
  pending: ['#ffd166', tr('同步中…', 'Syncing…')],
  offline: ['#ff8a8a', tr('服务器连不上，改动先存在本机', "Can't reach the server — changes are saved locally for now")],
  error: ['#ff8a8a', tr('同步出错', 'Sync error')],
};

export function mountAccountBar(el: HTMLElement, onImported?: () => void): void {
  style();
  const render = () => {
    const s = getSession();
    const [color, text] = STATUS_TEXT[syncStatus()];
    el.className = 'acc-bar';
    el.innerHTML = s
      ? `<span class="acc-dot" style="background:${color}" title="${text}"></span><span>👤 <b>${esc(s.name)}</b></span>
         <button data-act="shares">${tr('我的分享', 'My shares')}</button><button data-act="import">${tr('导入分享码', 'Import share code')}</button><button data-act="logout">${tr('退出', 'Log out')}</button>
         ${syncStatus() === 'offline' || syncStatus() === 'error' ? `<span style="color:${color};font-size:12px">${text}</span>` : ''}`
      : `<span style="color:#8b8fa3">${tr('游客（存档只在这台设备上）', 'Guest (progress saved on this device only)')}</span>
         <button data-act="login">${tr('登录 / 注册', 'Log in / Sign up')}</button><button data-act="import">${tr('导入分享码', 'Import share code')}</button>`;
  };
  el.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('button[data-act]')?.dataset.act;
    if (act === 'login') openLoginDialog();
    else if (act === 'logout') void logout();
    else if (act === 'import') openImportDialog('', onImported);
    else if (act === 'shares') openMySharesDialog();
  });
  onSyncStatus(render);
  render();
}
