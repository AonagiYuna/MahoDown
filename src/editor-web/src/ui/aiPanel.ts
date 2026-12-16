import { sendBridgeRequest } from '../bridge';
import { normalizeMarkdown } from '../editor/markdown';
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
        parts.push(`<div class="ai-diff-fold">⋯ ${run.length - 2} 行未改动 ⋯</div>`);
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
  return `<div class="ai-diff-head">改动 <b class="add">+${adds}</b> <b class="del">−${dels}</b> 行</div><div class="ai-diff-body">${parts.join('')}</div>`;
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
  const suffix = state.aiStreamReceivingDoc ? '\n\n✦ 正在生成文档修改内容…' : '';
  bubble.innerHTML = escapeHtml((text || 'AI 思考中…') + suffix).replace(/\n/g, '<br>');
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
        state.aiStreamText || 'AI 思考中…'
      ).replace(/\n/g, '<br>')}</div>`
    : '';

  const pending =
    state.aiPendingDoc != null
      ? `<div class="ai-review">
           <div class="ai-review-label">文档改动预览（未写入，需手动接受）</div>
           ${renderDiffHtml(currentDoc, state.aiPendingDoc)}
           <div class="ai-review-actions">
             <button type="button" class="btn-primary" data-ai-accept>✦ 接受改动</button>
             <button type="button" class="btn-secondary" data-ai-reject>放弃</button>
           </div>
         </div>`
      : '';

  const empty =
    state.aiChat.length === 0 && !state.aiChatBusy
      ? `<div class="ai-empty">和 AI 聊聊这篇文档，让它帮你改：<br>· “把第二段润色一下”<br>· “给全文加个结尾总结”<br>· “标题换个更抓人的”<br><br>它<strong>不会直接改文档</strong>：改动用<span class="add">绿</span>/<span class="del">红</span>标出，你点「接受」后才写入。</div>`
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
  <aside class="ai-panel" aria-label="AI 助手">
    <div class="ai-panel-head">
      <span class="ai-panel-title">✦ AI 助手</span>
      <input class="ai-model-combo" data-ai-model-input list="ai-model-list" value="${modelVal}" placeholder="模型名" title="本会话模型（可选择或直接输入）" spellcheck="false" />
      <datalist id="ai-model-list">
        ${presetModels.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('')}
      </datalist>
      <button type="button" class="ai-panel-clear" data-ai-clear title="清空对话" ${state.aiChat.length || state.aiPendingDoc ? '' : 'disabled'}>清空</button>
      <button type="button" class="ai-panel-close" data-ai-close title="关闭">×</button>
    </div>
    <div class="ai-panel-body" data-ai-scroll>
      ${empty}${msgs}${busy}${pending}
    </div>
    <div class="ai-panel-input">
      <textarea data-ai-input rows="2" placeholder="让 AI 帮你改文档 · Enter 发送 / Shift+Enter 换行">${escapeHtml(state.aiChatInput)}</textarea>
      <button type="button" class="btn-primary ai-send" data-ai-send ${state.aiChatBusy ? 'disabled' : ''}>发送</button>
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
    depsRef?.showToast('请先打开文档');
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
    depsRef.showToast('请先在设置 → AI 配置 API Key（Ollama 本地服务无需 Key）');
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

    const reply = (res.reply ?? '').trim() || '（已处理）';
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
      content: '⚠ ' + (error instanceof Error ? error.message : 'AI 请求失败')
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
    depsRef.showToast('请先打开文档');
    return;
  }
  if (state.aiBusy || state.aiChatBusy) {
    return;
  }
  if (!hasUsableAiCredentials()) {
    depsRef.openAiSettings();
    depsRef.showToast('请先配置 AI API Key（DeepSeek 等，Ollama 无需 Key）');
    return;
  }

  // Snapshot selection & offsets BEFORE opening/updating panel
  const selSnap = depsRef.getSelectionSnapshot();
  const selected = selSnap.text.trim();
  const fullAtStart = depsRef.getCurrentMarkdown();

  if ((action === 'polish' || action === 'translate') && !selected) {
    depsRef.showToast(action === 'polish' ? '请先选中要润色的文字' : '请先选中要翻译的文字');
    return;
  }

  const context =
    action === 'continue'
      ? selected || fullAtStart.slice(Math.max(0, fullAtStart.length - 2500))
      : fullAtStart.slice(Math.max(0, fullAtStart.length - 800));

  const labels = { polish: '润色', continue: '续写', translate: '翻译' } as const;
  const userPrompt =
    action === 'continue'
      ? '请续写下一段'
      : action === 'polish'
        ? `请润色选中内容：\n${selected.slice(0, 200)}${selected.length > 200 ? '…' : ''}`
        : `请翻译选中内容：\n${selected.slice(0, 200)}${selected.length > 200 ? '…' : ''}`;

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
      state.aiChat.push({ role: 'assistant', content: 'AI 未返回内容' });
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
        content: `已完成${labels[action]}。下方用绿/红标出改动，确认后点「接受改动」。`
      });
      state.aiPendingDoc = nextDoc;
    } else if (!nextDoc) {
      // Rich selection contained Markdown formatting that doesn't match raw source literally —
      // show the result directly in chat so the user can copy/apply safely instead of appending blindly.
      state.aiChat.push({
        role: 'assistant',
        content: `已完成${labels[action]}（因富文本选区含格式标记，无法精确定位原文，结果如下，请直接复制使用）：\n\n${content}`
      });
    } else {
      state.aiChat.push({ role: 'assistant', content: '（与当前文档无差异）' });
    }
  } catch (error) {
    state.aiChat.push({
      role: 'assistant',
      content: '⚠ ' + (error instanceof Error ? error.message : 'AI 请求失败')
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
  depsRef.showToast('✦ 已应用 AI 改动');
  renderAiPanelSlot();
  scrollAiToBottom();
}
