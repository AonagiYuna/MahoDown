import { describe, expect, it } from 'vitest';
import {
  countWords,
  extractOutline,
  formatCjkSpacing,
  normalizeMarkdown,
  renderPreviewHtml,
  stripMarkdownInline,
  toDisplayMarkdown,
  toStorageMarkdown
} from './markdown';
import { normalizeMermaidSvg } from './mermaid';

describe('normalizeMarkdown', () => {
  it('normalizes line endings and trailing newline', () => {
    expect(normalizeMarkdown('a\r\nb\r')).toBe('a\nb\n');
    expect(normalizeMarkdown('a\n')).toBe('a\n');
  });
});

describe('countWords', () => {
  it('counts cjk and latin', () => {
    expect(countWords('你好 world')).toBe(3);
    expect(countWords('')).toBe(0);
  });
});

describe('extractOutline', () => {
  it('extracts h1-h6 with line numbers and skips code fences', () => {
    const md = '# A\n\n## B\ntext\n### C\n\n```\n# not heading\n```\n\n#### D\n';
    expect(extractOutline(md)).toEqual([
      { level: 1, text: 'A', line: 0 },
      { level: 2, text: 'B', line: 2 },
      { level: 3, text: 'C', line: 4 },
      { level: 4, text: 'D', line: 10 }
    ]);
  });
});

describe('display/storage image urls', () => {
  it('round-trips relative images via virtual host', () => {
    const storage = '![x](img/a.png)\n';
    const display = toDisplayMarkdown(storage);
    expect(display).toContain('https://doc.mahodown.local/img/a.png');
    expect(toStorageMarkdown(display)).toBe(storage);
  });
});

describe('renderPreviewHtml GFM', () => {
  it('renders headings, lists, code, strike with source-line anchors and copy buttons', () => {
    const html = renderPreviewHtml('# T\n\n- a\n\n1. b\n\n```js\nconst x=1\n```\n\n~~old~~\n');
    expect(html).toContain('<h1 data-source-line="0">T</h1>');
    expect(html).toContain('<ul data-source-line="2">');
    expect(html).toContain('<ol data-source-line="4">');
    expect(html).toContain('data-lang="js"');
    expect(html).toContain('data-copy-code');
    expect(html).toContain('class="hljs"');
    expect(html).toContain('<del>old</del>');
  });

  it('renders tables', () => {
    const html = renderPreviewHtml('| A | B |\n| --- | --- |\n| 1 | 2 |\n');
    expect(html).toContain('<table data-source-line="0">');
    expect(html).toContain('<th>A</th>');
    expect(html).toContain('<td>1</td>');
  });

  it('renders task lists and hr', () => {
    const html = renderPreviewHtml('- [x] done\n- [ ] todo\n\n---\n');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('checked');
    expect(html).toContain('<hr data-source-line="3" />');
  });

  it('nests lists and keeps mermaid fences as diagram mounts', () => {
    const html = renderPreviewHtml('- a\n  - b\n\n```mermaid\nflowchart LR\n  x-->y\n```\n');
    expect(html).toContain('<ul data-source-line="0"><li>a<ul><li>b</li></ul></li></ul>');
    expect(html).toContain('class="md-mermaid"');
    expect(html).toContain('flowchart LR');
  });

  it('renders blockquotes that use > without a following space', () => {
    const html = renderPreviewHtml('>hello\n>\n> world\n');
    expect(html).toContain('<blockquote data-source-line="0">');
    expect(html).toContain('hello');
    expect(html).toContain('world');
  });

  it('renders footnotes and definition lists', () => {
    const html = renderPreviewHtml('See note.[^a]\n\nTerm\n: Meaning\n\n[^a]: Extra detail\n');
    expect(html).toContain('class="fn-ref"');
    expect(html).toContain('id="fn-a"');
    expect(html).toContain('Extra detail');
    expect(html).toContain('<dl data-source-line="2">');
    expect(html).toContain('<dt>Term</dt>');
    expect(html).toContain('<dd>Meaning</dd>');
  });

  it('renders safe HTML and strips script', () => {
    const html = renderPreviewHtml('line<br>break\n\n<script>alert(1)</script>\n<details><summary>x</summary>y</details>\n');
    expect(html).toContain('<br');
    expect(html).not.toContain('<script');
    expect(html).toContain('<details>');
    expect(html).toContain('<summary>x</summary>');
  });

  it('protects underscores and asterisks inside inline code and snake_case identifiers', () => {
    const html = renderPreviewHtml('Use `foo_bar_baz` and `a*b*c` with my_var_name and _italic_.\n');
    expect(html).toContain('<code>foo_bar_baz</code>');
    expect(html).toContain('<code>a*b*c</code>');
    expect(html).toContain('my_var_name');
    expect(html).not.toContain('my<em>var</em>name');
    expect(html).toContain('<em>italic</em>');
  });

  it('keeps markdown working on lines starting with inline HTML tags or autolinks', () => {
    const html = renderPreviewHtml('<kbd>Ctrl</kbd> + **S** 保存\n\n<https://example.com> 访问\n');
    expect(html).toContain('<kbd>Ctrl</kbd>');
    expect(html).toContain('<strong>S</strong>');
    expect(html).toContain('<a href="https://example.com">https://example.com</a>');
  });

  it('supports tilde fences, table alignments, and math spans', () => {
    const html = renderPreviewHtml(
      '~~~ts\nconst a = 1\n~~~\n\n| L | C | R |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |\n\nInline $a_1 + b_2 = c$ and:\n\n$$\nE = mc^2\n$$\n'
    );
    expect(html).toContain('data-lang="ts"');
    expect(html).toContain('text-align:center');
    expect(html).toContain('text-align:right');
    expect(html).toContain('class="md-math-inline"');
    expect(html).toContain('class="md-math-block"');
    expect(html).not.toContain('<em>');
  });

  it('marks local images with data-local-src for split preview hydration', () => {
    const html = renderPreviewHtml('![pic](./img/demo.png)\n');
    expect(html).toContain('data-local-src="img/demo.png"');
  });

  it('renders YAML frontmatter card and excludes frontmatter from outline and word count', () => {
    const md = '---\ntitle: 测试文档\ntags: [Markdown, MahoDown]\n# comment\n---\n\n# 正文标题\n\n正文内容\n';
    const html = renderPreviewHtml(md);
    expect(html).toContain('class="md-frontmatter"');
    expect(html).toContain('class="fm-pill">Markdown</span>');
    expect(html).toContain('class="fm-pill">MahoDown</span>');
    expect(extractOutline(md)).toEqual([{ level: 1, text: '正文标题', line: 6 }]);
    expect(countWords(md)).toBe(8);
  });

  it('renders GFM Callouts and extended highlight / sup / sub inline syntax', () => {
    const md =
      '> [!TIP] 写作建议\n> 使用 ==荧光高亮== 配合 H~2~O 和 E = mc^2^。\n\n> [!WARNING]\n> 注意检查外部修改。\n';
    const html = renderPreviewHtml(md);
    expect(html).toContain('class="md-callout md-callout-tip"');
    expect(html).toContain('写作建议');
    expect(html).toContain('<mark>荧光高亮</mark>');
    expect(html).toContain('H<sub>2</sub>O');
    expect(html).toContain('mc<sup>2</sup>');
    expect(html).toContain('class="md-callout md-callout-warning"');
  });
});

describe('outline & typography helpers', () => {
  it('strips inline markdown syntax from outline titles', () => {
    expect(stripMarkdownInline('**核心** [文档](https://a.com) `API`')).toBe('核心 文档 API');
    const items = extractOutline('## **安装** `MahoDown`\n');
    expect(items[0]?.text).toBe('安装 MahoDown');
  });

  it('adds CJK spacing without corrupting code or URLs', () => {
    const src = '使用MahoDown编辑Markdown文档，参考 `foo中文bar` 与 https://example.com/测试123';
    const out = formatCjkSpacing(src);
    expect(out).toBe('使用 MahoDown 编辑 Markdown 文档，参考 `foo中文bar` 与 https://example.com/测试123');
  });

  it('expands Mermaid viewBox with padding and preserves responsive styles', () => {
    const raw = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" style="max-width:200px"><foreignObject width="40" height="20"><p>Hi</p></foreignObject></svg>';
    const norm = normalizeMermaidSvg(raw);
    expect(norm).toContain('viewBox="-16 -16 232 132"');
    expect(norm).toContain('data-maho-mermaid="1"');
    expect(norm).toContain('max-width: 100%');
  });
});
