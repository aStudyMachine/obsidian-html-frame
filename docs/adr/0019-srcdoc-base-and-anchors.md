# ADR-0019 保留 base，仅改写 srcdoc 页内锚点

- 状态：已采纳
- 日期：2026-12-15

## 背景

`srcdoc` 文档的 document URL 是 `about:srcdoc`，但 document base URL 继承父页面地址。ADR-0012 注入的 `<base href="<getResourcePath(file)>">` 负责让相对图片、脚本、样式、根相对路径以及 `file.html#x` 等按 HTML 文件地址解析。

卡片里的目录锚点 `<a href="#sum">结论</a>` 点击后没有滚动。原因有两层：

- `<base href>` 会让 fragment-only 链接按 base URL 解析，`#sum` 变成 `app://.../file.html#sum`，不再是当前文档内的跳转；
- `hardenLinks` 又给所有 `<a>` 补了 `target="_blank"`，点击变成弹窗或被沙箱拦下。

只删除 `<base>` 虽然能让 `about:srcdoc#x` 生效，但会把相对地址解析交给浏览器默认的 srcdoc base URL（父页面 `app://obsidian.md/index.html`），迫使插件维护静态 URL 属性清单（`src`、`srcset`、`poster`、`style`、`<template>`、CSS `url()` 等），容易漏项。真机探针同时确认：

- 带 `<base>` 时，把锚点显式写成 `about:srcdoc#target` 仍会在当前 iframe 滚动（`scrollTop` 0 → 1038，目标进入视口，`location.hash === "#target"`）；
- SVG `<use href="#dot">` 在带 `<base>` 时正常渲染；
- 已授权脚本使用不透明源沙箱，`app://` 的 `fetch` 与图片会被拦截（相对、绝对地址结果相同），该场景不能作为 base 的验收依据，base 仍服务于静态同源卡片与基础地址语义。

## 决策

1. 保留唯一 `<base href="<getResourcePath(file)>">`，移除作者原有 `<base>` 后插到 head 首位。
2. 不改写普通相对 URL，不再维护 URL 属性白名单；`<style>` 内无 `@import` 的 `url()` 也不需要额外重写。
3. 只对 `<a>` / `<area>` 的 `href` 与 `xlink:href` 做页内锚点收敛：
   - `#x` 改写为 `about:srcdoc#x`；
   - 指向当前文件的 `file.html#x` 改写为 `about:srcdoc#x`；
   - 页内锚点不补 `target`/`rel`；
   - 外部与相对链接继续补 `target="_blank"` 与 `rel="noopener noreferrer"`；
   - `javascript:` 链接保持 `target="_self"`。
4. 移除 `<meta http-equiv="refresh">`，避免卡片内的自导航绕过链接加固。
5. 由已授权脚本运行时动态插入的 `<a href="#x">` 不经过静态改写；脚本应直接调用 `scrollIntoView()` 或写 `about:srcdoc#x`。
6. 根相对 `/...` 与协议相对 `//...` 跟随 base URL 的 `app://` 语义解析，不指向库根或 HTTPS；文档建议使用相对路径或完整 `https://` 地址。

## 嵌入锚点的自动滚动

嵌入语法里的 `#锚点`（如 `![[report.html#summary]]`）在解析文件路径时被剥掉，但锚点本身被保留下来。卡片和展开查看器在 iframe `load` 事件之后，按锚点在 iframe 文档内查找目标元素（`getElementById`，找不到时退回 `getElementsByName`），并调用 `scrollIntoView({ block: "start" })` 滚动到该位置。

这与本页内锚点改写是两件事：

- 改写（`#x` → `about:srcdoc#x`）解决**点击**页内链接时的跳转；
- 自动滚动解决**打开卡片时**定位到笔记指定的章节。

因此 `![[report.html#summary]]` 在页面加载完成后会自动滚动到 `summary` 章节；锚点不存在时静默保持原位置，不影响卡片渲染。

## 后果

- `<base>` 是相对地址解析的唯一机制，不能为了绕开单个 URL 问题移除它；需要改 URL 行为时先列出它覆盖的路径矩阵。
- URL 行为契约固定在 `tests/render/iframe.test.ts`（唯一 base、相对资源交给 base、锚点改写、外链加固、meta refresh 移除），真实浏览器行为由 `reading-view` 与 `embed-urls` E2E 验证。
- 页内目录、`:target` 样式与静态 SVG fragment 引用正常工作；外部链接行为不变。
- 嵌入语法里的 `#锚点` 在加载完成后自动滚动到对应章节；锚点找不到时静默保持原位置。
