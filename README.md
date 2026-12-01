# HTML Frame

在 Obsidian 笔记里嵌入一份 HTML 文件，并让它按自己的样式渲染。

```markdown
![[report.html]]
![[report.html|800]]
![[report.html|800x600]]
![[report.html|width: 100%; height: 700px]]
```

阅读视图与实时预览里都是一张卡片：内容跑在 `iframe` 里，不会被笔记的 CSS 影响，也不会影响笔记。

## 为什么又一个插件

Obsidian 自带的嵌入只认得 Markdown、图片、音频、视频和 PDF。`.html` 走「未知文件」分支，只显示一个图标加文件名。社区里的 Embed HTML 能用，但它只认 `|800` 这种纯数字尺寸，`|width: 100%; height: 700px` 会被忽略、退回默认高度 —— 卡片顶部因此被截掉。

这个插件接管 `![[xxx.html]]`，做三件 Embed HTML 不做的事：

1. **两种尺寸写法都认**，冲突时 CSS 形态优先。
2. **高度按内容测**，不是拍一个固定值。内容超过上限才内部滚动。
3. **外链样式表内联进文档**。Obsidian 的 CSP 不放行 `app://` 下的样式表请求，不内联就是一片裸文本。

## 安装

本插件目前不在社区市场里，手动安装：

1. 把 `main.js`、`manifest.json`、`styles.css` 放进 `<你的库>/.obsidian/plugins/html-frame/`。
2. 设置 → 第三方插件 → 关闭安全模式 → 启用 **HTML Frame**。
3. 如果已启用 Embed HTML，先禁用它，再重新打开笔记。检测到 Embed HTML 启用时，HTML Frame 会暂停接管嵌入并提示冲突。

## 用法

在笔记里嵌入：

```markdown
![[report.html]]
```

路径规则与 Obsidian 的其他嵌入一致：写库内路径，或只写文件名（全库唯一时）。

### 尺寸

在阅读视图或实时预览中，点击目标卡片工具条上的「调整尺寸」。宽度可跟随默认、铺满笔记、选 80% 或自定义，高度可自动测量或设为固定值。点击「保存」后，尺寸写入当前这条 Wiki 嵌入语法，同一个 HTML 文件的其它嵌入独立设置。「恢复默认」会清空当前卡片的尺寸覆盖，保存后生效。

自定义宽高时，填入数字并选择像素或百分比。宽度百分比按卡片所在容器计算，例如笔记正文或表格单元格。高度百分比按渲染时的窗口高度换算。已有尺寸若使用其他单位，弹窗会显示其当前单位。

实时预览里的表格或标注框若没有显示「调整尺寸」，可以切换到阅读视图后操作。若脚注等嵌入提示无法定位，请直接编辑该条嵌入语法。表格单元格里用 `\|` 引入尺寸。

四种写法，`|` 后面是尺寸 token：

| 写法 | 宽度 | 高度 |
| --- | --- | --- |
| `![[a.html]]` | 设置里的默认宽度，初始值为 100% | 按内容测，不超过高度上限 |
| `![[a.html\|800]]` | 800px | 按内容测 |
| `![[a.html\|800x600]]` | 800px | 600px |
| `![[a.html\|width: 100%; height: 700px]]` | 100% | 700px |

CSS 形态里 `width` / `height` 可以只写一个，单位支持 `px` `%` `em` `rem` `vh` `vw` `ch` `pt`，不写单位按 `px`。`var()` 和 `calc()` 不接受 —— 嵌入属性里没有可靠的求值上下文，遇到会退化成默认值。指定高度后，iframe 按指定值排版，可见区域仍受卡片高度上限约束。

token 里用 `|` 分隔多个声明也行（`|width: 50%|height: 300px`），插件按第一个 `|` 切开，剩下的整段交给解析器容错。

## 卡片上能做什么

鼠标移到卡片上或用键盘聚焦工具条按钮时，卡片顶部显示工具条。触屏上工具条常显。

| 工具条项目 | 作用 |
| --- | --- |
| 文件名 | 显示嵌入文件的名称 |
| 刷新 | 重新读取文件，新内容准备好后替换当前卡片内容 |
| 编辑源码 | 在当前标签页用 Obsidian 的源码模式打开 HTML 文件 |
| 在浏览器中打开 | 用系统默认浏览器打开 |
| 展开查看 | 在 Obsidian 浮层中打开 HTML |
| 调整尺寸 | 修改笔记中当前卡片的宽度和高度 |
| ⋯ | 复制路径 |

展开查看器铺满视口，四边四角都能拖动改大小，`Esc`、点遮罩、右上角 × 三种方式关闭。

## 设置

| 项目 | 默认 | 说明 |
| --- | --- | --- |
| 卡片高度上限 | 标准（窗口高度的 70%） | 可选紧凑、高一些或自定义。内容超过上限时在卡片内滚动 |
| 默认宽度 | 铺满笔记 | 可选稍窄或自定义。笔记中为单张卡片指定的宽度优先 |
| 卡片外观 | 跟随 Obsidian 主题 | 可选无边框，或自定义边框、圆角、留白和背景颜色。设置页实时预览 |
| 界面语言 | 跟随 Obsidian | 也可手动选择中文或 English |

**进阶设置**包含卡片最小高度（默认 `120px`）、滚动到卡片附近时再加载（默认开启）、以 MB 设置 HTML 文件大小上限（默认不限）和调试日志（默认关闭）。已有的自定义尺寸和外观在打开设置页时会原样保留。体验主题或无边框后，切回「自定义」即可恢复自己的外观。

**安全**中的「允许 HTML 执行脚本」默认关闭。开启后对当前库内所有嵌入的 HTML 生效。

## 安全说明

HTML 跑在 `iframe` 里，默认 sandbox 为：

```
allow-same-origin allow-popups allow-popups-to-escape-sandbox
```

没有 `allow-scripts`，所以文件里的脚本不会执行；没有 `allow-forms`，表单提交被拦；没有 `allow-top-navigation`，页面无法把你的 Obsidian 跳走。

`allow-same-origin` 是**自动测高的前提** —— 没有它，插件读不到 `contentDocument`，量不出内容高度。它的含义是「这个 frame 与宿主同源」，所以**如果同时打开「允许执行脚本」，脚本就能碰到宿主的 DOM 和 `require`，等于沙箱失效**。这是设置页里那句常驻警示的意思：只在完全信任文件内容时才开。

内容里的 `<a>` 链接在解析阶段被补上 `target="_blank"` 与 `rel="noopener noreferrer"`，一律交给系统浏览器，不会在 Obsidian 里打开。

**不支持的**：打印 / 导出 PDF。打印时卡片显示一行提示，让读者用外部打开看。iframe 的内容排版与纸面无关，强行打印只会出乱码式的截断。

## 移动端

插件在手机和平板上同样可用：渲染、自动测高、刷新、复制路径、展开查看都不依赖桌面环境。

有三处入口依赖 Electron，只在桌面版出现：工具条的「在浏览器中打开」，以及降级卡片里的「定位文件」「外部打开」。移动端不显示这三个按钮，避免点了没反应；降级时仍会显示文件路径和「重试」。

## 明暗主题

插件只设置 `color-scheme` 跟随 Obsidian，让 `<input>`、滚动条这些原生控件不出戏。**不会**覆盖文件自己写的颜色 —— 文件的配色是作者的意图。

想让内容跟着明暗切换，在 html 里自己写：

```css
:root { --ink: #1a1a1a; --paper: #fff; }
@media (prefers-color-scheme: dark) {
  :root { --ink: #e8e8e8; --paper: #1c1c1c; }
}
```

## 限制

- 只接管 `![[xxx.html]]` 这种**文件嵌入**。行内反引号包裹的 HTML、远程 URL 都不处理。
- 外链样式表靠 `fetch` 读回来内联，`@import` 递归处理（深度上限 8，循环引用按 URL 去重）。`url()` 按**样式表自身的 URL** 重写，所以 `../img/a.png` 能正确解析。
- 文件编码按 BOM → UTF-8 严格解码 → `<meta charset>` → GBK 的顺序判断。GBK 页面不会乱码，但也不保证所有古董编码都认得。
- 内容里的站内链接不会桥接到 Obsidian —— 一律走系统浏览器。桥接需要 `postMessage` 加路径反查，脚本关闭时根本跑不起来。

## 让 Agent 维护知识库

1. 把 [HTML Frame 维护 Skill](skills/html-frame-maintenance/SKILL.md) 复制到目标库的 `.agents/skills/html-frame-maintenance/SKILL.md`。
2. 把 [HTML Frame 指令块](skills/html-frame-maintenance/AGENTS.snippet.md) 连同起止标记合入库根 `AGENTS.md`。已有旧版 HTML Frame 小节时，用指令块替换该小节。

更新时从仓库复制这两个源文件的内容。库根 `AGENTS.md` 中只替换 `html-frame-maintenance:start` 和 `html-frame-maintenance:end` 标记之间的区块（含标记）。

## 开发

```bash
npm install
npm run dev            # 监听构建
npm run build          # tsc + esbuild
npm test               # vitest 单测
npm run gen-vault      # 生成 test-vault/sandbox 样例库
npm run test:e2e       # CDP 端到端（需要本机装 Obsidian）
npm run guard          # 检查 src/ 里没有 node/electron 静态导入
npm run check          # guard + build + test
npm run deploy -- <库名>   # 部署到本机某个库的 .obsidian/plugins/html-frame
```

### 本地部署与重载

部署脚本为每个目标库的旧产物创建独立备份目录，并用 SHA-256 核对新文件。已打开目标库时，重载插件后才会使用新文件。Obsidian CLI 已启用且库名唯一时，可以在终端重载并检查启用状态。

```bash
obsidian vault="<库名>" plugin:reload id=html-frame
obsidian vault="<库名>" plugin id=html-frame
```

第一条应返回 `Reloaded: html-frame`，第二条用于确认 `enabled` 为 `true`。CLI 不可用或存在同名库时，打开目标库，在第三方插件设置中关闭再启用 HTML Frame。Windows 上的 `--restart` 会强制结束所有 Obsidian 窗口。

维护时可查阅[设计记录](docs/adr/)、[术语表](GLOSSARY.md)和[排障经验](docs/agent-lessons.md)。
