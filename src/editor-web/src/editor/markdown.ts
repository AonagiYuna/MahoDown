import { getCachedAssetDataUrl } from './assets';
import { tr } from '../i18n';

export const DOC_ASSET_ORIGIN = 'https://doc.mahodown.local';

type HighlightMod = typeof import('./highlight');
let highlightMod: HighlightMod | null = null;
let highlightLoad: Promise<HighlightMod> | null = null;

type KatexApi = {
  renderToString: (tex: string, options?: Record<string, unknown>) => string;
};
let katexApi: KatexApi | null = null;
let katexLoad: Promise<KatexApi | null> | null = null;

export function preloadHighlight(): Promise<HighlightMod> {
  if (!highlightLoad) {
    highlightLoad = import('./highlight').then((m) => {
      highlightMod = m;
      return m;
    });
  }
  return highlightLoad;
}

export function loadKatex(): Promise<KatexApi | null> {
  if (!katexLoad) {
    katexLoad = Promise.all([import('katex'), import('katex/dist/katex.min.css')])
      .then(([mod]) => {
        const api = (mod.default ?? mod) as KatexApi;
        katexApi = api;
        return api;
      })
      .catch(() => null);
  }
  return katexLoad;
}

function renderTexSync(tex: string, displayMode: boolean): string | null {
  if (!katexApi) return null;
  try {
    return katexApi.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false
    });
  } catch {
    return null;
  }
}

export async function hydrateMath(root: ParentNode): Promise<void> {
  const nodes = Array.from(
    root.querySelectorAll<HTMLElement>('.md-math-inline[data-math], .md-math-block[data-math]')
  );
  if (!nodes.length) return;
  const api = katexApi ?? (await loadKatex());
  if (!api) return;
  for (const el of nodes) {
    if (el.dataset.mathReady === '1') continue;
    const tex = el.dataset.math ?? '';
    if (!tex) continue;
    const displayMode = el.classList.contains('md-math-block');
    try {
      el.innerHTML = api.renderToString(tex, {
        displayMode,
        throwOnError: false,
        strict: false
      });
      el.dataset.mathReady = '1';
    } catch {
      // leave fallback
    }
  }
}

function languageLabel(lang?: string): string {
  return highlightMod?.languageLabel(lang) ?? ((lang ?? '').trim() || 'text');
}

function highlightCode(code: string, lang?: string): string {
  if (!highlightMod) {
    return code
      .replace(/\n$/, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  return highlightMod.highlightCode(code, lang);
}

export function normalizeMarkdown(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n').replace('\r', '\n').replace(/\r/g, '\n');
  return normalized.endsWith('\n') ? normalized : `${normalized}\n`;
}

export function toDisplayMarkdown(markdown: string): string {
  return markdown.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (full, alt, url) => {
    const trimmed = String(url).trim();
    if (/^(https?:|data:|blob:)/i.test(trimmed)) {
      return full;
    }
    const clean = trimmed.replace(/^\.\//, '').replace(/\\/g, '/');
    return `![${alt}](${DOC_ASSET_ORIGIN}/${clean})`;
  });
}

export function toStorageMarkdown(markdown: string): string {
  const escaped = DOC_ASSET_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return markdown.replace(
    new RegExp(`!\\[([^\\]]*)\\]\\(${escaped}/([^)\\s]+)(?:\\s+"[^"]*")?\\)`, 'g'),
    '![$1]($2)'
  );
}

export function countWords(markdown: string): number {
  const text = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)]\([^)]*\)/g, '$1')
    .replace(/[#>*_~\-|[\](){}]/g, ' ')
    .trim();
  if (!text) return 0;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = text
    .replace(/[\u4e00-\u9fff]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return cjk + latin;
}

export function estimateReadMinutes(wordCount: number): number {
  return Math.max(1, Math.ceil(wordCount / 300));
}

export function stripMarkdownInline(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__|==)([^*_=]+)\1/g, '$2')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?=$|[^\p{L}\p{N}_])/gu, '$1$2')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .trim();
}

export function extractOutline(markdown: string): Array<{ level: number; text: string; line: number }> {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const items: Array<{ level: number; text: string; line: number }> = [];
  let start = 0;

  // Skip leading YAML frontmatter so `# comments` inside frontmatter never pollute the outline.
  if (lines[0]?.trim() === '---') {
    for (let k = 1; k < lines.length; k += 1) {
      if (lines[k]?.trim() === '---') {
        start = k + 1;
        break;
      }
    }
  }

  let fence: string | null = null;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const trimmed = line.trimStart();
    if (!fence && (trimmed.startsWith('```') || trimmed.startsWith('~~~'))) {
      fence = trimmed.slice(0, 3);
      continue;
    }
    if (fence && trimmed.startsWith(fence)) {
      fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      const clean = stripMarkdownInline((match[2] ?? '').trim());
      items.push({ level: match[1].length, text: clean || (match[2] ?? '').trim(), line: i });
    }
  }
  return items;
}

export function formatCjkSpacing(markdown: string): string {
  const protectedTokens: string[] = [];
  const hold = (match: string): string => {
    const idx = protectedTokens.length;
    protectedTokens.push(match);
    return `\u0002P${idx}\u0002`;
  };

  let out = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, hold)
    .replace(/```[\s\S]*?```/g, hold)
    .replace(/~~~[\s\S]*?~~~/g, hold)
    .replace(/\$\$[\s\S]*?\$\$/g, hold)
    .replace(/`[^`\n]+`/g, hold)
    .replace(/!?\[[^\]]*\]\([^)]+\)/g, (m) => m.replace(/\([^)]+\)$/, hold))
    .replace(/https?:\/\/[^\s<>)]+/g, hold)
    .replace(/<\/?[a-zA-Z][^>]*>/g, hold);

  out = out
    .replace(/([\u4e00-\u9fff])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([A-Za-z0-9])([\u4e00-\u9fff])/g, '$1 $2');

  return out.replace(/\u0002P(\d+)\u0002/g, (_m, i) => protectedTokens[Number(i)] ?? '');
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function resolveImageInfo(url: string): { src: string; localRel?: string } {
  const trimmed = url.trim();
  if (/^(https?:|data:|blob:)/i.test(trimmed) && !trimmed.startsWith(DOC_ASSET_ORIGIN)) {
    return { src: trimmed };
  }
  const clean = trimmed
    .replace(new RegExp(`^${DOC_ASSET_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`), '')
    .replace(/^\.\//, '')
    .replace(/\\/g, '/');
  const cached = getCachedAssetDataUrl(clean);
  return {
    src: cached ?? `${DOC_ASSET_ORIGIN}/${clean}`,
    localRel: clean
  };
}

type FootnoteCtx = {
  defs: Map<string, string>;
  order: string[];
};

let footnoteCtx: FootnoteCtx | null = null;

function fnSlug(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

const INLINE_HTML = new Set([
  'br',
  'kbd',
  'mark',
  'sub',
  'sup',
  'span',
  'u',
  'small',
  'abbr',
  'cite',
  'dfn',
  'time',
  'wbr',
  'img',
  'video',
  'audio',
  'source',
  'a',
  'b',
  'i',
  'em',
  'strong',
  'code',
  'del',
  's',
  'ins'
]);

const BLOCK_HTML_TAGS = new Set([
  'div',
  'details',
  'summary',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'section',
  'article',
  'aside',
  'header',
  'footer',
  'nav',
  'main',
  'figure',
  'figcaption',
  'blockquote',
  'pre',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'center',
  'picture',
  'svg',
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form'
]);

function sanitizeAttrValue(name: string, value: string): string | null {
  const n = name.toLowerCase();
  const v = value.trim();
  if (n.startsWith('on') || n === 'srcdoc') return null;
  if (/^(javascript|vbscript):/i.test(v)) return null;
  if (/^data:/i.test(v) && !/^data:image\//i.test(v)) return null;
  return value;
}

function sanitizeInlineHtml(tag: string): string {
  const autoLink = /^<(https?:\/\/[^\s<>]+)>$/i.exec(tag.trim());
  if (autoLink) {
    const href = escapeHtml(autoLink[1] ?? '');
    return `<a href="${href}">${href}</a>`;
  }
  const parsed = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)\/?>$/.exec(tag.trim());
  if (!parsed) return escapeHtml(tag);
  const name = (parsed[1] ?? '').toLowerCase();
  if (!INLINE_HTML.has(name)) return escapeHtml(tag);
  if (tag.trim().startsWith('</')) return `</${name}>`;
  const attrSrc = parsed[2] ?? '';
  const attrs: string[] = [];
  const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrSrc))) {
    const key = m[1] ?? '';
    const raw = m[2] ?? m[3] ?? m[4] ?? '';
    const safe = sanitizeAttrValue(key, raw);
    if (safe === null) continue;
    if (m[2] !== undefined || m[3] !== undefined || m[4] !== undefined) {
      attrs.push(`${key}="${escapeHtml(safe)}"`);
    } else {
      attrs.push(key);
    }
  }
  const voidish = name === 'br' || name === 'img' || name === 'wbr' || name === 'source';
  const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
  return voidish ? `<${name}${attrStr} />` : `<${name}${attrStr}>`;
}

function decorateMarkdown(rawText: string): string {
  const placeholders: string[] = [];
  const stash = (html: string): string => {
    const idx = placeholders.length;
    placeholders.push(html);
    return `\u0001TK${idx}\u0001`;
  };

  // 1. Protect inline code FIRST
  let s = rawText.replace(/(``+)([\s\S]+?)\1|`([^`\n]+)`/g, (_m, _ticks, multi, single) => {
    const code = String(multi ?? single ?? '').trim();
    return stash(`<code>${escapeHtml(code)}</code>`);
  });

  // 2. Protect inline LaTeX math $...$
  s = s.replace(/(?<!\\)\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$(?!\d)/g, (_m, tex: string) => {
    const cleanTex = tex.trim();
    const rendered = renderTexSync(cleanTex, false);
    if (rendered) {
      return stash(
        `<span class="md-math-inline" data-math="${escapeHtml(cleanTex)}" data-math-ready="1">${rendered}</span>`
      );
    }
    return stash(`<span class="md-math-inline" data-math="${escapeHtml(cleanTex)}">${escapeHtml(cleanTex)}</span>`);
  });

  // 3. Escape HTML
  s = escapeHtml(s);

  // 4. Images
  s = s.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (_m, alt: string, url: string, title?: string) => {
      const info = resolveImageInfo(url);
      const localAttr = info.localRel ? ` data-local-src="${escapeHtml(info.localRel)}"` : '';
      const titleAttr = title ? ` title="${title}"` : '';
      return stash(`<img src="${escapeHtml(info.src)}"${localAttr} alt="${alt}"${titleAttr} />`);
    }
  );

  // 5. Links
  s = s.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (_m, label: string, url: string, title?: string) => {
      const safeUrl = sanitizeAttrValue('href', url);
      if (safeUrl === null) return label;
      const titleAttr = title ? ` title="${title}"` : '';
      return `<a href="${safeUrl}"${titleAttr}>${label}</a>`;
    }
  );

  // 6. Footnotes [^id]
  s = s.replace(/\[\^([^\]]+)\]/g, (_m, id: string) => {
    const ctx = footnoteCtx;
    if (!ctx || !ctx.defs.has(id)) return _m;
    if (!ctx.order.includes(id)) ctx.order.push(id);
    const n = ctx.order.indexOf(id) + 1;
    const slug = fnSlug(id);
    return stash(`<sup class="fn-ref"><a href="#fn-${slug}" id="fnref-${slug}-${n}">${n}</a></sup>`);
  });

  // 7. Highlight ==...==, Bold, Italic, Strikethrough, Superscript ^...^, Subscript ~...~
  s = s
    .replace(/==([^=\n]+)==/g, '<mark>$1</mark>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\p{L}\p{N}_])__([^_\n]+?)__(?=$|[^\p{L}\p{N}_])/gu, '$1<strong>$2</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+?)_(?=$|[^\p{L}\p{N}_])/gu, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\^([^\s^\n]+)\^/g, '<sup>$1</sup>')
    .replace(/(?<!~)~([^\s~\n]+)~(?!~)/g, '<sub>$1</sub>');

  return s.replace(/\u0001TK(\d+)\u0001/g, (_m, idx) => placeholders[Number(idx)] ?? '');
}

function inline(text: string): string {
  const chunks = text.split(/(<https?:\/\/[^\s<>]+>|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?>)/);
  return chunks
    .map((chunk, idx) => {
      if (idx % 2 === 1) return sanitizeInlineHtml(chunk);
      return decorateMarkdown(chunk);
    })
    .join('');
}

const BLOCKED_HTML = /^(SCRIPT|IFRAME|OBJECT|EMBED|FORM|LINK|META|BASE|STYLE)$/;

export function sanitizeHtml(raw: string): string {
  if (typeof DOMParser === 'undefined') return escapeHtml(raw);
  const doc = new DOMParser().parseFromString(`<body>${raw}</body>`, 'text/html');
  const body = doc.body;
  const walk = (el: Element) => {
    [...el.children].forEach((child) => {
      if (BLOCKED_HTML.test(child.tagName)) {
        child.remove();
        return;
      }
      [...child.attributes].forEach((attr) => {
        const safe = sanitizeAttrValue(attr.name, attr.value);
        if (safe === null) child.removeAttribute(attr.name);
        else if (safe !== attr.value) child.setAttribute(attr.name, safe);
      });
      walk(child);
    });
  };
  walk(body);
  return body.innerHTML;
}

function pullFootnotes(lines: string[]): Map<string, string> {
  const defs = new Map<string, string>();
  const skip = new Set<number>();
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\[\^([^\]]+)\]:\s*(.*)$/.exec(lines[i] ?? '');
    if (!m) continue;
    skip.add(i);
    const parts = [m[2] ?? ''];
    let j = i + 1;
    while (j < lines.length) {
      const ln = lines[j] ?? '';
      if (/^(?:\s{2,}|\t)\S/.test(ln)) {
        parts.push(ln.trim());
        skip.add(j);
        j += 1;
        continue;
      }
      break;
    }
    defs.set(m[1] ?? '', parts.join(' ').trim());
  }
  for (const idx of skip) {
    lines[idx] = '';
  }
  return defs;
}

function isHtmlBlockStart(line: string): boolean {
  const t = line.trim();
  if (t.startsWith('<!--')) return true;
  if (/^<https?:\/\//i.test(t)) return false;
  const m = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:[\s/>]|$)/.exec(t);
  if (!m) return false;
  return BLOCK_HTML_TAGS.has((m[1] ?? '').toLowerCase());
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?[\s:|-]+\|[\s:|-]+\|?\s*$/.test(line) && /\|/.test(line) && /-/.test(line);
}

function parseTableAligns(line: string): Array<'left' | 'center' | 'right' | ''> {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return '';
  });
}

type ListItem = {
  indent: number;
  ordered: boolean;
  task: boolean;
  checked: boolean;
  text: string;
};

function parseListItem(line: string): ListItem | null {
  if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) return null;
  const m = /^(\s*)([-*+]|\d+\.)\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
  if (!m) return null;
  return {
    indent: (m[1] ?? '').length,
    ordered: /^\d+\./.test(m[2] ?? ''),
    task: m[3] !== undefined,
    checked: (m[3] ?? '').toLowerCase() === 'x',
    text: m[4] ?? ''
  };
}

function consumeList(
  lines: string[],
  cursor: { i: number },
  startIndent: number,
  ordered: boolean,
  sourceLine?: number
): string {
  const tag = ordered ? 'ol' : 'ul';
  const lineAttr = typeof sourceLine === 'number' ? ` data-source-line="${sourceLine}"` : '';
  const out: string[] = [`<${tag}${lineAttr}>`];
  while (cursor.i < lines.length) {
    const item = parseListItem(lines[cursor.i] ?? '');
    if (!item || item.indent < startIndent) break;
    if (item.indent > startIndent) {
      out.push(consumeList(lines, cursor, item.indent, item.ordered));
      continue;
    }
    if (item.ordered !== ordered) break;
    cursor.i += 1;
    let nested = '';
    const next = parseListItem(lines[cursor.i] ?? '');
    if (next && next.indent > startIndent) {
      nested = consumeList(lines, cursor, next.indent, next.ordered);
    }
    if (item.task) {
      const checked = item.checked ? ' checked' : '';
      out.push(
        `<li class="task"><input type="checkbox" disabled${checked} /> ${inline(item.text)}${nested}</li>`
      );
    } else {
      out.push(`<li>${inline(item.text)}${nested}</li>`);
    }
  }
  out.push(`</${tag}>`);
  return out.join('');
}

function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  return row.split('|').map((cell) => cell.trim());
}

function isHrLine(line: string): boolean {
  return /^(\*\s*){3,}$|^(-\s*){3,}$|^(_\s*){3,}$|^\s*---+\s*$|^\s*\*\*\*+\s*$|^\s*___+\s*$/.test(line);
}

const CALLOUT_META: Record<string, { zh: string; en: string; icon: string; cls: string }> = {
  NOTE: {
    zh: '备注',
    en: 'Note',
    cls: 'note',
    icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
  },
  TIP: {
    zh: '提示',
    en: 'Tip',
    cls: 'tip',
    icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>'
  },
  IMPORTANT: {
    zh: '重要',
    en: 'Important',
    cls: 'important',
    icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
  },
  WARNING: {
    zh: '警告',
    en: 'Warning',
    cls: 'warning',
    icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
  },
  CAUTION: {
    zh: '注意',
    en: 'Caution',
    cls: 'caution',
    icon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
  }
};

function renderFrontmatterHtml(rawLines: string[], startLine: number): string {
  const pairs: Array<{ key: string; val: string }> = [];
  for (const ln of rawLines) {
    const colon = ln.indexOf(':');
    if (colon <= 0) continue;
    const key = ln.slice(0, colon).trim();
    const val = ln.slice(colon + 1).trim();
    if (!key || key.startsWith('#')) continue;
    pairs.push({ key, val });
  }
  if (!pairs.length) return '';
  const rows = pairs
    .map(({ key, val }) => {
      // Render bracketed tag lists `[a, b]` as crisp pills
      let renderedVal = escapeHtml(val);
      if (val.startsWith('[') && val.endsWith(']')) {
        const pills = val
          .slice(1, -1)
          .split(',')
          .map((t) => t.trim().replace(/^['"]|['"]$/g, ''))
          .filter(Boolean)
          .map((t) => `<span class="fm-pill">${escapeHtml(t)}</span>`)
          .join('');
        if (pills) renderedVal = `<span class="fm-pills">${pills}</span>`;
      }
      return `<div class="fm-row"><span class="fm-key">${escapeHtml(key)}</span><span class="fm-val">${renderedVal}</span></div>`;
    })
    .join('');
  return `<details class="md-frontmatter" open data-source-line="${startLine}"><summary>${tr('文档属性', 'Frontmatter')}</summary><div class="fm-grid">${rows}</div></details>`;
}

/**
 * Full-featured GFM preview renderer with accurate 0-based `data-source-line` anchors
 * for exact line-level split scroll sync, Frontmatter cards, GFM Callouts, Mermaid, KaTeX,
 * code copy buttons, tables, footnotes, and definition lists.
 */
export function renderPreviewHtml(markdown: string): string {
  const source = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = source.split('\n');
  const defs = pullFootnotes(lines);
  footnoteCtx = { defs, order: [] };
  const html: string[] = [];
  let i = 0;

  // 1. YAML Frontmatter at line 0
  if (lines[0]?.trim() === '---') {
    let fmEnd = -1;
    for (let k = 1; k < Math.min(lines.length, 80); k += 1) {
      if (lines[k]?.trim() === '---') {
        fmEnd = k;
        break;
      }
    }
    if (fmEnd > 1) {
      const fmHtml = renderFrontmatterHtml(lines.slice(1, fmEnd), 0);
      if (fmHtml) {
        html.push(fmHtml);
        i = fmEnd + 1;
      }
    }
  }

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    const startLine = i;

    // Fenced code block (``` or ~~~) — handled directly in line loop to preserve exact source line numbers!
    const fenceMatch = /^(```|~~~)([^\n`~]*)$/.exec(trimmed);
    if (fenceMatch) {
      const fence = fenceMatch[1]!;
      const rawLang = (fenceMatch[2] ?? '').trim();
      i += 1;
      const bodyLines: string[] = [];
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith(fence)) {
        bodyLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing fence
      const body = bodyLines.join('\n');

      if (rawLang.toLowerCase() === 'mermaid' || rawLang.toLowerCase() === 'mmd') {
        html.push(
          `<div class="md-mermaid" data-source-line="${startLine}"><pre class="md-mermaid-src">${escapeHtml(body)}</pre></div>`
        );
      } else {
        const label = languageLabel(rawLang);
        const colored = highlightCode(body, label);
        html.push(
          `<pre class="code-block" data-lang="${escapeHtml(label)}" data-source-line="${startLine}"><div class="code-head"><span class="code-lang">${escapeHtml(label)}</span><button type="button" class="code-copy-btn" data-copy-code title="${tr('复制代码', 'Copy code')}">${tr('复制', 'Copy')}</button></div><code class="hljs">${colored}</code></pre>`
        );
      }
      continue;
    }

    // Multi-line block math $$ ... $$
    if (trimmed === '$$') {
      i += 1;
      const mathLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim() !== '$$') {
        mathLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1;
      const clean = mathLines.join('\n').trim();
      const rendered = renderTexSync(clean, true);
      html.push(
        rendered
          ? `<div class="md-math-block" data-source-line="${startLine}" data-math="${escapeHtml(clean)}" data-math-ready="1">${rendered}</div>`
          : `<div class="md-math-block" data-source-line="${startLine}" data-math="${escapeHtml(clean)}">${escapeHtml(clean)}</div>`
      );
      continue;
    }

    // Single-line display math $$E=mc^2$$
    const singleMath = /^\$\$([^$\n]+)\$\$\s*$/.exec(trimmed);
    if (singleMath) {
      const clean = (singleMath[1] ?? '').trim();
      const rendered = renderTexSync(clean, true);
      html.push(
        rendered
          ? `<div class="md-math-block" data-source-line="${startLine}" data-math="${escapeHtml(clean)}" data-math-ready="1">${rendered}</div>`
          : `<div class="md-math-block" data-source-line="${startLine}" data-math="${escapeHtml(clean)}">${escapeHtml(clean)}</div>`
      );
      i += 1;
      continue;
    }

    // Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const header = splitTableRow(line);
      const aligns = parseTableAligns(lines[i + 1] ?? '');
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim()) {
        if (isTableSeparator(lines[i] ?? '')) {
          i += 1;
          continue;
        }
        rows.push(splitTableRow(lines[i] ?? ''));
        i += 1;
      }
      html.push(`<table data-source-line="${startLine}"><thead><tr>`);
      for (let c = 0; c < header.length; c += 1) {
        const align = aligns[c] ? ` style="text-align:${aligns[c]}"` : '';
        html.push(`<th${align}>${inline(header[c] ?? '')}</th>`);
      }
      html.push('</tr></thead><tbody>');
      for (const row of rows) {
        html.push('<tr>');
        for (let c = 0; c < header.length; c += 1) {
          const align = aligns[c] ? ` style="text-align:${aligns[c]}"` : '';
          html.push(`<td${align}>${inline(row[c] ?? '')}</td>`);
        }
        html.push('</tr>');
      }
      html.push('</tbody></table>');
      continue;
    }

    if (isHtmlBlockStart(line)) {
      const buf: string[] = [];
      while (i < lines.length) {
        const ln = lines[i] ?? '';
        if (buf.length > 0 && !ln.trim()) break;
        buf.push(ln);
        i += 1;
      }
      html.push(`<div data-source-line="${startLine}">${sanitizeHtml(buf.join('\n'))}</div>`);
      continue;
    }

    // Definition list
    if (
      trimmed &&
      i + 1 < lines.length &&
      /^:\s+\S/.test(lines[i + 1] ?? '') &&
      !parseListItem(line) &&
      !line.includes('|')
    ) {
      html.push(`<dl data-source-line="${startLine}">`);
      while (i < lines.length) {
        const terms: string[] = [];
        while (
          i < lines.length &&
          (lines[i] ?? '').trim() &&
          !/^:\s+/.test(lines[i] ?? '') &&
          i + 1 < lines.length &&
          /^:\s+\S/.test(lines[i + 1] ?? '')
        ) {
          terms.push((lines[i] ?? '').trim());
          i += 1;
        }
        if (!terms.length) break;
        for (const term of terms) {
          html.push(`<dt>${inline(term)}</dt>`);
        }
        while (i < lines.length && /^:\s+/.test(lines[i] ?? '')) {
          const chunks = [(lines[i] ?? '').replace(/^:\s+/, '')];
          i += 1;
          while (i < lines.length && /^(?:\s{2,}|\t)\S/.test(lines[i] ?? '')) {
            chunks.push((lines[i] ?? '').trim());
            i += 1;
          }
          html.push(`<dd>${inline(chunks.join(' '))}</dd>`);
        }
      }
      html.push('</dl>');
      continue;
    }

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level} data-source-line="${startLine}">${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (isHrLine(line)) {
      html.push(`<hr data-source-line="${startLine}" />`);
      i += 1;
      continue;
    }

    // Blockquote & GFM Callouts (> [!NOTE] / TIP / IMPORTANT / WARNING / CAUTION)
    if (/^>\s?/.test(line) || line === '>') {
      const quote: string[] = [];
      while (i < lines.length) {
        const q = lines[i] ?? '';
        if (!(q === '>' || /^>\s?/.test(q))) break;
        quote.push(q.replace(/^>\s?/, ''));
        i += 1;
      }

      const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i.exec(
        (quote[0] ?? '').trim()
      );
      if (calloutMatch) {
        const kind = (calloutMatch[1] ?? 'NOTE').toUpperCase();
        const meta = CALLOUT_META[kind] ?? CALLOUT_META.NOTE!;
        const titleText = (calloutMatch[2] ?? '').trim() || tr(meta.zh, meta.en);
        const bodyParas = quote
          .slice(1)
          .join('\n')
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => `<p>${inline(p.replace(/\n/g, '<br />'))}</p>`)
          .join('');
        html.push(
          `<div class="md-callout md-callout-${meta.cls}" data-source-line="${startLine}"><div class="md-callout-title">${meta.icon}<span>${inline(titleText)}</span></div>${bodyParas ? `<div class="md-callout-body">${bodyParas}</div>` : ''}</div>`
        );
        continue;
      }

      const paras = quote
        .join('\n')
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p>${inline(p.replace(/\n/g, '<br />'))}</p>`);
      html.push(`<blockquote data-source-line="${startLine}">${paras.join('')}</blockquote>`);
      continue;
    }

    const listHead = parseListItem(line);
    if (listHead) {
      const cursor = { i };
      html.push(consumeList(lines, cursor, listHead.indent, listHead.ordered, startLine));
      i = cursor.i;
      continue;
    }

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Merge consecutive plain lines into one paragraph
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i] ?? '';
      const nt = next.trim();
      if (
        !nt ||
        /^(```|~~~)/.test(nt) ||
        nt === '$$' ||
        /^\$\$[^$\n]+\$\$\s*$/.test(nt) ||
        /^(#{1,6})\s+/.test(next) ||
        isHrLine(next) ||
        /^>\s?/.test(next) ||
        next === '>' ||
        isHtmlBlockStart(next) ||
        parseListItem(next) !== null ||
        (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) ||
        (i + 1 < lines.length && /^:\s+\S/.test(lines[i + 1] ?? ''))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    const merged = paraLines
      .map((ln, idx) => {
        if (idx === paraLines.length - 1) return inline(ln);
        if (ln.endsWith('  ') || ln.endsWith('\\')) {
          return `${inline(ln.replace(/(?: {2}|\\)$/, ''))}<br />`;
        }
        return `${inline(ln)} `;
      })
      .join('');
    html.push(`<p data-source-line="${startLine}">${merged}</p>`);
  }

  const noteOrder = footnoteCtx ? [...footnoteCtx.order] : [];
  if (noteOrder.length) {
    html.push('<hr class="footnotes-sep" /><section class="footnotes"><ol>');
    for (const id of noteOrder) {
      const slug = fnSlug(id);
      const body = footnoteCtx?.defs.get(id) ?? '';
      html.push(
        `<li id="fn-${slug}">${inline(body)} <a class="fn-back" href="#fnref-${slug}-1">↩</a></li>`
      );
    }
    html.push('</ol></section>');
  }
  footnoteCtx = null;
  return html.join('\n');
}
