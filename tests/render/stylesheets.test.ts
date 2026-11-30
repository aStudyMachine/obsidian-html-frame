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

	it("多条件逐层包裹，最左在最外", () => {
		const out = wrapInCondition("a{}", "layer(base) supports(display: grid) screen");
		expect(out).toBe("@media screen { @supports (display: grid) { @layer base { a{} } } }");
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

	it("循环引用不会无限展开（visited 拦住）", async () => {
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
