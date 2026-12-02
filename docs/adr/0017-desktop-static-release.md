# ADR-0017 桌面端静态 HTML 首发

- 状态：已采纳
- 日期：2026-12-02

卡片和展开查看器共享固定的 iframe 沙箱设置，保留自动测高所需的 `allow-same-origin`，禁止嵌入内容执行脚本。旧设置里的脚本开关由设置迁移丢弃。需要交互的文件可以从工具条在系统浏览器中打开。

插件通过 Electron 提供本地 HTML 的外部打开操作。根据 [Obsidian 插件提交要求](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)，公开清单使用 `isDesktopOnly: true`。
