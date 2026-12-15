#!/usr/bin/env node
/**
 * 留白 / 边距定位探针：在真实库里打开一篇笔记，把目标元素到编辑器的整条盒模型链打出来。
 *
 * 解决的是「卡片上方那块留白是谁给的」这类问题：肉眼看到一条空白，可能是正文空行、
 * 上级容器的 padding、卡片自己的 margin、或工具条的内边距，一条链上有四五个候选。
 * 本脚本一次给出：每层的 rect / margin / padding / border、相邻两层的间距、
 * 间距里命中哪个元素、以及目标元素上方最近的正文块有多远。
 *
 * 用法（不硬编码任何本机路径）：
 *   npm run probe -- --vault Vault --note "笔记路径.md"
 *   npm run probe -- --vault Vault --note "笔记.md" --selector ".html-frame-toolbar button"
 *   npm run probe -- --vault Vault --note "笔记.md" --mode preview
 *   npm run probe -- --vault Vault --note "笔记.md" --css "去上边距=.html-frame-card{margin-top:0!important}"
 *   npm run probe -- --vault Vault --note "笔记.md" --shot probe.png --json
 *
 * 选项：
 *   --vault <库名|路径>   必填，Obsidian 里注册过的库名或完整路径
 *   --note <库内路径>     必填，要打开的笔记（相对库根）
 *   --selector <css>      目标元素，默认 ".html-frame-card"
 *   --mode <source|preview>  默认 source（实时预览）
 *   --css "<标签>=<css>"  注入一份样式后再测一次，可重复；用于对比「改前 / 改后」
 *   --shot <文件>         在临时目录外另存一张截图（PNG）
 *   --scale <n>           截图缩放，默认 2
 *   --json                只输出 JSON，便于别的脚本消费
 *   --keep                保留临时目录（排查「为什么量到 0」时用）
 *
 * 约定：探针跑的是**工作区当前构建**，不是库里已装的那份 —— 先 npm run build。
 * 要测库里已装的那份，加 --deployed。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PLUGIN_ARTIFACTS } from "./plugin-artifacts.mjs";
import { listVaultNames, looksLikePath, matchVault, obsidianRegistryPath, readVaultPaths } from "./resolve-vault.mjs";
import {
	cleanupWorkDir,
	createSession,
	ensurePlugin,
	hideWindow,
	locateObsidian,
	openNote,
	prepareProfile,
} from "../tests/e2e/lib/obsidian.mjs";
import { sleep } from "../tests/e2e/lib/cdp.mjs";
import { waitFor } from "../tests/e2e/lib/dom.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const PLUGIN_ID = "html-frame";

function usage(message) {
	if (message) console.error(`\n${message}`);
	console.error(`用法: npm run probe -- --vault <库名|路径> --note <库内路径> [--selector <css>] [--mode source|preview]`);
	console.error(`选项: --css "<标签>=<css>"（可重复） --shot <文件> --scale <n> --json --keep --deployed`);
	const registry = readVaultPaths(obsidianRegistryPath());
	if (registry.error) console.error(`\n（${registry.error}，所以 --vault 只能给完整路径）`);
	else console.error(`\nObsidian 里已注册的库: ${listVaultNames(registry.paths).join(", ") || "（空）"}`);
	process.exit(1);
}

function parseArgs(argv) {
	const options = { selector: ".html-frame-card", mode: "source", css: [], scale: 2 };
	const single = { "--vault": "vault", "--note": "note", "--selector": "selector", "--mode": "mode", "--shot": "shot", "--scale": "scale" };
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--json") options.json = true;
		else if (arg === "--keep") options.keep = true;
		else if (arg === "--deployed") options.deployed = true;
		else if (arg === "--css") {
			const value = argv[++index];
			if (!value || !value.includes("=")) usage(`--css 需要 "<标签>=<css>"，收到 ${JSON.stringify(value)}`);
			const at = value.indexOf("=");
			options.css.push({ label: value.slice(0, at), css: value.slice(at + 1) });
		} else if (single[arg]) {
			const value = argv[++index];
			if (!value) usage(`${arg} 缺少取值`);
			options[single[arg]] = value;
		} else usage(`看不懂的参数 ${arg}`);
	}
	if (!options.vault) usage("缺少 --vault");
	if (!options.note) usage("缺少 --note");
	if (!["source", "preview"].includes(options.mode)) usage(`--mode 只支持 source / preview，收到 ${options.mode}`);
	return options;
}

function resolveVault(query) {
	if (looksLikePath(query) || fs.existsSync(query)) {
		if (!fs.statSync(path.join(query, ".obsidian"), { throwIfNoEntry: false })?.isDirectory()) {
			usage(`"${query}" 看起来不是 vault：旁边没有 .obsidian 目录`);
		}
		return path.resolve(query);
	}
	const registry = readVaultPaths(obsidianRegistryPath());
	const result = matchVault(registry.paths, query);
	if (result.status === "ok") return result.path;
	if (result.status === "ambiguous") {
		usage(`库名 "${query}" 匹配到多个路径：\n  ${result.matches.map((item) => item.path).join("\n  ")}\n请改用完整路径`);
	}
	usage(`没找到库 "${query}"`);
}

/** 复制真实库到临时目录；重目录不复制，省掉同步盘那几十秒。 */
const SKIP_DIRS = new Set([".git", "node_modules", ".trash", ".cache", "tmp"]);

function copyVault(source, destination) {
	fs.cpSync(source, destination, {
		recursive: true,
		filter: (from) => !SKIP_DIRS.has(path.basename(from)),
	});
	// 上次的窗口布局会让新实例停在旧状态：卡片量到 0×0、elementFromPoint 命中侧边栏。
	fs.rmSync(path.join(destination, ".obsidian", "workspace.json"), { force: true });
}

function overlayBuild(vault) {
	const pluginDir = path.join(vault, ".obsidian", "plugins", PLUGIN_ID);
	fs.mkdirSync(pluginDir, { recursive: true });
	const missing = [];
	for (const file of PLUGIN_ARTIFACTS) {
		const source = path.join(repo, file);
		if (!fs.existsSync(source)) missing.push(file);
		else fs.copyFileSync(source, path.join(pluginDir, file));
	}
	if (missing.length) throw new Error(`缺少构建产物 ${missing.join(", ")}（先 npm run build）`);
}

/** 页面里跑的测量：目标元素 → 编辑器，逐层盒模型 + 间距归属 + 间距命中元素 + 上方最近的正文块。 */
const MEASURE = `((selector) => {
	// 同一个叶子可能同时留着两种宿主视图的卡片（阅读视图 / 实时预览），
	// 宿主保留的那份宽高是 0，必须取可见的那份，否则量到的一切都是 0。
	const target = [...document.querySelectorAll(selector)].find((element) => element.getClientRects().length > 0);
	if (!target) return null;

	const name = (element) => {
		const cls = String(element.className || "").trim().split(/\\s+/).filter(Boolean).slice(0, 3).join(".");
		return element.tagName.toLowerCase() + (cls ? "." + cls : "");
	};
	const describe = (element) => {
		const style = getComputedStyle(element);
		const rect = element.getBoundingClientRect();
		return {
			el: element,
			name: name(element),
			top: +rect.top.toFixed(1),
			bottom: +rect.bottom.toFixed(1),
			height: +rect.height.toFixed(1),
			width: +rect.width.toFixed(1),
			marginTop: parseFloat(style.marginTop) || 0,
			marginBottom: parseFloat(style.marginBottom) || 0,
			paddingTop: parseFloat(style.paddingTop) || 0,
			paddingBottom: parseFloat(style.paddingBottom) || 0,
			borderTop: parseFloat(style.borderTopWidth) || 0,
			borderBottom: parseFloat(style.borderBottomWidth) || 0,
			display: style.display,
		};
	};

	const chain = [];
	for (let element = target; element && element !== document.body; element = element.parentElement) {
		chain.push(describe(element));
		// 到内容容器为止：再往上（cm-sizer / cm-scroller）量到的是属性区、滚动偏移，不是留白。
		// 注意这里是模板字符串，正则里的 \b 必须写成 \\b，否则变成退格符。
		if (/cm-content\\b|markdown-preview-section|markdown-preview-view/.test(String(element.className))) break;
	}

	const plain = (entry) => {
		const { el, ...rest } = entry;
		return rest;
	};

	const x = (() => {
		const rect = target.getBoundingClientRect();
		return Math.round(rect.left + rect.width / 2);
	})();
	const hit = (y) => {
		const element = document.elementFromPoint(x, y);
		return element ? name(element) : null;
	};

	// 相邻层间距 = 父层 padding/border + 子层 margin（折叠穿出）+ 前面兄弟块。
	// 三者可能同时存在，按这个顺序扣，扣不干净的才叫未解释。
	const gaps = [];
	for (let index = 0; index + 1 < chain.length; index += 1) {
		const child = chain[index];
		const parent = chain[index + 1];
		const offset = +(child.top - parent.top).toFixed(1);
		let remaining = offset;

		const parts = [];
		if (parent.paddingTop) {
			parts.push("父 padding-top " + parent.paddingTop);
			remaining = +(remaining - parent.paddingTop).toFixed(1);
		}
		if (parent.borderTop) {
			parts.push("父 border-top " + parent.borderTop);
			remaining = +(remaining - parent.borderTop).toFixed(1);
		}
		if (child.marginTop) {
			parts.push("子 margin-top " + child.marginTop);
			remaining = +(remaining - child.marginTop).toFixed(1);
		}

		// 前面还有兄弟块占位时，先归给它。
		const before = [];
		let sibling = child.el.previousElementSibling;
		while (sibling && remaining > 0.5) {
			const rect = sibling.getBoundingClientRect();
			before.push({ el: name(sibling), height: +rect.height.toFixed(1), text: (sibling.textContent || "").trim().slice(0, 24) });
			remaining = +(remaining - rect.height).toFixed(1);
			sibling = sibling.previousElementSibling;
		}

		// 兄弟块凑不满时，看是不是更内层的 margin-top 折叠穿出来了（父层没 padding/border 才穿得出）。
		const collapsed = [];
		if (remaining > 0.5) {
			for (let deeper = index; deeper >= 0; deeper -= 1) {
				const inner = chain[deeper];
				if (inner.marginTop <= 0) continue;
				let blocked = false;
				for (let between = deeper + 1; between <= index + 1; between += 1) {
					if (chain[between].paddingTop > 0 || chain[between].borderTop > 0) blocked = true;
				}
				if (blocked) continue;
				collapsed.push({ el: inner.name, marginTop: inner.marginTop });
				remaining = +(remaining - inner.marginTop).toFixed(1);
			}
		}

		gaps.push({
			between: parent.name + " → " + child.name,
			offset,
			parts: parts.length ? parts.join(" + ") : "无",
			before,
			collapsed,
			unexplained: remaining > 0.5 ? remaining : 0,
			hitAbove: offset > 0 ? hit(parent.top + offset / 2) : null,
		});
	}

	// 上方最近的、有高度的兄弟块：回答「离上方正文有多远」。只算目标本身和它所在的嵌入根，
	// 中间那些 flex 包装层的 prev 都是同一层内部的东西，算了也是噪声。
	const prevBlocks = [];
	const seen = new Set();
	for (const entry of chain) {
		const isTarget = entry === chain[0];
		const isWidget = /internal-embed|markdown-preview-section/.test(String(entry.el.className));
		if (!isTarget && !isWidget) continue;
		let sibling = entry.el.previousElementSibling;
		while (sibling) {
			const rect = sibling.getBoundingClientRect();
			if (rect.height > 2 && !seen.has(sibling)) {
				seen.add(sibling);
				prevBlocks.push({
					of: entry.name,
					prev: name(sibling),
					text: (sibling.textContent || "").trim().slice(0, 40),
					distance: +(entry.top - rect.bottom).toFixed(1),
				});
				break;
			}
			sibling = sibling.previousElementSibling;
		}
	}

	return {
		selector,
		target: plain(chain[0]),
		chain: chain.map(plain),
		gaps,
		prevBlocks,
	};
})`;

function format(result, label) {
	const lines = [];
	lines.push(`── ${label} ──`);
	if (!result) {
		lines.push("  没找到目标元素（笔记里没有匹配的选择器？）");
		return lines.join("\n");
	}
	lines.push(`  目标 ${result.target.name}  ${result.target.width}×${result.target.height}  top=${result.target.top} bottom=${result.target.bottom}`);
	lines.push("");
	lines.push("  层（目标 → 编辑器）:");
	for (const [index, entry] of result.chain.entries()) {
		const indent = "  ".repeat(index + 1);
		lines.push(
			`${indent}${entry.name}  top=${entry.top} h=${entry.height}  margin ${entry.marginTop}/${entry.marginBottom}  padding ${entry.paddingTop}/${entry.paddingBottom}`,
		);
	}
	if (result.gaps.length) {
		lines.push("");
		lines.push("  相邻层间距:");
		for (const gap of result.gaps) {
			lines.push(`    ${gap.offset}px  ${gap.between}`);
			lines.push(`          自身给: ${gap.parts}`);
			if (gap.before.length) {
				for (const item of gap.before) {
					lines.push(`          前面兄弟: ${item.el} h=${item.height}  "${item.text}"`);
				}
			}
			if (gap.unexplained) lines.push(`          未解释差额: ${gap.unexplained}px`);
			for (const item of gap.collapsed) {
				lines.push(`          折叠穿出: ${item.el} 的 margin-top ${item.marginTop}（父层无 padding/border，外边距合并到外层）`);
			}
			if (gap.hitAbove) lines.push(`          间距中点命中: ${gap.hitAbove}`);
		}
	}
	if (result.prevBlocks.length) {
		lines.push("");
		lines.push("  上方最近的块:");
		for (const item of result.prevBlocks) {
			lines.push(`    ${item.distance}px  ${item.of} ← ${item.prev}  "${item.text}"`);
		}
	}
	return lines.join("\n");
}

async function captureShot(page, result, file, scale) {
	const card = result?.chain?.[0];
	if (!card) return null;
	// 连带上下一屏，截图才对得上「上方留白」这种上下文。
	const clip = {
		x: 0,
		y: Math.max(0, card.top - 160),
		width: 1200,
		height: card.height + 320,
		scale,
	};
	const response = await page.send("Page.captureScreenshot", { format: "png", clip });
	const data = response.result?.data;
	if (!data) return null;
	fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
	fs.writeFileSync(path.resolve(file), Buffer.from(data, "base64"));
	return path.resolve(file);
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const exe = locateObsidian();
	if (!exe) usage("找不到 Obsidian.exe（可用环境变量 OBSIDIAN_EXE 指定路径）");
	const sourceVault = resolveVault(options.vault);

	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "hf-probe-"));
	const vault = path.join(workDir, "vault");
	let session = null;
	const results = [];

	try {
		copyVault(sourceVault, vault);
		if (!options.deployed) overlayBuild(vault);
		const { profile } = prepareProfile(workDir, vault, null);
		session = await createSession({ exe, profile, log: () => {} });
		const page = session.page;
		await ensurePlugin(page);
		await hideWindow(page);
		await sleep(1500);

		await openNote(page, options.note, options.mode);
		// 卡片是异步渲染的：宽度为 0 时量到的一切都是 0，别急着下结论。
		await waitFor(
			() =>
				page.ev(`(() => {
          // 隐藏副本（宿主保留的另一份视图）宽高是 0，必须看可见那份。
          const element = [...document.querySelectorAll(${JSON.stringify(options.selector)})]
            .find((candidate) => candidate.getClientRects().length > 0);
          if (!element) return false;
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        })()`),
			{ timeout: 20000, label: `目标元素 ${options.selector} 完成渲染` },
		);
		await page.ev(`(() => {
      const element = [...document.querySelectorAll(${JSON.stringify(options.selector)})]
        .find((candidate) => candidate.getClientRects().length > 0);
      if (element) element.scrollIntoView({ block: "center" });
      return true;
    })()`);
		await sleep(800);

		const measure = () => page.ev(`${MEASURE}(${JSON.stringify(options.selector)})`);
		const baseline = await measure();
		results.push({ label: "基线（当前样式）", data: baseline });

		for (const variant of options.css) {
			await page.ev(`(() => {
        const id = "hf-probe-variant";
        document.getElementById(id)?.remove();
        const style = document.createElement("style");
        style.id = id;
        style.textContent = ${JSON.stringify(variant.css)};
        document.head.appendChild(style);
        return true;
      })()`);
			await sleep(400);
			results.push({ label: `变体「${variant.label}」`, data: await measure() });
		}
		await page.ev(`(() => { document.getElementById("hf-probe-variant")?.remove(); return true; })()`);

		let shot = null;
		if (options.shot) shot = await captureShot(page, baseline, options.shot, options.scale);

		if (options.json) {
			console.log(JSON.stringify({ vault: sourceVault, note: options.note, mode: options.mode, shot, results }, null, 2));
		} else {
			console.log(`探针 · ${path.basename(sourceVault)} / ${options.note}（${options.mode}）`);
			for (const result of results) console.log(format(result.data, result.label) + "\n");
			if (shot) console.log(`截图: ${shot}`);
		}
	} finally {
		if (session) await session.stop().catch(() => {});
		if (options.keep) console.log(`临时目录保留: ${workDir}`);
		else cleanupWorkDir(workDir);
	}
}

await main();
