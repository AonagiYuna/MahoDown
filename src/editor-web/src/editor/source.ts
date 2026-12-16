import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, pasteURLAsLink } from '@codemirror/lang-markdown';
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  syntaxHighlighting
} from '@codemirror/language';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { tr } from '../i18n';
import { buildSearchRegex, type SearchOptions } from './search';

export type SourceEditor = {
  getMarkdown: () => string;
  setMarkdown: (markdown: string) => void;
  /** External live-sync reload: updates text without jumping scroll or wiping cursor unnecessarily. */
  syncExternalMarkdown: (markdown: string) => void;
  focus: () => void;
  jumpToLine: (line: number) => void;
  jumpToRange: (from: number, to: number) => void;
  revealRange: (from: number, to: number) => void;
  setSearch: (query: string, opts: SearchOptions, currentFrom: number) => void;
  getSelection: () => string;
  getSelectionRange: () => { from: number; to: number; text: string };
  replaceSelection: (text: string) => void;
  replaceRange: (from: number, to: number, text: string) => void;
  insertTextAtCursor: (text: string) => void;
  getScroller: () => HTMLElement;
  /** 0-based line number currently at the top of the CodeMirror viewport. */
  getTopVisibleLine: () => number;
  /** Smoothly position 0-based `line` at the top of the CodeMirror viewport (for split sync). */
  scrollToSourceLine: (line: number) => void;
  setDark: (dark: boolean) => void;
  setAutoPair: (enabled: boolean) => void;
  setExpandOnCaret: (enabled: boolean) => void;
  setAutoSpaceCjk: (enabled: boolean) => void;
  setTypewriter: (enabled: boolean) => void;
  setSpotlight: (enabled: boolean) => void;
  destroy: () => void;
};

// ==================== Pro Search Match Decorations (Case / Whole Word / Regex) ====================

type SearchEffectVal = {
  query: string;
  opts: SearchOptions;
  currentFrom: number;
};

const setSearchEffect = StateEffect.define<SearchEffectVal>();
const matchMark = Decoration.mark({ class: 'cm-find-match' });
const currentMark = Decoration.mark({ class: 'cm-find-current' });

function buildSearchDeco(docText: string, query: string, opts: SearchOptions, currentFrom: number): DecorationSet {
  if (!query) return Decoration.none;
  const { regex } = buildSearchRegex(query, opts);
  if (!regex) return Decoration.none;

  const ranges: ReturnType<typeof matchMark.range>[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(docText)) !== null) {
    const len = match[0]?.length ?? 0;
    const at = match.index;
    if (len > 0) {
      const mark = at === currentFrom ? currentMark : matchMark;
      ranges.push(mark.range(at, at + len));
    } else {
      regex.lastIndex = at + 1;
    }
    if (ranges.length >= 5000) break;
  }
  return Decoration.set(ranges, true);
}

type SearchDecoState = SearchEffectVal & { deco: DecorationSet };

const searchField = StateField.define<SearchDecoState>({
  create: () => ({ query: '', opts: {}, currentFrom: -1, deco: Decoration.none }),
  update(value, tr) {
    let { query, opts, currentFrom } = value;
    let dirty = false;
    for (const effect of tr.effects) {
      if (effect.is(setSearchEffect)) {
        query = effect.value.query;
        opts = effect.value.opts;
        currentFrom = effect.value.currentFrom;
        dirty = true;
      }
    }
    if (dirty || (tr.docChanged && query)) {
      return {
        query,
        opts,
        currentFrom,
        deco: buildSearchDeco(tr.state.doc.toString(), query, opts, currentFrom)
      };
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.deco)
});

// ==================== Markdown Formatting Commands ====================

function toggleInlineWrap(view: EditorView, marker: string, placeholderText = ''): boolean {
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc;
  const len = marker.length;

  // Unwrap if already wrapped right around selection
  if (
    from >= len &&
    to + len <= doc.length &&
    doc.sliceString(from - len, from) === marker &&
    doc.sliceString(to, to + len) === marker
  ) {
    view.dispatch({
      changes: [
        { from: from - len, to: from, insert: '' },
        { from: to, to: to + len, insert: '' }
      ],
      selection: { anchor: from - len, head: to - len }
    });
    return true;
  }

  const selected = doc.sliceString(from, to);
  if (selected.startsWith(marker) && selected.endsWith(marker) && selected.length >= len * 2) {
    const inner = selected.slice(len, selected.length - len);
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length }
    });
    return true;
  }

  const body = selected || placeholderText;
  const insert = `${marker}${body}${marker}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: selected
      ? { anchor: from + len, head: from + len + body.length }
      : { anchor: from + len, head: from + len + body.length }
  });
  return true;
}

function toggleHeadingLevel(view: EditorView, level: number): boolean {
  const { from, to } = view.state.selection.main;
  const startLine = view.state.doc.lineAt(from).number;
  const endLine = view.state.doc.lineAt(to).number;
  const prefix = level > 0 ? `${'#'.repeat(level)} ` : '';
  const changes: Array<{ from: number; to: number; insert: string }> = [];

  for (let ln = startLine; ln <= endLine; ln += 1) {
    const line = view.state.doc.line(ln);
    const existing = /^(#{1,6})\s+/.exec(line.text);
    if (existing) {
      const sameLevel = existing[1]!.length === level;
      changes.push({
        from: line.from,
        to: line.from + existing[0].length,
        insert: sameLevel ? '' : prefix
      });
    } else if (level > 0) {
      changes.push({ from: line.from, to: line.from, insert: prefix });
    }
  }
  if (changes.length) {
    view.dispatch({ changes });
  }
  return true;
}

function toggleBlockquote(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const startLine = view.state.doc.lineAt(from).number;
  const endLine = view.state.doc.lineAt(to).number;
  const changes: Array<{ from: number; to: number; insert: string }> = [];
  for (let ln = startLine; ln <= endLine; ln += 1) {
    const line = view.state.doc.line(ln);
    if (line.text.startsWith('> ')) {
      changes.push({ from: line.from, to: line.from + 2, insert: '' });
    } else if (line.text.startsWith('>')) {
      changes.push({ from: line.from, to: line.from + 1, insert: '' });
    } else {
      changes.push({ from: line.from, to: line.from, insert: '> ' });
    }
  }
  if (changes.length) view.dispatch({ changes });
  return true;
}

function insertLink(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.doc.sliceString(from, to);
  if (/^https?:\/\//i.test(selected.trim())) {
    const label = tr('链接', 'link');
    const text = `[${label}](${selected.trim()})`;
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + 1, head: from + 1 + label.length }
    });
    return true;
  }
  const label = selected || tr('链接文字', 'link text');
  const insert = `[${label}](https://)`;
  const urlStart = from + label.length + 3;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: urlStart, head: urlStart + 8 }
  });
  return true;
}

function insertCodeBlock(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.doc.sliceString(from, to);
  const insert = selected ? `\`\`\`\n${selected}\n\`\`\`` : `\`\`\`\n\n\`\`\``;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + 3 }
  });
  return true;
}

const markdownFormattingKeymap = keymap.of([
  { key: 'Mod-b', run: (v) => toggleInlineWrap(v, '**') },
  { key: 'Mod-i', run: (v) => toggleInlineWrap(v, '*') },
  { key: 'Mod-Shift-x', run: (v) => toggleInlineWrap(v, '~~') },
  { key: 'Mod-Shift-k', run: (v) => toggleInlineWrap(v, '`') },
  { key: 'Mod-Shift-m', run: (v) => toggleInlineWrap(v, '==') },
  { key: 'Mod-Shift-l', run: insertLink },
  { key: 'Mod-Shift-c', run: insertCodeBlock },
  { key: 'Mod-Shift-q', run: toggleBlockquote },
  { key: 'Mod-1', run: (v) => toggleHeadingLevel(v, 1) },
  { key: 'Mod-2', run: (v) => toggleHeadingLevel(v, 2) },
  { key: 'Mod-3', run: (v) => toggleHeadingLevel(v, 3) },
  { key: 'Mod-4', run: (v) => toggleHeadingLevel(v, 4) },
  { key: 'Mod-5', run: (v) => toggleHeadingLevel(v, 5) },
  { key: 'Mod-6', run: (v) => toggleHeadingLevel(v, 6) },
  { key: 'Mod-0', run: (v) => toggleHeadingLevel(v, 0) }
]);

// ==================== Themes & Visual Modes ====================

const caretExpandTheme = EditorView.theme({
  '.cm-line:not(.cm-activeLine) .cm-md-meta': { opacity: '0.42' },
  '.cm-line.cm-activeLine .cm-md-meta': { opacity: '1', fontWeight: '600' }
});

const typewriterTheme = EditorView.theme({
  '.cm-content': {
    paddingTop: '36vh !important',
    paddingBottom: '50vh !important'
  }
});

const spotlightTheme = EditorView.theme({
  '.cm-line': {
    opacity: '0.32',
    transition: 'opacity 0.16s ease'
  },
  '.cm-line.cm-activeLine, .cm-line:hover': {
    opacity: '1'
  }
});

const lightHighlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700', color: '#1f2023' },
  { tag: tags.heading1, fontSize: '1.15em' },
  { tag: tags.strong, fontWeight: '700', color: '#3f77c9' },
  { tag: tags.emphasis, fontStyle: 'italic', color: '#6a5fd0' },
  { tag: tags.link, color: '#3f77c9' },
  { tag: tags.url, color: '#6d6c68' },
  { tag: tags.monospace, color: '#6a5fd0', fontFamily: 'var(--font-mono)' },
  { tag: tags.meta, color: '#a9a7a2', class: 'cm-md-meta' },
  { tag: tags.processingInstruction, color: '#a9a7a2', class: 'cm-md-meta' },
  { tag: tags.keyword, color: '#5b8fdd' },
  { tag: tags.comment, color: '#a9a7a2', fontStyle: 'italic' }
]);

const darkHighlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700', color: '#e6e7ea' },
  { tag: tags.heading1, fontSize: '1.15em' },
  { tag: tags.strong, fontWeight: '700', color: '#8cb4f0' },
  { tag: tags.emphasis, fontStyle: 'italic', color: '#b4a8f5' },
  { tag: tags.link, color: '#8cb4f0' },
  { tag: tags.url, color: '#8b8e96' },
  { tag: tags.monospace, color: '#b4a8f5', fontFamily: 'var(--font-mono)' },
  { tag: tags.meta, color: '#6d7078', class: 'cm-md-meta' },
  { tag: tags.processingInstruction, color: '#6d7078', class: 'cm-md-meta' },
  { tag: tags.keyword, color: '#8cb4f0' },
  { tag: tags.comment, color: '#6d7078', fontStyle: 'italic' }
]);

function themeExtension(dark: boolean) {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        fontSize: 'calc(var(--editor-font-size, 15px) - 2px)',
        backgroundColor: 'transparent',
        color: 'var(--text)'
      },
      '.cm-scroller': {
        fontFamily: 'var(--font-mono)',
        lineHeight: 'var(--editor-line-height, 1.9)',
        overflow: 'auto'
      },
      '.cm-content': {
        padding: '26px 18px 80px 8px',
        caretColor: dark ? '#b4a8f5' : '#8c7ee8'
      },
      '.cm-gutters': {
        backgroundColor: 'transparent',
        border: 'none',
        color: dark ? '#5c5f66' : '#aca9a2',
        minWidth: '44px',
        paddingLeft: '8px'
      },
      '.cm-foldGutter .cm-gutterElement': {
        padding: '0 2px',
        cursor: 'pointer',
        opacity: '0.6',
        userSelect: 'none'
      },
      '.cm-foldGutter .cm-gutterElement:hover': {
        opacity: '1',
        color: dark ? '#b4a8f5' : '#6a5fd0'
      },
      '.cm-activeLineGutter': {
        backgroundColor: dark ? 'rgba(157,140,240,0.12)' : 'rgba(157,140,240,0.1)',
        color: dark ? '#b4a8f5' : '#6a5fd0'
      },
      '.cm-activeLine': {
        backgroundColor: dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.025)'
      },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
        backgroundColor: 'var(--selection) !important'
      },
      '.cm-matchingBracket': {
        backgroundColor: dark ? 'rgba(157,140,240,0.28)' : 'rgba(157,140,240,0.22)',
        outline: '1px solid rgba(157,140,240,0.55)',
        borderRadius: '2px'
      },
      '&.cm-focused': { outline: 'none' },
      '.cm-cursor': { borderLeftColor: dark ? '#b4a8f5' : '#8c7ee8' }
    },
    { dark }
  );
}

const isCjkChar = (ch: string) => /[\u4e00-\u9fff]/.test(ch);
const isLatinNumChar = (ch: string) => /[A-Za-z0-9]/.test(ch);

function needsCjkSpace(left: string, right: string): boolean {
  if (!left || !right) return false;
  return (isCjkChar(left) && isLatinNumChar(right)) || (isLatinNumChar(left) && isCjkChar(right));
}

export type SourceEditorOptions = {
  dark?: boolean;
  autoPairBrackets?: boolean;
  expandMarkdownOnCaret?: boolean;
  autoSpaceCjk?: boolean;
  typewriterMode?: boolean;
  focusSpotlight?: boolean;
  onCursorChange?: (line: number, col: number, selectedChars: number) => void;
};

export function mountSourceEditor(
  parent: HTMLElement,
  initialMarkdown: string,
  onChange: (markdown: string) => void,
  options?: SourceEditorOptions
): SourceEditor {
  let suppress = false;
  let autoSpaceEnabled = options?.autoSpaceCjk ?? false;
  let typewriterEnabled = options?.typewriterMode ?? false;

  const themeComp = new Compartment();
  const highlightComp = new Compartment();
  const bracketsComp = new Compartment();
  const expandComp = new Compartment();
  const typewriterComp = new Compartment();
  const spotlightComp = new Compartment();

  const dark = options?.dark ?? false;
  const autoPair = options?.autoPairBrackets ?? true;
  const expandCaret = options?.expandMarkdownOnCaret ?? true;
  const spotlight = options?.focusSpotlight ?? false;

  const emitCursor = (state: EditorState) => {
    if (!options?.onCursorChange) return;
    const sel = state.selection.main;
    const line = state.doc.lineAt(sel.head);
    options.onCursorChange(line.number, sel.head - line.from + 1, Math.abs(sel.to - sel.from));
  };

  const cjkSpaceExt = EditorView.inputHandler.of((view, from, to, text) => {
    if (!autoSpaceEnabled || view.composing || !text || text.includes('\n')) return false;
    const prev = from > 0 ? view.state.doc.sliceString(from - 1, from) : '';
    const next = to < view.state.doc.length ? view.state.doc.sliceString(to, to + 1) : '';
    const first = text.slice(0, 1);
    const last = text.slice(-1);
    let insert = text;
    let cursorOffset = text.length;
    if (needsCjkSpace(prev, first)) {
      insert = ` ${insert}`;
      cursorOffset += 1;
    }
    if (needsCjkSpace(last, next)) {
      insert = `${insert} `;
    }
    if (insert === text) return false;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + cursorOffset },
      userEvent: 'input.type'
    });
    return true;
  });

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: initialMarkdown,
      extensions: [
        lineNumbers(),
        foldGutter({
          openText: '▾',
          closedText: '▸'
        }),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        history(),
        markdown(),
        pasteURLAsLink,
        highlightComp.of(syntaxHighlighting(dark ? darkHighlight : lightHighlight)),
        themeComp.of(themeExtension(dark)),
        bracketsComp.of(autoPair ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []),
        expandComp.of(expandCaret ? caretExpandTheme : []),
        typewriterComp.of(typewriterEnabled ? typewriterTheme : []),
        spotlightComp.of(spotlight ? spotlightTheme : []),
        cjkSpaceExt,
        placeholder(tr('开始书写 Markdown…', 'Start writing Markdown…')),
        searchField,
        markdownFormattingKeymap,
        keymap.of([...foldKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            emitCursor(update.state);
            if (typewriterEnabled && !suppress && update.view.hasFocus) {
              requestAnimationFrame(() => {
                const head = update.state.selection.main.head;
                const block = update.view.lineBlockAt(head);
                const scroller = update.view.scrollDOM;
                const targetTop = Math.max(0, block.top - scroller.clientHeight * 0.42);
                if (Math.abs(scroller.scrollTop - targetTop) > 12) {
                  scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
                }
              });
            }
          }
          if (suppress || !update.docChanged) return;
          onChange(update.state.doc.toString());
        }),
        EditorView.lineWrapping
      ]
    })
  });

  emitCursor(view.state);

  return {
    getMarkdown: () => view.state.doc.toString(),
    setMarkdown: (md: string) => {
      if (view.state.doc.toString() === md) return;
      suppress = true;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: md }
      });
      suppress = false;
    },
    syncExternalMarkdown: (md: string) => {
      if (view.state.doc.toString() === md) return;
      const prevScroll = view.scrollDOM.scrollTop;
      const prevAnchor = Math.min(view.state.selection.main.anchor, md.length);
      suppress = true;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: md },
        selection: { anchor: prevAnchor }
      });
      suppress = false;
      requestAnimationFrame(() => {
        view.scrollDOM.scrollTop = prevScroll;
      });
    },
    focus: () => view.focus(),
    jumpToLine: (line: number) => {
      const doc = view.state.doc;
      const target = Math.max(1, Math.min(line + 1, doc.lines));
      const lineInfo = doc.line(target);
      view.dispatch({
        selection: { anchor: lineInfo.from, head: lineInfo.to },
        effects: EditorView.scrollIntoView(lineInfo.from, { y: 'start', yMargin: 48 })
      });
      view.focus();
    },
    jumpToRange: (from: number, to: number) => {
      const doc = view.state.doc;
      const f = Math.max(0, Math.min(from, doc.length));
      const t = Math.max(f, Math.min(to, doc.length));
      view.dispatch({
        selection: { anchor: f, head: t },
        effects: EditorView.scrollIntoView(f, { y: 'center', yMargin: 60 })
      });
      view.focus();
    },
    revealRange: (from: number, to: number) => {
      const doc = view.state.doc;
      const f = Math.max(0, Math.min(from, doc.length));
      void to;
      view.dispatch({ effects: EditorView.scrollIntoView(f, { y: 'center', yMargin: 60 }) });
    },
    setSearch: (query: string, opts: SearchOptions, currentFrom: number) => {
      view.dispatch({ effects: setSearchEffect.of({ query, opts, currentFrom }) });
    },
    getSelection: () => {
      const sel = view.state.selection.main;
      return sel.empty ? '' : view.state.doc.sliceString(sel.from, sel.to);
    },
    getSelectionRange: () => {
      const sel = view.state.selection.main;
      return {
        from: sel.from,
        to: sel.to,
        text: sel.empty ? '' : view.state.doc.sliceString(sel.from, sel.to)
      };
    },
    replaceSelection: (text: string) => {
      const sel = view.state.selection.main;
      suppress = true;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: text },
        selection: { anchor: sel.from + text.length }
      });
      suppress = false;
    },
    replaceRange: (from: number, to: number, text: string) => {
      const len = view.state.doc.length;
      const f = Math.max(0, Math.min(from, len));
      const t = Math.max(f, Math.min(to, len));
      suppress = true;
      view.dispatch({
        changes: { from: f, to: t, insert: text },
        selection: { anchor: f + text.length }
      });
      suppress = false;
    },
    insertTextAtCursor: (text: string) => {
      const sel = view.state.selection.main;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: text },
        selection: { anchor: sel.from + text.length },
        scrollIntoView: true
      });
      view.focus();
    },
    getScroller: () => view.scrollDOM,
    getTopVisibleLine: () => {
      try {
        const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 4);
        return Math.max(0, view.state.doc.lineAt(block.from).number - 1);
      } catch {
        return 0;
      }
    },
    scrollToSourceLine: (line: number) => {
      try {
        const doc = view.state.doc;
        const target = Math.max(1, Math.min(Math.round(line) + 1, doc.lines));
        const info = doc.line(target);
        const block = view.lineBlockAt(info.from);
        view.scrollDOM.scrollTop = Math.max(0, block.top - 12);
      } catch {
        // ignore
      }
    },
    setDark: (nextDark: boolean) => {
      view.dispatch({
        effects: [
          themeComp.reconfigure(themeExtension(nextDark)),
          highlightComp.reconfigure(syntaxHighlighting(nextDark ? darkHighlight : lightHighlight))
        ]
      });
    },
    setAutoPair: (enabled: boolean) => {
      view.dispatch({
        effects: bracketsComp.reconfigure(
          enabled ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []
        )
      });
    },
    setExpandOnCaret: (enabled: boolean) => {
      view.dispatch({
        effects: expandComp.reconfigure(enabled ? caretExpandTheme : [])
      });
    },
    setAutoSpaceCjk: (enabled: boolean) => {
      autoSpaceEnabled = enabled;
    },
    setTypewriter: (enabled: boolean) => {
      typewriterEnabled = enabled;
      view.dispatch({
        effects: typewriterComp.reconfigure(enabled ? typewriterTheme : [])
      });
    },
    setSpotlight: (enabled: boolean) => {
      view.dispatch({
        effects: spotlightComp.reconfigure(enabled ? spotlightTheme : [])
      });
    },
    destroy: () => {
      view.destroy();
    }
  };
}
