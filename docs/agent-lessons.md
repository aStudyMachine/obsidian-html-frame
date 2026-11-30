# Agent 教训

跨会话复用的踩坑记录。每条格式：现象 → 根因 → 对策。

## 1. Obsidian 宿主行为

### 1.1 实时预览里 `.internal-embed` 是 widget 根 DOM，不能 `replaceWith`

**现象**：按阅读视图的做法替换掉 `.internal-embed` 后，卡片后文被压住、自动测高失效。

**根因**：`Hx.initDOM` 返回的 `containerEl` 就是 widget 交给 CodeMirror 的 DOM，`resizeWidget` 的 `ResizeObserver` 观察的也是它。换掉之后 CodeMirror 量不到高度，退回 `estimatedHeight = 100`；观察游离节点也收不到回调。

**对策**：实时预览保留根节点，往里挂一个 host div，卡片放 host 里，其余子节点靠**父级类选择器**隐藏（官方之后还会异步追加节点，一次性给子节点加类盖不住）。

### 1.2 实时预览的 `.internal-embed` 自带 click → openFile，单击卡片会换笔记

**现象**：实时预览里点卡片边框或工具条空白处，当前笔记被换成 html 源码。

**根因**：`html` 没有 embed creator，走 `UN`（file-embed）分支，它在 widget 根上注册了 `containerEl.addEventListener("click", (n) => app.workspace.getLeaf(X.isModEvent(n)).openLinkText(ctx.linktext, ctx.sourcePath))`。卡片是同一 widget 的子节点，事件冒泡就命中；普通单击 `getLeaf(false)` 拿当前 leaf，直接替换宿主笔记。

**取证**：`DOMDebugger.getEventListeners` 读 `.internal-embed` 上有三条 click/mousedown，handler 描述里能看到 `openLinkText`。

**对策**：建完 host 立刻 `host.addEventListener("click", (event) => event.stopPropagation())`。挂 host 不挂 widget 根 —— 挂在根上会把官方监听一起挡掉，隐藏的原生节点连点击都没有了。

### 1.3 `registerExtensions` 对已占用的扩展名直接 throw

**现象**：`onload` 整个失败，插件其它功能全不生效。

**根因**：`app.viewRegistry.registerExtensions` 发现 `html` 已被占用时抛 `Attempting to register an existing file extension "html"`。装过 Embed HTML 的库必然占用 `html` 与 `htm`。

**对策**：这一步放在 `onload` 第一件事并整体 try/catch，失败只把 `canEditSource` 置 false（少一个「编辑源码」按钮），不阻断渲染。

### 1.4 `showInFolder` 在 App 上，不在 fileManager 上

**现象**：降级卡片的「定位文件」点了没反应，或者 tsc 报 `fileManager.showInFolder` 不存在。

**根因**：`obsidian.d.ts` 里 `fileManager` 没有这个方法；实现是 `app.showInFolder(path)`（asar 里 `showInFolder(t){if(!S.isDesktopApp)return;...}`）。

**对策**：`(app as unknown as { showInFolder?: (path: string) => void }).showInFolder?.(path)`。

### 1.5 Modal 挂在**活跃窗口**上，多窗口模式下找不到

**现象**：`new Modal(app).open()` 之后主窗口里 `querySelector('.xxx-modal')` 是 null，但 `modalEl` 明明创建了。

**根因**：这台机器的 Obsidian 把「设置」开成了独立窗口（popout）。`Modal.open()` 挂到当前活跃窗口的 `document.body`，而 CDP 连的是 `index.html` 那个 target。

**对策**：e2e 里先 `closePopouts(port)` 关掉非 index 页面（`/json/close/<id>`），再操作。诊断时可以打印 `/json/list` 看有几个 page target，以及谁 `hasFocus`。

### 1.6 窗口 minimize 之后 Chromium 停止布局

**现象**：e2e 里之后新打开的笔记，卡片量到 `0×0`，`.markdown-preview-view` 存在但 `getClientRects()` 全 0。

**根因**：`visibilityState === "hidden"` 时渲染管线不再推进布局（顺带一提，`Page.captureScreenshot` 也一律超时）。

**对策**：不要 minimize。用 `win.setSkipTaskbar(true); win.setOpacity(0); showInactive()` —— 用户看不见，布局照常计算。e2e 夹具里封装成 `hideWindow(page)`。

### 1.7 CSP 拦 `app://` 下的外链样式表

**现象**：html 里 `<link rel="stylesheet" href="./a.css">` 不生效，内容是一片裸文本。

**根因**：主窗口 meta CSP 是 `style-src 'unsafe-inline' 'self' https://fonts.googleapis.com`。`app:` 由 `protocol.registerFileProtocol("app", …)` 注册，Chromium 不把自定义协议算进 `'self'`（等价 opaque origin）。控制台原文：`Loading the stylesheet 'app://<rand>/.../a.css' violates the following Content Security Policy directive: "style-src 'unsafe-inline' 'self' https://fonts.googleapis.com".`

**注意**：`fetch("app://…/a.css")` 是**能拿到内容的**（200 + `text/css`），图片也不受影响。所以唯一可行路径是「fetch 回来内联成 `<style>`」。

**对策**：`buildFrameDocument` 里把所有 `<link rel=stylesheet>` fetch 回来塞进 `<style>`；`@import` 递归内联，`url()` 按样式表自身 URL 重写。

### 1.8 `contentDocument` 在 `allow-same-origin` 下可访问，但测高要小心容器高度

**现象**：iframe 高度为 0 时读 `scrollHeight`，量到的是内容真实高度（280），不是 0。

**根因**：`srcdoc` 文档在 iframe 里布局时，视口高度等于 iframe 高度；内容 `height:100vh` / `flex:1` 这类反向依赖容器高度的布局，会在容器塌缩后量出错误值。

**对策**：测高前把 iframe 临时设成 0 高度再读 `documentElement.scrollHeight`，读完整回来。**已知未覆盖**：`height:100vh` 的页面在 0 高容器里测出的值偏小。

### 1.9 `alt` 里的尺寸 token 在实时预览会被搬走

**现象**：`![[a.html|100]]` 在阅读视图正确，实时预览里尺寸失效。

**根因**：实时预览走 `applyTitle → wm("100")`，命中纯数字形态后 `b4()` 写 `alt=""` 并把宽度搬到元素的 `width` 属性。此时 `alt` 是空串。

**对策**：`parseEmbedRef` 在 `alt` 为空时回退读元素自身的 `width` / `height` 属性（只认 `/^\d+$/`），优先级 alt > 属性 > 默认值。

### 1.10 `Modal` 基类会往 `modalEl` 里塞两个用不上的层，flex 布局下会撑出白带

**现象**：展开查看器打开后，浮层上方有一条与内容同宽、纯白零墨迹的空白带（真实 Vault 实测 363px），下面是顶栏，再下面是 iframe。滚动页面不消失，拖窗口不消失，关硬件加速也不消失。

**根因**：`Modal.open()` 在 `onOpen` 之前就调 `modalEl.createDiv("modal-header")` 和 `modalEl.createDiv("modal-content")`，并把 `contentEl` 指向后者。本视图不用 `contentEl`，这两层就成了多余节点：

- `.modal-header` 自身高 0，但带 `margin-bottom: 11.25px`
- `.modal-content` 是空的，且 `flex: 1 1 auto`

`.html-frame-modal` 是 `display:flex; flex-direction:column`，于是空 `.modal-content` 与我们的 `.html-frame-modal-body` 一起分剩余高度，按 `flex-grow:1` 各拿一半 —— 空的那半就是白带，我们的顶栏和 iframe 被推到底部。

**取证方式**：像素测量的白带宽度与内容列严丝合缝 → 一定是宿主容器，不是 iframe 内部；再看 `modalEl` 的 `:scope > *` 逐个子节点 `getBoundingClientRect`，直接看到 `.modal-content` 占了 363px 且 `innerHTML` 为空。往页面注入 `.html-frame-modal > .modal-header, .html-frame-modal > .modal-content { display: none }`，白带当场消失、iframe 从 513px 变 888px —— 根因确认。

**对策**：`styles.css` 里固定收起这两层（`.html-frame-modal > .modal-header` / `> .modal-content { display:none }`），不要靠 `contentEl.empty()` —— 那只会清空内容，节点本身还在。**新写基于 `Modal` 的自定义浮层时，只要不用 `contentEl`，第一件事就该把这两层 `display:none`。**

**验证坑**：这个缺陷在离线复现脚本里一次都复现不出来（改窗口尺寸、照抄用户 `.obsidian`、直连真实库、连拍中间态、停用插件看原生），因为脚本都是 `setViewState` 一步跳到终态。最后靠「被动屏幕抓图 + 命中即取 DOM」的监视脚本，用户自己滚出白带时抓到的。**教训：靠像素/几何能定位到「哪一层」，但定位「为什么只有用户能看到」要靠让用户真实操作 + 自动取证，不要继续在脚本里猜状态。**

## 2. 插件自身实现

### 2.1 降级卡片写死的样式必须能还原

**现象**：文件删掉再恢复后，卡片高度上限失效、`auto` 与测高 px 打架。

**根因**：`showDegraded` 直接写 `contentEl.style.height = "auto"` / `maxHeight = "none"`，成功路径从来不重置。

**对策**：`applySizing()` 末尾一律 `this.contentEl.style.height = ""` 并重设 `minHeight` / `maxHeight`；`refresh()` 里先 teardown 再走一遍 `applySizing()` + `applyAppearance()`。

### 2.2 `setPointerCapture` 可能先抛错，拖拽要把它放在状态赋值之后

**现象**：拖查看器的边改不了大小，但鼠标事件都派发到了。

**根因**：`handle.setPointerCapture(event.pointerId)` 在合成指针或失效指针上抛 `InvalidPointerId`，后面的 `this.resizeState = {...}` 根本没执行。

**对策**：先赋值 `resizeState`，再 `try { setPointerCapture } catch {}`。捕获失败不该让拖拽整体失效。

### 2.3 Modal 遮罩的点击目标不是 container

**现象**：点遮罩关不掉查看器。

**根因**：`Modal.open()` 生成 `containerEl > [.modal-bg, .modal)`，`event.target` 落在兄弟节点 `.modal-bg` 上，而代码判断的是 `event.target !== containerEl`。

**对策**：`const onBackdrop = target === containerEl || !!target?.classList.contains("modal-bg")`。

### 2.4 共用一只 debounce timer 会吞事件

**现象**：300ms 内改两个不同的 html，只刷新了后一个。

**根因**：`private modifyTimer` 是单例，新事件覆盖旧定时器。

**对策**：按 path 分桶 `Map<string, number>`，各自 `clearTimeout`。

### 2.5 `path` 比对必须用解析后的库内全路径

**现象**：`delete` / `rename` / `create` 事件永远匹配不上卡片，文件恢复后不重绘。

**根因**：卡片的 `deps.path` 是笔记里写的引用串（常常是裸文件名 `a.html`），vault 事件给的是 `assets/a.html`。

**对策**：卡片记下 `resolvedPath`（`load()` 里存 `file.path`），`matches(path)` 三种语义都认：全路径相等、原始引用串相等、引用是裸名时按 basename 忽略大小写比。

## 3. 测试环境

### 3.1 jsdom 的 `contentWindow` 不要覆盖

**现象**：测试全绿但报 `Unhandled Error: Cannot read properties of null (reading 'close')`。

**根因**：覆盖 `HTMLIFrameElement.prototype.contentWindow` 返回 null，破坏了 jsdom 清理时的 `window.close()`。

**对策**：只覆盖 `contentDocument`；`contentWindow` 留给 jsdom。

### 3.2 一个 source view 里会存在隐藏的卡片副本

**现象**：`document.querySelector('.html-frame-card')` 拿到的元素 rect 全 0。

**根因**：同一个 leaf 里源码视图与预览视图并存，切换模式只改 `display`。`querySelector` 返回文档序第一个，可能落在隐藏的那个。

**对策**：`[...querySelectorAll(sel)].find((el) => el.getClientRects().length > 0)`。

### 3.3 `page.ev` 的表达式不能引用 Node 侧变量

**现象**：页面里报 `ReferenceError: pick is not defined`。

**根因**：helper 写成了 Node 侧的模板字符串，注入的表达式里没有它。

**对策**：helper 单独用一次 `page.ev` 赋给 `window.__hf = {...}`，后续表达式只引用 `window.__hf`。

### 3.4 Toolbar 靠 `:hover` 显示，无头环境点不到

**现象**：点文件名打不开查看器，但人工点没问题。

**根因**：`.html-frame-toolbar { opacity: 0; pointer-events: none }` 靠 `.html-frame-card:hover` 才显示。

**对策**：测试里先 `bar.style.opacity = '1'; bar.style.pointerEvents = 'auto'`。

### 3.5 Esc 走 `scope.register`，DOM 事件进不去

**现象**：`dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))` 关不掉 Modal。

**根因**：Obsidian 的 `scope.register` 监听的是全局 keymap，不是容器上的 DOM 事件。

**对策**：用 CDP `Input.dispatchKeyEvent`（keyDown + keyUp，`windowsVirtualKeyCode: 27`）。

### 3.6 截图在这台机器上不可靠

`Page.captureScreenshot` 在最小化窗口下一律超时（15/20/60s 都试过）；`fromSurface: false` 能秒回但只有纯背景；`capturePage()` 返回近全黑。

**对策**：几何断言（iframe 的宽高、`scrollHeight`、父元素标签）当主证据。非要图就用 PNG 像素统计判断「是不是真实画面」：`色数 > 200 且暗像素 > 5%`。

### 3.7 构建失败会静默留下旧的 `main.js`

**现象**：改的代码明明写了，e2e 跑出来行为没变。

**根因**：`npm run build` 是 `tsc && esbuild`，tsc 报错时 `&&` 短路，esbuild 没跑，`main.js` 还是上一次的产物。而 e2e 只把已有的 `main.js` 拷进临时库。

**对策**：改完先单独看 `tsc` 是否 exit 0；或者直接 `npm run check`（guard + build + test）。诊断「代码在但没生效」时，先确认构建产物时间戳。

### 3.8 e2e 断言「变高」会被 70vh 上限吃掉

**现象**：往 html 里塞 900px 的空 div，断言卡片高度变大，等 20s 超时。

**根因**：两层限制叠加 —— ① 笔记里若写了 `|height: …`，高度被定死，内容怎么变卡片都不变；② 就算用无 token 的自动测高，卡片高度也受 `maxHeight: 70vh` 夹取，1024×800 视口下顶到 560px 就停，内容从 529px 涨到 1429px 只差几十像素。

**对策**：验「刷新发生」不要断高度，断内容 —— `frame.contentDocument.getElementById('after-modify')` 存在即可。验尺寸要选没有 token、内容也远低于上限的样例。

### 3.9 手工验收脚本必须入库，否则等于没验

**现象**：本地 `tmp/check-viewer.mjs` 跑出 10 项全通过，但仓库里 `grep viewer tests/` 零命中。

**根因**：查看器那 10 项是一次性手工脚本，没进 `tests/e2e/cases/`，所以 `npm run test:e2e` 根本不跑它；验收表里写「已验」而实际无法复现。

**对策**：任何要写进验收表的断言，都必须有一条能在仓库里跑起来的命令。手工脚本先挪成 `tests/e2e/cases/<slug>.e2e.mjs`（`slug` / `name` / `items` / `run(context)` 四个导出），样例文件同步写进 `scripts/gen-vault.mjs`。**验收表里每一行都要能指到一个文件路径。**
