# HTML Frame

[English](README.md)

在 Obsidian 笔记里嵌入一份 HTML 文件，并让它按自己的样式渲染。

![Obsidian 笔记正文中嵌入了一张带 HTML 原有样式的报告卡片](docs/screenshots/html-report.png)

```markdown
![[report.html]]
![[report.html|800]]
![[report.html|800x600]]
![[report.html|width: 100%; height: 700px]]
```

阅读视图与实时预览里都是一张卡片：内容跑在 `iframe` 里，不会被笔记的 CSS 影响，也不会影响笔记。

## 主要功能

- **渲染库内 HTML 和 CSS**。相对资源路径按 HTML 文件的位置解析，CSS 中的相对路径按样式表自身的位置解析。
- **远程与库内资源都由 Obsidian 加载**。远程资源走 Obsidian 的 `requestUrl`，库内资源走 vault adapter。
- **单独调整某个嵌入的尺寸**。用卡片工具条或直接编辑嵌入语法，同一个文件在不同位置可用不同尺寸。
- **在卡片上操作文件**。刷新、编辑源码、在浏览器打开，或复制路径。也可在 Obsidian 中展开为可调整大小的查看器。
- **自定义卡片外观**。可调整默认宽高、边框、圆角、留白和背景，在设置页预览。

## 安装

HTML Frame 适用于**桌面版 Obsidian 1.15.0 及以上**。上架社区目录后，可在 **设置 → 第三方插件 → 浏览** 搜索 **HTML Frame**，安装后启用。

手动安装时，从 [GitHub Releases](https://github.com/aStudyMachine/obsidian-html-frame/releases) 下载以下三个文件：

1. 把 `main.js`、`manifest.json`、`styles.css` 放进 `<你的库>/.obsidian/plugins/html-frame/`。
2. 设置 → 第三方插件 → 关闭安全模式 → 启用 **HTML Frame**。
3. 如果已启用 Embed HTML，先禁用它，再重新打开笔记。检测到 Embed HTML 启用时，HTML Frame 会暂停接管嵌入并提示冲突。

## 用法

在笔记里嵌入：

```markdown
![[report.html]]
```

路径规则与 Obsidian 的其他嵌入一致：写库内路径，或只写文件名（全库唯一时）。

想体验上面的效果，可以把示例 [report.html](docs/examples/report.html) 复制到库内，再用 `![[report.html]]` 嵌入。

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

路径里带 `#锚点` 或 `?查询`（如 `![[a.html#top]]`）时，插件按 `a.html` 查找文件、匹配事件和复制路径，`#top` 只保留在嵌入引用里供尺寸写回定位；页面加载完成后，卡片会自动滚动到 `#锚点` 指向的位置（卡片内点击页内链接的滚动见下文「限制」）。

## 卡片上能做什么

工具条默认常显，位于卡片边框上方。

| 工具条项目 | 作用 |
| --- | --- |
| 文件名 | 显示嵌入文件的名称 |
| 在浏览器中打开 | 用系统默认浏览器打开 |
| 展开查看 | 在 Obsidian 浮层中打开 HTML |
| 调整尺寸 | 修改笔记中当前卡片的宽度和高度 |
| 更多（⋯） | 刷新、编辑源码（可用时）、复制路径 |

「刷新」会重新读取文件，新内容准备好后替换当前卡片内容。「编辑源码」会在当前标签页用 Obsidian 的源码模式打开 HTML 文件。

展开查看器铺满视口，四边四角都能拖动改大小，`Esc`、点遮罩、右上角 × 三种方式关闭。

## 设置

| 项目 | 默认 | 说明 |
| --- | --- | --- |
| 界面语言 | 跟随 Obsidian | 在「通用」中可手动选择中文或 English |
| 默认宽度 | 铺满笔记 | 可选稍窄或自定义。笔记中为单张卡片指定的宽度优先 |
| 卡片高度上限 | 标准（窗口高度的 70%） | 可选紧凑、高一些或自定义。内容超过上限时在卡片内滚动 |
| 卡片最小高度 | `120px` | 加载时预留空间，内容较少时也保持此高度 |
| 外观模式 | 跟随 Obsidian 主题 | 可选无边框，或自定义边框、圆角、留白和背景颜色。设置页实时预览，选择「自定义」后展开自定义样式子面板 |
| 自动隐藏卡片工具条 | 关闭 | 开启后在鼠标悬停卡片或键盘聚焦工具条时显示。触屏上始终显示 |

卡片尺寸在**卡片尺寸**组，卡片样式在**卡片外观**组。**渲染与交互**组可管理脚本权限和工具条显隐，也可设置滚动到卡片附近时再加载（默认开启）。展开**进阶**可设置 HTML 文件大小上限（默认不限）、调试日志（默认关闭），以及安装或更新 Agent Skill。切回「自定义」会恢复已保存的卡片外观。

设置页使用 Obsidian 的声明式设置 API（`getSettingDefinitions`），所有设置项都会出现在 Obsidian 自带的设置搜索里。在设置搜索框输入「高度」「脚本」「边框」等关键词，即可直接跳到对应设置项。分组标题为：通用 / 卡片尺寸 / 卡片外观 / 渲染与交互 / 进阶。

## 安全说明

JavaScript 默认关闭。卡片或展开查看器检测到 JavaScript 时会显示「为此文件启用」。点击后，插件允许当前版本的 HTML 执行脚本。同一个库里的其他文件分别授权，修改 HTML 后也需要重新确认。关闭**渲染与交互**组中的「允许 HTML 执行脚本」会立即停止脚本并清空已有授权。

启用脚本前请确认你信任该 HTML 和它加载的内容。脚本在独立的 iframe 中运行。启用脚本的卡片使用指定高度，未指定时使用库内卡片高度上限。需要浏览器存储、表单提交或其他受沙箱限制的功能时，可通过工具条在系统浏览器中打开。

内容中的普通 `<a>` 链接在解析阶段被补上 `target="_blank"` 与 `rel="noopener noreferrer"`。页内锚点（`#...` 或指向当前文件的 `file.html#...`）保留在卡片内滚动，不补 `target="_blank"`。该改写只处理静态 HTML；脚本运行时动态插入的锚点不会被自动改写，可在脚本里调用 `scrollIntoView()` 或写 `about:srcdoc#...`。

**不支持的**：打印 / 导出 PDF。打印时卡片显示一行提示，让读者用外部打开看。iframe 的内容排版与纸面无关，强行打印只会出乱码式的截断。

## 网络访问

HTML Frame 没有遥测或自有服务器。渲染时如果嵌入文件引用远程样式表、图片、字体或其他资源，插件统一交给 Obsidian 的 `requestUrl` 获取，绕过浏览器 CORS 限制并遵循 Obsidian 自身的网络策略；库内资源（`app://` 与 `file://` 协议）则通过 vault adapter 读取，不再直接调用 Node / Electron 的网络与文件 API。Obsidian 的网页渲染器仍可能按文件写明的地址向对应服务发起请求。希望离线阅读时，请将这些资源保存在库内，并使用相对路径引用。

## 明暗主题

插件不覆盖文件自己写的颜色 —— 文件的配色是作者的意图。宿主配色通过 `prefers-color-scheme` 提供给页面，原生控件与滚动条默认跟随宿主环境。

想让内容跟着明暗切换，在 html 里自己写：

```css
:root { --ink: #1a1a1a; --paper: #fff; }
@media (prefers-color-scheme: dark) {
  :root { --ink: #e8e8e8; --paper: #1c1c1c; }
}
```

## 限制

- 只接管 `![[xxx.html]]` 这种**文件嵌入**。行内反引号包裹的 HTML、远程 URL 都不处理。
- 外链样式表读回来内联（远程走 `requestUrl`，库内走 vault adapter），`@import` 递归处理（深度上限 8，只拦当前导入链上的循环引用，重复引用与不同条件各自展开）。`url()` 按**样式表自身的 URL** 重写，所以 `../img/a.png` 能正确解析。
- 文件编码按 BOM → HTML 里声明的 `<meta charset>` → UTF-8 严格解码 → GBK 的顺序判断。GBK 页面不会乱码，但也不保证所有古董编码都认得。
- 内容里的普通链接由系统浏览器打开；页内锚点（`#...` 或指向当前 HTML 文件的 `file.html#...`）在卡片内滚动，脚本动态插入的锚点需自行调用 `scrollIntoView()` 或使用 `about:srcdoc#...`。
- 相对地址以 HTML 文件所在位置为基准（文档保留唯一 `<base>`）。根相对 `/...` 与协议相对 `//...` 不会按库根或 HTTPS 解析，而是沿用 `app://` 协议语义；建议使用相对路径或完整的 `https://` 地址。`<meta http-equiv="refresh">` 会被移除，避免卡片自行导航离开。

## 让 Agent 维护知识库

打开 **设置 → HTML Frame → 进阶**，在 **安装或更新 Agent Skill** 一栏点击 **预览安装**，核对当前库、目标路径和内容。如果已有的 `.agents/skills/html-frame-maintenance/SKILL.md` 与预览不同，弹窗会显示 **覆盖安装**，手工安装的旧版也适用。

勾选写入库根 `AGENTS.md` 后，每次安装都会按当前 HTML Frame 界面语言预览 Skill 指令。已有 HTML Frame 标记块与预览不同时，点击 **覆盖安装** 会原位替换这一段，文件中的其他内容原样保留。

也可以手动复制维护 Skill 和带起止标记的中文或英文指令块。如果之前手动添加过没有标记的 HTML Frame 小节，可以先给它补上起止标记，避免安装时再追加一段。 [维护 Skill](skills/html-frame-maintenance/SKILL.md) · [中文指令块](skills/html-frame-maintenance/AGENTS.snippet.zh-CN.md) · [英文指令块](skills/html-frame-maintenance/AGENTS.snippet.md)

## 开发

开发环境建议使用 Node.js 24。运行 `npm run gen-vault` 后，可在 Obsidian 打开生成的 `test-vault/sandbox` 体验示例。维护者可参考[发版与上架流程](docs/obsidian-community-release.md)。

```bash
npm ci
npm run dev            # 监听构建
npm run build          # tsc + esbuild
npm test               # vitest 单测
npm run gen-vault      # 生成 test-vault/sandbox 样例库
npm run test:e2e       # CDP 端到端（需要本机装 Obsidian）
npm run test:e2e -- --only=settings --strict   # 迭代时只跑设置页用例
npm run guard          # 检查 src/ 里没有 node/electron 静态导入
npm run lint           # ESLint（eslint-plugin-obsidianmd）
npm run check          # guard + lint + build + test
npm run deploy -- <库名>   # 部署到本机某个库的 .obsidian/plugins/html-frame
npm run deploy -- <库名> --css-only   # 仅更新 styles.css，跳过测试和构建
npm run deploy -- <库名> --no-check   # 跳过测试和构建，只拷现有产物
npm run probe -- --vault <库名> --note <库内路径>   # 在真实库里定位某块留白是谁给的
```

### 留白与边距定位

`npm run probe` 在真实库里打开指定笔记，把目标元素到编辑器的整条盒模型链打出来：每层的 rect / margin / padding / border、相邻两层的间距是谁给的、间距里命中哪个元素、上方最近的正文块有多远。调整卡片留白前先跑一次，不必靠猜。

```bash
# 目标默认是卡片；换选择器就量别的元素
npm run probe -- --vault Vault --note "路径/笔记.md" --selector ".html-frame-toolbar button"

# 注入一份样式再量一次，对比改前改后
npm run probe -- --vault Vault --note "路径/笔记.md" --css "旧样式=.html-frame-card{margin-top:0.5em!important}"

# 顺手截图（临时目录外另存），或只要 JSON 给别的脚本消费
npm run probe -- --vault Vault --note "路径/笔记.md" --shot probe.png --json
```

探针跑的是**工作区当前构建**（先 `npm run build`）；加 `--deployed` 则量库里已装的那份。

### 本地部署与重载

部署脚本默认执行单测和构建，为每个目标库的旧产物创建独立备份目录，并用 SHA-256 核对新文件。只调整样式时用 `--css-only` 仅同步 `styles.css`（自动跳过测试和构建）；刚跑过 `npm run check` 或已手动构建时用 `--no-check`，避免重复构建和单测。开发迭代按改动范围只跑相关 e2e 用例，全量 `npm run test:e2e -- --strict` 在每个提交或交付批次最多跑一次，分层规则见仓库根目录的 `AGENTS.md` 测试段。已打开目标库时，重载插件后才会使用新文件。Obsidian CLI 已启用且库名唯一时，可以在终端重载并检查启用状态。

```bash
obsidian vault="<库名>" plugin:reload id=html-frame
obsidian vault="<库名>" plugin id=html-frame
```

第一条应返回 `Reloaded: html-frame`，第二条用于确认 `enabled` 为 `true`。CLI 不可用或存在同名库时，打开目标库，在第三方插件设置中关闭再启用 HTML Frame。Windows 上的 `--restart` 会强制结束所有 Obsidian 窗口。

维护时可查阅[设计记录](docs/adr/)、[术语表](GLOSSARY.md)、[排障经验](docs/agent-lessons.md)和[发版与上架流程](docs/obsidian-community-release.md)。

[更新记录](CHANGELOG.md) · [问题反馈](https://github.com/aStudyMachine/obsidian-html-frame/issues) · [MIT 许可证](LICENSE)
