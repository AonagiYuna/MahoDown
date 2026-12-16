import './styles/app.css';
import './styles/code-theme.css';
import { sendBridgeRequest } from './bridge';
import type { RichEditor } from './editor/rich';
import type { SourceEditor } from './editor/source';
import {
  countWords,
  estimateReadMinutes,
  extractOutline,
  formatCjkSpacing,
  hydrateMath,
  normalizeMarkdown,
  preloadHighlight,
  renderPreviewHtml,
  toStorageMarkdown
} from './editor/markdown';
import { patchPreviewBlocks } from './editor/domPatch';
import { bindMermaidZoom, hydrateMermaid } from './editor/mermaid';
import {
  clearAssetCache,
  collapseAssetUrls,
  expandImagesForDisplay,
  hydratePreviewImages,
  readAssetDataUrl
} from './editor/assets';
import {
  appendImageMarkdown,
  escapeImageAlt,
  firstImageFile,
  uploadImageFile
} from './imageUpload';
import {
  isZh,
  setLangPreference,
  setSystemLocale,
  syncDocumentLang,
  tr,
  type LangPref,
  type UiLang
} from './i18n';
import {
  blankDocumentMarkdown,
  bookSvg,
  escapeHtml,
  fileName,
  fileNameFromPath,
  formatRelative,
  formatTimer,
  getAtmospheres,
  getHosts,
  hatSvg,
  modKey,
  state,
  type AtmospherePreset,
  type AutoSaveMode,
  type DocTab,
  type EditorMode,
  type MonoFontPreset,
  type PendingRecovery,
  type PlatformName,
  type ProseFontPreset,
  type RecentItem,
  type SettingsPayload,
  type SnapshotItem,
  type UpdateCheckResult
} from './state';
import { askUnsavedChanges } from './ui/confirm';
import {
  initAiPanel,
  openAiPanel,
  renderAiPanelSlot,
  renderDiffHtml,
  resetAiSession,
  runAiAction,
  toggleAiPanel
} from './ui/aiPanel';
import {
  closeFindBar,
  ensureFindBar,
  findStep,
  initFindBar,
  openFindBar,
  runFind
} from './ui/findBar';
import { initOverlays, renderOverlays, type PaletteItem } from './ui/overlays';
import {
  bindSidebarShellEvents,
  initSidebar,
  pickWorkspaceFolder,
  refreshDirectoryTree,
  renderSidebar,
  renderSidebarBody
} from './ui/sidebar';
import { bindTabBarEvents, initTabBar, renderTabBar } from './ui/tabs';

const appRoot = document.querySelector<HTMLElement>('#app');
if (!appRoot) {
  throw new Error('App root missing');
}
const app = appRoot;

let rich: RichEditor | undefined;
let richRoot: HTMLElement | undefined;
let source: SourceEditor | undefined;
let sourceRoot: HTMLElement | undefined;
let suppressRichChange = false;
let suppressSourceChange = false;
let toastTimer = 0;
let toastHideTimer = 0;
let themeTransitionTimer = 0;
let menuAnimSeq = 0;
let splitAnchorsInvalidate: (() => void) | null = null;
let dirtyQueued = false;
let saveInFlight = false;
let suppressDirtyUntil = 0;
let richContentToken = 0;
let autoSnapshotTimer = 0;
let autoSaveTimer = 0;
let recoveryTimer = 0;
let focusTickTimer = 0;
let outlineRefreshTimer = 0;
let previewRefreshTimer = 0;
let lastSavedMarkdown = normalizeMarkdown('');
let windowMaximized = false;
let lastLayoutView: 'welcome' | 'editor' | null = null;
let mountedView: 'welcome' | 'editor' | null = null;
let cleanupStageListeners: (() => void) | null = null;
let closeGuardInFlight = false;
let tabSeq = 0;

// ==================== Window Controls & Layout ====================

const MAXIMIZE_ICON =
  '<svg width="10" height="10" viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
const RESTORE_ICON =
  '<svg width="10" height="10" viewBox="0 0 10 10"><rect x="1.3" y="3.2" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M3.5 3.2V1.5h5v5H6.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';

function windowControlsHtml(): string {
  const maxTitle = windowMaximized ? tr('向下还原', 'Restore Down') : tr('最大化', 'Maximize');
  const minTitle = tr('最小化', 'Minimize');
  const closeTitle = tr('关闭', 'Close');
  return `
    <div class="win-controls" role="group" aria-label="${tr('窗口', 'Window')}">
      <button type="button" class="win-btn" data-win="minimize" title="${minTitle}" aria-label="${minTitle}">
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M1 5h8" stroke="currentColor" stroke-width="1.2"/></svg>
      </button>
      <button type="button" class="win-btn" data-win="maximize" title="${maxTitle}" aria-label="${maxTitle}">
        ${windowMaximized ? RESTORE_ICON : MAXIMIZE_ICON}
      </button>
      <button type="button" class="win-btn win-close" data-win="close" title="${closeTitle}" aria-label="${closeTitle}">
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.2"/></svg>
      </button>
    </div>`;
}

async function refreshMaximizeIcon(): Promise<void> {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    windowMaximized = await getCurrentWindow().isMaximized();
  } catch {
    return;
  }
  const icon = windowMaximized ? RESTORE_ICON : MAXIMIZE_ICON;
  const title = windowMaximized ? tr('向下还原', 'Restore Down') : tr('最大化', 'Maximize');
  document.querySelectorAll<HTMLElement>('[data-win="maximize"]').forEach((btn) => {
    btn.innerHTML = icon;
    btn.title = title;
    btn.setAttribute('aria-label', title);
  });
}

function anyTabDirty(): boolean {
  syncActiveTabFromState();
  return state.tabs.some((t) => t.isDirty) || recomputeDirty(false);
}

async function requestAppClose(): Promise<void> {
  if (closeGuardInFlight) return;
  if (state.view === 'editor' && anyTabDirty()) {
    closeGuardInFlight = true;
    try {
      const choice = await askUnsavedChanges(tr('关闭窗口', 'closing the window'));
      if (choice === 'cancel') return;
      if (choice === 'save') {
        const saved = await saveAllDirtyTabs();
        if (!saved) return;
      }
      await sendBridgeRequest('app:forceClose', {}).catch(async () => {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().close();
      });
    } finally {
      closeGuardInFlight = false;
    }
    return;
  }
  await sendBridgeRequest('app:forceClose', {}).catch(async () => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
    } catch {
      // browser preview
    }
  });
}

async function handleWindowControl(action: string): Promise<void> {
  if (action === 'close') {
    await requestAppClose();
    return;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    if (action === 'minimize') {
      await win.minimize();
    } else if (action === 'maximize') {
      await win.toggleMaximize();
      await refreshMaximizeIcon();
    }
  } catch {
    // browser
  }
}

async function applyWindowLayoutForView(view: 'welcome' | 'editor'): Promise<void> {
  if (lastLayoutView === view) return;
  lastLayoutView = view;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const { LogicalSize } = await import('@tauri-apps/api/dpi');
    const win = getCurrentWindow();
    if (await win.isMaximized()) return;
    if (view === 'welcome') {
      await win.setSize(new LogicalSize(720, 520));
      await win.setMinSize(new LogicalSize(640, 460));
      await win.center();
    } else {
      await win.setMinSize(new LogicalSize(800, 520));
      const factor = await win.scaleFactor();
      const size = await win.innerSize();
      const logicalW = size.width / factor;
      const logicalH = size.height / factor;
      if (logicalW < 1000 || logicalH < 600) {
        await win.setSize(new LogicalSize(1180, 760));
        await win.center();
      }
    }
  } catch {
    // browser
  }
}

// ==================== Boot Cache, Atmosphere, Typography & Theme ====================

const BOOT_CACHE_KEY = 'maho.bootCache';

const PROSE_FONT_MAP: Record<ProseFontPreset, string> = {
  sans: '"Segoe UI", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei UI", "Microsoft YaHei", "WenQuanYi Micro Hei", system-ui, sans-serif',
  serif: '"Noto Serif CJK SC", "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif',
  kai: '"LXGW WenKai", "Kaiti SC", "STKaiti", "AR PL UKai CN", "KaiTi", "Songti SC", serif'
};

const MONO_FONT_MAP: Record<MonoFontPreset, string> = {
  cascadia: '"Cascadia Mono", "SF Mono", "Ubuntu Mono", "DejaVu Sans Mono", "Consolas", "Sarasa Mono SC", monospace',
  jetbrains: '"JetBrains Mono", "SF Mono", "Cascadia Mono", "DejaVu Sans Mono", "Consolas", monospace',
  fira: '"Fira Code", "SF Mono", "Cascadia Mono", "DejaVu Sans Mono", "Consolas", monospace',
  consolas: '"Consolas", "SF Mono", "DejaVu Sans Mono", "Liberation Mono", "Courier New", monospace'
};

function readBootCache(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(BOOT_CACHE_KEY) || '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

function writeBootCache(): void {
  try {
    localStorage.setItem(
      BOOT_CACHE_KEY,
      JSON.stringify({
        theme: state.themePreference,
        atmosphere: state.atmosphere,
        proseFont: state.proseFont,
        monoFont: state.monoFont,
        mode: state.defaultMode || state.mode,
        uiScale: state.uiScale,
        fontSize: state.fontSize,
        lineHeight: state.lineHeight,
        lineWidth: state.lineWidth,
        sidebarWidth: state.sidebarWidth,
        language: state.languagePreference
      })
    );
  } catch {
    // quota
  }
}

function applyBootCache(): void {
  const c = readBootCache();
  if (c.language === 'auto' || c.language === 'en' || c.language === 'zh') {
    state.languagePreference = c.language;
    setLangPreference(c.language);
  }
  if (c.theme === 'system' || c.theme === 'dark' || c.theme === 'light') {
    state.themePreference = c.theme;
  }
  if (c.atmosphere === 'default' || c.atmosphere === 'sepia' || c.atmosphere === 'forest' || c.atmosphere === 'aurora') {
    state.atmosphere = c.atmosphere;
  }
  if (c.proseFont === 'sans' || c.proseFont === 'serif' || c.proseFont === 'kai') {
    state.proseFont = c.proseFont;
  }
  if (c.monoFont === 'cascadia' || c.monoFont === 'jetbrains' || c.monoFont === 'fira' || c.monoFont === 'consolas') {
    state.monoFont = c.monoFont;
  }
  if (c.mode === 'src' || c.mode === 'split' || c.mode === 'rich') {
    state.mode = c.mode;
    state.defaultMode = c.mode;
  }
  if (typeof c.uiScale === 'number' && c.uiScale >= 0.85 && c.uiScale <= 1.3) state.uiScale = c.uiScale;
  if (typeof c.fontSize === 'number' && c.fontSize >= 12 && c.fontSize <= 24) state.fontSize = c.fontSize;
  if (typeof c.lineHeight === 'number' && c.lineHeight >= 1.2 && c.lineHeight <= 2.4) state.lineHeight = c.lineHeight;
  if (c.lineWidth === 'narrow' || c.lineWidth === 'standard' || c.lineWidth === 'full') state.lineWidth = c.lineWidth;
  if (typeof c.sidebarWidth === 'number' && c.sidebarWidth >= 150 && c.sidebarWidth <= 420) {
    state.sidebarWidth = c.sidebarWidth;
  }
}

function applyTheme(): void {
  const prevTheme = state.theme;
  let resolved: 'light' | 'dark' =
    state.themePreference === 'system'
      ? matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : state.themePreference;

  // Atmosphere presets that explicitly belong to light or dark palettes align the base theme seamlessly.
  if (state.atmosphere === 'aurora') resolved = 'dark';
  else if (state.atmosphere === 'sepia' || state.atmosphere === 'forest') resolved = 'light';

  state.theme = resolved;
  const isDark = resolved === 'dark';

  document.documentElement.dataset.theme = resolved;
  if (state.atmosphere === 'default') {
    delete document.documentElement.dataset.atmosphere;
  } else {
    document.documentElement.dataset.atmosphere = state.atmosphere;
  }

  document.documentElement.style.setProperty('--caption-inset', `${state.captionInset}px`);
  document.documentElement.style.setProperty('--editor-font-size', `${state.fontSize}px`);
  document.documentElement.style.setProperty('--editor-line-height', String(state.lineHeight));
  document.documentElement.style.setProperty('--ui-scale', String(state.uiScale));
  document.documentElement.style.setProperty('--outline-w', `${state.sidebarWidth}px`);
  document.documentElement.style.setProperty('--font-prose', PROSE_FONT_MAP[state.proseFont]);
  document.documentElement.style.setProperty('--font-mono', MONO_FONT_MAP[state.monoFont]);

  const prose =
    state.lineWidth === 'narrow'
      ? '520px'
      : state.lineWidth === 'full'
        ? '100%'
        : 'clamp(480px, 56vw, 920px)';
  document.documentElement.style.setProperty('--prose-w', prose);

  source?.setDark(isDark);
  if (prevTheme !== resolved) {
    void rich?.refreshMermaid(isDark);
    const preview = document.querySelector<HTMLElement>('[data-preview]');
    if (preview) {
      void hydrateMermaid(preview, isDark, true);
    }
  }
}

function applyEditorPreferences(): void {
  source?.setAutoPair(state.autoPairBrackets);
  source?.setExpandOnCaret(state.expandMarkdownOnCaret);
  source?.setAutoSpaceCjk(state.autoSpaceCjk);
  source?.setTypewriter(state.typewriterMode);
  source?.setSpotlight(state.focusSpotlight);
  updateChromeClasses();
}

function triggerThemeTransition(): void {
  window.clearTimeout(themeTransitionTimer);
  document.documentElement.classList.add('theme-transition');
  themeTransitionTimer = window.setTimeout(() => {
    document.documentElement.classList.remove('theme-transition');
  }, 260);
}

function setThemePreference(pref: 'system' | 'light' | 'dark'): void {
  state.themePreference = pref;
  // Reset atmosphere back to default if user explicitly picks a conflicting light/dark mode
  const atm = getAtmospheres().find((a) => a.id === state.atmosphere);
  if (atm?.preferredTheme && pref !== 'system' && atm.preferredTheme !== pref) {
    state.atmosphere = 'default';
  }
  triggerThemeTransition();
  applyTheme();
  writeBootCache();
  void persistSettings().catch(() => undefined);
}

function setAtmosphere(atm: AtmospherePreset): void {
  state.atmosphere = atm;
  const meta = getAtmospheres().find((a) => a.id === atm);
  if (meta?.preferredTheme) {
    state.themePreference = meta.preferredTheme;
  }
  triggerThemeTransition();
  applyTheme();
  writeBootCache();
  updateChromeClasses();
  void persistSettings().catch(() => undefined);
}

function cycleAtmosphere(): void {
  const order: AtmospherePreset[] = ['default', 'sepia', 'forest', 'aurora'];
  const next = order[(order.indexOf(state.atmosphere) + 1) % order.length] ?? 'default';
  setAtmosphere(next);
  const label = getAtmospheres().find((a) => a.id === next)?.title ?? next;
  showToast(isZh() ? `✦ 氛围切换：${label}` : `✦ Atmosphere: ${label}`, 1600);
}

function setLanguagePreference(pref: LangPref): void {
  state.languagePreference = pref;
  setLangPreference(pref);
  // Refresh untitled tab titles so "未命名.md" / "Untitled.md" updates immediately
  for (const tab of state.tabs) {
    if (!tab.filePath) {
      tab.title = fileNameFromPath(undefined);
    }
  }
  writeBootCache();
  void persistSettings().catch(() => undefined);
  // Re-mount active shell while keeping document & open settings modal intact
  const wasSettingsOpen = state.settingsOpen;
  if (state.view === 'editor') {
    state.markdown = getCurrentMarkdown();
  }
  mountCurrentView();
  if (wasSettingsOpen) {
    state.settingsOpen = true;
    renderOverlays();
  }
  showToast(tr('✦ 语言已切换为简体中文', '✦ Language switched to English'), 1800);
}

function scheduleAutoSnapshot(): void {
  window.clearInterval(autoSnapshotTimer);
  const minutes = state.autoSnapshotMinutes;
  if (minutes <= 0) return;
  autoSnapshotTimer = window.setInterval(() => {
    if (state.view !== 'editor' || !state.isDirty) return;
    void saveHistorySnapshot('auto').catch(() => undefined);
  }, minutes * 60_000);
}

function showToast(message: string, ms = 2200): void {
  state.toast = message;
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  let el = document.querySelector<HTMLElement>('[data-toast]');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.dataset.toast = '1';
    const host = document.querySelector('[data-main]') ?? document.body;
    host.appendChild(el);
  }
  el.textContent = message;
  el.hidden = false;
  el.classList.remove('toast-show');
  void el.offsetWidth;
  el.classList.add('toast-show');
  toastTimer = window.setTimeout(() => {
    state.toast = '';
    el?.classList.remove('toast-show');
    toastHideTimer = window.setTimeout(() => {
      if (!state.toast && el) el.hidden = true;
    }, 200);
  }, ms);
}

// ==================== Auto-Save & Crash Recovery Draft ====================

function scheduleAutoSaveAndRecovery(): void {
  // Crash recovery draft (saves every 2.5s whenever dirty, even for untitled files!)
  window.clearTimeout(recoveryTimer);
  recoveryTimer = window.setTimeout(() => {
    if (state.view !== 'editor' || !state.isDirty) return;
    void sendBridgeRequest('recovery:save', {
      filePath: state.filePath ?? null,
      markdown: currentStorageMarkdown()
    }).catch(() => undefined);
  }, 2500);

  // Obsidian-style Auto-Save after typing pause (only for files already on disk)
  window.clearTimeout(autoSaveTimer);
  if (state.autoSaveMode === 'afterDelay' && state.filePath) {
    autoSaveTimer = window.setTimeout(() => {
      if (state.view !== 'editor' || !state.isDirty || !state.filePath || saveInFlight) return;
      void saveDocumentSilent();
    }, Math.max(500, state.autoSaveDelayMs));
  }
}

async function saveDocumentSilent(): Promise<boolean> {
  if (saveInFlight || !state.filePath) return false;
  saveInFlight = true;
  try {
    const markdown = normalizeMarkdown(getCurrentMarkdown());
    const res = await sendBridgeRequest<{ saved?: boolean; skipped?: boolean }>('file:saveSilent', {
      filePath: state.filePath,
      markdown
    });
    if (res.saved) {
      markClean(markdown);
      syncActiveTabFromState();
      renderTabBar();
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    saveInFlight = false;
  }
}

// ==================== Dirty State & Chrome ====================

function currentStorageMarkdown(): string {
  return normalizeMarkdown(getCurrentMarkdown());
}

function isSavedToDisk(): boolean {
  return !!state.filePath && !state.isDirty;
}

function updateSaveChrome(): void {
  const saveState = document.querySelector('[data-save-state]');
  if (saveState) {
    saveState.textContent = isSavedToDisk() ? tr('✦ 已保存', '✦ Saved') : tr('✦ 未保存', '✦ Unsaved');
  }
}

function updateDocNameChrome(): void {
  const nameEl = document.querySelector('[data-doc-name]');
  if (nameEl) nameEl.textContent = fileName();
}

function updateStatusbarHost(): void {
  const hostEl = document.querySelector('[data-status-host]');
  if (hostEl) {
    const label = getHosts().find((h) => h.id === state.defaultHost)?.title ?? tr('本地', 'Local');
    hostEl.textContent = isZh() ? `图床 ${label} ✦` : `Host: ${label} ✦`;
  }
}

function updateStatusExtras(): void {
  const cursor = document.querySelector<HTMLElement>('[data-status-cursor]');
  if (cursor) {
    if (state.mode === 'rich') {
      cursor.textContent = tr('所见即所得', 'WYSIWYG');
      cursor.title = '';
    } else {
      const selPart =
        state.selectedChars > 0
          ? isZh()
            ? ` · 已选 ${state.selectedChars}`
            : ` · Sel ${state.selectedChars}`
          : '';
      cursor.textContent = isZh()
        ? `行 ${state.cursorLine} · 列 ${state.cursorCol}${selPart}`
        : `Ln ${state.cursorLine} · Col ${state.cursorCol}${selPart}`;
      cursor.title = tr(`点击跳转到指定行 (${modKey('Ctrl+G')})`, `Go to Line (${modKey('Ctrl+G')})`);
    }
  }
  const saved = document.querySelector('[data-status-saved]');
  if (saved) {
    const isAuto = state.autoSaveMode !== 'off' && Boolean(state.filePath);
    if (state.lastSavedAt) {
      const rel = formatRelative(state.lastSavedAt);
      saved.textContent = isZh()
        ? `${isAuto ? '自动' : ''}保存 ${rel}`
        : `${isAuto ? 'Auto-saved' : 'Saved'} ${rel}`;
    } else {
      saved.textContent = isAuto
        ? tr('自动保存已开启', 'Auto-save on')
        : tr('尚未保存', 'Not saved');
    }
  }
  const modeEl = document.querySelector('[data-status-mode]');
  if (modeEl) {
    modeEl.textContent =
      state.mode === 'src'
        ? tr('Markdown · 源码', 'Markdown · Source')
        : state.mode === 'split'
          ? tr('Markdown · 分屏', 'Markdown · Split')
          : 'Markdown · GFM';
  }
}

function recomputeDirty(forceNotify = false): boolean {
  const current = currentStorageMarkdown();
  const dirty = current !== lastSavedMarkdown;
  const changed = dirty !== state.isDirty;
  state.isDirty = dirty;
  syncActiveTabFromState();
  updateSaveChrome();
  if (changed) {
    renderTabBar();
  }
  if (dirty) {
    scheduleAutoSaveAndRecovery();
  }
  if (forceNotify || changed) {
    const anyDirty = state.tabs.some((t) => t.isDirty) || dirty;
    void sendBridgeRequest('app:setDirtyState', { isDirty: anyDirty }).catch(() => undefined);
  }
  return dirty;
}

function queueDirty(): void {
  if (Date.now() < suppressDirtyUntil || dirtyQueued) return;
  dirtyQueued = true;
  queueMicrotask(() => {
    dirtyQueued = false;
    if (Date.now() < suppressDirtyUntil) return;
    recomputeDirty(false);
  });
}

function markClean(savedMarkdown?: string): void {
  lastSavedMarkdown = normalizeMarkdown(savedMarkdown ?? getCurrentMarkdown());
  state.isDirty = false;
  state.lastSavedAt = new Date().toISOString();
  suppressDirtyUntil = Date.now() + 1500;
  syncActiveTabFromState();
  const anyDirty = state.tabs.some((t) => t.isDirty);
  void sendBridgeRequest('app:setDirtyState', { isDirty: anyDirty }).catch(() => undefined);
  updateSaveChrome();
  updateStatusExtras();
  renderTabBar();
}

// ==================== Banners: External Conflict & Crash Recovery ====================

function renderBanners(): void {
  const slot = document.querySelector<HTMLElement>('[data-banner-slot]');
  if (!slot) return;

  const parts: string[] = [];
  if (state.pendingRecovery) {
    const name = fileNameFromPath(state.pendingRecovery.filePath ?? undefined);
    const when = state.pendingRecovery.savedAt
      ? formatRelative(state.pendingRecovery.savedAt)
      : tr('上次', 'previous session');
    const recText = isZh()
      ? `✦ 检测到${escapeHtml(when)}异常退出前的未保存草稿（<strong>${escapeHtml(name)}</strong>）`
      : `✦ Found an unsaved crash-recovery draft from ${escapeHtml(when)} (<strong>${escapeHtml(name)}</strong>)`;
    parts.push(`
      <div class="doc-banner recovery-banner">
        <span>${recText}</span>
        <div class="doc-banner-actions">
          <button type="button" class="btn-primary" data-recovery-apply>${tr('恢复草稿', 'Recover Draft')}</button>
          <button type="button" class="btn-secondary" data-recovery-discard>${tr('丢弃', 'Discard')}</button>
        </div>
      </div>`);
  }

  if (state.externalConflict) {
    const name = fileNameFromPath(state.externalConflict.filePath);
    const confText = isZh()
      ? `⚠ 文件「<strong>${escapeHtml(name)}</strong>」在外部已被修改，且当前有未保存改动`
      : `⚠ "<strong>${escapeHtml(name)}</strong>" changed on disk while you have unsaved edits`;
    parts.push(`
      <div class="doc-banner conflict-banner">
        <span>${confText}</span>
        <div class="doc-banner-actions">
          <button type="button" class="btn-secondary" data-conflict-diff>${tr('查看差异', 'View Diff')}</button>
          <button type="button" class="btn-primary" data-conflict-reload>${tr('加载磁盘版本', 'Reload from Disk')}</button>
          <button type="button" class="btn-secondary" data-conflict-keep>${tr('保留本地', 'Keep Local')}</button>
        </div>
      </div>`);
  }

  slot.innerHTML = parts.join('');
  slot.hidden = parts.length === 0;

  slot.querySelector('[data-recovery-apply]')?.addEventListener('click', () => {
    const rec = state.pendingRecovery;
    state.pendingRecovery = null;
    renderBanners();
    void sendBridgeRequest('recovery:clear', {}).catch(() => undefined);
    if (rec) {
      openDocumentInTab(rec.markdown, rec.filePath ?? undefined, true);
      showToast(tr('✦ 已恢复未保存草稿', '✦ Recovered unsaved draft'));
    }
  });
  slot.querySelector('[data-recovery-discard]')?.addEventListener('click', () => {
    state.pendingRecovery = null;
    renderBanners();
    void sendBridgeRequest('recovery:clear', {}).catch(() => undefined);
  });

  slot.querySelector('[data-conflict-reload]')?.addEventListener('click', () => {
    const c = state.externalConflict;
    state.externalConflict = null;
    renderBanners();
    if (c) {
      applyExternalDiskReload(c.filePath, c.diskMarkdown);
      showToast(tr('✦ 已重新加载磁盘最新版本', '✦ Reloaded latest version from disk'));
    }
  });
  slot.querySelector('[data-conflict-keep]')?.addEventListener('click', () => {
    state.externalConflict = null;
    renderBanners();
    showToast(
      tr(
        '已保留本地修改（按 Ctrl+S 覆盖磁盘）',
        `Kept local edits (press ${modKey('Ctrl+S')} to overwrite disk)`
      )
    );
  });
  slot.querySelector('[data-conflict-diff]')?.addEventListener('click', () => {
    if (!state.externalConflict) return;
    showExternalDiffModal(getCurrentMarkdown(), state.externalConflict.diskMarkdown);
  });
}

function showExternalDiffModal(localMd: string, diskMd: string): void {
  const host = document.querySelector<HTMLElement>('[data-confirm-slot]') ?? document.body;
  const wrap = document.createElement('div');
  wrap.className = 'update-overlay';
  wrap.innerHTML = `
    <div class="settings-card" style="width:min(760px,94vw);height:min(540px,86vh)">
      <div class="settings-top">
        <div class="brand-mark">${hatSvg(11)}</div>
        <div style="font-size:12px">${tr('外部改动对比（红 = 本地，绿 = 磁盘最新）', 'External Changes Diff (Red = Local, Green = Disk)')}</div>
        <button class="icon-btn" type="button" data-ed-close style="margin-left:auto">✕</button>
      </div>
      <div style="flex:1;overflow:auto;padding:12px 16px">${renderDiffHtml(localMd, diskMd)}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;padding:10px 16px;border-top:1px solid var(--hair)">
        <button type="button" class="btn-secondary" data-ed-close>${tr('关闭', 'Close')}</button>
        <button type="button" class="btn-primary" data-ed-reload>${tr('采用磁盘版本', 'Use Disk Version')}</button>
      </div>
    </div>`;
  wrap.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === wrap || t.closest('[data-ed-close]')) {
      wrap.remove();
    } else if (t.closest('[data-ed-reload]')) {
      wrap.remove();
      const c = state.externalConflict;
      state.externalConflict = null;
      renderBanners();
      if (c) {
        applyExternalDiskReload(c.filePath, c.diskMarkdown);
        showToast(tr('✦ 已采用磁盘最新版本', '✦ Loaded latest version from disk'));
      }
    }
  });
  host.appendChild(wrap);
}

function applyExternalDiskReload(filePath: string, diskMarkdown: string): void {
  const norm = normalizeMarkdown(diskMarkdown);
  const tab = state.tabs.find((t) => t.filePath?.toLowerCase() === filePath.toLowerCase());
  if (tab) {
    tab.markdown = norm;
    tab.lastSavedMarkdown = norm;
    tab.isDirty = false;
  }

  if (state.filePath?.toLowerCase() === filePath.toLowerCase()) {
    state.markdown = norm;
    lastSavedMarkdown = norm;
    state.isDirty = false;
    suppressDirtyUntil = Date.now() + 800;

    if (state.mode === 'rich') {
      const pane = document.querySelector<HTMLElement>('.rich-pane');
      const prevTop = pane?.scrollTop ?? 0;
      void applyRichMarkdown(norm, { acceptAsSaved: true }).then(() => {
        if (pane) pane.scrollTop = prevTop;
      });
    } else if (source) {
      suppressSourceChange = true;
      source.syncExternalMarkdown(norm);
      suppressSourceChange = false;
      if (state.mode === 'split') refreshSplitPreview();
      renderStatusAndOutline();
    }
    updateSaveChrome();
    renderTabBar();
    const saveBadge = document.querySelector<HTMLElement>('[data-save-state]');
    if (saveBadge) {
      saveBadge.classList.remove('sync-pulse');
      void saveBadge.offsetWidth;
      saveBadge.classList.add('sync-pulse');
    }
  } else {
    renderTabBar();
  }
}

function handleExternalFileChanged(filePath: string, diskMarkdown: string): void {
  const norm = normalizeMarkdown(diskMarkdown);
  const tab = state.tabs.find((t) => t.filePath?.toLowerCase() === filePath.toLowerCase());
  if (!tab) return;

  const isActive = tab.id === state.activeTabId;
  const currentContent = isActive ? currentStorageMarkdown() : normalizeMarkdown(tab.markdown);
  if (currentContent === norm) {
    tab.lastSavedMarkdown = norm;
    if (isActive) lastSavedMarkdown = norm;
    return;
  }

  const dirty = isActive ? recomputeDirty(false) : tab.isDirty;
  if (!dirty) {
    // Obsidian-style live real-time sync! (e.g. when an AI coding agent edits the file on disk)
    applyExternalDiskReload(filePath, norm);
    if (isActive) {
      showToast(tr('✦ 外部已更新，已实时同步', '✦ File changed externally — synced live'), 1800);
    }
  } else if (isActive) {
    state.externalConflict = { filePath, diskMarkdown: norm };
    renderBanners();
  }
}

// ==================== Multi-Tab Management ====================

function getActiveTab(): DocTab | undefined {
  return state.tabs.find((t) => t.id === state.activeTabId);
}

function syncActiveTabFromState(): void {
  const tab = getActiveTab();
  if (!tab) return;
  tab.filePath = state.filePath;
  tab.title = fileNameFromPath(state.filePath);
  tab.markdown = state.markdown;
  tab.lastSavedMarkdown = lastSavedMarkdown;
  tab.isDirty = state.isDirty;
  tab.lastSavedAt = state.lastSavedAt;
}

function activateTab(tab: DocTab): void {
  state.activeTabId = tab.id;
  state.filePath = tab.filePath;
  state.markdown = tab.markdown;
  lastSavedMarkdown = tab.lastSavedMarkdown;
  state.isDirty = tab.isDirty;
  state.lastSavedAt = tab.lastSavedAt;
  state.sessionStartWords = countWords(tab.markdown);
  state.externalConflict = null;
  state.historyDiffId = undefined;
  state.historyDiffText = undefined;
  state.collapsedHeadings.clear();
  clearAssetCache();
  resetAiSession();

  if (state.view !== 'editor' || mountedView !== 'editor') {
    state.view = 'editor';
    mountCurrentView();
  } else {
    updateDocNameChrome();
    updateSaveChrome();
    updateStatusExtras();
    renderTabBar();
    renderBanners();
    if (state.mode === 'rich') {
      void applyRichMarkdown(tab.markdown, { acceptAsSaved: !tab.isDirty });
    } else if (source) {
      suppressSourceChange = true;
      source.setMarkdown(tab.markdown);
      suppressSourceChange = false;
      if (state.mode === 'split') refreshSplitPreview();
      renderStatusAndOutline();
    } else {
      mountEditorStage();
    }
    if (state.sidebarTab === 'files') {
      renderSidebarBody();
    }
  }

  void sendBridgeRequest('file:setActive', {
    filePath: tab.filePath ?? null,
    isDirty: state.tabs.some((t) => t.isDirty)
  }).catch(() => undefined);

  if (tab.filePath && !state.dirPath) {
    void refreshDirectoryTree();
  }
}

function openDocumentInTab(markdown: string, filePath?: string, asDirty = false): void {
  syncActiveTabFromState();

  // If this path is already open in a tab, switch directly to it!
  if (filePath) {
    const existing = state.tabs.find((t) => t.filePath?.toLowerCase() === filePath.toLowerCase());
    if (existing) {
      existing.markdown = markdown;
      existing.lastSavedMarkdown = asDirty ? normalizeMarkdown(`${markdown}\0`) : normalizeMarkdown(markdown);
      existing.isDirty = asDirty;
      activateTab(existing);
      return;
    }
  }

  // Reuse an untouched untitled tab instead of accumulating blank tabs
  const current = getActiveTab();
  if (current && !current.filePath && !current.isDirty && filePath) {
    current.filePath = filePath;
    current.title = fileNameFromPath(filePath);
    current.markdown = markdown;
    current.lastSavedMarkdown = asDirty ? normalizeMarkdown(`${markdown}\0`) : normalizeMarkdown(markdown);
    current.isDirty = asDirty;
    activateTab(current);
    return;
  }

  tabSeq += 1;
  const tab: DocTab = {
    id: `tab-${tabSeq}`,
    filePath,
    title: fileNameFromPath(filePath),
    markdown,
    lastSavedMarkdown: asDirty ? normalizeMarkdown(`${markdown}\0`) : normalizeMarkdown(markdown),
    isDirty: asDirty
  };
  state.tabs.push(tab);
  activateTab(tab);
}

function switchTab(tabId: string): void {
  if (tabId === state.activeTabId) return;
  syncActiveTabFromState();
  const next = state.tabs.find((t) => t.id === tabId);
  if (next) activateTab(next);
}

function cycleTab(delta: number): void {
  if (state.tabs.length <= 1) return;
  const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
  const next = state.tabs[(idx + delta + state.tabs.length) % state.tabs.length];
  if (next) switchTab(next.id);
}

async function closeTab(tabId: string): Promise<void> {
  syncActiveTabFromState();
  const idx = state.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return;
  const tab = state.tabs[idx]!;

  if (tab.isDirty) {
    if (tab.id !== state.activeTabId) {
      activateTab(tab);
    }
    const choice = await askUnsavedChanges(
      isZh() ? `关闭「${tab.title}」` : `closing "${tab.title}"`
    );
    if (choice === 'cancel') return;
    if (choice === 'save') {
      const saved = await saveDocument(false);
      if (!saved) return;
    }
  }

  if (tab.filePath) {
    void sendBridgeRequest('file:unwatch', { filePath: tab.filePath }).catch(() => undefined);
  }

  state.tabs.splice(idx, 1);
  if (state.tabs.length === 0) {
    openDocumentInTab(blankDocumentMarkdown(), undefined, false);
    return;
  }
  const nextTab = state.tabs[Math.min(idx, state.tabs.length - 1)]!;
  activateTab(nextTab);
}

async function saveAllDirtyTabs(): Promise<boolean> {
  syncActiveTabFromState();
  const originalActive = state.activeTabId;
  for (const tab of [...state.tabs]) {
    if (!tab.isDirty) continue;
    if (tab.id !== state.activeTabId) activateTab(tab);
    const ok = await saveDocument(false);
    if (!ok) return false;
  }
  const orig = state.tabs.find((t) => t.id === originalActive);
  if (orig && orig.id !== state.activeTabId) activateTab(orig);
  return true;
}

// ==================== Markdown Sync ====================

function getCurrentMarkdown(): string {
  if (state.mode === 'rich' && rich) {
    try {
      const raw = rich.getMarkdown();
      const storage = collapseAssetUrls(toStorageMarkdown(raw));
      state.markdown = storage;
      return storage;
    } catch {
      return state.markdown;
    }
  }
  if ((state.mode === 'src' || state.mode === 'split') && source) {
    try {
      const storage = normalizeMarkdown(source.getMarkdown());
      state.markdown = storage;
      return storage;
    } catch {
      return state.markdown;
    }
  }
  return state.markdown;
}

async function applyRichMarkdown(
  storageMarkdown: string,
  options?: { acceptAsSaved?: boolean }
): Promise<void> {
  if (!rich || state.mode !== 'rich') return;
  const targetRich = rich;
  const token = ++richContentToken;
  suppressRichChange = true;
  suppressDirtyUntil = Date.now() + 2000;
  try {
    const [, display] = await Promise.all([targetRich.ready, expandImagesForDisplay(storageMarkdown)]);
    if (token !== richContentToken || rich !== targetRich) return;
    targetRich.setMarkdown(display);
  } finally {
    window.setTimeout(() => {
      suppressRichChange = false;
      if (options?.acceptAsSaved) {
        lastSavedMarkdown = currentStorageMarkdown();
        state.isDirty = false;
        syncActiveTabFromState();
        updateSaveChrome();
        renderTabBar();
        const anyDirty = state.tabs.some((t) => t.isDirty);
        void sendBridgeRequest('app:setDirtyState', { isDirty: anyDirty }).catch(() => undefined);
      } else {
        recomputeDirty(true);
      }
      renderStatusAndOutline();
    }, 250);
  }
}

function setMarkdown(
  markdown: string,
  options?: { dirty?: boolean; fromRich?: boolean; acceptAsSaved?: boolean }
): void {
  state.markdown = collapseAssetUrls(toStorageMarkdown(markdown));
  if (options?.dirty) {
    queueDirty();
  } else if (options?.acceptAsSaved) {
    lastSavedMarkdown = normalizeMarkdown(state.markdown);
    state.isDirty = false;
    syncActiveTabFromState();
    updateSaveChrome();
  }
  if (!options?.fromRich && rich && state.mode === 'rich') {
    void applyRichMarkdown(state.markdown, { acceptAsSaved: options?.acceptAsSaved });
  }
  if (!options?.fromRich && source && (state.mode === 'src' || state.mode === 'split')) {
    suppressSourceChange = true;
    source.setMarkdown(state.markdown);
    suppressSourceChange = false;
    if (state.mode === 'split') schedulePreviewRefresh();
  }
}

async function applyContentReplace(next: string): Promise<void> {
  state.markdown = normalizeMarkdown(next);
  if (state.mode === 'rich') {
    await applyRichMarkdown(state.markdown);
  } else if (source) {
    suppressSourceChange = true;
    source.setMarkdown(state.markdown);
    suppressSourceChange = false;
    if (state.mode === 'split') refreshSplitPreview();
  }
  recomputeDirty(true);
  renderStatusAndOutline();
}

function onSourceEdited(markdown: string): void {
  state.markdown = collapseAssetUrls(toStorageMarkdown(markdown));
  queueDirty();
  scheduleOutlineRefresh();
  if (state.mode === 'split') schedulePreviewRefresh();
}

function scheduleOutlineRefresh(): void {
  window.clearTimeout(outlineRefreshTimer);
  outlineRefreshTimer = window.setTimeout(() => renderStatusAndOutline(), 120);
}

function schedulePreviewRefresh(): void {
  window.clearTimeout(previewRefreshTimer);
  const len = state.markdown.length;
  const delay = len > 80_000 ? 200 : len > 20_000 ? 120 : 55;
  previewRefreshTimer = window.setTimeout(() => refreshSplitPreview(), delay);
}

function refreshSplitPreview(): void {
  const preview = document.querySelector<HTMLElement>('[data-preview]');
  if (!preview) return;
  patchPreviewBlocks(preview, renderPreviewHtml(state.markdown));
  splitAnchorsInvalidate?.();
  void hydratePreviewImages(preview).then(() => splitAnchorsInvalidate?.());
  void hydrateMermaid(preview, state.theme === 'dark').then(() => splitAnchorsInvalidate?.());
  void hydrateMath(preview).then(() => splitAnchorsInvalidate?.());
  if (state.searchOpen) runFind(false);
}

function renderStatusAndOutline(): void {
  let md = state.markdown;
  try {
    md = getCurrentMarkdown();
  } catch {
    // keep state.markdown
  }
  const words = countWords(md);
  const delta = Math.max(0, words - state.sessionStartWords);
  const localeFmt = isZh() ? 'zh-CN' : 'en-US';
  document.querySelectorAll('[data-status-words]').forEach((el) => {
    el.textContent = el.closest('.focus-pill')
      ? isZh()
        ? `${words.toLocaleString(localeFmt)} 字`
        : `${words.toLocaleString(localeFmt)} words`
      : isZh()
        ? `字数 ${words.toLocaleString(localeFmt)}`
        : `${words.toLocaleString(localeFmt)} words`;
  });
  const deltaEl = document.querySelector('[data-focus-delta]');
  if (deltaEl) {
    deltaEl.textContent = delta > 0 ? `+${delta}` : '';
  }
  const statusRead = document.querySelector('[data-status-read]');
  const readMins = estimateReadMinutes(words);
  if (statusRead) {
    statusRead.textContent = isZh() ? `阅读 ${readMins} 分钟` : `${readMins} min read`;
  }
  updateSaveChrome();

  if (state.sidebarTab === 'outline') {
    renderSidebarBody();
  }
}

// ==================== Settings & Persistence ====================

async function loadRecent(): Promise<void> {
  try {
    const result = await sendBridgeRequest<{ items: RecentItem[] }>('app:getRecentFiles', {});
    state.recent = result.items ?? [];
  } catch {
    state.recent = [];
  }
}

function applySettingsObject(settings: SettingsPayload, opts?: { forceMode?: boolean }): void {
  state.defaultHost = settings.defaultImageHost ?? state.defaultHost;
  state.hostConfigs = settings.imageHostConfigs ?? state.hostConfigs;
  state.pasteUploadImages = settings.pasteUploadImages ?? true;
  state.keepLocalOnUploadFailure = settings.keepLocalOnUploadFailure ?? true;
  if (settings.language === 'auto' || settings.language === 'en' || settings.language === 'zh') {
    state.languagePreference = settings.language;
    setLangPreference(settings.language);
  }
  if (settings.theme === 'system' || settings.theme === 'dark' || settings.theme === 'light') {
    state.themePreference = settings.theme;
  }
  if (
    settings.atmosphere === 'default' ||
    settings.atmosphere === 'sepia' ||
    settings.atmosphere === 'forest' ||
    settings.atmosphere === 'aurora'
  ) {
    state.atmosphere = settings.atmosphere;
  }
  if (settings.proseFont === 'sans' || settings.proseFont === 'serif' || settings.proseFont === 'kai') {
    state.proseFont = settings.proseFont;
  }
  if (
    settings.monoFont === 'cascadia' ||
    settings.monoFont === 'jetbrains' ||
    settings.monoFont === 'fira' ||
    settings.monoFont === 'consolas'
  ) {
    state.monoFont = settings.monoFont;
  }
  if (settings.autoSaveMode === 'off' || settings.autoSaveMode === 'afterDelay' || settings.autoSaveMode === 'onBlur') {
    state.autoSaveMode = settings.autoSaveMode as AutoSaveMode;
  }
  if (typeof settings.autoSaveDelayMs === 'number' && settings.autoSaveDelayMs >= 400) {
    state.autoSaveDelayMs = settings.autoSaveDelayMs;
  }
  if (typeof settings.typewriterMode === 'boolean') state.typewriterMode = settings.typewriterMode;
  if (typeof settings.focusSpotlight === 'boolean') state.focusSpotlight = settings.focusSpotlight;
  if (typeof settings.sidebarWidth === 'number' && settings.sidebarWidth >= 150 && settings.sidebarWidth <= 420) {
    state.sidebarWidth = settings.sidebarWidth;
  }
  if (settings.defaultMode === 'src' || settings.defaultMode === 'split' || settings.defaultMode === 'rich') {
    state.defaultMode = settings.defaultMode;
    if (opts?.forceMode || state.view === 'welcome') {
      state.mode = settings.defaultMode;
    }
  }
  if (typeof settings.fontSize === 'number' && settings.fontSize >= 12 && settings.fontSize <= 24) {
    state.fontSize = settings.fontSize;
  }
  if (typeof settings.lineHeight === 'number' && settings.lineHeight >= 1.2 && settings.lineHeight <= 2.4) {
    state.lineHeight = settings.lineHeight;
  }
  if (typeof settings.autoSnapshotMinutes === 'number' && settings.autoSnapshotMinutes >= 0) {
    state.autoSnapshotMinutes = settings.autoSnapshotMinutes;
  }
  if (typeof settings.uiScale === 'number' && settings.uiScale >= 0.85 && settings.uiScale <= 1.3) {
    state.uiScale = settings.uiScale;
  }
  if (settings.lineWidth === 'narrow' || settings.lineWidth === 'standard' || settings.lineWidth === 'full') {
    state.lineWidth = settings.lineWidth;
  }
  if (typeof settings.autoPairBrackets === 'boolean') state.autoPairBrackets = settings.autoPairBrackets;
  if (typeof settings.expandMarkdownOnCaret === 'boolean') {
    state.expandMarkdownOnCaret = settings.expandMarkdownOnCaret;
  }
  if (typeof settings.stripPasteFormatting === 'boolean') {
    state.stripPasteFormatting = settings.stripPasteFormatting;
  }
  if (typeof settings.autoSpaceCjk === 'boolean') state.autoSpaceCjk = settings.autoSpaceCjk;
  if (typeof settings.aiBaseUrl === 'string' && settings.aiBaseUrl) state.aiBaseUrl = settings.aiBaseUrl;
  if (typeof settings.aiModel === 'string' && settings.aiModel) state.aiModel = settings.aiModel;
  if (typeof settings.aiApiKey === 'string') state.aiApiKey = settings.aiApiKey;
  if (typeof settings.hasAiKey === 'boolean') state.hasAiKey = settings.hasAiKey;
  scheduleAutoSnapshot();
  writeBootCache();
}

async function loadSettings(): Promise<void> {
  try {
    const settings = await sendBridgeRequest<SettingsPayload>('app:getSettings', {});
    applySettingsObject(settings);
    applyTheme();
    applyEditorPreferences();
    updateStatusbarHost();
  } catch {
    // keep defaults
  }
}

async function persistSettings(): Promise<void> {
  await sendBridgeRequest('app:updateSettings', {
    language: state.languagePreference,
    theme: state.themePreference,
    atmosphere: state.atmosphere,
    proseFont: state.proseFont,
    monoFont: state.monoFont,
    autoSaveMode: state.autoSaveMode,
    autoSaveDelayMs: state.autoSaveDelayMs,
    typewriterMode: state.typewriterMode,
    focusSpotlight: state.focusSpotlight,
    sidebarWidth: state.sidebarWidth,
    defaultMode: state.defaultMode,
    defaultImageHost: state.defaultHost,
    pasteUploadImages: state.pasteUploadImages,
    keepLocalOnUploadFailure: state.keepLocalOnUploadFailure,
    imageHostConfigs: state.hostConfigs,
    fontSize: state.fontSize,
    lineHeight: state.lineHeight,
    lineWidth: state.lineWidth,
    autoPairBrackets: state.autoPairBrackets,
    expandMarkdownOnCaret: state.expandMarkdownOnCaret,
    stripPasteFormatting: state.stripPasteFormatting,
    autoSpaceCjk: state.autoSpaceCjk,
    autoSnapshotMinutes: state.autoSnapshotMinutes,
    followSystemAccent: true,
    uiScale: state.uiScale,
    aiBaseUrl: state.aiBaseUrl,
    aiModel: state.aiModel,
    aiApiKey: state.aiApiKey,
    recentFiles: []
  });
}

async function persistSecret(hostId: string, key: string, value: string): Promise<void> {
  if (!value || value === '********') return;
  await sendBridgeRequest('app:setSecret', { hostId, key, value });
}

// ==================== Images & Unused Local Image Cleanup ====================

async function insertImageFromFile(file: File): Promise<void> {
  if (state.defaultHost === 'local' && !state.filePath) {
    showToast(
      tr(
        '本地图床需先保存 Markdown 文件，或切换到远程图床',
        'Save the Markdown file first for local images, or switch to a remote host'
      )
    );
    return;
  }
  if (state.uploading) return;

  state.uploading = true;
  showToast(tr('正在上传图片…', 'Uploading image…'), 8000);
  try {
    let hostUsed = state.defaultHost;
    let url: string;
    try {
      url = await uploadImageFile(file, {
        hostId: state.defaultHost,
        documentPath: state.filePath
      });
    } catch (error) {
      if (state.keepLocalOnUploadFailure && state.defaultHost !== 'local' && state.filePath) {
        url = await uploadImageFile(file, {
          hostId: 'local',
          documentPath: state.filePath
        });
        hostUsed = 'local';
        const reason = error instanceof Error ? error.message : tr('上传失败', 'Upload failed');
        showToast(
          isZh() ? `远程失败，已保留本地副本（${reason}）` : `Remote upload failed; saved local copy (${reason})`,
          3600
        );
      } else {
        throw error;
      }
    }

    const alt = escapeImageAlt(file.name || 'image.png');
    const imgMd = `![${alt}](${url})`;

    if ((state.mode === 'src' || state.mode === 'split') && source) {
      source.insertTextAtCursor(`${imgMd}\n`);
      state.markdown = normalizeMarkdown(source.getMarkdown());
      if (state.mode === 'split') refreshSplitPreview();
      recomputeDirty(true);
      renderStatusAndOutline();
    } else if (state.mode === 'rich' && rich) {
      let displayUrl = url;
      if (!/^(https?:|data:|blob:)/i.test(url)) {
        const dataUrl = await readAssetDataUrl(url);
        if (dataUrl) displayUrl = dataUrl;
      }
      try {
        rich.insertMarkdown(`![${alt}](${displayUrl})`);
        state.markdown = getCurrentMarkdown();
      } catch {
        const next = appendImageMarkdown(getCurrentMarkdown(), file.name || 'image.png', url);
        state.markdown = next;
        await applyRichMarkdown(next);
      }
      recomputeDirty(true);
      renderStatusAndOutline();
    } else {
      const next = appendImageMarkdown(getCurrentMarkdown(), file.name || 'image.png', url);
      await applyContentReplace(next);
    }

    if (hostUsed === state.defaultHost) {
      const hostTitle = getHosts().find((h) => h.id === hostUsed)?.title ?? hostUsed;
      showToast(isZh() ? `✦ 已上传 → ${hostTitle}` : `✦ Uploaded → ${hostTitle}`);
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('图片上传失败', 'Image upload failed'));
  } finally {
    state.uploading = false;
  }
}

function isLocalImageUrl(url: string): boolean {
  const trimmed = url.trim();
  return Boolean(trimmed) && !/^(https?:|data:|blob:)/i.test(trimmed);
}

function collectLocalImageRefs(markdown: string): Array<{ alt: string; url: string; fileName: string }> {
  const re = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const seen = new Set<string>();
  const items: Array<{ alt: string; url: string; fileName: string }> = [];
  for (const match of markdown.matchAll(re)) {
    const alt = match[1] ?? '';
    const raw = (match[2] ?? '').trim();
    if (!isLocalImageUrl(raw)) continue;
    const url = raw.replace(/^\.\//, '').replace(/\\/g, '/');
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const fileNamePart = url.split('/').pop() || alt || 'image.png';
    items.push({ alt, url, fileName: fileNamePart });
  }
  return items;
}

async function cleanupUnusedLocalImages(): Promise<void> {
  if (!state.filePath) {
    showToast(tr('请先保存文档再扫描本地图片', 'Save the document first to scan local images'));
    return;
  }
  const refs = collectLocalImageRefs(getCurrentMarkdown()).map((i) => i.url);
  try {
    const scan = await sendBridgeRequest<{ count: number; freedBytes: number }>('image:cleanupUnused', {
      documentPath: state.filePath,
      referenced: refs,
      dryRun: true
    });
    if (!scan.count) {
      showToast(tr('✦ 没有未被引用的孤儿图片', '✦ No unused orphan images found'));
      return;
    }
    const kb = Math.max(1, Math.round(scan.freedBytes / 1024));
    const clean = await sendBridgeRequest<{ removed: number }>('image:cleanupUnused', {
      documentPath: state.filePath,
      referenced: refs,
      dryRun: false
    });
    showToast(
      isZh()
        ? `✦ 已清理 ${clean.removed} 张未引用图片，释放 ${kb} KB`
        : `✦ Removed ${clean.removed} unused image${clean.removed === 1 ? '' : 's'}, freed ${kb} KB`,
      3400
    );
  } catch (err) {
    showToast(err instanceof Error ? err.message : tr('清理失败', 'Cleanup failed'));
  }
}

async function uploadRelativeLocalImage(
  relativePath: string,
  originalFileName: string,
  hostId: string
): Promise<string> {
  const asset = await sendBridgeRequest<{ dataUrl: string }>('file:readAsset', { relativePath });
  const dataUrl = asset?.dataUrl ?? '';
  const parsed = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl);
  if (!parsed) {
    throw new Error(isZh() ? `无法读取本地图片：${relativePath}` : `Unable to read local image: ${relativePath}`);
  }
  const contentType = parsed[1] || 'application/octet-stream';
  const base64 = parsed[2] || '';
  const sourcePath = await sendBridgeRequest<string>('temp:writeFile', {
    originalFileName,
    base64
  });
  const result = await sendBridgeRequest<{ markdownUrl: string }>('image:upload', {
    sourcePath,
    originalFileName,
    contentType,
    documentPath: state.filePath,
    hostId
  });
  if (!result?.markdownUrl) throw new Error(tr('图床未返回地址', 'Image host returned no URL'));
  return result.markdownUrl;
}

async function uploadAllLocalImages(): Promise<void> {
  if (!state.filePath) {
    showToast(tr('请先保存 Markdown 文件', 'Please save the Markdown file first'));
    return;
  }
  if (state.defaultHost === 'local') {
    showToast(
      tr(
        '当前图床为本地，请先在设置中选择远程图床',
        'Current host is Local — select a remote image host in Settings first'
      )
    );
    return;
  }
  if (state.uploading) return;

  const markdown = getCurrentMarkdown();
  const locals = collectLocalImageRefs(markdown);
  if (locals.length === 0) {
    showToast(tr('文档中没有本地图片', 'No local images found in this document'));
    return;
  }

  state.uploading = true;
  showToast(
    isZh()
      ? `正在上传 ${locals.length} 张本地图片…`
      : `Uploading ${locals.length} local image${locals.length === 1 ? '' : 's'}…`,
    12_000
  );
  let next = markdown;
  let ok = 0;
  let failed = 0;
  try {
    for (const item of locals) {
      try {
        const remoteUrl = await uploadRelativeLocalImage(item.url, item.fileName, state.defaultHost);
        const escaped = item.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        next = next.replace(
          new RegExp(`(!\\[[^\\]]*\\]\\()(?:\\./)?${escaped}((?:\\s+"[^"]*")?\\))`, 'g'),
          `$1${remoteUrl}$2`
        );
        ok += 1;
      } catch {
        failed += 1;
      }
    }
    if (ok > 0) await applyContentReplace(next);
    if (failed === 0) {
      const hostTitle = getHosts().find((h) => h.id === state.defaultHost)?.title ?? state.defaultHost;
      showToast(isZh() ? `✦ 已上传 ${ok} 张 → ${hostTitle}` : `✦ Uploaded ${ok} → ${hostTitle}`);
    } else {
      showToast(isZh() ? `上传完成：成功 ${ok}，失败 ${failed}` : `Upload finished: ${ok} succeeded, ${failed} failed`);
    }
  } finally {
    state.uploading = false;
  }
}

// ==================== Outline Jump & Scroll Spy ====================

function collectEditorHeadings(): HTMLElement[] {
  const root =
    state.mode === 'rich'
      ? document.querySelector('.milkdown-host .ProseMirror')
      : document.querySelector('[data-preview]');
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')).filter(
    (el) => !el.closest('pre, .cm-editor, .milkdown-slash-menu, .preview-panel')
  );
}

function setActiveOutlineIndex(index: number): void {
  document.querySelectorAll<HTMLElement>('.outline-item').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.outlineIndex) === index);
  });
}

function scrollHeadingIntoEditor(heading: HTMLElement): void {
  const pane = heading.closest('.rich-pane, .preview-pane') as HTMLElement | null;
  if (!pane) {
    heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const paneRect = pane.getBoundingClientRect();
  const headRect = heading.getBoundingClientRect();
  const nextTop = pane.scrollTop + (headRect.top - paneRect.top) - 20;
  pane.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
}

function jumpToOutlineLine(line: number, index?: number): void {
  if ((state.mode === 'src' || state.mode === 'split') && source) {
    source.jumpToLine(line);
  }
  const reveal = (idx?: number) => {
    if (state.mode !== 'split' && state.mode !== 'rich') return false;
    const headings = collectEditorHeadings();
    let heading: HTMLElement | undefined;
    if (typeof idx === 'number' && idx >= 0) heading = headings[idx];
    if (!heading) {
      const items = extractOutline(state.markdown);
      const found = items.findIndex((entry) => entry.line === line);
      heading = headings[found];
    }
    if (!heading) return false;
    scrollHeadingIntoEditor(heading);
    return true;
  };
  if (!reveal(index) && state.mode === 'rich') {
    requestAnimationFrame(() => reveal(index));
  }
  if (typeof index === 'number') setActiveOutlineIndex(index);
}

function syncOutlineScrollSpy(pane: HTMLElement): void {
  if (state.sidebarTab !== 'outline') return;
  if (state.mode === 'src' && source) {
    const items = extractOutline(state.markdown);
    if (!items.length) return;
    const topLine = source.getTopVisibleLine();
    let activeIdx = 0;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i]!.line <= topLine + 3) activeIdx = i;
      else break;
    }
    setActiveOutlineIndex(activeIdx);
    return;
  }

  const headings = collectEditorHeadings();
  if (!headings.length) return;
  const paneTop = pane.getBoundingClientRect().top;
  let activeIdx = 0;
  for (let i = 0; i < headings.length; i += 1) {
    const top = headings[i]!.getBoundingClientRect().top - paneTop;
    if (top <= 96) activeIdx = i;
    else break;
  }
  setActiveOutlineIndex(activeIdx);
}

// ==================== Jump to Line Dialog (Ctrl+G) ====================

function openGotoLineDialog(): void {
  if (state.view !== 'editor') return;
  if (state.mode === 'rich') {
    showToast(tr('跳转到行仅适用于源码 / 分屏模式', 'Go to Line is available in Source / Split modes'));
    return;
  }
  const existing = document.querySelector('[data-goto-overlay]');
  if (existing) return;

  const totalLines = state.markdown.split('\n').length;
  const host = document.querySelector<HTMLElement>('[data-confirm-slot]') ?? document.body;
  const wrap = document.createElement('div');
  wrap.className = 'palette';
  wrap.dataset.gotoOverlay = '1';
  wrap.innerHTML = `
    <div class="palette-card" style="width:min(320px,90vw)">
      <div class="palette-input">
        <span style="color:var(--acc-b)">#</span>
        <input data-goto-input type="number" min="1" max="${totalLines}" value="${state.cursorLine}" placeholder="${tr('行号', 'Line')} (1 - ${totalLines})" />
        <span class="kbd">Enter</span>
      </div>
    </div>`;

  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });
  const input = wrap.querySelector<HTMLInputElement>('[data-goto-input]');
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const ln = Math.max(1, Math.min(totalLines, Number(input.value) || 1));
      close();
      source?.jumpToLine(ln - 1);
    }
  });
  host.appendChild(wrap);
  input?.focus();
  input?.select();
}

// ==================== History, Export (Rich HTML / Real PNG / Media DOCX), Print, Update ====================

async function loadHistory(): Promise<void> {
  try {
    const result = await sendBridgeRequest<{ items: SnapshotItem[] }>('history:list', {
      filePath: state.filePath ?? null
    });
    state.historyItems = result.items ?? [];
  } catch {
    state.historyItems = [];
  }
}

async function saveHistorySnapshot(kind = 'manual'): Promise<void> {
  try {
    await sendBridgeRequest('history:save', {
      filePath: state.filePath ?? null,
      markdown: normalizeMarkdown(getCurrentMarkdown()),
      kind
    });
    if (kind !== 'auto') showToast(tr('已保存版本快照', 'Snapshot saved'));
    if ((state.historyOpen || (state.settingsOpen && state.settingsTab === 'history')) && kind !== 'auto') {
      await loadHistory();
      renderOverlays();
    }
  } catch (error) {
    if (kind !== 'auto') showToast(error instanceof Error ? error.message : tr('快照失败', 'Snapshot failed'));
  }
}

async function restoreSnapshot(id: string): Promise<void> {
  try {
    const result = await sendBridgeRequest<{ markdown: string }>('history:load', {
      id,
      filePath: state.filePath ?? null
    });
    state.historyOpen = false;
    state.settingsOpen = false;
    state.historyDiffId = undefined;
    state.historyDiffText = undefined;
    renderOverlays();
    const restoredMsg = tr('已恢复此版本（未自动保存到文件）', 'Snapshot restored (not saved to disk yet)');
    if (state.view !== 'editor') {
      openDocumentInTab(result.markdown, state.filePath, true);
      showToast(restoredMsg);
      return;
    }
    await applyContentReplace(result.markdown);
    showToast(restoredMsg);
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('恢复失败', 'Restore failed'));
  }
}

async function exportDocument(format: 'html' | 'pdf' | 'word' | 'png'): Promise<void> {
  if (format === 'pdf') {
    await printDocument();
    return;
  }
  try {
    const md = normalizeMarkdown(getCurrentMarkdown());
    const title = fileName().replace(/\.md$/i, '') || tr('导出', 'export');
    const dark = state.theme === 'dark';

    if (format === 'html') {
      showToast(
        tr('正在生成完整 HTML（含图表、公式与图片）…', 'Generating standalone HTML (diagrams, math & images)…'),
        8000
      );
      const { buildStandaloneHtml } = await import('./editor/export');
      const renderedHtml = await buildStandaloneHtml({ title, markdown: md, dark });
      const result = await sendBridgeRequest<{ cancelled?: boolean; note?: string }>('export:file', {
        format: 'html',
        markdown: md,
        title,
        dark,
        renderedHtml
      });
      if (!result.cancelled) showToast(result.note ?? tr('✦ 已导出 HTML', '✦ Exported HTML'));
      return;
    }

    if (format === 'word') {
      showToast(
        tr('正在生成 Word（嵌入图片与 Mermaid 图表）…', 'Generating Word document (embedding images & Mermaid)…'),
        12000
      );
      const { prepareDocxAssets } = await import('./editor/export');
      const { docxMedia, mermaidPngs } = await prepareDocxAssets(md);
      const result = await sendBridgeRequest<{ cancelled?: boolean; note?: string }>('export:file', {
        format: 'word',
        markdown: md,
        title,
        dark: false,
        docxMedia,
        mermaidPngs
      });
      if (!result.cancelled) showToast(result.note ?? tr('✦ 已导出 Word (.docx)', '✦ Exported Word (.docx)'));
      return;
    }

    if (format === 'png') {
      showToast(tr('正在渲染高清 PNG 长图…', 'Rendering high-DPI PNG image…'), 10000);
      const { renderDocumentToPngBase64 } = await import('./editor/export');
      const pngBase64 = await renderDocumentToPngBase64({ title, markdown: md, dark });
      const result = await sendBridgeRequest<{ cancelled?: boolean; note?: string }>('export:file', {
        format: 'png',
        markdown: md,
        title,
        dark,
        pngBase64
      });
      if (!result.cancelled) showToast(result.note ?? tr('✦ 已导出 PNG 图片', '✦ Exported PNG image'));
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('导出失败', 'Export failed'));
  }
}

async function printDocument(): Promise<void> {
  if (state.view !== 'editor') {
    showToast(tr('请先打开文档再打印', 'Please open a document before printing'));
    return;
  }
  try {
    showToast(tr('正在准备打印（渲染图表与图片）…', 'Preparing print view (diagrams & images)…'), 5000);
    const storage = normalizeMarkdown(getCurrentMarkdown());
    const forPrint = await expandImagesForDisplay(storage);
    const { printInApp } = await import('./editor/print');
    await printInApp({
      title: fileName().replace(/\.md$/i, '') || 'MahoDown',
      markdownForDisplay: forPrint,
      dark: false
    });
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('打印失败', 'Print failed'));
  }
}

async function checkForUpdates(): Promise<void> {
  showToast(tr('正在检查更新…', 'Checking for updates…'), 12_000);
  try {
    const result = await sendBridgeRequest<UpdateCheckResult>('app:checkUpdate', {});
    state.updateDialog = result;
  } catch (error) {
    state.updateDialog = {
      ok: false,
      configured: true,
      currentVersion: __APP_VERSION__,
      message: error instanceof Error ? error.message : tr('检查更新失败', 'Update check failed'),
      htmlUrl: 'https://github.com/AonagiYuna/MahoDown/releases',
      releasesUrl: 'https://github.com/AonagiYuna/MahoDown/releases',
      repoUrl: 'https://github.com/AonagiYuna/MahoDown'
    };
  }
  state.toast = '';
  const toastEl = document.querySelector<HTMLElement>('[data-toast]');
  if (toastEl) toastEl.hidden = true;
  state.settingsOpen = false;
  renderOverlays();
}

async function openExternalUrl(url: string): Promise<void> {
  const target = url.trim();
  if (!target) return;
  try {
    await sendBridgeRequest('app:openExternal', { url: target });
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('无法打开链接', 'Failed to open link'));
  }
}

async function applyInAppUpdate(): Promise<void> {
  const info = state.updateDialog;
  if (!info?.updateAvailable) {
    showToast(tr('当前已是最新版本', 'You are already on the latest version'));
    return;
  }
  if (state.view === 'editor' && anyTabDirty()) {
    const choice = await askUnsavedChanges(tr('安装更新', 'installing the update'));
    if (choice === 'cancel') return;
    if (choice === 'save') {
      const saved = await saveAllDirtyTabs();
      if (!saved) return;
    }
  }
  showToast(tr('正在下载更新，请稍候…', 'Downloading update, please wait…'), 120_000);
  try {
    const result = await sendBridgeRequest<{ skipped?: boolean; message?: string }>('app:applyUpdate', {});
    if (result.skipped) {
      showToast(result.message || tr('已是最新版本', 'Already up to date'));
      return;
    }
    showToast(result.message || tr('安装程序已启动，应用即将退出', 'Installer started; MahoDown will now exit'), 8_000);
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('更新失败', 'Update failed'));
  }
}

// ==================== Document Operations ====================

async function newDocument(inNewTab = false): Promise<void> {
  if (!inNewTab && state.view === 'editor' && state.tabs.length <= 1 && recomputeDirty(false)) {
    const choice = await askUnsavedChanges(tr('新建文档', 'creating a new document'));
    if (choice === 'cancel') return;
    if (choice === 'save') {
      const saved = await saveDocument(false);
      if (!saved) return;
    }
  }

  if (typeof window.__TAURI_INTERNALS__ === 'undefined' && !window.chrome?.webview) {
    openDocumentInTab(blankDocumentMarkdown(), undefined, false);
    return;
  }
  try {
    const result = await sendBridgeRequest<{ cancelled?: boolean; markdown?: string }>('file:new', {});
    if (result.cancelled) return;
    const md = result.markdown ?? blankDocumentMarkdown();
    openDocumentInTab(md, undefined, false);
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('新建失败', 'Failed to create document'));
  }
}

async function openDocument(path?: string): Promise<void> {
  try {
    const result = await sendBridgeRequest<{
      cancelled?: boolean;
      markdown?: string;
      filePath?: string | null;
    }>('file:open', path ? { filePath: path } : {});
    if (result.cancelled) return;
    openDocumentInTab(result.markdown ?? '', result.filePath ?? undefined, false);
    void loadRecent();
    void refreshDirectoryTree();
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('打开失败', 'Failed to open file'));
  }
}

async function saveDocument(saveAs = false): Promise<boolean> {
  if (saveInFlight) return false;
  saveInFlight = true;
  try {
    const markdown = normalizeMarkdown(getCurrentMarkdown());
    const hasPath = Boolean(state.filePath && state.filePath.trim());
    const command = saveAs || !hasPath ? 'file:saveAs' : 'file:save';
    const result = await sendBridgeRequest<{ cancelled?: boolean; filePath?: string }>(command, {
      filePath: saveAs ? null : state.filePath ?? null,
      markdown
    });
    if (result.cancelled) return false;
    if (result.filePath && result.filePath.trim()) {
      state.filePath = result.filePath;
    }
    state.externalConflict = null;
    renderBanners();
    markClean(markdown);
    showToast(tr('✦ 已保存', '✦ Saved'));
    void loadRecent();
    void refreshDirectoryTree();
    updateDocNameChrome();
    window.setTimeout(() => {
      lastSavedMarkdown = currentStorageMarkdown();
      state.isDirty = false;
      syncActiveTabFromState();
      updateSaveChrome();
      renderTabBar();
      const anyDirty = state.tabs.some((t) => t.isDirty);
      void sendBridgeRequest('app:setDirtyState', { isDirty: anyDirty }).catch(() => undefined);
    }, 300);
    return true;
  } catch (error) {
    showToast(error instanceof Error ? error.message : tr('保存失败', 'Failed to save'));
    return false;
  } finally {
    saveInFlight = false;
  }
}

function formatCurrentCjkSpacing(): void {
  if (state.view !== 'editor') return;
  const current = getCurrentMarkdown();
  const formatted = formatCjkSpacing(current);
  if (normalizeMarkdown(formatted) === normalizeMarkdown(current)) {
    showToast(tr('中英文空格已规范，无需调整', 'CJK/Latin spacing is already formatted'));
    return;
  }
  void applyContentReplace(formatted).then(() =>
    showToast(tr('✦ 已完成中英文空格排版', '✦ Formatted CJK/Latin spacing'))
  );
}

// ==================== Focus Pill Timer & Chrome State ====================

function toggleFocusTimer(): void {
  state.focusTimerRunning = !state.focusTimerRunning;
  window.clearInterval(focusTickTimer);
  if (state.focusTimerRunning) {
    focusTickTimer = window.setInterval(() => {
      state.focusTimerSeconds += 1;
      const el = document.querySelector('[data-focus-timer-txt]');
      if (el) el.textContent = formatTimer(state.focusTimerSeconds);
    }, 1000);
  }
  updateFocusPill();
}

function updateFocusPill(): void {
  const focusSlot = document.querySelector<HTMLElement>('[data-focus-pill-slot]');
  if (!focusSlot) return;
  if (!state.focus) {
    focusSlot.replaceChildren();
    return;
  }
  const words = countWords(state.markdown);
  const delta = Math.max(0, words - state.sessionStartWords);
  const atmName = getAtmospheres().find((a) => a.id === state.atmosphere)?.title ?? tr('宣纸', 'Paper');
  const wordsLabel = isZh()
    ? `${words.toLocaleString('zh-CN')} 字`
    : `${words.toLocaleString('en-US')} words`;
  focusSlot.innerHTML = `
    <div class="focus-pill">
      <strong>✦ ${tr('专注', 'Focus')}</strong>
      <span data-status-words>${wordsLabel}</span>
      <span class="focus-delta" data-focus-delta>${delta > 0 ? `+${delta}` : ''}</span>
      <span class="focus-sep"></span>
      <button type="button" class="focus-mini-btn ${state.focusTimerRunning ? 'on' : ''}" data-focus-timer title="${tr('点击开始/暂停计时 · 右键归零', 'Click to start/pause · Right-click to reset')}">${state.focusTimerRunning ? '⏸' : '▶'} <span data-focus-timer-txt>${formatTimer(state.focusTimerSeconds)}</span></button>
      <button type="button" class="focus-mini-btn ${state.typewriterMode ? 'on' : ''}" data-focus-typewriter title="${tr('打字机居中滚动', 'Typewriter Scrolling')}">${tr('打字机', 'Typewriter')}</button>
      <button type="button" class="focus-mini-btn ${state.focusSpotlight ? 'on' : ''}" data-focus-spotlight title="${tr('段落聚光灯', 'Paragraph Spotlight')}">${tr('聚光灯', 'Spotlight')}</button>
      <button type="button" class="focus-mini-btn" data-focus-atm title="${tr('切换写作氛围', 'Cycle Atmosphere')}">${escapeHtml(atmName)}</button>
      <button type="button" class="focus-mini-btn" data-focus-exit title="${tr('退出专注', 'Exit Focus')} ${escapeHtml(modKey('Ctrl+E'))}">${tr('退出', 'Exit')}</button>
    </div>`;

  const timerBtn = focusSlot.querySelector<HTMLElement>('[data-focus-timer]');
  timerBtn?.addEventListener('click', () => toggleFocusTimer());
  timerBtn?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    state.focusTimerSeconds = 0;
    const el = focusSlot.querySelector('[data-focus-timer-txt]');
    if (el) el.textContent = '00:00';
  });
  focusSlot.querySelector('[data-focus-typewriter]')?.addEventListener('click', () => {
    state.typewriterMode = !state.typewriterMode;
    applyEditorPreferences();
    void persistSettings().catch(() => undefined);
  });
  focusSlot.querySelector('[data-focus-spotlight]')?.addEventListener('click', () => {
    state.focusSpotlight = !state.focusSpotlight;
    applyEditorPreferences();
    void persistSettings().catch(() => undefined);
  });
  focusSlot.querySelector('[data-focus-atm]')?.addEventListener('click', () => cycleAtmosphere());
  focusSlot.querySelector('[data-focus-exit]')?.addEventListener('click', () => {
    state.focus = false;
    updateChromeClasses();
  });
}

function syncModeIndicator(animate = true): void {
  const seg = document.querySelector<HTMLElement>('.seg');
  const indicator = seg?.querySelector<HTMLElement>('[data-mode-indicator]');
  const activeBtn = seg?.querySelector<HTMLElement>(`[data-mode="${state.mode}"]`);
  if (!seg || !indicator || !activeBtn) return;
  const x = activeBtn.offsetLeft;
  const w = activeBtn.offsetWidth;
  if (w <= 0) return;
  if (!animate) {
    indicator.classList.add('no-anim');
  }
  indicator.style.transform = `translate3d(${x}px, 0, 0)`;
  indicator.style.width = `${w}px`;
  indicator.style.opacity = '1';
  if (!animate) {
    void indicator.offsetWidth;
    indicator.classList.remove('no-anim');
  }
}

function updateChromeClasses(): void {
  const shell = document.querySelector<HTMLElement>('[data-shell]');
  if (!shell) return;
  shell.classList.toggle('focus-mode', state.focus);
  shell.classList.toggle('no-status', !state.showStatus);
  shell.classList.toggle('no-outline', state.focus || !state.showOutline);
  shell.classList.toggle('typewriter-mode', state.typewriterMode);
  shell.classList.toggle('spotlight-mode', state.focusSpotlight);

  document.querySelector('[data-action="toggle-focus"]')?.classList.toggle('on', state.focus);
  document.querySelectorAll<HTMLElement>('[data-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === state.mode);
  });
  syncModeIndicator(true);

  updateFocusPill();
  renderTabBar();
  updateStatusExtras();
}

function setMode(mode: EditorMode): void {
  if (state.mode === mode) return;
  state.markdown = getCurrentMarkdown();
  state.mode = mode;
  updateChromeClasses();
  mountEditorStage();
  if (state.searchOpen) {
    runFind(false);
    window.setTimeout(() => {
      if (state.searchOpen) runFind(false);
    }, 160);
  }
}

// ==================== Menu & Command Palette ====================

function renderAppMenuHtml(): string {
  const k = (s: string) => escapeHtml(modKey(s));
  const themeSeg = (id: 'system' | 'light' | 'dark', label: string) =>
    `<button type="button" class="menu-theme-opt ${state.themePreference === id ? 'active' : ''}" data-theme-pref="${id}">${label}</button>`;
  const atmTitle = getAtmospheres().find((a) => a.id === state.atmosphere)?.title ?? '';

  return `
  <div class="menu-backdrop" data-menu-backdrop></div>
  <div class="app-menu" role="menu" aria-label="${tr('主菜单', 'Main Menu')}">
    <div class="menu-section-label">${tr('文件', 'File')}</div>
    <button type="button" class="menu-item" data-menu="new">${tr('新建标签', 'New Tab')}<span class="kbd">${k('Ctrl+T')}</span></button>
    <button type="button" class="menu-item" data-menu="open">${tr('打开文件…', 'Open File…')}<span class="kbd">${k('Ctrl+O')}</span></button>
    <button type="button" class="menu-item" data-menu="open-folder">${tr('打开文件夹…', 'Open Folder…')}</button>
    <button type="button" class="menu-item" data-menu="save">${tr('保存', 'Save')}<span class="kbd">${k('Ctrl+S')}</span></button>
    <button type="button" class="menu-item" data-menu="saveas">${tr('另存为…', 'Save As…')}<span class="kbd">${k('Ctrl+Shift+S')}</span></button>
    <div class="menu-section-label" style="margin-top:4px">${tr('导出 / 打印', 'Export & Print')}</div>
    <button type="button" class="menu-item" data-menu="print">${tr('打印 / PDF…', 'Print / PDF…')}<span class="kbd">${k('Ctrl+P')}</span></button>
    <div class="menu-item menu-parent" tabindex="0" role="menuitem" aria-haspopup="true">
      <span>${tr('导出', 'Export')}</span><span class="chev">›</span>
      <div class="menu-sub" role="menu" aria-label="${tr('导出格式', 'Export Formats')}">
        <button type="button" class="menu-item" data-menu="export-html">HTML<span class="kbd">${tr('单文件网页', 'Standalone')}</span></button>
        <button type="button" class="menu-item" data-menu="export-pdf">PDF<span class="kbd">${tr('打印另存', 'Print PDF')}</span></button>
        <button type="button" class="menu-item" data-menu="export-word">Word<span class="kbd">${tr('含图/表格', 'Native .docx')}</span></button>
        <button type="button" class="menu-item" data-menu="export-png">PNG<span class="kbd">${tr('高清长图', 'High-DPI')}</span></button>
      </div>
    </div>

    <div class="menu-section-label menu-section-divider">${tr('视图与氛围', 'View & Atmosphere')}</div>
    <div class="menu-item menu-item-static">${tr('主题', 'Theme')}
      <span class="menu-theme-seg">
        ${themeSeg('system', tr('系统', 'Auto'))}
        ${themeSeg('light', tr('浅', 'Light'))}
        ${themeSeg('dark', tr('深', 'Dark'))}
      </span>
    </div>
    <div class="menu-item menu-parent" tabindex="0" role="menuitem" aria-haspopup="true">
      <span>${tr('写作氛围与视图', 'Atmosphere & Layout')}</span><span class="chev">›</span>
      <div class="menu-sub" role="menu" aria-label="${tr('写作氛围与视图', 'Atmosphere & Layout')}">
        <button type="button" class="menu-item" data-menu="cycle-atm">${tr('切换氛围', 'Atmosphere')}<span class="kbd">${escapeHtml(atmTitle)}</span></button>
        <button type="button" class="menu-item" data-menu="typewriter">${tr('打字机居中滚动', 'Typewriter Mode')}${state.typewriterMode ? '<span class="menu-check">✦</span>' : ''}</button>
        <button type="button" class="menu-item" data-menu="spotlight">${tr('段落聚光灯', 'Paragraph Spotlight')}${state.focusSpotlight ? '<span class="menu-check">✦</span>' : ''}</button>
        <button type="button" class="menu-item" data-menu="outline">${tr('侧栏（大纲/文件）', 'Sidebar (Outline / Files)')}${state.showOutline ? '<span class="menu-check">✦</span>' : ''}</button>
        <button type="button" class="menu-item" data-menu="status">${tr('状态栏', 'Status Bar')}${state.showStatus ? '<span class="menu-check">✦</span>' : ''}</button>
      </div>
    </div>

    <div class="menu-section-label menu-section-divider">${tr('工具', 'Tools')}</div>
    <button type="button" class="menu-item" data-menu="search">${tr('查找 / 正则…', 'Find / Regex…')}<span class="kbd">${k('Ctrl+F')}</span></button>
    <button type="button" class="menu-item" data-menu="replace">${tr('替换…', 'Replace…')}<span class="kbd">${k('Ctrl+H')}</span></button>
    <div class="menu-item menu-parent" tabindex="0" role="menuitem" aria-haspopup="true">
      <span>${tr('图片与排版', 'Images & Formatting')}</span><span class="chev">›</span>
      <div class="menu-sub" role="menu" aria-label="${tr('图片与排版', 'Images & Formatting')}">
        <button type="button" class="menu-item" data-menu="upload-all">${tr('上传全部本地图片', 'Upload All Local Images')}</button>
        <button type="button" class="menu-item" data-menu="cleanup-img">${tr('清理未引用本地图片', 'Clean Unused Local Images')}</button>
        <button type="button" class="menu-item" data-menu="format-cjk">${tr('中英文空格排版', 'Format CJK/Latin Spacing')}</button>
      </div>
    </div>
    <div class="menu-item menu-parent" tabindex="0" role="menuitem" aria-haspopup="true">
      <span>✦ ${tr('AI 处理', 'AI Assistant')}</span><span class="chev">›</span>
      <div class="menu-sub" role="menu" aria-label="${tr('AI 处理', 'AI Assistant')}">
        <button type="button" class="menu-item" data-menu="ai-chat">✦ ${tr('AI 对话…', 'AI Chat…')}<span class="kbd">${tr('侧栏', 'Panel')}</span></button>
        <button type="button" class="menu-item" data-menu="ai-polish">${tr('润色选中', 'Polish Selection')}</button>
        <button type="button" class="menu-item" data-menu="ai-continue">${tr('续写下一段', 'Continue Writing')}</button>
        <button type="button" class="menu-item" data-menu="ai-translate">${tr('翻译选中', 'Translate Selection')}</button>
      </div>
    </div>
    <button type="button" class="menu-item" data-menu="history">${tr('版本历史', 'Version History')}<span class="kbd">${k('Ctrl+Shift+H')}</span></button>
    <button type="button" class="menu-item" data-menu="settings">${tr('设置…', 'Settings…')}<span class="kbd">${k('Ctrl+,')}</span></button>

    <div class="menu-section-label menu-section-divider">${tr('帮助', 'Help')}</div>
    <button type="button" class="menu-item" data-menu="shortcuts">${tr('快捷键一览', 'Keyboard Shortcuts')}</button>
    <button type="button" class="menu-item" data-menu="update">${tr('检查更新', 'Check for Updates')}</button>
    <button type="button" class="menu-item" data-menu="about">${tr('关于', 'About')}</button>
  </div>`;
}

function setMenuOpen(open: boolean): void {
  state.menuOpen = open;
  const seq = ++menuAnimSeq;
  document.querySelector('.brand-menu-btn')?.classList.toggle('open', open);
  const slot = document.querySelector<HTMLElement>('[data-menu-slot]');
  if (!slot) return;
  if (!open) {
    const menu = slot.querySelector<HTMLElement>('.app-menu');
    const backdrop = slot.querySelector<HTMLElement>('.menu-backdrop');
    if (menu) {
      menu.classList.add('closing');
      backdrop?.classList.add('closing');
      window.setTimeout(() => {
        if (menuAnimSeq === seq && !state.menuOpen) {
          slot.replaceChildren();
        }
      }, 135);
    } else {
      slot.replaceChildren();
    }
    return;
  }
  slot.innerHTML = renderAppMenuHtml();
  slot.querySelector('[data-menu-backdrop]')?.addEventListener('click', () => setMenuOpen(false));
  slot.querySelectorAll<HTMLElement>('[data-theme-pref]').forEach((el) => {
    el.addEventListener('click', (event) => {
      event.stopPropagation();
      const pref = el.dataset.themePref as 'system' | 'light' | 'dark';
      setThemePreference(pref);
      slot.querySelectorAll<HTMLElement>('[data-theme-pref]').forEach((b) => {
        b.classList.toggle('active', b.dataset.themePref === pref);
      });
    });
  });
  slot.querySelectorAll<HTMLElement>('[data-menu]').forEach((el) => {
    el.addEventListener('click', () => {
      const cmd = el.dataset.menu;
      setMenuOpen(false);
      runMenuCommand(cmd);
    });
  });
}

function runMenuCommand(cmd: string | undefined): void {
  if (!cmd) return;
  switch (cmd) {
    case 'new':
      void newDocument(true);
      break;
    case 'open':
      void openDocument();
      break;
    case 'open-folder':
      void pickWorkspaceFolder();
      break;
    case 'save':
      void saveDocument(false);
      break;
    case 'saveas':
      void saveDocument(true);
      break;
    case 'print':
      void printDocument();
      break;
    case 'export-html':
      void exportDocument('html');
      break;
    case 'export-pdf':
      void exportDocument('pdf');
      break;
    case 'export-word':
      void exportDocument('word');
      break;
    case 'export-png':
      void exportDocument('png');
      break;
    case 'cycle-atm':
      cycleAtmosphere();
      break;
    case 'typewriter':
      state.typewriterMode = !state.typewriterMode;
      applyEditorPreferences();
      void persistSettings().catch(() => undefined);
      break;
    case 'spotlight':
      state.focusSpotlight = !state.focusSpotlight;
      applyEditorPreferences();
      void persistSettings().catch(() => undefined);
      break;
    case 'search':
      openFindBar(false);
      break;
    case 'replace':
      openFindBar(true);
      break;
    case 'ai-polish':
      void runAiAction('polish');
      break;
    case 'ai-continue':
      void runAiAction('continue');
      break;
    case 'ai-translate':
      void runAiAction('translate');
      break;
    case 'ai-chat':
      openAiPanel();
      break;
    case 'format-cjk':
      formatCurrentCjkSpacing();
      break;
    case 'cleanup-img':
      void cleanupUnusedLocalImages();
      break;
    case 'outline':
      state.showOutline = !state.showOutline;
      updateChromeClasses();
      break;
    case 'status':
      state.showStatus = !state.showStatus;
      updateChromeClasses();
      break;
    case 'upload-all':
      void uploadAllLocalImages();
      break;
    case 'history':
      state.historyOpen = true;
      void loadHistory().then(() => renderOverlays());
      renderOverlays();
      break;
    case 'settings':
      state.settingsOpen = true;
      state.settingsTab = 'editor';
      renderOverlays();
      break;
    case 'shortcuts':
      state.settingsOpen = true;
      state.settingsTab = 'shortcuts';
      renderOverlays();
      break;
    case 'update':
      void checkForUpdates();
      break;
    case 'about':
      state.settingsOpen = true;
      state.settingsTab = 'general';
      renderOverlays();
      break;
  }
}

function getPaletteItems(): PaletteItem[] {
  const q = state.paletteQuery.trim().toLowerCase();
  const all: PaletteItem[] = [
    { id: 'save', label: tr('保存', 'Save'), kbd: 'Ctrl+S', run: () => void saveDocument(false) },
    { id: 'saveas', label: tr('另存为…', 'Save As…'), kbd: 'Ctrl+Shift+S', run: () => void saveDocument(true) },
    { id: 'open', label: tr('打开文件…', 'Open File…'), kbd: 'Ctrl+O', run: () => void openDocument() },
    { id: 'open-folder', label: tr('打开文件夹到侧栏…', 'Open Folder in Sidebar…'), run: () => void pickWorkspaceFolder() },
    { id: 'new-tab', label: tr('新建标签页', 'New Tab'), kbd: 'Ctrl+T', run: () => void newDocument(true) },
    { id: 'goto-line', label: tr('跳转到行…', 'Go to Line…'), kbd: 'Ctrl+G', run: () => openGotoLineDialog() },
    {
      id: 'focus',
      label: tr('切换专注模式', 'Toggle Focus Mode'),
      kbd: 'Ctrl+E',
      run: () => {
        state.focus = !state.focus;
        updateChromeClasses();
      }
    },
    {
      id: 'cycle-atm',
      label: tr('切换写作氛围（宣纸/羊皮纸/森雾/极光）', 'Cycle Writing Atmosphere (Paper / Sepia / Forest / Aurora)'),
      run: () => cycleAtmosphere()
    },
    {
      id: 'typewriter',
      label: tr('切换打字机居中滚动', 'Toggle Typewriter Scrolling'),
      run: () => {
        state.typewriterMode = !state.typewriterMode;
        applyEditorPreferences();
        void persistSettings().catch(() => undefined);
      }
    },
    {
      id: 'spotlight',
      label: tr('切换段落聚光灯', 'Toggle Paragraph Spotlight'),
      run: () => {
        state.focusSpotlight = !state.focusSpotlight;
        applyEditorPreferences();
        void persistSettings().catch(() => undefined);
      }
    },
    {
      id: 'settings',
      label: tr('打开设置', 'Open Settings'),
      kbd: 'Ctrl+,',
      run: () => {
        state.settingsOpen = true;
        renderOverlays();
      }
    },
    {
      id: 'history',
      label: tr('版本历史', 'Version History'),
      kbd: 'Ctrl+Shift+H',
      run: () => {
        state.historyOpen = true;
        renderOverlays();
        void loadHistory().then(() => renderOverlays());
      }
    },
    { id: 'snapshot', label: tr('保存版本快照', 'Save Version Snapshot'), run: () => void saveHistorySnapshot('manual') },
    { id: 'print', label: tr('打印 / 导出 PDF…', 'Print / Export PDF…'), kbd: 'Ctrl+P', run: () => void printDocument() },
    { id: 'export-html', label: tr('导出 HTML', 'Export HTML'), run: () => void exportDocument('html') },
    { id: 'export-word', label: tr('导出 Word (.docx 含图片与图表)', 'Export Word (.docx with images & diagrams)'), run: () => void exportDocument('word') },
    { id: 'export-png', label: tr('导出 PNG 长图', 'Export High-DPI PNG'), run: () => void exportDocument('png') },
    { id: 'upload-all', label: tr('上传全部本地图片到图床', 'Upload All Local Images to Host'), run: () => void uploadAllLocalImages() },
    { id: 'cleanup-img', label: tr('扫描并清理未引用本地图片', 'Scan & Clean Unused Local Images'), run: () => void cleanupUnusedLocalImages() },
    { id: 'format-cjk', label: tr('格式化全文中英文空格', 'Format CJK/Latin Spacing'), run: () => formatCurrentCjkSpacing() },
    { id: 'search', label: tr('查找（支持正则 / 全词）', 'Find (Regex / Whole Word)'), kbd: 'Ctrl+F', run: () => openFindBar(false) },
    { id: 'replace', label: tr('替换', 'Find & Replace'), kbd: 'Ctrl+H', run: () => openFindBar(true) },
    { id: 'mode-rich', label: tr('切换到富文本', 'Switch to Rich Mode'), run: () => setMode('rich') },
    { id: 'mode-split', label: tr('切换到分屏', 'Switch to Split Mode'), run: () => setMode('split') },
    { id: 'mode-src', label: tr('切换到源码', 'Switch to Source Mode'), run: () => setMode('src') },
    { id: 'ai-chat', label: tr('✦ 打开 AI 对话侧栏', '✦ Open AI Chat Panel'), kbd: 'AI', run: () => openAiPanel() },
    { id: 'ai-polish', label: tr('✦ 润色选中内容', '✦ Polish Selection'), kbd: 'AI', run: () => void runAiAction('polish') },
    { id: 'ai-continue', label: tr('续写下一段', 'Continue Next Paragraph'), kbd: 'AI', run: () => void runAiAction('continue') },
    { id: 'ai-translate', label: tr('翻译选中内容', 'Translate Selection'), kbd: 'AI', run: () => void runAiAction('translate') },
    { id: 'check-update', label: tr('检查更新…', 'Check for Updates…'), run: () => void checkForUpdates() }
  ];
  return all.filter((item) => !q || item.label.toLowerCase().includes(q));
}

// ==================== Precise Line-Level Split Scroll Sync + Rich Spotlight ====================

function destroyEditors(): void {
  cleanupStageListeners?.();
  cleanupStageListeners = null;
  rich?.destroy();
  rich = undefined;
  richRoot = undefined;
  source?.destroy();
  source = undefined;
  sourceRoot = undefined;
}

function attachScrollSpy(pane: HTMLElement): () => void {
  let raf = 0;
  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      syncOutlineScrollSpy(pane);
    });
  };
  pane.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    pane.removeEventListener('scroll', onScroll);
    if (raf) cancelAnimationFrame(raf);
  };
}

type LineAnchor = { line: number; top: number };

/** Collect sorted `[data-source-line]` anchors once per preview change or resize (0 layout reads during scroll). */
function collectPreviewLineAnchors(previewPane: HTMLElement): LineAnchor[] {
  const paneRect = previewPane.getBoundingClientRect();
  const scrollTop = previewPane.scrollTop;
  const els = previewPane.querySelectorAll<HTMLElement>('[data-source-line]');
  const anchors: LineAnchor[] = [];
  for (let i = 0; i < els.length; i += 1) {
    const el = els[i]!;
    const ln = Number(el.dataset.sourceLine);
    if (Number.isNaN(ln)) continue;
    const top = Math.max(0, el.getBoundingClientRect().top - paneRect.top + scrollTop - 16);
    anchors.push({ line: ln, top });
  }
  anchors.sort((a, b) => a.line - b.line);
  return anchors;
}

/** O(log N) binary search bracket lookup on sorted anchors. */
function findAnchorBracket(
  anchors: LineAnchor[],
  value: number,
  key: 'line' | 'top'
): { prev: LineAnchor; next: LineAnchor } {
  const first = anchors[0]!;
  if (value < first[key]) {
    return { prev: { line: 0, top: 0 }, next: first };
  }
  let lo = 0;
  let hi = anchors.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (anchors[mid]![key] <= value) lo = mid;
    else hi = mid - 1;
  }
  return { prev: anchors[lo]!, next: anchors[lo + 1] ?? anchors[lo]! };
}

function bindSplitInteractions(srcEditor: SourceEditor, previewPane: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];
  const cmScroll = srcEditor.getScroller();
  let syncSource: 'cm' | 'preview' | null = null;
  let releaseTimer = 0;
  let cmScrollRaf = 0;
  let previewScrollRaf = 0;
  let cachedAnchors: LineAnchor[] = [];
  let anchorsDirty = true;

  const invalidateAnchors = () => {
    anchorsDirty = true;
  };
  splitAnchorsInvalidate = invalidateAnchors;

  const getAnchors = (): LineAnchor[] => {
    if (anchorsDirty) {
      cachedAnchors = collectPreviewLineAnchors(previewPane);
      anchorsDirty = false;
    }
    return cachedAnchors;
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(invalidateAnchors);
    ro.observe(previewPane);
    const prose = previewPane.querySelector('.prose');
    if (prose) ro.observe(prose);
    cleanups.push(() => ro.disconnect());
  }

  const lockSync = (who: 'cm' | 'preview') => {
    syncSource = who;
    window.clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(() => {
      syncSource = null;
    }, 80);
  };

  // 1. Source → Preview: rAF-coalesced O(log N) lookup with 0 forced layout thrashing!
  const onCmScroll = () => {
    if (syncSource === 'preview' || cmScrollRaf) return;
    cmScrollRaf = requestAnimationFrame(() => {
      cmScrollRaf = 0;
      if (syncSource === 'preview') return;
      lockSync('cm');
      const anchors = getAnchors();
      if (anchors.length < 2) {
        const maxFrom = Math.max(1, cmScroll.scrollHeight - cmScroll.clientHeight);
        const maxTo = Math.max(0, previewPane.scrollHeight - previewPane.clientHeight);
        previewPane.scrollTop = (cmScroll.scrollTop / maxFrom) * maxTo;
        return;
      }
      const topLine = srcEditor.getTopVisibleLine();
      const { prev, next } = findAnchorBracket(anchors, topLine, 'line');
      const span = next.line - prev.line;
      const frac = span > 0 ? Math.min(1, Math.max(0, (topLine - prev.line) / span)) : 0;
      previewPane.scrollTop = Math.max(0, prev.top + frac * (next.top - prev.top));
    });
  };

  // 2. Preview → Source: rAF-coalesced inverse O(log N) lookup!
  const onPreviewScroll = () => {
    if (syncSource === 'cm' || previewScrollRaf) return;
    previewScrollRaf = requestAnimationFrame(() => {
      previewScrollRaf = 0;
      if (syncSource === 'cm') return;
      lockSync('preview');
      const anchors = getAnchors();
      if (anchors.length < 2) {
        const maxFrom = Math.max(1, previewPane.scrollHeight - previewPane.clientHeight);
        const maxTo = Math.max(0, cmScroll.scrollHeight - cmScroll.clientHeight);
        cmScroll.scrollTop = (previewPane.scrollTop / maxFrom) * maxTo;
        return;
      }
      const curTop = previewPane.scrollTop;
      const { prev, next } = findAnchorBracket(anchors, curTop, 'top');
      const spanPx = next.top - prev.top;
      const frac = spanPx > 0 ? Math.min(1, Math.max(0, (curTop - prev.top) / spanPx)) : 0;
      srcEditor.scrollToSourceLine(prev.line + frac * (next.line - prev.line));
    });
  };

  cmScroll.addEventListener('scroll', onCmScroll, { passive: true });
  previewPane.addEventListener('scroll', onPreviewScroll, { passive: true });
  cleanups.push(() => {
    cmScroll.removeEventListener('scroll', onCmScroll);
    previewPane.removeEventListener('scroll', onPreviewScroll);
    if (cmScrollRaf) cancelAnimationFrame(cmScrollRaf);
    if (previewScrollRaf) cancelAnimationFrame(previewScrollRaf);
    window.clearTimeout(releaseTimer);
    if (splitAnchorsInvalidate === invalidateAnchors) splitAnchorsInvalidate = null;
  });
  cleanups.push(attachScrollSpy(previewPane));

  // Draggable split divider (rAF-throttled for 1000Hz mice)
  const stage = document.querySelector<HTMLElement>('[data-editor-stage]');
  const divider = stage?.querySelector<HTMLElement>('[data-split-divider]');
  const srcPane = stage?.querySelector<HTMLElement>('.source-pane');
  const applySplitRatio = () => {
    if (!srcPane) return;
    srcPane.style.flex = `0 0 ${Math.round(state.splitRatio * 1000) / 10}%`;
  };
  applySplitRatio();

  if (stage && divider && srcPane) {
    let dragging = false;
    let dragRaf = 0;
    let pendingClientX = 0;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragging = true;
      pendingClientX = event.clientX;
      divider.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      divider.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      pendingClientX = event.clientX;
      if (dragRaf) return;
      dragRaf = requestAnimationFrame(() => {
        dragRaf = 0;
        const rect = stage.getBoundingClientRect();
        if (rect.width <= 0) return;
        state.splitRatio = Math.min(0.8, Math.max(0.2, (pendingClientX - rect.left) / rect.width));
        applySplitRatio();
      });
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
      }
      divider.classList.remove('dragging');
      document.body.style.cursor = '';
      try {
        divider.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
      invalidateAnchors();
    };
    const onDblClick = () => {
      state.splitRatio = 0.5;
      applySplitRatio();
      invalidateAnchors();
    };
    divider.addEventListener('pointerdown', onPointerDown);
    divider.addEventListener('pointermove', onPointerMove);
    divider.addEventListener('pointerup', onPointerUp);
    divider.addEventListener('pointercancel', onPointerUp);
    divider.addEventListener('dblclick', onDblClick);
    cleanups.push(() => {
      if (dragRaf) cancelAnimationFrame(dragRaf);
      divider.removeEventListener('pointerdown', onPointerDown);
      divider.removeEventListener('pointermove', onPointerMove);
      divider.removeEventListener('pointerup', onPointerUp);
      divider.removeEventListener('pointercancel', onPointerUp);
      divider.removeEventListener('dblclick', onDblClick);
    });
  }

  return () => cleanups.forEach((fn) => fn());
}

/** Rich mode: update `.is-active-block` for Spotlight + smooth vertical centering for Typewriter Mode! */
function bindRichFocusEffects(richPane: HTMLElement): () => void {
  const updateActiveBlock = () => {
    if (!state.focusSpotlight && !state.typewriterMode) return;
    const pm = richPane.querySelector<HTMLElement>('.ProseMirror');
    if (!pm) return;
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode || !pm.contains(sel.anchorNode)) return;
    let node: Node | null = sel.anchorNode;
    while (node && node.parentNode !== pm) {
      node = node.parentNode;
    }
    if (node instanceof HTMLElement) {
      pm.querySelectorAll('.is-active-block').forEach((el) => {
        if (el !== node) el.classList.remove('is-active-block');
      });
      node.classList.add('is-active-block');

      if (state.typewriterMode) {
        const paneRect = richPane.getBoundingClientRect();
        const blockRect = node.getBoundingClientRect();
        const desiredY = paneRect.top + paneRect.height * 0.44;
        const delta = blockRect.top + blockRect.height * 0.5 - desiredY;
        if (Math.abs(delta) > 28) {
          richPane.scrollTo({ top: Math.max(0, richPane.scrollTop + delta), behavior: 'smooth' });
        }
      }
    }
  };

  document.addEventListener('selectionchange', updateActiveBlock, { passive: true });
  richPane.addEventListener('keyup', updateActiveBlock, { passive: true });
  return () => {
    document.removeEventListener('selectionchange', updateActiveBlock);
    richPane.removeEventListener('keyup', updateActiveBlock);
  };
}

function mountEditorStage(): void {
  const stage = document.querySelector<HTMLElement>('[data-editor-stage]');
  if (!stage) return;

  destroyEditors();

  if (state.mode === 'src') {
    stage.innerHTML = `<div class="source-pane"><div class="cm-host" data-source-root></div></div>`;
    mountSourceIntoStage();
  } else if (state.mode === 'split') {
    stage.innerHTML = `
      <div class="source-pane"><div class="cm-host" data-source-root></div></div>
      <div class="split-divider" data-split-divider title="${tr('拖动调整分屏宽度 · 双击还原 1:1', 'Drag to resize split · Double-click to reset 1:1')}"></div>
      <div class="preview-pane"><div class="prose" data-preview></div></div>`;
    refreshSplitPreview();
    mountSourceIntoStage();
  } else {
    stage.innerHTML = `<div class="rich-pane"><div class="milkdown-host" data-rich-root></div></div>`;
    mountRichIntoStage();
  }
  updateStatusExtras();
  renderStatusAndOutline();
  if (state.searchOpen) ensureFindBar();
}

function mountRichIntoStage(): void {
  const root = document.querySelector<HTMLElement>('[data-rich-root]');
  const richPane = document.querySelector<HTMLElement>('.rich-pane');
  if (!root) return;

  richRoot = root;
  const mountToken = root;
  const initialStorageMd = state.markdown;
  const initialAcceptAsSaved = !state.isDirty;

  // Render an instant formatted HTML preview (0ms) instead of raw Markdown text,
  // and keep it visible until Milkdown Crepe finishes hydrating in the background.
  const bootEl = document.createElement('div');
  bootEl.className = 'editor-boot-preview prose';
  bootEl.innerHTML = renderPreviewHtml(initialStorageMd.slice(0, 60000));
  mountToken.replaceChildren(bootEl);
  void hydratePreviewImages(bootEl);
  void hydrateMath(bootEl);
  void hydrateMermaid(bootEl, state.theme === 'dark');

  if (richPane) {
    const cleanSpy = attachScrollSpy(richPane);
    const cleanFocus = bindRichFocusEffects(richPane);
    cleanupStageListeners = () => {
      cleanSpy();
      cleanFocus();
    };
  }

  // Load the Milkdown chunk and expand local images in parallel (single-pass hydration).
  void Promise.all([import('./editor/rich'), expandImagesForDisplay(initialStorageMd)])
    .then(([{ mountRichEditor }, displayMd]) => {
      if (state.view !== 'editor' || state.mode !== 'rich' || richRoot !== mountToken) return;
      if (!mountToken.isConnected) return;

      const liveHost = document.createElement('div');
      liveHost.className = 'milkdown-live milkdown-staging';
      mountToken.appendChild(liveHost);

      const token = ++richContentToken;
      suppressRichChange = true;
      suppressDirtyUntil = Date.now() + 2000;

      const mounted = mountRichEditor(liveHost, displayMd, (markdown) => {
        if (suppressRichChange) return;
        state.markdown = collapseAssetUrls(toStorageMarkdown(markdown));
        recomputeDirty(false);
        scheduleOutlineRefresh();
      });
      rich = mounted;

      return mounted.ready.then(() => {
        if (
          state.view !== 'editor' ||
          state.mode !== 'rich' ||
          richRoot !== mountToken ||
          rich !== mounted ||
          !mountToken.isConnected
        ) {
          return;
        }

        // Atomic 1-frame swap: preserve scroll offset, remove boot preview, reveal live Crepe.
        const prevScroll = richPane?.scrollTop ?? 0;
        bootEl.remove();
        liveHost.classList.remove('milkdown-staging');
        if (richPane && prevScroll > 0) {
          richPane.scrollTop = prevScroll;
        }

        // Reconcile if document changed (e.g., tab switch or external live sync) while booting.
        if (normalizeMarkdown(state.markdown) !== normalizeMarkdown(initialStorageMd)) {
          void applyRichMarkdown(state.markdown, { acceptAsSaved: !state.isDirty });
          return;
        }

        if (token !== richContentToken) return;
        window.setTimeout(() => {
          suppressRichChange = false;
          if (initialAcceptAsSaved) {
            lastSavedMarkdown = currentStorageMarkdown();
            state.isDirty = false;
            syncActiveTabFromState();
            updateSaveChrome();
            renderTabBar();
            const anyDirty = state.tabs.some((t) => t.isDirty);
            void sendBridgeRequest('app:setDirtyState', { isDirty: anyDirty }).catch(() => undefined);
          } else {
            recomputeDirty(true);
          }
          renderStatusAndOutline();
        }, 250);
      });
    })
    .catch(() => {
      suppressRichChange = false;
      if (richRoot === mountToken) showToast(tr('富文本编辑器加载失败', 'Failed to load rich editor'));
    });
}

function mountSourceIntoStage(): void {
  const root = document.querySelector<HTMLElement>('[data-source-root]');
  if (!root) return;

  sourceRoot = root;
  const mountToken = root;
  void import('./editor/source')
    .then(({ mountSourceEditor }) => {
      if (
        state.view !== 'editor' ||
        (state.mode !== 'src' && state.mode !== 'split') ||
        sourceRoot !== mountToken ||
        !mountToken.isConnected
      ) {
        return;
      }
      source = mountSourceEditor(
        mountToken,
        state.markdown,
        (markdown) => {
          if (suppressSourceChange) return;
          onSourceEdited(markdown);
        },
        {
          dark: state.theme === 'dark',
          autoPairBrackets: state.autoPairBrackets,
          expandMarkdownOnCaret: state.expandMarkdownOnCaret,
          autoSpaceCjk: state.autoSpaceCjk,
          typewriterMode: state.typewriterMode,
          focusSpotlight: state.focusSpotlight,
          onCursorChange: (line, col, selectedChars) => {
            state.cursorLine = line;
            state.cursorCol = col;
            state.selectedChars = selectedChars;
            updateStatusExtras();
          }
        }
      );

      if (state.mode === 'split') {
        const previewPane = document.querySelector<HTMLElement>('.preview-pane');
        if (previewPane) {
          cleanupStageListeners = bindSplitInteractions(source, previewPane);
        }
      } else {
        cleanupStageListeners = attachScrollSpy(source.getScroller());
      }

      if (state.searchOpen) runFind(false);
    })
    .catch(() => {
      if (sourceRoot === mountToken) showToast(tr('源码编辑器加载失败', 'Failed to load source editor'));
    });
}

// ==================== Top-Level View Mounting ====================

function bindWindowControlButtons(scope: ParentNode): void {
  scope.querySelectorAll<HTMLElement>('[data-win]').forEach((el) => {
    el.addEventListener('pointerdown', (event) => event.stopPropagation());
    el.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const action = el.dataset.win;
      if (action) void handleWindowControl(action);
    });
  });
}

function mountWelcomeView(): void {
  destroyEditors();
  mountedView = 'welcome';
  const recent = state.recent.length
    ? state.recent
        .map(
          (item) => `
        <button class="recent-item" type="button" data-open-recent="${escapeHtml(item.filePath)}">
          <span class="doc-icon">${bookSvg()}</span>
          <span class="name">${escapeHtml(item.fileName)}</span>
          <span class="time">${formatRelative(item.lastWriteTime)}</span>
        </button>`
        )
        .join('')
    : `<div style="font-size:12px;color:var(--muted);padding:8px">${tr('暂无最近文档', 'No recent documents')}</div>`;

  app.innerHTML = `
  <div class="welcome">
    <div class="welcome-bar">
      <div class="title-drag" data-tauri-drag-region aria-hidden="true"></div>
      <div class="title-actions">${windowControlsHtml()}</div>
    </div>
    <div data-banner-slot hidden></div>
    <div class="welcome-body">
      <div class="welcome-logo">${hatSvg(50)}</div>
      <div class="welcome-title">Maho<span>Down</span></div>
      <div class="welcome-sub">${tr('小巧精致的 Markdown 编辑器', 'A lightweight, refined Markdown editor')}</div>
      <div class="welcome-ver" style="font-size:11px;color:var(--muted);opacity:.75;margin-top:2px">v${__APP_VERSION__} · build ${__BUILD_TIME__}</div>
      <div class="welcome-actions">
        <button class="btn-primary" type="button" data-action="new">✦ ${tr('新建文档', 'New Document')}</button>
        <button class="btn-secondary" type="button" data-action="open">${tr('打开文件…', 'Open File…')}</button>
      </div>
      <div class="recent">
        <div class="recent-label">${tr('最近文档', 'Recent Documents')}</div>
        ${recent}
      </div>
    </div>
    <div data-overlay-slot></div>
    <div data-confirm-slot></div>
    <div class="toast" data-toast hidden></div>
  </div>`;

  bindWindowControlButtons(app);
  app.querySelector('[data-action="new"]')?.addEventListener('click', () => void newDocument(false));
  app.querySelector('[data-action="open"]')?.addEventListener('click', () => void openDocument());
  app.querySelectorAll<HTMLElement>('[data-open-recent]').forEach((el) => {
    el.addEventListener('click', () => {
      const path = el.dataset.openRecent;
      if (path) void openDocument(path);
    });
  });
  renderBanners();
  renderOverlays();
  void applyWindowLayoutForView('welcome');
}

function mountEditorShell(): void {
  mountedView = 'editor';
  const words = countWords(state.markdown);
  const hostLabel = getHosts().find((h) => h.id === state.defaultHost)?.title ?? tr('本地', 'Local');
  const localeFmt = isZh() ? 'zh-CN' : 'en-US';
  const readMins = estimateReadMinutes(words);

  app.innerHTML = `
  <div class="shell" data-shell>
    <div class="titlebar">
      <div class="title-left">
        <button type="button" class="brand-mark brand-menu-btn" data-action="toggle-menu" title="${tr('主菜单', 'Main Menu')}">
          ${hatSvg(11)}
        </button>
        <span class="doc-icon" aria-hidden="true">${bookSvg()}</span>
        <span class="doc-name" data-doc-name>${escapeHtml(fileName())}</span>
        <span class="save-state" data-save-state>${isSavedToDisk() ? tr('✦ 已保存', '✦ Saved') : tr('✦ 未保存', '✦ Unsaved')}</span>
        <div class="title-drag" data-tauri-drag-region aria-hidden="true"></div>
      </div>
      <div class="title-center">
        <div class="seg" role="tablist" aria-label="${tr('编辑模式', 'Editor Mode')}">
          <span class="seg-indicator" data-mode-indicator aria-hidden="true"></span>
          <button type="button" class="${state.mode === 'src' ? 'active' : ''}" data-mode="src" title="${tr('源码', 'Source')}">‹/›</button>
          <button type="button" class="${state.mode === 'split' ? 'active' : ''}" data-mode="split" title="${tr('分屏', 'Split')}">
            <span class="split-glyph"><i></i><i class="fill"></i></span>
          </button>
          <button type="button" class="${state.mode === 'rich' ? 'active' : ''}" data-mode="rich" title="${tr('富文本', 'Rich')}">
            <span class="rich-glyph">${bookSvg()}</span>${tr('富文本', 'Rich')}
          </button>
        </div>
        <button class="focus-toggle ${state.focus ? 'on' : ''}" type="button" data-action="toggle-focus" title="${tr('专注模式', 'Focus Mode')} ${escapeHtml(modKey('Ctrl+E'))}">
          <span>${tr('专注', 'Focus')}</span>
          <span class="track"><span class="knob"></span></span>
        </button>
        <button type="button" class="ai-toggle ${state.aiPanelOpen ? 'on' : ''}" data-action="toggle-ai" title="${tr('AI 助手 · 与文档对话', 'AI Assistant · Chat with document')}">✦ AI</button>
      </div>
      <div class="title-right">
        <div class="title-drag" data-tauri-drag-region aria-hidden="true"></div>
        <div class="title-actions">${windowControlsHtml()}</div>
      </div>
    </div>
    <div class="main" data-main>
      <aside class="outline" data-outline-panel>
        <div class="sidebar-tabs" role="tablist">
          <button type="button" class="sidebar-tab-btn ${state.sidebarTab === 'outline' ? 'active' : ''}" data-sidebar-tab="outline">${tr('大纲', 'Outline')}</button>
          <button type="button" class="sidebar-tab-btn ${state.sidebarTab === 'files' ? 'active' : ''}" data-sidebar-tab="files">${tr('文件', 'Files')}</button>
        </div>
        <div class="sidebar-body" data-sidebar-body></div>
      </aside>
      <div class="sidebar-resizer" data-sidebar-resizer title="${tr('拖动调整侧栏宽度 · 双击还原', 'Drag to resize sidebar · Double-click to reset')}"></div>
      <div class="editor-pane">
        <div class="doc-tabbar" data-tabbar role="tablist" hidden></div>
        <div data-banner-slot hidden></div>
        <div class="editor-stage" data-editor-stage></div>
      </div>
      <div class="ai-slot" data-ai-slot hidden></div>
      <div data-focus-pill-slot></div>
      <div data-menu-slot></div>
      <div data-overlay-slot></div>
      <div data-confirm-slot></div>
      <div class="toast" data-toast hidden></div>
    </div>
    <div class="statusbar">
      <div data-status-words>${isZh() ? `字数 ${words.toLocaleString(localeFmt)}` : `${words.toLocaleString(localeFmt)} words`}</div>
      <div data-status-read>${isZh() ? `阅读 ${readMins} 分钟` : `${readMins} min read`}</div>
      <button type="button" class="status-clickable" data-status-cursor title="${tr(`点击跳转到行 (${modKey('Ctrl+G')})`, `Go to Line (${modKey('Ctrl+G')})`)}">${isZh() ? `行 ${state.cursorLine} · 列 ${state.cursorCol}` : `Ln ${state.cursorLine} · Col ${state.cursorCol}`}</button>
      <div data-status-saved>${tr('尚未保存', 'Not saved')}</div>
      <div data-status-mode></div>
      <div class="spacer accent" data-status-host>${isZh() ? `图床 ${hostLabel} ✦` : `Host: ${hostLabel} ✦`}</div>
      <div>${escapeHtml(modKey('Ctrl+K'))} ${tr('命令', 'Commands')}</div>
      <div>UTF-8</div>
    </div>
  </div>`;

  bindWindowControlButtons(app);
  app.querySelectorAll<HTMLElement>('.titlebar button, .titlebar .seg, .titlebar .focus-toggle').forEach((el) => {
    el.addEventListener('pointerdown', (event) => event.stopPropagation());
  });

  app.querySelector('[data-action="toggle-menu"]')?.addEventListener('click', () => {
    setMenuOpen(!state.menuOpen);
  });
  app.querySelector('[data-action="toggle-focus"]')?.addEventListener('click', () => {
    state.focus = !state.focus;
    setMenuOpen(false);
    updateChromeClasses();
  });
  app.querySelector('[data-action="toggle-ai"]')?.addEventListener('click', () => toggleAiPanel());
  app.querySelectorAll<HTMLElement>('[data-mode]').forEach((el) => {
    el.addEventListener('click', () => setMode(el.dataset.mode as EditorMode));
  });
  app.querySelector('[data-status-cursor]')?.addEventListener('click', () => openGotoLineDialog());

  const sidebarPanel = app.querySelector<HTMLElement>('[data-outline-panel]');
  if (sidebarPanel) bindSidebarShellEvents(sidebarPanel);
  const tabbar = app.querySelector<HTMLElement>('[data-tabbar]');
  if (tabbar) bindTabBarEvents(tabbar);

  updateChromeClasses();
  requestAnimationFrame(() => syncModeIndicator(false));
  renderSidebar();
  renderTabBar();
  renderBanners();
  mountEditorStage();
  renderAiPanelSlot();
  renderOverlays();
  if (state.searchOpen) ensureFindBar();
  void applyWindowLayoutForView('editor');
}

function mountCurrentView(): void {
  applyTheme();
  if (state.view === 'welcome') mountWelcomeView();
  else mountEditorShell();
}

// ==================== Global Shortcuts, Code Copy, Links, Drag/Drop, Paste ====================

function onKeyDown(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return;
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (event.key === 'F3') {
    event.preventDefault();
    event.stopPropagation();
    if (state.view !== 'editor') return;
    findStep(event.shiftKey ? -1 : 1);
    return;
  }
  if (mod && key === 'k') {
    event.preventDefault();
    state.paletteOpen = !state.paletteOpen;
    state.paletteQuery = '';
    state.paletteActiveIndex = 0;
    closeFindBar();
    renderOverlays();
    if (state.paletteOpen) {
      document.querySelector<HTMLInputElement>('[data-palette-input]')?.focus();
    }
    return;
  }
  if (mod && key === 'g') {
    event.preventDefault();
    openGotoLineDialog();
    return;
  }
  if (mod && key === 't' && state.view === 'editor') {
    event.preventDefault();
    void newDocument(true);
    return;
  }
  if (mod && key === 'w' && state.view === 'editor' && state.tabs.length > 1) {
    event.preventDefault();
    void closeTab(state.activeTabId);
    return;
  }
  if (mod && event.key === 'Tab' && state.view === 'editor' && state.tabs.length > 1) {
    event.preventDefault();
    cycleTab(event.shiftKey ? -1 : 1);
    return;
  }
  if (mod && event.shiftKey && key === 'f') {
    event.preventDefault();
    event.stopPropagation();
    openFindBar(false);
    return;
  }
  if (mod && event.shiftKey && key === 'h') {
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(false);
    state.historyOpen = true;
    renderOverlays();
    void loadHistory().then(() => renderOverlays());
    return;
  }
  if (mod && !event.shiftKey && key === 'f') {
    event.preventDefault();
    event.stopPropagation();
    openFindBar(false);
    return;
  }
  if (mod && !event.shiftKey && key === 'h') {
    event.preventDefault();
    event.stopPropagation();
    openFindBar(true);
    return;
  }
  if (mod && key === 'p') {
    event.preventDefault();
    void printDocument();
    return;
  }
  if (mod && key === 's') {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || saveInFlight) return;
    void saveDocument(event.shiftKey);
    return;
  }
  if (mod && key === 'o') {
    event.preventDefault();
    void openDocument();
    return;
  }
  if (mod && key === 'n') {
    event.preventDefault();
    void newDocument(state.view === 'editor');
    return;
  }
  if (mod && key === 'e') {
    event.preventDefault();
    state.focus = !state.focus;
    setMenuOpen(false);
    updateChromeClasses();
    return;
  }
  if (mod && event.key === ',') {
    event.preventDefault();
    setMenuOpen(false);
    state.settingsOpen = true;
    renderOverlays();
    return;
  }
  if (event.key === 'Escape') {
    if (state.menuOpen) setMenuOpen(false);
    else if (state.paletteOpen) {
      state.paletteOpen = false;
      renderOverlays();
    } else if (state.searchOpen) closeFindBar();
    else if (state.historyOpen) {
      state.historyOpen = false;
      renderOverlays();
    } else if (state.settingsOpen) {
      state.settingsOpen = false;
      renderOverlays();
    } else if (state.updateDialog) {
      state.updateDialog = null;
      renderOverlays();
    } else if (state.focus) {
      state.focus = false;
      updateChromeClasses();
    }
  }
}

// Delegated clicks: code-block copy buttons in Split preview + external link interception
document.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;

  const copyBtn = target?.closest<HTMLButtonElement>('[data-copy-code]');
  if (copyBtn) {
    event.preventDefault();
    const pre = copyBtn.closest('pre');
    const codeText = pre?.querySelector('code')?.textContent ?? '';
    if (codeText) {
      void navigator.clipboard.writeText(codeText).then(() => {
        copyBtn.textContent = tr('已复制 ✓', 'Copied ✓');
        copyBtn.classList.add('copied');
        window.setTimeout(() => {
          if (copyBtn.isConnected) {
            copyBtn.textContent = tr('复制', 'Copy');
            copyBtn.classList.remove('copied');
          }
        }, 1400);
      });
    }
    return;
  }

  const link = target?.closest<HTMLAnchorElement>('.preview-pane a[href], .milkdown-host a[href]');
  if (!link) return;
  const href = (link.getAttribute('href') ?? '').trim();
  if (!href) return;

  if (href.startsWith('#')) {
    const anchorTarget = document.getElementById(href.slice(1));
    if (anchorTarget) {
      event.preventDefault();
      anchorTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return;
  }
  if (/^https?:\/\//i.test(href)) {
    event.preventDefault();
    void openExternalUrl(href);
  }
});

// Auto-save on window blur when `autoSaveMode === 'onBlur'`
window.addEventListener('blur', () => {
  if (state.view === 'editor' && state.autoSaveMode === 'onBlur' && state.isDirty && state.filePath) {
    void saveDocumentSilent();
  }
});

// Drag & Drop images or Markdown files
document.addEventListener('dragover', (event) => {
  const types = event.dataTransfer?.types;
  if (types && Array.from(types).includes('Files')) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }
});

document.addEventListener('drop', (event) => {
  const files = event.dataTransfer?.files;
  if (!files || files.length === 0) return;

  const imgFile = firstImageFile(files);
  if (imgFile) {
    event.preventDefault();
    if (state.view === 'editor') void insertImageFromFile(imgFile);
    return;
  }

  const mdFile = Array.from(files).find((f) => /\.(md|markdown|txt)$/i.test(f.name));
  if (mdFile) {
    event.preventDefault();
    void (async () => {
      const text = await mdFile.text();
      openDocumentInTab(normalizeMarkdown(text), undefined, true);
      showToast(
        isZh()
          ? `已在新标签载入「${mdFile.name}」（保存时将提示路径）`
          : `Loaded "${mdFile.name}" in a new tab (Save will prompt for location)`,
        3200
      );
    })();
  }
});

// Capture-phase paste: image upload + stripPasteFormatting
document.addEventListener(
  'paste',
  (event) => {
    if (state.view !== 'editor') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, .ai-panel, .settings-overlay, .find-bar, .palette')) return;

    const items = event.clipboardData?.items;
    if (state.pasteUploadImages && items) {
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            event.stopImmediatePropagation();
            void insertImageFromFile(file);
            return;
          }
        }
      }
    }

    if (state.stripPasteFormatting && state.mode === 'rich') {
      const html = event.clipboardData?.getData('text/html');
      const plain = event.clipboardData?.getData('text/plain');
      if (html && plain) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const textToInsert = state.autoSpaceCjk ? formatCjkSpacing(plain) : plain;
        if (!document.execCommand('insertText', false, textToInsert)) {
          try {
            rich?.insertMarkdown(textToInsert);
          } catch {
            // ignore
          }
        }
      }
    }
  },
  true
);

// ==================== Wire Modular UI Dependencies ====================

initAiPanel({
  getCurrentMarkdown,
  getSelectionSnapshot: () => {
    if ((state.mode === 'src' || state.mode === 'split') && source) {
      try {
        const range = source.getSelectionRange();
        if (range.text) return range;
      } catch {
        // fall through
      }
    }
    return { text: window.getSelection()?.toString() ?? '' };
  },
  applyContentReplace,
  persistSettings,
  openAiSettings: () => {
    state.settingsOpen = true;
    state.settingsTab = 'ai';
    renderOverlays();
  },
  showToast
});

initFindBar({
  getSource: () => source,
  getCurrentMarkdown,
  setMarkdownAndRefresh: (next) => {
    setMarkdown(next, { dirty: true });
    renderStatusAndOutline();
  },
  closePalette: () => {
    state.paletteOpen = false;
    renderOverlays();
  },
  showToast
});

initOverlays({
  getCurrentMarkdown,
  getPaletteItems,
  applyTheme,
  setThemePreference,
  setAtmosphere,
  setLanguagePreference,
  applyEditorPreferences,
  cleanupUnusedLocalImages,
  scheduleAutoSnapshot,
  persistSettings,
  persistSecret,
  loadSettings,
  loadHistory,
  saveHistorySnapshot,
  restoreSnapshot,
  exportDocument,
  printDocument,
  formatCurrentCjkSpacing,
  runAiAction,
  checkForUpdates,
  applyInAppUpdate,
  openExternalUrl,
  showToast,
  updateStatusbarHost
});

initSidebar({
  getCurrentMarkdown,
  jumpToOutlineLine,
  openFileInTab: (fp) => openDocument(fp),
  persistSettings,
  showToast
});

initTabBar({
  switchTab,
  closeTab,
  newTab: () => void newDocument(true)
});

// ==================== Expose Window Hooks & Tauri Event Listeners ====================

declare global {
  interface Window {
    mahodown?: {
      getMarkdown: () => string;
      isDirty: () => boolean;
      checkDirty: () => boolean;
      applyRecovery: (markdown: string, filePath?: string | null) => void;
    };
  }
}

window.mahodown = {
  getMarkdown: () => normalizeMarkdown(getCurrentMarkdown()),
  isDirty: () => recomputeDirty(false),
  checkDirty: () => {
    const dirty = currentStorageMarkdown() !== lastSavedMarkdown;
    state.isDirty = dirty;
    updateSaveChrome();
    return dirty;
  },
  applyRecovery: (markdown, filePath) => {
    openDocumentInTab(markdown, filePath ?? undefined, true);
  }
};

bindMermaidZoom();
window.addEventListener('keydown', onKeyDown, true);
window.addEventListener('resize', () => syncModeIndicator(false), { passive: true });

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (state.themePreference === 'system') applyTheme();
});

document.documentElement.dataset.platform = state.platform;
applyBootCache();
syncDocumentLang();
applyTheme();
scheduleAutoSnapshot();
// Eagerly preload editor chunks in parallel with native IPC boot so file opens feel instantaneous.
warmEditorChunks();

async function focusWindow(): Promise<void> {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    await win.show();
    await win.setFocus();
  } catch {
    // browser
  }
}

function warmEditorChunks(): void {
  void import('./editor/rich');
  void import('./editor/source');
  void preloadHighlight();
}

// Listen for Tauri backend events: CloseRequested, External File Changed (live sync!), Single-Instance Open
void (async () => {
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen('app:closeRequested', () => {
      void requestAppClose();
    });
    await listen<{ filePath?: string; markdown?: string }>('file:externalChanged', (event) => {
      const { filePath, markdown } = event.payload ?? {};
      if (filePath && typeof markdown === 'string') {
        handleExternalFileChanged(filePath, markdown);
      }
    });
    await listen<{ filePath?: string }>('app:openExternalFile', (event) => {
      const fp = event.payload?.filePath;
      if (fp) void openDocument(fp);
    });
  } catch {
    // browser
  }
})();

// Boot sequence
void (async () => {
  try {
    const ready = await sendBridgeRequest<{
      isReady?: boolean;
      platform?: string;
      systemLocale?: string;
      captionInsetPx?: number;
      openPath?: string | null;
      markdown?: string | null;
      settings?: SettingsPayload;
      recent?: RecentItem[];
      recovery?: PendingRecovery | null;
    }>('app:editorReady', { isReady: true });
    state.isReady = true;
    if (ready?.platform === 'windows' || ready?.platform === 'linux' || ready?.platform === 'macos') {
      state.platform = ready.platform as PlatformName;
      document.documentElement.dataset.platform = state.platform;
    }
    if (ready?.systemLocale === 'en' || ready?.systemLocale === 'zh') {
      state.systemLocale = ready.systemLocale as UiLang;
      setSystemLocale(state.systemLocale);
    }
    state.captionInset =
      typeof ready?.captionInsetPx === 'number' && ready.captionInsetPx > 0 ? ready.captionInsetPx : 0;

    if (ready?.settings) {
      applySettingsObject(ready.settings, { forceMode: !ready.openPath });
    }
    if (Array.isArray(ready?.recent)) {
      state.recent = ready.recent;
    }
    if (ready?.recovery && typeof ready.recovery.markdown === 'string') {
      state.pendingRecovery = ready.recovery;
    }

    if (ready?.openPath && typeof ready.markdown === 'string') {
      state.view = 'editor';
      lastLayoutView = 'editor';
      openDocumentInTab(ready.markdown, ready.openPath, false);
      void refreshDirectoryTree();
      void focusWindow();
      warmEditorChunks();
      return;
    }

    if (ready?.openPath) {
      mountCurrentView();
      void focusWindow();
      warmEditorChunks();
      await openDocument(ready.openPath).catch(() => undefined);
      return;
    }
  } catch {
    state.isReady = true;
    await loadSettings().catch(() => undefined);
  }

  if (!state.recent.length) {
    await loadRecent().catch(() => undefined);
  }
  scheduleAutoSnapshot();
  mountCurrentView();
  void focusWindow();
  warmEditorChunks();
  showToast(
    isZh()
      ? `${modKey('Ctrl+K')} 命令 · ${modKey('Ctrl+E')} 专注 · ${modKey('Ctrl+T')} 新标签 · ${modKey('Ctrl+F')} 正则查找`
      : `${modKey('Ctrl+K')} Commands · ${modKey('Ctrl+E')} Focus · ${modKey('Ctrl+T')} New Tab · ${modKey('Ctrl+F')} Find`,
    3600
  );
})();

void (async () => {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    await refreshMaximizeIcon();
    await win.onResized(() => {
      void refreshMaximizeIcon();
    });
  } catch {
    // browser
  }
})();
