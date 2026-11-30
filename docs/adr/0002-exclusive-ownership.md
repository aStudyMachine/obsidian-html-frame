# ADR-0002：独占接管 —— 冲突时本插件主动退让，不渲染

- 状态：已采纳（2026-11-30 修订：初版是「提示后照常接管」，会与对方抢元素，已改）
- 日期：2026-11-30

## 背景

Vault 里已装社区插件 Embed HTML 2.7.1（mnaoumov），它同样用 `registerMarkdownPostProcessor` 扫 `.internal-embed[src]`，命中 `.html` 就把元素换成自己的 `iframe`。实时预览侧它还有一个 ViewPlugin 做同样的事。

Obsidian 的后处理器 API **没有「接管」语义**：`sortOrder` 只决定谁先执行，不能阻止后一个也执行。

实时预览侧更糟：embed-html 的 `HtmlEmbedRegistryComponent` 在 `onload` 里调 `app.embedRegistry.registerExtensions(htmlExtensions.list(), creator)`，之后 `Sa.loadFile` 一律用它的 creator 建组件，而这个组件在自己的 `applySize` 里会 `this.containerEl.setCssProps({ height, "max-height", "min-height", ... })` —— **直接把内联高度钉在我们的容器上**。我们把卡片当子节点塞进去，就被裁掉。

## 决策

**检测到 `embed-html` 启用时，本插件两条渲染路径都不接管。**

- 检测点放在每次扫描时（`plugin.shouldRender()`），不在 `onload` 缓存 —— 用户中途禁用 Embed HTML 后重载笔记就能立刻恢复，不必重启 Obsidian。
- 检测方式读 `app.plugins.enabledPlugins`（第三方插件可读的字段），不 patch 对方任何东西。
- 只弹一次 `Notice`（`conflictNoticed` 标志），说明「检测到 Embed HTML，本插件已停用渲染，请禁用后重载笔记」。
- 不做动态协商、不做「谁先跑谁赢」。

## 为什么是「退让」而不是「提示后照常接管」（对初版的修正）

初版写的是「提示然后照常接管」。这个方案在阅读视图里是**不确定的**：

- embed-html 先跑 → 我们的后处理器拿到的已经是它的 `div + iframe`，`.internal-embed` 没了，我们什么也不做，用户看到它的 400px 小卡。
- 我们先跑 → 我们赢，用户看到我们的卡片。

同一份笔记两次打开可能结果不同，取决于后处理器注册顺序与缓存状态。这种不确定性比「明确不工作」更难解释，用户也无法通过重试得到稳定结果。

而且实时预览侧它是**确定性地赢**（它占着 `embedRegistry`），我们即使接管也会被它的内联高度钉死。

所以改成确定性的退让：只要它开着，我们就完全不渲染、明确提示。用户禁用之后立刻恢复全功能。

## 后果

- 不卸载 = 本插件完全不渲染。这条必须写进 README 安装说明第一段，不能藏进 FAQ。
- 用户的实际路径是卸载 embed-html（已确认），所以这条是过渡期的安全网，不是长期共存方案。
- 本插件因此可以自由重写 `.internal-embed` 的 DOM 结构，不必迁就对方类名。
- 需要 `app.plugins.enabledPlugins` 这个字段。它是社区插件普遍读取的字段，但不在 `obsidian.d.ts` 的公开面里，所以实现里用结构化类型断言读取，不 `import` 任何内部模块。
