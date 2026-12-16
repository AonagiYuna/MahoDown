import { isZh, tr } from '../i18n';
import { escapeHtml, fileName, hatSvg } from '../state';

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

let activeResolver: ((choice: UnsavedChoice) => void) | null = null;

/**
 * Show a non-destructive modal dialog asking whether to save pending edits.
 * Never re-renders the editor DOM underneath.
 */
export function askUnsavedChanges(actionLabel?: string): Promise<UnsavedChoice> {
  if (activeResolver) {
    return Promise.resolve('cancel');
  }
  const label = actionLabel ?? tr('继续', 'continuing');
  const msgHtml = isZh()
    ? `文档「<strong>${escapeHtml(fileName())}</strong>」包含尚未保存的内容。要在${escapeHtml(label)}前保存吗？`
    : `Document "<strong>${escapeHtml(fileName())}</strong>" has unsaved changes. Save before ${escapeHtml(label)}?`;
  return new Promise<UnsavedChoice>((resolve) => {
    activeResolver = resolve;
    const host = document.querySelector<HTMLElement>('[data-confirm-slot]') ?? document.body;
    const wrap = document.createElement('div');
    wrap.className = 'update-overlay confirm-overlay';
    wrap.dataset.confirmDialog = '1';
    wrap.innerHTML = `
      <div class="update-card confirm-card" role="alertdialog" aria-modal="true" aria-label="${tr('未保存的更改', 'Unsaved Changes')}">
        <div class="update-top">
          <div class="brand-mark">${hatSvg(11)}</div>
          <div class="update-title">${tr('有未保存的更改', 'Unsaved Changes')}</div>
        </div>
        <p class="update-msg">${msgHtml}</p>
        <div class="update-actions">
          <button type="button" class="btn-secondary" data-confirm="cancel">${tr('取消', 'Cancel')}</button>
          <button type="button" class="btn-secondary confirm-danger" data-confirm="discard">${tr('不保存', "Don't Save")}</button>
          <button type="button" class="btn-primary" data-confirm="save">${tr('保存', 'Save')}</button>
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
