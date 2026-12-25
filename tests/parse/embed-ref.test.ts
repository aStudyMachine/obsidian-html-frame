// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isHtmlPath, parseEmbedRef, parseSizeToken, readWikiEmbed, sanitizeLength, splitSubpath, writeWikiEmbed } from "../../src/parse/embed-ref";

describe("单卡片尺寸写回", () => {
	it("保留路径、锚点和别名，只替换目标嵌入的尺寸字段", () => {
		const embed = readWikiEmbed("![[folder/a.html#top|封面|100x200; height: 300px]] ![[a.html]]");
		expect(embed?.original).toBe("![[folder/a.html#top|封面|100x200; height: 300px]]");
		expect(writeWikiEmbed(embed!, { height: "420px" })).toBe("![[folder/a.html#top|封面; height: 420px]]");
		expect(writeWikiEmbed(embed!, {})).toBe("![[folder/a.html#top|封面]]");
	});

	it("尺寸未变化时保留原来的数字写法", () => {
		const embed = readWikiEmbed("![[a.html|640 x 480]]");
		expect(writeWikiEmbed(embed!, { width: "640px", height: "480px" })).toBe(embed?.original);
	});

	it("在 Markdown 表格内保留管道转义", () => {
		const embed = readWikiEmbed("![[a.html]]");
		expect(writeWikiEmbed(embed!, { width: "80%" }, true)).toBe("![[a.html\\|width: 80%]]");
		const existing = readWikiEmbed("![[a.html\\|封面\\|640]]");
		expect(existing?.path).toBe("a.html");
		expect(parseSizeToken(existing!.token).width).toBe("640px");
		expect(writeWikiEmbed(existing!, { width: "80%" }, true)).toBe("![[a.html\\|封面; width: 80%]]");
	});
});

describe("isHtmlPath", () => {
	it("识别 .html / .htm，忽略查询串与锚点", () => {
		expect(isHtmlPath("a/b/report.html")).toBe(true);
		expect(isHtmlPath("report.htm")).toBe(true);
		expect(isHtmlPath("report.HTML")).toBe(true);
		expect(isHtmlPath("report.html#top")).toBe(true);
	});

	it("拒绝其它扩展名与无扩展名", () => {
		expect(isHtmlPath("note.md")).toBe(false);
		expect(isHtmlPath("image.png")).toBe(false);
		expect(isHtmlPath("README")).toBe(false);
		expect(isHtmlPath("")).toBe(false);
	});
});

describe("sanitizeLength", () => {
	it("放行常见单位", () => {
		expect(sanitizeLength("700px")).toBe("700px");
		expect(sanitizeLength("100%")).toBe("100%");
		expect(sanitizeLength("70vh")).toBe("70vh");
		// 单位大小写按用户写法原样保留（表格里的 "50VH" 不能被改写）。
		expect(sanitizeLength("50VH")).toBe("50VH");
		expect(sanitizeLength(" 2.5rem ")).toBe("2.5rem");
		expect(sanitizeLength("0")).toBe("0");
	});

	it("挡掉 calc() / var() 等需要求值的形式", () => {
		expect(sanitizeLength("calc(100% - 20px)")).toBeUndefined();
		expect(sanitizeLength("var(--h)")).toBeUndefined();
		expect(sanitizeLength("inherit")).toBeUndefined();
		expect(sanitizeLength("700px; background: red")).toBeUndefined();
		expect(sanitizeLength("-10px")).toBeUndefined();
		expect(sanitizeLength("-50%")).toBeUndefined();
		expect(sanitizeLength("100")).toBe("100px");
		expect(sanitizeLength(".5rem")).toBe(".5rem");
	});
});

describe("parseSizeToken：原生形态", () => {
	it("单值 = 宽", () => {
		expect(parseSizeToken("100")).toEqual({ width: "100px", height: undefined });
	});

	it("WxH 两值", () => {
		expect(parseSizeToken("100x200")).toEqual({ width: "100px", height: "200px" });
	});

	it("允许 x 两侧空格", () => {
		expect(parseSizeToken("100 x 200")).toEqual({ width: "100px", height: "200px" });
	});
});

describe("parseSizeToken：CSS 形态", () => {
	it("width / height 同时给出", () => {
		expect(parseSizeToken("width: 100%; height: 700px")).toEqual({ width: "100%", height: "700px" });
	});

	it("只给 height", () => {
		expect(parseSizeToken("height: 700px")).toEqual({ width: undefined, height: "700px" });
	});

	it("CSS 形态优先于原生形态", () => {
		expect(parseSizeToken("100x200; height: 300px")).toEqual({ width: "100px", height: "300px" });
	});

	it("多个管道取值不截断（sizeToken 来自 alt 整段）", () => {
		expect(parseSizeToken("width: 100%|height: 700px")).toEqual({ width: "100%", height: "700px" });
	});

	it("忽略未知属性", () => {
		expect(parseSizeToken("width: 50%; border: 1px solid red")).toEqual({ width: "50%", height: undefined });
	});

	it("无法解析时返回空意图，不抛错", () => {
		expect(parseSizeToken("some caption")).toEqual({ width: undefined, height: undefined });
		expect(parseSizeToken("")).toEqual({ width: undefined, height: undefined });
	});
});

describe("parseEmbedRef", () => {
	function embed(src: string, alt?: string): HTMLElement {
		const el = document.createElement("div");
		el.classList.add("internal-embed");
		el.setAttribute("src", src);
		if (alt !== undefined) el.setAttribute("alt", alt);
		return el;
	}

	it("path 取 src，sizeToken 取 alt（与 Obsidian 的 alt 机制一致）", () => {
		const ref = parseEmbedRef(embed("assets/a.html", "width: 100%; height: 700px"));
		expect(ref?.path).toBe("assets/a.html");
		expect(ref?.sizeToken).toBe("width: 100%; height: 700px");
		expect(ref?.size).toEqual({ width: "100%", height: "700px" });
	});

	it("无 alt 时退化为无尺寸意图", () => {
		const ref = parseEmbedRef(embed("a.html"));
		expect(ref?.sizeToken).toBe("");
		expect(ref?.size).toEqual({ width: undefined, height: undefined });
	});

	it("src 里带管道时就地切分", () => {
		const ref = parseEmbedRef(embed("a.html|100x200"));
		expect(ref?.path).toBe("a.html");
		expect(ref?.size).toEqual({ width: "100px", height: "200px" });
	});

	it("src 为空返回 null", () => {
		expect(parseEmbedRef(embed(""))).toBe(null);
	});

	it("实时预览把原生宽度搬到 width 属性上，alt 为空时也要认", () => {
		const el = embed("a.html", "");
		el.setAttribute("width", "100");
		const ref = parseEmbedRef(el);
		expect(ref?.size.width).toBe("100px");
		expect(ref?.size.height).toBeUndefined();
	});

	it("实时预览的 width + height 属性都要认", () => {
		const el = embed("a.html", "");
		el.setAttribute("width", "100");
		el.setAttribute("height", "200");
		expect(parseEmbedRef(el)?.size).toEqual({ width: "100px", height: "200px" });
	});

	it("alt 存在时属性不得覆盖 alt（CSS 形态优先）", () => {
		const el = embed("a.html", "height: 700px");
		el.setAttribute("width", "100");
		const ref = parseEmbedRef(el);
		expect(ref?.size.width).toBe("100px");
		expect(ref?.size.height).toBe("700px");
	});

	it("非数字的 width 属性被忽略", () => {
		const el = embed("a.html", "");
		el.setAttribute("width", "100%");
		expect(parseEmbedRef(el)?.size.width).toBeUndefined();
	});

	it("# 锚点与 ? 查询串拆到 subpath，path 保持纯路径", () => {
		const hashRef = parseEmbedRef(embed("folder/a.html#top", "a.html > top"));
		expect(hashRef).toMatchObject({ path: "folder/a.html", rawPath: "folder/a.html#top", subpath: "#top" });
		// Obsidian 自动生成的 alt "a.html > top" 不能解析成假尺寸
		expect(hashRef?.size).toEqual({});

		const queryRef = parseEmbedRef(embed("folder/a.html?foo=1&bar=2", "100"));
		expect(queryRef).toMatchObject({ path: "folder/a.html", rawPath: "folder/a.html?foo=1&bar=2", subpath: "?foo=1&bar=2" });
		expect(queryRef?.size.width).toBe("100px");
	});

	it("子路径 + 尺寸 token（#top|800x600）与 src 自带管道都能拆分", () => {
		const pipeRef = parseEmbedRef(embed("a.html#top|800x600"));
		expect(pipeRef).toMatchObject({ path: "a.html", rawPath: "a.html#top", subpath: "#top", sizeToken: "800x600" });
		expect(pipeRef?.size).toEqual({ width: "800px", height: "600px" });

		const mixedRef = parseEmbedRef(embed("a.html?x=1#top", "width: 50%"));
		expect(mixedRef).toMatchObject({ path: "a.html", rawPath: "a.html?x=1#top", subpath: "?x=1#top" });
		expect(mixedRef?.size.width).toBe("50%");
	});

	it("src 只有 #锚点 没有文件路径时返回 null", () => {
		expect(parseEmbedRef(embed("#top"))).toBeNull();
		expect(parseEmbedRef(embed("?x=1"))).toBeNull();
	});
});

describe("splitSubpath", () => {
	it("按最早出现的 # 或 ? 切分并 trim", () => {
		expect(splitSubpath("  a/b.html#top  ")).toEqual({ path: "a/b.html", subpath: "#top" });
		expect(splitSubpath("a.html?v=1#top")).toEqual({ path: "a.html", subpath: "?v=1#top" });
		expect(splitSubpath("a.html#top?v=1")).toEqual({ path: "a.html", subpath: "#top?v=1" });
		expect(splitSubpath("a.html")).toEqual({ path: "a.html", subpath: "" });
	});
});
