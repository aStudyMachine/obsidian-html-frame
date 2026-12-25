/**
 * 样式表内联。
 *
 * 为什么必须内联：srcdoc 继承父文档 CSP（style-src 'unsafe-inline' 'self' ...），
 * 而 app: 是自定义协议，不被 'self' 匹配，外链 <link> 与 @import 全部被拦。
 * 控制台原文：Loading the stylesheet 'app://<rand>/.../a.css' violates the following
 * Content Security Policy directive: "style-src 'unsafe-inline' 'self' ..."。
 *
 * 但 fetch 能取到 app:// 下的文本，所以把内容拉回来塞进 <style> 即可。
 */

export type FetchText = (url: string) => Promise<string>;

const MAX_IMPORT_DEPTH = 8;

/** 绝对地址 / 不该重写的前缀。# 必须排除，否则内联 SVG 的 url(#id) 会被改成 app://…/path#id 而失效。 */
const ABSOLUTE_URL = /^(data:|blob:|https?:|app:|file:|#|\/\/|\/)/i;
const IDENT_CHAR = /[a-zA-Z0-9_-]/;

/** 序列化到 srcdoc 前，防止外部 CSS 的文本被浏览器解析为 HTML。 */
function escapeStyleEnd(css: string): string {
	return css.replace(/<(?=\/style[\t\n\f\r />])/gi, "\\3c ");
}

interface CssToken {
	type: "code" | "comment" | "string" | "url";
	start: number;
	end: number;
	/** 仅 url token：去掉首尾空白与引号并解转义后的地址。 */
	value?: string;
}

/** 读取引号字符串（处理反斜杠转义与续行），返回结束下标与内容。 */
function readString(css: string, start: number): { end: number; value: string } {
	const quote = css[start];
	let value = "";
	let i = start + 1;
	while (i < css.length) {
		const ch = css[i];
		if (ch === quote) return { end: i + 1, value };
		if (ch === "\\" && i + 1 < css.length) {
			const next = css[i + 1];
			if (next !== "\n") value += next;
			i += 2;
			continue;
		}
		value += ch;
		i++;
	}
	return { end: i, value };
}

/** 判断下标处是否是 url(（前面不能紧跟标识符字符）。 */
function isUrlStart(css: string, at: number): boolean {
	if (at > 0 && IDENT_CHAR.test(css[at - 1])) return false;
	if (css[at]?.toLowerCase() !== "u" || css[at + 1]?.toLowerCase() !== "r" || css[at + 2]?.toLowerCase() !== "l") return false;
	let p = at + 3;
	while (p < css.length && /\s/.test(css[p])) p++;
	return css[p] === "(";
}

/** 解析 url(...) 内容，start 指向 u。 */
function readUrl(css: string, start: number): { end: number; value: string } {
	let p = start + 3;
	while (p < css.length && /\s/.test(css[p])) p++;
	p++; // 跳过 (
	while (p < css.length && /\s/.test(css[p])) p++;
	if (css[p] === '"' || css[p] === "'") {
		const str = readString(css, p);
		p = str.end;
		while (p < css.length && /\s/.test(css[p])) p++;
		if (css[p] === ")") p++;
		return { end: p, value: str.value.trim() };
	}
	const valueStart = p;
	while (p < css.length && css[p] !== ")") {
		if (css[p] === "\\" && p + 1 < css.length) p += 2;
		else p++;
	}
	const value = css.slice(valueStart, p).trim();
	if (css[p] === ")") p++;
	return { end: p, value };
}

/**
 * 单次字符扫描切出代码、注释、字符串、url() 区间（区间首尾相接、无重叠）。
 * 后续 url() 重写与 @import 识别只认各自对应的区间，不误伤注释与字符串内容。
 */
function scanCss(css: string): CssToken[] {
	const tokens: CssToken[] = [];
	let codeStart = 0;
	let i = 0;
	const flushCode = (end: number): void => {
		if (end > codeStart) tokens.push({ type: "code", start: codeStart, end });
	};

	while (i < css.length) {
		if (css[i] === "/" && css[i + 1] === "*") {
			flushCode(i);
			const close = css.indexOf("*/", i + 2);
			const end = close < 0 ? css.length : close + 2;
			tokens.push({ type: "comment", start: i, end });
			i = end;
			codeStart = i;
			continue;
		}
		if (css[i] === '"' || css[i] === "'") {
			flushCode(i);
			const end = readString(css, i).end;
			tokens.push({ type: "string", start: i, end });
			i = end;
			codeStart = i;
			continue;
		}
		if (isUrlStart(css, i)) {
			flushCode(i);
			const url = readUrl(css, i);
			tokens.push({ type: "url", start: i, end: url.end, value: url.value });
			i = url.end;
			codeStart = i;
			continue;
		}
		i++;
	}
	flushCode(css.length);
	return tokens;
}

/**
 * 把 CSS 里的相对 url(...) 按该 CSS 文件自身 URL 重写成绝对地址。
 * 不重写就会按 html 的 base 解析，指向错误目录。
 * 只改 url() 区间，不动注释与 content: "url(...)" 字符串。
 */
export function rewriteUrls(css: string, cssUrl: string): string {
	let out = "";
	let cursor = 0;
	for (const token of scanCss(css)) {
		if (token.type !== "url") continue;
		const value = (token.value ?? "").trim();
		if (!value || ABSOLUTE_URL.test(value)) continue;
		let href: string;
		try {
			href = new URL(value, cssUrl).href;
		} catch {
			continue;
		}
		out += css.slice(cursor, token.start) + `url("${href}")`;
		cursor = token.end;
	}
	return out + css.slice(cursor);
}

/** @import url("x.css") screen and (min-width: 600px); 的精确区间与解析结果。 */
interface ImportMatch {
	start: number;
	end: number;
	href: string;
	condition: string;
}

function skipTrivia(css: string, from: number): number {
	let i = from;
	while (i < css.length) {
		if (/\s/.test(css[i])) {
			i++;
			continue;
		}
		if (css[i] === "/" && css[i + 1] === "*") {
			const close = css.indexOf("*/", i + 2);
			i = close < 0 ? css.length : close + 2;
			continue;
		}
		break;
	}
	return i;
}

function stripComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, " ");
}

function parseImportAt(css: string, keywordStart: number): ImportMatch | null {
	let i = skipTrivia(css, keywordStart + "@import".length);
	let href = "";
	if (css[i] === '"' || css[i] === "'") {
		const str = readString(css, i);
		href = str.value.trim();
		i = str.end;
	} else if (isUrlStart(css, i)) {
		const url = readUrl(css, i);
		href = url.value;
		i = url.end;
	} else {
		return null;
	}
	if (!href) return null;
	if (i < css.length && !/[\s;]/.test(css[i]) && !(css[i] === "/" && css[i + 1] === "*")) return null;

	const condStart = i;
	let depth = 0;
	while (i < css.length) {
		if (css[i] === "/" && css[i + 1] === "*") {
			const close = css.indexOf("*/", i + 2);
			i = close < 0 ? css.length : close + 2;
			continue;
		}
		if (css[i] === '"' || css[i] === "'") {
			i = readString(css, i).end;
			continue;
		}
		if (css[i] === "(") depth++;
		else if (css[i] === ")") depth = Math.max(0, depth - 1);
		else if ((css[i] === "{" || css[i] === "}") && depth === 0) return null;
		else if (css[i] === ";" && depth === 0) {
			const condition = stripComments(css.slice(condStart, i)).trim();
			return { start: keywordStart, end: i + 1, href, condition };
		}
		i++;
	}
	const condition = stripComments(css.slice(condStart)).trim();
	return { start: keywordStart, end: i, href, condition };
}

function findImports(css: string): ImportMatch[] {
	const tokens = scanCss(css);
	// 注释、字符串与 url() 内部都替换为等长空格（保持索引不变），只在代码区找 @import。
	const masked = tokens.map((token) =>
		token.type === "code"
			? css.slice(token.start, token.end)
			: " ".repeat(token.end - token.start),
	).join("");

	const out: ImportMatch[] = [];
	const re = /@import\b/gi;
	let match: RegExpExecArray | null;
	while ((match = re.exec(masked)) !== null) {
		const before = masked.slice(0, match.index).trimEnd();
		const prev = before[before.length - 1];
		// 只认语句开头的 @import（开头或 ; { } 之后）
		if (prev !== undefined && prev !== ";" && prev !== "{" && prev !== "}") continue;
		const parsed = parseImportAt(css, match.index);
		if (!parsed) continue;
		out.push(parsed);
		re.lastIndex = parsed.end;
	}
	return out;
}

/**
 * 把 `@import` 的条件后缀改写成包裹结构。
 *
 * `@import url(x) screen;` → `@media screen { <x 的内容> }`
 * `@import url(x) print;` → `@media print { … }`
 * `@import url(x) supports(display:grid);` → `@supports (display:grid) { … }`
 * `@import url(x) layer(base);` → `@layer base { … }`
 * 多条件串联（`layer(a) supports(...) screen`）按从右往左包裹，`layer` 最外、`supports` 居中、`media` 最内。
 */
export function wrapInCondition(css: string, condition: string): string {
	const trimmed = condition.trim();
	if (!trimmed) return css;

	const segments = splitCondition(trimmed);

	let wrapped = css;
	// 从右往左包裹：media 最内层，layer 最外层
	for (let index = segments.length - 1; index >= 0; index--) {
		const segment = segments[index];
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
 * print and (min-width: 600px) 是一个 media 层，不能因为中间有括号就被切开；
 * 而 layer(base) supports(x:y) screen 是三层。所以按**顶层空白**切词，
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
 * 展开 CSS 里的 `@import`。
 *
 * - `ancestors` 只记录当前导入链上的祖先 URL，命中即返回空串 —— 循环引用（`a→b→a`）靠它拦住，
 *   菱形依赖（`a`、`b` 都引 `common.css`）或不同 `media` 条件重复引用同一文件仍能各自展开。
 * - 拉不到 / 超过深度上限时删掉该条 `@import`，不让一个坏引用拖垮整张样式表。
 * - 按扫描区间用 `slice` 拼接替换，不用字符串 `replace`：重复 `@import` 不会错位，`$&` 等字符也不会被二次解释。
 */
export async function inlineImports(
	css: string,
	cssUrl: string,
	fetchText: FetchText,
	ancestors: ReadonlySet<string> = new Set(),
	depth = 0,
): Promise<string> {
	const text = rewriteUrls(css, cssUrl);
	if (depth >= MAX_IMPORT_DEPTH) return text;

	const imports = findImports(text);
	if (imports.length === 0) return text;

	const jobs = imports.map(async (item) => {
		let abs: string;
		try {
			abs = new URL(item.href, cssUrl).href;
		} catch {
			return "";
		}
		if (ancestors.has(abs)) return "";
		try {
			const imported = await fetchText(abs);
			const nextAncestors = new Set(ancestors);
			nextAncestors.add(abs);
			const expanded = await inlineImports(imported, abs, fetchText, nextAncestors, depth + 1);
			return wrapInCondition(expanded, item.condition);
		} catch {
			return "";
		}
	});

	const replacements = await Promise.all(jobs);
	let out = "";
	let cursor = 0;
	imports.forEach((item, index) => {
		out += text.slice(cursor, item.start) + replacements[index];
		cursor = item.end;
	});
	return out + text.slice(cursor);
}

/**
 * 就地替换 `doc` 里所有外链样式表与 `<style>` 内的 `@import`。
 * 单个资源失败时保留原标签（反正 CSP 也不让它生效），不抛错。
 */
export async function inlineStylesheets(
	doc: Document,
	baseUrl: string,
	fetchText: FetchText,
	onError?: (message: string) => void,
): Promise<void> {
	const links = [...doc.querySelectorAll('link[rel~="stylesheet"]')];
	for (const link of links) {
		const href = link.getAttribute("href");
		if (!href) continue;
		const media = link.getAttribute("media");
		try {
			const abs = new URL(href, baseUrl).href;
			// 每个 <link> 独立祖先链（含自身防自引用），不同 <link> 之间不共享去重集合
			const css = await inlineImports(await fetchText(abs), abs, fetchText, new Set([abs]));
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
			style.textContent = escapeStyleEnd(await inlineImports(original, baseUrl, fetchText, new Set()));
		} catch (error) {
			onError?.(`@import 展开失败: ${String(error)}`);
		}
	}
}
