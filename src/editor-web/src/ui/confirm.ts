import { escapeHtml, fileName, hatSvg } from '../state';

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

let activeResolver: ((choice: UnsavedChoice) => void) | null = null;

/**
 * Show a non-destructive modal dialog asking whether to save pending edits.
 * Never re-renders the editor DOM underneath.
 */
export function askUnsavedChanges(actionLabel = '继续'): Promise<UnsavedChoice> {
  if (activeResolver) {
    return Promise.resolve('cancel');
  }
  return new Promise<UnsavedChoice>((resolve) => {
    activeResolver = resolve;
    const host = document.querySelector<HTMLElement>('[data-confirm-slot]') ?? document.body;
    const wrap = document.createElement('div');
    wrap.className = 'update-overlay confirm-overlay';
    wrap.dataset.confirmDialog = '1';
    wrap.innerHTML = `
      <div class="update-card confirm-card" role="alertdialog" aria-modal="true" aria-label="未保存的更改">
        <div class="update-top">
          <div class="brand-mark">${hatSvg(11)}</div>
          <div class="update-title">有未保存的更改</div>
        </div>
        <p class="update-msg">文档「<strong>${escapeHtml(fileName())}</strong>」包含尚未保存的内容。要在${escapeHtml(actionLabel)}前保存吗？</p>
        <div class="update-actions">
          <button type="button" class="btn-secondary" data-confirm="cancel">取消</button>
          <button type="button" class="btn-secondary confirm-danger" data-confirm="discard">不保存</button>
          <button type="button" class="btn-primary" data-confirm="save">保存</button>
        </div>
      </div>`;

    const finish = (choice: UnsavedChoice) => {
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      const fn = activeResolver;
      activeResolver = null;
      fn?.(choice);
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish('cancel');
      } else if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        finish('save');
      }
    };

    wrap.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (target === wrap) {
        finish('cancel');
        return;
      }
      const btn = target.closest<HTMLElement>('[data-confirm]');
      const choice = btn?.dataset.confirm as UnsavedChoice | undefined;
      if (choice) {
        finish(choice);
      }
    });

    document.addEventListener('keydown', onKey, true);
    host.appendChild(wrap);
    wrap.querySelector<HTMLButtonElement>('[data-confirm="save"]')?.focus();
  });
}
