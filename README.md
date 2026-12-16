<div align="center">

<img src="docs/images/icon.png" width="96" height="96" alt="MahoDown Logo" />

<h1>✦ MahoDown ✦</h1>

<p>
  <strong>仅 4.56 MB 的原生桌面 Markdown 编辑器</strong><br />
  <sub>Local-First · 三模融合 · AI Agent 实时热同步 · 沉浸写作氛围 · 零闪屏瞬显</sub>
</p>

<p>
  <a href="https://github.com/AonagiYuna/MahoDown/releases/latest">
    <img src="https://img.shields.io/github/v/release/AonagiYuna/MahoDown?style=for-the-badge&color=7c6df0&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Installer-4.56%20MB-3f9e7d?style=for-the-badge" alt="Installer Size 4.56 MB" />
  <img src="https://img.shields.io/badge/Tauri%202-Rust%20%2B%20TS-5b8fdd?style=for-the-badge" alt="Tauri 2 Rust + TypeScript" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux%20%7C%20macOS-4a78c2?style=for-the-badge" alt="Windows | Linux | macOS" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-9d8cf0?style=for-the-badge" alt="MIT License" />
  </a>
</p>

<p>
  <a href="https://github.com/AonagiYuna/MahoDown/releases/latest"><strong>⬇ 立即下载</strong></a>
  &nbsp;·&nbsp;
  <a href="#features">核心亮点</a>
  &nbsp;·&nbsp;
  <a href="#gallery">视觉画廊</a>
  &nbsp;·&nbsp;
  <a href="#architecture">架构与性能</a>
  &nbsp;·&nbsp;
  <a href="#shortcuts">快捷键</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/AonagiYuna/MahoDown/issues">问题反馈</a>
</p>

<br />

<img src="docs/images/split.png" width="96%" alt="MahoDown 分屏旗舰全景 — 多标签栏、双栏大纲、Frontmatter 属性卡、Callouts 与 Mermaid 高清图表" />

<br />
<sub>▲ <strong>分屏全景</strong>：左侧大纲树 + 顶部多文档标签 + CodeMirror 6 源码 + 块级 Diff 实时预览（Frontmatter / Callouts / KaTeX / Mermaid）</sub>

</div>

<br />

> [!TIP]
> **打开即写，写完即走。** MahoDown 不是动辄数百 MB 的 Electron 巨兽，也不是强迫你登录建库的云端笔记——它是一款回归本地 `.md` 文件本身、却拥有**专业编辑器内核、AI Agent 实时热同步与杂志级阅读审美**的现代桌面写作工具。

---

## ✨ 为什么选择 MahoDown

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🪶 4.56 MB 极速原生</h3>
      基于 <strong>Tauri 2 + Rust + WebView2</strong> 构建，安装包仅 <code>4.56 MB</code>；独创 <strong>0ms 渲染态瞬显</strong>，双击 <code>.md</code> 瞬间呈现排版好的页面，彻底告别原始语法闪屏。
    </td>
    <td width="33%" valign="top">
      <h3>🔄 三模无缝切换</h3>
      <strong>源码 · 分屏 · 富文本</strong>汇聚同一窗口，自由切换不丢内容；配合滑动渐变胶囊与全套微动效，切换如丝般顺滑。
    </td>
    <td width="33%" valign="top">
      <h3>🤖 AI Agent 协作绝配</h3>
      内置 <strong>750ms 磁盘实时热同步</strong>：当 Claude / Cursor / Antigravity 等 Agent 修改文档时，画面自动无感刷新；本地有改动则触发逐行 Diff 保护，绝不静默覆盖。
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>🌌 沉浸写作氛围</h3>
      内置 <strong>宣纸/午夜 · 暖羊皮纸 · 森雾护眼 · 极光紫夜</strong> 4 套氛围主题，搭配多字体选择、<strong>打字机居中</strong>、<strong>段落聚光灯</strong>与毛玻璃计时浮窗。
    </td>
    <td width="33%" valign="top">
      <h3>📊 Typora 级图表与公式</h3>
      深度重构 <strong>Mermaid</strong> 渲染引擎（自适应防裁切、明暗主题自动重绘），支持全屏磨砂灯箱缩放、拖拽、复制 SVG 与导出 2× 高清 PNG；原生支持 <strong>KaTeX</strong> 行内与块级公式。
    </td>
    <td width="33%" valign="top">
      <h3>📦 开箱即交付的全能导出</h3>
      纯 Rust 生成规范 <strong>Word (<code>.docx</code>)</strong>——真实内嵌本地图片与 2× 高清 Mermaid 图表，同时支持单文件 HTML、高清长图 PNG 与原生打印 / PDF。
    </td>
  </tr>
</table>

### 三种模式，按场景各司其职

| 维度 | `‹/›` 源码模式 | `◫` 分屏模式 | `📖` 富文本模式 |
| :--- | :--- | :--- | :--- |
| **底层引擎** | CodeMirror 6（折叠 + 括号匹配） | CodeMirror 6 + 块级 Diff 实时预览 | Milkdown Crepe 所见即所得 |
| **最佳场景** | 精确控制语法、审阅 Diff、正则重构 | 边写边看复杂排版、Frontmatter、Callouts 与多图表 | 像写杂志稿一样沉浸创作，落盘仍是纯净 `.md` |
| **效率加持** | 完整排版快捷键 + 粘贴 URL 自动成链 | 行号级 `O(log N)` 双向精准同步 + 代码块一键复制 | 0ms 瞬显防闪 + 段落聚光灯 + 打字机居中 |

---

<a id="gallery"></a>

## 🖼️ 视觉画廊

### 1. 所见即所得 · 精致语义排版（富文本模式）

> 正文采用克制耐读的语义分级色彩：`H1` 渐变底线、`H2` 垂直色条、玫瑰红行内代码胶囊、紫韵斜体、主题蓝链接、圆角引用卡片与 Mermaid 预览卡片——让长文阅读层次分明却毫不刺眼。

<p align="center">
  <img src="docs/images/rich.png" width="94%" alt="MahoDown 富文本模式 — 语义分级色彩、KaTeX 公式、Mermaid 图表与任务列表" />
</p>

### 2. 极光紫夜 · 沉浸专注模式（`Ctrl+E`）

> 按下 `Ctrl+E` 收起全部干扰，进入带呼吸感微光的 **极光紫夜（Aurora）** 画布；开启**打字机居中**与**段落聚光灯**，让当前书写行始终居于视觉焦点，底部毛玻璃胶囊实时记录本次写作增量与专注时长。

<p align="center">
  <img src="docs/images/focus-aurora.png" width="94%" alt="MahoDown 极光紫夜沉浸专注模式 — 打字机居中、段落聚光灯与毛玻璃悬浮胶囊" />
</p>

### 3. Mermaid 高清图表 & 全屏交互式灯箱

> 无论流程图、时序图、甘特图还是架构图，均采用自适应 `viewBox` 留白规范与主题联动渲染；点击任意图表或文档图片，即可唤起磨砂灯箱，支持滚轮缩放、拖拽平移、1:1 原尺寸、一键复制 SVG 与导出 PNG。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/mermaid.png" alt="Mermaid 双图表分屏渲染" />
      <br /><sub><strong>分屏双图表对照</strong> · 块级 Diff 复用，编辑周边正文图表零闪烁</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/mermaid-lightbox.png" alt="Mermaid 全屏磨砂交互式灯箱" />
      <br /><sub><strong>全屏交互式灯箱</strong> · 滚轮缩放 / 拖拽平移 / 复制 SVG / 导出 PNG</sub>
    </td>
  </tr>
</table>

### 4. 专业正则查找替换 + 流式 AI 助手侧栏

> `Ctrl+F` / `Ctrl+H` 支持区分大小写（`Aa`）、全词匹配（`ab`）、正则表达式（`.*` 及 `$1` 捕获组替换）与可折叠匹配结果抽屉（`☰`）；右侧 `✦ AI 助手` 支持 OpenAI 兼容协议流式对话（DeepSeek / OpenAI / Kimi / 硅基流动 / 本地 Ollama），所有修改先展示绿/红逐行 Diff，确认后再落盘。

<p align="center">
  <img src="docs/images/ai.png" width="94%" alt="MahoDown 专业正则查找替换抽屉与流式 AI 助手侧栏" />
</p>

### 5. 四套写作氛围工坊 & 极简欢迎页

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/themes.png" alt="主题与写作氛围设置 — 森雾护眼与 4 套氛围色板" />
      <br /><sub><strong>主题与写作氛围</strong> · 4 套氛围即时柔过渡 + 正文/代码字体自由搭配</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/welcome.png" alt="MahoDown 极简欢迎页" />
      <br /><sub><strong>极简启动页</strong> · 无多余噪音，新建或直达最近文档</sub>
    </td>
  </tr>
</table>

---

<a id="features"></a>

## 🎯 核心亮点

### 🖋️ 专业写作与多文档空间
- **多文档标签栏**：单文档时自动隐藏保持极简；打开 2 篇及以上自动出现标签栏（`Ctrl+T` 新建、`Ctrl+W` / 中键关闭、`Ctrl+Tab` 循环切换），并内置单实例守护——从资源管理器双击新 `.md` 自动在现有窗口新标签打开。
- **双栏可调宽侧边栏**：左侧支持 **`大纲` | `文件`** 双标签切换——大纲支持实时过滤与层级折叠，文件栏自动加载同目录 Markdown 文件树并支持行内新建；右边缘可自由拖拽调宽（双击还原）。
- **源码排版增强**：CodeMirror 6 原生提供代码/标题折叠槽、括号高亮匹配、`Ctrl+G` 快速跳行、状态栏实时选中字数统计，以及 `Ctrl+B/I/Shift+X/K/M/L/C/Q`、`Ctrl+1~6` 全套排版热键。

### 🛡️ 防丢失与外部热同步
- **Obsidian 风格实时热同步**：Rust 后台以 750ms 频率监听所有已打开标签页的磁盘文件变更，外部无冲突变更自动无感同步，冲突时弹出差异横幅与逐行 Diff 弹窗。
- **自动保存 & 崩溃草稿恢复**：支持**延时自动保存**、**窗口失焦保存**与**手动保存**三种模式；脏文档自动定期写入恢复草稿，异常断电或闪退后下次启动顶部横幅一键找回。
- **本地版本历史**：支持定时自动快照与手动快照，按日期分组，支持逐行对比与一键回滚。

### 📝 全面扩展语法与图片/导出工作流
- **完整 Markdown 生态**：GFM 表格（含左/中/右对齐）、嵌套任务列表、YAML Frontmatter 可折叠属性卡片（标签自动胶囊化）、GFM Callouts（`NOTE` / `TIP` / `IMPORTANT` / `WARNING` / `CAUTION`）、`==荧光高亮==`、`^上标^`、`~下标~`、KaTeX 数学公式、Mermaid 图表、脚注、定义列表与安全过滤 HTML。
- **多图床 + 本地孤儿清理**：截图粘贴或拖入自动上传，支持**本地 `./img` 相对路径**（含 `../` 上级路径预览与**一键扫描清理未引用孤儿图片**）以及 GitHub / PicGo / S3(R2/OSS) / SM.MS / 自定义 HTTP API；全部密钥在 Windows 上经 **DPAPI 系统级加密**存储于本机。
- **高质量交付导出**：Word（`.docx`，真实内嵌图片与 Mermaid 2× PNG）、单文件 HTML、高清长图 PNG、原生打印 / PDF，以及一键**中英文空格自动排版**。

---

<a id="architecture"></a>

## ⚡ 架构与性能

MahoDown 在功能大幅增强的同时，坚持极致的体积控制与高刷屏流畅度：

| 优化项 | 实测表现 | 实现机制 |
| :--- | :--- | :--- |
| **安装包体积** | NSIS **`4.56 MB`** · MSI **`5.26 MB`** | 复用系统 WebView2 + Rust 原生后端，无 Electron 运行时负担 |
| **冷启动与切文件** | **`0ms` 瞬显渲染态，零原始源码闪烁** | 首屏同步 GFM 预渲染 + 后台透明水合 Crepe + 单帧原子切换 |
| **分包按需加载** | CodeMirror 主包 **`-61.5%`**（`1.67 MB` → `644 KB`） | 80+ 语言语法解析器与 KaTeX 全量按需懒加载，零大包警告 |
| **分屏打字渲染** | 编辑正文时 Mermaid / 图片 **零闪烁** | 自研顶层块级 DOM Diff 复用（[domPatch.ts](src/editor-web/src/editor/domPatch.ts)）+ 动态防抖 |
| **分屏滚动同步** | 万字长文 **0 重排、高刷满帧** | `ResizeObserver` 缓存行号锚点 + `rAF` 合并 + `O(log N)` 二分查找 |

```mermaid
flowchart LR
  subgraph Web["WebView2 前端 (TypeScript + Vite 6)"]
    UI["多标签 / 双栏侧栏 / 氛围与动效"]
    CM["CodeMirror 6<br/>源码 + 正则 + 折叠"]
    DIFF["GFM 块级 Diff 预览<br/>Frontmatter / Callouts / Mermaid / KaTeX"]
    CREPE["Milkdown Crepe<br/>0ms 瞬显富文本引擎"]
    AIUI["流式 AI 助手 & 逐行 Diff 审阅"]
  end

  subgraph Rust["Tauri 2 原生后端 (Rust)"]
    IPC["安全 Bridge IPC"]
    WATCH["750ms 文件热监听 & 单实例"]
    DPAPI["Windows DPAPI 密钥加密"]
    DOCX["原生 OOXML Word 导出器<br/>(内嵌图片 + Mermaid PNG)"]
    IMG["6 大图床上传 & 孤儿清理"]
    SSE["OpenAI 兼容 SSE 流式代理"]
  end

  UI --> IPC
  CM <--> DIFF
  CREPE --> IPC
  AIUI <--> SSE
  IPC <--> WATCH
  IPC <--> DPAPI
  IPC <--> DOCX
  IPC <--> IMG
```

---

<a id="shortcuts"></a>

## ⌨️ 快捷键速查

<details open>
<summary><strong>点击展开 / 收起完整快捷键一览</strong></summary>

| 分类 | 快捷键 | 功能说明 |
| :--- | :--- | :--- |
| **文件与标签** | `Ctrl+T` / `Ctrl+N` | 新建标签页 / 新建文档 |
| | `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` | 打开文件 / 保存 / 另存为 |
| | `Ctrl+W` / `Ctrl+Tab` / `Ctrl+Shift+Tab` | 关闭当前标签 / 切换下（上）一个标签 |
| **导航与查找** | `Ctrl+K` | 唤起全局命令面板 |
| | `Ctrl+F` / `Ctrl+H` | 专业查找 / 替换（支持 `Aa` / `ab` / `.*` 正则与 `$1`） |
| | `F3` / `Shift+F3` | 下一个 / 上一个匹配项 |
| | `Ctrl+G` | 快速跳转到指定行 |
| **排版（源码/分屏）** | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` | 加粗 / 斜体 / 删除线 |
| | `Ctrl+Shift+K` / `Ctrl+Shift+M` | 行内代码 / `==荧光高亮==` |
| | `Ctrl+Shift+L` / `Ctrl+Shift+C` / `Ctrl+Shift+Q` | 插入链接 / 代码块 / 引用块 |
| | `Ctrl+1` ~ `Ctrl+6` / `Ctrl+0` | 切换 H1–H6 标题 / 恢复普通段落 |
| **视图与工具** | `Ctrl+E` | 切换沉浸专注模式 |
| | `Ctrl+P` | 打印 / 导出 PDF |
| | `Ctrl+Shift+H` | 打开版本历史与差异对比 |
| | `Ctrl+,` / `Esc` | 打开设置 / 关闭当前浮层或退出专注 |

</details>

---

## 🚀 安装与使用

### 方式一：直接下载安装包（Windows · Linux · macOS）

前往 [**GitHub Releases**](https://github.com/AonagiYuna/MahoDown/releases/latest) 按你的系统下载：

- **Windows（x64）**：下载 `MahoDown_*_x64-setup.exe`（NSIS 约 `4.56 MB`，推荐，支持软件内一键更新）或 `.msi` 安装包。Win10/11 通常已预装 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。
- **Linux（x64）**：提供 `.AppImage`（`chmod +x MahoDown_*.AppImage` 即可运行）、`.deb`（Ubuntu / Debian：`sudo apt install ./MahoDown_*.deb`）与 `.rpm`（Fedora / openSUSE）。
- **macOS（Apple Silicon & Intel）**：下载对应架构的 `.dmg`（`aarch64` / `x64`）拖入「应用程序」。

> [!NOTE]
> **macOS 首次运行提示**：由于个人开源项目暂未购买 Apple Developer 签名证书，若首次打开提示“已损坏”或“无法验证开发者”，在终端执行以下命令解除隔离属性即可正常运行：
> ```bash
> xattr -cr /Applications/MahoDown.app
> ```

<details>
<summary><strong>可选配置说明（图床 & AI 助手）</strong></summary>

- **图床配置**（「设置 → 图床与上传」）：默认使用文档旁 `./img` 相对路径，开箱即用；也可按需切换至 **GitHub / PicGo / S3 (含 R2、阿里云 OSS) / SM.MS / 自定义 API**，并支持一键把本文全部本地图片迁移上传，或扫描清理未引用孤儿图片。
- **AI 助手**（「设置 → AI」）：支持任意 OpenAI 协议接口，内置 **DeepSeek / OpenAI / Kimi / 硅基流动 / Ollama** 一键预设（本地 Ollama 无需填写 API Key）。Windows 下通过 DPAPI 系统级加密存储，Linux / macOS 下自动施加 `0600` 仅当前用户可读权限；不配置完全不影响写作。

</details>

### 方式二：从源码开发与打包

环境要求：**Node.js 20+** 与 **Rust（rustup）**。

<details>
<summary><strong>Linux 源码编译前置依赖（Ubuntu / Debian）</strong></summary>

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \
  patchelf libssl-dev libgtk-3-dev libxdo-dev build-essential
```

</details>

```bash
# 1. 安装依赖（根目录与前端子包）
npm install
npm install --prefix src/editor-web

# 2. 启动桌面开发模式（热重载）
npm run dev

# 3. 运行测试与类型检查
npm run typecheck --prefix src/editor-web
npm run web:test
cargo test --manifest-path src-tauri/Cargo.toml

# 4. 本地构建当前平台 Release 安装包
npm run build
```

> [!NOTE]
> 仓库已配置 [GitHub Actions 三端自动发布流水线](.github/workflows/release.yml)：每次推送 `v*` 标签（或在 Actions 中手动触发 `workflow_dispatch`），云端将自动并行构建 **Windows / Linux / macOS** 安装包并上传至 GitHub Release。更多手工验收场景可参阅 [测试清单 (docs/TEST.md)](docs/TEST.md)。

---

## 📂 项目结构

<details>
<summary><strong>查看核心源码目录树</strong></summary>

```text
mahodown/
├── src/editor-web/                # 前端编辑引擎与界面（TypeScript + Vite 6）
│   └── src/
│       ├── editor/
│       │   ├── markdown.ts        # GFM 渲染器（Frontmatter / Callouts / KaTeX / 行号锚点）
│       │   ├── domPatch.ts        # 分屏预览顶层块级 DOM Diff 复用引擎
│       │   ├── mermaid.ts         # Typora 级 Mermaid 渲染、灯箱交互与 2× PNG 导出
│       │   ├── rich.ts            # Milkdown Crepe 富文本集成
│       │   ├── source.ts          # CodeMirror 6 源码内核（热键 / 折叠 / 聚光灯 / 打字机）
│       │   ├── search.ts          # 正则 / 全词 / 捕获组查找替换引擎
│       │   ├── assets.ts          # 本地相对图片双向缓存与水合
│       │   └── export.ts          # HTML / PNG 长图 / Word 媒体资源预处理
│       ├── ui/
│       │   ├── sidebar.ts         # 大纲（过滤/折叠）+ 同目录文件树双栏侧栏
│       │   ├── tabs.ts            # 轻量多文档标签栏
│       │   ├── findBar.ts         # 悬浮专业查找栏与匹配结果抽屉
│       │   ├── aiPanel.ts         # 流式 AI 对话与逐行 Diff 审阅面板
│       │   └── overlays.ts        # 设置中心、命令面板、版本历史与更新弹窗
│       └── styles/                # tokens.css（4 套氛围色板）/ app.css / code-theme.css
├── src-tauri/                     # Tauri 2 Rust 原生后端
│   └── src/
│       ├── lib.rs                 # 应用生命周期、750ms 文件热监听、单实例与关闭保护
│       ├── bridge.rs              # 前后端安全指令桥接
│       ├── export_docx.rs         # 原生 OOXML .docx 生成器（内嵌本地图与 Mermaid 图）
│       ├── images.rs              # 6 大图床上传与孤儿图片扫描清理
│       ├── ai.rs                  # OpenAI 兼容 SSE 流式代理
│       └── settings.rs            # 配置持久化与 Windows DPAPI 密钥加密
└── docs/                          # 展示截图与测试清单
```

</details>

---

## 📄 开源许可

本项目基于 [MIT License](LICENSE) 开源。如果 MahoDown 让你的写作更顺手，欢迎点亮右上角的 **Star** ⭐！
