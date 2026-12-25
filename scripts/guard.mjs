#!/usr/bin/env node
/**
 * 守卫生成规则（验收标准 23 / ADR-0014）。
 *
 * src/ 里不允许出现静态的 node 内建模块与 electron 导入 —— 那会让插件在移动端加载即崩。
 * 允许的唯一形式是运行时探测：`w.require("electron")`，且必须被 typeof 判断包住
 * （见 src/render/card.ts 的 getElectron）。这里把它从源码里剔掉再匹配，其余一律报错。
 *
 * 实现上刻意不用逐行扫描：
 *  - `import {\n  readFileSync\n} from "node:fs"` 这种多行写法逐行永远拼不起来；
 *  - 行级白名单等于「一行里出现一次 w.require("electron") 就整行豁免」，
 *    `require("path"); w.require("electron");` 会整行放行。
 * 所以按整个文件（注释与字符串先置空）做多重匹配，白名单只剔出调用本身。
 *
 * 这只是正则，不是 AST：字符串拼接、变量别名都绕得过去。它拦的是「无意写出来的导入」，
 * 不防恶意代码 —— 见 ADR-0014。
 *
 *   npm run guard
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(repo, "src");

/** 模块名白名单之外的一切都算违规。 */
const MODULES = "node:[^\"']+|electron|fs|path|os|child_process";
const MODULE_SPEC = `["'](?:${MODULES})["']`;

const RULES = [
	// import x from "node:fs" / import {\n a,\n b\n} from "electron"
	{
		name: "静态导入",
		re: new RegExp(`\\bimport\\s(?:type\\s)?[^;]*?\\bfrom\\s*${MODULE_SPEC}`),
	},
	// export { readFileSync } from "node:fs" / export * from "electron"
	{
		name: "静态再导出",
		re: new RegExp(`\\bexport\\s(?:type\\s)?[^;]*?\\bfrom\\s*${MODULE_SPEC}`),
	},
	// import "node:fs"（裸副作用导入，没有 from）
	{ name: "副作用导入", re: new RegExp(`\\bimport\\s*${MODULE_SPEC}`) },
	// await import("node:fs")
	{ name: "动态导入", re: new RegExp(`\\bimport\\s*\\(\\s*${MODULE_SPEC}`) },
	// require("path") —— 白名单已剔除，剩下的都是违规
	{ name: "require 调用", re: new RegExp(`\\brequire\\s*\\(\\s*${MODULE_SPEC}`) },
];

/** 唯一放行的运行时探测：`w.require("electron")` / `window.require("electron")`。 */
const ALLOWED_RUNTIME = /[\w$]+\.\s*require\s*\(\s*["']electron["']\s*\)/g;

/**
 * 把注释置空（保留换行，偏移不变）。
 * 字符串要原样保留 —— 否则 `"app://"` 会被当成行注释从这里截断。
 */
function stripComments(text) {
	const out = text.split("");
	let state = "code";
	let quote = "";
	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i];
		const next = text[i + 1];
		if (state === "code") {
			if (ch === "/" && next === "/") {
				state = "line";
				out[i] = " ";
				continue;
			}
			if (ch === "/" && next === "*") {
				state = "block";
				out[i] = " ";
				continue;
			}
			if (ch === '"' || ch === "'" || ch === "`") {
				state = "string";
				quote = ch;
			}
			continue;
		}
		if (state === "line") {
			if (ch === "\n") state = "code";
			else out[i] = " ";
			continue;
		}
		if (state === "block") {
			if (ch === "*" && next === "/") {
				out[i] = " ";
				out[i + 1] = " ";
				i += 1;
				state = "code";
			} else if (ch !== "\n") {
				out[i] = " ";
			}
			continue;
		}
		// string：处理转义，遇到同种引号退出
		if (ch === "\\") {
			i += 1;
			continue;
		}
		if (ch === quote) {
			state = "code";
			quote = "";
		}
	}
	return out.join("");
}

function lineOf(text, index) {
	let line = 1;
	for (let i = 0; i < index; i += 1) if (text[i] === "\n") line += 1;
	return line;
}

const problems = [];

function walk(dir) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			walk(full);
			continue;
		}
		if (!entry.name.endsWith(".ts")) continue;

		const raw = fs.readFileSync(full, "utf8");
		// 注释先置空，再把放行的运行时探测替换成等长空白 —— 偏移不变，行号还算得准。
		let text = stripComments(raw).replace(ALLOWED_RUNTIME, (match) => " ".repeat(match.length));

		for (const rule of RULES) {
			const global = new RegExp(rule.re.source, "g");
			for (const match of text.matchAll(global)) {
				const line = lineOf(text, match.index ?? 0);
				const source = raw.split(/\r?\n/)[line - 1]?.trim() ?? "";
				problems.push(`${path.relative(repo, full)}:${line}  [${rule.name}]  ${source}`);
			}
		}
	}
}

if (!fs.existsSync(srcDir)) {
	console.error(`找不到源码目录：${srcDir}`);
	process.exit(1);
}

walk(srcDir);

if (problems.length > 0) {
	console.error("发现静态的 node/electron 导入（ADR-0014）：");
	for (const problem of problems) console.error(`  ${problem}`);
	console.error('\n唯一允许的形式是 w.require("electron") 运行时探测。');
	process.exit(1);
}

console.log("guard 通过：src/ 没有静态的 node/electron 导入。");
