# ADR-0017 桌面端静态 HTML 首发

- 状态：已采纳
- 日期：2026-12-02

卡片和展开查看器共享固定的 iframe 沙箱 `allow-same-origin allow-popups allow-popups-to-escape-sandbox`。`allow-same-origin` 保留父窗口自动测高所需的权限。嵌入内容禁用脚本，旧设置里的脚本开关由迁移丢弃。需要脚本交互的文件可以从工具条在系统浏览器中打开。HTML 和样式引用的远程资源仍可能发出网络请求，见[网络访问说明](../../README.zh-CN.md#网络访问)。

插件通过 Electron 提供本地 HTML 的外部打开操作。根据 [Obsidian 插件提交要求](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)，公开清单使用 `isDesktopOnly: true`。
