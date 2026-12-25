# ADR-0007：两条渲染路径用两种相反的接管手法

- 状态：已采纳（2026-11-30 修订：初版让两条路径都替换元素，实时预览那条是错的）
- 日期：2026-11-30

## 背景

Obsidian 有两条完全不同的渲染路径：

- **阅读视图**：`.internal-embed` 是 `registerMarkdownPostProcessor` 拿到的普通后处理器产物。
- **实时预览**：嵌入由内置 widget 生成，插件没有「这个扩展名由你渲染」的钩子。

两条路径的宿主元素长得一样（都是 `.internal-embed[src]`），但**在 DOM 里的地位不同**，这一点决定了接管手法必须相反。

## 关键事实：实时预览的 `.internal-embed` 是 widget 根 DOM

asar 取证（`Hx.initDOM` / 基类 `toDOM` / `resizeWidget`）：

```js
// initDOM
let l = this.containerEl = createDiv("internal-embed");
...
return this.resizeWidget(e, l), l;      // ← 返回值就是 widget 的 DOM

// toDOM
toDOM(e) { let i = this.containerEl; return i || (this.containerEl = i = this.initDOM(e)), i }

// resizeWidget
resizeWidget(e, i) {
  this.resizeObserver ||= new ResizeObserver(() => e.requestMeasure());
  this.resizeObserver.observe(i, { box: "border-box" });
}

// 基类
get estimatedHeight() { return 100 }
```

于是 `replaceWith` 这个元素有两个后果：

1. widget 持有的 DOM 引用变成游离节点，CodeMirror 量不到高度，退回 `estimatedHeight = 100` 记账 —— 一张 700px 的卡片会被当成 100px，**直接压到后面的正文上**。
2. 那个 `ResizeObserver` 观察的是游离节点，回调永远不会来 —— 自动测高整个失效。

## 决策

**阅读视图：同步替换元素。** 调用 `embed.replaceWith(card.el)`。

两个理由：

- 只隐藏不替换 → 元素仍命中 `.internal-embed:not(.is-loaded)`，`MarkdownRenderer.postProcess` 跑完所有后处理器后会同步 `findAll` 一遍再 `Sa.load`，往里面再塞一个原生 file-embed。
- 异步替换（先 `await` 读文件再换）→ 那一轮 `Sa.load` 已经把官方卡片塞进去了，白跑一次还闪一下。所以同步换成骨架（loading 态），内容再异步填。

**实时预览：保留元素，往里挂 host。** 与 clean-mermaid 同构：

```ts
const host = embed.createDiv({ cls: "html-frame-host" });
host.replaceChildren(card.el);
embed.addClass("html-frame-guarded");
hideNativeChildren(embed);
```

CSS 用父级选择器按住原生子节点：

```css
.internal-embed.html-frame-guarded > *:not(.html-frame-host):not(style):not(script) { display: none; }
```

**必须靠父级类规则而不是一次性给子节点加类** —— 官方渲染器之后还会异步往这个 widget 里追加输出，一次性加类盖不住后来的。clean-mermaid `src/livepreview.ts:176` 的 `hideCoreOutput` 注释也写了同一条结论。

### 实时预览必须自己截住 click，否则点一下就换笔记

`html` 没有 embed creator，`Sa.loadFile` 落到 `UN` 类，它给 **widget 根节点**（也就是 `.internal-embed`）注册了：

```js
containerEl.addEventListener("click", (n) => app.workspace.getLeaf(X.isModEvent(n)).openFile(file));
```

原生监听收到单击就可能把当前标签页换成 HTML 文件。点击有两条路径。

- 点击插件卡片的空白处，事件经过 `.html-frame-host` 冒泡到 widget 根。`scanLivePreview` 在 host 上截断冒泡，卡片按钮仍可先处理各自的点击。
- 点击原生 widget 的留白，目标就是 `.internal-embed.html-frame-guarded`，事件路径不经过 host。编辑器扩展在 `contentDOM` 的捕获阶段拦截这个目标，并随编辑器扩展销毁移除监听。卡片按钮和未接管的原生嵌入无需经过这道拦截。

[查看器 E2E](../../tests/e2e/cases/viewer.e2e.mjs) 用坐标点击留白，确认命中原生 widget 且当前文件仍是宿主笔记。

阅读视图不需要这条 —— 那个 `.internal-embed` 已被 `replaceWith` 掉，监听随之消失。

### 游离卡片销毁与卸载还原

CodeMirror 可暂时把 widget 移出页面再挂回同一 DOM；阅读视图虚拟滚动也会暂时摘下 section，重新挂回时保留 `rendered = true` 与内部 DOM，不重跑 postprocessor。若此时触发 `file-open`，`pruneDetachedCards` 对所有 `!card.el.isConnected` 的卡片一律调用 `card.destroy()`（断开 `ResizeObserver`、置空 iframe `srcdoc`、停掉脚本）并从索引移除；只删索引会让旧 iframe 在脱离索引后无法被 `invalidateScripts` 停掉。

两条路径在销毁与卸载时的 DOM 处理不同：

- **实时预览**：普通 `card.destroy()` 只移除卡片自身，不能拆掉外层 host（`scanLivePreview` 复用 host 时会先 `existing.card.destroy()` 再 `host.replaceChildren(card.el)`）。插件卸载（`onunload`）或编辑器扩展销毁（`view-plugin` `destroy()`）时调用 `teardownLivePreview`，销毁 `liveCards` 中的卡片、清空 host 内 iframe、移除 `GUARD_CLASS` 与子节点的 `HIDDEN_CLASS`，让原生子节点恢复显示。插件重载后扫描同一个 widget 时复用空 host，并先清空残留 iframe `srcdoc`。
- **阅读视图**：接管时包装 `card.destroy`，在原父容器仍存在时把卡片原位替换回浅克隆的干净 `.internal-embed`（去掉 `data-html-frame-processed` 与 `is-loaded`），再执行原 `destroy`。这样游离卡片销毁后不会留白；占位通过 `WeakMap` 记录上下文并打上还原标记，由共享的单个 `MutationObserver` 在占位重新 `isConnected` 时重新接管建卡。被 `rerender(true)` `empty()` 丢弃的 section 里的占位不再 `isConnected`，Observer 跳过它们，上下文随 `WeakMap` 自动回收。

卸载顺序（asar 时序）：`Component.unload` 先卸载子组件并注销事件（注销 postprocessor 触发 `post-processor-change` → `rerender(true)`，异步从缓存 HTML 重建阅读视图 DOM），最后才执行插件 `onunload()`。因此 `onunload()` 先调用 `teardownReadingView()`（断开重挂 Observer、去掉占位还原标记，阻止卸载过程中重建卡片）和 `teardownLivePreview(document)`，再遍历 `this.cards` 逐个 `card.destroy()` 并清空索引。重载插件后由重新注册的 postprocessor 与 `scanLivePreview` 正常建卡。

排查双渲染时先核对活动视图中的嵌入和 host 数量。若单个 host 内有两张卡片，且只有后一张在插件索引中，检查插件卸载和 widget 复用。[实时预览 E2E](../../tests/e2e/cases/live-preview.e2e.mjs) 覆盖 widget 脱离期间触发 `file-open` 后重新挂载、重新挂载后的插件重载，以及新版复用仍含旧卡片的 host；[阅读视图 E2E](../../tests/e2e/cases/reading-view.e2e.mjs) 覆盖子路径嵌入、阅读视图禁用/启用插件还原，以及阅读视图 section 暂时脱钩触发 `file-open` 后重挂恢复。

### 单卡片尺寸写回

- 尺寸存放在宿主笔记中的单次 Wiki 嵌入引用。相同路径和尺寸的引用可以出现在同一行，定位时需要核对具体的源码范围。带 `#` / `?` 子路径的引用按完整引用路径（`EmbedRef.rawPath`）与 `readWikiEmbed().path` 比对，写回时保留 `#锚点` 不丢。
- 阅读视图在点击时调用 `getSectionInfo`，取得段落范围和笔记快照。在该范围内核对元数据索引与渲染卡片的数量和顺序，并逐项比对源码 token。Obsidian 复用段落 DOM 时，卡片挂载时的范围可能已经过期。
- 实时预览用当前 CodeMirror 实例的 `editorInfoField` 与 widget 位置定位。每个分屏绑定各自的笔记和编辑器。表格或标注框中的嵌套渲染器可能拿不到段落范围，或只拿到外层 widget 位置，因此这些卡片可能没有「调整尺寸」入口。阅读视图的脚注可能重排或报告合成段落范围，无法完整匹配时提示用户直接编辑语法。
- 保存前核对笔记快照，对已变化的内容拒绝写回。实时预览和带有同文件编辑器的阅读视图通过编辑器事务写回，支持撤销。其余阅读视图通过 `Vault.process` 在写入时核对内容，并保留磁盘的 CRLF 换行。表格单元格中的 Wiki 尺寸分隔符使用 `\|`。
- Obsidian 可能在保存或撤销时原地更新 widget 的 `src`、`alt`、`width`、`height`。监听这组属性，在文件引用和宿主笔记相同时复用原卡片及 iframe 更新尺寸。

[单卡片尺寸 E2E](../../tests/e2e/cases/card-size.e2e.mjs) 核对重复嵌入、表格相邻单元格、脚注重排、撤销与过期快照。宿主复用和写回时序的排查方法见[项目经验](../agent-lessons.md#112-阅读视图复用段落后旧源码位置会失效)。

## 为什么阅读视图不能也用「保留 + 叠加」

阅读视图里叠加会让原生 file-embed 卡片留在 DOM 里（被隐藏但仍在），它自己会去读文件、建 iframe、跑 layout，纯属浪费；而且它的内联 `height` 可能盖到我们的容器上。替换掉最干净。

反过来实时预览不能替换，理由如上（widget 根）。两条路径手法相反不是不统一，是宿主结构不同。

## 后果

- `src/live/postprocessor.ts` 里两个函数必须分开写，不能提取成一个「通用接管」。
- 每次重扫都要对已 guarded 的 widget 重新 `hideNativeChildren`（官方可能又追加了节点）。
- 选择器 `.internal-embed[src]` 依赖 Obsidian 内部类名，是事实上的私有契约。失效时表现为「不接管」（原生占位卡片），不会崩。
- 实时预览侧一旦改成 `replaceWith`，e2e 用例 `live-preview` 的第一条断言（`.internal-embed` 必须还在）会立刻失败 —— 这就是它的守门作用。
