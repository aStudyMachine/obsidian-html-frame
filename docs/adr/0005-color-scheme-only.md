# ADR-0005：跟随宿主 color-scheme，不覆盖文件自带的配色

- 状态：已采纳
- 日期：2026-11-30

## 背景

Obsidian 有自己的主题体系（`--background-primary`、`--text-normal`、`--interactive-accent` 等）。把 HTML 文件嵌进来时，有两种可能的做法：

1. 把 Obsidian 的 CSS 变量注入 iframe，让内容「看起来像 Obsidian 的一部分」。
2. 什么都不管，让文件用自己的样式。

首份真实文件自带完整调色板（`:root` 里定义了 `--ink`、`--muted`、`--blue` 等十几条，`color-scheme: light` 也写死了）。注入 Obsidian 变量等于把它的设计推翻重来。

但完全不管也有问题：深色模式下 iframe 里的 `<input>`、`<select>`、滚动条会按浅色渲染，在深色卡片里格外刺眼。

## 决策

只做最小干预：不覆盖文件自带的配色，其余一律不碰。

- 不注入 Obsidian 的 CSS 片段，也不注入 `styles.css` 的全局规则到 iframe 里，**不定义**任何与 Obsidian 同名的变量。
- 卡片外框（边距、圆角、阴影）用 Obsidian 变量，因为那是插件的 UI；内容区内部用文件自己的样式。
- 当前实现不显式写 `iframe.colorScheme`，也不额外注入 `--html-frame-*` 命名空间变量；原生控件与滚动条跟随宿主环境继承的 `color-scheme`，宿主配色通过 `prefers-color-scheme` 提供给页面。此前设计中提到的 `iframe.colorScheme` 同步与命名空间变量注入未落地。

## 后果

- 深色主题下，写死浅色配色的 HTML 文件会显示为一块亮色区域。这是**正确**的：文件的配色是作者的意图，插件不替作者改设计。
- 想让内容跟随明暗，作者需要在文件里写 `@media (prefers-color-scheme: dark)`。README 里给一段示例片段。
- 不定义同名变量，意味着未来若要做「强制套用 Obsidian 主题」只能是独立开关，不能是默认行为。
