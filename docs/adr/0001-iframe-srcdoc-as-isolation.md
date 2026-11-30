# ADR-0001：用 iframe srcdoc 承载内容，而不是 Shadow DOM 或直插 DOM

- 状态：已采纳
- 日期：2026-11-30

## 背景

要把一份完整的 HTML 文件显示在笔记里，有三条路：

1. `iframe[ srcdoc ]`：内容跑在独立的浏览上下文里，样式、脚本、滚动全部隔离。
2. Shadow DOM：把内容塞进 shadow root。能自动撑高、能继承宿主字体，但 `html` / `body` 选择器失效，`@media` 按宿主视口求值、不按卡片宽度。
3. 直接插进 DOM：最省事，但文件里的 `*`、`body`、`h1` 会污染整篇笔记，脚本能直接操作 Obsidian 的界面。

被嵌入的真实页面里就有 `:root` 自定义属性、`@media (max-width: 520px)`、`@media print` 和 `width: min(920px, 100%)`。这三样在 Shadow DOM 里全部失效，版式会直接塌掉。

## 决策

内容一律进 `iframe`，用 `srcdoc` 写入文件全文，不引入远程地址。

- 文件内容读取用 `vault.readBinary` → `TextDecoder`，再解析 HTML 注入 `<base href>`（指向 `getResourcePath(file)`），让相对引用的图片、字体、`@import` 能解析。
- `sandbox="allow-same-origin"`，**不给 `allow-scripts`**。理由见下节：`allow-same-origin` 是测量高度的前提，而只要不给 `allow-scripts`，内容里没有任何 JS 能跑，同源也拿不到宿主对象。
- 设置 `color-scheme` 跟随 Obsidian 的明暗，保证表单控件与滚动条不刺眼（见 ADR-0005）。

## 为什么 sandbox 必须留 `allow-same-origin`

`sandbox` 不带 `allow-same-origin` 时，iframe 得到的是不透明源（opaque origin），对父窗口而言等同跨域，`iframe.contentDocument` 直接返回 `null`。

而 ADR-0003 的自动测高**必须**读 `contentDocument.documentElement.scrollHeight`。两条约束直接冲突。

取舍如下：

| sandbox 值 | 能测高 | 内容可执行 JS | 内容能碰宿主 |
| --- | --- | --- | --- |
| `allow-same-origin`（本方案） | 是 | 否 | 否 |
| 空（不给任何 token） | 否 | 否 | 否 |
| `allow-scripts allow-same-origin` | 是 | 是 | **是** |

中间那行是「安全但没法用」，最后一行是「能用但不安全」。第一行同时满足两个需求，所以默认取它。

`allow-scripts` 与 `allow-same-origin` 同时出现时，沙箱基本失效：内容与宿主同源，可以拿到 `parent.app`，也可以把自己的 `sandbox` 属性拆掉。因此**脚本执行必须是显式开关**，且开启时界面要说明这一后果（见第二轮决策）。

## 后果

- **高度不再自动**：iframe 没有内在高度，必须显式测量并赋值。这是引入成本最高的一条，见 ADR-0003。
- `position: fixed` 的元素会被裁在 iframe 视口内，不会浮到笔记上方。这是隔离的必然代价。
- 打印 / 导出 PDF 时，iframe 内容跨页会截断；需要在样式里给 `@media print` 留出说明，而不是假装支持。
- 内容里的 `document`、`window`、`localStorage` 都是 iframe 自己的，与宿主互不可见 —— 这正是需要的。
- 不会用 Shadow DOM 作为替代方案：两种隔离方式并存会让样式调试变成猜谜，且自动撑高的收益被 `@media` 失效抵消。
