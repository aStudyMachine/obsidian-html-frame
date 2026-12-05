/**
 * 沙箱属性组装与文档构建。
 *
 * 这两个函数都是纯的（除 buildFrameDocument 需要注入的 fetch），可以在 node 环境单测。
 */

import type { FetchText } from "./stylesheets";
import { inlineStylesheets } from "./stylesheets";
import { hasExecutableScript, isJavaScriptUrl } from "./script-permission";

/**
 * - `allow-same-origin` 是自动测高的前提（否则 contentDocument 为 null）
 * - `allow-popups` + `allow-popups-to-escape-sandbox` 让 `<a target="_blank">` 能在系统浏览器打开；
 *   缺了这两个，沙箱会静默拦下所有弹窗，点了毫无反应
 * - 不给 `allow-forms`（表单提交会把卡片导航成白页）
 * - 不给 `allow-top-navigation`（内容不能把 Obsidian 窗口导航走）
 */
export const FRAME_SANDBOX = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";

export interface BuildDocOptions {
	/** getResourcePath(file) 的结果，用于 <base href>。 */
	resourcePath: string;
	/** 注入的 fetch 实现；单测时可替换。 */
	fetchText?: FetchText;
	onError?: (message: string) => void;
	onScriptDetected?: () => void;
}

/** 普通链接交给外部浏览器，脚本链接留在当前沙箱内。 */
function hardenLinks(doc: Document): void {
	for (const anchor of doc.querySelectorAll("a[href], area[href]")) {
		if (isJavaScriptUrl(anchor.getAttribute("href") ?? "")) {
			anchor.setAttribute("target", "_self");
		} else if (anchor.localName === "a") {
			anchor.setAttribute("target", "_blank");
			anchor.setAttribute("rel", "noopener noreferrer");
		}
	}
}

/** 确保文档有可用的 head / body；病态输入（空串、只有注释）时补上。 */
function ensureStructure(doc: Document): void {
	let html = doc.documentElement;
	if (!html) {
		html = doc.createElement("html");
		doc.appendChild(html);
	}
	if (!doc.head) {
		const head = doc.createElement("head");
		html.insertBefore(head, html.firstChild);
	}
	if (!doc.body) {
		doc.body = doc.createElement("body");
		html.appendChild(doc.body);
	}
}

/**
 * 归一化文档声明的编码。
 *
 * 我们已经按嗅探结果把字节解码成 JS 字符串了（GBK 文件此时已是 Unicode），
 * 若把 `<meta charset="gbk">` 原样带进 srcdoc，会让浏览器再按 GBK 解释一遍 → 乱码。
 */
function normalizeCharset(doc: Document): void {
	for (const meta of [...doc.querySelectorAll("meta")]) {
		const charset = meta.getAttribute("charset");
		const httpEquiv = meta.getAttribute("http-equiv")?.toLowerCase();
		if (charset) {
			meta.setAttribute("charset", "utf-8");
		} else if (httpEquiv === "content-type") {
			const content = meta.getAttribute("content") ?? "";
			meta.setAttribute("content", content.replace(/charset\s*=\s*[^;\s]+/i, "charset=utf-8"));
		}
	}
}

/** 把 <base> 插到 head 首位，让它先于任何相对引用生效。 */
function injectBase(doc: Document, resourcePath: string): void {
	const existing = doc.head.querySelector("base");
	if (existing) existing.remove();
	const base = doc.createElement("base");
	base.setAttribute("href", resourcePath);
	doc.head.insertBefore(base, doc.head.firstChild);
}

/**
 * 构建要写进 iframe srcdoc 的完整文档。
 *
 * 顺序很重要：先结构兜底 → 注入 base → 内联样式表（此时相对路径按 base 解析）
 * → 硬化链接 → 序列化。
 */
export async function buildFrameDocument(html: string, options: BuildDocOptions): Promise<string> {
	const parser = new DOMParser();
	const doc = parser.parseFromString(html, "text/html");
	if (options.onScriptDetected && hasExecutableScript(doc)) options.onScriptDetected();
	ensureStructure(doc);
	normalizeCharset(doc);
	injectBase(doc, options.resourcePath);

	const fetchText: FetchText =
		options.fetchText ??
		(async (url: string) => {
			const response = await fetch(url);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			return await response.text();
		});

	try {
		await inlineStylesheets(doc, options.resourcePath, fetchText, options.onError);
	} catch (error) {
		// 内联整体失败也要出内容，样式缺失好过空白卡片
		options.onError?.(`样式内联异常: ${String(error)}`);
	}

	hardenLinks(doc);

	const doctype = /^\s*<!doctype/i.test(html) ? "<!DOCTYPE html>" : "";
	return doctype + doc.documentElement.outerHTML;
}
