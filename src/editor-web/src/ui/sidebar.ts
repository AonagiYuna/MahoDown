import { sendBridgeRequest } from '../bridge';
import { extractOutline } from '../editor/markdown';
import { tr } from '../i18n';
import { escapeHtml, state, type DirEntry } from '../state';

export type SidebarDeps = {
  getCurrentMarkdown: () => string;
  jumpToOutlineLine: (line: number, index?: number) => void;
  openFileInTab: (filePath: string) => Promise<void>;
  persistSettings: () => Promise<void>;
  showToast: (msg: string, ms?: number) => void;
};

let depsRef: SidebarDeps | null = null;
const collapsedDirs = new Set<string>();
let creatingFile = false;
let lastOutlineKey = '';
let lastOutlineHost: HTMLElement | null = null;

export function initSidebar(deps: SidebarDeps): void {
  depsRef = deps;
}

export async function refreshDirectoryTree(explicitDir?: string): Promise<void> {
  try {
    const res = await sendBridgeRequest<{
      dirPath: string | null;
      dirName?: string;
      entries: DirEntry[];
    }>('file:listDir', explicitDir ? { dirPath: explicitDir } : state.dirPath ? { dirPath: state.dirPath } : {});
    state.dirPath = res.dirPath ?? null;
    state.dirName = res.dirName ?? (res.dirPath ? res.dirPath.split(/[/\\]/).pop() ?? '' : '');
    state.dirEntries = res.entries ?? [];
  } catch {
    state.dirEntries = [];
  }
  if (state.sidebarTab === 'files') {
    renderSidebarBody();
  }
}

export async function pickWorkspaceFolder(): Promise<void> {
  try {
    const res = await sendBridgeRequest<{ cancelled?: boolean; dirPath?: string }>('file:pickFolder', {});
    if (res.cancelled || !res.dirPath) return;
    state.dirPath = res.dirPath;
    state.sidebarTab = 'files';
    await refreshDirectoryTree(res.dirPath);
    renderSidebar();
  } catch (err) {
    depsRef?.showToast(err instanceof Error ? err.message : tr('无法打开文件夹', 'Failed to open folder'));
  }
}

function renderOutlineHtml(markdown: string): string {
  const all = extractOutline(markdown);
  const filter = state.outlineFilter.trim().toLowerCase();

  // Determine which headings have children (next heading has higher depth)
  const hasChildren = all.map((item, idx) => {
    const next = all[idx + 1];
    return Boolean(next && next.level > item.level);
  });

  // Compute hidden rows under collapsed parent headings (skip collapse when filtering)
  const hidden = new Set<number>();
  if (!filter) {
    let collapseDepth: number | null = null;
    for (let i = 0; i < all.length; i += 1) {
      const item = all[i]!;
      if (collapseDepth !== null) {
        if (item.level > collapseDepth) {
          hidden.add(i);
          continue;
        }
        collapseDepth = null;
      }
      if (state.collapsedHeadings.has(item.line)) {
        collapseDepth = item.level;
      }
    }
  }

  const visibleRows = all
    .map((item, index) => ({ item, index }))
    .filter(({ item, index }) => {
      if (hidden.has(index)) return false;
      if (filter && !item.text.toLowerCase().includes(filter)) return false;
      return true;
    });

  const activePrev = document.querySelector<HTMLElement>('.outline-item.active');
  const prevIdx = activePrev ? Number(activePrev.dataset.outlineIndex) : 0;

  const listHtml = visibleRows.length
    ? visibleRows
        .map(({ item, index }) => {
          const collapsible = hasChildren[index] && !filter;
          const isCollapsed = state.collapsedHeadings.has(item.line);
          const chevron = collapsible
            ? `<span class="outline-chev ${isCollapsed ? 'collapsed' : ''}" data-outline-toggle="${item.line}" title="${isCollapsed ? tr('展开子标题', 'Expand subheadings') : tr('折叠子标题', 'Collapse subheadings')}">▾</span>`
            : `<span class="outline-chev-spacer"></span>`;
          return `<div class="outline-row depth-${item.level}">
            ${chevron}
            <button class="outline-item ${index === prevIdx ? 'active' : ''}" type="button" data-outline-index="${index}" data-outline-line="${item.line}" title="H${item.level} · ${escapeHtml(item.text)}">${escapeHtml(item.text)}</button>
          </div>`;
        })
        .join('')
    : `<div class="outline-empty">${all.length ? tr('无匹配标题', 'No matching headings') : tr('暂无标题', 'No headings yet')}</div>`;

  const anyCollapsed = state.collapsedHeadings.size > 0;
  return `
    <div class="sidebar-tools">
      <input class="sidebar-filter" data-outline-filter type="text" value="${escapeHtml(state.outlineFilter)}" placeholder="${tr('过滤标题…', 'Filter headings…')}" spellcheck="false" />
      <button type="button" class="sidebar-tool-btn" data-outline-fold-all title="${anyCollapsed ? tr('全部展开', 'Expand all') : tr('全部折叠', 'Collapse all')}">${anyCollapsed ? tr('展开', 'Expand') : tr('折叠', 'Fold')}</button>
    </div>
    <div class="outline-list" data-outline>${listHtml}</div>`;
}

function renderDirTreeItems(entries: DirEntry[], depth = 0): string {
  const activePath = (state.filePath ?? '').toLowerCase();
  return entries
    .map((entry) => {
      const pad = 8 + depth * 14;
      if (entry.kind === 'dir') {
        const collapsed = collapsedDirs.has(entry.path);
        return `
          <button type="button" class="file-tree-dir" data-tree-dir="${escapeHtml(entry.path)}" style="padding-left:${pad}px">
            <span class="tree-chev ${collapsed ? 'collapsed' : ''}">▾</span>
            <span class="tree-name">${escapeHtml(entry.name)}</span>
          </button>
          ${collapsed ? '' : renderDirTreeItems(entry.children ?? [], depth + 1)}`;
      }
      const active = activePath && entry.path.toLowerCase() === activePath;
      return `
        <button type="button" class="file-tree-item ${active ? 'active' : ''}" data-tree-file="${escapeHtml(entry.path)}" style="padding-left:${pad + 12}px" title="${escapeHtml(entry.path)}">
          <span class="tree-dot"></span>
          <span class="tree-name">${escapeHtml(entry.name)}</span>
        </button>`;
    })
    .join('');
}

function renderFilesHtml(): string {
  const newFileRow = creatingFile
    ? `<div class="file-new-row">
         <input data-file-new-input type="text" placeholder="${tr('新文件名.md', 'new-file.md')}" spellcheck="false" />
         <button type="button" class="sidebar-tool-btn" data-file-new-ok>${tr('创建', 'Create')}</button>
       </div>`
    : '';

  if (!state.dirPath) {
    return `
      <div class="sidebar-empty-files">
        <div class="outline-empty">${tr('打开或保存文件后自动显示同目录文档，也可手动选择文件夹。', 'Files in the current folder appear here automatically once a file is opened or saved, or pick a folder below.')}</div>
        <button type="button" class="btn-secondary" data-action="pick-folder" style="margin-top:10px;width:100%">${tr('打开文件夹…', 'Open Folder…')}</button>
      </div>`;
  }

  return `
    <div class="sidebar-tools">
      <span class="sidebar-dir-name" title="${escapeHtml(state.dirPath)}">${escapeHtml(state.dirName || tr('目录', 'Folder'))}</span>
      <button type="button" class="sidebar-tool-btn" data-action="file-new-in-dir" title="${tr('在此目录新建 Markdown', 'New Markdown file here')}">＋</button>
      <button type="button" class="sidebar-tool-btn" data-action="refresh-dir" title="${tr('刷新目录', 'Refresh folder')}">↻</button>
      <button type="button" class="sidebar-tool-btn" data-action="pick-folder" title="${tr('切换文件夹', 'Switch folder')}">📂</button>
    </div>
    ${newFileRow}
    <div class="file-tree-list">
      ${state.dirEntries.length ? renderDirTreeItems(state.dirEntries) : `<div class="outline-empty">${tr('此目录下暂无 Markdown 文件', 'No Markdown files in this folder')}</div>`}
    </div>`;
}

export function renderSidebarBody(force = false): void {
  const body = document.querySelector<HTMLElement>('[data-sidebar-body]');
  if (!body) return;
  if (state.sidebarTab === 'outline') {
    const md = depsRef?.getCurrentMarkdown() ?? state.markdown;
    const all = extractOutline(md);
    const collapsedKey = [...state.collapsedHeadings].sort((a, b) => a - b).join(',');
    const outlineKey = `${state.outlineFilter}\u0001${collapsedKey}\u0001${all.map((h) => `${h.level}:${h.line}:${h.text}`).join('\u0002')}`;

    // Skip expensive DOM tear-down when headings/filter/collapse state haven't changed (e.g. body typing).
    if (!force && lastOutlineHost === body && lastOutlineKey === outlineKey && body.querySelector('[data-outline]')) {
      return;
    }
    lastOutlineHost = body;
    lastOutlineKey = outlineKey;

    // Preserve filter focus if user is currently typing in outline filter
    const activeFilter = document.activeElement?.matches('[data-outline-filter]');
    if (activeFilter) {
      const list = body.querySelector<HTMLElement>('[data-outline]');
      if (list) {
        const temp = document.createElement('div');
        temp.innerHTML = renderOutlineHtml(md);
        const nextList = temp.querySelector('[data-outline]');
        if (nextList) list.innerHTML = nextList.innerHTML;
        return;
      }
    }
    body.innerHTML = renderOutlineHtml(md);
    bindOutlineBodyEvents(body);
  } else {
    lastOutlineKey = '';
    body.innerHTML = renderFilesHtml();
    bindFilesBodyEvents(body);
  }
}

export function renderSidebar(): void {
  const panel = document.querySelector<HTMLElement>('[data-outline-panel]');
  if (!panel) return;
  panel.querySelectorAll<HTMLElement>('[data-sidebar-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sidebarTab === state.sidebarTab);
  });
  renderSidebarBody(true);
}

function bindOutlineBodyEvents(body: HTMLElement): void {
  const filterInput = body.querySelector<HTMLInputElement>('[data-outline-filter]');
  filterInput?.addEventListener('input', () => {
    state.outlineFilter = filterInput.value;
    renderSidebarBody();
  });

  body.querySelector('[data-outline-fold-all]')?.addEventListener('click', () => {
    if (state.collapsedHeadings.size > 0) {
      state.collapsedHeadings.clear();
    } else {
      const items = extractOutline(depsRef?.getCurrentMarkdown() ?? state.markdown);
      for (let i = 0; i < items.length - 1; i += 1) {
        if (items[i + 1]!.level > items[i]!.level) {
          state.collapsedHeadings.add(items[i]!.line);
        }
      }
    }
    renderSidebarBody();
  });
}

function bindFilesBodyEvents(body: HTMLElement): void {
  body.querySelector('[data-action="pick-folder"]')?.addEventListener('click', () => {
    void pickWorkspaceFolder();
  });
  body.querySelector('[data-action="refresh-dir"]')?.addEventListener('click', () => {
    void refreshDirectoryTree();
  });
  body.querySelector('[data-action="file-new-in-dir"]')?.addEventListener('click', () => {
    creatingFile = !creatingFile;
    renderSidebarBody();
    body.querySelector<HTMLInputElement>('[data-file-new-input]')?.focus();
  });

  const submitNewFile = async () => {
    const input = body.querySelector<HTMLInputElement>('[data-file-new-input]');
    const name = input?.value.trim() ?? '';
    if (!name) {
      creatingFile = false;
      renderSidebarBody();
      return;
    }
    try {
      const res = await sendBridgeRequest<{ filePath: string }>('file:createInDir', {
        dirPath: state.dirPath,
        fileName: name
      });
      creatingFile = false;
      await refreshDirectoryTree();
      if (res.filePath) {
        await depsRef?.openFileInTab(res.filePath);
      }
    } catch (err) {
      depsRef?.showToast(err instanceof Error ? err.message : tr('创建失败', 'Failed to create file'));
    }
  };

  body.querySelector('[data-file-new-ok]')?.addEventListener('click', () => void submitNewFile());
  body.querySelector<HTMLInputElement>('[data-file-new-input]')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      void submitNewFile();
    } else if (e.key === 'Escape') {
      creatingFile = false;
      renderSidebarBody();
    }
  });
}

export function bindSidebarShellEvents(panel: HTMLElement): void {
  panel.querySelectorAll<HTMLElement>('[data-sidebar-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.sidebarTab as 'outline' | 'files';
      if (state.sidebarTab === next) return;
      state.sidebarTab = next;
      if (next === 'files') {
        void refreshDirectoryTree();
      }
      renderSidebar();
    });
  });

  panel.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const toggleChev = target.closest<HTMLElement>('[data-outline-toggle]');
    if (toggleChev) {
      event.preventDefault();
      event.stopPropagation();
      const ln = Number(toggleChev.dataset.outlineToggle);
      if (state.collapsedHeadings.has(ln)) state.collapsedHeadings.delete(ln);
      else state.collapsedHeadings.add(ln);
      renderSidebarBody();
      return;
    }

    const outlineBtn = target.closest<HTMLElement>('[data-outline-line]');
    if (outlineBtn) {
      event.preventDefault();
      const line = Number(outlineBtn.dataset.outlineLine);
      const index = Number(outlineBtn.dataset.outlineIndex);
      if (!Number.isNaN(line)) {
        depsRef?.jumpToOutlineLine(line, Number.isNaN(index) ? undefined : index);
      }
      return;
    }

    const dirBtn = target.closest<HTMLElement>('[data-tree-dir]');
    if (dirBtn) {
      const dir = dirBtn.dataset.treeDir;
      if (dir) {
        if (collapsedDirs.has(dir)) collapsedDirs.delete(dir);
        else collapsedDirs.add(dir);
        renderSidebarBody();
      }
      return;
    }

    const fileBtn = target.closest<HTMLElement>('[data-tree-file]');
    if (fileBtn) {
      const fp = fileBtn.dataset.treeFile;
      if (fp) {
        void depsRef?.openFileInTab(fp);
      }
    }
  });

  // Draggable sidebar width resizer (rAF-throttled for 1000Hz mice & zero transition lag)
  const resizer = document.querySelector<HTMLElement>('[data-sidebar-resizer]');
  if (resizer) {
    let dragging = false;
    let startX = 0;
    let startW = state.sidebarWidth;
    let dragRaf = 0;
    let pendingW = state.sidebarWidth;

    resizer.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      dragging = true;
      startX = event.clientX;
      startW = state.sidebarWidth;
      pendingW = startW;
      resizer.classList.add('dragging');
      panel.classList.add('resizing');
      document.body.style.cursor = 'col-resize';
      resizer.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    resizer.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      pendingW = Math.min(420, Math.max(150, Math.round(startW + (event.clientX - startX))));
      if (dragRaf) return;
      dragRaf = requestAnimationFrame(() => {
        dragRaf = 0;
        state.sidebarWidth = pendingW;
        document.documentElement.style.setProperty('--outline-w', `${pendingW}px`);
      });
    });
    const endDrag = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
      }
      state.sidebarWidth = pendingW;
      document.documentElement.style.setProperty('--outline-w', `${pendingW}px`);
      resizer.classList.remove('dragging');
      panel.classList.remove('resizing');
      document.body.style.cursor = '';
      try {
        resizer.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
      void depsRef?.persistSettings().catch(() => undefined);
    };
    resizer.addEventListener('pointerup', endDrag);
    resizer.addEventListener('pointercancel', endDrag);
    resizer.addEventListener('dblclick', () => {
      state.sidebarWidth = 210;
      document.documentElement.style.setProperty('--outline-w', '210px');
      void depsRef?.persistSettings().catch(() => undefined);
    });
  }
}
