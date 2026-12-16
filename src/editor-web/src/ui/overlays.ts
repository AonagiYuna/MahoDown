import { sendBridgeRequest } from '../bridge';
import { groupSnapshotsByDay } from '../editor/search';
import {
  AI_PRESETS,
  ATMOSPHERES,
  HOSTS,
  escapeHtml,
  formatDate,
  hatSvg,
  hostConfig,
  kindLabel,
  modKey,
  setHostField,
  state,
  type AtmospherePreset,
  type AutoSaveMode,
  type EditorMode,
  type MonoFontPreset,
  type ProseFontPreset,
  type SettingsTab
} from '../state';
import { computeLineDiff } from './aiPanel';

export type PaletteItem = {
  id: string;
  label: string;
  kbd?: string;
  run: () => void;
};

export type OverlaysDeps = {
  getCurrentMarkdown: () => string;
  getPaletteItems: () => PaletteItem[];
  applyTheme: () => void;
  setThemePreference: (pref: 'system' | 'light' | 'dark') => void;
  setAtmosphere: (atm: AtmospherePreset) => void;
  applyEditorPreferences: () => void;
  cleanupUnusedLocalImages: () => Promise<void>;
  scheduleAutoSnapshot: () => void;
  persistSettings: () => Promise<void>;
  persistSecret: (hostId: string, key: string, value: string) => Promise<void>;
  loadSettings: () => Promise<void>;
  loadHistory: () => Promise<void>;
  saveHistorySnapshot: (kind?: string) => Promise<void>;
  restoreSnapshot: (id: string) => Promise<void>;
  exportDocument: (format: 'html' | 'pdf' | 'word' | 'png') => Promise<void>;
  printDocument: () => Promise<void>;
  formatCurrentCjkSpacing: () => void;
  runAiAction: (action: 'polish' | 'continue' | 'translate') => Promise<void>;
  checkForUpdates: () => Promise<void>;
  applyInAppUpdate: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  showToast: (msg: string, ms?: number) => void;
  updateStatusbarHost: () => void;
};

let depsRef: OverlaysDeps | null = null;

export function initOverlays(deps: OverlaysDeps): void {
  depsRef = deps;
}

function overlayHost(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-overlay-slot]') ?? document.querySelector('#app');
}

function field(label: string, key: string, value: string, type = 'text', placeholder = ''): string {
  return `
    <div class="field-row">
      <label>${label}</label>
      <input data-host-field="${key}" type="${type}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" />
    </div>`;
}

function renderHostForm(hostId: string, cfg: Record<string, string>): string {
  if (hostId === 'local') {
    return `<div style="font-size:12px;color:var(--text2)">图片将复制到文档旁的 <code>./img</code> 目录，Markdown 使用相对路径。已支持富文本、分屏预览与导出内嵌。</div>`;
  }
  if (hostId === 'github') {
    return (
      field('仓库', 'repo', cfg.repo ?? '', 'text', 'owner/repo') +
      field('分支', 'branch', cfg.branch ?? 'main') +
      field('Token', 'token', cfg.token ?? '', 'password', 'ghp_…') +
      field('路径模板', 'pathTemplate', cfg.pathTemplate ?? 'img/{year}-{month}/{filename}')
    );
  }
  if (hostId === 's3') {
    return (
      field('Endpoint', 'endpoint', cfg.endpoint ?? '', 'text', 'https://…') +
      field('Region', 'region', cfg.region ?? 'us-east-1') +
      field('Bucket', 'bucket', cfg.bucket ?? '') +
      field('AccessKey', 'accessKey', cfg.accessKey ?? '', 'password') +
      field('SecretKey', 'secretKey', cfg.secretKey ?? '', 'password') +
      field('Public URL', 'publicBaseUrl', cfg.publicBaseUrl ?? '') +
      field('Prefix', 'prefix', cfg.prefix ?? 'img')
    );
  }
  if (hostId === 'picgo') {
    return field(
      'Endpoint',
      'endpoint',
      cfg.endpoint ?? 'http://127.0.0.1:36677/upload',
      'text',
      'http://127.0.0.1:36677/upload'
    );
  }
  if (hostId === 'smms') {
    return field('Token', 'token', cfg.token ?? '', 'password', 'SM.MS API token');
  }
  if (hostId === 'custom') {
    return (
      field('URL', 'url', cfg.url ?? '', 'text', 'https://api.example.com/upload') +
      field('模式', 'mode', cfg.mode ?? 'multipart', 'text', 'multipart 或 json') +
      field('字段名', 'fileField', cfg.fileField ?? 'file', 'text', 'file') +
      field('Token', 'token', cfg.token ?? '', 'password') +
      field('JSON 路径', 'jsonPath', cfg.jsonPath ?? 'url', 'text', 'url 或 data.url')
    );
  }
  return '';
}

function renderHistoryListPanel(): string {
  const groups = groupSnapshotsByDay(state.historyItems);
  const list = groups.length
    ? groups
        .map((g) => {
          const rows = g.items
            .map(
              (item) => `
            <div class="history-row ${state.historyDiffId === item.id ? 'active' : ''}">
              <div style="flex:1;min-width:0">
                <div style="font-size:12px;font-weight:600">${escapeHtml(kindLabel(item.kind))}</div>
                <div style="font-size:10.5px;color:var(--muted)">${escapeHtml(formatDate(item.createdAt))} · ${item.wordCount} 字</div>
              </div>
              <button class="btn-secondary" type="button" data-history-diff="${escapeHtml(item.id)}">对比</button>
              <button class="btn-secondary" type="button" data-restore="${escapeHtml(item.id)}">恢复</button>
            </div>`
            )
            .join('');
          return `<div class="history-day">${escapeHtml(g.label)}</div>${rows}`;
        })
        .join('')
    : `<div style="font-size:12px;color:var(--muted)">暂无快照。保存文档或手动创建后会出现在这里。</div>`;

  const currentDoc = depsRef?.getCurrentMarkdown() ?? state.markdown;
  const diff =
    state.historyDiffText !== undefined
      ? `<div class="history-diff">${computeLineDiff(state.historyDiffText, currentDoc)
          .slice(0, 600)
          .map((row) => {
            const cls =
              row.type === 'add' ? 'diff-add' : row.type === 'del' ? 'diff-del' : 'diff-same';
            const mark = row.type === 'add' ? '+' : row.type === 'del' ? '−' : ' ';
            return `<div class="${cls}"><span class="diff-mark">${mark}</span>${escapeHtml(row.text)}</div>`;
          })
          .join('')}</div>`
      : '';

  return `
      <h2>版本历史</h2>
      <p class="desc">按时间分组 · 可对比当前文档 · 恢复后需手动保存</p>
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <button class="btn-primary" type="button" data-action="save-snapshot">✦ 保存当前快照</button>
        <button class="btn-secondary" type="button" data-action="refresh-history">刷新</button>
      </div>
      <div class="history-layout">
        <div data-history-list class="history-list">${list}</div>
        ${diff ? `<div class="history-diff-pane"><div class="history-day">与当前对比</div>${diff}</div>` : ''}
      </div>`;
}

function renderSettingsHtml(): string {
  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: '通用' },
    { id: 'editor', label: '编辑器' },
    { id: 'theme', label: '主题' },
    { id: 'ai', label: 'AI' },
    { id: 'image', label: '图床与上传' },
    { id: 'export', label: '导出' },
    { id: 'history', label: '版本历史' },
    { id: 'plugins', label: '插件' },
    { id: 'shortcuts', label: '快捷键' }
  ];

  const nav = tabs
    .map(
      (tab) =>
        `<button type="button" class="${state.settingsTab === tab.id ? 'active' : ''}" data-settings-tab="${tab.id}">${tab.label}</button>`
    )
    .join('');

  let content = '';
  if (state.settingsTab === 'image') {
    const cfg = hostConfig(state.defaultHost);
    content = `
      <h2>图床与上传</h2>
      <p class="desc">插入图片时的存储方式，可随时切换，已插入的链接不受影响</p>
      <div class="host-grid">
        ${HOSTS.map(
          (host) => `
          <button class="host-card ${state.defaultHost === host.id ? 'active' : ''}" type="button" data-host="${host.id}">
            <div class="t">${host.title}</div>
            <div class="d">${host.desc}</div>
          </button>`
        ).join('')}
      </div>
      <div class="host-form" style="margin-top:14px;background:var(--panel);border:1px solid var(--hair);border-radius:8px;padding:12px 14px">
        ${renderHostForm(state.defaultHost, cfg)}
        <div style="display:flex;gap:8px;margin-top:12px;align-items:center">
          <button class="btn-primary" type="button" data-action="save-host">保存配置</button>
          <button class="btn-secondary" type="button" data-action="test-host">测试连接</button>
          <span data-host-test style="font-size:11px;color:var(--muted)"></span>
        </div>
      </div>
      <div class="toggle-row" style="margin-top:14px">粘贴截图自动上传
        <button type="button" class="focus-toggle ${state.pasteUploadImages ? 'on' : ''}" data-action="toggle-paste-upload" style="margin-left:auto">
          <span class="track"><span class="knob"></span></span>
        </button>
      </div>
      <div class="toggle-row">上传失败时保留本地副本
        <button type="button" class="focus-toggle ${state.keepLocalOnUploadFailure ? 'on' : ''}" data-action="toggle-keep-local" style="margin-left:auto">
          <span class="track"><span class="knob"></span></span>
        </button>
      </div>
      <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--hair);display:flex;align-items:center;gap:10px">
        <button type="button" class="btn-secondary" data-action="cleanup-unused-images">🧹 扫描并清理未引用本地图片</button>
        <span style="font-size:11px;color:var(--muted)">清理文档旁 <code>./img</code> 中已不再引用的孤儿图片</span>
      </div>`;
  } else if (state.settingsTab === 'plugins') {
    content = `
      <h2>插件</h2>
      <div class="coming-soon">
        <strong>即将到来</strong>
        插件商店与沙箱运行环境正在准备中，当前版本暂不可启用插件。
      </div>`;
  } else if (state.settingsTab === 'theme') {
    const themeOpt = (id: 'system' | 'light' | 'dark', label: string) =>
      `<button type="button" class="btn-secondary ${state.themePreference === id ? 'active-pref' : ''}" data-theme-pref="${id}">${label}</button>`;
    content = `
      <h2>主题与写作氛围</h2>
      <p class="desc">明暗模式、纸张氛围、字体搭配与沉浸特效（即时生效，Mermaid 图表自动联动）</p>
      <div class="field-row" style="gap:8px;flex-wrap:wrap">
        <label>明暗</label>
        ${themeOpt('system', '跟随系统')}
        ${themeOpt('light', '浅色')}
        ${themeOpt('dark', '深色')}
      </div>
      <div class="atm-grid" style="margin-top:12px">
        ${ATMOSPHERES.map(
          (a) => `
          <button type="button" class="atm-card ${state.atmosphere === a.id ? 'active' : ''}" data-atmosphere="${a.id}">
            <span class="atm-swatch" style="background:${a.swatch}"></span>
            <span class="atm-info"><strong>${a.title}</strong><span>${a.desc}</span></span>
          </button>`
        ).join('')}
      </div>
      <div class="field-row" style="margin-top:14px">
        <label>正文字体</label>
        <select data-setting-prose-font style="min-width:160px">
          <option value="sans" ${state.proseFont === 'sans' ? 'selected' : ''}>现代无衬线（Segoe / 微软雅黑）</option>
          <option value="serif" ${state.proseFont === 'serif' ? 'selected' : ''}>典雅衬线（思源宋体 / 宋体）</option>
          <option value="kai" ${state.proseFont === 'kai' ? 'selected' : ''}>手写人文（霞鹜文楷 / 楷体）</option>
        </select>
      </div>
      <div class="field-row">
        <label>代码字体</label>
        <select data-setting-mono-font style="min-width:160px">
          <option value="cascadia" ${state.monoFont === 'cascadia' ? 'selected' : ''}>Cascadia Mono</option>
          <option value="jetbrains" ${state.monoFont === 'jetbrains' ? 'selected' : ''}>JetBrains Mono</option>
          <option value="fira" ${state.monoFont === 'fira' ? 'selected' : ''}>Fira Code</option>
          <option value="consolas" ${state.monoFont === 'consolas' ? 'selected' : ''}>Consolas</option>
        </select>
      </div>
      <div class="toggle-row" style="margin-top:10px">打字机居中滚动（当前编辑行始终保持在屏幕中央）
        <button type="button" class="focus-toggle ${state.typewriterMode ? 'on' : ''}" data-action="toggle-typewriter" style="margin-left:auto"><span class="track"><span class="knob"></span></span></button>
      </div>
      <div class="toggle-row">段落聚光灯（高亮当前段落，柔和淡化周围文字）
        <button type="button" class="focus-toggle ${state.focusSpotlight ? 'on' : ''}" data-action="toggle-spotlight" style="margin-left:auto"><span class="track"><span class="knob"></span></span></button>
      </div>`;
  } else if (state.settingsTab === 'ai') {
    content = `
      <h2>AI</h2>
      <p class="desc">兼容 OpenAI 协议：DeepSeek、OpenAI、Kimi、硅基流动、Ollama（本地无需 Key）…</p>
      <div class="ai-presets">
        <button type="button" class="btn-secondary" data-ai-preset="deepseek">DeepSeek</button>
        <button type="button" class="btn-secondary" data-ai-preset="openai">OpenAI</button>
        <button type="button" class="btn-secondary" data-ai-preset="moonshot">Kimi</button>
        <button type="button" class="btn-secondary" data-ai-preset="siliconflow">硅基流动</button>
        <button type="button" class="btn-secondary" data-ai-preset="ollama">Ollama</button>
      </div>
      <div class="field-row" style="margin-top:12px">
        <label>API Base</label>
        <input data-ai-base type="text" value="${escapeHtml(state.aiBaseUrl)}" placeholder="https://api.deepseek.com/v1" style="flex:1;min-width:0" />
      </div>
      <div class="field-row">
        <label>模型</label>
        <input data-ai-model type="text" value="${escapeHtml(state.aiModel)}" placeholder="deepseek-chat" style="flex:1;min-width:0" />
      </div>
      <div class="field-row">
        <label>API Key</label>
        <input data-ai-key type="password" value="${escapeHtml(state.aiApiKey)}" placeholder="${state.hasAiKey ? '已安全加密保存，留空不修改' : 'sk-…（Ollama 可留空）'}" style="flex:1;min-width:0" />
      </div>
      <p class="desc" style="margin-top:8px">Key 经系统加密仅保存在本机。侧栏对话支持流式输出；命令面板可润色 / 续写 / 翻译。</p>
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
        <button class="btn-primary" type="button" data-action="save-ai">保存 AI 配置</button>
        <button class="btn-secondary" type="button" data-action="ai-test">测试连接</button>
        <button class="btn-secondary" type="button" data-action="ai-polish">试润色选中</button>
      </div>`;
  } else if (state.settingsTab === 'editor') {
    content = `
      <h2>编辑器</h2>
      <p class="desc">字体与排版、默认模式、输入行为（即时生效）</p>
      <div class="field-row">
        <label>默认模式</label>
        <select data-setting-default-mode style="min-width:120px">
          <option value="rich" ${state.defaultMode === 'rich' ? 'selected' : ''}>富文本</option>
          <option value="split" ${state.defaultMode === 'split' ? 'selected' : ''}>分屏</option>
          <option value="src" ${state.defaultMode === 'src' ? 'selected' : ''}>源码</option>
        </select>
      </div>
      <div class="field-row">
        <label>正文字号</label>
        <input data-setting-font type="number" min="12" max="24" step="1" value="${state.fontSize}" style="width:72px" />
        <span style="color:var(--muted);font-size:11px">px</span>
      </div>
      <div class="field-row">
        <label>行高</label>
        <input data-setting-line type="number" min="1.2" max="2.4" step="0.1" value="${state.lineHeight}" style="width:72px" />
      </div>
      <div class="field-row">
        <label>行宽</label>
        <select data-setting-line-width style="min-width:120px">
          <option value="narrow" ${state.lineWidth === 'narrow' ? 'selected' : ''}>窄</option>
          <option value="standard" ${state.lineWidth === 'standard' ? 'selected' : ''}>标准</option>
          <option value="full" ${state.lineWidth === 'full' ? 'selected' : ''}>全宽</option>
        </select>
      </div>
      <div class="field-row">
        <label>界面缩放</label>
        <select data-setting-ui-scale style="min-width:120px">
          ${[0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3]
            .map(
              (v) =>
                `<option value="${v}" ${state.uiScale === v ? 'selected' : ''}>${Math.round(v * 100)}%</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="toggle-row">自动配对括号与引号（源码 / 分屏）
        <button type="button" class="focus-toggle ${state.autoPairBrackets ? 'on' : ''}" data-action="toggle-auto-pair" style="margin-left:auto"><span class="track"><span class="knob"></span></span></button>
      </div>
      <div class="toggle-row">光标行高亮展开 Markdown 标记
        <button type="button" class="focus-toggle ${state.expandMarkdownOnCaret ? 'on' : ''}" data-action="toggle-expand-md" style="margin-left:auto"><span class="track"><span class="knob"></span></span></button>
      </div>
      <div class="toggle-row">粘贴文本时清除富文本格式
        <button type="button" class="focus-toggle ${state.stripPasteFormatting ? 'on' : ''}" data-action="toggle-strip-paste" style="margin-left:auto"><span class="track"><span class="knob"></span></span></button>
      </div>
      <div class="toggle-row">输入时中英文自动空格
        <button type="button" class="focus-toggle ${state.autoSpaceCjk ? 'on' : ''}" data-action="toggle-auto-space" style="margin-left:auto"><span class="track"><span class="knob"></span></span></button>
      </div>
      <div class="field-row">
        <label>自动保存</label>
        <select data-setting-autosave style="min-width:160px">
          <option value="afterDelay" ${state.autoSaveMode === 'afterDelay' ? 'selected' : ''}>停顿自动保存（类 Obsidian）</option>
          <option value="onBlur" ${state.autoSaveMode === 'onBlur' ? 'selected' : ''}>窗口失焦时自动保存</option>
          <option value="off" ${state.autoSaveMode === 'off' ? 'selected' : ''}>关闭（仅手动 Ctrl+S）</option>
        </select>
      </div>
      <div class="field-row">
        <label>自动快照</label>
        <input data-setting-snapshot type="number" min="0" max="240" step="5" value="${state.autoSnapshotMinutes}" style="width:72px" />
        <span style="color:var(--muted);font-size:11px">分钟（0=关闭）</span>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
        <button class="btn-primary" type="button" data-action="save-editor-settings">保存编辑器设置</button>
        <button class="btn-secondary" type="button" data-action="format-cjk-now">立即排版全文中英文空格</button>
      </div>`;
  } else if (state.settingsTab === 'export') {
    content = `
      <h2>导出</h2>
      <p class="desc">HTML 单文件（含代码高亮、Mermaid、公式与本地图片）；PDF 直出打印预览；Word 含标题/表格/列表/代码块；PNG 导出高分长图</p>
      <div class="host-grid" style="grid-template-columns:1fr 1fr 1fr 1fr">
        <button class="host-card" type="button" data-export="html"><div class="t">HTML</div><div class="d">完整单文件网页</div></button>
        <button class="host-card" type="button" data-export="pdf"><div class="t">PDF</div><div class="d">打印 / 另存 PDF</div></button>
        <button class="host-card" type="button" data-export="word"><div class="t">Word</div><div class="d">.docx 结构文档</div></button>
        <button class="host-card" type="button" data-export="png"><div class="t">PNG</div><div class="d">高清长图</div></button>
      </div>
      <button class="btn-primary" type="button" data-action="print-doc" style="margin-top:14px">🖨 打印当前文档…</button>`;
  } else if (state.settingsTab === 'history') {
    content = renderHistoryListPanel();
  } else if (state.settingsTab === 'shortcuts') {
    const k = (s: string) => escapeHtml(modKey(s));
    content = `
      <h2>快捷键</h2>
      <div class="field-row"><label>命令面板</label><div>${k('Ctrl+K')}（↑/↓ 选择 · Enter 执行）</div></div>
      <div class="field-row"><label>新建 / 新标签</label><div>${k('Ctrl+N')} / ${k('Ctrl+T')}</div></div>
      <div class="field-row"><label>关闭 / 切换标签</label><div>${k('Ctrl+W')} / ${k('Ctrl+Tab')}</div></div>
      <div class="field-row"><label>打开 / 保存 / 另存为</label><div>${k('Ctrl+O')} / ${k('Ctrl+S')} / ${k('Ctrl+Shift+S')}</div></div>
      <div class="field-row"><label>专注模式</label><div>${k('Ctrl+E')}</div></div>
      <div class="field-row"><label>跳转到行</label><div>${k('Ctrl+G')}</div></div>
      <div class="field-row"><label>版本历史</label><div>${k('Ctrl+Shift+H')}</div></div>
      <div class="field-row"><label>查找 / 替换 / 下一个</label><div>${k('Ctrl+F')} / ${k('Ctrl+H')} / F3</div></div>
      <div class="field-row"><label>加粗 / 斜体 / 删除线</label><div>${k('Ctrl+B')} / ${k('Ctrl+I')} / ${k('Ctrl+Shift+X')}</div></div>
      <div class="field-row"><label>行内代码 / 代码块</label><div>${k('Ctrl+Shift+K')} / ${k('Ctrl+Shift+C')}</div></div>
      <div class="field-row"><label>高亮 / 引用 / 链接</label><div>${k('Ctrl+Shift+M')} / ${k('Ctrl+Shift+Q')} / ${k('Ctrl+Shift+L')}</div></div>
      <div class="field-row"><label>标题 H1~H6 / 清除</label><div>${k('Ctrl+1')}~6 / ${k('Ctrl+0')}</div></div>
      <div class="field-row"><label>打印 / 设置 / 关闭面板</label><div>${k('Ctrl+P')} / ${k('Ctrl+,')} / Esc</div></div>`;
  } else {
    const osLabel =
      state.platform === 'macos' ? 'macOS' : state.platform === 'linux' ? 'Linux' : 'Windows';
    content = `
      <h2>通用</h2>
      <p class="desc">MahoDown v${__APP_VERSION__} · 小巧精致的 Markdown 编辑器</p>
      <div class="field-row"><label>语言</label><div>简体中文</div></div>
      <div class="field-row"><label>平台</label><div>Tauri 2 · ${osLabel}</div></div>
      <div class="field-row"><label>编辑器</label><div>Milkdown Crepe · CodeMirror 6 · KaTeX · Mermaid</div></div>
      <div class="field-row"><label>自动快照</label><div>${state.autoSnapshotMinutes > 0 ? `每 ${state.autoSnapshotMinutes} 分钟` : '已关闭'}</div></div>
      <div class="field-row"><label>更新</label><div>
        <button type="button" class="btn-secondary" data-action="check-update" style="height:28px;padding:0 10px;font-size:12px">检查更新</button>
      </div></div>
      <p class="desc" style="margin-top:10px">菜单「检查更新」会对比当前版本与 GitHub Releases；${state.platform === 'windows' ? '有新版本可在软件内下载安装。' : '有新版本可一键前往 Releases 页面下载对应系统安装包。'}</p>`;
  }

  return `
  <div class="settings-overlay" data-settings-overlay>
    <div class="settings-card">
      <div class="settings-top">
        <div class="brand-mark">${hatSvg(11)}</div>
        <div style="font-size:12px">设置</div>
        <button class="icon-btn" type="button" data-action="close-settings" style="margin-left:auto">✕</button>
      </div>
      <div class="settings-body">
        <div class="settings-nav">${nav}<div class="version">MahoDown v${__APP_VERSION__}<br />build ${__BUILD_TIME__}</div></div>
        <div class="settings-content">${content}</div>
      </div>
    </div>
  </div>`;
}

function renderHistoryOverlayHtml(): string {
  return `
  <div class="settings-overlay" data-history-overlay>
    <div class="settings-card" style="height:min(560px,90vh);width:min(760px,96vw)">
      <div class="settings-top">
        <div class="brand-mark">${hatSvg(11)}</div>
        <div style="font-size:12px">版本历史</div>
        <button class="icon-btn" type="button" data-action="close-history" style="margin-left:auto">✕</button>
      </div>
      <div style="padding:16px;overflow:auto;flex:1">
        ${renderHistoryListPanel().replace('<h2>版本历史</h2>', '')}
      </div>
    </div>
  </div>`;
}

function renderPaletteListHtml(items: PaletteItem[]): string {
  if (!items.length) {
    return '<div style="padding:14px;text-align:center;font-size:12px;color:var(--muted)">无匹配命令</div>';
  }
  const idx = Math.max(0, Math.min(state.paletteActiveIndex, items.length - 1));
  state.paletteActiveIndex = idx;
  return items
    .map(
      (item, index) => `
      <button class="palette-item ${index === idx ? 'active' : ''}" type="button" data-palette-run="${item.id}" data-palette-idx="${index}">
        ${escapeHtml(item.label)}
        <span class="kbd">${item.kbd ? escapeHtml(modKey(item.kbd)) : ''}</span>
      </button>`
    )
    .join('');
}

function renderPaletteHtml(items: PaletteItem[]): string {
  return `
  <div class="palette" data-palette>
    <div class="palette-card">
      <div class="palette-input">
        <span style="color:var(--acc-b)">✦</span>
        <input data-palette-input placeholder="输入命令…（↑/↓ 选择 · Enter 执行）" value="${escapeHtml(state.paletteQuery)}" />
        <span class="kbd">Esc</span>
      </div>
      <div class="palette-list" data-palette-list style="padding:5px;max-height:360px;overflow:auto">
        ${renderPaletteListHtml(items)}
      </div>
    </div>
  </div>`;
}

function renderUpdateDialogHtml(): string {
  const info = state.updateDialog;
  if (!info) return '';
  const title = info.updateAvailable
    ? '发现新版本'
    : info.configured === false
      ? '更新未配置'
      : '检查更新';
  const current = info.currentVersion || __APP_VERSION__;
  const latest = info.latestVersion || '';
  const cmp = latest && info.updateAvailable ? '可更新' : latest ? '已是最新' : '';
  const verLine = `<div class="update-ver">当前 <strong>v${escapeHtml(current)}</strong>${
    latest ? `　→　最新 <strong>v${escapeHtml(latest)}</strong>` : ''
  }${cmp ? `　·　${cmp}` : ''}</div>`;
  const notes = (info.notes || '').trim();
  const notesHtml = notes
    ? `<pre class="update-notes">${escapeHtml(notes.slice(0, 1200))}${notes.length > 1200 ? '…' : ''}</pre>`
    : '';
  const browserUrl = info.downloadUrl || info.htmlUrl || info.releasesUrl || '';

  return `
  <div class="update-overlay" data-update-overlay>
    <div class="update-card" role="dialog" aria-label="检查更新">
      <div class="update-top">
        <div class="brand-mark">${hatSvg(11)}</div>
        <div class="update-title">${escapeHtml(title)}</div>
        <button class="icon-btn" type="button" data-update-close style="margin-left:auto">✕</button>
      </div>
      <p class="update-msg">${escapeHtml(info.message || '')}</p>
      ${verLine}
      ${notesHtml}
      <div class="update-actions">
        ${info.updateAvailable && info.canAutoInstall !== false ? `<button type="button" class="btn-primary" data-update-apply>立即更新</button>` : ''}
        ${
          browserUrl
            ? `<button type="button" class="${info.updateAvailable && info.canAutoInstall !== false ? 'btn-secondary' : 'btn-primary'}" data-update-open="${escapeHtml(browserUrl)}">${info.updateAvailable ? '前往 Releases 下载' : '打开 Releases'}</button>`
            : ''
        }
        <button type="button" class="btn-secondary" data-update-close>关闭</button>
      </div>
    </div>
  </div>`;
}

/**
 * Re-render ONLY `[data-overlay-slot]`. The live editor DOM is never touched.
 */
export function renderOverlays(): void {
  const host = overlayHost();
  if (!host || !depsRef) return;

  const html = [
    state.settingsOpen ? renderSettingsHtml() : '',
    state.paletteOpen ? renderPaletteHtml(depsRef.getPaletteItems()) : '',
    state.historyOpen ? renderHistoryOverlayHtml() : '',
    state.updateDialog ? renderUpdateDialogHtml() : ''
  ]
    .filter(Boolean)
    .join('');

  host.innerHTML = html;
  bindOverlayEvents(host);
}

function bindOverlayEvents(host: HTMLElement): void {
  if (!depsRef) return;
  const deps = depsRef;

  const collectHostFields = () => {
    host.querySelectorAll<HTMLInputElement>('[data-host-field]').forEach((input) => {
      const key = input.dataset.hostField;
      if (key) setHostField(state.defaultHost, key, input.value);
    });
  };

  // Backdrop clicks
  host.querySelector('[data-settings-overlay]')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      state.settingsOpen = false;
      renderOverlays();
    }
  });
  host.querySelector('[data-history-overlay]')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      state.historyOpen = false;
      renderOverlays();
    }
  });
  host.querySelector('[data-palette]')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      state.paletteOpen = false;
      renderOverlays();
    }
  });
  host.querySelector('[data-update-overlay]')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      state.updateDialog = null;
      renderOverlays();
    }
  });

  // Settings tabs
  host.querySelectorAll<HTMLElement>('[data-settings-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      state.settingsTab = el.dataset.settingsTab as SettingsTab;
      if (state.settingsTab === 'history') {
        void deps.loadHistory().then(() => renderOverlays());
      } else {
        renderOverlays();
      }
    });
  });

  // Theme preference & Atmosphere / Fonts inside Settings
  host.querySelectorAll<HTMLElement>('[data-theme-pref]').forEach((el) => {
    el.addEventListener('click', () => {
      const pref = el.dataset.themePref as 'system' | 'light' | 'dark';
      deps.setThemePreference(pref);
      renderOverlays();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-atmosphere]').forEach((el) => {
    el.addEventListener('click', () => {
      const atm = el.dataset.atmosphere as AtmospherePreset;
      deps.setAtmosphere(atm);
      renderOverlays();
    });
  });

  host.querySelector<HTMLSelectElement>('[data-setting-prose-font]')?.addEventListener('change', (e) => {
    state.proseFont = (e.target as HTMLSelectElement).value as ProseFontPreset;
    deps.applyTheme();
    void deps.persistSettings();
  });

  host.querySelector<HTMLSelectElement>('[data-setting-mono-font]')?.addEventListener('change', (e) => {
    state.monoFont = (e.target as HTMLSelectElement).value as MonoFontPreset;
    deps.applyTheme();
    void deps.persistSettings();
  });

  // Image host cards
  host.querySelectorAll<HTMLElement>('[data-host]').forEach((el) => {
    el.addEventListener('click', () => {
      state.defaultHost = el.dataset.host ?? 'local';
      void deps.persistSettings();
      deps.updateStatusbarHost();
      renderOverlays();
      deps.showToast(
        `默认图床：${HOSTS.find((h) => h.id === state.defaultHost)?.title ?? state.defaultHost}`
      );
    });
  });

  // AI presets
  host.querySelectorAll<HTMLElement>('[data-ai-preset]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.aiPreset ?? '';
      const p = AI_PRESETS[id];
      if (!p) return;
      state.aiBaseUrl = p.baseUrl;
      state.aiModel = p.model;
      const base = host.querySelector<HTMLInputElement>('[data-ai-base]');
      const model = host.querySelector<HTMLInputElement>('[data-ai-model]');
      if (base) base.value = p.baseUrl;
      if (model) model.value = p.model;
      deps.showToast(
        id === 'ollama' ? '已填入 Ollama 本地预设（无需 Key）' : `已填入 ${id} 预设，请填写 Key 后保存`
      );
    });
  });

  // Export buttons
  host.querySelectorAll<HTMLElement>('[data-export]').forEach((el) => {
    el.addEventListener('click', () => {
      const format = el.dataset.export as 'html' | 'pdf' | 'word' | 'png';
      state.settingsOpen = false;
      renderOverlays();
      void deps.exportDocument(format);
    });
  });

  // History restore & diff
  host.querySelectorAll<HTMLElement>('[data-restore]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.restore;
      if (id) void deps.restoreSnapshot(id);
    });
  });

  host.querySelectorAll<HTMLElement>('[data-history-diff]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.historyDiff;
      if (!id) return;
      void (async () => {
        try {
          const result = await sendBridgeRequest<{ markdown: string }>('history:load', {
            id,
            filePath: state.filePath ?? null
          });
          state.historyDiffId = id;
          state.historyDiffText = result.markdown ?? '';
          renderOverlays();
        } catch (error) {
          deps.showToast(error instanceof Error ? error.message : '读取快照失败');
        }
      })();
    });
  });

  // Update dialog actions
  host.querySelectorAll<HTMLElement>('[data-update-close]').forEach((el) => {
    el.addEventListener('click', () => {
      state.updateDialog = null;
      renderOverlays();
    });
  });
  host.querySelectorAll<HTMLElement>('[data-update-open]').forEach((el) => {
    el.addEventListener('click', () => {
      const url = el.dataset.updateOpen;
      if (url) void deps.openExternalUrl(url);
    });
  });
  host.querySelectorAll<HTMLElement>('[data-update-apply]').forEach((el) => {
    el.addEventListener('click', () => void deps.applyInAppUpdate());
  });

  // Palette incremental filtering + keyboard navigation (never re-creates input → IME safe!)
  const paletteInput = host.querySelector<HTMLInputElement>('[data-palette-input]');
  const paletteList = host.querySelector<HTMLElement>('[data-palette-list]');
  const bindPaletteClicks = () => {
    paletteList?.querySelectorAll<HTMLElement>('[data-palette-run]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.paletteRun;
        const item = deps.getPaletteItems().find((x) => x.id === id);
        state.paletteOpen = false;
        renderOverlays();
        item?.run();
      });
    });
  };
  bindPaletteClicks();

  if (paletteInput && paletteList) {
    const refreshList = () => {
      state.paletteQuery = paletteInput.value;
      state.paletteActiveIndex = 0;
      paletteList.innerHTML = renderPaletteListHtml(deps.getPaletteItems());
      bindPaletteClicks();
    };
    paletteInput.addEventListener('input', (event) => {
      if (!(event as InputEvent).isComposing) refreshList();
    });
    paletteInput.addEventListener('compositionend', () => refreshList());
    paletteInput.addEventListener('keydown', (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      const items = deps.getPaletteItems();
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (items.length) {
          state.paletteActiveIndex = (state.paletteActiveIndex + 1) % items.length;
          paletteList.innerHTML = renderPaletteListHtml(items);
          bindPaletteClicks();
          paletteList.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (items.length) {
          state.paletteActiveIndex = (state.paletteActiveIndex - 1 + items.length) % items.length;
          paletteList.innerHTML = renderPaletteListHtml(items);
          bindPaletteClicks();
          paletteList.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
        }
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const picked = items[state.paletteActiveIndex] ?? items[0];
        if (picked) {
          state.paletteOpen = false;
          renderOverlays();
          picked.run();
        }
      }
    });
  }

  // Buttons with data-action inside overlays
  host.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => {
    el.addEventListener('click', () => {
      const action = el.dataset.action;
      if (action === 'close-settings') {
        state.settingsOpen = false;
        renderOverlays();
      } else if (action === 'close-history') {
        state.historyOpen = false;
        renderOverlays();
      } else if (action === 'check-update') {
        void deps.checkForUpdates();
      } else if (action === 'print-doc') {
        state.settingsOpen = false;
        renderOverlays();
        void deps.printDocument();
      } else if (action === 'format-cjk-now') {
        deps.formatCurrentCjkSpacing();
      } else if (action === 'toggle-typewriter') {
        state.typewriterMode = !state.typewriterMode;
        deps.applyEditorPreferences();
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'toggle-spotlight') {
        state.focusSpotlight = !state.focusSpotlight;
        deps.applyEditorPreferences();
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'cleanup-unused-images') {
        void deps.cleanupUnusedLocalImages();
      } else if (action === 'save-editor-settings') {
        const font = host.querySelector<HTMLInputElement>('[data-setting-font]');
        const line = host.querySelector<HTMLInputElement>('[data-setting-line]');
        const snap = host.querySelector<HTMLInputElement>('[data-setting-snapshot]');
        const scale = host.querySelector<HTMLSelectElement>('[data-setting-ui-scale]');
        const lineWidth = host.querySelector<HTMLSelectElement>('[data-setting-line-width]');
        const defaultMode = host.querySelector<HTMLSelectElement>('[data-setting-default-mode]');
        const autoSaveSel = host.querySelector<HTMLSelectElement>('[data-setting-autosave]');
        const fontSize = Number(font?.value ?? state.fontSize);
        const lineHeight = Number(line?.value ?? state.lineHeight);
        const autoSnapshotMinutes = Number(snap?.value ?? state.autoSnapshotMinutes);
        const uiScale = Number(scale?.value ?? state.uiScale);
        if (fontSize >= 12 && fontSize <= 24) state.fontSize = fontSize;
        if (lineHeight >= 1.2 && lineHeight <= 2.4) {
          state.lineHeight = Math.round(lineHeight * 10) / 10;
        }
        if (autoSnapshotMinutes >= 0 && autoSnapshotMinutes <= 240) {
          state.autoSnapshotMinutes = Math.round(autoSnapshotMinutes);
        }
        if (uiScale >= 0.85 && uiScale <= 1.3) state.uiScale = uiScale;
        if (
          lineWidth?.value === 'narrow' ||
          lineWidth?.value === 'standard' ||
          lineWidth?.value === 'full'
        ) {
          state.lineWidth = lineWidth.value;
        }
        if (
          defaultMode?.value === 'src' ||
          defaultMode?.value === 'split' ||
          defaultMode?.value === 'rich'
        ) {
          state.defaultMode = defaultMode.value as EditorMode;
        }
        if (
          autoSaveSel?.value === 'off' ||
          autoSaveSel?.value === 'afterDelay' ||
          autoSaveSel?.value === 'onBlur'
        ) {
          state.autoSaveMode = autoSaveSel.value as AutoSaveMode;
        }
        deps.applyTheme();
        deps.applyEditorPreferences();
        deps.scheduleAutoSnapshot();
        void deps
          .persistSettings()
          .then(() => deps.showToast('编辑器设置已保存'))
          .catch(() => deps.showToast('设置保存失败'));
        renderOverlays();
      } else if (action === 'toggle-auto-pair') {
        state.autoPairBrackets = !state.autoPairBrackets;
        deps.applyEditorPreferences();
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'toggle-expand-md') {
        state.expandMarkdownOnCaret = !state.expandMarkdownOnCaret;
        deps.applyEditorPreferences();
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'toggle-strip-paste') {
        state.stripPasteFormatting = !state.stripPasteFormatting;
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'toggle-auto-space') {
        state.autoSpaceCjk = !state.autoSpaceCjk;
        deps.applyEditorPreferences();
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'save-ai') {
        const base = host.querySelector<HTMLInputElement>('[data-ai-base]');
        const model = host.querySelector<HTMLInputElement>('[data-ai-model]');
        const key = host.querySelector<HTMLInputElement>('[data-ai-key]');
        if (base) state.aiBaseUrl = base.value.trim() || state.aiBaseUrl;
        if (model) state.aiModel = model.value.trim() || state.aiModel;
        if (key && key.value && key.value !== '********') {
          state.aiApiKey = key.value.trim();
          state.hasAiKey = true;
        }
        void deps
          .persistSettings()
          .then(() => {
            deps.showToast('AI 配置已保存');
            return deps.loadSettings();
          })
          .then(() => renderOverlays())
          .catch(() => deps.showToast('保存失败'));
      } else if (action === 'ai-test') {
        void (async () => {
          try {
            const base = host.querySelector<HTMLInputElement>('[data-ai-base]');
            const model = host.querySelector<HTMLInputElement>('[data-ai-model]');
            const key = host.querySelector<HTMLInputElement>('[data-ai-key]');
            if (base) state.aiBaseUrl = base.value.trim() || state.aiBaseUrl;
            if (model) state.aiModel = model.value.trim() || state.aiModel;
            if (key && key.value && key.value !== '********') {
              state.aiApiKey = key.value.trim();
            }
            await deps.persistSettings();
            const result = await sendBridgeRequest<{ content: string }>('ai:complete', {
              action: 'polish',
              text: '你好，世界。',
              context: ''
            });
            deps.showToast(
              result.content ? `连接成功：${result.content.slice(0, 40)}…` : '连接成功'
            );
          } catch (error) {
            deps.showToast(error instanceof Error ? error.message : '测试失败');
          }
        })();
      } else if (action === 'ai-polish') {
        state.settingsOpen = false;
        renderOverlays();
        void deps.runAiAction('polish');
      } else if (action === 'save-host') {
        void (async () => {
          collectHostFields();
          const cfg = hostConfig(state.defaultHost);
          if (
            state.defaultHost === 'github' ||
            state.defaultHost === 'smms' ||
            state.defaultHost === 'custom'
          ) {
            await deps.persistSecret(state.defaultHost, 'secret', cfg.token ?? '');
          }
          if (state.defaultHost === 's3') {
            await deps.persistSecret('s3', 'secret', cfg.secretKey ?? '');
            await deps.persistSecret('s3', 'accessKey', cfg.accessKey ?? '');
          }
          await deps.persistSettings();
          deps.showToast('图床配置已保存');
        })();
      } else if (action === 'test-host') {
        void (async () => {
          collectHostFields();
          const cfg = hostConfig(state.defaultHost);
          if (
            state.defaultHost === 'github' ||
            state.defaultHost === 'smms' ||
            state.defaultHost === 'custom'
          ) {
            await deps.persistSecret(state.defaultHost, 'secret', cfg.token ?? '');
          }
          if (state.defaultHost === 's3') {
            await deps.persistSecret('s3', 'secret', cfg.secretKey ?? '');
            await deps.persistSecret('s3', 'accessKey', cfg.accessKey ?? '');
          }
          await deps.persistSettings();
          try {
            const result = await sendBridgeRequest<{ ok: boolean; message: string }>(
              'provider:testConnection',
              { hostId: state.defaultHost }
            );
            const el = host.querySelector<HTMLElement>('[data-host-test]');
            if (el) {
              el.textContent = `${result.ok ? '✦' : '×'} ${result.message}`;
              el.style.color = result.ok ? 'var(--ok)' : 'var(--danger)';
            }
          } catch (error) {
            deps.showToast(error instanceof Error ? error.message : '测试失败');
          }
        })();
      } else if (action === 'toggle-paste-upload') {
        state.pasteUploadImages = !state.pasteUploadImages;
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'toggle-keep-local') {
        state.keepLocalOnUploadFailure = !state.keepLocalOnUploadFailure;
        void deps.persistSettings();
        renderOverlays();
      } else if (action === 'save-snapshot') {
        void deps.saveHistorySnapshot('manual');
      } else if (action === 'refresh-history') {
        void deps.loadHistory().then(() => renderOverlays());
      }
    });
  });
}
