// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { buildFrameDocument, buildSandboxAttribute } from "../../src/render/iframe";

describe("buildSandboxAttribute", () => {
	it("默认不含 allow-scripts", () => {
		expect(buildSandboxAttribute({ allowScripts: false })).toBe(
			"allow-same-origin allow-popups allow-popups-to-escape-sandbox",
		);
	});

	it("开启脚本后追加 allow-scripts", () => {
		expect(buildSandboxAttribute({ allowScripts: true })).toBe(
			"allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-scripts",
		);
	});

	it("两态的差集恰好是 allow-scripts（不多不少）", () => {
		const off = new Set(buildSandboxAttribute({ allowScripts: false }).split(" "));
		const on = new Set(buildSandboxAttribute({ allowScripts: true }).split(" "));
		const added = [...on].filter((token) => !off.has(token));
		const removed = [...off].filter((token) => !on.has(token));
		expect(added).toEqual(["allow-scripts"]);
		expect(removed).toEqual([]);
	});

	it("永不给出 allow-forms / allow-top-navigation / allow-modals", () => {
		for (const allowScripts of [false, true]) {
			const value = buildSandboxAttribute({ allowScripts });
			expect(value).not.toContain("allow-forms");
			expect(value).not.toContain("allow-top-navigation");
			expect(value).not.toContain("allow-modals");
		}
	});
});

describe("buildFrameDocument", () => {
	const resourcePath = "app://abc/vault/assets/note.html";

	it("注入 <base href> 到 head 首位", async () => {
		const out = await buildFrameDocument("<html><head><title>t</title></head><body>b</body></html>", {
			resourcePath,
			allowScripts: false,
		});
		expect(out).toContain(`<base href="${resourcePath}">`);
		const baseIndex = out.indexOf("<base");
		const titleIndex = out.indexOf("<title>");
		expect(baseIndex).toBeGreaterThan(-1);
		expect(baseIndex).toBeLessThan(titleIndex);
	});

	it("已有 base 时替换而不是叠加", async () => {
		const out = await buildFrameDocument('<html><head><base href="old.html"></head><body></body></html>', {
			resourcePath,
			allowScripts: false,
		});
		expect(out.match(/<base /g)?.length).toBe(1);
		expect(out).toContain(resourcePath);
	});

	it("补全缺失的 html/head/body（空文件不崩）", async () => {
		const out = await buildFrameDocument("", { resourcePath, allowScripts: false });
		expect(out).toContain("<html");
		expect(out).toContain("<head");
		expect(out).toContain("<body");
	});

	it("只有注释的病态输入也不崩", async () => {
		const out = await buildFrameDocument("<!-- nothing -->", { resourcePath, allowScripts: false });
		expect(out).toContain("<body");
	});

	it("给所有 <a> 补 target=_blank 与 rel", async () => {
		const out = await buildFrameDocument(
			'<html><body><a href="https://example.com">x</a><a href="#local">y</a></body></html>',
			{ resourcePath, allowScripts: false },
		);
		const matches = out.match(/<a [^>]*>/g) ?? [];
		expect(matches.length).toBe(2);
		for (const tag of matches) {
			expect(tag).toContain('target="_blank"');
			expect(tag).toContain('rel="noopener noreferrer"');
		}
	});

	it("原文档有 doctype 时保留（且只有一个）", async () => {
		const out = await buildFrameDocument("<!DOCTYPE html><html><body>x</body></html>", {
			resourcePath,
			allowScripts: false,
		});
		expect(out.match(/<!DOCTYPE html>/gi)?.length).toBe(1);
		expect(out.startsWith("<!DOCTYPE html>")).toBe(true);
	});

	it("原文档没有 doctype 时不硬加", async () => {
		const out = await buildFrameDocument("<html><body>x</body></html>", { resourcePath, allowScripts: false });
		expect(out.toLowerCase().startsWith("<!doctype")).toBe(false);
	});

	it("把 <meta charset=gbk> 归一化成 utf-8（避免二次解码乱码）", async () => {
		const out = await buildFrameDocument('<html><head><meta charset="gbk"></head><body>中文</body></html>', {
			resourcePath,
			allowScripts: false,
		});
		expect(out).toContain('charset="utf-8"');
		expect(out).not.toContain('charset="gbk"');
	});

	it("http-equiv Content-Type 里的 charset 也归一化", async () => {
		const out = await buildFrameDocument(
			'<html><head><meta http-equiv="Content-Type" content="text/html; charset=gbk"></head><body></body></html>',
			{ resourcePath, allowScripts: false },
		);
		expect(out).toContain("charset=utf-8");
		expect(out).not.toContain("charset=gbk");
	});

	it("内联外链样式表", async () => {
		const fetchText = vi.fn(async () => "p{color:red}");
		const out = await buildFrameDocument(
			'<html><head><link rel="stylesheet" href="a.css"></head><body><p>x</p></body></html>',
			{ resourcePath, allowScripts: false, fetchText },
		);
		expect(fetchText).toHaveBeenCalledWith("app://abc/vault/assets/a.css");
		expect(out).toContain("p{color:red}");
		expect(out).not.toContain("<link");
	});

	it("fetch 整体失败时仍产出文档，并上报错误", async () => {
		const errors: string[] = [];
		const out = await buildFrameDocument(
			'<html><head><link rel="stylesheet" href="a.css"></head><body><p>keep</p></body></html>',
			{
				resourcePath,
				allowScripts: false,
				fetchText: async () => {
					throw new Error("network down");
				},
				onError: (m) => errors.push(m),
			},
		);
		expect(out).toContain("<p>keep</p>");
		expect(errors.length).toBeGreaterThan(0);
	});

	it("脚本不会被移除（switches 只影响 sandbox，不改文档）", async () => {
		const html = "<html><body><script>window.x=1</script></body></html>";
		const off = await buildFrameDocument(html, { resourcePath, allowScripts: false });
		const on = await buildFrameDocument(html, { resourcePath, allowScripts: true });
		// 文档内容一致，安全边界由 sandbox 承担
		expect(off).toBe(on);
		expect(off).toContain("<script>");
	});
});
