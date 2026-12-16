<div align="center">

<img src="docs/images/icon.png" width="96" height="96" alt="MahoDown Logo" />

<h1>✦ MahoDown ✦</h1>

<p>
  <strong>A ~5 MB Cross-Platform Native Desktop Markdown Editor</strong><br />
  <sub>Local-First · Source / Split / Rich WYSIWYG · Live External Sync for AI Agents · Immersive Atmospheres · Auto English / Chinese</sub>
</p>

<p>
  <strong>English</strong>
  &nbsp;|&nbsp;
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p>
  <a href="https://github.com/AonagiYuna/MahoDown/releases/latest">
    <img src="https://img.shields.io/github/v/release/AonagiYuna/MahoDown?style=for-the-badge&color=7c6df0&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Installer-~5%20MB-3f9e7d?style=for-the-badge" alt="Installer Size ~5 MB" />
  <img src="https://img.shields.io/badge/Tauri%202-Rust%20%2B%20TS-5b8fdd?style=for-the-badge" alt="Tauri 2 Rust + TypeScript" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux%20%7C%20macOS-4a78c2?style=for-the-badge" alt="Windows | Linux | macOS" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-9d8cf0?style=for-the-badge" alt="MIT License" />
  </a>
</p>

<p>
  <a href="https://github.com/AonagiYuna/MahoDown/releases/latest"><strong>⬇ Download</strong></a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#gallery">Gallery</a>
  &nbsp;·&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;·&nbsp;
  <a href="#shortcuts">Shortcuts</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/AonagiYuna/MahoDown/issues">Feedback</a>
</p>

<br />

<img src="docs/images/split.png" width="96%" alt="MahoDown Split View — Multi-doc tabs, outline sidebar, YAML Frontmatter card, GFM Callouts, and Mermaid diagrams" />

<br />
<sub>▲ <strong>Split Workspace</strong>: Outline &amp; File Tree sidebar + Multi-doc Tabs + CodeMirror 6 Source + Block-Diff Live Preview (Frontmatter / Callouts / KaTeX / Mermaid)</sub>

</div>

<br />

> [!TIP]
> **Open, write, save, done.** Instead of bundling a 150 MB Electron runtime or locking your notes in a cloud vault, MahoDown works directly on plain local `.md` files with a **Rust + Tauri 2 native backend, live disk sync for AI coding agents, rich Mermaid/KaTeX rendering, and editorial-grade typography**. Automatically displays **English** by default outside Chinese locales (`LANG` / `LC_*`) and Simplified Chinese in Chinese locales, with instant switching in Settings.

---

## ✨ Why MahoDown

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🪶 ~5 MB Native Cross-Platform</h3>
      Built with <strong>Tauri 2 + Rust + system WebView</strong>: Windows <code>4.56 MB</code>, Linux <code>.deb</code> <code>5.54 MB</code>, macOS <code>.dmg</code> <code>5.23 MB</code> (plus portable <code>AppImage</code>). Instant <strong>0ms formatted boot</strong> with zero raw-Markdown flash.
    </td>
    <td width="33%" valign="top">
      <h3>🔄 Seamless Three-Mode Editing</h3>
      Switch effortlessly between <strong>Source</strong>, <strong>Split</strong>, and <strong>Rich (WYSIWYG)</strong> in one window without losing content or formatting, backed by silky micro-animations.
    </td>
    <td width="33%" valign="top">
      <h3>🤖 Built for AI Agent Workflows</h3>
      <strong>750ms live disk watcher</strong>: when Claude, Cursor, or any external tool edits your file on disk, MahoDown refreshes automatically — or shows a safe line-by-line diff banner if you have unsaved edits.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>🌌 Immersive Writing Atmospheres</h3>
      Includes 4 curated themes — <strong>Paper / Midnight</strong>, <strong>Warm Sepia</strong>, <strong>Forest Mist</strong>, and <strong>Aurora Night</strong> — paired with font presets, <strong>Typewriter Scrolling</strong>, <strong>Paragraph Spotlight</strong>, and a floating Focus Timer pill.
    </td>
    <td width="33%" valign="top">
      <h3>📊 First-Class Mermaid &amp; KaTeX</h3>
      Custom <strong>Mermaid</strong> pipeline with auto-padded <code>viewBox</code> (never clipped), automatic dark/light re-rendering, and an interactive fullscreen lightbox (zoom, pan, copy SVG, export 2× PNG), plus full <strong>KaTeX</strong> math.
    </td>
    <td width="33%" valign="top">
      <h3>📦 Production-Ready Export</h3>
      Pure-Rust <strong>Word (<code>.docx</code>)</strong> generator that embeds local images and 2× Mermaid PNGs directly into OOXML, alongside standalone HTML, high-DPI PNG, and native Print / PDF.
    </td>
  </tr>
</table>

### Three Modes, Purpose-Built

| Dimension | `‹/›` Source Mode | `◫` Split Mode | `📖` Rich (WYSIWYG) Mode |
| :--- | :--- | :--- | :--- |
| **Engine** | CodeMirror 6 (folding + bracket matching) | CodeMirror 6 + Block-Diff Live Preview | Milkdown Crepe |
| **Best For** | Precision syntax editing, diffs, regex refactors | Drafting complex tables, Frontmatter, Callouts &amp; diagrams | Distraction-free magazine-style writing on plain `.md` |
| **Superpowers** | Full formatting hotkeys + paste URL as link | Line-level `O(log N)` bidirectional scroll sync + 1-click code copy | 0ms boot preview + Paragraph Spotlight + Typewriter mode |

---

<a id="gallery"></a>

## 🖼️ Visual Gallery

### 1. Rich WYSIWYG · Editorial Semantic Typography

> Thoughtfully tuned semantic accents across all 5 light/dark atmospheres — subtle gradient H1 rule, H2 accent bars, rose inline-code pills, violet italics, clean links, rounded callout/quote cards, and live Mermaid previews.

<p align="center">
  <img src="docs/images/rich.png" width="94%" alt="MahoDown Rich WYSIWYG Mode with KaTeX math, Mermaid diagram, and task lists" />
</p>

### 2. Aurora Night · Distraction-Free Focus Mode (`Ctrl+E` / `⌘E`)

> Press `Ctrl+E` (`⌘E` on macOS) to hide all chrome and enter the **Aurora Night** canvas with **Typewriter Scrolling**, **Paragraph Spotlight**, and a frosted-glass bottom pill tracking session word delta and focus time.

<p align="center">
  <img src="docs/images/focus-aurora.png" width="94%" alt="MahoDown Aurora Night Focus Mode with Typewriter Scrolling, Spotlight, and Focus Timer pill" />
</p>

### 3. Mermaid Diagrams &amp; Interactive Fullscreen Lightbox

> Flowcharts, sequence diagrams, Gantt charts, ER diagrams, and mindmaps render cleanly in both light and dark themes. Click any Mermaid diagram or image to open the frosted lightbox with scroll-wheel zoom, drag-to-pan, 1:1 view, Copy SVG, and PNG export.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/mermaid.png" alt="Mermaid split-pane live diagram rendering" />
      <br /><sub><strong>Zero-Flicker Split Diagrams</strong> · Block-level DOM diffing preserves SVGs while editing prose</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/mermaid-lightbox.png" alt="Mermaid fullscreen interactive lightbox" />
      <br /><sub><strong>Interactive Lightbox</strong> · Scroll zoom / Drag pan / Copy SVG / Export PNG</sub>
    </td>
  </tr>
</table>

### 4. Pro Regex Find/Replace + Streaming AI Assistant

> `Ctrl+F` / `Ctrl+H` supports Match Case (`Aa`), Whole Word (`ab`), Regular Expressions (`.*` with `$1` capture-group replacement), and an expandable Match List drawer (`☰`). The `✦ AI Assistant` sidebar streams OpenAI-compatible models (DeepSeek, OpenAI, Kimi, SiliconFlow, local Ollama) and always presents edits as a green/red diff for explicit approval.

<p align="center">
  <img src="docs/images/ai.png" width="94%" alt="MahoDown Regex Find/Replace drawer and Streaming AI Assistant sidebar" />
</p>

### 5. Four Curated Atmospheres &amp; Minimal Welcome Screen

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/themes.png" alt="Appearance and Atmospheres settings panel" />
      <br /><sub><strong>Atmospheres &amp; Fonts</strong> · Instant theme cross-fade + custom prose &amp; monospace fonts</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/welcome.png" alt="MahoDown minimal welcome screen" />
      <br /><sub><strong>Clean Welcome Screen</strong> · Zero clutter — create a note or jump straight into recent files</sub>
    </td>
  </tr>
</table>

---

<a id="features"></a>

## 🎯 Key Features

### 🖋️ Multi-Document Workspace &amp; Pro Editing
- **Multi-Document Tabs**: Automatically hidden when editing a single file to stay minimal; opens cleanly with 2+ documents (`Ctrl+T` new tab, `Ctrl+W` / middle-click close, `Ctrl+Tab` cycle) with single-instance support for opening `.md` files from your file manager.
- **Dual Resizable Sidebar**: Switch between **Outline** (live filter + collapsible heading hierarchy + scroll spy) and **Files** (folder Markdown tree + inline file creation). Drag the divider to resize, double-click to reset.
- **Source Productivity**: CodeMirror 6 code/heading folding, matching brackets, Go to Line (`Ctrl+G`), live selection character count, and complete formatting shortcuts (`Ctrl+B/I/Shift+X/K/M/L/C/Q`, `Ctrl+1–6`).
- **Automatic Locale &amp; Bilingual UI**: Automatically follows system locale (`LC_ALL` / `LC_MESSAGES` / `LANG` on Linux/macOS, OS UI language on Windows) — defaults to **English** in non-Chinese locales and **Simplified Chinese** in Chinese locales, with live switching in **Settings → General**.

### 🛡️ Data Safety &amp; External Live Sync
- **Obsidian-Style Live Sync**: Rust watches all open tabs every 750ms; clean external edits reload seamlessly in place, while conflicting edits trigger a diff banner &amp; line-level comparison modal so nothing is silently overwritten.
- **Auto-Save &amp; Crash Recovery**: Choose **After Typing Pause**, **On Window Blur**, or **Manual Only**. Dirty documents automatically persist crash-recovery drafts and offer 1-click restoration after unexpected exits.
- **Local Version History**: Timed auto-snapshots and manual snapshots grouped by day with line-level diffs and 1-click restore.

### 📝 Extended Markdown, Images &amp; Export
- **Rich Markdown Support**: GFM tables (with alignment), nested task lists, collapsible YAML Frontmatter cards (tag pills), GFM Callouts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`), `==highlight==`, `^superscript^`, `~subscript~`, KaTeX math, Mermaid diagrams, footnotes, definition lists, and sanitized HTML.
- **Image Hosting &amp; Orphan Cleanup**: Paste or drag-and-drop images directly into your document. Supports **Local `./img` relative storage** (including `../` traversal preview and 1-click unused orphan image cleanup) plus **GitHub, PicGo, S3/R2/OSS, SM.MS, and Custom HTTP APIs**. Credentials are encrypted with DPAPI on Windows and stored with `0600` user-only permissions on Linux/macOS.
- **High-Fidelity Export**: Native Rust `.docx` (with embedded local images &amp; 2× Mermaid PNGs), standalone HTML, high-DPI PNG, native Print / PDF, and 1-click CJK/Latin spacing formatter.

---

<a id="architecture"></a>

## ⚡ Architecture &amp; Performance

| Area | Measured Result | Mechanism |
| :--- | :--- | :--- |
| **Installer Size** | Win **`4.56 MB`** · Linux `.deb` **`5.54 MB`** · macOS `.dmg` **`5.23 MB`** | System WebView + Rust native backend — zero bundled Electron |
| **Cold Open &amp; Tab Switch** | **`0ms` formatted display, zero raw-text flash** | Synchronous GFM boot render + background Crepe hydration + 1-frame atomic swap |
| **Bundle Code Splitting** | CodeMirror core **`-61.5%`** (`1.67 MB` → `644 KB`) | Lazy-loaded 80+ syntax grammars, Mermaid, and KaTeX on demand |
| **Split Live Preview** | **Zero diagram/image flicker** while typing | Top-level block DOM diffing ([domPatch.ts](src/editor-web/src/editor/domPatch.ts)) + adaptive debounce |
| **Split Scroll Sync** | **0 layout thrash** on long documents | `ResizeObserver`-cached line anchors + `rAF` coalescing + `O(log N)` binary search |

```mermaid
flowchart LR
  subgraph Web["System WebView Frontend (TypeScript + Vite 6)"]
    UI["Tabs / Dual Sidebar / Atmospheres / i18n"]
    CM["CodeMirror 6<br/>Source + Regex + Folding"]
    DIFF["Block-Diff GFM Preview<br/>Frontmatter / Callouts / Mermaid / KaTeX"]
    CREPE["Milkdown Crepe<br/>0ms Boot WYSIWYG"]
    AIUI["Streaming AI Chat & Line Diff Review"]
  end

  subgraph Rust["Tauri 2 Native Backend (Rust)"]
    IPC["Bridge IPC & Locale Detection"]
    WATCH["750ms File Watcher & Single Instance"]
    SEC["Local Secrets (DPAPI / 0600 Unix)"]
    DOCX["Native OOXML .docx Exporter<br/>(Embedded Images + Mermaid PNG)"]
    IMG["6 Image Hosts & Orphan Cleanup"]
    SSE["OpenAI-Compatible SSE Proxy"]
  end

  UI --> IPC
  CM <--> DIFF
  CREPE --> IPC
  AIUI <--> SSE
  IPC <--> WATCH
  IPC <--> SEC
  IPC <--> DOCX
  IPC <--> IMG
```

---

<a id="shortcuts"></a>

## ⌨️ Keyboard Shortcuts

<details open>
<summary><strong>Expand / Collapse Shortcut Reference (use <code>⌘</code> instead of <code>Ctrl</code> on macOS)</strong></summary>

| Category | Shortcut | Action |
| :--- | :--- | :--- |
| **Files &amp; Tabs** | `Ctrl+T` / `Ctrl+N` | New tab / New document |
| | `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` | Open file / Save / Save As |
| | `Ctrl+W` / `Ctrl+Tab` / `Ctrl+Shift+Tab` | Close tab / Next (Previous) tab |
| **Navigation &amp; Search** | `Ctrl+K` | Open Command Palette |
| | `Ctrl+F` / `Ctrl+H` | Find / Replace (`Aa`, `ab`, `.*` Regex &amp; `$1`) |
| | `F3` / `Shift+F3` | Next / Previous match |
| | `Ctrl+G` | Go to Line |
| **Formatting (Source / Split)** | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` | Bold / Italic / Strikethrough |
| | `Ctrl+Shift+K` / `Ctrl+Shift+M` | Inline code / `==Highlight==` |
| | `Ctrl+Shift+L` / `Ctrl+Shift+C` / `Ctrl+Shift+Q` | Insert Link / Code Block / Blockquote |
| | `Ctrl+1`–`Ctrl+6` / `Ctrl+0` | Headings H1–H6 / Clear heading |
| **View &amp; Tools** | `Ctrl+E` | Toggle Focus Mode |
| | `Ctrl+P` | Print / Export PDF |
| | `Ctrl+Shift+H` | Version History &amp; Diff |
| | `Ctrl+,` / `Esc` | Open Settings / Close modal or exit Focus |

</details>

---

## 🚀 Installation &amp; Development

### Option 1: Download Prebuilt Installers (Windows · Linux · macOS)

Download the latest release for your OS from [**GitHub Releases**](https://github.com/AonagiYuna/MahoDown/releases/latest):

- **Windows (x64)**: `MahoDown_*_x64-setup.exe` (NSIS ~`4.56 MB`, recommended — supports in-app updates) or `.msi`. Uses the built-in [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) on Windows 10/11.
- **Linux (x64)**:
  - `.AppImage` (universal portable binary: `chmod +x MahoDown_*.AppImage && ./MahoDown_*.AppImage`)
  - `.deb` (Debian / Ubuntu / Mint, ~`5.54 MB`: `sudo apt install ./MahoDown_*.deb`)
  - `.rpm` (Fedora / RHEL / openSUSE, ~`5.55 MB`)
- **macOS (Apple Silicon &amp; Intel)**: Download the matching `.dmg` (`aarch64` for Apple Silicon or `x64` for Intel) and drag **MahoDown** into `/Applications`.

> [!NOTE]
> **macOS first-launch tip**: Prebuilt macOS binaries are currently unsigned. If macOS Gatekeeper warns that the app is damaged or from an unidentified developer, remove the quarantine attribute once:
> ```bash
> xattr -cr /Applications/MahoDown.app
> ```

<details>
<summary><strong>Optional Setup (Image Hosts &amp; AI Assistant)</strong></summary>

- **Image Hosts** (*Settings → Images*): Defaults to local `./img` relative paths out of the box. Switch anytime to **GitHub, PicGo, S3 (R2 / OSS / COS), SM.MS, or Custom HTTP API**, migrate existing local images with one click, or clean unused orphan images.
- **AI Assistant** (*Settings → AI*): Works with any OpenAI-compatible API — built-in presets for **DeepSeek, OpenAI, Kimi, SiliconFlow, and local Ollama** (no API key required for Ollama). Completely optional; MahoDown works 100% offline without configuring AI.

</details>

### Option 2: Build from Source

Prerequisites: **Node.js 20+** and **Rust (`rustup`)**.

<details>
<summary><strong>Linux Build Dependencies (Ubuntu / Debian)</strong></summary>

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \
  patchelf libssl-dev libgtk-3-dev libxdo-dev build-essential
```

</details>

```bash
# 1. Install dependencies
npm install
npm install --prefix src/editor-web

# 2. Run desktop dev server with hot reload
npm run dev

# 3. Run typecheck and unit tests
npm run typecheck --prefix src/editor-web
npm run web:test
cargo test --manifest-path src-tauri/Cargo.toml

# 4. Build a release installer for the current OS
npm run build
```

> [!NOTE]
> Automated cross-platform builds for **Windows, Linux, and macOS** run via [GitHub Actions](.github/workflows/release.yml) whenever a `v*` tag is pushed.

---

## 📄 License

Licensed under the [MIT License](LICENSE). If MahoDown makes your writing workflow feel lighter and faster, consider leaving a **Star** ⭐!
