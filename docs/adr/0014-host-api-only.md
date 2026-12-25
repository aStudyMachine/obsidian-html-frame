# ADR-0014：只用宿主公开 API，Node 能力只允许运行时探测

- 状态：已采纳
- 日期：2026-11-30

以下保留最初的移动端兼容性设计。首次公开版本采用桌面端清单，见 [ADR-0017](0017-desktop-static-release.md)。

## 背景

最初方案曾计划以 `isDesktopOnly: false` 支持移动端。移动端缺少桌面 Node 和 Electron 运行时，静态导入 `fs` 或 `electron` 会使插件无法加载。

但有两件事确实需要桌面能力：

1. 「在浏览器中打开」要用 `shell.openPath`。
2. 打印时不该让 iframe 参与排版，只靠 CSS。

第 2 条纯 CSS 就能解决；第 1 条绕不开 Electron。

## 决策

**静态导入只允许宿主公开 API**：`obsidian` 包、`@codemirror/*` 的类型、标准 DOM/ES 内置。

**桌面能力只能运行时探测**，且形状固定：

```ts
const w = window as unknown as { require?: (id: string) => unknown };
if (typeof w.require !== "function") return null;      // 移动端没有，直接退出
try {
  return w.require("electron") as { shell?: { openPath: (p: string) => Promise<string> } };
} catch {
  return null;
}
```

三个要点：先 `typeof` 判断再调用、整体 try/catch、失败返回 `null` 让调用方降级（这里是弹「外部打开不可用」而不是崩）。

**守卫脚本**：`npm run guard`（`scripts/guard.mjs`）扫 `src/**/*.ts`，命中静态导入 `node:*` / `electron` / `fs` / `path` / `os` / `child_process` 就退出码 1；`window.require("electron")` 与 `w.require("electron")` 在允许列表里。`npm run check` = guard + lint + build + test，其中 `npm run lint` 是 ESLint 预检（见 [ADR-0020](0020-resource-loading-via-host-api.md) 同期引入的仓库 ESLint 配置）。

## Agent Skill 安装

构建时把仓库中的维护 Skill 和指令块作为文本打包进 `main.js`。安装使用当前库的公开 `Vault.adapter` 读写隐藏的 `.agents` 目录。安装路径应使用库内普通目录和文件，公开适配器无法可靠识别指向库外的文件系统链接。新文件先写入并校验同目录的暂存文件，再通过拒绝覆盖目标的 `DataAdapter.copy` 创建。

固定的 Skill 路径已有文件且内容与预览不同时，预览提示替换，用户需点击「覆盖安装」确认。手工安装的旧版也走同一流程，管理标记保留以兼容旧版插件。勾选写入库根 `AGENTS.md` 后，每次安装都使用当前 HTML Frame 界面语言。两种模板共用起止标记和 Skill 路径。已有标记块与预览不同时，在确认后原位替换并保留块外原文。Skill 先写入，指令写入失败时可重新预览并重试。

更新已有文件时先校验原文备份，再在 `DataAdapter.process` 中核对原文是否与预览一致。宿主开始写入后发生错误时保留备份并显示路径，供用户恢复。

## `requestUrl` 现在是首选路径

早期判断是「渲染路径无需 `requestUrl`」：ADR-0004 将嵌入目标限定为库内 HTML 文件，样式表读取走浏览器的 `fetch` 与 CORS 策略。

该判断已被 [ADR-0020](0020-resource-loading-via-host-api.md) 取代。现在 `requestUrl` 是允许且首选的远程资源加载路径：

- 远程资源（`http:` / `https:`）统一走 Obsidian 的 `requestUrl`，绕过浏览器 CORS 限制，并符合社区目录的审核要求；
- 库内资源（`app://` 与 `file://` 协议）统一走 vault adapter，不再直接调用 Node / Electron 的文件 API。

静态导入禁令仍然有效，且只针对 `node:*` / `electron` / `fs` / `path` / `os` / `child_process` 这类模块；它禁止的是**静态导入 Node/Electron 能力**，不禁止通过宿主公开 API（含 `requestUrl` 与 vault adapter）访问网络与文件。参见[网络访问说明](../../README.zh-CN.md#网络访问)。

## 后果

- 入口按 `Platform.isDesktopApp` 创建，调用时继续探测 Electron 能力。平台分支见 [ADR-0015](0015-mobile-hides-electron-entries.md)。
- 守卫脚本是正则扫描，不是 AST：字符串拼接绕过它（`"elec" + "tron"`）是可行的。这是有意的取舍 —— 守卫的目的是拦住无意的静态导入，不是防恶意代码。审查时看到 `require(` 字样仍应人工确认。
- 新增任何需要 Node 的功能前先想清楚移动端降级路径，不要直接 `import`。
