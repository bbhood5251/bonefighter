import { tr } from '../i18n/lang';

// 给玩家（和他们的 AI agent）下载的英文「技能模板」：照着做一套装备方案包 / 写一个脚本技能，改好再导入 / 上传。
// 文件在 public/templates/（随站点发布，离线也能下），tests/templates.test.ts 保证示例能被真正的导入 / 加载代码收下。

export const TEMPLATES = {
  /** 装备方案包的说明（英文，附一个能直接导入的最小示例包） */
  gear: { file: 'bonefighter-gear-pack-template.md', example: 'bonefighter-example.gearpack.json' },
  /** 脚本技能的说明（英文，附一个能直接上传的最小示例） */
  script: { file: 'bonefighter-script-skill-template.md', example: 'bonefighter-script-skill-example.js' },
} as const;

export type TemplateKind = keyof typeof TEMPLATES;

export const templateUrl = (name: string): string => `./templates/${name}`;

const label = () => tr('下载模板（英文）', 'Download template');
const title = (kind: TemplateKind) =>
  kind === 'gear'
    ? tr('英文的制作说明（可以直接交给 AI agent），附一个能直接导入的示例包', 'Instructions for making a gear pack (hand it to an AI agent), with a sample pack that imports as is')
    : tr('英文的脚本技能说明（可以直接交给 AI agent），附一个能直接上传的示例', 'Instructions for writing a script skill (hand it to an AI agent), with a sample file that uploads as is');

/** 弹窗里用的下载链接（HTML） */
export function templateLinkHtml(kind: TemplateKind): string {
  const t = TEMPLATES[kind];
  return `<a href="${templateUrl(t.file)}" download="${t.file}" data-template="${kind}" title="${title(kind)}">${label()}</a>`;
}

/** 工具栏上的按钮：点一下下载说明文件 */
export function templateButton(kind: TemplateKind): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.template = kind;
  b.textContent = label();
  b.title = title(kind);
  b.addEventListener('click', () => {
    const t = TEMPLATES[kind];
    const a = document.createElement('a');
    a.href = templateUrl(t.file);
    a.download = t.file;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
  return b;
}
