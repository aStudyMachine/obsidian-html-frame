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

**阅读视图：替换元素。** `card.el` 直接 `replaceWith(embed)`，且必须**同步**执行。

两个理由：

- 只隐藏不替换 → 元素仍命中 `.internal-embed:not(.is-loaded)`，`MarkdownRenderer.postProcess` 跑完所有后处理器后会同步 `findAll` 一遍再 `Sa.load`，往里面再塞一个原生 file-embed。
- 异步替换（先 `await` 读文件再换）→ 那一轮 `Sa.load` 已经把官方卡片塞进去了，白跑一次还闪一下。所以同步换成骨架（loading 态），内容再异步填。

**实时预览：保留元素，往里挂 host。** 与 clean-mermaid 同构：

```ts
const host = embed.createDiv({ cls: "html-frame-host" });
host.appendChild(card.el);
embed.addClass("html-frame-guarded");
hideNativeChildren(embed);
```

CSS 用父级选择器按住原生子节点：

```css
.html-frame-guarded > *:not(.html-frame-host):not(style):not(script) { display: none !important; }
```

**必须靠父级类规则而不是一次性给子节点加类** —— 官方渲染器之后还会异步往这个 widget 里追加输出，一次性加类盖不住后来的。clean-mermaid `src/livepreview.ts:176` 的 `hideCoreOutput` 注释也写了同一条结论。

### 实时预览必须自己截住 click，否则点一下就换笔记

`html` 没有 embed creator，`Sa.loadFile` 落到 `UN` 类，它给 **widget 根节点**（也就是 `.internal-embed`）注册了：

```js
containerEl.addEventListener("click", (n) => app.workspace.getLeaf(X.isModEvent(n)).openFile(file));
```

卡片是同一个 widget 里的子节点，事件从卡片冒泡上去就命中这条监听；普通单击 `getLeaf(false)` 拿当前 leaf，`openFile(html)` 直接把宿主笔记换掉。实测路径：光标落在卡片 padding、工具条空白或边框上单击。

所以 `scanLivePreview` 建完 host 立刻加：

```ts
host.addEventListener("click", (event) => event.stopPropagation());
```

挂在 host 上而不是 `.internal-embed`：事件从卡片 target 冒泡到 host 时先被截住，永远到不了 widget 根。工具条按钮自己也有 `stopPropagation`，但卡片空白区没有，必须由 host 兜底。

阅读视图不需要这条 —— 那个 `.internal-embed` 已被 `replaceWith` 掉，监听随之消失。

### 单卡片尺寸写回

尺寸存放在宿主笔记的这一条 Wiki 嵌入里。阅读视图按渲染段落和元数据索引的顺序匹配嵌入。Obsidian 可能复用段落 DOM 来显示另一处相同内容，点击时须重新调用 `getSectionInfo` 获取当前位置和笔记快照。实时预览通过当前编辑器的 widget 位置定位。保存时比较笔记快照，发生变化时提示重新打开对话框。实时预览通过编辑器事务写回，可撤销。阅读视图在同一笔记有编辑器打开时也使用编辑器事务，否则使用 `Vault.process` 核对后写回。

实时预览的表格和标注框可能由嵌套渲染器生成卡片。此时 `getSectionInfo` 可能返回空值，`posAtDOM` 也可能只给出外层 widget 的起点。无法定位到具体嵌入时收起设置入口，用户可在阅读视图操作。阅读视图写回表格尺寸时对管道加反斜杠转义，以保留相邻单元格。

阅读视图会按引用顺序重排脚注。脚注容器报告的段落范围可能不含脚注定义里的嵌入。渲染卡片和索引位置无法完整对应时拒绝写回，尤其是两条内容相同、单凭路径和尺寸无法区分的嵌入。回归用例见 [单卡片尺寸 E2E](../../tests/e2e/cases/card-size.e2e.mjs)。

Obsidian 保存尺寸或撤销编辑时可能原地更新 widget 的 `alt`、`width`、`height` 属性。监听这些属性变化，并复用卡片及 iframe 更新尺寸。两个渲染入口和同一行重复嵌入由 `card-size` E2E 验证。

## 为什么阅读视图不能也用「保留 + 叠加」

阅读视图里叠加会让原生 file-embed 卡片留在 DOM 里（被隐藏但仍在），它自己会去读文件、建 iframe、跑 layout，纯属浪费；而且它的内联 `height` 可能盖到我们的容器上。替换掉最干净。

反过来实时预览不能替换，理由如上（widget 根）。两条路径手法相反不是不统一，是宿主结构不同。

## 后果

- `src/live/postprocessor.ts` 里两个函数必须分开写，不能提取成一个「通用接管」。
- 每次重扫都要对已 guarded 的 widget 重新 `hideNativeChildren`（官方可能又追加了节点）。
- 实时预览的 host 必须截 click，否则单击卡片空白区会把宿主笔记换成 html（见上）。这条没有编译期保障，靠 e2e 拦住。
- 选择器 `.internal-embed[src]` 依赖 Obsidian 内部类名，是事实上的私有契约。失效时表现为「不接管」（原生占位卡片），不会崩。
- 实时预览侧一旦改成 `replaceWith`，e2e 用例 `live-preview` 的第一条断言（`.internal-embed` 必须还在）会立刻失败 —— 这就是它的守门作用。
