import { hydrateMath, preloadHighlight, renderPreviewHtml } from './markdown';
import { hydrateMermaid } from './mermaid';
import { htmlLang, tr } from '../i18n';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function buildStyledDocumentHtml(options: {
  title: string;
  bodyHtml: string;
  dark: boolean;
  forPrint?: boolean;
  extraHeadCss?: string;
}): string {
  const { title, bodyHtml, dark, forPrint = false, extraHeadCss = '' } = options;
  const bg = dark ? '#16171b' : forPrint ? '#ffffff' : '#fbfaf8';
  const fg = dark ? '#e6e7ea' : '#1f2023';
  const bodyFg = dark ? '#c9cad0' : '#3a3a37';
  const muted = dark ? '#a3a6ae' : '#6d6c68';
  const codeBg = dark ? '#111216' : '#f2f0ec';
  const borderCol = dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.09)';

  const hlCss = dark
    ? `.hljs-keyword,.hljs-selector-tag,.hljs-title.function_{color:#b4a8f5;font-weight:600}
       .hljs-string,.hljs-attr,.hljs-attribute{color:#7dcea0}
       .hljs-number,.hljs-literal{color:#e0a86a}
       .hljs-comment,.hljs-quote{color:#6d7078;font-style:italic}
       .hljs-built_in,.hljs-type,.hljs-title.class_{color:#8cb4f0}`
    : `.hljs-keyword,.hljs-selector-tag,.hljs-title.function_{color:#5b4fc4;font-weight:600}
       .hljs-string,.hljs-attr,.hljs-attribute{color:#2f7d57}
       .hljs-number,.hljs-literal{color:#c26a2b}
       .hljs-comment,.hljs-quote{color:#9a9892;font-style:italic}
       .hljs-built_in,.hljs-type,.hljs-title.class_{color:#3f77c9}`;

  return `<!doctype html>
<html lang="${htmlLang()}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  @page { margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${bg};
    color: ${bodyFg};
    font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
    font-size: ${forPrint ? '11.5pt' : '15px'};
    line-height: 1.82;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  main {
    max-width: 780px;
    margin: 0 auto;
    padding: ${forPrint ? '8px 4px 24px' : '44px 28px 80px'};
  }
  h1, h2, h3, h4, h5, h6 {
    font-family: "Noto Serif SC", "Songti SC", "SimSun", serif;
    line-height: 1.32;
    page-break-after: avoid;
    color: ${fg};
  }
  h1 { font-size: ${forPrint ? '22pt' : '28px'}; margin: 0 0 0.6em; }
  h2 { font-size: ${forPrint ? '16pt' : '21px'}; margin: 1.3em 0 0.45em; }
  h3 { font-size: ${forPrint ? '13pt' : '17px'}; margin: 1.1em 0 0.4em; }
  h4, h5, h6 { font-size: ${forPrint ? '11.5pt' : '15px'}; margin: 0.9em 0 0.35em; }
  p { margin: 0.55em 0; }
  ul, ol { margin: 0.45em 0 0.45em 1.5em; padding: 0; }
  li { margin: 0.22em 0; }
  li.task { list-style: none; margin-left: -1.1em; }
  blockquote {
    margin: 0.8em 0;
    padding: 0.25em 0 0.25em 1em;
    border-left: 3px solid #9d8cf0;
    color: ${muted};
  }
  pre, code { font-family: "Cascadia Mono", Consolas, "Courier New", monospace; }
  pre.code-block, pre {
    position: relative;
    background: ${codeBg};
    border: 1px solid ${borderCol};
    border-radius: 8px;
    padding: 24px 14px 12px;
    overflow: auto;
    font-size: ${forPrint ? '9.5pt' : '13px'};
    line-height: 1.6;
    page-break-inside: avoid;
    white-space: pre-wrap;
    word-break: break-word;
  }
  pre .code-lang {
    position: absolute;
    top: 6px;
    right: 10px;
    font-size: 10px;
    text-transform: uppercase;
    color: ${muted};
    font-family: "Segoe UI", system-ui, sans-serif;
  }
  code {
    background: ${codeBg};
    border-radius: 4px;
    padding: 1px 5px;
    font-size: 0.9em;
  }
  pre code { background: transparent; padding: 0; white-space: pre; }
  img {
    max-width: 100% !important;
    height: auto !important;
    display: block;
    margin: 12px 0;
    border-radius: 6px;
    page-break-inside: avoid;
  }
  .md-mermaid {
    margin: 16px 0;
    padding: 16px;
    border: 1px solid ${borderCol};
    border-radius: 10px;
    text-align: center;
    overflow: auto;
    page-break-inside: avoid;
  }
  .md-mermaid-src, .md-mermaid-toolbar, .code-copy-btn { display: none !important; }
  .md-mermaid svg { max-width: 100%; height: auto; display: block; margin: 0 auto; overflow: visible; }
  .md-mermaid svg p, .md-mermaid svg div, .md-mermaid svg span {
    margin: 0 !important;
    padding: 0 !important;
    line-height: 1.4 !important;
  }
  .md-math-block { margin: 14px 0; text-align: center; overflow-x: auto; }
  mark { background: rgba(250, 204, 21, 0.35); color: inherit; padding: 0 3px; border-radius: 3px; }
  .md-frontmatter {
    margin: 0 0 18px;
    padding: 10px 14px;
    border: 1px solid ${borderCol};
    border-radius: 8px;
    background: ${codeBg};
    font-size: 0.88em;
  }
  .md-frontmatter summary { font-weight: 600; color: ${muted}; cursor: pointer; }
  .fm-grid { margin-top: 8px; display: grid; gap: 4px; }
  .fm-row { display: flex; gap: 10px; }
  .fm-key { min-width: 84px; color: ${muted}; font-weight: 600; }
  .fm-pill { display: inline-block; padding: 1px 7px; border-radius: 99px; background: rgba(157,140,240,.14); color: #5b4fc4; font-size: 0.85em; margin-right: 4px; }
  .md-callout {
    margin: 14px 0;
    padding: 10px 14px;
    border-left: 3.5px solid #3f77c9;
    border-radius: 0 8px 8px 0;
    background: rgba(63, 119, 201, 0.08);
    page-break-inside: avoid;
  }
  .md-callout-tip { border-left-color: #2f8f6b; background: rgba(47, 143, 107, 0.08); }
  .md-callout-important { border-left-color: #7c5cdb; background: rgba(124, 92, 219, 0.08); }
  .md-callout-warning { border-left-color: #c9822b; background: rgba(201, 130, 43, 0.09); }
  .md-callout-caution { border-left-color: #c94a4a; background: rgba(201, 74, 74, 0.09); }
  .md-callout-title { display: flex; align-items: center; gap: 6px; font-weight: 650; margin-bottom: 4px; }
  .md-callout-body p:last-child { margin-bottom: 0; }
  dl { margin: 0.7em 0; }
  dt { font-weight: 650; color: ${fg}; }
  dd { margin: 0.15em 0 0.6em 1.4em; color: ${muted}; }
  .footnotes { margin-top: 1.4em; font-size: 0.88em; color: ${muted}; }
  .fn-ref { font-size: 0.75em; }
  table {
    border-collapse: collapse;
    width: 100%;
    margin: 0.9em 0;
    page-break-inside: avoid;
  }
  th, td {
    border: 1px solid ${borderCol};
    padding: 7px 11px;
    text-align: left;
  }
  th { background: rgba(157,140,240,.11); color: ${fg}; }
  hr {
    border: none;
    border-top: 1px solid ${borderCol};
    margin: 1.4em 0;
  }
  a { color: #3f77c9; text-decoration: none; }
  kbd {
    border: 1px solid ${borderCol};
    border-radius: 4px;
    padding: 1px 5px;
    font-size: 0.86em;
    background: ${codeBg};
  }
  .print-title {
    font-size: 10pt;
    color: ${muted};
    margin-bottom: 1.2em;
    padding-bottom: 0.5em;
    border-bottom: 1px solid ${borderCol};
  }
  ${hlCss}
  ${extraHeadCss}
  @media print {
    html, body { background: #fff !important; color: #000 !important; }
    a { color: inherit; }
    pre, code, th { background: #f4f4f4 !important; }
  }
</style>
</head>
<body>
  <main>
    ${forPrint ? `<div class="print-title">${escapeHtml(title)}</div>` : ''}
    <article class="prose">${bodyHtml}</article>
  </main>
</body>
</html>`;
}

function waitForImages(doc: Document, timeoutMs = 8000): Promise<void> {
  const images = Array.from(doc.images);
  if (images.length === 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let left = images.length;
    const done = () => {
      left -= 1;
      if (left <= 0) {
        resolve();
      }
    };
    const timer = window.setTimeout(resolve, timeoutMs);
    for (const img of images) {
      if (img.complete && img.naturalWidth > 0) {
        done();
        continue;
      }
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    }
    if (left <= 0) {
      window.clearTimeout(timer);
      resolve();
    }
  });
}

/**
 * In-app print: hidden iframe + system print dialog (no external browser).
 * `markdownForDisplay` should already embed local images as data URLs.
 */
export async function printInApp(options: {
  title: string;
  markdownForDisplay: string;
  dark?: boolean;
}): Promise<void> {
  await preloadHighlight().catch(() => undefined);
  const bodyHtml = renderPreviewHtml(options.markdownForDisplay);
  const html = buildStyledDocumentHtml({
    title: options.title,
    bodyHtml,
    dark: options.dark ?? false,
    forPrint: true
  });

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc) {
    iframe.remove();
    throw new Error(tr('无法创建打印视图', 'Failed to create print view'));
  }

  doc.open();
  doc.write(html);
  doc.close();

  if (doc.body) {
    await hydrateMermaid(doc.body, options.dark ?? false, true);
    await hydrateMath(doc.body);
  }
  await waitForImages(doc);
  await new Promise((r) => window.setTimeout(r, 120));

  try {
    win.focus();
    win.print();
  } finally {
    window.setTimeout(() => iframe.remove(), 1500);
  }
}
