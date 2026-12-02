# ADR-0014：只用宿主公开 API，Node 能力只允许运行时探测

- 状态：已采纳
- 日期：2026-11-30

以下保留最初的移动端兼容性设计。首次公开版本采用桌面端清单，见 [ADR-0017](0017-desktop-static-release.md)。

## 背景

`manifest.json` 里 `isDesktopOnly: false`，插件要能在移动端加载。移动端的 Obsidian 没有 Node 运行时：任何 `import fs from "fs"`、`import { shell } from "electron"` 都会在**加载阶段**直接抛错，整个插件起不来（不是某个功能坏掉）。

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

**守卫脚本**：`npm run guard`（`scripts/guard.mjs`）扫 `src/**/*.ts`，命中静态导入 `node:*` / `electron` / `fs` / `path` / `os` / `child_process` 就退出码 1；`window.require("electron")` 与 `w.require("electron")` 在允许列表里。`npm run check` = guard + build + test。

## 为什么不用 `requestUrl`

`requestUrl` 是宿主 API，能绕 CORS。但 ADR-0004 已经把远程 URL 排除在范围外，本插件只读 vault 内的本地文件；为不存在的情况引一个能发网络请求的 API，是把攻击面白白放大。

## 后果

- 「在浏览器中打开」在移动端不显示按钮（`getElectron()` 返回 null）。
- 守卫脚本是正则扫描，不是 AST：字符串拼接绕过它（`"elec" + "tron"`）是可行的。这是有意的取舍 —— 守卫的目的是拦住无意的静态导入，不是防恶意代码。审查时看到 `require(` 字样仍应人工确认。
- 新增任何需要 Node 的功能前先想清楚移动端降级路径，不要直接 `import`。
