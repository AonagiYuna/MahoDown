import type { SourceEditor } from '../editor/source';
import {
  buildSearchRegex,
  findInMarkdown,
  replaceAllInMarkdown,
  replaceHitInMarkdown,
  type SearchHit,
  type SearchOptions
} from '../editor/search';
import { isZh, tr } from '../i18n';
import { escapeHtml, modKey, state } from '../state';

export type FindBarDeps = {
  getSource: () => SourceEditor | undefined;
  getCurrentMarkdown: () => string;
  setMarkdownAndRefresh: (next: string) => void;
  closePalette: () => void;
  showToast: (msg: string) => void;
};

const FIND_HL = 'mh-find';
const FIND_HL_CURRENT = 'mh-find-current';

type HighlightRegistry = { set(key: string, value: object): void; delete(key: string): void };
function highlightRegistry(): HighlightRegistry | null {
  const css = (globalThis as { CSS?: { highlights?: unknown } }).CSS;
  return (css?.highlights as HighlightRegistry | undefined) ?? null;
}
function makeHighlight(ranges: Range[]): object | null {
  const ctor = (globalThis as { Highlight?: new (...r: Range[]) => object }).Highlight;
  return ctor ? new ctor(...ranges) : null;
}

let depsRef: FindBarDeps | null = null;
let findViewCount = 0;
let lastDomRanges: Range[] = [];
let lastMarkdownHits: SearchHit[] = [];
let lastRegexError = '';

export function initFindBar(deps: FindBarDeps): void {
  depsRef = deps;
}

function currentSearchOpts(): SearchOptions {
  return {
    caseSensitive: state.searchCase,
    wholeWord: state.searchWholeWord,
    regex: state.searchRegex
  };
}

function findDomRoot(): Element | null {
  if (state.mode === 'rich') return document.querySelector('.milkdown-host .ProseMirror');
  if (state.mode === 'split') return document.querySelector('[data-preview]');
  return null;
}

function collectDomMatches(root: Element, query: string, opts: SearchOptions): Range[] {
  const ranges: Range[] = [];
  if (!query) return ranges;
  const { regex } = buildSearchRegex(query, opts);
  if (!regex) return ranges;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (
      parent?.closest(
        '.milkdown-slash-menu, [data-milkdown-menu], .tools, .language-picker, .preview-label, .md-mermaid-src, .md-mermaid-toolbar, .code-head'
      )
    ) {
      continue;
    }
    const raw = node.textContent ?? '';
    if (!raw) continue;
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(raw)) !== null) {
      const len = match[0]?.length ?? 0;
      const at = match.index;
      if (len > 0) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, Math.min(raw.length, at + len));
        ranges.push(range);
      } else {
        regex.lastIndex = at + 1;
      }
      if (ranges.length >= 5000) return ranges;
    }
  }
  return ranges;
}

export function clearFindHighlights(): void {
  const reg = highlightRegistry();
  reg?.delete(FIND_HL);
  reg?.delete(FIND_HL_CURRENT);
  depsRef?.getSource()?.setSearch('', {}, -1);
  lastDomRanges = [];
  lastMarkdownHits = [];
  lastRegexError = '';
  findViewCount = 0;
}

export function refreshFindHighlights(reveal: boolean): void {
  if (!depsRef) return;
  const query = state.searchQuery;
  const opts = currentSearchOpts();
  const check = buildSearchRegex(query, opts);
  lastRegexError = check.error ?? '';

  const source = depsRef.getSource();
  const hasSource = (state.mode === 'src' || state.mode === 'split') && !!source;
  const hasDom = state.mode === 'rich' || state.mode === 'split';

  if (lastRegexError) {
    clearFindHighlights();
    lastRegexError = check.error ?? tr('正则语法错误', 'Regex syntax error');
    return;
  }

  lastMarkdownHits = query ? findInMarkdown(depsRef.getCurrentMarkdown(), query, 5000, opts) : [];

  if (hasSource && source) {
    findViewCount = lastMarkdownHits.length;
    state.searchIndex = lastMarkdownHits.length
      ? ((state.searchIndex % lastMarkdownHits.length) + lastMarkdownHits.length) % lastMarkdownHits.length
      : 0;
    const cur = lastMarkdownHits[state.searchIndex];
    source.setSearch(query, opts, cur ? cur.from : -1);
    if (reveal && cur) source.revealRange(cur.from, cur.to);
  }

  if (hasDom) {
    const root = findDomRoot();
    const ranges = root && query ? collectDomMatches(root, query, opts) : [];
    lastDomRanges = ranges;
    if (!hasSource) {
      findViewCount = ranges.length;
      state.searchIndex = ranges.length
        ? ((state.searchIndex % ranges.length) + ranges.length) % ranges.length
        : 0;
    }
    const idx = ranges.length ? Math.min(state.searchIndex, ranges.length - 1) : 0;
    const reg = highlightRegistry();
    if (reg) {
      reg.delete(FIND_HL);
      reg.delete(FIND_HL_CURRENT);
      if (ranges.length) {
        const rest = makeHighlight(ranges.filter((_, i) => i !== idx));
        const current = ranges[idx] ? makeHighlight([ranges[idx]!]) : null;
        if (rest) reg.set(FIND_HL, rest);
        if (current) reg.set(FIND_HL_CURRENT, current);
      }
    }
    if (reveal && !hasSource && ranges.length) {
      ranges[idx]?.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
}

export function runFind(reveal: boolean): void {
  refreshFindHighlights(reveal);
  const bar = document.querySelector<HTMLElement>('[data-find-bar]');
  if (bar) updateFindBarStats(bar);
}

function updateFindBarStats(bar: HTMLElement): void {
  const count = bar.querySelector<HTMLElement>('[data-find-count]');
  if (count) {
    if (lastRegexError) {
      count.textContent = tr('正则错误', 'Regex err');
      count.title = lastRegexError;
      count.classList.add('error');
    } else {
      count.classList.remove('error');
      count.title = '';
      count.textContent = !state.searchQuery
        ? ''
        : findViewCount
          ? `${state.searchIndex + 1}/${findViewCount}`
          : '0/0';
    }
  }
  bar.querySelector('[data-find-case]')?.classList.toggle('on', state.searchCase);
  bar.querySelector('[data-find-word]')?.classList.toggle('on', state.searchWholeWord);
  bar.querySelector('[data-find-regex]')?.classList.toggle('on', state.searchRegex);
  bar.querySelector('[data-find-list-toggle]')?.classList.toggle('on', state.searchListOpen);
  bar.querySelector('[data-find-toggle-replace]')?.classList.toggle('on', state.searchReplace);
  bar.classList.toggle('has-replace', state.searchReplace);

  // Render optional Match List Drawer
  const drawer = bar.querySelector<HTMLElement>('[data-find-drawer]');
  if (drawer) {
    if (!state.searchListOpen || !state.searchQuery || lastRegexError) {
      drawer.hidden = true;
      drawer.replaceChildren();
    } else {
      drawer.hidden = false;
      const items = lastMarkdownHits.slice(0, 120);
      drawer.innerHTML = items.length
        ? items
            .map(
              (h, idx) =>
                `<button type="button" class="find-hit-item ${idx === state.searchIndex ? 'active' : ''}" data-hit-idx="${idx}"><span class="find-hit-ln">L${h.line + 1}</span><span class="find-hit-pv">${escapeHtml(h.preview)}</span></button>`
            )
            .join('') +
          (lastMarkdownHits.length > 120
            ? `<div class="find-hit-more">${isZh() ? `仅显示前 120 条（共 ${lastMarkdownHits.length} 条）` : `Showing first 120 of ${lastMarkdownHits.length} matches`}</div>`
            : '')
        : `<div class="find-hit-more">${tr('无匹配结果', 'No matches found')}</div>`;
    }
  }
}

function bindFindBarEvents(bar: HTMLElement): void {
  const queryInput = bar.querySelector<HTMLInputElement>('[data-find-query]');
  const replaceInput = bar.querySelector<HTMLInputElement>('[data-find-replace]');
  const onQuery = () => {
    state.searchQuery = queryInput?.value ?? '';
    state.searchIndex = 0;
    runFind(true);
  };
  queryInput?.addEventListener('input', (event) => {
    if (!(event as InputEvent).isComposing) onQuery();
  });
  queryInput?.addEventListener('compositionend', () => onQuery());
  replaceInput?.addEventListener('input', () => {
    state.replaceQuery = replaceInput.value;
  });
  queryInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      event.stopPropagation();
      findStep(event.shiftKey ? -1 : 1);
    }
  });
  replaceInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) replaceAllHits();
      else replaceCurrentHit();
    }
  });
  bar.querySelector('[data-find-next]')?.addEventListener('click', () => findStep(1));
  bar.querySelector('[data-find-prev]')?.addEventListener('click', () => findStep(-1));
  bar.querySelector('[data-find-case]')?.addEventListener('click', () => {
    state.searchCase = !state.searchCase;
    state.searchIndex = 0;
    runFind(true);
    queryInput?.focus();
  });
  bar.querySelector('[data-find-word]')?.addEventListener('click', () => {
    state.searchWholeWord = !state.searchWholeWord;
    state.searchIndex = 0;
    runFind(true);
    queryInput?.focus();
  });
  bar.querySelector('[data-find-regex]')?.addEventListener('click', () => {
    state.searchRegex = !state.searchRegex;
    state.searchIndex = 0;
    runFind(true);
    queryInput?.focus();
  });
  bar.querySelector('[data-find-list-toggle]')?.addEventListener('click', () => {
    state.searchListOpen = !state.searchListOpen;
    updateFindBarStats(bar);
  });
  bar.querySelector('[data-find-toggle-replace]')?.addEventListener('click', () => {
    state.searchReplace = !state.searchReplace;
    updateFindBarStats(bar);
    if (state.searchReplace) replaceInput?.focus();
    else queryInput?.focus();
  });
  bar.querySelector('[data-find-close]')?.addEventListener('click', () => closeFindBar());
  bar.querySelector('[data-find-replace-one]')?.addEventListener('click', () => replaceCurrentHit());
  bar.querySelector('[data-find-replace-all]')?.addEventListener('click', () => replaceAllHits());

  bar.querySelector('[data-find-drawer]')?.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-hit-idx]');
    if (!btn) return;
    const idx = Number(btn.dataset.hitIdx);
    if (!Number.isNaN(idx)) {
      state.searchIndex = idx;
      runFind(true);
    }
  });
}

export function ensureFindBar(): HTMLElement | null {
  if (state.view !== 'editor') return null;
  const host =
    document.querySelector<HTMLElement>('[data-editor-stage]') ??
    document.querySelector<HTMLElement>('[data-main]') ??
    document.querySelector('#app');
  if (!host) return null;
  let bar = host.querySelector<HTMLElement>('[data-find-bar]');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'find-bar';
    bar.dataset.findBar = '';
    bar.innerHTML = `
      <div class="find-bar-row">
        <button type="button" class="find-icon-btn find-toggle" data-find-toggle-replace title="${tr('切换替换', 'Toggle Replace')} ${escapeHtml(modKey('Ctrl+H'))}" aria-label="${tr('切换替换', 'Toggle Replace')}">›</button>
        <input data-find-query type="text" placeholder="${tr('查找（支持正则与全词）', 'Find (Regex & Whole Word)')}" spellcheck="false" />
        <span class="find-count" data-find-count></span>
        <button type="button" class="find-icon-btn" data-find-case title="${tr('区分大小写', 'Match Case')}">Aa</button>
        <button type="button" class="find-icon-btn" data-find-word title="${tr('全词匹配', 'Match Whole Word')}">ab</button>
        <button type="button" class="find-icon-btn" data-find-regex title="${tr('正则表达式（替换支持 $1 捕获组）', 'Regular Expression (supports $1 groups)')}">.*</button>
        <button type="button" class="find-icon-btn" data-find-list-toggle title="${tr('展开匹配结果列表', 'Toggle Match List')}">☰</button>
        <button type="button" class="find-icon-btn" data-find-prev title="${tr('上一个 Shift+F3', 'Previous (Shift+F3)')}">↑</button>
        <button type="button" class="find-icon-btn" data-find-next title="${tr('下一个 F3', 'Next (F3)')}">↓</button>
        <button type="button" class="find-icon-btn" data-find-close title="${tr('关闭 Esc', 'Close (Esc)')}">✕</button>
      </div>
      <div class="find-bar-row find-replace-row">
        <input data-find-replace type="text" placeholder="${tr('替换为（正则模式支持 $1）', 'Replace with (supports $1 in regex mode)')}" spellcheck="false" />
        <button type="button" class="find-text-btn" data-find-replace-one title="${tr('替换当前 Enter', 'Replace current (Enter)')}">${tr('替换', 'Replace')}</button>
        <button type="button" class="find-text-btn" data-find-replace-all title="${tr('全部替换 Shift+Enter', 'Replace all (Shift+Enter)')}">${tr('全部', 'All')}</button>
      </div>
      <div class="find-drawer" data-find-drawer hidden></div>`;
    host.appendChild(bar);
    bindFindBarEvents(bar);
  }
  bar.classList.remove('closing');
  const q = bar.querySelector<HTMLInputElement>('[data-find-query]');
  const r = bar.querySelector<HTMLInputElement>('[data-find-replace]');
  if (q && q.value !== state.searchQuery) q.value = state.searchQuery;
  if (r && r.value !== state.replaceQuery) r.value = state.replaceQuery;
  updateFindBarStats(bar);
  return bar;
}

export function closeFindBar(): void {
  state.searchOpen = false;
  clearFindHighlights();
  const bar = document.querySelector<HTMLElement>('[data-find-bar]');
  if (!bar) return;
  bar.classList.add('closing');
  window.setTimeout(() => {
    if (!state.searchOpen && bar.isConnected) bar.remove();
  }, 135);
}

export function openFindBar(replace: boolean): void {
  if (state.view !== 'editor') return;
  if (state.paletteOpen) depsRef?.closePalette();
  const source = depsRef?.getSource();
  const seedSelection = (
    (state.mode === 'src' || state.mode === 'split') && source
      ? source.getSelection()
      : window.getSelection()?.toString() ?? ''
  ).trim();
  state.searchOpen = true;
  if (replace) {
    state.searchReplace = true;
  } else if (!document.querySelector('[data-find-bar]')) {
    state.searchReplace = false;
  }
  if (seedSelection && seedSelection.length <= 200 && !seedSelection.includes('\n')) {
    state.searchQuery = seedSelection;
    state.searchIndex = 0;
  }
  const bar = ensureFindBar();
  const focusReplace = replace && Boolean(state.searchQuery);
  const input = bar?.querySelector<HTMLInputElement>(
    focusReplace ? '[data-find-replace]' : '[data-find-query]'
  );
  input?.focus();
  input?.select();
  runFind(true);
  input?.focus();
}

export function findStep(delta: number): void {
  if (!state.searchOpen) {
    openFindBar(false);
    return;
  }
  if (!findViewCount) refreshFindHighlights(false);
  if (!findViewCount) {
    ensureFindBar();
    return;
  }
  state.searchIndex = (state.searchIndex + delta + findViewCount) % findViewCount;
  runFind(true);
}

function pickRichHit(md: string, hits: SearchHit[]): SearchHit | undefined {
  if (!hits.length) return undefined;
  const range = lastDomRanges[Math.min(state.searchIndex, lastDomRanges.length - 1)];
  if (!range || hits.length === lastDomRanges.length) {
    return hits[Math.min(state.searchIndex, hits.length - 1)] ?? hits[0];
  }
  const nodeText = range.startContainer.textContent ?? '';
  const before = nodeText.slice(Math.max(0, range.startOffset - 16), range.startOffset).trim();
  const after = nodeText
    .slice(range.endOffset, Math.min(nodeText.length, range.endOffset + 16))
    .trim();

  let best: SearchHit | undefined;
  let bestScore = -1;
  for (const hit of hits) {
    let score = 0;
    if (before && md.slice(Math.max(0, hit.from - before.length - 8), hit.from).includes(before)) {
      score += before.length + 10;
    }
    if (after && md.slice(hit.to, Math.min(md.length, hit.to + after.length + 8)).includes(after)) {
      score += after.length + 10;
    }
    score -= Math.abs(hit.index - state.searchIndex) * 0.1;
    if (score > bestScore) {
      bestScore = score;
      best = hit;
    }
  }
  return best ?? hits[Math.min(state.searchIndex, hits.length - 1)] ?? hits[0];
}

export function replaceCurrentHit(): void {
  if (!depsRef || !state.searchQuery || lastRegexError) return;
  const md = depsRef.getCurrentMarkdown();
  const opts = currentSearchOpts();
  const hits = findInMarkdown(md, state.searchQuery, 5000, opts);
  const hit =
    state.mode === 'rich'
      ? pickRichHit(md, hits)
      : hits[Math.min(state.searchIndex, Math.max(0, hits.length - 1))] ?? hits[0];
  if (!hit) {
    depsRef.showToast(tr('无匹配', 'No matches'));
    return;
  }
  const next = replaceHitInMarkdown(md, hit, state.replaceQuery, state.searchQuery, opts);
  depsRef.setMarkdownAndRefresh(next);
  const remaining = findInMarkdown(next, state.searchQuery, 5000, opts);
  state.searchIndex = remaining.length ? Math.min(hit.index, remaining.length - 1) : 0;
  runFind(true);
  window.setTimeout(() => {
    if (state.searchOpen) runFind(true);
  }, 120);
  document.querySelector<HTMLInputElement>('[data-find-query]')?.focus();
}

export function replaceAllHits(): void {
  if (!depsRef || !state.searchQuery || lastRegexError) return;
  const md = depsRef.getCurrentMarkdown();
  const opts = currentSearchOpts();
  const { next, count } = replaceAllInMarkdown(md, state.searchQuery, state.replaceQuery, opts);
  if (!count) {
    depsRef.showToast(tr('无匹配', 'No matches'));
    return;
  }
  depsRef.setMarkdownAndRefresh(next);
  state.searchIndex = 0;
  runFind(false);
  window.setTimeout(() => {
    if (state.searchOpen) runFind(false);
  }, 120);
  depsRef.showToast(isZh() ? `已替换 ${count} 处` : `Replaced ${count} occurrence${count === 1 ? '' : 's'}`);
  document.querySelector<HTMLInputElement>('[data-find-query]')?.focus();
}
