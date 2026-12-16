import { tr } from '../i18n';
import { escapeHtml, modKey, state } from '../state';

export type TabBarDeps = {
  switchTab: (tabId: string) => void;
  closeTab: (tabId: string) => Promise<void>;
  newTab: () => void;
};

let depsRef: TabBarDeps | null = null;

export function initTabBar(deps: TabBarDeps): void {
  depsRef = deps;
}

/**
 * Renders the lightweight top document tab bar.
 * Automatically hides when only 1 document is open to keep single-file writing ultra-minimal,
 * and appears cleanly as soon as 2+ tabs exist.
 */
export function renderTabBar(): void {
  const bar = document.querySelector<HTMLElement>('[data-tabbar]');
  if (!bar) return;

  if (state.tabs.length <= 1 || state.focus) {
    bar.hidden = true;
    bar.replaceChildren();
    return;
  }

  bar.hidden = false;
  bar.innerHTML = `
    <div class="tabbar-scroll">
      ${state.tabs
        .map((tab) => {
          const active = tab.id === state.activeTabId;
          return `
            <div class="doc-tab ${active ? 'active' : ''}" data-tab-id="${escapeHtml(tab.id)}" title="${escapeHtml(tab.filePath || tab.title)}" role="tab" aria-selected="${active}">
              <span class="doc-tab-name">${escapeHtml(tab.title)}</span>
              ${tab.isDirty ? `<span class="doc-tab-dot" title="${tr('未保存', 'Unsaved')}"></span>` : ''}
              <button type="button" class="doc-tab-close" data-tab-close="${escapeHtml(tab.id)}" title="${tr('关闭标签', 'Close tab')} ${escapeHtml(modKey('Ctrl+W'))}">×</button>
            </div>`;
        })
        .join('')}
    </div>
    <button type="button" class="tabbar-add" data-tab-add title="${tr('新建标签页', 'New tab')} ${escapeHtml(modKey('Ctrl+T'))}">＋</button>`;
}

export function bindTabBarEvents(bar: HTMLElement): void {
  bar.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-tab-add]')) {
      depsRef?.newTab();
      return;
    }
    const closeBtn = target.closest<HTMLElement>('[data-tab-close]');
    if (closeBtn?.dataset.tabClose) {
      event.stopPropagation();
      void depsRef?.closeTab(closeBtn.dataset.tabClose);
      return;
    }
    const tabEl = target.closest<HTMLElement>('[data-tab-id]');
    if (tabEl?.dataset.tabId) {
      depsRef?.switchTab(tabEl.dataset.tabId);
    }
  });

  // Middle click closes a tab (browser/IDE convention)
  bar.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    const tabEl = (event.target as HTMLElement).closest<HTMLElement>('[data-tab-id]');
    if (tabEl?.dataset.tabId) {
      event.preventDefault();
      void depsRef?.closeTab(tabEl.dataset.tabId);
    }
  });
}
