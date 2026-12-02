# ADR-0011：iframe 必须用 createElement 创建，不能走 innerHTML

- 状态：已采纳
- 日期：2026-11-30

## 背景

Obsidian 在渲染笔记里的内联 HTML 时挂了一段 DOMPurify hook，专门规范 `HTMLIFrameElement` 的 `sandbox`：同源地址的 iframe 被强制降级为不含 `allow-same-origin` 的白名单（asar 里 `lMe = {...vle, "allow-same-origin": !1}`），只有跨源（http/https/file/app）才给完整白名单。

这段 hook 作用于 **Obsidian 自己渲染 Markdown 内联 HTML 的路径**。

## 决策

插件创建 iframe 一律用：

```ts
const frame = document.createElement("iframe");
frame.setAttribute("sandbox", FRAME_SANDBOX);
frame.setAttribute("srcdoc", doc);
```

**禁止**用 `el.innerHTML = "<iframe ...>"` 或 `insertAdjacentHTML` 插入 iframe，也禁止用 `createEl("iframe")` 之外会经过 innerHTML 解析的途径。

理由：`createElement` + `setAttribute` 这条路不过 DOMPurify hook，我们写的 `sandbox` 原样生效。走 `innerHTML` 则会被 sanitizer 摘掉 `allow-same-origin`，`contentDocument` 立即变成 `null`，自动测高整体失效 —— 而这个失效是静默的，不报错，只表现为「高度永远停在最小值」。

## 后果

- 卡片和展开查看器分别构造 iframe，共用 [`FRAME_SANDBOX`](../../src/render/iframe.ts)。权限的取舍见 [ADR-0017](0017-desktop-static-release.md)。
- 新增 iframe 属性时沿用 DOM API。保留 `allow-same-origin`，让父窗口可以自动测高。
