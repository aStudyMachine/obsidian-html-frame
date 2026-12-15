# ADR-0006：脚本执行是库级开关，默认关闭

- 状态：已被 [ADR-0017](0017-desktop-static-release.md) 取代
- 日期：2026-11-30

以下记录保留首次发布前的设计。0.1.0 移除了原库级脚本开关。0.1.2 起改为按文件版本授权，使用不透明源 iframe，见 [ADR-0018](0018-html-script-permission.md)。

## 背景

ADR-0001 定下了 `sandbox="allow-same-origin"`，因为不这么写就拿不到 `contentDocument`，自动测高（ADR-0003）无从谈起。

在这个前提下，`allow-scripts` 的取舍不再是「要不要跑 JS」，而是「要不要交出整个沙箱」：

- `allow-scripts` + `allow-same-origin` 同时存在时，iframe 与宿主同源。内容里的脚本可以读到 `parent.app`，可以遍历 `parent.document`，也可以把自己的 `sandbox` 属性删掉再重载。
- 也就是说，这两个 token 一起给，等于**没有沙箱**。不是「弱一点的沙箱」，是没有。

同时，内容里确实可能有需要脚本的场景（图表、仪表盘、可交互的演示）。

## 决策

脚本执行做成**库级开关，默认关闭**，适用于当前库中所有嵌入的 HTML。

- 关闭时 `sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"`，内容无法执行任何 JS。
- 开启时追加 `allow-scripts`。设置页「安全」区域在开关下显示常驻警示，说明嵌入的 HTML 可以访问 Obsidian 的界面与数据，只对完全信任的文件开启。
- 关闭时立即刷新笔记中的卡片并卸载仍有脚本权限的 iframe，随后保存设置。保留旧 iframe 的刷新策略见 [ADR-0003](0003-measured-height.md)。
- 开启期间，卡片工具条不额外加警示条。警示放在设置页而不是每张卡片上，因为一旦开启就是全局生效，逐卡提示会变成噪音。
- 不给逐引用的 `|scripts` token：语法成本高于收益，且会给用户「只给这一张开」的错误安全感 —— 沙箱失效是进程级的，不是卡片级的。

## 其他沙箱相关约束

- `allow-popups` 与 `allow-popups-to-escape-sandbox` 是为了让内容里的 `<a target="_blank">` 能在系统浏览器打开。没有 `allow-popups` 时，沙箱会静默拦下所有弹窗，链接点了毫无反应。
- 解析 HTML 时给所有 `<a>` 补 `target="_blank"` 和 `rel="noopener noreferrer"`。规则只有一条：**点链接就离开 Obsidian**。不做「站内链接用 Obsidian 打开」的桥接，那需要 `postMessage` + 路径反查，且在脚本关闭时根本跑不起来。页内锚点（`#x` 或指向当前文件的 `file.html#x`）例外，留在卡片 iframe 内滚动，见 [ADR-0019](0019-srcdoc-base-and-anchors.md)。
- 不设置 `allow-top-navigation`：内容不能把整个 Obsidian 窗口导航走。
- 不设置 `allow-forms`：表单提交会把 iframe 导航到响应页，卡片变白；没有表单需求的场景不值得为此放开。

## 后果

- 默认状态下，内容里的 `onclick`、`<script>`、`href="javascript:"` 全部无效。作者若依赖 JS，必须去设置里开启，且必须理解代价。
- 因为不给 `allow-forms`，内容里的 `<form>` 提交会被拦。文档里说明这一点，避免用户以为插件坏了。
- 未来若增加按文件授权，仍需要保留默认关闭和明确说明同源脚本权限的约束。
