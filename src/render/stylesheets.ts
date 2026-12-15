/**
 * 样式表内联。
 *
 * 为什么必须内联：srcdoc 继承父文档 CSP（`style-src 'unsafe-inline' 'self' ...`），
 * 而 `app:` 是自定义协议，不被 `'self'` 匹配，外链 `<link>` 与 `@import` 全部被拦。
 * 控制台原文：`Loading the stylesheet 'app://<rand>/.../a.css' violates the following
 * Content Security Policy directive: "style-src 'unsafe-inline' 'self' ...".`
 *
 * 但 fetch 能取到 app:// 下的文本，所以把内容拉回来塞进 <style> 即可。
 */

export type FetchText = (url: string) => Promise<string>;

const MAX_IMPORT_DEPTH = 8;

/** 绝对地址 / 不该重写的前缀。`#` 必须排除，否则内联 SVG 的 url(#id) 会被改成 app://…/path#id 而失效。 */
const ABSOLUTE_URL = /^(data:|blob:|https?:|app:|file:|#|\/\/|\/)/i;

/** 序列化到 srcdoc 前，防止外部 CSS 的文本被浏览器解析为 HTML。 */
function escapeStyleEnd(css: string): string {
	return css.replace(/<(?=\/style[\t\n\f\r />])/gi, "\\3c ");
}

/**
 * 把 CSS 里的相对 url(...) 按该 CSS 文件自身 URL 重写成绝对地址。
 * 不重写就会按 html 的 base 解析，指向错误目录。
 */
export function rewriteUrls(css: string, cssUrl: string): string {
	return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (whole, _quote: string, raw: string) => {
		const value = raw.trim();
		if (!value) return whole;
		if (ABSOLUTE_URL.test(value)) return whole;
		try {
			return `url("${new URL(value, cssUrl).href}")`;
		} catch {
			return whole;
		}
	});
}

/** `@import url("x.css") screen and (min-width: 600px);` 的条件部分。 */
interface ImportMatch {
	raw: string;
	href: string;
	condition: string;
}

function findImports(css: string): ImportMatch[] {
	const out: ImportMatch[] = [];
	const re = /@import\s+(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?\s*([^;]*);/gi;
	let match: RegExpExecArray | null;
	while ((match = re.exec(css)) !== null) {
		out.push({ raw: match[0], href: match[1], condition: (match[2] ?? "").trim() });
	}
	return out;
}

/**
 * 把 @import 的条件后缀改写成包裹结构。
 *
 * `@import url(x) screen;` → `@media screen { <x 的内容> }`
 * `@import url(x) print;` → `@media print { … }`
 * `@import url(x) supports(display:grid);` → `@supports (display:grid) { … }`
 * `@import url(x) layer(base);` → `@layer base { … }`
 * 多条件串联（`layer(a) supports(...) screen`）按规范从左到右逐层包裹，最左在最外层。
 */
export function wrapInCondition(css: string, condition: string): string {
	const trimmed = condition.trim();
	if (!trimmed) return css;

	const segments = splitCondition(trimmed);

	let wrapped = css;
	// 从左到右包裹：条件越靠右越靠外，media 成为最外层的门（等价写法里最常用的一种）
	for (const segment of segments) {
		const layerMatch = segment.match(/^layer\s*\(([^)]*)\)$/i);
		const supportsMatch = segment.match(/^supports\s*\(([^)]*)\)$/i);
		if (layerMatch) {
			const name = layerMatch[1].trim();
			wrapped = name ? `@layer ${name} { ${wrapped} }` : `@layer { ${wrapped} }`;
		} else if (supportsMatch) {
			wrapped = `@supports (${supportsMatch[1].trim()}) { ${wrapped} }`;
		} else {
			// media query 原样留在 @media 后面
			wrapped = `@media ${segment} { ${wrapped} }`;
		}
	}
	return wrapped;
}

/**
 * 把条件串切成「层」。
 *
 * `print and (min-width: 600px)` 是一个 media 层，不能因为中间有括号就被切开；
 * 而 `layer(base) supports(x:y) screen` 是三层。所以按**顶层空白**切词，
 * 再把连续的普通词拼回同一个 media 查询。
 */
function splitCondition(condition: string): string[] {
	const words: string[] = [];
	let current = "";
	let depth = 0;
	for (const char of condition) {
		if (char === "(") depth += 1;
		if (char === ")") depth -= 1;
		if (/\s/.test(char) && depth === 0) {
			if (current) words.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	if (current) words.push(current);

	const segments: string[] = [];
	let mediaParts: string[] = [];
	const flushMedia = (): void => {
		if (mediaParts.length === 0) return;
		segments.push(mediaParts.join(" "));
		mediaParts = [];
	};

	for (const word of words) {
		if (/^(layer|supports)\s*\(/i.test(word)) {
			flushMedia();
			segments.push(word);
		} else {
			mediaParts.push(word);
		}
	}
	flushMedia();

	return segments.length > 0 ? segments : [condition];
}

/**
 * 展开 CSS 里的 @import。
 *
 * - `visited` 记录已展开过的绝对 URL，命中即返回空串 —— 循环引用（a→b→a）靠它拦住，
 *   只靠深度上限拦不住（深度 2 的环会一直展开到上限，样式成倍膨胀）。
 * - 拉不到 / 超过深度上限时删掉该条 @import，不让一个坏引用拖垮整张样式表。
 */
export async function inlineImports(
	css: string,
	cssUrl: string,
	fetchText: FetchText,
	visited: Set<string> = new Set(),
	depth = 0,
): Promise<string> {
	let text = rewriteUrls(css, cssUrl);
	if (depth >= MAX_IMPORT_DEPTH) return text;

	const imports = findImports(text);
	if (imports.length === 0) return text;

	const jobs = imports.map(async (item) => {
		let abs: string;
		try {
			abs = new URL(item.href, cssUrl).href;
		} catch {
			return { raw: item.raw, css: "" };
		}
		if (visited.has(abs)) return { raw: item.raw, css: "" };
		visited.add(abs);
		try {
			const imported = await fetchText(abs);
			const expanded = await inlineImports(imported, abs, fetchText, visited, depth + 1);
			return { raw: item.raw, css: wrapInCondition(expanded, item.condition) };
		} catch {
			return { raw: item.raw, css: "" };
		}
	});

	for (const item of await Promise.all(jobs)) text = text.replace(item.raw, item.css);
	return text;
}

/**
 * 就地替换 doc 里所有外链样式表与 <style> 内的 @import。
 * 单个资源失败时保留原标签（反正 CSP 也不让它生效），不抛错。
 */
export async function inlineStylesheets(
	doc: Document,
	baseUrl: string,
	fetchText: FetchText,
	onError?: (message: string) => void,
): Promise<void> {
	const visited = new Set<string>();

	const links = [...doc.querySelectorAll('link[rel~="stylesheet"]')];
	for (const link of links) {
		const href = link.getAttribute("href");
		if (!href) continue;
		const media = link.getAttribute("media");
		try {
			const abs = new URL(href, baseUrl).href;
			visited.add(abs);
			const css = await inlineImports(await fetchText(abs), abs, fetchText, visited);
			const parsed = new DOMParser().parseFromString("<style></style>", "text/html");
			const source = parsed.querySelector("style");
			if (!source) throw new Error("无法创建 style 元素");
			const style = doc.importNode(source, true);
			// media 必须跟着搬，否则 <link media="print"> 会变成全局生效
			if (media) style.setAttribute("media", media);
			style.setAttribute("data-inlined-from", abs);
			style.textContent = escapeStyleEnd(css);
			link.replaceWith(style);
		} catch (error) {
			onError?.(`样式表内联失败 ${href}: ${String(error)}`);
		}
	}

	// <style> 里的 @import：基准 URL 是 html 自身，不是某个 css 文件
	for (const style of [...doc.querySelectorAll("style")]) {
		if (style.hasAttribute("data-inlined-from")) continue;
		const original = style.textContent ?? "";
		if (!/@import/i.test(original)) continue;
		try {
			style.textContent = escapeStyleEnd(await inlineImports(original, baseUrl, fetchText, visited));
		} catch (error) {
			onError?.(`@import 展开失败: ${String(error)}`);
		}
	}
}
