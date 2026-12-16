import { tr } from '../i18n';

type MermaidApi = {
  initialize: (config: Record<string, unknown>) => void;
  render: (id: string, text: string) => Promise<{ svg: string }>;
};

let mermaidApi: MermaidApi | null = null;
let loadPromise: Promise<MermaidApi> | null = null;
let renderQueue: Promise<unknown> = Promise.resolve();
let seq = 0;

/** LRU cache keyed by `${dark ? 'd' : 'l'}\0${src}` to avoid re-rendering unchanged diagrams. */
const svgCache = new Map<string, string>();
const MAX_CACHE = 80;

const MERMAID_FONT =
  '"Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, -apple-system, sans-serif';

function loadMermaid(): Promise<MermaidApi> {
  if (!loadPromise) {
    loadPromise = import('mermaid').then((mod) => {
      const api = (mod.default ?? mod) as MermaidApi;
      mermaidApi = api;
      return api;
    });
  }
  return loadPromise;
}

function buildThemeConfig(dark: boolean): Record<string, unknown> {
  const lightVars = {
    background: 'transparent',
    fontFamily: MERMAID_FONT,
    fontSize: '14px',
    primaryColor: '#f3f1fc',
    primaryTextColor: '#222328',
    primaryBorderColor: '#8e7fe6',
    secondaryColor: '#eef4fc',
    secondaryTextColor: '#222328',
    secondaryBorderColor: '#6b9be2',
    tertiaryColor: '#f7f5f0',
    tertiaryTextColor: '#2b2c30',
    tertiaryBorderColor: '#c9c4ba',
    lineColor: '#767a86',
    textColor: '#25262b',
    mainBkg: '#ffffff',
    nodeBorder: '#8e7fe6',
    nodeTextColor: '#222328',
    clusterBkg: '#f6f4ef',
    clusterBorder: '#cfc9be',
    titleColor: '#1f2023',
    edgeLabelBackground: '#fbfaf8',
    // Sequence diagram
    actorBkg: '#f4f2fc',
    actorBorder: '#8e7fe6',
    actorTextColor: '#1f2023',
    actorLineColor: '#b5b2c2',
    signalColor: '#4c4f5a',
    signalTextColor: '#25262b',
    labelBoxBkgColor: '#f7f5f1',
    labelBoxBorderColor: '#d0ccc4',
    labelTextColor: '#25262b',
    loopTextColor: '#4c4f5a',
    noteBkgColor: '#fff9e6',
    noteBorderColor: '#e2c978',
    noteTextColor: '#4a3d16',
    activationBkgColor: '#ebe7fb',
    activationBorderColor: '#8e7fe6',
    // Class / State / ER
    classText: '#222328',
    labelColor: '#222328',
    attributeBackgroundColorOdd: '#fbfaf8',
    attributeBackgroundColorEven: '#f3f1ec',
    // Gantt
    sectionBkgColor: '#f4f2fc',
    altSectionBkgColor: '#fbfaf8',
    sectionBkgColor2: '#eef4fc',
    taskBkgColor: '#7b8fe4',
    taskBorderColor: '#5c72cf',
    taskTextColor: '#ffffff',
    taskTextOutsideColor: '#25262b',
    activeTaskBkgColor: '#9d8cf0',
    activeTaskBorderColor: '#7866d6',
    doneTaskBkgColor: '#c9d6e8',
    doneTaskBorderColor: '#9eb2cc',
    critBkgColor: '#d96b6b',
    critBorderColor: '#b94e4e',
    todayLineColor: '#8c7ee8',
    gridColor: '#e2dfd8',
    // Pie / Git / Mindmap palette
    pie1: '#7d8fe6',
    pie2: '#9d8cf0',
    pie3: '#5ba8a0',
    pie4: '#e2a65b',
    pie5: '#d67888',
    pie6: '#6da5d9',
    pie7: '#a4b96c',
    pieStrokeColor: '#fbfaf8',
    pieStrokeWidth: '1.5px',
    pieOuterStrokeWidth: '1px',
    pieOuterStrokeColor: '#d8d4cc',
    pieSectionTextColor: '#ffffff',
    pieLegendTextColor: '#3a3a37',
    pieTitleTextColor: '#1f2023'
  };

  const darkVars = {
    background: 'transparent',
    fontFamily: MERMAID_FONT,
    fontSize: '14px',
    primaryColor: '#252438',
    primaryTextColor: '#ececf0',
    primaryBorderColor: '#9d8cf0',
    secondaryColor: '#1f293b',
    secondaryTextColor: '#ececf0',
    secondaryBorderColor: '#6999e6',
    tertiaryColor: '#22242c',
    tertiaryTextColor: '#dcdee6',
    tertiaryBorderColor: '#4c5060',
    lineColor: '#8d92a3',
    textColor: '#e4e6ec',
    mainBkg: '#1e2028',
    nodeBorder: '#9d8cf0',
    nodeTextColor: '#ececf0',
    clusterBkg: '#1a1c23',
    clusterBorder: '#3e4252',
    titleColor: '#ececf0',
    edgeLabelBackground: '#181a20',
    // Sequence diagram
    actorBkg: '#252438',
    actorBorder: '#9d8cf0',
    actorTextColor: '#ececf0',
    actorLineColor: '#505468',
    signalColor: '#b5bac9',
    signalTextColor: '#e4e6ec',
    labelBoxBkgColor: '#1f212a',
    labelBoxBorderColor: '#434758',
    labelTextColor: '#e4e6ec',
    loopTextColor: '#c3c7d6',
    noteBkgColor: '#312c1d',
    noteBorderColor: '#877236',
    noteTextColor: '#f2e4b8',
    activationBkgColor: '#2e2b47',
    activationBorderColor: '#9d8cf0',
    // Class / State / ER
    classText: '#ececf0',
    labelColor: '#ececf0',
    attributeBackgroundColorOdd: '#1e2028',
    attributeBackgroundColorEven: '#252832',
    // Gantt
    sectionBkgColor: '#222134',
    altSectionBkgColor: '#1a1c22',
    sectionBkgColor2: '#1e2534',
    taskBkgColor: '#6d7fd6',
    taskBorderColor: '#8b9beb',
    taskTextColor: '#ffffff',
    taskTextOutsideColor: '#e4e6ec',
    activeTaskBkgColor: '#9d8cf0',
    activeTaskBorderColor: '#beb2f7',
    doneTaskBkgColor: '#3a4256',
    doneTaskBorderColor: '#56617d',
    critBkgColor: '#c95c5c',
    critBorderColor: '#e38181',
    todayLineColor: '#b4a8f5',
    gridColor: '#2f323d',
    // Pie
    pie1: '#7d8fe6',
    pie2: '#a493f5',
    pie3: '#5ab3a8',
    pie4: '#e0aa65',
    pie5: '#dc7f8f',
    pie6: '#6fa8de',
    pie7: '#a4bc6e',
    pieStrokeColor: '#18191e',
    pieStrokeWidth: '1.5px',
    pieOuterStrokeWidth: '1px',
    pieOuterStrokeColor: '#3a3e4d',
    pieSectionTextColor: '#ffffff',
    pieLegendTextColor: '#c9cad0',
    pieTitleTextColor: '#ececf0'
  };

  const border = dark ? '#9d8cf0' : '#8e7fe6';
  const textCol = dark ? '#ececf0' : '#222328';
  const mutedCol = dark ? '#a3a6ae' : '#666870';

  const themeCSS = `
    .node rect, .node circle, .node ellipse, .node polygon, .node path {
      stroke-width: 1.35px;
    }
    .node rect {
      rx: 8px;
      ry: 8px;
    }
    .cluster rect {
      rx: 10px;
      ry: 10px;
      stroke-width: 1.2px;
      stroke-dasharray: 4 3;
    }
    .edgePath .path, .flowchart-link {
      stroke-width: 1.5px;
    }
    .edgeLabel {
      font-size: 12.5px;
      color: ${mutedCol};
    }
    .label, .nodeLabel, .cluster-label {
      font-family: ${MERMAID_FONT};
      color: ${textCol};
      line-height: 1.4;
    }
    .label p, .nodeLabel p, foreignObject p, foreignObject div, foreignObject span {
      margin: 0 !important;
      padding: 0 !important;
      line-height: 1.4 !important;
    }
    .actor {
      rx: 6px;
      ry: 6px;
      stroke-width: 1.3px;
    }
    .note {
      rx: 6px;
      ry: 6px;
    }
    .statediagram-state rect {
      rx: 8px;
      ry: 8px;
      stroke: ${border};
    }
  `;

  return {
    startOnLoad: false,
    theme: 'base',
    darkMode: dark,
    securityLevel: 'strict',
    fontFamily: MERMAID_FONT,
    fontSize: 14,
    suppressErrorRendering: true,
    themeVariables: dark ? darkVars : lightVars,
    themeCSS,
    flowchart: {
      useMaxWidth: false,
      htmlLabels: true,
      curve: 'basis',
      padding: 18,
      nodeSpacing: 46,
      rankSpacing: 52,
      wrappingWidth: 260
    },
    sequence: {
      useMaxWidth: false,
      diagramMarginX: 24,
      diagramMarginY: 16,
      actorMargin: 56,
      boxMargin: 12,
      boxTextMargin: 8,
      noteMargin: 12,
      messageMargin: 38,
      mirrorActors: false,
      wrap: true
    },
    gantt: {
      useMaxWidth: false,
      barHeight: 24,
      barGap: 6,
      topPadding: 44,
      leftPadding: 84,
      fontSize: 12
    },
    er: {
      useMaxWidth: false,
      layoutDirection: 'TB',
      entityPadding: 14
    },
    state: {
      useMaxWidth: false
    },
    class: {
      useMaxWidth: false
    },
    journey: {
      useMaxWidth: false
    },
    mindmap: {
      useMaxWidth: false,
      padding: 16
    },
    pie: {
      useMaxWidth: false,
      textPosition: 0.72
    }
  };
}

/**
 * Post-process rendered Mermaid SVG so it never gets clipped at viewBox edges
 * and scales cleanly across narrow split panes, rich view, print, and lightbox.
 */
export function normalizeMermaidSvg(rawSvg: string): string {
  if (typeof DOMParser === 'undefined') {
    return rawSvg;
  }
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
    const svg = doc.querySelector('svg');
    if (!svg || doc.querySelector('parsererror')) {
      return rawSvg;
    }

    const vbAttr = svg.getAttribute('viewBox');
    let vbX = 0;
    let vbY = 0;
    let vbW = 0;
    let vbH = 0;
    if (vbAttr) {
      const nums = vbAttr
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (nums.length === 4 && nums.every((n) => Number.isFinite(n))) {
        [vbX, vbY, vbW, vbH] = nums as [number, number, number, number];
      }
    }

    if (vbW <= 0 || vbH <= 0) {
      const attrW = parseFloat(svg.getAttribute('width') || '');
      const attrH = parseFloat(svg.getAttribute('height') || '');
      if (Number.isFinite(attrW) && attrW > 0 && Number.isFinite(attrH) && attrH > 0) {
        vbW = attrW;
        vbH = attrH;
      }
    }

    if (vbW > 0 && vbH > 0) {
      // Add generous breathing room on all 4 sides so arrow markers, stroke widths,
      // and slightly wider CJK glyphs never clip against the SVG viewport edge.
      const pad = 16;
      const nx = Math.round((vbX - pad) * 100) / 100;
      const ny = Math.round((vbY - pad) * 100) / 100;
      const nw = Math.round((vbW + pad * 2) * 100) / 100;
      const nh = Math.round((vbH + pad * 2) * 100) / 100;
      svg.setAttribute('viewBox', `${nx} ${ny} ${nw} ${nh}`);
      svg.setAttribute('width', `${nw}`);
      svg.setAttribute('height', `${nh}`);
      svg.dataset.naturalWidth = String(nw);
      svg.dataset.naturalHeight = String(nh);
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svg.style.removeProperty('max-width');
      svg.style.width = `${nw}px`;
      svg.style.maxWidth = '100%';
      svg.style.height = 'auto';
    } else {
      svg.style.maxWidth = '100%';
      svg.style.height = 'auto';
    }

    // Expand foreignObject height slightly for CJK font descenders to prevent vertical clip.
    svg.querySelectorAll('foreignObject').forEach((fo) => {
      const h = parseFloat(fo.getAttribute('height') || '');
      const w = parseFloat(fo.getAttribute('width') || '');
      if (Number.isFinite(h) && h > 0) {
        fo.setAttribute('height', String(Math.ceil(h + 4)));
      }
      if (Number.isFinite(w) && w > 0) {
        fo.setAttribute('width', String(Math.ceil(w + 4)));
      }
      fo.style.overflow = 'visible';
    });

    svg.setAttribute('data-maho-mermaid', '1');
    return new XMLSerializer().serializeToString(svg);
  } catch {
    return rawSvg;
  }
}

function cleanupMermaidTempNodes(renderId: string): void {
  if (typeof document === 'undefined') return;
  document.getElementById(renderId)?.remove();
  document.getElementById(`d${renderId}`)?.remove();
}

function cacheSet(key: string, svg: string): void {
  if (svgCache.has(key)) {
    svgCache.delete(key);
  }
  svgCache.set(key, svg);
  if (svgCache.size > MAX_CACHE) {
    const oldest = svgCache.keys().next().value;
    if (oldest !== undefined) svgCache.delete(oldest);
  }
}

export function renderMermaidSvg(src: string, dark: boolean): Promise<string> {
  const trimmed = src.trim();
  if (!trimmed) {
    return Promise.reject(new Error(tr('图表内容为空', 'Diagram source is empty')));
  }
  const cacheKey = `${dark ? 'd' : 'l'}\0${trimmed}`;
  const cached = svgCache.get(cacheKey);
  if (cached) {
    return Promise.resolve(cached);
  }

  // Serialize Mermaid initialize + render calls so concurrent diagrams never corrupt global config.
  const job = renderQueue.then(async () => {
    const again = svgCache.get(cacheKey);
    if (again) return again;

    const api = mermaidApi ?? (await loadMermaid());
    api.initialize(buildThemeConfig(dark));
    seq += 1;
    const renderId = `maho-mmd-${seq}`;
    try {
      const { svg } = await api.render(renderId, trimmed);
      const normalized = normalizeMermaidSvg(svg);
      cacheSet(cacheKey, normalized);
      return normalized;
    } finally {
      cleanupMermaidTempNodes(renderId);
    }
  });

  renderQueue = job.catch(() => undefined);
  return job;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function formatMermaidErrorHtml(error: unknown, src?: string): string {
  const fallback = tr('Mermaid 语法解析失败', 'Failed to parse Mermaid syntax');
  const rawMsg = error instanceof Error ? error.message : typeof error === 'string' ? error : fallback;
  const summary = rawMsg.split('\n').slice(0, 3).join('\n').trim() || fallback;
  const snippet = src
    ? `<pre class="md-mermaid-err-src">${escapeHtml(src.trim().slice(0, 600))}</pre>`
    : '';
  return `<div class="md-mermaid-err-box"><div class="md-mermaid-err-title">⚠ ${tr('图表语法有误', 'Diagram Syntax Error')}</div><div class="md-mermaid-err-msg">${escapeHtml(summary)}</div>${snippet}</div>`;
}

function sourceOf(el: HTMLElement): string {
  const pre = el.querySelector('.md-mermaid-src');
  return (pre?.textContent ?? el.dataset.mermaidSrc ?? '').trim();
}

/** Maps short key → raw Mermaid source so Rich-mode SVGs can re-render on theme switch. */
const richSourceMap = new Map<string, string>();
let richSourceSeq = 0;

export function registerMermaidSource(src: string): string {
  const trimmed = src.trim();
  for (const [k, v] of richSourceMap) {
    if (v === trimmed) return k;
  }
  richSourceSeq += 1;
  const key = `ms${richSourceSeq}`;
  richSourceMap.set(key, trimmed);
  if (richSourceMap.size > 200) {
    const oldest = richSourceMap.keys().next().value;
    if (oldest !== undefined) richSourceMap.delete(oldest);
  }
  return key;
}

export function tagSvgWithSourceKey(svg: string, src: string): string {
  const key = registerMermaidSource(src);
  return svg.replace('<svg ', `<svg data-mmd-key="${key}" `);
}

export async function refreshRichMermaid(root: ParentNode, dark: boolean): Promise<void> {
  const svgs = Array.from(root.querySelectorAll<SVGElement>('.preview svg[data-mmd-key]'));
  for (const svg of svgs) {
    const key = svg.getAttribute('data-mmd-key');
    if (!key) continue;
    const src = richSourceMap.get(key);
    if (!src) continue;
    try {
      const next = tagSvgWithSourceKey(await renderMermaidSvg(src, dark), src);
      if (svg.isConnected && svg.parentElement) {
        svg.outerHTML = next;
      }
    } catch {
      // keep previous diagram if re-render fails
    }
  }
}

export async function hydrateMermaid(root: ParentNode, dark: boolean, force = false): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('.md-mermaid'));
  if (!blocks.length) {
    return;
  }
  const themeKey = dark ? 'dark' : 'light';
  for (const el of blocks) {
    if (!force && el.dataset.mermaidReady === '1' && el.dataset.mermaidTheme === themeKey) {
      continue;
    }
    const src = sourceOf(el);
    if (!src) {
      continue;
    }
    el.dataset.mermaidSrc = src;
    try {
      const svg = await renderMermaidSvg(src, dark);
      if (!el.isConnected) continue;
      const srcEl = el.querySelector('.md-mermaid-src');
      el.classList.remove('md-mermaid-error');
      el.innerHTML = `<div class="md-mermaid-canvas">${svg}</div><div class="md-mermaid-toolbar"><button type="button" data-mmd-act="zoom" title="${tr('放大查看', 'Zoom in')}">${tr('放大', 'Zoom')}</button><button type="button" data-mmd-act="copy-svg" title="${tr('复制 SVG', 'Copy SVG')}">SVG</button></div>`;
      if (srcEl) {
        el.appendChild(srcEl);
      }
      el.dataset.mermaidReady = '1';
      el.dataset.mermaidTheme = themeKey;
    } catch (err) {
      if (!el.isConnected) continue;
      const srcEl = el.querySelector('.md-mermaid-src');
      el.classList.add('md-mermaid-error');
      el.innerHTML = formatMermaidErrorHtml(err);
      if (srcEl) {
        el.appendChild(srcEl);
      }
      el.dataset.mermaidReady = '0';
      el.dataset.mermaidTheme = themeKey;
    }
  }
}

// ==================== Interactive Lightbox (Pan + Zoom + Fit + Export) ====================

let lightbox: HTMLElement | null = null;
let zoom = 1;
let panX = 0;
let panY = 0;
let naturalW = 800;
let naturalH = 500;
let currentSvgMarkup = '';
let bound = false;

function stageEl(): HTMLElement | null {
  return lightbox?.querySelector<HTMLElement>('.mermaid-lightbox-stage') ?? null;
}

function canvasEl(): HTMLElement | null {
  return lightbox?.querySelector<HTMLElement>('.mermaid-lightbox-canvas') ?? null;
}

function updateZoomReadout(): void {
  const el = lightbox?.querySelector<HTMLElement>('[data-mmd-pct]');
  if (el) {
    el.textContent = `${Math.round(zoom * 100)}%`;
  }
}

function applyTransform(): void {
  const el = canvasEl();
  if (el) {
    el.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  }
  updateZoomReadout();
}

function fitToStage(): void {
  const st = stageEl();
  if (!st) return;
  const rect = st.getBoundingClientRect();
  const availW = Math.max(200, rect.width - 72);
  const availH = Math.max(200, rect.height - 72);
  const scaleW = availW / Math.max(1, naturalW + 40);
  const scaleH = availH / Math.max(1, naturalH + 40);
  zoom = Math.min(2.2, Math.max(0.25, Math.min(scaleW, scaleH)));
  panX = 0;
  panY = 0;
  applyTransform();
}

function closeLightbox(animate = true): void {
  const el = lightbox;
  lightbox = null;
  zoom = 1;
  panX = 0;
  panY = 0;
  currentSvgMarkup = '';
  if (!el) return;
  if (animate) {
    el.classList.add('closing');
    window.setTimeout(() => el.remove(), 150);
  } else {
    el.remove();
  }
}

function measureNaturalSize(svg: SVGElement): { w: number; h: number } {
  const dw = Number(svg.getAttribute('data-natural-width'));
  const dh = Number(svg.getAttribute('data-natural-height'));
  if (Number.isFinite(dw) && dw > 0 && Number.isFinite(dh) && dh > 0) {
    return { w: dw, h: dh };
  }
  const vb = svg.getAttribute('viewBox');
  if (vb) {
    const parts = vb
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && parts[2]! > 0 && parts[3]! > 0) {
      return { w: parts[2]!, h: parts[3]! };
    }
  }
  const rect = svg.getBoundingClientRect();
  return {
    w: Math.max(240, rect.width || 800),
    h: Math.max(160, rect.height || 500)
  };
}

async function copySvgToClipboard(svgText: string, feedbackBtn?: HTMLElement | null): Promise<void> {
  try {
    await navigator.clipboard.writeText(svgText);
    if (feedbackBtn) {
      const prev = feedbackBtn.textContent;
      feedbackBtn.textContent = tr('已复制', 'Copied');
      window.setTimeout(() => {
        if (feedbackBtn.isConnected) feedbackBtn.textContent = prev;
      }, 1400);
    }
  } catch {
    // clipboard unavailable
  }
}

async function exportSvgAsPng(svgText: string, w: number, h: number): Promise<void> {
  const scale = 2;
  const pad = 24;
  const dark = document.documentElement.dataset.theme === 'dark';
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((w + pad * 2) * scale);
  canvas.height = Math.round((h + pad * 2) * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = dark ? '#16171b' : '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(tr('SVG 转 PNG 失败', 'Failed to convert SVG to PNG')));
      img.src = url;
    });
    ctx.drawImage(img, pad * scale, pad * scale, w * scale, h * scale);
    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `diagram-${Date.now()}.png`;
    a.click();
  } catch {
    // Fallback to downloading SVG if tainted canvas (e.g. foreignObject security restriction)
    const a = document.createElement('a');
    a.href = url;
    a.download = `diagram-${Date.now()}.svg`;
    a.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

/** Convert a rendered Mermaid SVG markup string into a crisp 2× PNG base64 + natural size for Word (.docx) embedding. */
export async function renderMermaidToPng(
  src: string,
  dark = false
): Promise<{ base64: string; width: number; height: number; ext: string } | null> {
  try {
    const svgText = await renderMermaidSvg(src, dark);
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    const w = Math.max(120, Math.round(Number(svgEl?.getAttribute('width')) || 640));
    const h = Math.max(80, Math.round(Number(svgEl?.getAttribute('height')) || 320));
    const scale = 2;
    const pad = 16;
    const canvas = document.createElement('canvas');
    canvas.width = (w + pad * 2) * scale;
    canvas.height = (h + pad * 2) * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = dark ? '#16171b' : '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Mermaid PNG failed'));
      img.src = svgUrl;
    });
    ctx.drawImage(img, pad * scale, pad * scale, w * scale, h * scale);
    const dataUrl = canvas.toDataURL('image/png');
    return {
      base64: dataUrl.replace(/^data:image\/png;base64,/, ''),
      width: w + pad * 2,
      height: h + pad * 2,
      ext: 'png'
    };
  } catch {
    return null;
  }
}

export function openImageLightbox(img: HTMLImageElement): void {
  closeLightbox(false);
  const w = Math.max(120, img.naturalWidth || img.width || 640);
  const h = Math.max(80, img.naturalHeight || img.height || 400);
  naturalW = w;
  naturalH = h;
  currentSvgMarkup = '';

  const clone = document.createElement('img');
  clone.src = img.currentSrc || img.src;
  clone.alt = img.alt || '';
  clone.style.width = `${w}px`;
  clone.style.height = `${h}px`;
  clone.style.maxWidth = 'none';
  clone.style.display = 'block';
  clone.style.borderRadius = '8px';
  clone.draggable = false;

  lightbox = document.createElement('div');
  lightbox.className = 'mermaid-lightbox';
  lightbox.dataset.mermaidLightbox = '1';
  const caption = img.alt ? ` · ${escapeHtml(img.alt)}` : '';
  lightbox.innerHTML = `
    <div class="mermaid-lightbox-bar">
      <span class="mmd-lb-hint">${tr('滚轮缩放 · 拖拽平移', 'Scroll to zoom · Drag to pan')} · ${w}×${h}${caption} · ${tr('Esc 关闭', 'Esc to close')}</span>
      <span class="mmd-lb-pct" data-mmd-pct>100%</span>
      <button type="button" data-mmd-zoom="-" title="${tr('缩小', 'Zoom out')}">−</button>
      <button type="button" data-mmd-zoom="+" title="${tr('放大', 'Zoom in')}">+</button>
      <button type="button" data-mmd-zoom="fit" title="${tr('适应窗口', 'Fit to window')}">${tr('适应', 'Fit')}</button>
      <button type="button" data-mmd-zoom="1" title="${tr('原始尺寸 100%', 'Actual size 100%')}">1:1</button>
      <button type="button" data-mmd-download-img title="${tr('下载图片', 'Download image')}">${tr('下载', 'Download')}</button>
      <button type="button" data-mmd-close title="${tr('关闭 Esc', 'Close (Esc)')}">✕</button>
    </div>
    <div class="mermaid-lightbox-stage">
      <div class="mermaid-lightbox-canvas mermaid-lightbox-img-canvas"></div>
    </div>`;

  canvasEl()?.appendChild(clone);
  document.body.appendChild(lightbox);
  fitToStage();
  bindLightboxInteractions(lightbox, img.currentSrc || img.src, img.alt || 'image');
}

function bindLightboxInteractions(lb: HTMLElement, imageDownloadUrl?: string, imageName?: string): void {
  const st = stageEl();
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let originPanX = 0;
  let originPanY = 0;

  st?.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    originPanX = panX;
    originPanY = panY;
    st.classList.add('dragging');
    st.setPointerCapture(event.pointerId);
  });

  st?.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    panX = originPanX + (event.clientX - startX);
    panY = originPanY + (event.clientY - startY);
    applyTransform();
  });

  const endDrag = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    st?.classList.remove('dragging');
    try {
      st?.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  };
  st?.addEventListener('pointerup', endDrag);
  st?.addEventListener('pointercancel', endDrag);

  st?.addEventListener('dblclick', () => {
    fitToStage();
  });

  st?.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoom = Math.min(6, Math.max(0.2, zoom * factor));
      applyTransform();
    },
    { passive: false }
  );

  lb.addEventListener('click', (event) => {
    const t = (event.target as HTMLElement).closest<HTMLElement>('button') ?? (event.target as HTMLElement);
    if (t === lb || t.dataset.mmdClose !== undefined) {
      closeLightbox();
      return;
    }
    const z = t.dataset.mmdZoom;
    if (z === '+') {
      zoom = Math.min(6, zoom * 1.25);
      applyTransform();
    } else if (z === '-') {
      zoom = Math.max(0.2, zoom / 1.25);
      applyTransform();
    } else if (z === '1') {
      zoom = 1;
      panX = 0;
      panY = 0;
      applyTransform();
    } else if (z === 'fit') {
      fitToStage();
    } else if (t.dataset.mmdCopySvg !== undefined && currentSvgMarkup) {
      void copySvgToClipboard(currentSvgMarkup, t);
    } else if (t.dataset.mmdDownload !== undefined && currentSvgMarkup) {
      void exportSvgAsPng(currentSvgMarkup, naturalW, naturalH);
    } else if (t.dataset.mmdDownloadImg !== undefined && imageDownloadUrl) {
      const a = document.createElement('a');
      a.href = imageDownloadUrl;
      a.download = `${(imageName || 'image').replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]/g, '_')}.png`;
      a.click();
    }
  });
}

export function openMermaidLightbox(svg: SVGElement): void {
  closeLightbox(false);
  const size = measureNaturalSize(svg);
  naturalW = size.w;
  naturalH = size.h;

  const clone = svg.cloneNode(true) as SVGElement;
  clone.style.width = `${naturalW}px`;
  clone.style.height = `${naturalH}px`;
  clone.style.maxWidth = 'none';
  clone.style.display = 'block';
  currentSvgMarkup = new XMLSerializer().serializeToString(clone);

  lightbox = document.createElement('div');
  lightbox.className = 'mermaid-lightbox';
  lightbox.dataset.mermaidLightbox = '1';
  lightbox.innerHTML = `
    <div class="mermaid-lightbox-bar">
      <span class="mmd-lb-hint">${tr('滚轮缩放 · 拖拽平移 · Esc 关闭', 'Scroll to zoom · Drag to pan · Esc to close')}</span>
      <span class="mmd-lb-pct" data-mmd-pct>100%</span>
      <button type="button" data-mmd-zoom="-" title="${tr('缩小', 'Zoom out')}">−</button>
      <button type="button" data-mmd-zoom="+" title="${tr('放大', 'Zoom in')}">+</button>
      <button type="button" data-mmd-zoom="fit" title="${tr('适应窗口', 'Fit to window')}">${tr('适应', 'Fit')}</button>
      <button type="button" data-mmd-zoom="1" title="${tr('原始尺寸 100%', 'Actual size 100%')}">1:1</button>
      <button type="button" data-mmd-copy-svg title="${tr('复制 SVG 代码', 'Copy SVG markup')}">${tr('复制 SVG', 'Copy SVG')}</button>
      <button type="button" data-mmd-download title="${tr('导出图片', 'Export PNG')}">${tr('导出', 'Export')}</button>
      <button type="button" data-mmd-close title="${tr('关闭 Esc', 'Close (Esc)')}">✕</button>
    </div>
    <div class="mermaid-lightbox-stage">
      <div class="mermaid-lightbox-canvas"></div>
    </div>`;

  canvasEl()?.appendChild(clone);
  document.body.appendChild(lightbox);
  fitToStage();
  bindLightboxInteractions(lightbox);
}

function isMermaidSvg(svg: Element): boolean {
  if (svg.getAttribute('data-maho-mermaid') === '1') {
    return true;
  }
  if (svg.closest('.md-mermaid')) {
    return true;
  }
  if (svg.id.startsWith('maho-mmd')) {
    return true;
  }
  const role = svg.getAttribute('aria-roledescription') ?? '';
  return role === 'mermaid' || role.startsWith('flowchart') || role.startsWith('sequence');
}

export function bindMermaidZoom(): void {
  if (bound) {
    return;
  }
  bound = true;
  document.addEventListener('click', (event) => {
    if (lightbox) {
      return;
    }
    const target = event.target as HTMLElement | null;
    const actBtn = target?.closest<HTMLElement>('[data-mmd-act]');
    if (actBtn) {
      const box = actBtn.closest<HTMLElement>('.md-mermaid');
      const svg = box?.querySelector<SVGElement>('svg');
      if (svg) {
        event.preventDefault();
        event.stopPropagation();
        if (actBtn.dataset.mmdAct === 'zoom') {
          openMermaidLightbox(svg);
        } else if (actBtn.dataset.mmdAct === 'copy-svg') {
          void copySvgToClipboard(new XMLSerializer().serializeToString(svg), actBtn);
        }
      }
      return;
    }

    const svg = target?.closest<SVGElement>('svg');
    if (svg && isMermaidSvg(svg)) {
      event.preventDefault();
      openMermaidLightbox(svg);
      return;
    }

    // Regular image click-to-zoom inside preview or rich editor (ignore tiny icons/toolbar buttons)
    const img = target?.closest<HTMLImageElement>('.preview-pane img, .milkdown-host .ProseMirror img');
    if (img && !img.closest('button, .tools, .milkdown-image-block .operation')) {
      event.preventDefault();
      openImageLightbox(img);
    }
  });

  document.addEventListener(
    'keydown',
    (event) => {
      if (!lightbox) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeLightbox();
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoom = Math.min(6, zoom * 1.2);
        applyTransform();
      } else if (event.key === '-') {
        event.preventDefault();
        zoom = Math.max(0.2, zoom / 1.2);
        applyTransform();
      } else if (event.key === '0') {
        event.preventDefault();
        fitToStage();
      }
    },
    true
  );
}
