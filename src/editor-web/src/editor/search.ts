import { tr } from '../i18n';

export type SearchHit = {
  line: number;
  col: number;
  preview: string;
  index: number;
  from: number;
  to: number;
  matchedText: string;
};

export type SearchOptions = {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
};

function lineColAt(markdown: string, at: number): { line: number; col: number } {
  const before = markdown.slice(0, at);
  const line = (before.match(/\n/g) ?? []).length;
  const lastNl = before.lastIndexOf('\n');
  return { line, col: lastNl < 0 ? at : at - lastNl - 1 };
}

function previewAt(markdown: string, at: number, matchLen: number): string {
  const lastNl = markdown.lastIndexOf('\n', Math.max(0, at - 1));
  const lineStart = at === 0 ? 0 : lastNl + 1;
  const lineEnd = markdown.indexOf('\n', at);
  const lineText = markdown.slice(lineStart, lineEnd < 0 ? markdown.length : lineEnd);
  const col = at - lineStart;
  const start = Math.max(0, col - 24);
  const end = Math.min(lineText.length, col + matchLen + 36);
  return (start > 0 ? '…' : '') + lineText.slice(start, end) + (end < lineText.length ? '…' : '');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Build a RegExp for search/replace; returns `{ regex }` or `{ error }` on invalid user regex. */
export function buildSearchRegex(
  query: string,
  options: SearchOptions = {}
): { regex: RegExp | null; error?: string } {
  if (!query) return { regex: null };
  const flags = options.caseSensitive ? 'gu' : 'giu';
  let pattern = options.regex ? query : escapeRegExp(query);
  if (options.wholeWord) {
    // Unicode-aware word boundary that works nicely with both Latin words and CJK punctuation
    pattern = `(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`;
  }
  try {
    return { regex: new RegExp(pattern, flags) };
  } catch (err) {
    return {
      regex: null,
      error: err instanceof Error ? err.message : tr('正则表达式语法错误', 'Invalid regular expression')
    };
  }
}

/** Document-wide search supporting case-sensitivity, whole-word, and regex modes. */
export function findInMarkdown(
  markdown: string,
  query: string,
  limit = 200,
  caseSensitiveOrOpts: boolean | SearchOptions = false
): SearchHit[] {
  if (!query) return [];
  const opts: SearchOptions =
    typeof caseSensitiveOrOpts === 'boolean'
      ? { caseSensitive: caseSensitiveOrOpts }
      : caseSensitiveOrOpts;

  const { regex } = buildSearchRegex(query, opts);
  if (!regex) return [];

  const source = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const hits: SearchHit[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    const text = match[0] ?? '';
    const at = match.index;
    const { line, col } = lineColAt(source, at);
    hits.push({
      line,
      col,
      preview: previewAt(source, at, Math.max(1, text.length)),
      index: hits.length,
      from: at,
      to: at + text.length,
      matchedText: text
    });
    if (hits.length >= limit) break;
    // Prevent infinite loops on zero-length regex matches (e.g. `^` or `(?=a)`)
    if (text.length === 0) {
      regex.lastIndex = at + 1;
    }
  }
  return hits;
}

export function computeReplacement(
  matchedText: string,
  query: string,
  replacement: string,
  options: SearchOptions = {}
): string {
  if (!options.regex) {
    return replacement;
  }
  const { regex } = buildSearchRegex(query, options);
  if (!regex) return replacement;
  // Support $1, $2, $&, etc. on single regex match
  const single = new RegExp(regex.source, options.caseSensitive ? 'u' : 'iu');
  return matchedText.replace(single, replacement);
}

export function replaceAllInMarkdown(
  markdown: string,
  query: string,
  replacement: string,
  caseSensitiveOrOpts: boolean | SearchOptions = false
): { next: string; count: number } {
  if (!query) return { next: markdown, count: 0 };
  const opts: SearchOptions =
    typeof caseSensitiveOrOpts === 'boolean'
      ? { caseSensitive: caseSensitiveOrOpts }
      : caseSensitiveOrOpts;
  const source = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const hits = findInMarkdown(source, query, 100000, opts);
  if (!hits.length) return { next: source, count: 0 };

  let next = source;
  for (let i = hits.length - 1; i >= 0; i -= 1) {
    const hit = hits[i];
    if (!hit) continue;
    const rep = computeReplacement(hit.matchedText, query, replacement, opts);
    next = next.slice(0, hit.from) + rep + next.slice(hit.to);
  }
  return { next, count: hits.length };
}

export function replaceHitInMarkdown(
  markdown: string,
  hit: SearchHit,
  replacement: string,
  query?: string,
  options?: SearchOptions
): string {
  const source = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (hit.from < 0 || hit.to > source.length || hit.from > hit.to) {
    return source;
  }
  const actual =
    query && options?.regex
      ? computeReplacement(source.slice(hit.from, hit.to), query, replacement, options)
      : replacement;
  return source.slice(0, hit.from) + actual + source.slice(hit.to);
}

/** Minimal line-based diff for history preview. */
export function simpleLineDiff(
  before: string,
  after: string
): Array<{ type: 'same' | 'add' | 'del'; text: string }> {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  const out: Array<{ type: 'same' | 'add' | 'del'; text: string }> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i] ?? '' });
      i += 1;
      j += 1;
    } else if (j + 1 < b.length && a[i] === b[j + 1]) {
      out.push({ type: 'add', text: b[j] ?? '' });
      j += 1;
    } else if (i + 1 < a.length && a[i + 1] === b[j]) {
      out.push({ type: 'del', text: a[i] ?? '' });
      i += 1;
    } else {
      out.push({ type: 'del', text: a[i] ?? '' });
      out.push({ type: 'add', text: b[j] ?? '' });
      i += 1;
      j += 1;
    }
    if (out.length > 400) {
      out.push({ type: 'same', text: '…' });
      break;
    }
  }
  while (i < a.length && out.length < 420) {
    out.push({ type: 'del', text: a[i] ?? '' });
    i += 1;
  }
  while (j < b.length && out.length < 420) {
    out.push({ type: 'add', text: b[j] ?? '' });
    j += 1;
  }
  return out;
}

export function groupSnapshotsByDay<T extends { createdAt: string }>(
  items: T[]
): Array<{ label: string; items: T[] }> {
  const groups = new Map<string, T[]>();
  const now = new Date();
  const today = dayKey(now);
  const yest = dayKey(new Date(now.getTime() - 86400000));
  for (const item of items) {
    const key = dayKey(new Date(item.createdAt));
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  const ordered = [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  return ordered.map(([key, list]) => ({
    label: key === today ? tr('今天', 'Today') : key === yest ? tr('昨天', 'Yesterday') : key,
    items: list
  }));
}

function dayKey(d: Date): string {
  if (Number.isNaN(d.getTime())) return tr('未知', 'Unknown');
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
