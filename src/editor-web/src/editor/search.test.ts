import { describe, expect, it } from 'vitest';
import {
  buildSearchRegex,
  findInMarkdown,
  replaceAllInMarkdown,
  replaceHitInMarkdown
} from './search';

describe('findInMarkdown', () => {
  it('finds overlapping-safe case-insensitive hits with offsets', () => {
    const md = '# Hello\n\nhello HELLO\n';
    const hits = findInMarkdown(md, 'hello');
    expect(hits).toHaveLength(3);
    expect(hits[0]).toMatchObject({ line: 0, col: 2, from: 2, to: 7 });
    expect(hits[1]?.line).toBe(2);
    expect(hits[2]?.preview.toLowerCase()).toContain('hello');
  });

  it('respects case sensitivity', () => {
    const md = 'Foo foo FOO';
    expect(findInMarkdown(md, 'foo', 200, false)).toHaveLength(3);
    expect(findInMarkdown(md, 'foo', 200, true)).toHaveLength(1);
  });

  it('supports whole-word matching and regex search with error reporting', () => {
    const md = 'cat scatter cat_1 cat.';
    expect(findInMarkdown(md, 'cat', 200, { wholeWord: true })).toHaveLength(2);
    expect(findInMarkdown(md, '\\bcat\\w*', 200, { regex: true })).toHaveLength(3);
    const bad = buildSearchRegex('[unclosed', { regex: true });
    expect(bad.regex).toBeNull();
    expect(bad.error).toBeTruthy();
  });
});

describe('replaceInMarkdown', () => {
  it('replaces one hit and all hits', () => {
    const md = 'a cat and a cat';
    const hits = findInMarkdown(md, 'cat');
    expect(replaceHitInMarkdown(md, hits[0]!, 'dog')).toBe('a dog and a cat');
    expect(replaceAllInMarkdown(md, 'cat', 'dog')).toEqual({ next: 'a dog and a dog', count: 2 });
  });

  it('replaces case-insensitively', () => {
    expect(replaceAllInMarkdown('Cat CAT cat', 'cat', 'dog', false).next).toBe('dog dog dog');
  });

  it('supports regex capture group replacements ($1)', () => {
    const md = 'item-10 and item-25';
    const opts = { regex: true };
    const hits = findInMarkdown(md, 'item-(\\d+)', 200, opts);
    expect(hits).toHaveLength(2);
    expect(replaceHitInMarkdown(md, hits[0]!, '#$1', 'item-(\\d+)', opts)).toBe('#10 and item-25');
    expect(replaceAllInMarkdown(md, 'item-(\\d+)', '#$1', opts)).toEqual({
      next: '#10 and #25',
      count: 2
    });
  });
});
