import { describe, expect, it } from 'vitest';
import { patchPreviewBlocks } from './domPatch';
import { renderPreviewHtml } from './markdown';

describe('patchPreviewBlocks', () => {
  it('reuses unchanged blocks and rendered Mermaid SVGs when editing nearby text', () => {
    const container = document.createElement('div');
    const md1 = '# Title\n\nParagraph A\n\n```mermaid\nflowchart LR\n  A-->B\n```\n\nFooter\n';
    patchPreviewBlocks(container, renderPreviewHtml(md1));

    const h1Before = container.querySelector('h1');
    const mermaidBefore = container.querySelector<HTMLElement>('.md-mermaid');
    const footerBefore = container.querySelectorAll('p')[1];
    expect(mermaidBefore).toBeTruthy();
    // Simulate Mermaid already rendered with SVG inside
    mermaidBefore!.innerHTML = '<div class="md-mermaid-canvas"><svg id="kept"></svg></div><pre class="md-mermaid-src">flowchart LR\n  A--&gt;B</pre>';
    mermaidBefore!.dataset.mermaidReady = '1';

    // Edit Paragraph A and add an extra blank line (shifting line numbers below)
    const md2 = '# Title\n\nParagraph A updated\n\n\n```mermaid\nflowchart LR\n  A-->B\n```\n\nFooter\n';
    patchPreviewBlocks(container, renderPreviewHtml(md2));

    expect(container.querySelector('h1')).toBe(h1Before);
    expect(container.querySelector('.md-mermaid')).toBe(mermaidBefore);
    expect(container.querySelector('#kept')).toBeTruthy();
    expect(container.querySelectorAll('p')[0]?.textContent).toBe('Paragraph A updated');
    expect(container.querySelectorAll('p')[1]).toBe(footerBefore);
    // Source line numbers updated in-place on reused nodes
    expect(mermaidBefore!.getAttribute('data-source-line')).toBe('5');
  });

  it('replaces Mermaid block only when its diagram source actually changes', () => {
    const container = document.createElement('div');
    patchPreviewBlocks(container, renderPreviewHtml('```mermaid\nflowchart LR\n  A-->B\n```\n'));
    const first = container.querySelector('.md-mermaid');

    patchPreviewBlocks(container, renderPreviewHtml('```mermaid\nflowchart LR\n  A-->C\n```\n'));
    const second = container.querySelector('.md-mermaid');
    expect(second).not.toBe(first);
    expect(second?.textContent).toContain('A-->C');
  });

  it('preserves Frontmatter open/closed state across edits to body paragraphs', () => {
    const container = document.createElement('div');
    const md1 = '---\ntitle: Demo\n---\n\nHello\n';
    patchPreviewBlocks(container, renderPreviewHtml(md1));
    const details = container.querySelector<HTMLDetailsElement>('.md-frontmatter');
    expect(details).toBeTruthy();
    details!.open = false;

    const md2 = '---\ntitle: Demo\n---\n\nHello World\n';
    patchPreviewBlocks(container, renderPreviewHtml(md2));
    const detailsAfter = container.querySelector<HTMLDetailsElement>('.md-frontmatter');
    expect(detailsAfter).toBe(details);
    expect(detailsAfter?.open).toBe(false);
  });
});
