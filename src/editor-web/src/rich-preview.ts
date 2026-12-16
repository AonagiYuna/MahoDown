// Standalone harness to inspect Rich (Milkdown Crepe) & Split (GFM + Mermaid + KaTeX) rendering.
import './styles/app.css';
import './styles/code-theme.css';
import { hydrateMath, preloadHighlight, renderPreviewHtml } from './editor/markdown';
import { bindMermaidZoom, hydrateMermaid } from './editor/mermaid';
import { mountRichEditor, type RichEditor } from './editor/rich';

const SAMPLE = `---
title: MahoDown 渲染与语法全检
author: MahoDown Studio
tags: [Markdown, Mermaid, GFM, KaTeX]
---

# MahoDown **渲染** 检查 Rich Render Check

普通段落，包含 **粗体**、*斜体*、==荧光高亮==、H~2~O、E = mc^2^、\`foo_bar_baz\`、变量 \`my_var_name\`、行内公式 $E = mc^2$ 与 [链接](https://example.com)。

> [!TIP] 写作氛围与实时同步
> 支持 4 套沉浸写作氛围、打字机居中、段落聚光灯，以及类似 Obsidian 的外部改动实时同步。

> [!WARNING] 冲突保护
> 当磁盘文件被 Agent 修改且本地有未保存内容时，自动弹出差异对比横幅，绝不静默覆盖。

$$
\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}
$$

\`\`\`typescript
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

## Mermaid 流程图

\`\`\`mermaid
flowchart LR
  A[用户输入 Markdown] --> B{选择编辑模式}
  B -->|富文本| C[Milkdown Crepe 实时渲染]
  B -->|分屏| D[CodeMirror + GFM 预览]
  subgraph 图表引擎
    C --> E[Mermaid 自适应 SVG]
    D --> E
  end
\`\`\`

## Mermaid 时序图

\`\`\`mermaid
sequenceDiagram
  participant U as 用户
  participant E as 编辑器
  participant A as AI 助手
  U->>E: 发起润色请求
  E->>A: 流式 SSE 对话
  A-->>E: 返回差异预览
  Note over U,E: 确认后再写入文档
\`\`\`

## 列表与表格

- 第一项 first
  - 嵌套第二层 nested
- [x] 已完成任务 done
- [ ] 待完成任务 todo

| 名称 | 对齐居中 | 数值右对齐 |
| :--- | :---: | ---: |
| alpha | center | 1024 |
| beta | middle | 2048 |
`;

bindMermaidZoom();
void preloadHighlight();

const app = document.querySelector<HTMLElement>('#app');
let mode: 'rich' | 'split' = 'rich';
let rich: RichEditor | null = null;

function isDark(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

function renderHarness(): void {
  if (!app) return;
  rich?.destroy();
  rich = null;
  app.style.display = 'flex';
  app.style.height = '100vh';

  if (mode === 'rich') {
    app.innerHTML = `<div class="rich-pane"><div class="milkdown-host" data-rich-root></div></div>`;
    const root = app.querySelector<HTMLElement>('[data-rich-root]');
    if (root) {
      rich = mountRichEditor(root, SAMPLE, () => {});
      rich.ready.catch((e) => console.error('rich mount failed', e));
    }
  } else {
    app.innerHTML = `<div class="preview-pane" style="flex:1"><div class="prose" data-preview>${renderPreviewHtml(SAMPLE)}</div></div>`;
    const preview = app.querySelector<HTMLElement>('[data-preview]');
    if (preview) {
      void hydrateMermaid(preview, isDark(), true);
      void hydrateMath(preview);
    }
  }
}

renderHarness();

const bar = document.createElement('div');
bar.style.cssText = 'position:fixed;top:8px;right:12px;z-index:50;display:flex;gap:6px;';

const modeBtn = document.createElement('button');
modeBtn.textContent = 'Switch Split';
modeBtn.dataset.qaMode = '1';
modeBtn.style.cssText =
  'padding:4px 10px;border:1px solid #8888;border-radius:6px;background:var(--panel);color:var(--text);cursor:pointer;font-size:12px;';
modeBtn.onclick = () => {
  mode = mode === 'rich' ? 'split' : 'rich';
  modeBtn.textContent = mode === 'rich' ? 'Switch Split' : 'Switch Rich';
  renderHarness();
};

const themeBtn = document.createElement('button');
themeBtn.textContent = 'Toggle Theme';
themeBtn.dataset.qaTheme = '1';
themeBtn.style.cssText =
  'padding:4px 10px;border:1px solid #8888;border-radius:6px;background:var(--panel);color:var(--text);cursor:pointer;font-size:12px;';
themeBtn.onclick = () => {
  const el = document.documentElement;
  const nextDark = el.getAttribute('data-theme') !== 'dark';
  el.setAttribute('data-theme', nextDark ? 'dark' : 'light');
  if (mode === 'rich') {
    void rich?.refreshMermaid(nextDark);
  } else {
    const preview = app?.querySelector<HTMLElement>('[data-preview]');
    if (preview) void hydrateMermaid(preview, nextDark, true);
  }
};

bar.appendChild(modeBtn);
bar.appendChild(themeBtn);
document.body.appendChild(bar);
