# ADR-0012：样式表必须内联，不能依赖外链

- 状态：已采纳（**取代初版结论** —— 初版判断「`<base href>` 足够、不需内联」已被真机实验推翻）
- 日期：2026-11-30

## 背景

HTML 文件里的样式有两种写法：外链 `<link rel="stylesheet" href="./x.css">`，或 `<style>` 里的 `@import url("./x.css")`。

初版判断是：srcdoc 继承父文档 CSP，而 `style-src` 含 `'self'`，`getResourcePath()` 返回 `app://<随机串>/…`，同前缀应被 `'self'` 覆盖，因此外链可用、不必内联。

**M0 真机探针推翻了这一判断。** 实测：同一份 HTML、同一 sandbox、同一 `<base href>`，外链样式表全部不生效（`border: 0px`、`@import` 的 `color` 保持默认），浏览器日志明确报：

```
Loading the stylesheet 'app://<rand>/.../probe.css' violates the following
Content Security Policy directive: "style-src 'unsafe-inline' 'self' https://fonts.googleapis.com".
```

原因：`app:` 由 `protocol.registerFileProtocol` 注册，属自定义协议，Chromium 不把它纳入 `'self'` 匹配（等价于 opaque origin）。同源判断对外链样式表不生效。旁证：读 `styleSheets[0].cssRules` 抛 `SecurityError`。

但 `fetch("app://<rand>/.../probe.css")` 从渲染进程返回 `ok: true, status: 200, content-type: text/css`。内容取得到，只有 `<link>` 这条路被封。

## 决策

**M1 必须实现样式表内联。** `buildFrameDocument` 变成异步函数，流程：

1. 用 `DOMParser` 解析 HTML
2. 对每个 `<link rel~="stylesheet">`：`fetch(href 按 base 解析后的绝对 URL)` → 取文本 → 递归展开其中的 `@import`（深度上限 4）→ 用该 CSS 文件自身的绝对 URL 重写相对 `url(...)` → 生成 `<style>` 替换原 `<link>`
3. 对每个 `<style>`：同样展开 `@import`，相对 `url()` 按 HTML 的 base 重写
4. 单个资源拉取失败时**静默保留原标签**（反正也不生效），不阻断卡片渲染
5. 最后注入 `<base href="<getResourcePath(file)>">`、给 `<a>` 补 `target="_blank"` + `rel="noopener noreferrer"`、序列化

## 为什么 `url()` 要按 CSS 自身 URL 重写

实测：`assets/sub/deep.css` 里写 `url(../probe.png)`。按 css 自身 URL 重写后得到 `app://<rand>/.../vault/assets/probe.png`，背景图正常加载。若不重写，`../probe.png` 会按 html 的 base 解析成 `vault/probe.png`（不存在）。

## 不做的

- 不挂 stylesheet 的 MutationObserver 处理增量样式。HTML 是静态文件，改了就整体重读重绘（ADR 变更监听），没有增量场景。
- 不处理 `<link rel="preload" as="style">` 这类非应用型 link。
- 不内联图片与字体：主 CSP 没有 `img-src`/`font-src` 限制，`app://` 下的图片能直接加载（实测 `naturalWidth: 40`）。

## 后果

- `buildFrameDocument` 从纯字符串函数变成**异步**函数（有 IO）。接缝 B 的测试需要能 mock `fetch`，或在 jsdom 里注入假的 fetch 实现。
- 渲染卡片多了一次异步等待。读取文件本身已是异步（`readBinary`），两者可以并行：先 `readBinary` 拿 HTML，解析出 link 列表后**并行** fetch 所有样式表，再统一序列化。
- 内联后样式表体积可能变大（重复的 @import 会被展开多次）。不缓存，单文件场景下可忽略。
- 失败静默降级意味着「样式没生效」时用户看不到错误。调试日志开关打开时输出 warning，便于排查。
