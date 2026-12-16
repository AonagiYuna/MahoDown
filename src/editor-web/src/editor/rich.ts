import { Crepe } from '@milkdown/crepe';
import { insert, replaceAll } from '@milkdown/kit/utils';
import { indentWithTab } from '@codemirror/commands';
import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language';
import { languages as cmLanguages } from '@codemirror/language-data';
import { Prec } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';
import 'katex/dist/katex.min.css';
import { tr } from '../i18n';

const mermaidLanguage = LanguageDescription.of({
  name: 'Mermaid',
  alias: ['mermaid', 'mmd'],
  extensions: ['mmd'],
  load: () =>
    Promise.resolve(
      new LanguageSupport(
        StreamLanguage.define({
          token: (stream) => {
            stream.next();
            return null;
          }
        })
      )
    )
});

export type RichEditor = {
  ready: Promise<void>;
  getMarkdown: () => string;
  setMarkdown: (markdown: string) => void;
  insertMarkdown: (markdown: string) => void;
  refreshMermaid: (dark: boolean) => Promise<void>;
  destroy: () => void;
};

export function mountRichEditor(
  root: HTMLElement,
  initialMarkdown: string,
  onChange: (markdown: string) => void
): RichEditor {
  let readyState: 'pending' | 'ready' | 'failed' = 'pending';
  let destroyed = false;
  // Debounce timers per live Mermaid block content stream to avoid jitter while typing.
  const pendingTimers = new Map<string, number>();
  let renderSeq = 0;

  const crepe = new Crepe({
    root,
    defaultValue: initialMarkdown,
    features: {
      [Crepe.Feature.BlockEdit]: true,
      [Crepe.Feature.Toolbar]: true,
      [Crepe.Feature.Placeholder]: true,
      [Crepe.Feature.Cursor]: true,
      [Crepe.Feature.ListItem]: true,
      [Crepe.Feature.LinkTooltip]: true,
      [Crepe.Feature.ImageBlock]: true,
      [Crepe.Feature.CodeMirror]: true,
      [Crepe.Feature.Table]: true,
      [Crepe.Feature.Latex]: true
    },
    featureConfigs: {
      [Crepe.Feature.CodeMirror]: {
        extensions: [Prec.highest(keymap.of([indentWithTab]))],
        languages: [mermaidLanguage, ...cmLanguages],
        previewOnlyByDefault: true,
        previewLabel: tr('图表预览', 'Diagram Preview'),
        previewLoading: `<div class="md-mermaid-loading">${tr('图表渲染中…', 'Rendering diagram…')}</div>`,
        previewToggleText: (previewOnlyMode) =>
          previewOnlyMode ? tr('编辑源码', 'Edit Source') : tr('仅看图表', 'Preview Only'),
        copyText: tr('复制', 'Copy'),
        searchPlaceholder: tr('搜索语言…', 'Search language…'),
        noResultText: tr('无匹配语言', 'No matching language'),
        renderPreview: (language, content, applyPreview) => {
          const lang = language.trim().toLowerCase();
          if (lang !== 'mermaid' && lang !== 'mmd') {
            return null;
          }
          const src = content.trim();
          if (!src) {
            return `<div class="md-mermaid-loading">${tr('输入 Mermaid 语法以生成图表（如 flowchart LR）', 'Enter Mermaid syntax to render a diagram (e.g. flowchart LR)')}</div>`;
          }
          const mySeq = ++renderSeq;
          const timerKey = String(mySeq);
          const dark = document.documentElement.dataset.theme === 'dark';

          const run = () => {
            pendingTimers.delete(timerKey);
            if (destroyed) return;
            void import('./mermaid').then(
              ({ formatMermaidErrorHtml, renderMermaidSvg, tagSvgWithSourceKey }) =>
                renderMermaidSvg(src, dark)
                  .then((svg) => {
                    if (destroyed) return;
                    applyPreview(tagSvgWithSourceKey(svg, src));
                  })
                  .catch((err) => {
                    if (destroyed) return;
                    applyPreview(formatMermaidErrorHtml(err));
                  })
            );
          };

          // Render immediately on initial mount; debounce slightly during rapid live edits.
          if (readyState === 'pending') {
            run();
          } else {
            const timer = window.setTimeout(run, 80);
            pendingTimers.set(timerKey, timer);
          }
          // Return undefined so Crepe keeps the previous rendered diagram visible while updating
          // instead of flashing a loading placeholder on every keystroke.
          return undefined;
        }
      }
    }
  });

  crepe.on((api) => {
    api.markdownUpdated((_ctx, markdown, prevMarkdown) => {
      if (markdown !== prevMarkdown) {
        onChange(markdown);
      }
    });
  });

  const ready = crepe.create().then(
    () => {
      readyState = 'ready';
    },
    () => {
      readyState = 'failed';
      throw new Error('Editor failed to load.');
    }
  );

  const ensureReady = () => {
    if (readyState !== 'ready') {
      throw new Error('Editor is not ready.');
    }
  };

  return {
    ready,
    getMarkdown: () => {
      ensureReady();
      return crepe.getMarkdown();
    },
    setMarkdown: (markdown: string) => {
      ensureReady();
      crepe.editor.action(replaceAll(markdown, true));
    },
    insertMarkdown: (markdown: string) => {
      ensureReady();
      crepe.editor.action(insert(markdown));
    },
    refreshMermaid: async (dark: boolean) => {
      if (destroyed) return;
      const { refreshRichMermaid } = await import('./mermaid');
      await refreshRichMermaid(root, dark);
    },
    destroy: () => {
      destroyed = true;
      for (const id of pendingTimers.values()) {
        window.clearTimeout(id);
      }
      pendingTimers.clear();
      void crepe.destroy();
    }
  };
}
