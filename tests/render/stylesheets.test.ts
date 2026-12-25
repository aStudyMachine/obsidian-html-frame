// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { inlineImports, inlineStylesheets, rewriteUrls, wrapInCondition } from "../../src/render/stylesheets";

const BASE = "app://abc/vault/assets/report.html";

function fakeFs(files: Record<string, string>) {
	const calls: string[] = [];
	const fetchText = vi.fn(async (url: string) => {
		calls.push(url);
		const hit = files[url];
		if (hit === undefined) throw new Error(`404 ${url}`);
		return hit;
	});
	return { fetchText, calls };
}

describe("rewriteUrls", () => {
	it("相对路径按 css 自身 URL 重写", () => {
		const css = "body{background:url(../img/a.png)}";
		expect(rewriteUrls(css, "app://abc/vault/assets/sub/deep.css")).toBe(
			'body{background:url("app://abc/vault/assets/img/a.png")}',
		);
	});

	it("已绝对的前缀不重写", () => {
		for (const value of ["https://x/a.png", "data:image/png;base64,AA", "app://abc/x.png", "file:///x.png", "//cdn/x.png", "/root.png"]) {
			const css = `a{background:url(${value})}`;
			expect(rewriteUrls(css, BASE)).toBe(css);
		}
	});

	it("url(#gradient) 保持原样（内联 SVG 引用）", () => {
		const css = ".x{filter:url(#blur);fill:url('#grad')}";
		expect(rewriteUrls(css, BASE)).toBe(css);
	});

	it("blob: 不重写", () => {
		const css = "a{src:url(blob:app://x/y)}";
		expect(rewriteUrls(css, BASE)).toBe(css);
	});

	it("大写 URL( 也认", () => {
		const css = "a{background:URL(./x.png)}";
		expect(rewriteUrls(css, "app://abc/vault/a.html")).toBe('a{background:url("app://abc/vault/x.png")}');
	});
});

describe("wrapInCondition", () => {
	it("media 条件包成 @media", () => {
		expect(wrapInCondition("a{}", "screen")).toBe("@media screen { a{} }");
		expect(wrapInCondition("a{}", "print and (min-width: 600px)")).toBe("@media print and (min-width: 600px) { a{} }");
	});

	it("supports 条件包成 @supports", () => {
		expect(wrapInCondition("a{}", "supports(display: grid)")).toBe("@supports (display: grid) { a{} }");
	});

	it("layer 条件包成 @layer", () => {
		expect(wrapInCondition("a{}", "layer(base)")).toBe("@layer base { a{} }");
		expect(wrapInCondition("a{}", "layer()")).toBe("@layer { a{} }");
	});

	it("多条件逐层包裹：layer 最外、supports 居中、media 最内", () => {
		const out = wrapInCondition("a{}", "layer(base) supports(display: grid) screen");
		expect(out).toBe("@layer base { @supports (display: grid) { @media screen { a{} } } }");
	});

	it("空条件原样返回", () => {
		expect(wrapInCondition("a{}", "")).toBe("a{}");
	});
});

describe("inlineImports", () => {
	it("展开单层 @import", async () => {
		const { fetchText } = fakeFs({ "app://abc/vault/assets/a.css": "b{color:red}" });
		const out = await inlineImports('@import url("a.css");', "app://abc/vault/assets/main.css", fetchText);
		expect(out).toContain("b{color:red}");
		expect(out).not.toContain("@import");
	});

	it("@import 的 media 后缀保留为 @media", async () => {
		const { fetchText } = fakeFs({ "app://abc/vault/assets/print.css": "b{color:blue}" });
		const out = await inlineImports('@import "print.css" print;', "app://abc/vault/assets/main.css", fetchText);
		expect(out).toBe("@media print { b{color:blue} }");
	});

	it("循环引用不会无限展开（祖先链判环拦住）", async () => {
		const fs = fakeFs({
			"app://abc/vault/a.css": '@import "b.css"; .a{}',
			"app://abc/vault/b.css": '@import "a.css"; .b{}',
		});
		const out = await inlineImports('@import "a.css";', "app://abc/vault/main.css", fs.fetchText);
		// a 与 b 各展开一次，a 的二次出现被跳过
		expect(out.match(/\.a\{\}/g)?.length).toBe(1);
		expect(out.match(/\.b\{\}/g)?.length).toBe(1);
		expect(fs.calls.length).toBeLessThan(4);
	});

	it("三层嵌套时每层的 url() 按自身 URL 重写", async () => {
		const fs = fakeFs({
			"app://abc/vault/assets/a.css": '@import "sub/b.css"; .a{background:url(one.png)}',
			"app://abc/vault/assets/sub/b.css": ".b{background:url(two.png)}",
		});
		const out = await inlineImports('@import url("a.css");', BASE, fs.fetchText);
		expect(out).toContain('url("app://abc/vault/assets/one.png")');
		expect(out).toContain('url("app://abc/vault/assets/sub/two.png")');
	});

	it("单个 @import 拉取失败时删掉该条，其余保留", async () => {
		const { fetchText } = fakeFs({});
		const out = await inlineImports('@import "missing.css"; .keep{}', "app://abc/vault/main.css", fetchText);
		expect(out).not.toContain("@import");
		expect(out).toContain(".keep{}");
	});
});

describe("inlineStylesheets", () => {
	function docFrom(html: string): Document {
		return new DOMParser().parseFromString(html, "text/html");
	}

	it("<link rel=stylesheet> 换成内联 <style>", async () => {
		const doc = docFrom('<html><head><link rel="stylesheet" href="a.css"></head><body></body></html>');
		const { fetchText } = fakeFs({ "app://abc/vault/assets/a.css": "p{color:red}" });
		await inlineStylesheets(doc, BASE, fetchText);
		expect(doc.querySelector("link")).toBe(null);
		const style = doc.querySelector("style");
		expect(style?.textContent).toBe("p{color:red}");
	});

	it("<link media=print> 的 media 搬到 <style>", async () => {
		const doc = docFrom('<html><head><link rel="stylesheet" href="p.css" media="print"></head><body></body></html>');
		const { fetchText } = fakeFs({ "app://abc/vault/assets/p.css": "p{}" });
		await inlineStylesheets(doc, BASE, fetchText);
		expect(doc.querySelector("style")?.getAttribute("media")).toBe("print");
	});

	it("<style> 里的 @import 以 html 自身 URL 为基准", async () => {
		const doc = docFrom('<html><head><style>@import "s.css";</style></head><body></body></html>');
		const { fetchText, calls } = fakeFs({ "app://abc/vault/assets/s.css": "i{background:url(x.png)}" });
		await inlineStylesheets(doc, BASE, fetchText);
		expect(calls[0]).toBe("app://abc/vault/assets/s.css");
		expect(doc.querySelector("style")?.textContent).toContain('url("app://abc/vault/assets/x.png")');
	});

	it("拉取失败时保留原 link 并上报，不抛错", async () => {
		const doc = docFrom('<html><head><link rel="stylesheet" href="gone.css"></head><body></body></html>');
		const { fetchText } = fakeFs({});
		const errors: string[] = [];
		await inlineStylesheets(doc, BASE, fetchText, (m) => errors.push(m));
		expect(doc.querySelector("link")).not.toBe(null);
		expect(errors.length).toBe(1);
	});
});


describe("CSS 内联回归：判环、注释/字符串过滤与精确替换", () => {
	it("菱形依赖允许两个分支各自展开共享依赖", async () => {
		const fs = fakeFs({
			"app://abc/vault/a.css": '@import "common.css"; .a{}',
			"app://abc/vault/b.css": '@import "common.css"; .b{}',
			"app://abc/vault/common.css": ".common{color:red}",
		});
		const out = await inlineImports('@import "a.css"; @import "b.css";', "app://abc/vault/main.css", fs.fetchText);
		expect(out.match(/\.common\{/g)?.length).toBe(2);
		expect(out).toContain(".a{}");
		expect(out).toContain(".b{}");
	});

	it("同一 CSS 用不同 media 条件重复 @import 时两份都保留", async () => {
		const fs = fakeFs({ "app://abc/vault/base.css": ".x{color:blue}" });
		const out = await inlineImports(
			'@import "base.css" screen; @import "base.css" print;',
			"app://abc/vault/main.css",
			fs.fetchText,
		);
		expect(out).toContain("@media screen { .x{color:blue} }");
		expect(out).toContain("@media print { .x{color:blue} }");
		expect(out.match(/\.x\{/g)?.length).toBe(2);
	});

	it("注释与字符串里的 @import、url() 不展开也不重写", async () => {
		const css = '/* @import "a.css"; url(bg.png) */ .a::before { content: "@import \'x.css\'; url(bg.png)"; background: url(real.png); }';
		const rewritten = rewriteUrls(css, BASE);
		expect(rewritten).toBe(
			'/* @import "a.css"; url(bg.png) */ .a::before { content: "@import \'x.css\'; url(bg.png)"; background: url("app://abc/vault/assets/real.png"); }',
		);
		const fs = fakeFs({ "app://abc/vault/assets/a.css": ".bad{}" });
		const out = await inlineImports(rewritten, BASE, fs.fetchText);
		expect(fs.fetchText).not.toHaveBeenCalled();
		expect(out).toBe(rewritten);
	});

	it("重复相同的 @import 各自在原位置替换，不错位", async () => {
		const fs = fakeFs({ "app://abc/vault/assets/a.css": ".dup{color:red}" });
		const out = await inlineImports('@import "a.css"; .mid{} @import "a.css";', BASE, fs.fetchText);
		expect(out).toBe(".dup{color:red} .mid{} .dup{color:red}");
	});

	it("导入内容含 $&、$'、$` 与 $$ 时原样保留，不被 replace 二次解释", async () => {
		const special = '.dollar{content:"$& $\' $$ ' + "$`" + '";}';
		const fs = fakeFs({ "app://abc/vault/assets/dollar.css": special });
		const out = await inlineImports('@import "dollar.css";', BASE, fs.fetchText);
		expect(out).toBe(special);
	});

	it("带括号与转义引号的引号 url() 正确重写，同时转义 </style> 防护仍生效", async () => {
		const css = '.a{background:url("a)b.png");mask:url("c\\"d.png");src:url(a.css)}';
		const out = rewriteUrls(css, "app://abc/vault/assets/main.css");
		expect(out).toContain('url("' + new URL("a)b.png", "app://abc/vault/assets/main.css").href + '")');
		expect(out).toContain('url("' + new URL('c"d.png', "app://abc/vault/assets/main.css").href + '")');
	});
});

describe("inlineStylesheets 独立祖先链", () => {
	function docFrom(html: string): Document {
		return new DOMParser().parseFromString(html, "text/html");
	}

	it("两个 <link> 共享同一 @import 依赖时各自展开，单文件自引用仍被拦住", async () => {
		const doc = docFrom('<html><head><link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css"></head><body></body></html>');
		const fs = fakeFs({
			"app://abc/vault/assets/a.css": '@import "common.css"; .a{}',
			"app://abc/vault/assets/b.css": '@import "common.css"; .b{}',
			"app://abc/vault/assets/common.css": '.common{} @import "common.css";',
		});
		await inlineStylesheets(doc, BASE, fs.fetchText);
		const styles = [...doc.querySelectorAll("style")].map((style) => style.textContent ?? "");
		expect(styles.length).toBe(2);
		expect(styles[0].match(/\.common\{\}/g)?.length).toBe(1);
		expect(styles[1].match(/\.common\{\}/g)?.length).toBe(1);
		expect(styles[0]).not.toContain("@import");
		expect(styles[1]).not.toContain("@import");
	});

	it("<style> 与 <link> 引用同一依赖时互不吞掉", async () => {
		const doc = docFrom('<html><head><link rel="stylesheet" href="a.css"><style>@import "a.css" print;</style></head><body></body></html>');
		const fs = fakeFs({ "app://abc/vault/assets/a.css": ".shared{}" });
		await inlineStylesheets(doc, BASE, fs.fetchText);
		const styles = [...doc.querySelectorAll("style")].map((style) => style.textContent ?? "");
		expect(styles.length).toBe(2);
		expect(styles.some((text) => text.includes(".shared{}"))).toBe(true);
		expect(styles.some((text) => text.includes("@media print") && text.includes(".shared{}"))).toBe(true);
	});
});
