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
	/** getResourcePath(file) 的结果，用作相对 URL 的基准。 */
	resourcePath: string;
	/** 注入的 fetch 实现；单测时可替换。 */
	fetchText?: FetchText;
	onError?: (message: string) => void;
	onScriptDetected?: () => void;
}

const HREF_ATTRS = ["href", "xlink:href"] as const;

/** 协议、协议相对、根路径与页内锚点：不按「指向当前文件」解析。 */
const NON_FILE_RELATIVE_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i;

/**
 * 指向当前文档自身的锚点（`#x` 或 `file.html#x`）收敛成 `about:srcdoc#x`；
 * 其余返回 null。
 *
 * srcdoc 的 document base URL 继承父页面地址或注入的 `<base href>`，
 * 直接写 `#x` 会按该地址解析并把 iframe 导航走；只有显式的 `about:srcdoc#x`
 * 才是同一文档内的锚点跳转。
 */
function localFragment(href: string, baseUrl: string): string | null {
	const trimmed = href.trim();
	if (trimmed.startsWith("#")) return `about:srcdoc${trimmed}`;
	if (NON_FILE_RELATIVE_URL.test(trimmed)) return null;
	try {
		const target = new URL(trimmed, baseUrl);
		const current = new URL(baseUrl);
		if (target.href.split("#")[0] !== current.href.split("#")[0] || !target.hash) return null;
		return `about:srcdoc${target.hash}`;
	} catch {
		return null;
	}
}

/** 页内锚点是否已被收敛为当前 srcdoc 文档内的 `about:srcdoc#...`。 */
function isInPageAnchor(href: string): boolean {
	const trimmed = href.trim();
	return trimmed.startsWith("#") || trimmed.startsWith("about:srcdoc#");
}

/** 给普通链接补 target=_blank 与 rel；脚本链接和页内锚点留在当前沙箱内。 */
function hardenLinks(doc: Document): void {
	for (const link of doc.querySelectorAll("a, area")) {
		const href = link.getAttribute("href") ?? link.getAttribute("xlink:href");
		if (href === null) continue;
		if (isJavaScriptUrl(href)) {
			link.setAttribute("target", "_self");
		} else if (isInPageAnchor(href)) {
			// 页内目录/锚点必须在卡片里滚动，不能被 target=_blank 送进弹窗。
			link.removeAttribute("target");
		} else {
			link.setAttribute("target", "_blank");
			link.setAttribute("rel", "noopener noreferrer");
		}
	}
}

/** 仅改写 `<a>` / `<area>` 的页内锚点；相对资源继续由 `<base href>` 统一解析。 */
function rewriteFragmentAnchors(doc: Document, baseUrl: string): void {
	for (const link of doc.querySelectorAll("a, area")) {
		for (const attr of HREF_ATTRS) {
			const value = link.getAttribute(attr);
			if (value === null) continue;
			const fragment = localFragment(value, baseUrl);
			if (fragment) link.setAttribute(attr, fragment);
		}
	}
}

/** 通过独立解析文档取出元素并导入目标文档，避免往 DOMParser 文档混入宿主 DOM 元素。 */
function parsedElement(doc: Document, html: string, selector: string): Element {
	const parsed = new DOMParser().parseFromString(html, "text/html");
	const element = parsed.querySelector(selector);
	if (!element) throw new Error(`无法创建 ${selector} 元素`);
	return doc.importNode(element, true);
}

/**
 * 保留唯一 `<base href>`：相对图片、脚本、样式与根路径由它按 HTML 文件地址解析。
 * 不透明脚本沙箱中的 app:// 资源另受浏览器限制，不依赖这里。
 */
function injectBase(doc: Document, resourcePath: string): void {
	for (const base of Array.from(doc.querySelectorAll("base"))) base.remove();
	const base = parsedElement(doc, "<base>", "base");
	base.setAttribute("href", resourcePath);
	doc.head.insertBefore(base, doc.head.firstChild);
}

/** 移除 meta refresh：它会在卡片内触发自导航，绕过链接加固。 */
function stripMetaRefresh(doc: Document): void {
	for (const meta of Array.from(doc.querySelectorAll("meta[http-equiv]"))) {
		if ((meta.getAttribute("http-equiv") ?? "").trim().toLowerCase() === "refresh") meta.remove();
	}
}

/** 确保文档有可用的 head / body；病态输入（空串、只有注释）时补上。 */
function ensureStructure(doc: Document): void {
	let html = doc.documentElement;
	if (!html) {
		html = parsedElement(doc, "<html></html>", "html") as HTMLElement;
		doc.appendChild(html);
	}
	if (!doc.head) {
		const head = parsedElement(doc, "<head></head>", "head");
		html.insertBefore(head, html.firstChild);
	}
	if (!doc.body) {
		const body = parsedElement(doc, "<body></body>", "body") as HTMLBodyElement;
		doc.body = body;
		html.appendChild(body);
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

/**
 * 构建要写进 iframe srcdoc 的完整文档。
 *
 * 顺序很重要：先结构兜底 → 移除 meta refresh → 注入唯一 base → 内联样式表
 * → 改写页内锚点 → 硬化链接 → 序列化。
 */
export async function buildFrameDocument(html: string, options: BuildDocOptions): Promise<string> {
	const parser = new DOMParser();
	const doc = parser.parseFromString(html, "text/html");
	if (options.onScriptDetected && hasExecutableScript(doc)) options.onScriptDetected();
	ensureStructure(doc);
	normalizeCharset(doc);
	stripMetaRefresh(doc);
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

	rewriteFragmentAnchors(doc, options.resourcePath);
	hardenLinks(doc);

	const doctype = /^\s*<!doctype/i.test(html) ? "<!DOCTYPE html>" : "";
	return doctype + doc.documentElement.outerHTML;
}
