# ADR-0001：用 iframe srcdoc 承载内容，而不是 Shadow DOM 或直插 DOM

- 状态：已采纳
- 日期：2026-11-30

## 背景

要把一份完整的 HTML 文件显示在笔记里，有三条路：

1. `iframe[srcdoc]`：内容运行在独立的浏览上下文里，有自己的文档、样式和滚动范围。脚本权限由沙箱设置控制。
2. Shadow DOM：把内容塞进 shadow root。能自动撑高、能继承宿主字体，但 `html` / `body` 选择器失效，`@media` 按宿主视口求值、不按卡片宽度。
3. 直接插进 DOM：最省事，但文件里的 `*`、`body`、`h1` 会污染整篇笔记，脚本能直接操作 Obsidian 的界面。

被嵌入的真实页面里就有 `:root` 自定义属性、`@media (max-width: 520px)`、`@media print` 和 `width: min(920px, 100%)`。这三样在 Shadow DOM 里全部失效，版式会直接塌掉。

## 决策

嵌入目标是库内 HTML 文件，通过 `srcdoc` 将内容写入 `iframe`。文件引用的资源仍可能发起请求，详见[网络访问说明](../../README.zh-CN.md#网络访问)。

- 文件内容读取用 `vault.readBinary` → `TextDecoder`，再解析 HTML 注入 `<base href>`（指向 `getResourcePath(file)`），让相对引用的图片、字体、`@import` 能解析。
- 默认沙箱保留 `allow-same-origin` 供父文档测高，禁止执行脚本。脚本授权后的沙箱见 [ADR-0018](0018-html-script-permission.md)。
- 不注入 Obsidian 的配色或 CSS 变量，文件的配色由文件自己决定；宿主配色通过 `prefers-color-scheme` 提供给页面（见 ADR-0005）。

## 为什么 sandbox 必须留 `allow-same-origin`

`sandbox` 不带 `allow-same-origin` 时，iframe 得到的是不透明源（opaque origin），对父窗口而言等同跨域，`iframe.contentDocument` 直接返回 `null`。

而 ADR-0003 的自动测高**必须**读 `contentDocument.documentElement.scrollHeight`。两条约束直接冲突。

取舍如下：

| sandbox 值 | 能测高 | 内容可执行 JS | 内容能碰宿主 |
| --- | --- | --- | --- |
| 保留 `allow-same-origin`，省略 `allow-scripts`（本方案） | 是 | 否 | 否 |
| `allow-scripts allow-popups`（单独授权后） | 否 | 是 | 否 |
| `allow-scripts allow-same-origin` | 是 | 是 | **是** |

同时启用 `allow-scripts` 和 `allow-same-origin` 会允许嵌入页脚本访问同源宿主。卡片与展开查看器根据授权选用同一套沙箱规则。

## 后果

- **高度不再自动**：iframe 没有内在高度，必须显式测量并赋值。这是引入成本最高的一条，见 ADR-0003。
- `position: fixed` 的元素会被裁在 iframe 视口内，不会浮到笔记上方。这是隔离的必然代价。
- 打印 / 导出 PDF 时，iframe 内容跨页会截断；需要在样式里给 `@media print` 留出说明，而不是假装支持。
- iframe 有独立的 `document` 和 `window`。同源页面可以访问相同的源存储，脚本访问边界取决于沙箱配置。
- 不会用 Shadow DOM 作为替代方案：两种隔离方式并存会让样式调试变成猜谜，且自动撑高的收益被 `@media` 失效抵消。
