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

**对策**：检查点击落在卡片内还是 widget 留白，分别验证 [host 冒泡拦截与编辑器捕获拦截](adr/0007-dual-render-paths.md#实时预览必须自己截住-click否则点一下就换笔记)。留白回归要用坐标点击，先用 `elementFromPoint` 确认目标是 widget，再检查当前文件路径。只给卡片派发点击无法覆盖这条路径。

光标样式沿父节点继承。撤掉点击处理后，仍要检查 `.html-frame-card` 及已接管的 `.internal-embed` 的计算样式。[查看器 E2E](../tests/e2e/cases/viewer.e2e.mjs) 从两种视图检查文件名、工具条空白处和边框的光标，并核对单击、双击和按钮行为。

### 1.3 `registerExtensions` 对已占用的扩展名直接 throw

**现象**：`onload` 整个失败，插件其它功能全不生效。

**根因**：`app.viewRegistry.registerExtensions` 发现 `html` 已被占用时抛 `Attempting to register an existing file extension "html"`。启用 Embed HTML 时可能由它占用这些扩展名。

**对策**：这一步放在 `onload` 第一件事并整体 try/catch，失败只把 `canEditSource` 置 false（隐藏「更多」菜单中的「编辑源码」），不阻断渲染。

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

**对策**：`buildFrameDocument` 里把所有 `<link rel=stylesheet>` fetch 回来塞进 `<style>`；`@import` 递归内联（按当前导入链祖先链判环而非全局 URL 去重，条件从右往左包裹使 `layer` 最外），`url()` 按样式表自身 URL 重写并跳过 CSS 注释与字符串，替换按扫描区间 `slice` 拼接而非 `String.replace(raw, css)`。契约见 [ADR-0012](adr/0012-inline-stylesheets.md)。

### 1.8 `contentDocument` 在 `allow-same-origin` 下可访问，但测高要小心容器高度

**现象**：临时压低 iframe 可以测出普通文档流的高度，`height: 100vh` 等依赖视口高度的布局却可能被一起压低。

**根因**：`srcdoc` 文档的视口高度会随 iframe 一起变化。

**对策**：按 [ADR-0003](adr/0003-measured-height.md) 的零高度测量和参考高度补测规则处理，测完始终恢复原高度。测试样例用 `notes/viewport.md`。

### 1.9 `alt` 里的尺寸 token 在实时预览会被搬走

**现象**：`![[a.html|100]]` 在阅读视图正确，实时预览里尺寸失效。

**根因**：实时预览走 `applyTitle → wm("100")`，命中纯数字形态后 `b4()` 写 `alt=""` 并把宽度搬到元素的 `width` 属性。此时 `alt` 是空串。

**对策**：`parseEmbedRef` 在 `alt` 为空时回退读元素自身的 `width` / `height` 属性（只认 `/^\d+$/`），优先级 alt > 属性 > 默认值。

### 1.10 `Modal` 基类会往 `modalEl` 里塞三个用不上的层，flex 布局下会撑出白带

**现象**：展开查看器打开后，浮层上方出现一条与内容同宽、纯白无墨迹的空白带，右上角还有两个 × 叠在一起。滚动、拖窗口、关硬件加速都不消失。

**根因**：`Modal.open()` 在 `onOpen` 之前就往 `modalEl` 里塞了三样东西，并把 `contentEl` 指向 `.modal-content`。本视图不用 `contentEl`，这三层成了多余节点：

- `.modal-header` 自身高 0，但带 `margin-bottom: 11.25px`
- `.modal-content` 是空的，且 `flex: 1 1 auto`
- `.modal-header-button` 是基类自带的关闭按钮，`position:absolute; top:7px; right:6px; z-index:50`

`.html-frame-modal` 是 `display:flex; flex-direction:column`，空 `.modal-content` 与 `.html-frame-modal-body` 按 `flex-grow:1` 各分一半高度，空的那半就是白带；自带关闭按钮与我们的 × 落在同一个角落。

**取证方式**：先量白带宽度，与内容列一致说明是宿主容器而非 iframe 内部；再看 `modalEl` 的 `:scope > *` 逐个子节点的 `getBoundingClientRect`，直接看到空 `.modal-content` 占了一半高度；注入 `display:none` 规则后白带消失即可确认。**量到的白带高度必须能拆成几个整数拼起来，拆不出来就说明归属还错着。**

**对策**：`styles.css` 里固定收起这三层（`.html-frame-modal > .modal-header` / `> .modal-content` / `> .modal-header-button { display:none }`），不要靠 `contentEl.empty()` —— 那只会清空内容，节点本身还在。**新写基于 `Modal` 的自定义浮层时，只要不用 `contentEl`，第一件事就该把这三层 `display:none`。** e2e 断言要同时检查「顶栏贴顶」「三个原生节点 display 均为 none」「iframe 占满剩余高度」，只查尺寸会漏掉叠图标的形态。

**验证坑**：这个缺陷在离线复现脚本里一次都复现不出来，因为脚本都是 `setViewState` 一步跳到终态；最终靠接管用户实例 + `elementFromPoint` 命中即取 DOM 定位。

### 1.10.1 排查流程：先锁定对象，再量尺寸，必要时插桩

一次把卡片上方空白误判成展开查看器问题的漫长排查，沉淀出以下硬规则：

- **先枚举候选容器并逐个量尺寸，再判断归属。** 屏幕出现「某块区域异常」时，不要先假定它属于哪一类。一行拿全候选：
  ```js
  [...document.querySelectorAll('[class*="modal"],[class*="card"],[class*="embed"]')]
  	.map((el) => ({ cls: el.className, rect: el.getBoundingClientRect() }));
  ```
  顺序是「量所有候选 → 比对 → 锁定」，而不是「猜一个 → 只在它上面复现」。
- **用尺寸比例当证据。** 异常尺寸除以窗口/容器尺寸，去仓库搜同量级常量（例如查看器的 `VIEWER_MAX_WIDTH_RATIO = 0.92`、`VIEWER_MAX_HEIGHT_RATIO = 0.88`），对上就锁定组件再读代码。不要凭「宽度差不多」下结论；记数据前核对数字。
- **用户能稳定复现、脚本完全不能复现，说明 harness 与真实路径不同，不是缺陷偶发。** 停止搭更逼真的离线环境，改为给真实环境插桩（接管用户实例 + 命中即取 DOM / 被动抓图），把预算花在核对触发路径上。
- **取证不扰动目标状态。** 开 devtools、切窗口、拖动、缩放都可能让缺陷消失；一律走 CDP，不请用户做会改变布局的手动操作。
- **截图里的界面元素归属不明时，先问清它属于哪个视图**（笔记卡片还是展开查看器），再动手；问一句最便宜的问题能把范围缩到一个文件。
- **汇报锁定候选与区分实验**，不要输出「已排除 A、已排除 B」的排除日志；后者看似收敛，实际可能一直在同一错误方向里排除变体。

### 1.11 Obsidian 的源码模式需要同时指定 `mode` 和 `source`

**现象**：点击「编辑源码」后已打开正确的 HTML 文件，但编辑器仍渲染其中的标签。

**根因**：Obsidian 的 Markdown 视图用 `mode: "source"` 表示编辑视图，实时预览也属于这个视图。`source: true` 才会切换到源码模式。

**对策**：调用 `openFile` 时传入 `{ state: { mode: "source", source: true } }`。在两种宿主视图中从「更多」菜单打开源码，再等待可见编辑器显示原始 HTML。文件路径和视图状态可能早于编辑器内容更新。见[源码模式端到端测试](../tests/e2e/cases/edit-source.e2e.mjs)。

### 1.12 阅读视图复用段落后旧源码位置会失效

**现象**：改完第一段卡片后，第二段同名卡片仍可见，但点击「调整尺寸」会提示无法定位。

**根因**：实测 Obsidian 把第一段 DOM 复用于第二处引用。卡片挂载时保存的 `section.text` 和行区间已经过期。点击时重新读取的区间才对应当前段落。

**对策**：在同一阅读页连续修改同一路径的两处引用，每次核对笔记全文。表格同时核对相邻单元格，脚注同时核对定义顺序和渲染顺序。定位约束见 [ADR-0007](adr/0007-dual-render-paths.md#单卡片尺寸写回)，复现见[单卡片尺寸 E2E](../tests/e2e/cases/card-size.e2e.mjs)。

### 1.13 设置页的 Tab 导航会跳过折叠标题

**现象**：鼠标可以展开「进阶」或「自定义 CSS」，但按 Tab 会跳过原生 `summary`。

**原因**：Obsidian 的设置面板自行筛选 Tab 导航目标，裸 `summary` 没有进入它的设置项序列。

**对策**：将折叠标题标为 `.setting-item`，保留原生 `summary` 的 `list-item` 布局和箭头。用真实 Obsidian 的 Tab 和 Enter 验证焦点移动与展开。折叠内容可能仍返回布局矩形，检查隐藏控件时应用焦点或折叠状态验证。[实现](../src/settings.ts) · [设置页 E2E](../tests/e2e/cases/settings.e2e.mjs)

### 1.14 SettingGroup 标题必须传字符串，且真实 DOM 与单测替身不同

**现象**：设置页分组标题显示 `[object DocumentFragment]`；改成 DOM 注入后标题又重复出现两遍。

**根因**：Obsidian 1.15 的 `SettingGroup.setHeading()` 直接把入参写入 `textContent`，传入 `DocumentFragment` 会被字符串化。真实结构是 `.setting-group > .setting-item.setting-item-heading > .setting-item-name`、`.setting-group-search`、`.setting-items`；`listEl.previousElementSibling` 是搜索容器而不是标题，往它写入就会多出一份标题。

**对策**：`setHeading()` 只传字符串；需要定制标题外观时定位 `.setting-item-heading > .setting-item-name` 再改内容。单测替身按真实结构建模，e2e 断言每个 `.setting-item-heading` 只包含一个 `.setting-item-name`，且分组文本和预期标题完全一致。[实现](../src/settings.ts) · [设置页 E2E](../tests/e2e/cases/settings.e2e.mjs)

### 1.15 `.setting-items` 内首个子项的外边距会和灰底卡片折叠

**现象**：卡片外观预览直接贴着灰底分组卡片上沿，其他设置行都有内边距留白。

**根因**：`.setting-items` 是普通块级容器且没有上内边距，预览卡片的上外边距与父容器发生 margin collapse，被折叠到卡片外面。

**对策**：给 `.html-frame-settings .setting-group > .setting-items` 设置 `display: flow-root` 建立 BFC，并用 `--setting-items-padding-x` 统一预览卡片四周留白。[样式](../styles.css) · [设置页 E2E](../tests/e2e/cases/settings.e2e.mjs)

### 1.16 保留唯一 `<base>`，只把页内锚点收敛到 `about:srcdoc#x`

**现象**：授权脚本的 HTML 卡片里点击目录链接 `#sum` 不滚动，有时还弹出新窗口。

**根因**：srcdoc 文档继承父页面 base URL，注入的 `<base href="<HTML 文件>">` 会把 `#sum` 解析成 `app://.../file.html#sum`；`hardenLinks` 又给所有 `<a>` 补 `target="_blank"`。

**对策**：保留唯一 `<base>`（移除作者 base 后插到 head 首位），不改写普通相对 URL；只对 `a`/`area` 的 `href` 与 `xlink:href` 把 `#x` 与指向当前文件的 `file.html#x` 收敛为 `about:srcdoc#x`，页内锚点不补 target/rel；移除 `meta[http-equiv="refresh"]`。动态脚本插入的锚点不经过解析阶段，需自行 `scrollIntoView()` 或写 `about:srcdoc#x`。

**沙箱实证**：授权脚本 iframe 是不透明源，`app://` 的 `fetch` 和图片无论相对/绝对地址都被拦截（`TypeError: Failed to fetch` / `img onerror`），不要把运行时本地 fetch 当作 base 的验收条件；静态相对图片放在 `reading-view` 验证，授权锚点放在 `embed-urls` 验证。契约见 [ADR-0019](adr/0019-srcdoc-base-and-anchors.md)、[iframe 单测](../tests/render/iframe.test.ts) 与 [锚点 E2E](../tests/e2e/cases/embed-urls.e2e.mjs)。

### 1.17 原生 `.file-embed` 的 padding 和灰底只藏子节点盖不住

**现象**：实时预览里卡片上方多出一条 8px 灰带、左右各内缩 8px，和正文列对不齐；阅读视图没有这个问题。

**根因**：`.internal-embed` 同时带着 `.file-embed` 类，`app.css` 给它 `padding: var(--size-4-2)`、`background-color: var(--background-primary-alt)`、`border-radius: var(--radius-m)`（`.file-embed.mod-generic` 再加 `padding` 与 `cursor: var(--cursor-link)`）。插件只把原生子节点 `display: none`，这些盒模型属性还留在 widget 根上，于是灰底从卡片四周露出来。

**对策**：在 `.internal-embed.html-frame-guarded` 上同时中和 `padding: 0`、`background-color: transparent`、`border-radius: 0`，只改 `cursor` 不够。验证不能只看 `elementFromPoint`（它只说明命中了谁），要读 widget 根的计算样式并比较卡片与 widget 的 `getBoundingClientRect()` 左边界。[样式](../styles.css) · [实时预览 E2E](../tests/e2e/cases/live-preview.e2e.mjs)

### 1.18 卡片上方的留白是多层叠加的，别只改一层

**现象**：用户反馈「卡片上方留白太多」，压掉一层后仍有一块。

**根因**：同一块空白由三层叠成 —— 笔记里的空行（每行 24px）、`.html-frame-card` 的 `margin-top`、`.html-frame-toolbar` 的 `padding-top`。只看截图分不清是哪一层，容易改错对象（改完插件样式，剩下的其实是用户笔记里的空行）。

**对策**：先用 `npm run probe` 打出整条盒模型链，看清每层给了多少再动手。压掉卡片上边距时注意 `margin: 0.5em 0` 是简写、同时管上下，要拆成 `margin: 0 0 0.5em` 才能只动顶部。工具条收窄后，`viewer.e2e.mjs` 里靠「上方留白中点」做坐标点击的用例会落到工具条上，改取下方那条；并补一条断言钉住「图标距卡片顶 ≤ 1px」。[留白定位](../README.zh-CN.md#留白与边距定位)

### 1.19 阅读视图游离卡片只删索引会漏停脚本，重挂不重跑 postProcess

**现象**：阅读视图卡片随虚拟滚动 section 暂时脱离 DOM 后触发 `file-open`，旧 iframe 的脚本继续跑；销毁游离卡片后若直接把原 `.internal-embed` 放回去，重挂 section 时又留白不建卡。

**根因**：虚拟滚动摘下 section 时保留 `rendered = true` 与内部 DOM，重新挂回不会重跑 Markdown postprocessor；插件卸载/禁用时 `Component.unload` 先注销 postprocessor（触发 `rerender(true)`，异步从缓存 HTML 重建 section），最后才跑 `onunload()`。只从 `cards` 索引删掉游离卡而不 `destroy()`，还会让它脱离 `invalidateScripts` 的遍历范围。

**对策**：`pruneDetachedCards` 对所有 `!card.el.isConnected` 卡片统一 `destroy()` 再移出索引；阅读视图在接管处包装 `card.destroy` 原位还原干净的 `.internal-embed` 占位，并用 `WeakMap` 存上下文 + 共享 `MutationObserver` 在占位重新挂载时重新接管（`onunload` 先 `teardownReadingView()` 停掉 Observer，再销毁卡片）。实时预览普通 `destroy()` 保留 host，卸载由 `teardownLivePreview` 统一清理守卫类、隐藏类与 host 内容。细节见 [ADR-0007](adr/0007-dual-render-paths.md#游离卡片销毁与卸载还原)，回归见 [生命周期单测](../tests/live/lifecycle.test.ts) 与 [阅读视图 E2E](../tests/e2e/cases/reading-view.e2e.mjs)。

## 2. 插件自身实现

### 2.1 降级卡片写死的样式必须能还原

**现象**：文件删掉再恢复后，卡片高度上限失效、`auto` 与测高 px 打架。

**根因**：`showDegraded` 直接写 `contentEl.style.height = "auto"` / `maxHeight = "none"`，成功路径从来不重置。

**对策**：`refresh()` 重新执行 `applySizing()` 和 `applyAppearance()`。`applySizing()` 清除降级留下的固定样式，重新设置 `minHeight` / `maxHeight`。正常卡片的刷新时序见 [ADR-0003](adr/0003-measured-height.md)。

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

**对策**：卡片记下 `resolvedPath`（`load()` 里存 `file.path`），`matches(path)` 三种语义都认：全路径相等、原始引用串相等、引用是裸名时按 basename 忽略大小写比。带 `#` / `?` 子路径的引用在 `parseEmbedRef` 里拆成 `EmbedRef.path`（纯路径，供查找、`matches`、复制路径与卡片属性）和 `EmbedRef.rawPath`（含子路径的完整引用串，只供尺寸写回 `locate` 比对），不要把两者混用。

### 2.6 跟随 Obsidian 语言用 `getLanguage()`

**现象**：设置页的「跟随 Obsidian」在宿主切成英文后仍可能显示中文。

**根因**：实测桌面版的 `app.locale` 为 `undefined`，插件在缺少语言值时回退到了中文。

**对策**：通过 Obsidian 公开 API `getLanguage()` 取值。在 [设置页单测](../tests/settings/panel.test.ts) 中用英文宿主验证自动语言，避免中文测试环境掩盖错误。

### 2.7 卡片有留白时分别测量卡片和内页

**排查**：先看该嵌入的 `width` 参数，再看当前库已保存的默认宽度，最后核对[代码初始值](../src/settings.ts)。初始值是 `100%`，已有库仍可能保存了 `80%`。同一笔记里，显式指定 `100%` 的另一张卡片可以覆盖库默认值。

卡片边框已铺满时，进入 iframe 检查 HTML 自己的 `max-width`、外边距和内边距。分别量卡片和内页内容的边界，按留白出现的位置追查。

### 2.8 表单按钮的 `type` 要放在 `createEl` 的 `attr` 中

Obsidian 的 `createEl` 会把顶层 `type` 用于 `input` 和 `style` 元素。给按钮传 `attr: { type: "button" }` 或 `attr: { type: "submit" }`，确保取消按钮不会触发表单提交，也让 [安装 E2E](../tests/e2e/cases/agent-skill.e2e.mjs) 按实际属性定位按钮。

### 2.9 移除平台机制前先列职责矩阵

**现象**：为修 `#sum` 不滚动，一度打算删掉 `<base>` 并改成维护静态 URL 属性清单；复盘时才发现这会把相对图片、`srcset`、`poster`、`<style>` 内外 `url()`、`<template>`、根相对/协议相对路径等解析责任全压回插件，规则会持续漏项。

**根因**：只看到了 `<base>` 与页内锚点冲突这一条副作用，没有先列出它承担的全部语义；同时误以为删 base 会让授权脚本的相对 `fetch` 回归，实测不透明沙箱无论相对/绝对、带不带 base 都拦截 `app://` 资源。

**对策**：移除或替换平台机制前先列「机制 → 覆盖路径 → 现有测试」职责矩阵，逐项在目标沙箱实测（相对与绝对地址对照）后再决定保留、局部改写或替换；契约测试和 E2E 同时覆盖静态与脚本场景（见 §1.16）。

### 2.10 设置页改用声明式设置 API，选项才能被设置搜索检索

**现象**：手写 `PluginSettingTab` 的设置页里，每个选项只出现在插件自己的面板中；用户在 Obsidian 设置搜索框里输入「高度」「脚本」搜不到任何条目，门户审核也提示设置页缺少可检索的选项。

**根因**：`PluginSettingTab.display()` 只在插件面板里渲染 DOM，宿主并不认识这些控件，因此没有名称/别名可供设置搜索索引。

**对策**：改用 Obsidian 的声明式设置 API（`getSettingDefinitions`）描述每个设置项——类型、名称、说明、别名、取值与分组；宿主据此渲染控件并把它纳入设置搜索。分组标题必须传字符串（Obsidian 把入参直接写入 `textContent`，见 §1.14），当前分组为通用 / 卡片尺寸 / 卡片外观 / 渲染与交互 / 进阶。迁移后仍要保留自定义样式的即时预览等插件特有交互。[实现](../src/settings.ts) · [设置页 E2E](../tests/e2e/cases/settings.e2e.mjs)

### 2.11 资源加载走宿主 API，不直接碰 node/electron

**现象**：早期实现里远程样式表用全局 `fetch`、本机文件用 Node 的 `fs`/`path`，在 Obsidian 沙箱里表现为 `TypeError: Failed to fetch`，桌面端还触发静态导入禁令。

**对策**：远程资源一律走 `requestUrl`（绕开 CORS、符合社区审核的网络要求），库内资源（`app://` 与 `file://`）映射回库内路径后走 vault adapter，不枚举库文件、不静态导入 node/electron 模块；其它协议直接报错而不是静默走网络。决策见 [ADR-0020](adr/0020-resource-loading-via-host-api.md) 与 [ADR-0014](adr/0014-host-api-only.md)。

### 2.12 迁移到宿主新 API 前，先查官方文档，别默认它没写

**现象**：把设置页迁到 Obsidian 1.13+ 的声明式设置 API（`getSettingDefinitions`，见 §2.10）时，先假设「这是新 API，官方文档多半没写全」，直接去 `D:/Obsidian/resources/obsidian.asar` 反编译运行时源码，通读 `renderTab()`、`Dl()`、`cue()`、`dz()`、`F1` 基类等一整套压缩实现，整个迁移的前半程几乎都在读源码；而真正权威的官方迁移指南 [Migrate to declarative settings](https://docs.obsidian.md/plugins/guides/migrate-declarative-settings) 一直都在（"As of Obsidian 1.13.0, plugin settings tabs can be defined declaratively by overriding `getSettingDefinitions()`"）。用户反馈「搞了一个多小时一行代码没写」。

**根因**：调研顺序反了，而且把「不确定」当成了「不存在」。文档负责给出 API 骨架与正确用法，只有少数运行时细节文档不写——`getSettingDefinitions()` 非空时 `display()` 不会再被调用（`renderTab(){ this.settingItems.length>0 ? Dl(this) : this.display() }`）、`visible:false` 走 `style.display` 而不是 `hidden` 属性、`setHeading("")` 会摘掉标题、同名定义会报 duplicate setting key——这些才值得回源码确认。把源码当主线，等于用最贵的手段解决最不需要确定性的问题。

**对策**：动手前按「类型签名 → 官方文档 → 运行时源码」三级查证，每级限时：
1. 签名看 `node_modules/obsidian/obsidian.d.ts`（最权威、零成本）；
2. 用法与迁移步骤查 `docs.obsidian.md`（含各版本的迁移指南专页）；
3. 只有前两级都没说清某个语义时才反编译 asar，且**只查那一个点**，不要通读。

判断标准：**反编译只在「写错会崩或会静默错」的问题上值得花时间**，能靠 d.ts + 文档推断的一律不查。另外，调研超过约十分钟就先同步一次进展与已确认结论，别闷头读源码——用户要的是可见的推进，不是一份完整的逆向笔记。


## 3. 测试环境

### 3.1 jsdom 的 `contentWindow` 不要覆盖

**现象**：测试全绿但报 `Unhandled Error: Cannot read properties of null (reading 'close')`。

**根因**：覆盖 `HTMLIFrameElement.prototype.contentWindow` 返回 null，破坏了 jsdom 清理时的 `window.close()`。

**对策**：只覆盖 `contentDocument`；`contentWindow` 留给 jsdom。

jsdom 不渲染 `srcdoc`，插入 iframe 时仍会为其空白文档触发 `load`。测试刷新切换时，屏蔽待替换 iframe 的这次自动事件，再手动触发 `load`。实际加载和布局由 [文件变更联动 E2E](../tests/e2e/cases/events.e2e.mjs) 验证。

### 3.2 活动标签页内可能同时保留两种宿主视图的卡片

**现象**：`document.querySelector('.html-frame-card')` 拿到的元素 rect 全 0。

**根因**：同一个 leaf 里源码视图与预览视图并存，切换模式只改 `display`。`querySelector` 返回文档序第一个，可能落在隐藏的那个。

**对策**：把 [`visibleInActiveLeaf(selector)`](../tests/e2e/lib/dom.mjs) 返回的表达式交给 `page.ev`。它只查活动标签页，用 `getClientRects()` 筛掉不参与布局的副本。窗口级浮层从窗口 DOM 查询。验证 CSS 可见性或鼠标命中时，分别检查计算样式或命中坐标。

### 3.3 `page.ev` 的表达式不能引用 Node 侧变量

**现象**：页面里报 `ReferenceError: pick is not defined`。

**根因**：helper 写成了 Node 侧的模板字符串，注入的表达式里没有它。

**对策**：helper 单独用一次 `page.ev` 赋给 `window.__hf = {...}`，后续表达式只引用 `window.__hf`。

### 3.4 自动隐藏工具条后，点击前要先显示工具条

**现象**：自动化用坐标点击「展开查看」按钮时，工具条还未显示，点击落到下方内容。

**根因**：启用「自动隐藏卡片工具条」后，工具条在未悬停且无键盘焦点时透明，并且不接收指针事件。

**对策**：默认配置下直接点击工具条按钮。开启自动隐藏的用例先模拟鼠标移入或用键盘聚焦按钮，再验证工具条可见、可点击。

点击「更多」后如果等不到菜单项，先用 `document.elementFromPoint(x, y)` 检查坐标是否命中按钮或其子元素。`getClientRects()` 有矩形只说明元素参与布局，点击仍可能落到编辑器滚动区。菜单打开后用 `visibleMenuItem` 从整个窗口按标题查找可见项，因为 Obsidian 把菜单挂在活动标签页外。见[源码模式端到端测试](../tests/e2e/cases/edit-source.e2e.mjs)。

### 3.5 Esc 走 `scope.register`，DOM 事件进不去

**现象**：`dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))` 关不掉 Modal。

**根因**：Obsidian 的 `scope.register` 监听的是全局 keymap，不是容器上的 DOM 事件。

**对策**：用 CDP `Input.dispatchKeyEvent`（keyDown + keyUp，`windowsVirtualKeyCode: 27`）。

### 3.6 最小化窗口会影响 CDP 截图和布局验收

`Page.captureScreenshot` 在最小化窗口下一律超时（15/20/60s 都试过）；`fromSurface: false` 能秒回但只有纯背景；`capturePage()` 返回近全黑。

**对策**：几何断言（iframe 的宽高、`scrollHeight`、父元素标签）当主证据。非要图就用 PNG 像素统计判断「是不是真实画面」：`色数 > 200 且暗像素 > 5%`。

设置页可以在隔离实例中还原窗口，用 CDP 设置实际视口，先检查页面和设置面板各自的横向溢出，再用 `Page.captureScreenshot` 截图。在现有桌面版 Obsidian 里，设置可能默认另开窗口，测试将设置面板留在当前 CDP 目标内。窄窗里的隐藏下拉框测宽副本（`select.is-measuring`）也会撑大 `scrollWidth`，即使可见控件已经缩到可用宽度。见 [设置页 E2E](../tests/e2e/cases/settings.e2e.mjs)。

可见控件的边界也需要结合截图检查文字截断。实测 420px 桌面窗口仍显示宿主侧栏，设置内容宽度只有 100px。页面和面板均无横向溢出，英文下拉框的长选项仍会被截断。这个桌面结果不适用于判断手机端设置页的可读性。

### 3.7 构建失败会静默留下旧的 `main.js`

**现象**：改的代码明明写了，e2e 跑出来行为没变。

**根因**：`npm run build` 是 `tsc && esbuild`，tsc 报错时 `&&` 短路，esbuild 没跑，`main.js` 还是上一次的产物。而 e2e 只把已有的 `main.js` 拷进临时库。

**对策**：改完先单独看 `tsc` 是否 exit 0；或者直接 `npm run check`（guard + build + test）。诊断「代码在但没生效」时，先确认构建产物时间戳。

### 3.8 e2e 断言「变高」会被 70vh 上限吃掉

**现象**：往 html 里塞 900px 的空 div，断言卡片高度变大，等 20s 超时。

**根因**：两层限制叠加 —— ① 笔记里若写了 `|height: …`，高度被定死，内容怎么变卡片都不变；② 就算用无 token 的自动测高，卡片高度也受 `maxHeight: 70vh` 夹取，1024×800 视口下顶到 560px 就停，内容从 529px 涨到 1429px 只差几十像素。

**对策**：验「刷新发生」不要断高度，断内容 —— `frame.contentDocument.getElementById('after-modify')` 存在即可。验尺寸要选没有 token、内容也远低于上限的样例。

验「刷新期间是否闪烁」时，暂停文件读取，跨浏览器动画帧比较旧内容的可见性及卡片高度，恢复读取后检查新内容。见 [文件变更联动 E2E](../tests/e2e/cases/events.e2e.mjs)。

### 3.9 手工验收脚本必须入库，否则等于没验

**现象**：本地 `tmp/check-viewer.mjs` 跑出 10 项全通过，但仓库里 `grep viewer tests/` 零命中。

**根因**：查看器那 10 项是一次性手工脚本，没进 `tests/e2e/cases/`，所以 `npm run test:e2e` 根本不跑它；验收表里写「已验」而实际无法复现。

**对策**：把要长期复跑的断言写进 `tests/e2e/cases/<slug>.e2e.mjs`，导出 `slug`、`name`、`items` 和 `run(context)`。共用样例由 `scripts/gen-vault.mjs` 生成，用例专用笔记可在隔离库里创建。验收记录链接到具体用例。

### 3.10 切换宿主视图时等待下一步所依赖的状态

**现象**：阅读视图保存后，磁盘已更新，实时预览也出现了预期数量的卡片，但立即打开尺寸对话框偶尔无法定位。

**根因**：文件内容、元数据索引、编辑器缓冲区和渲染各自更新。看到卡片只能确认发生过渲染。

**对策**：先等目标嵌入进入索引。切到实时预览后，等活动编辑器内容与预期快照一致，再进行下一次写入。编辑后分别检查笔记全文和卡片尺寸，确认重复嵌入中只有目标被修改。见[单卡片尺寸 E2E](../tests/e2e/cases/card-size.e2e.mjs)。

### 3.11 小样式迭代不要每次跑全量 e2e

**现象**：设置页连续 7 次小样式调整，每次都跑 `npm run check` 和全量 strict e2e（9 条约 40 秒），提交前累计约 5 分钟；部署时默认还会再跑一遍单测和构建。

**根因**：`AGENTS.md` 旧规则写成「修改渲染或交互后跑全量 strict」，没有区分开发迭代和最终验证，也没有提示 e2e 运行器的 `--only` 与部署脚本的 `--css-only`。Agent 不确定影响面时会选择最保险的全量回归。

**对策**：按改动范围分层验证（见 [`AGENTS.md`](../AGENTS.md) 测试段）：仅样式微调迭代跑 `npm run test:e2e -- --only=settings --strict`；仅 CSS 部署用 `npm run deploy -- <库名> --css-only`，刚构建过用 `--no-check`；全量 strict 每个提交/交付批次最多跑一次，同一轮连续微调合并验证，发版仍按[发版 Skill](../.agents/skills/html-frame-release/SKILL.md)执行。不要新增判断「是否该跑全量」的 lint 或 hook：脚本无法区分开发迭代与最终验证，硬门禁留给发布阶段的 clean build、全量 strict 和 ESLint 预检。

### 3.12 量几何前先确认拿到的是可见那份

**现象**：`npm run probe` 或临时脚本量出来的宽高全是 0，`elementFromPoint` 也命中不到预期元素。

**根因**：同一个 leaf 里两种宿主视图并存（见 3.2），`document.querySelector` 可能选中隐藏副本；此外复制真实库时若没删 `.obsidian/workspace.json`，新实例会沿用旧窗口布局，卡片同样量到 0。

**对策**：选元素一律用 `[...document.querySelectorAll(sel)].find((el) => el.getClientRects().length > 0)`，复制库后删掉 `workspace.json`。量之前轮询等目标宽高 > 0，别用固定 sleep。[留白定位](../README.zh-CN.md#留白与边距定位)

### 3.13 ESLint 入库后，`npm run check` 才是完整门禁

**现象**：仓库长期只在发版前手工跑一次本地 ESLint 预检，日常改动与 CI 都不跑 lint，规则漂移和误用只能到发版时才发现。

**对策**：把 ESLint（配合 `eslint-plugin-obsidianmd`）接入仓库配置，`npm run lint` 成为独立脚本并作为正式步骤纳入 `npm run check`（guard + lint + build + test），CI 用 `.github/workflows/ci.yml` 跑同一条命令，本地与 CI 的判定保持一致。注意 `obsidianmd/*` 规则不允许用 `eslint-disable` 绕过（见 §5.9）。[发版手册](obsidian-community-release.md#验收候选提交)

## 4. 本地部署

### 4.1 文件校验通过后还要确认插件已重载

**现象**：脚本已报告 SHA-256 校验通过，打开的库仍可能使用更新前加载的插件。

**根因**：写入磁盘与运行中的 Obsidian 重新加载插件是两步。

**对策**：先按 [本地部署与重载](../README.zh-CN.md#本地部署与重载) 用 CLI 重载并检查启用状态。Windows 实测重载前后 Obsidian PID 相同，可在保留当前窗口的情况下加载新文件。验证具体修复时，再从对应入口复验功能。

### 4.2 同一秒部署多个库时需要独立备份目录

**现象**：冻结时间后连续部署两个临时库，两次备份返回同一路径，第二个库的旧文件覆盖了第一个库的备份。

**根因**：原路径只包含秒级时间戳和插件 ID，缺少每次备份的唯一标识。

**对策**：用 `mkdtempSync` 为每次备份创建独立目录。回滚时按部署输出中该目标对应的备份路径定位，见 [备份回归测试](../tests/scripts/deploy-artifacts.test.ts)。

### 4.3 重装后 `AGENTS.md` 指令仍为英文

**现象**：Vault 上的 `main.js` 和本地构建哈希一致，重装后，根 `AGENTS.md` 的英文指令仍在。曾确认当时的安装器只对首次追加的指令选择语言，直接保留已有标记块。

**对策**：先确认运行中的插件已经重载。用 HTML Frame 设置页的界面语言和勾选 `AGENTS.md` 后的指令预览判断本次安装会写什么。当前安装器每次都选模板，确认覆盖后只更新唯一的标记块。若预览仍显示旧文案，检查运行版本与有效界面语言。预览命中预期语言后，检查是否勾选并完成覆盖安装。回归用例需要以另一语言已安装的指令块作为起点。[安装器决策](adr/0014-host-api-only.md) · [中英切换 E2E](../tests/e2e/cases/agent-skill.e2e.mjs)

## 5. GitHub 发版

### 5.1 从干净检出计算本地候选包校验值

**现象**：Windows 工作区中的 `manifest.json` 或 `styles.css` 保留 CRLF 时，与 Ubuntu CI 的内容看起来相同，SHA-256 仍可能不同。

**对策**：从候选提交做干净检出，让 [`.gitattributes`](../.gitattributes) 的 LF 约定生效，再用 [发版指南](obsidian-community-release.md#验收候选提交)逐项比较本地、CI 和 Release 产物。

### 5.2 首次审核与本地预检的规则可能不同

**现象**：首次提交的本地 ESLint 预检没有报错，门户将设置页手写标题判为 Error，并将 README 语种列为警告。

**对策**：按 [Obsidian 设置页规范](https://github.com/obsidianmd/obsidian-developer-docs/blob/main/en/Plugins/User%20interface/Settings.md#no-top-level-heading)省略重复插件名的顶层标题。需要分组标题时使用设置组件。默认 README 使用英文。首次创建草稿条目后，可从管理页用 `Review branch` 验收修复提交，确认通过后发布新版本，再等待正式构建验证。

### 5.3 `runner.temp` 在步骤里可用

**现象**：在 `jobs.<job_id>.env` 写 `${{ runner.temp }}` 会被工作流语法检查拒绝。

**对策**：运行 `actionlint`。步骤的 `with` 可以使用 `${{ runner.temp }}`，也可在首个步骤基于 `$RUNNER_TEMP` 计算路径并写进 `$GITHUB_ENV`，供后续步骤使用。新增的手动工作流要先进入默认分支才能触发，Obsidian 的候选预审独立进行。[GitHub 上下文可用范围](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability) · [手动运行工作流](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

### 5.4 GitHub 自动摘要可能缺少版本说明

**现象**：`0.1.0` 和 `0.1.1` 发布后只看到 `Full Changelog` 链接，候选提交中的用户说明没有进入正文。

**对策**：在候选中准备按版本命名的双语说明，由工作流用 `--notes-file` 发布，验收时回读实际正文。已发布版本缺正文时，按[发版手册](obsidian-community-release.md#准备发布说明)只编辑正文，并核对 tag 和附件。

### 5.5 更新工作流时 HTTPS 凭据可能缺少 `workflow` scope

**现象**：带 `.github/workflows/release.yml` 变更的推送被 GitHub 拒绝，报错 `refusing to allow an OAuth App to create or update workflow`，当前 OAuth 凭据已有 `repo` scope。

**对策**：核对当前凭据的 scope 和账户。已有本次推送授权且仓库配置了可用 SSH 身份时，可用该身份单次推送到同一个远端分支，再读取远端分支 SHA 验证。原 HTTPS remote 和凭据可继续使用。[GitHub OAuth scope](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)

### 5.6 `bsk` 能找到 Chrome，却无法建立会话

**现象**：用户的 Chrome 一度出现于列表，会话随后报 `requested browser is not connected`。当时 CLI/daemon 是 `0.6.0`，扩展是 `0.5.0`，daemon 日志出现 `protocol major mismatch (peer=1.9, local=2.0)`。

**对策**：先用 `bsk doctor` 和 daemon 日志区分端口、浏览器连接和主协议版本。出现这个报错时，将扩展更新到与当前 CLI 兼容的版本再重连。门户需要用户已有的登录态，连接恢复后在同一个 Chrome 中继续。

### 5.7 上架后的安装验证需要注明入口

**现象**：`0.1.1` 的公开条目已可访问，Obsidian 内 Browse 一度搜不到。隔离库的宿主安装器可下载并启用正式版本，宿主会对 `main.js` 加入 `/* nosourcemap */` 尾缀。

**对策**：先看公开条目和官方镜像，再报告 Browse 搜索是否可用。使用宿主安装器验收时记下版本、安装入口和渲染结果。Release 构建证明和哈希使用原始下载文件。[客户端验收步骤](obsidian-community-release.md#正式审核与客户端验收)

在 Windows Obsidian 1.15.0 中，点击 Browse 后搜索框可能在单独的 `about:blank` 页面，而主窗口上还能看到设置搜索框。若等待搜索框超时，在隔离实例的 CDP 页面目标中找 `.mod-community-modal`，通过该窗口操作 Browse，在主窗口读取 `app.plugins`。独立窗口可能没有 `app`。这条路径已纳入 [发布安装验收](../tests/e2e/verify-release-install.mjs)。

### 5.8 正式审核排队后从管理页读取状态

**现象**：发布 `0.1.2` 后执行 `Check for new releases`，报告先显示 `Pending` 或部分结果。刷新触发检查的页面会再次请求检查，并遇到冷却提示。发布 `0.1.4` 时用 `bsk observe` 反复读取管理页，报告长时间停在 `Pending`。

**根因**：`Check for new releases` 点击后先跳到“A scan has been queued.”的确认页，报告在管理页异步生成；`bsk observe` 只读当前 DOM，不会让页面重新加载。`bsk navigate` 需要 `cooperate sync` 返回的 `context_id` 和顶层 `observation_id`（作为 `--context` / `--observation` 传入），传 `observation.observation_id` 会报 `this action needs an explicit current observation`。`Review branch` 预审同样需要重载才能看到从 `Pending` 变为 `Completed`。

**对策**：请求成功后回条目管理页，按版本和 SHA 找到正式报告。用 `bsk navigate <管理页 URL>` 按 10–15 秒间隔真正重载轮询，直到报告显示 `Completed`；不要刷新触发检查的页面，也不要只重复 `bsk observe`。记录错误、警告、建议和 `Build verification`，再核对公开条目的实际版本。[正式审核步骤](obsidian-community-release.md#正式审核与客户端验收)

### 5.9 对照实际行为解决预检的 ESLint 问题

- `no-control-regex` 命中脚本链接检测时，先核对 URL 解析规则。浏览器会忽略 URL 开头的 C0 控制字符和空格。检测代码需做同样的归一化，使用一条就地豁免并说明原因。[脚本链接检测](../src/render/script-permission.ts)
- `obsidianmd/no-misused-promises` 命中安装表单时，事件监听器用同步函数处理提交事件，再调用负责处理失败的异步安装函数。预检通过后，用 [安装 E2E](../tests/e2e/cases/agent-skill.e2e.mjs) 验证实际表单动作。[安装对话框](../src/view/agent-skill.ts)
- 门户预审不允许用 `eslint-disable` 禁用 `obsidianmd/*` 规则，否则整次预审直接 `Failed`（`Disabling 'obsidianmd/prefer-create-el' is not allowed.`）。对 DOMParser 产生的独立文档，`obsidianmd/prefer-create-el` 不能靠宿主 `createEl` 解决：先解析 `<base>`、`<html>`/`<head>`/`<body>`、`<style>` 片段，再用 `doc.importNode` 导入目标文档，避免把宿主 DOM 元素混入解析产物。由 [iframe 单测](../tests/render/iframe.test.ts) 与 [样式单测](../tests/render/stylesheets.test.ts) 覆盖。[iframe 文档构建](../src/render/iframe.ts) · [样式内联](../src/render/stylesheets.ts)
- `PluginSettingTab` 的 `display()` 在 Obsidian 1.13+ 已弃用；刷新设置页改用 `this.update()`，并用切换界面语言的 [设置 E2E](../tests/e2e/cases/settings.e2e.mjs) 验证页面即时刷新。
- 样式 `!important` 告警通过提高选择器优先级消除，守卫规则在 `.internal-embed.html-frame-guarded > *:not(.html-frame-host):not(style):not(script)` 上仍保持 `display: none`，由 [实时预览 E2E](../tests/e2e/cases/live-preview.e2e.mjs) 验证。

### 5.10 `bsk` 守护进程端口被占用时扩展不会跟随新端口

**现象**：在托管后台任务执行 `bsk daemon start --foreground --port 47821` 报 `bind WS server on 127.0.0.1:47821 ... (os error 10048)`（端口被其他程序占用）或 `os error 10013`（端口落在系统保留段）。改在空闲端口（如 `47822`）启动后 `bsk status --json` 的 `browsers` 为 `[]`，`bsk doctor` 报 `extension connected` 失败（0 browsers connected）。

**根因**：Chrome 扩展的 `Local port` 是固定值（本机为 `47821`，存在扩展 `Local Extension Settings/<扩展 ID>` 的 leveldb 中），守护进程换端口后扩展不会自动跟随；`~/.bsk/daemon.json` 残留的旧 pid/端口记录会误导排查。`bsk status`、`bsk doctor` 不接受 `--port`，端口只在 `daemon start` 时指定。

**对策**：先用 `netstat -ano | grep ':47821 '` 找到占用端口的进程并确认它是什么程序（本次为 `ZCode.exe`）；请用户退出该程序，或请用户在 Chrome 扩展弹窗把 `Local port` 改成新端口。然后在托管后台任务里以 `BSK_AUTO_START=0 bsk daemon start --foreground --port <端口> --daemon-idle 24h` 启动，在另一次独立 shell 调用里用 `BSK_AUTO_START=0 bsk status --json` 与 `BSK_AUTO_START=0 bsk doctor` 确认 `ws_port` 正确、`extension connected` 为 ok 且 `browsers` 至少有 1 个。不要改系统端口排除、不要删 `~/.bsk` 运行时文件，也不要只换端口不改扩展。

### 5.11 门户条目管理页直达地址

**现象**：从公开条目页逐级点进账号、插件列表再到管理页，多绕几步，且 `bsk` 每次页面切换都要重新 `cooperate sync` 取控制上下文。

**对策**：直接用已登录 Chrome 打开 `https://community.obsidian.md/account/plugins/html-frame`。`Review branch`（候选预审，输入完整候选 SHA 后等待 `Completed` 且 0 Error）、`Check for new releases`（正式审核）以及历史报告都在这一页。该条目已存在，不走 `New plugin`。[社区条目管理页](https://community.obsidian.md/account/plugins/html-frame) · [发版手册](obsidian-community-release.md#验收候选提交)

### 5.12 面向普通用户的发布说明写法

**现象**：发版说明按内部实现术语写（`layer`/`supports`/`media`、菱形依赖、`@import`、游离卡片、守卫样式、iframe），普通用户看不出对自己有什么影响。

**对策**：参考 [sub-page 0.2.1](https://github.com/aStudyMachine/sub-page/releases/tag/0.2.1) 的公开 Release 风格：中英双语各一节，小节用「Bug fixes / 问题修复」「Compatibility / 兼容性」，每条写成 `* **短标题**：用户可感知的结果`；把技术细节改写成实际表现，限制（如 0.1.4 时的「不会自动跳到锚点」）照实保留；但行为随后发生变化时要在新版发布说明里写明升级结果（0.1.5 起卡片会在加载完成后自动滚动到 `#锚点`）。改完同步更新 `CHANGELOG.md` 的当版摘要并跑 `npm run release:check`；只改说明文件时，在干净检出重新检出候选并复核 `npm run check` 与校验摘要即可，产物不变时无需重跑全量 E2E。[0.1.4 发布说明](release-notes/0.1.4.md)
