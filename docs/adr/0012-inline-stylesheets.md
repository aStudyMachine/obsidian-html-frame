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

**M1 必须实现样式表内联。** `buildFrameDocument` 变成异步函数，当前流程：

1. 用 `DOMParser` 解析 HTML；检测是否含可执行脚本（供脚本授权提示），补全缺失的 `head` / `body`
2. 归一化文档声明的字符集（`<meta charset>` 与 `Content-Type` 改为 `utf-8`）——字节已按嗅探结果解码，不归一化会被浏览器二次乱码，见 [ADR-0013](0013-encoding-sniffing.md)
3. 移除 `<meta http-equiv="refresh">`；移除作者原有 `<base>` 后注入唯一 `<base href="<getResourcePath(file)>">`
4. 对每个 `<link rel~="stylesheet">`：用注入的资源加载器取文本（href 按 base 解析成绝对 URL；远程资源走 Obsidian `requestUrl`，库内资源走 vault adapter，见 [ADR-0020](0020-resource-loading-via-host-api.md)）→ 递归展开其中的 `@import`（深度上限 8，按**当前导入链祖先链**判环：只拦祖先链上的循环引用，菱形依赖与不同条件重复引用各自独立展开）→ 用该 CSS 文件自身的绝对 URL 重写相对 `url(...)` → 生成 `<style>` 替换原 `<link>`
5. 对每个 `<style>`：同样展开 `@import`，相对 `url()` 按 HTML 的 base 重写
6. 单个资源拉取失败时静默保留原标签（反正也不生效），不阻断卡片渲染；通过 `onError` 交给调试日志
7. 改写页内锚点、加固链接（规则与顺序见 [ADR-0019](0019-srcdoc-base-and-anchors.md)），保留原文档 doctype 后序列化

注入 `<base>` 与链接加固的理由、页内锚点处理已移至 [ADR-0019](0019-srcdoc-base-and-anchors.md)。

资源获取的通道（远程 `requestUrl`、库内 vault adapter、不静态导入 node/electron 模块）由 [ADR-0020](0020-resource-loading-via-host-api.md) 统一约定；本文中的 `fetch` 描述的是「按 base 解析绝对 URL 后取回文本」这一步语义，不再指浏览器全局 `fetch`。

### `@import` 与 `url()` 的处理细节

- **独立祖先链**：每个 `<link>` 以自身 URL 作为初始祖先链（拦自引用），每个 `<style>` 从空祖先链开始，多个标签之间不共享去重集合。
- **条件嵌套顺序**：`@import "x.css" layer(a) supports(display: grid) screen;` 按 CSS 语义包成 `@layer a { @supports (display: grid) { @media screen { … } } }`（`layer` 最外、`supports` 居中、`media` 最内）。
- **扫描区间而非裸正则替换**：单次扫描区分代码、注释、字符串、`url()` 区间；`@import` 只识别代码区的语句（语句前非空白字符为开头/`;`/`{`/`}`），展开时按 `[start, end)` 切片拼接，不用 `String.replace(raw, css)`（避免重复 `@import` 错位与 `$&`/`$'` 等替换模式被二次解释）。
- **`url()` 重写范围**：只重写 `url()` 区间里的相对地址，跳过 CSS 注释与 `content: "url(...)"` 等普通字符串，保留 `url(#id)`、`data:`、`blob:`、`https?:`、`app:`、`file:`、`//`、`/` 前缀。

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
- 失败静默降级意味着「样式没生效」时用户看不到错误。调试日志开关打开时由 `onError` 输出 warning，便于排查。
