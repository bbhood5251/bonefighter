import {
  MAX_SCRIPT_BYTES,
  addScriptFile,
  removeScriptFile,
  scriptStatus,
  setScriptFileDisabled,
  type CompiledSkill,
} from '../data/scriptSkills';
import { scriptErrors } from '../logic/scripts';
import { tr } from '../i18n/lang';
import { TEMPLATES, templateButton, templateLinkHtml, templateUrl } from '../ui/templates';

// 招式编辑器里的「脚本技能」：上传技能 JS 文件、看每个文件造出了哪些技能、停用 / 删除、下载模板和开发文档。
// 文件格式和接口见 public/skill-script/SKILL.md（和 .claude/skills/skill-script/SKILL.md 是同一份）。

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function reqText(sk: CompiledSkill): string {
  const r = sk.rule.requires;
  const out: string[] = [];
  for (const [t, n] of Object.entries(r.tags ?? {})) out.push(`${t}×${n}`);
  for (const [s, ts] of Object.entries(r.slotTags ?? {})) out.push(`${s}:${ts.join('|')}`);
  for (const [k, v] of Object.entries(r.stats ?? {})) out.push(`${k}≥${v}`);
  for (const [k, v] of Object.entries(r.statsMax ?? {})) out.push(`${k}≤${v}`);
  if (r.stance) out.push(r.stance.join('|'));
  return out.length ? out.join('，') : tr('人人都有', 'everyone');
}

function skillLine(sk: CompiledSkill): string {
  const kind =
    sk.rule.kind === 'passive'
      ? tr('被动', 'Passive')
      : sk.rule.kind === 'normal'
        ? tr(`替换 ${sk.rule.replaces}`, `replaces ${sk.rule.replaces}`)
        : (sk.rule.notation ?? '');
  const hooks = Object.keys(sk.hooks);
  const err = scriptErrors().get(sk.id);
  return `<li>
    <b>${esc(sk.rule.name)}</b> <code>${sk.id}</code> · ${esc(kind)} · ${tr('解锁', 'unlock')}：${esc(reqText(sk))}
    ${hooks.length ? `<span class="muted"> · ${tr('钩子', 'hooks')} ${hooks.join(' ')}</span>` : ''}
    ${sk.parts.length ? `<span class="muted"> · ${tr('附属招式', 'parts')} ${sk.parts.length}</span>` : ''}
    ${sk.clip ? `<span class="muted"> · ${tr('自带动作', 'own clip')}</span>` : ''}
    ${sk.rule.desc ? `<div class="hint">${esc(sk.rule.desc)}</div>` : ''}
    ${err ? `<div class="sp-err">${tr('对局里出错，钩子已停用', 'Failed in a match, hooks disabled')}：${esc(err)}</div>` : ''}
  </li>`;
}

export function mountScriptPanel(): void {
  const anchor = document.getElementById('share');
  if (!anchor) return;
  const open = document.createElement('button');
  open.id = 'scripts';
  open.textContent = tr('脚本技能', 'Script skills');
  open.title = tr('上传技能 JS 文件，造编辑器做不出来的技能', 'Upload a skill JS file to build skills the editor cannot');
  anchor.after(open);
  open.after(templateButton('script'));

  const style = document.createElement('style');
  style.textContent = `
    .sp-file { border: 1px solid #2a2d3a; border-radius: 6px; padding: 8px 10px; margin: 8px 0; }
    .sp-file.off { opacity: .55; }
    .sp-file > header { display: flex; gap: 8px; align-items: center; padding: 0; border: 0; background: none; }
    .sp-file > header b { flex: 1; color: #ffd166; word-break: break-all; }
    .sp-file ul { margin: 6px 0 0; padding-left: 18px; }
    .sp-file li { margin: 3px 0; }
    .sp-err { color: #ff8a8a; white-space: pre-wrap; }
    .sp-warn { border: 1px solid #c8532e; background: #2a1b16; border-radius: 6px; padding: 6px 10px; color: #ffcf9e; margin: 8px 0; }
    #script-dlg code { color: #9ad1ff; }
    #script-dlg .sp-list { max-height: 50vh; overflow: auto; }`;
  document.head.append(style);

  const dlg = document.createElement('dialog');
  dlg.id = 'script-dlg';
  dlg.className = 'rule-dlg';
  document.body.append(dlg);
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.js,.mjs,text/javascript';
  file.multiple = true;
  file.hidden = true;
  document.body.append(file);

  let note = '';
  let noteErr = false;

  const render = (): void => {
    const list = scriptStatus();
    dlg.innerHTML = `
      <div class="row">
        <b style="font-size:15px;color:#ffd166">${tr('脚本技能', 'Script skills')}</b><span style="flex:1"></span>
        <button data-act="close">${tr('关闭', 'Close')}</button>
      </div>
      <div class="hint">${tr(
        '一个 JS 文件里调用 <code>defineSkill({...})</code> 造技能：招式数据不夹范围、能写的字段和内置招式一样多，还能写钩子函数（开始 / 每帧 / 打中 / 被防 / 结束，被动的每帧 / 挨打 / 防住）直接改对局，以及自带动作片段。',
        'A JS file calls <code>defineSkill({...})</code>: unclamped move data with every field built-in moves use, hook functions (start / frame / hit / block / end, passive tick / hurt / guard) that change the match directly, and an optional own animation clip.',
      )}</div>
      <div class="sp-warn">${tr(
        '技能文件是在你的浏览器里直接运行的代码，能读到这个页面里的所有东西。<b>只装自己写的、或者自己看过的文件。</b>脚本技能只存在这台设备上，只在本机对局（训练场、对战电脑、双人、观战）里生效，联机、爬塔、横板过关不带。',
        'A skill file is code that runs in your browser and can read everything on this page. <b>Only install files you wrote or have read.</b> Script skills stay on this device and only work in local matches (Training, vs CPU, Versus, Watch) — not Online, Tower or Brawl.',
      )}</div>
      <div class="row">
        <button data-act="upload" class="primary">${tr('上传技能文件（.js）', 'Upload skill file (.js)')}</button>
        ${templateLinkHtml('script')}
        <a href="${tr('./skill-script/template.js', templateUrl(TEMPLATES.script.example))}" download>${tr('示例 .js', 'Example .js')}</a>
        <a href="${tr('./skill-script/SKILL.md', templateUrl(TEMPLATES.script.file))}" target="_blank">${tr('开发文档（函数 / 参数）', 'Developer docs (functions / parameters)')}</a>
        <a href="./play.html?mode=training">${tr('去训练场试', 'Try in Training')}</a>
      </div>
      ${note ? `<div class="${noteErr ? 'sp-err' : 'hint'}">${esc(note)}</div>` : ''}
      <div class="sp-list">
      ${
        list.length
          ? list
              .map(
                (st, k) => `<div class="sp-file ${st.file.disabled ? 'off' : ''}">
          <header>
            <b>${esc(st.file.name)}</b>
            <label><input type="checkbox" data-act="toggle" data-k="${k}" ${st.file.disabled ? '' : 'checked'} /> ${tr('启用', 'Enabled')}</label>
            <button data-act="save" data-k="${k}">${tr('导出', 'Export')}</button>
            <button data-act="del" data-k="${k}" class="danger">${tr('删除', 'Delete')}</button>
          </header>
          ${st.error ? `<div class="sp-err">${tr('文件有错，没有生效', 'File has an error and is not active')}：${esc(st.error)}</div>` : ''}
          ${st.skills.length ? `<ul>${st.skills.map(skillLine).join('')}</ul>` : ''}
        </div>`,
              )
              .join('')
          : `<div class="hint">${tr('还没有装脚本技能。先下载模板改一改，再上传。', 'No script skills yet. Download the template, edit it, then upload.')}</div>`
      }
      </div>`;
  };

  const say = (msg: string, err = false): void => {
    note = msg;
    noteErr = err;
    render();
  };

  open.addEventListener('click', () => {
    note = '';
    render();
    dlg.showModal();
  });

  dlg.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const st = el.dataset.k !== undefined ? scriptStatus()[Number(el.dataset.k)] : undefined;
    if (act === 'close') dlg.close();
    else if (act === 'upload') file.click();
    else if (act === 'toggle' && st) {
      setScriptFileDisabled(st.file.name, !(el as HTMLInputElement).checked);
      say('');
    } else if (act === 'del' && st) {
      if (!confirm(tr(`删除 ${st.file.name}？`, `Delete ${st.file.name}?`))) return;
      removeScriptFile(st.file.name);
      say(tr(`已删除 ${st.file.name}`, `Deleted ${st.file.name}`));
    } else if (act === 'save' && st) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([st.file.source], { type: 'text/javascript' }));
      a.download = st.file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });

  file.addEventListener('change', async () => {
    const picked = [...(file.files ?? [])];
    file.value = '';
    const ok: string[] = [];
    const bad: string[] = [];
    for (const f of picked) {
      try {
        if (f.size > MAX_SCRIPT_BYTES) throw new Error(tr(`文件太大（最多 ${MAX_SCRIPT_BYTES / 1000} KB）`, `File too large (max ${MAX_SCRIPT_BYTES / 1000} KB)`));
        const skills = addScriptFile(f.name, await f.text());
        ok.push(`${f.name}（${skills.map((s) => s.rule.name).join('、')}）`);
      } catch (e) {
        bad.push(`${f.name}：${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const parts = [];
    if (ok.length) parts.push(tr(`已装上：${ok.join('；')}`, `Installed: ${ok.join('; ')}`));
    if (bad.length) parts.push(tr(`没装上：${bad.join('；')}`, `Failed: ${bad.join('; ')}`));
    say(parts.join('\n'), bad.length > 0);
  });
}
