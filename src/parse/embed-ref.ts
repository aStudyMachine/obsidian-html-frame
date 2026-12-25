/**
 * 解析嵌入引用。
 *
 * Obsidian 侧的真实行为（已从 asar 反解确认）：
 *   - `[[path|title]]` 里管道之后整段进 alt，src 只有纯路径
 *   - `![[a.html|width: 100%; height: 700px]]` 的 alt 是 `width: 100%; height: 700px`
 *   - Obsidian 只认 `100` / `100x200` 这种纯数字 token，其余一律归 0 且 alt 原样保留
 *
 * 所以尺寸只能从 alt 取，src 不能用来判断尺寸。
 */

export interface SizeIntent {
	width?: string;
	height?: string;
}

export interface EmbedRef {
	/** 纯库内路径（已去掉 `#锚点` / `?查询` 子路径），未归一化。 */
	path: string;
	/** 管道切分后的完整引用路径（保留 `#` / `?` 子路径），用于尺寸写回定位。 */
	rawPath: string;
	/** 从 `#` 或 `?` 开始的子路径；没有则为空串。 */
	subpath: string;
	/** 原始 alt / 管道后整段，可能为空串。 */
	sizeToken: string;
	/** 从 sizeToken 解析出的尺寸意图。 */
	size: SizeIntent;
}

const HTML_EXT = /\.html?$/i;

/** 按最早出现的 `#` 或 `?` 拆出纯路径与子路径。 */
export function splitSubpath(raw: string): { path: string; subpath: string } {
	const trimmed = raw.trim();
	const hash = trimmed.indexOf("#");
	const query = trimmed.indexOf("?");
	const at = hash >= 0 && query >= 0 ? Math.min(hash, query) : Math.max(hash, query);
	if (at < 0) return { path: trimmed, subpath: "" };
	return { path: trimmed.slice(0, at).trim(), subpath: trimmed.slice(at) };
}

/** 判断路径是否指向 html 文件。忽略查询串与锚点（`a.html#top` 也是）。 */
export function isHtmlPath(path: string): boolean {
	const clean = splitSubpath(path).path;
	return HTML_EXT.test(clean);
}

/**
 * 原生形态：`100` 或 `100x200`，允许前后空白。
 * 对应 Obsidian 内部的 /^\s*([0-9]+)\s*(?:x\s*([0-9]+)\s*)?$/
 */
const NATIVE_SIZE = /^\s*(\d+)\s*(?:x\s*(\d+)\s*)?$/i;

/**
 * CSS 形态：`width: 100%; height: 700px`，也容忍 `width=100`、`width 100px`。
 * 分隔符同时接受 `;` 与 `|`（用户可能写成 `|width: 100%|height: 700px`）。
 *
 * 同一段里也认原生形态，这样 `100x200; height: 300px` 能取到 width=100px、height=300px：
 * 后面的显式键覆盖前面的。
 */
function parseCssSize(token: string): SizeIntent {
	const size: SizeIntent = {};
	const parts = token.split(/;|\\?\|/);
	for (const part of parts) {
		const native = part.match(NATIVE_SIZE);
		if (native) {
			if (native[1]) size.width = `${Number(native[1])}px`;
			if (native[2]) size.height = `${Number(native[2])}px`;
			continue;
		}
		const m = part.match(/^\s*(width|height)\s*[:=]?\s*(.+?)\s*$/i);
		if (!m) continue;
		const key = m[1].toLowerCase() as "width" | "height";
		const value = sanitizeLength(m[2]);
		if (value) size[key] = value;
	}
	return size;
}

/** 只放行安全、明确的 CSS 长度；负值与 var()/calc()/expression 一律丢弃，裸数字统一补 px。 */
export function sanitizeLength(raw: string): string | undefined {
	const value = raw.trim();
	if (!value) return undefined;
	const match = value.match(/^(\d+(?:\.\d+)?|\.\d+)(px|%|em|rem|vh|vw|ch|pt)?$/i);
	if (!match) return undefined;
	const number = Number(match[1]);
	if (!Number.isFinite(number) || number < 0) return undefined;
	if (number === 0) return "0";
	return `${match[1]}${match[2] ?? "px"}`;
}

/**
 * 从 alt 串解析尺寸。CSS 形态优先于原生形态（用户写得更明确）。
 */
export function parseSizeToken(token: string): SizeIntent {
	const trimmed = (token ?? "").trim();
	if (!trimmed) return {};

	const css = parseCssSize(trimmed);
	if (css.width || css.height) return css;

	const native = trimmed.match(NATIVE_SIZE);
	if (native) {
		const size: SizeIntent = {};
		if (native[1]) size.width = `${Number(native[1])}px`;
		if (native[2]) size.height = `${Number(native[2])}px`;
		return size;
	}

	return {};
}

/** 只匹配从指定位置开始的 Wiki 嵌入，不吞掉同一行的后续文字。 */
export function readWikiEmbed(text: string): { original: string; path: string; token: string; separator: string } | null {
	const match = /^!\[\[([^\]\r\n|]+?)(?:(\\?\|)([^\]\r\n]*))?\]\]/.exec(text);
	return match ? { original: match[0], path: match[1], token: match[3] ?? "", separator: match[2] ?? "|" } : null;
}

/** 替换识别到的尺寸，保留路径、锚点以及旧 token 里的其它文字。 */
export function writeWikiEmbed(embed: NonNullable<ReturnType<typeof readWikiEmbed>>, size: SizeIntent, inTable = false): string {
	const current = parseSizeToken(embed.token);
	if (current.width === size.width && current.height === size.height) return embed.original;
	const parts = embed.token.split(/(\\?\||;)/);
	let other = "";
	for (let index = 0; index < parts.length; index += 2) {
		const part = parts[index];
		const parsed = parseSizeToken(part);
		if (!parsed.width && !parsed.height && part.trim()) {
			other += other ? parts[index - 1] + part : part.trimStart();
		}
	}
	const dimensions = [
		size.width && `width: ${size.width}`,
		size.height && `height: ${size.height}`,
	].filter(Boolean).join("; ");
	const token = [other, dimensions].filter(Boolean).join("; ");
	const separator = inTable ? "\\|" : embed.separator;
	return `![[${embed.path}${token ? separator + token : ""}]]`;
}

/**
 * 从嵌入元素上取引用信息。
 *
 * 只依赖公开可见的 DOM 属性：
 *   - `src` = 库内路径（实时预览与阅读视图都会设）
 *   - `alt` = 管道后整段（阅读视图会设；实时预览会把它拆走）
 *   - `width` / `height` = 实时预览解析原生数值 token 后写下的结果
 *
 * 两条路径对 `|100`/`|100x200` 的处理不同，必须都认：
 *   - 阅读视图：alt 保留原始 token（`"100"`），不写 width/height
 *   - 实时预览：alt 被清空，宽度写进 width 属性、高度写进 height 属性
 * 优先级：alt（CSS 形态只可能出现在这里）> width/height 属性 > 默认值。
 * 兜底：`src` 里若带 `|`（少数路径会），就地切开。
 */
export function parseEmbedRef(element: HTMLElement): EmbedRef | null {
	const rawSrc = (element.getAttribute("src") ?? "").trim();
	if (!rawSrc) return null;

	let rawPath = rawSrc;
	let sizeToken = (element.getAttribute("alt") ?? "").trim();

	// 兜底：src 里自带管道（例如某些解析路径会把 alt 拼进 src）
	const pipeAt = rawSrc.indexOf("|");
	if (pipeAt >= 0) {
		rawPath = rawSrc.slice(0, pipeAt).trim();
		const fromSrc = rawSrc.slice(pipeAt + 1).trim();
		if (!sizeToken) sizeToken = fromSrc;
	}

	const { path, subpath } = splitSubpath(rawPath);
	if (!path) return null;

	let size = parseSizeToken(sizeToken);

	// 实时预览把原生数值 token 从 alt 搬到 width/height 属性上（asar：applyTitle → b4）。
	// 只补 alt 没给出的那几维，避免覆盖 CSS 形态。
	if (!size.width || !size.height) {
		const attrWidth = element.getAttribute("width");
		const attrHeight = element.getAttribute("height");
		const fromAttrs: SizeIntent = {};
		if (!size.width && attrWidth && /^\d+$/.test(attrWidth.trim())) {
			fromAttrs.width = `${Number(attrWidth)}px`;
		}
		if (!size.height && attrHeight && /^\d+$/.test(attrHeight.trim())) {
			fromAttrs.height = `${Number(attrHeight)}px`;
		}
		size = { ...fromAttrs, ...size };
	}

	return {
		path,
		rawPath,
		subpath,
		sizeToken,
		size,
	};
}
