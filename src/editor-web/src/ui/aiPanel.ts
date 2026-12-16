import { sendBridgeRequest } from '../bridge';
import { normalizeMarkdown } from '../editor/markdown';
import { isZh, tr } from '../i18n';
import { escapeHtml, isLocalAiEndpoint, state } from '../state';

export type AiPanelDeps = {
  getCurrentMarkdown: () => string;
  getSelectionSnapshot: () => { text: string; from?: number; to?: number };
  applyContentReplace: (nextMarkdown: string) => Promise<void>;
  persistSettings: () => Promise<void>;
  openAiSettings: () => void;
  showToast: (msg: string, ms?: number) => void;
};

let depsRef: AiPanelDeps | null = null;
let streamListenerBound = false;
let activeStreamRequestId = '';

export function initAiPanel(deps: AiPanelDeps): void {
  depsRef = deps;
  void bindStreamListener();
}

async function bindStreamListener(): Promise<void> {
  if (streamListenerBound) return;
  streamListenerBound = true;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen<{
      requestId?: string;
      preview?: string;
      receivingDoc?: boolean;
      done?: boolean;
    }>('ai:stream', (event) => {
      const p = event.payload;
      if (!p || !activeStreamRequestId || p.requestId !== activeStreamRequestId) {
        return;
      }
      state.aiStreamText = p.preview ?? '';
      state.aiStreamReceivingDoc = Boolean(p.receivingDoc);
      updateStreamingBubbleInPlace();
    });
  } catch {
    // browser preview / non-Tauri environment
  }
}

export function resetAiSession(): void {
  state.aiChat = [];
  state.aiPendingDoc = null;
  state.aiStreamText = '';
  state.aiStreamReceivingDoc = false;
  activeStreamRequestId = '';
  renderAiPanelSlot();
}

function currentChatModel(): string {
  return (state.aiChatModel || state.aiModel || 'deepseek-chat').trim();
}

/** Minimal line-level LCS diff for the change-review pane (capped for huge docs). */
export function computeLineDiff(
  oldText: string,
  newText: string
): { type: 'same' | 'add' | 'del'; text: string }[] {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');
  const n = a.length;
  const m = b.length;

  // Guard O(n*m) memory/time for very large documents (>1200 lines)
  if (n * m > 1_200_000) {
    const out: { type: 'same' | 'add' | 'del'; text: string }[] = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        out.push({ type: 'same', text: a[i]! });
        i += 1;
        j += 1;
      } else {
        out.push({ type: 'del', text: a[i]! });
        out.push({ type: 'add', text: b[j]! });
        i += 1;
        j += 1;
      }
    }
    while (i < n) out.push({ type: 'del', text: a[i++]! });
    while (j < m) out.push({ type: 'add', text: b[j++]! });
    return out;
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const rows: { type: 'same' | 'add' | 'del'; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: 'same', text: a[i]! });
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      rows.push({ type: 'del', text: a[i]! });
      i += 1;
    } else {
      rows.push({ type: 'add', text: b[j]! });
      j += 1;
    }
  }
  while (i < n) rows.push({ type: 'del', text: a[i++]! });
  while (j < m) rows.push({ type: 'add', text: b[j++]! });
  return rows;
}

function diffRowHtml(r: { type: string; text: string }): string {
  const sign = r.type === 'add' ? '+' : r.type === 'del' ? '−' : ' ';
  return `<div class="ai-diff-row ${r.type}"><span class="ai-diff-sign">${sign}</span><span class="ai-diff-text">${escapeHtml(r.text) || '&nbsp;'}</span></div>`;
}

export function renderDiffHtml(oldText: string, newText: string): string {
  const rows = computeLineDiff(oldText, newText);
  const adds = rows.filter((r) => r.type === 'add').length;
  const dels = rows.filter((r) => r.type === 'del').length;
  const parts: string[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i]!.type === 'same') {
      let j = i;
      while (j < rows.length && rows[j]!.type === 'same') j += 1;
      const run = rows.slice(i, j);
      if (run.length > 4) {
        parts.push(diffRowHtml(run[0]!));
        parts.push(
          `<div class="ai-diff-fold">⋯ ${isZh() ? `${run.length - 2} 行未改动` : `${run.length - 2} unchanged lines`} ⋯</div>`
        );
        parts.push(diffRowHtml(run[run.length - 1]!));
      } else {
        run.forEach((r) => parts.push(diffRowHtml(r)));
      }
      i = j;
    } else {
      parts.push(diffRowHtml(rows[i]!));
      i += 1;
    }
  }
  const head = isZh()
    ? `改动 <b class="add">+${adds}</b> <b class="del">−${dels}</b> 行`
    : `Diff <b class="add">+${adds}</b> <b class="del">−${dels}</b> lines`;
  return `<div class="ai-diff-head">${head}</div><div class="ai-diff-body">${parts.join('')}</div>`;
}

function scrollAiToBottom(): void {
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>('[data-ai-scroll]');
    if (el) el.scrollTop = el.scrollHeight;
  }, 16);
}

function updateStreamingBubbleInPlace(): void {
  const bubble = document.querySelector<HTMLElement>('[data-ai-streaming]');
  if (!bubble) return;
  const text = state.aiStreamText.trim();
  const suffix = state.aiStreamReceivingDoc
    ? `\n\n✦ ${tr('正在生成文档修改内容…', 'Generating document edits…')}`
    : '';
  bubble.innerHTML = escapeHtml((text || tr('AI 思考中…', 'Thinking…')) + suffix).replace(/\n/g, '<br>');
  bubble.classList.toggle('ai-typing', !text);
  const scroller = document.querySelector<HTMLElement>('[data-ai-scroll]');
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
}

function syncAiToggleButton(): void {
  document.querySelector('[data-action="toggle-ai"]')?.classList.toggle('on', state.aiPanelOpen);
}

export function renderAiPanelSlot(): void {
  const slot = document.querySelector<HTMLElement>('[data-ai-slot]');
  syncAiToggleButton();
  if (!slot) return;

  if (!state.aiPanelOpen) {
    slot.replaceChildren();
    slot.hidden = true;
    return;
  }

  slot.hidden = false;
  const currentDoc = depsRef?.getCurrentMarkdown() ?? state.markdown;
  const msgs = state.aiChat
    .map(
      (msg) =>
        `<div class="ai-msg ${msg.role}">${escapeHtml(msg.content).replace(/\n/g, '<br>')}</div>`
    )
    .join('');

  const busy = state.aiChatBusy
    ? `<div class="ai-msg assistant ${state.aiStreamText ? '' : 'ai-typing'}" data-ai-streaming>${escapeHtml(
        state.aiStreamText || tr('AI 思考中…', 'Thinking…')
      ).replace(/\n/g, '<br>')}</div>`
    : '';

  const pending =
    state.aiPendingDoc != null
      ? `<div class="ai-review">
           <div class="ai-review-label">${tr('文档改动预览（未写入，需手动接受）', 'Proposed Document Edits (not applied yet)')}</div>
           ${renderDiffHtml(currentDoc, state.aiPendingDoc)}
           <div class="ai-review-actions">
             <button type="button" class="btn-primary" data-ai-accept>✦ ${tr('接受改动', 'Accept Changes')}</button>
             <button type="button" class="btn-secondary" data-ai-reject>${tr('放弃', 'Discard')}</button>
           </div>
         </div>`
      : '';

  const empty =
    state.aiChat.length === 0 && !state.aiChatBusy
      ? `<div class="ai-empty">${
          isZh()
            ? '和 AI 聊聊这篇文档，让它帮你改：<br>· “把第二段润色一下”<br>· “给全文加个结尾总结”<br>· “标题换个更抓人的”<br><br>它<strong>不会直接改文档</strong>：改动用<span class="add">绿</span>/<span class="del">红</span>标出，你点「接受」后才写入。'
            : 'Chat with AI about this document:<br>· "Polish the second paragraph"<br>· "Add a brief conclusion at the end"<br>· "Suggest a sharper title"<br><br>AI <strong>never modifies your document silently</strong>: edits appear as a <span class="add">green</span>/<span class="del">red</span> diff until you click Accept.'
        }</div>`
      : '';

  const modelVal = escapeHtml(currentChatModel());
  const presetModels = [
    'deepseek-chat',
    'deepseek-reasoner',
    'gpt-4o-mini',
    'gpt-4o',
    'moonshot-v1-8k',
    'qwen2.5',
    state.aiModel
  ].filter((v, i, a) => v && a.indexOf(v) === i);

  slot.innerHTML = `
  <aside class="ai-panel" aria-label="${tr('AI 助手', 'AI Assistant')}">
    <div class="ai-panel-head">
      <span class="ai-panel-title">✦ ${tr('AI 助手', 'AI Assistant')}</span>
      <input class="ai-model-combo" data-ai-model-input list="ai-model-list" value="${modelVal}" placeholder="${tr('模型名', 'Model')}" title="${tr('本会话模型（可选择或直接输入）', 'Session model (pick or type any model name)')}" spellcheck="false" />
      <datalist id="ai-model-list">
        ${presetModels.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('')}
      </datalist>
      <button type="button" class="ai-panel-clear" data-ai-clear title="${tr('清空对话', 'Clear chat')}" ${state.aiChat.length || state.aiPendingDoc ? '' : 'disabled'}>${tr('清空', 'Clear')}</button>
      <button type="button" class="ai-panel-close" data-ai-close title="${tr('关闭', 'Close')}">×</button>
    </div>
    <div class="ai-panel-body" data-ai-scroll>
      ${empty}${msgs}${busy}${pending}
    </div>
    <div class="ai-panel-input">
      <textarea data-ai-input rows="2" placeholder="${tr('让 AI 帮你改文档 · Enter 发送 / Shift+Enter 换行', 'Ask AI to edit or discuss · Enter to send / Shift+Enter for newline')}">${escapeHtml(state.aiChatInput)}</textarea>
      <button type="button" class="btn-primary ai-send" data-ai-send ${state.aiChatBusy ? 'disabled' : ''}>${tr('发送', 'Send')}</button>
    </div>
  </aside>`;

  bindAiPanelEvents(slot);
}

function bindAiPanelEvents(slot: HTMLElement): void {
  const input = slot.querySelector<HTMLTextAreaElement>('[data-ai-input]');
  if (input) {
    input.addEventListener('input', () => {
      state.aiChatInput = input.value;
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        state.aiChatInput = input.value;
        void sendAiChat();
      }
    });
  }
  slot.querySelector('[data-ai-send]')?.addEventListener('click', () => void sendAiChat());
  slot.querySelector('[data-ai-close]')?.addEventListener('click', () => {
    state.aiPanelOpen = false;
    renderAiPanelSlot();
  });
  slot.querySelector('[data-ai-clear]')?.addEventListener('click', () => {
    if (state.aiChatBusy) return;
    resetAiSession();
  });
  slot.querySelector('[data-ai-accept]')?.addEventListener('click', () => void acceptAiEdit());
  slot.querySelector('[data-ai-reject]')?.addEventListener('click', () => {
    state.aiPendingDoc = null;
    renderAiPanelSlot();
    scrollAiToBottom();
  });
  const modelInput = slot.querySelector<HTMLInputElement>('[data-ai-model-input]');
  modelInput?.addEventListener('change', () => {
    const v = modelInput.value.trim();
    if (v) state.aiChatModel = v;
  });
}

export function openAiPanel(): void {
  if (state.view !== 'editor') {
    depsRef?.showToast(tr('请先打开文档', 'Please open a document first'));
    return;
  }
  state.aiPanelOpen = true;
  if (!state.aiChatModel) state.aiChatModel = state.aiModel;
  renderAiPanelSlot();
  window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-ai-input]')?.focus(), 20);
}

export function toggleAiPanel(): void {
  if (state.aiPanelOpen) {
    state.aiPanelOpen = false;
    renderAiPanelSlot();
  } else {
    openAiPanel();
  }
}

function hasUsableAiCredentials(): boolean {
  return Boolean(state.hasAiKey || state.aiApiKey || isLocalAiEndpoint(state.aiBaseUrl));
}

export async function sendAiChat(): Promise<void> {
  if (!depsRef) return;
  const text = state.aiChatInput.trim();
  if (!text || state.aiChatBusy) return;

  if (!hasUsableAiCredentials()) {
    depsRef.openAiSettings();
    depsRef.showToast(
      tr(
        '请先在设置 → AI 配置 API Key（Ollama 本地服务无需 Key）',
        'Please configure your API Key in Settings → AI (Ollama requires no key)'
      )
    );
    return;
  }

  state.aiChat.push({ role: 'user', content: text });
  state.aiChatInput = '';
  state.aiChatBusy = true;
  state.aiStreamText = '';
  state.aiStreamReceivingDoc = false;
  const reqId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  activeStreamRequestId = reqId;
  renderAiPanelSlot();
  scrollAiToBottom();

  try {
    if (state.aiApiKey && state.aiApiKey !== '********') {
      await depsRef.persistSettings();
    }
    const payload = {
      requestId: reqId,
      messages: state.aiChat.map((m) => ({ role: m.role, content: m.content })),
      document: depsRef.getCurrentMarkdown(),
      model: currentChatModel()
    };
    const res = await sendBridgeRequest<{
      reply: string;
      document: string | null;
      truncated?: boolean;
    }>('ai:chatStream', payload);

    const reply = (res.reply ?? '').trim() || tr('（已处理）', '(Done)');
    state.aiChat.push({ role: 'assistant', content: reply });
    const doc = res.document;
    if (doc != null && !res.truncated) {
      if (normalizeMarkdown(doc) !== normalizeMarkdown(depsRef.getCurrentMarkdown())) {
        state.aiPendingDoc = normalizeMarkdown(doc);
      }
    }
  } catch (error) {
    state.aiChat.push({
      role: 'assistant',
      content: '⚠ ' + (error instanceof Error ? error.message : tr('AI 请求失败', 'AI request failed'))
    });
  } finally {
    activeStreamRequestId = '';
    state.aiChatBusy = false;
    state.aiStreamText = '';
    state.aiStreamReceivingDoc = false;
    renderAiPanelSlot();
    scrollAiToBottom();
    document.querySelector<HTMLTextAreaElement>('[data-ai-input]')?.focus();
  }
}

export async function runAiAction(action: 'polish' | 'continue' | 'translate'): Promise<void> {
  if (!depsRef) return;
  if (state.view !== 'editor') {
    depsRef.showToast(tr('请先打开文档', 'Please open a document first'));
    return;
  }
  if (state.aiBusy || state.aiChatBusy) {
    return;
  }
  if (!hasUsableAiCredentials()) {
    depsRef.openAiSettings();
    depsRef.showToast(
      tr(
        '请先配置 AI API Key（DeepSeek 等，Ollama 无需 Key）',
        'Please configure an AI API Key in Settings → AI (Ollama requires no key)'
      )
    );
    return;
  }

  // Snapshot selection & offsets BEFORE opening/updating panel
  const selSnap = depsRef.getSelectionSnapshot();
  const selected = selSnap.text.trim();
  const fullAtStart = depsRef.getCurrentMarkdown();

  if ((action === 'polish' || action === 'translate') && !selected) {
    depsRef.showToast(
      action === 'polish'
        ? tr('请先选中要润色的文字', 'Please select text to polish first')
        : tr('请先选中要翻译的文字', 'Please select text to translate first')
    );
    return;
  }

  const context =
    action === 'continue'
      ? selected || fullAtStart.slice(Math.max(0, fullAtStart.length - 2500))
      : fullAtStart.slice(Math.max(0, fullAtStart.length - 800));

  const labels = {
    polish: tr('润色', 'polishing'),
    continue: tr('续写', 'continuation'),
    translate: tr('翻译', 'translation')
  } as const;
  const userPrompt =
    action === 'continue'
      ? tr('请续写下一段', 'Please continue the next paragraph')
      : action === 'polish'
        ? `${tr('请润色选中内容：', 'Please polish the selection:')}\n${selected.slice(0, 200)}${selected.length > 200 ? '…' : ''}`
        : `${tr('请翻译选中内容：', 'Please translate the selection:')}\n${selected.slice(0, 200)}${selected.length > 200 ? '…' : ''}`;

  state.aiPanelOpen = true;
  if (!state.aiChatModel) state.aiChatModel = state.aiModel;
  state.aiChat.push({ role: 'user', content: userPrompt });
  state.aiChatBusy = true;
  state.aiBusy = true;
  state.aiStreamText = '';
  renderAiPanelSlot();
  scrollAiToBottom();

  try {
    if (state.aiApiKey && state.aiApiKey !== '********') {
      await depsRef.persistSettings();
    }
    const result = await sendBridgeRequest<{ content: string }>('ai:complete', {
      action,
      text: selected,
      context
    });
    const content = (result.content ?? '').trim();
    if (!content) {
      state.aiChat.push({ role: 'assistant', content: tr('AI 未返回内容', 'AI returned no content') });
      return;
    }

    const currentFull = depsRef.getCurrentMarkdown();
    let nextDoc: string | null = null;

    if (action === 'continue') {
      nextDoc = normalizeMarkdown(
        currentFull.endsWith('\n') ? `${currentFull}${content}\n` : `${currentFull}\n\n${content}\n`
      );
    } else if (
      typeof selSnap.from === 'number' &&
      typeof selSnap.to === 'number' &&
      selSnap.to > selSnap.from &&
      currentFull.slice(selSnap.from, selSnap.to) === selSnap.text
    ) {
      // Exact CodeMirror offset match — replaces the exact selection, not the first occurrence!
      nextDoc = normalizeMarkdown(
        currentFull.slice(0, selSnap.from) + content + currentFull.slice(selSnap.to)
      );
    } else if (selected && currentFull.includes(selected)) {
      nextDoc = normalizeMarkdown(currentFull.replace(selected, content));
    }

    if (nextDoc && normalizeMarkdown(nextDoc) !== normalizeMarkdown(currentFull)) {
      state.aiChat.push({
        role: 'assistant',
        content: isZh()
          ? `已完成${labels[action]}。下方用绿/红标出改动，确认后点「接受改动」。`
          : `Finished ${labels[action]}. Review the green/red diff below and click Accept Changes.`
      });
      state.aiPendingDoc = nextDoc;
    } else if (!nextDoc) {
      // Rich selection contained Markdown formatting that doesn't match raw source literally —
      // show the result directly in chat so the user can copy/apply safely instead of appending blindly.
      state.aiChat.push({
        role: 'assistant',
        content: isZh()
          ? `已完成${labels[action]}（因富文本选区含格式标记，无法精确定位原文，结果如下，请直接复制使用）：\n\n${content}`
          : `Finished ${labels[action]} (selection contained rich formatting that couldn't be matched verbatim in raw source; copy the result below):\n\n${content}`
      });
    } else {
      state.aiChat.push({ role: 'assistant', content: tr('（与当前文档无差异）', '(No differences from current document)') });
    }
  } catch (error) {
    state.aiChat.push({
      role: 'assistant',
      content: '⚠ ' + (error instanceof Error ? error.message : tr('AI 请求失败', 'AI request failed'))
    });
  } finally {
    state.aiBusy = false;
    state.aiChatBusy = false;
    renderAiPanelSlot();
    scrollAiToBottom();
  }
}

async function acceptAiEdit(): Promise<void> {
  if (!depsRef || state.aiPendingDoc == null) return;
  const doc = state.aiPendingDoc;
  state.aiPendingDoc = null;
  await depsRef.applyContentReplace(doc);
  depsRef.showToast(tr('✦ 已应用 AI 改动', '✦ Applied AI changes'));
  renderAiPanelSlot();
  scrollAiToBottom();
}
