import { expandImagesForDisplay, normalizeRelative, readAssetDataUrl } from './assets';
import { hydrateMath, preloadHighlight, renderPreviewHtml } from './markdown';
import { hydrateMermaid, renderMermaidToPng } from './mermaid';
import { buildStyledDocumentHtml } from './print';
import { tr } from '../i18n';

export type DocxMediaPayload = {
  base64: string;
  ext: string;
  width: number;
  height: number;
};

async function measureDataUrlImage(
  dataUrl: string
): Promise<{ base64: string; ext: string; width: number; height: number } | null> {
  const m = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/i.exec(dataUrl);
  if (!m) return null;
  let mimeSub = (m[1] ?? 'png').toLowerCase();
  const base64 = m[2] ?? '';

  const img = new Image();
  const dims = await new Promise<{ w: number; h: number }>((resolve) => {
    img.onload = () => resolve({ w: img.naturalWidth || 640, h: img.naturalHeight || 360 });
    img.onerror = () => resolve({ w: 640, h: 360 });
    img.src = dataUrl;
  });

  // OOXML natively accepts png / jpeg / gif; convert webp/svg/avif cleanly via canvas → PNG!
  if (mimeSub !== 'png' && mimeSub !== 'jpeg' && mimeSub !== 'jpg' && mimeSub !== 'gif') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = dims.w;
      canvas.height = dims.h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, dims.w, dims.h);
        const pngUrl = canvas.toDataURL('image/png');
        return {
          base64: pngUrl.replace(/^data:image\/png;base64,/, ''),
          ext: 'png',
          width: dims.w,
          height: dims.h
        };
      }
    } catch {
      return null;
    }
  }

  if (mimeSub === 'jpg') mimeSub = 'jpeg';
  return { base64, ext: mimeSub, width: dims.w, height: dims.h };
}

/**
 * Collect real image bytes + natural dimensions for local images AND render every Mermaid block
 * in the Markdown to a high-DPI PNG so Rust `export_docx` embeds genuine pictures in `.docx`.
 */
export async function prepareDocxAssets(markdown: string): Promise<{
  docxMedia: Record<string, DocxMediaPayload>;
  mermaidPngs: DocxMediaPayload[];
}> {
  const docxMedia: Record<string, DocxMediaPayload> = {};
  const re = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const seen = new Set<string>();

  for (const match of markdown.matchAll(re)) {
    const rawUrl = (match[1] ?? '').trim();
    if (!rawUrl || seen.has(rawUrl)) continue;
    seen.add(rawUrl);

    if (rawUrl.startsWith('data:image/')) {
      const item = await measureDataUrlImage(rawUrl);
      if (item) docxMedia[rawUrl] = item;
    } else if (!/^https?:/i.test(rawUrl)) {
      const rel = normalizeRelative(rawUrl);
      const dataUrl = await readAssetDataUrl(rel);
      if (dataUrl) {
        const item = await measureDataUrlImage(dataUrl);
        if (item) {
          docxMedia[rawUrl] = item;
          docxMedia[rel] = item;
        }
      }
    }
  }

  // Render every Mermaid code fence in order (light theme for print/Word readability)
  const mermaidPngs: DocxMediaPayload[] = [];
  const fenceRe = /^(?:```|~~~)\s*(?:mermaid|mmd)\s*\n([\s\S]*?)^(?:```|~~~)[ \t]*$/gim;
  for (const match of markdown.replace(/\r\n/g, '\n').matchAll(fenceRe)) {
    const src = (match[1] ?? '').trim();
    const png = src ? await renderMermaidToPng(src, false) : null;
    if (png) {
      mermaidPngs.push(png);
    }
  }

  return { docxMedia, mermaidPngs };
}

/**
 * Render Markdown into a self-contained HTML string with embedded local images,
 * syntax highlighting, rendered Mermaid SVGs, and KaTeX math.
 */
export async function buildStandaloneHtml(options: {
  title: string;
  markdown: string;
  dark: boolean;
}): Promise<string> {
  await preloadHighlight().catch(() => undefined);
  const expanded = await expandImagesForDisplay(options.markdown);
  const bodyHtml = renderPreviewHtml(expanded);

  const sandbox = document.createElement('div');
  sandbox.style.cssText =
    'position:fixed;left:-99999px;top:0;width:780px;visibility:hidden;pointer-events:none;';
  sandbox.innerHTML = bodyHtml;
  document.body.appendChild(sandbox);

  try {
    await hydrateMermaid(sandbox, options.dark, true);
    await hydrateMath(sandbox);
    // Clean interactive buttons before exporting static HTML
    sandbox.querySelectorAll('.md-mermaid-toolbar, .md-mermaid-src').forEach((n) => n.remove());
    return buildStyledDocumentHtml({
      title: options.title,
      bodyHtml: sandbox.innerHTML,
      dark: options.dark,
      forPrint: false
    });
  } finally {
    sandbox.remove();
  }
}

/**
 * Render the Markdown document to a real high-DPI PNG image (base64 without data: prefix).
 * Uses SVG foreignObject → Canvas with clean fallback so exported `.png` is always valid.
 */
export async function renderDocumentToPngBase64(options: {
  title: string;
  markdown: string;
  dark: boolean;
}): Promise<string> {
  await preloadHighlight().catch(() => undefined);
  const expanded = await expandImagesForDisplay(options.markdown);
  const bodyHtml = renderPreviewHtml(expanded);

  const width = 820;
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;padding:36px 40px 44px;box-sizing:border-box;background:${options.dark ? '#16171b' : '#fbfaf8'};color:${options.dark ? '#e6e7ea' : '#1f2023'};font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif;font-size:15px;line-height:1.8;`;
  host.className = 'prose';
  host.innerHTML = bodyHtml;
  document.body.appendChild(host);

  try {
    await hydrateMermaid(host, options.dark, true);
    await hydrateMath(host);
    host.querySelectorAll('.md-mermaid-toolbar, .md-mermaid-src').forEach((n) => n.remove());
    // Strip remote images from foreignObject SVG capture if they could taint canvas
    const cloned = host.cloneNode(true) as HTMLElement;
    cloned.querySelectorAll('img').forEach((img) => {
      if (!img.src.startsWith('data:')) {
        const alt = img.getAttribute('alt') || tr('外部图片', 'External image');
        const span = document.createElement('div');
        span.textContent = `[${tr('图片', 'Image')}: ${alt}]`;
        span.style.cssText = 'opacity:0.6;font-size:12px;margin:8px 0;';
        img.replaceWith(span);
      }
    });

    const height = Math.max(240, Math.min(12000, Math.ceil(host.scrollHeight) + 20));
    const scale = 2;

    const xhtml = new XMLSerializer().serializeToString(cloned);
    const bg = options.dark ? '#16171b' : '#fbfaf8';
    const fg = options.dark ? '#e6e7ea' : '#1f2023';
    const muted = options.dark ? '#a3a6ae' : '#6d6c68';
    const codeBg = options.dark ? '#111216' : '#f2f0ec';
    const borderCol = options.dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)';

    const svgDoc = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <style>
        *{box-sizing:border-box}
        .prose{background:${bg};color:${fg};font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif;font-size:15px;line-height:1.8}
        h1,h2,h3,h4,h5,h6{font-family:"Songti SC","SimSun",serif;color:${fg};line-height:1.3;margin:0.9em 0 0.4em}
        h1{font-size:26px;margin-top:0} h2{font-size:20px} h3{font-size:16px}
        p{margin:0.45em 0}
        pre{background:${codeBg};border:1px solid ${borderCol};border-radius:8px;padding:12px 14px;font-family:Consolas,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word}
        code{font-family:Consolas,monospace;background:${codeBg};padding:1px 4px;border-radius:4px;font-size:0.9em}
        pre code{background:transparent;padding:0}
        blockquote{border-left:3px solid #9d8cf0;padding:4px 14px;color:${muted};margin:10px 0}
        table{border-collapse:collapse;width:100%;margin:12px 0}
        th,td{border:1px solid ${borderCol};padding:6px 10px}
        th{background:rgba(157,140,240,0.12)}
        .md-mermaid{margin:14px 0;padding:12px;border:1px solid ${borderCol};border-radius:8px;text-align:center}
        .md-mermaid svg{max-width:100%;height:auto}
        .md-mermaid svg p,.md-mermaid svg div,.md-mermaid svg span{margin:0;padding:0;line-height:1.4}
        img{max-width:100%;border-radius:6px}
      </style>
      <foreignObject width="100%" height="100%">
        <div xmlns="http://www.w3.org/1999/xhtml">${xhtml}</div>
      </foreignObject>
    </svg>`;

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error(tr('无法初始化画布', 'Failed to initialize canvas'));
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgDoc)}`;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(tr('PNG 渲染失败', 'PNG rendering failed')));
      img.src = svgUrl;
    });
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/png');
    return dataUrl.replace(/^data:image\/png;base64,/, '');
  } finally {
    host.remove();
  }
}
