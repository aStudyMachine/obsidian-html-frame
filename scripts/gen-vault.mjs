/**
 * 生成 e2e 用的样例库：node scripts/gen-vault.mjs
 *
 * 刻意不复用真实笔记里那个被嵌入的 html —— 它没有外链样式表、
 * 没有图片、没有 @import，拿它验「外链 CSS 内联」会假通过。
 *
 * 产出 test-vault/sandbox：
 *   assets/sample.html          内联 style + 外链 link + @import 二级 + url() 相对图 + url(#gradient)
 *   assets/external/base.css    被 link 引用，内部再 @import sub/deep.css（url(../pic.png) 相对自身）
 *   assets/external/sub/deep.css
 *   assets/external/pic.png     1×1 PNG
 *   assets/broken.html          空文件（验证不崩）
 *   notes/embed.md              正常嵌入（带 CSS 形态尺寸 token）
 *   notes/native-size.md        原生 `|640x480`
 *   notes/missing.md            指向不存在的文件（降级卡片）
 *   notes/plain.md              内联 <style> 的静态页（验测高）
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const vault = path.join(process.cwd(), "test-vault", "sandbox");

await rm(vault, { recursive: true, force: true });
await mkdir(path.join(vault, "assets", "external", "sub"), { recursive: true });
await mkdir(path.join(vault, "notes"), { recursive: true });
await mkdir(path.join(vault, ".obsidian", "plugins", "html-frame"), { recursive: true });

// 1×1 透明 PNG，用来验证 url() 重写后能真的加载出像素
const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);
await writeFile(path.join(vault, "assets", "external", "pic.png"), PNG);

await writeFile(
	path.join(vault, "assets", "sample.html"),
	`<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<title>样例</title>
<link rel="stylesheet" href="./external/base.css">
<style>
  #local { color: rgb(0, 128, 0); }
</style>
</head>
<body>
  <h1 id="local">本地样式生效</h1>
  <p class="from-link" id="link">外链样式优先</p>
  <p class="from-import" id="import">@import 二级生效</p>
  <div class="with-bg" id="bg">背景图经 url() 重写</div>
  <div class="gradient" id="gradient">渐变不该被改坏</div>
  <a href="https://example.com/page" id="link-out">外部链接</a>
  <a href="#anchor-target" id="link-local">跳到页内目标</a>
  <img id="rel-img" src="./external/pic.png" alt="" width="1" height="1">
  <!-- 撑到 1200px：如果测高没生效，卡片会只有默认高度 -->
  <div style="height: 1200px"></div>
  <p id="anchor-target">页内锚点目标</p>
</body>
</html>
`,
	"utf8",
);

await writeFile(
	path.join(vault, "assets", "external", "base.css"),
	`@import "./sub/deep.css";
@import url("./sub/deep.css") screen;
.from-link { border: 3px solid rgb(200, 0, 0); }
.with-bg { width: 40px; height: 40px; background-image: url(./pic.png); background-size: cover; }
.gradient { width: 40px; height: 40px; background-image: linear-gradient(#000, url(#local)); }
`,
	"utf8",
);

// 注意 url(../pic.png)：相对的是 deep.css 自身（assets/external/sub/），不是 html
await writeFile(
	path.join(vault, "assets", "external", "sub", "deep.css"),
	`@import "../cycle-a.css";
.from-import { color: rgb(0, 0, 200); font-weight: 700; }
.deep-bg { background-image: url(../pic.png); }
`,
	"utf8",
);

// 循环引用：a → b → a，深度上限抓不住，靠当前导入链的祖先链判环拦住
await writeFile(
	path.join(vault, "assets", "external", "cycle-a.css"),
	`@import "./cycle-b.css";
`,
	"utf8",
);
await writeFile(
	path.join(vault, "assets", "external", "cycle-b.css"),
	`@import "./cycle-a.css";
`,
	"utf8",
);

await writeFile(path.join(vault, "assets", "broken.html"), "", "utf8");

// 反向依赖容器高度的布局：height:100vh + flex:1 撑满。
// 直接读 scrollHeight 会读到「当前 iframe 高度」，塌缩测高是为了让这类页面也有合理起点。
await writeFile(	path.join(vault, "assets", "viewport.html"),
	`<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; }
  .wrap { display: flex; flex-direction: column; height: 100vh; }
  .top { flex: 0 0 60px; background: rgb(240, 240, 250); }
  .fill { flex: 1; }
</style></head><body>
  <div class="wrap"><div class="top"></div><div class="fill"></div></div>
</body></html>
`,
	"utf8",
);

// 展开查看器用：内容明显高于卡片限定的 300px，且带可断言的 H1。
await writeFile(
	path.join(vault, "assets", "viewer.html"),
	`<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; padding: 16px; background: rgb(238, 238, 255); }
</style></head><body>
  <h1 id="viewer-target">Viewer Target</h1>
  <p>${"正文 ".repeat(200)}</p>
</body></html>
`,
	"utf8",
);

await writeFile(
	path.join(vault, "assets", "plain.html"),
	`<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; padding: 20px; background: rgb(250, 250, 240); }
  :root { --accent: rgb(0, 128, 64); }
  #root-var { color: var(--accent); }
  .box { width: min(920px, 100%); }
</style></head><body>
  <div class="box"><h1 id="root-var">root 变量与 min() 生效</h1></div>
  <!-- 400px 内容：没有尺寸 token 时应该被自动测出来（低于 70vh 上限，不会被夹取） -->
  <div style="height: 400px"></div>
</body></html>
`,
	"utf8",
);

await writeFile(
	path.join(vault, "notes", "embed.md"),
	`# 嵌入验收

CSS 形态尺寸 token（宽度 100%、高 700）：实际高度由内容测得。

![[sample.html|width: 100%; height: 700px]]
`,
	"utf8",
);

await writeFile(
	path.join(vault, "notes", "native-size.md"),
	`# 原生尺寸 token

![[plain.html|640x480]]
`,
	"utf8",
);

await writeFile(
	path.join(vault, "notes", "viewport.md"),
	`# 反向依赖容器高度

![[viewport.html]]
`,
	"utf8",
);

await writeFile(
	path.join(vault, "notes", "viewer.md"),
	`# 展开查看器

![[viewer.html|width: 100%; height: 300px]]
`,
	"utf8",
);

await writeFile(
	path.join(vault, "notes", "missing.md"),
	`# 降级

![[does-not-exist.html]]
`,
	"utf8",
);

await writeFile(
	path.join(vault, "notes", "plain.md"),
	`# 无尺寸 token

![[plain.html]]
`,
	"utf8",
);

await writeFile(
	path.join(vault, ".obsidian", "app.json"),
	JSON.stringify({ attachmentFolderPath: "assets", newLinkFormat: "shortest", alwaysUpdateLinks: true }, null, 2),
	"utf8",
);

// 样例验收默认禁用懒挂载，让渲染断言无需先滚动到卡片。
await writeFile(
	path.join(vault, ".obsidian", "plugins", "html-frame", "data.json"),
	JSON.stringify({ lazyMount: false, debug: true }, null, 2),
	"utf8",
);

await writeFile(
	path.join(vault, ".obsidian", "community-plugins.json"),
	JSON.stringify(["html-frame"], null, 2),
	"utf8",
);

await writeFile(
	path.join(vault, ".obsidian", "core-plugins.json"),
	JSON.stringify(["file-explorer", "global-search", "switcher", "graph", "backlink", "outgoing-link", "tag-pane", "page-preview", "templates", "note-composer", "command-palette", "editor-status", "bookmarks", "outline", "word-count", "file-recovery"], null, 2),
	"utf8",
);

console.log(`已生成样例库：${vault}`);
