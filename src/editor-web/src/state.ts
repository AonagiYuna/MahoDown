import { isZh, tr, type LangPref, type UiLang } from './i18n';

export type EditorMode = 'src' | 'split' | 'rich';
export type PlatformName = 'windows' | 'linux' | 'macos';

export type AtmospherePreset = 'default' | 'sepia' | 'forest' | 'aurora';
export type ProseFontPreset = 'sans' | 'serif' | 'kai';
export type MonoFontPreset = 'cascadia' | 'jetbrains' | 'consolas' | 'fira';
export type AutoSaveMode = 'off' | 'afterDelay' | 'onBlur';

export type SettingsTab =
  | 'general'
  | 'editor'
  | 'theme'
  | 'ai'
  | 'image'
  | 'export'
  | 'plugins'
  | 'shortcuts'
  | 'history';

export type RecentItem = { filePath: string; fileName: string; lastWriteTime: string };
export type HostConfigs = Record<string, Record<string, string>>;

export type SnapshotItem = {
  id: string;
  targetFilePath?: string | null;
  createdAt: string;
  wordCount: number;
  kind: string;
};

export type DirEntry = {
  kind: 'dir' | 'file';
  name: string;
  path: string;
  children?: DirEntry[];
};

export type DocTab = {
  id: string;
  filePath?: string;
  title: string;
  markdown: string;
  lastSavedMarkdown: string;
  isDirty: boolean;
  lastSavedAt?: string;
};

export type UpdateCheckResult = {
  ok?: boolean;
  configured?: boolean;
  canAutoInstall?: boolean;
  currentVersion?: string;
  latestVersion?: string;
  updateAvailable?: boolean;
  message?: string;
  htmlUrl?: string;
  downloadUrl?: string | null;
  notes?: string;
  repoUrl?: string;
  releasesUrl?: string;
  releaseName?: string;
  tagName?: string;
};

export type SettingsPayload = {
  defaultImageHost?: string;
  imageHostConfigs?: HostConfigs;
  pasteUploadImages?: boolean;
  keepLocalOnUploadFailure?: boolean;
  theme?: string;
  defaultMode?: string;
  fontSize?: number;
  lineHeight?: number;
  autoSnapshotMinutes?: number;
  uiScale?: number;
  lineWidth?: string;
  autoPairBrackets?: boolean;
  expandMarkdownOnCaret?: boolean;
  stripPasteFormatting?: boolean;
  autoSpaceCjk?: boolean;
  aiBaseUrl?: string;
  aiModel?: string;
  aiApiKey?: string;
  hasAiKey?: boolean;
  atmosphere?: string;
  proseFont?: string;
  monoFont?: string;
  autoSaveMode?: string;
  autoSaveDelayMs?: number;
  typewriterMode?: boolean;
  focusSpotlight?: boolean;
  sidebarWidth?: number;
  language?: string;
};

export type AiChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type ExternalConflict = {
  filePath: string;
  diskMarkdown: string;
};

export type PendingRecovery = {
  filePath?: string | null;
  markdown: string;
  savedAt?: string;
};

export type AppState = {
  platform: PlatformName;
  languagePreference: LangPref;
  systemLocale: UiLang | null;
  view: 'welcome' | 'editor';
  mode: EditorMode;
  focus: boolean;
  theme: 'light' | 'dark';
  atmosphere: AtmospherePreset;
  proseFont: ProseFontPreset;
  monoFont: MonoFontPreset;
  typewriterMode: boolean;
  focusSpotlight: boolean;
  sessionStartWords: number;
  focusTimerRunning: boolean;
  focusTimerSeconds: number;
  markdown: string;
  filePath?: string;
  isDirty: boolean;
  isReady: boolean;
  tabs: DocTab[];
  activeTabId: string;
  sidebarTab: 'outline' | 'files';
  sidebarWidth: number;
  outlineFilter: string;
  collapsedHeadings: Set<number>;
  dirPath: string | null;
  dirName: string;
  dirEntries: DirEntry[];
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  paletteOpen: boolean;
  paletteQuery: string;
  paletteActiveIndex: number;
  toast: string;
  recent: RecentItem[];
  defaultHost: string;
  hostConfigs: HostConfigs;
  pasteUploadImages: boolean;
  keepLocalOnUploadFailure: boolean;
  historyOpen: boolean;
  historyItems: SnapshotItem[];
  captionInset: number;
  uploading: boolean;
  menuOpen: boolean;
  showOutline: boolean;
  showStatus: boolean;
  themePreference: 'system' | 'light' | 'dark';
  fontSize: number;
  lineHeight: number;
  autoSnapshotMinutes: number;
  autoSaveMode: AutoSaveMode;
  autoSaveDelayMs: number;
  uiScale: number;
  lineWidth: 'narrow' | 'standard' | 'full';
  defaultMode: EditorMode;
  autoPairBrackets: boolean;
  expandMarkdownOnCaret: boolean;
  stripPasteFormatting: boolean;
  autoSpaceCjk: boolean;
  lastSavedAt?: string;
  cursorLine: number;
  cursorCol: number;
  selectedChars: number;
  searchOpen: boolean;
  searchQuery: string;
  searchReplace: boolean;
  replaceQuery: string;
  searchIndex: number;
  searchCase: boolean;
  searchWholeWord: boolean;
  searchRegex: boolean;
  searchListOpen: boolean;
  historyDiffId?: string;
  historyDiffText?: string;
  aiBaseUrl: string;
  aiModel: string;
  aiApiKey: string;
  hasAiKey: boolean;
  aiBusy: boolean;
  aiPanelOpen: boolean;
  aiChat: AiChatMessage[];
  aiChatBusy: boolean;
  aiStreamText: string;
  aiStreamReceivingDoc: boolean;
  aiChatModel: string;
  aiPendingDoc: string | null;
  aiChatInput: string;
  updateDialog: UpdateCheckResult | null;
  externalConflict: ExternalConflict | null;
  pendingRecovery: PendingRecovery | null;
  splitRatio: number;
};

export function defaultMarkdown(): string {
  return isZh()
    ? `# MahoDown

小巧精致的 Markdown 编辑器。

- 源码 / 分屏 / 富文本
- 图床与本地图片
- 专注写作

开始写下你的第一段文字吧。
`
    : `# MahoDown

A lightweight, refined Markdown editor.

- Source / Split / Rich modes
- Image hosts & local assets
- Focused writing

Start writing your first paragraph here.
`;
}

export function blankDocumentMarkdown(): string {
  return isZh() ? '# 未命名文档\n\n开始书写…\n' : '# Untitled\n\nStart writing…\n';
}

export type HostMeta = {
  id: 'local' | 'github' | 'picgo' | 's3' | 'smms' | 'custom';
  title: string;
  desc: string;
};

export function getHosts(): HostMeta[] {
  return [
    { id: 'local', title: tr('本地相对路径', 'Local Relative'), desc: tr('拷贝到 ./img 目录', 'Copy to ./img folder') },
    { id: 'github', title: 'GitHub', desc: tr('仓库 + jsDelivr CDN', 'Repo + jsDelivr CDN') },
    { id: 'picgo', title: 'PicGo', desc: tr('调用本机 PicGo', 'Local PicGo server') },
    { id: 's3', title: tr('对象存储', 'S3 / Object Storage'), desc: 'OSS · COS · S3' },
    { id: 'smms', title: 'SM.MS', desc: tr('免费图床', 'Free image host') },
    { id: 'custom', title: tr('自定义 API', 'Custom API'), desc: tr('POST 表单/JSON', 'POST Form / JSON') }
  ];
}

export function getAtmospheres(): Array<{
  id: AtmospherePreset;
  title: string;
  desc: string;
  swatch: string;
  preferredTheme?: 'light' | 'dark';
}> {
  return [
    {
      id: 'default',
      title: tr('宣纸 / 午夜', 'Paper / Midnight'),
      desc: tr('跟随明暗经典配色', 'Classic light & dark palette'),
      swatch: 'linear-gradient(135deg,#fbfaf8 50%,#16171b 50%)'
    },
    {
      id: 'sepia',
      title: tr('暖羊皮纸', 'Warm Sepia'),
      desc: tr('柔和复古护眼茶色', 'Soft vintage warm paper'),
      swatch: 'linear-gradient(135deg,#f5ecd7,#d9c39b)',
      preferredTheme: 'light'
    },
    {
      id: 'forest',
      title: tr('森雾护眼', 'Forest Mist'),
      desc: tr('低疲劳青绿纸面', 'Low-fatigue sage paper'),
      swatch: 'linear-gradient(135deg,#eef5ef,#9bc3ad)',
      preferredTheme: 'light'
    },
    {
      id: 'aurora',
      title: tr('极光紫夜', 'Aurora Night'),
      desc: tr('深邃暗夜呼吸光晕', 'Deep nocturnal ambient glow'),
      swatch: 'linear-gradient(135deg,#151428,#6b5be2,#3794c9)',
      preferredTheme: 'dark'
    }
  ];
}

export const AI_PRESETS: Record<string, { baseUrl: string; model: string }> = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  moonshot: { baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5' }
};

export function detectPlatform(): PlatformName {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'windows';
}

export const state: AppState = {
  platform: detectPlatform(),
  languagePreference: 'auto',
  systemLocale: null,
  view: 'welcome',
  mode: 'rich',
  focus: false,
  theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  atmosphere: 'default',
  proseFont: 'sans',
  monoFont: 'cascadia',
  typewriterMode: false,
  focusSpotlight: false,
  sessionStartWords: 0,
  focusTimerRunning: false,
  focusTimerSeconds: 0,
  markdown: defaultMarkdown(),
  isDirty: false,
  isReady: false,
  tabs: [],
  activeTabId: '',
  sidebarTab: 'outline',
  sidebarWidth: 210,
  outlineFilter: '',
  collapsedHeadings: new Set<number>(),
  dirPath: null,
  dirName: '',
  dirEntries: [],
  settingsOpen: false,
  settingsTab: 'image',
  paletteOpen: false,
  paletteQuery: '',
  paletteActiveIndex: 0,
  toast: '',
  recent: [],
  defaultHost: 'local',
  hostConfigs: {},
  pasteUploadImages: true,
  keepLocalOnUploadFailure: true,
  historyOpen: false,
  historyItems: [],
  captionInset: 0,
  uploading: false,
  menuOpen: false,
  showOutline: true,
  showStatus: true,
  themePreference: 'system',
  fontSize: 15,
  lineHeight: 1.9,
  autoSnapshotMinutes: 30,
  autoSaveMode: 'afterDelay',
  autoSaveDelayMs: 1500,
  uiScale: 1,
  lineWidth: 'standard',
  defaultMode: 'rich',
  autoPairBrackets: true,
  expandMarkdownOnCaret: true,
  stripPasteFormatting: true,
  autoSpaceCjk: false,
  cursorLine: 1,
  cursorCol: 1,
  selectedChars: 0,
  searchOpen: false,
  searchQuery: '',
  searchReplace: false,
  replaceQuery: '',
  searchIndex: 0,
  searchCase: false,
  searchWholeWord: false,
  searchRegex: false,
  searchListOpen: false,
  aiBaseUrl: 'https://api.deepseek.com/v1',
  aiModel: 'deepseek-chat',
  aiApiKey: '',
  hasAiKey: false,
  aiBusy: false,
  aiPanelOpen: false,
  aiChat: [],
  aiChatBusy: false,
  aiStreamText: '',
  aiStreamReceivingDoc: false,
  aiChatModel: '',
  aiPendingDoc: null,
  aiChatInput: '',
  updateDialog: null,
  externalConflict: null,
  pendingRecovery: null,
  splitRatio: 0.5
};

export function isMac(): boolean {
  return state.platform === 'macos';
}

/** Format shortcut strings using native platform modifier (`⌘` on macOS, `Ctrl+` on Windows/Linux). */
export function modKey(shortcut: string): string {
  if (!isMac()) return shortcut;
  return shortcut
    .replace(/Ctrl\+Shift\+/g, '⇧⌘')
    .replace(/Ctrl\+/g, '⌘');
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatRelative(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return tr('刚刚', 'just now');
  if (diff < 3_600_000) {
    const mins = Math.floor(diff / 60_000);
    return isZh() ? `${mins} 分钟前` : `${mins}m ago`;
  }
  if (diff < 86_400_000) {
    const hrs = Math.floor(diff / 3_600_000);
    return isZh() ? `${hrs} 小时前` : `${hrs}h ago`;
  }
  if (diff < 172_800_000) return tr('昨天', 'yesterday');
  return isZh()
    ? `${date.getMonth() + 1} 月 ${date.getDate()} 日`
    : `${date.toLocaleString('en-US', { month: 'short' })} ${date.getDate()}`;
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function formatTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function kindLabel(kind: string): string {
  if (kind === 'manual-save') return tr('保存时快照', 'Saved snapshot');
  if (kind === 'manual') return tr('手动快照', 'Manual snapshot');
  if (kind === 'auto') return tr('自动快照', 'Auto snapshot');
  return kind || tr('快照', 'Snapshot');
}

export function fileNameFromPath(path?: string): string {
  const fallback = tr('未命名.md', 'Untitled.md');
  if (!path) return fallback;
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || fallback;
}

export function fileName(): string {
  return fileNameFromPath(state.filePath);
}

export function isLocalAiEndpoint(baseUrl: string): boolean {
  const lower = baseUrl.trim().toLowerCase();
  return (
    lower.includes('://127.0.0.1') ||
    lower.includes('://localhost') ||
    lower.includes('://[::1]') ||
    lower.includes('://0.0.0.0')
  );
}

export function hostConfig(hostId: string): Record<string, string> {
  return state.hostConfigs[hostId] ?? {};
}

export function setHostField(hostId: string, key: string, value: string): void {
  state.hostConfigs = {
    ...state.hostConfigs,
    [hostId]: {
      ...hostConfig(hostId),
      [key]: value
    }
  };
}

export function hatSvg(size = 24): string {
  if (size <= 12) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"><path d="M2.8 16.8c3-1.5 6.3-2.3 9.2-2.3s6.2.8 9.2 2.3"/><path d="M8.9 14.7C9.4 10.8 10.4 7.3 12.3 4.9"/><path d="M15.1 14.7c-.2-2.4-.5-4.2-1.3-6.1"/><path d="M12.3 4.9c.3 1.6 1.5 1.9 3.4 1.2-.8 1.4-.5 2.2.9 2.7-1.5.3-2.4-.1-2.8-.7"/></svg>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="M2.8 16.8c3-1.5 6.3-2.3 9.2-2.3s6.2.8 9.2 2.3" stroke="#ffffff" stroke-width="1.7"/><path d="M8.9 14.7C9.4 10.8 10.4 7.3 12.3 4.9" stroke="#ffffff" stroke-width="1.7"/><path d="M15.1 14.7c-.2-2.4-.5-4.2-1.3-6.1" stroke="#ffffff" stroke-width="1.7"/><path d="M12.3 4.9c.3 1.6 1.5 1.9 3.4 1.2-.8 1.4-.5 2.2.9 2.7-1.5.3-2.4-.1-2.8-.7" stroke="#ffffff" stroke-width="1.7"/><path d="M8.4 12.5c2.4.9 5 .9 7.2.1" stroke="#e4dcff" stroke-width="1.5"/><line x1="16.7" y1="9.2" x2="17.1" y2="11" stroke="#ffd98a" stroke-width="1.2"/><circle cx="17.3" cy="12.4" r="1.3" stroke="#ffd98a" stroke-width="1.2"/></svg>`;
}

export function bookSvg(): string {
  return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M12 6.5C9.5 5 6.5 5 4.5 5.8V18c2-.8 5-.8 7.5.7 2.5-1.5 5.5-1.5 7.5-.7V5.8C17.5 5 14.5 5 12 6.5Z"/><line x1="12" y1="6.5" x2="12" y2="18.7"/></svg>`;
}
