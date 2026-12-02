# ADR-0015 移动端隐藏依赖 Electron 的入口，而不是留着点了没反应

状态：已采纳
日期：2026-11-30

以下为移动端分支的设计记录。首次公开版本采用桌面端清单，见 [ADR-0017](0017-desktop-static-release.md)。

## 背景

`manifest.json` 里 `isDesktopOnly: false`，插件在移动端也会加载。但三处入口依赖 Electron：

- 工具条「在浏览器中打开」→ `window.require("electron").shell.openPath`
- 降级卡片「定位文件」→ `app.showInFolder`
- 降级卡片「外部打开」→ 同上 `shell.openPath`

移动端（Capacitor）没有 `window.require`，`getElectron()` 返回 `null`。原实现的写法是：

```ts
const electron = this.getElectron();
if (electron?.shell?.openPath) {
	void electron.shell.openPath(absolute);
}
```

条件不成立时什么都不发生——按钮点了没反应。用户没法区分"插件坏了"和"这个功能在手机上不支持"。

另一个选项是调用移动端系统的分享/打开能力，但 Obsidian 移动端没有公开 API 能打开一个本地 html 文件到系统浏览器；`showInFolder` 在移动端内部直接 return。

## 决策

按平台裁剪入口，而不是留着按钮再提示：

1. 工具条「在浏览器中打开」只在 `Platform.isDesktopApp` 为真时创建。
2. 降级卡片的「定位文件」与「外部打开」同样只在桌面端创建；移动端只留「重试」。
3. `openExternal()` 内部仍兜一层：拿不到 electron 时 `new Notice(t("notice.desktopOnly"))`，覆盖「桌面端但 require 被限制」这类边缘情况。

判据用 `Platform.isDesktopApp`（是否 Electron 桌面应用），不是 `isDesktop`（是否桌面 UI 模式）——后者在平板开启桌面布局时为真，但它没有 electron。

## 后果

- 移动端卡片功能完整：渲染、自动测高、刷新、复制路径、展开查看都不依赖 electron，仍然可用。
- 移动端没有「在浏览器中打开」这条路径。这是功能缺失，但比点了没反应诚实；README 与 story 55 都写清。
- 降级卡片在移动端只显示「重试」，用户仍能看到文件路径（说明文案里有），可以自己去文件管理器找。
- 单测可以覆盖判断分支：`tests/fixtures/obsidian.ts` 导出可写的 `Platform` 对象，测试里改字段即可模拟移动端。
