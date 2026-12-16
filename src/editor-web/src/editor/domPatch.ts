/**
 * Lightweight block-level DOM reconciler for Split preview.
 * Preserves unchanged DOM blocks — especially rendered Mermaid SVGs, hydrated KaTeX math blocks,
 * Frontmatter open/closed state, and hydrated local images — eliminating flicker and full-page
 * DOM tear-downs on every keystroke.
 */

function syncSourceLineAttr(target: Element, incoming: Element): void {
  const nextLine = incoming.getAttribute('data-source-line');
  const prevLine = target.getAttribute('data-source-line');
  if (nextLine === prevLine) return;
  if (nextLine === null) {
    target.removeAttribute('data-source-line');
  } else {
    target.setAttribute('data-source-line', nextLine);
  }
}

function blockSignature(el: Element): string {
  if (el.classList.contains('md-mermaid')) {
    const src =
      el.querySelector('.md-mermaid-src')?.textContent ?? el.getAttribute('data-mermaid-src') ?? '';
    return `mermaid:${src}`;
  }
  if (el.classList.contains('md-math-block')) {
    return `math:${el.getAttribute('data-math') ?? ''}`;
  }
  if (el.classList.contains('md-frontmatter')) {
    return `fm:${el.querySelector('.fm-grid')?.innerHTML ?? ''}`;
  }
  if (el.tagName === 'PRE' && el.classList.contains('code-block')) {
    const lang = el.getAttribute('data-lang') ?? '';
    const code = el.querySelector('code')?.textContent ?? '';
    return `code:${lang}:${code}`;
  }
  return `${el.tagName}:${el.className}:${el.innerHTML}`;
}

export function patchPreviewBlocks(container: HTMLElement, nextHtml: string): void {
  const tpl = document.createElement('template');
  tpl.innerHTML = nextHtml;
  const nextNodes = Array.from(tpl.content.children);
  const oldNodes = Array.from(container.children);

  if (oldNodes.length === 0) {
    container.appendChild(tpl.content);
    return;
  }

  const oldSigs = oldNodes.map(blockSignature);
  const nextSigs = nextNodes.map(blockSignature);

  // 1. Reuse matching prefix in place
  let start = 0;
  while (start < oldNodes.length && start < nextNodes.length && oldSigs[start] === nextSigs[start]) {
    syncSourceLineAttr(oldNodes[start]!, nextNodes[start]!);
    start += 1;
  }

  // 2. Reuse matching suffix in place
  let oldEnd = oldNodes.length - 1;
  let nextEnd = nextNodes.length - 1;
  while (oldEnd >= start && nextEnd >= start && oldSigs[oldEnd] === nextSigs[nextEnd]) {
    syncSourceLineAttr(oldNodes[oldEnd]!, nextNodes[nextEnd]!);
    oldEnd -= 1;
    nextEnd -= 1;
  }

  // Fast path: nothing changed in the middle
  if (start > oldEnd && start > nextEnd) {
    return;
  }

  // 3. Reconcile middle window with signature-keyed reuse pool
  const pool = new Map<string, Element[]>();
  for (let i = start; i <= oldEnd; i += 1) {
    const sig = oldSigs[i]!;
    const bucket = pool.get(sig);
    if (bucket) bucket.push(oldNodes[i]!);
    else pool.set(sig, [oldNodes[i]!]);
  }

  const suffixAnchor: ChildNode | null = oldNodes[oldEnd + 1] ?? null;

  for (let j = start; j <= nextEnd; j += 1) {
    const incoming = nextNodes[j]!;
    const sig = nextSigs[j]!;
    const bucket = pool.get(sig);
    const reused = bucket && bucket.length > 0 ? bucket.shift()! : null;
    if (reused) {
      syncSourceLineAttr(reused, incoming);
      container.insertBefore(reused, suffixAnchor);
    } else {
      container.insertBefore(incoming, suffixAnchor);
    }
  }

  // 4. Remove leftover un-reused old blocks
  for (const leftover of pool.values()) {
    for (const node of leftover) {
      node.remove();
    }
  }
}
