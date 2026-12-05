// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { buildFrameDocument, FRAME_SANDBOX } from "../../src/render/iframe";

describe("JavaScript 提示检测", () => {
	it.each([
		'<script>document.body.hidden = true;</script>',
		'<script type="module" src="demo.js"></script>',
		'<script type="application/javascript" src="demo.js"></script>',
		'<svg><script>alert(1)</script></svg>',
		'<button onclick="this.hidden = true">切换</button>',
		'<a href="java&#9;script:void(0)">切换</a>',
	])("检测待执行的 JavaScript：%s", async (html) => {
		let detected = false;
		await buildFrameDocument(html, { resourcePath: "app://vault/demo.html", onScriptDetected: () => { detected = true; } });
		expect(detected).toBe(true);
	});

	it.each([
		'<p>需要启用 JavaScript</p>',
		'<!-- <script>alert(1)</script> -->',
		'<template><script>alert(1)</script></template>',
		'<body><noscript><button onclick="alert(1)">静态提示</button></noscript></body>',
		'<script type="application/ld+json">{"example":true}</script>',
		'<script type="importmap">{"imports":{}}</script>',
		'<script nomodule src="fallback.js"></script>',
		'<script> </script>',
		'<div oncustom="not a real event handler"></div>',
	])("静态内容不弹提示：%s", async (html) => {
		let detected = false;
		await buildFrameDocument(html, { resourcePath: "app://vault/demo.html", onScriptDetected: () => { detected = true; } });
		expect(detected).toBe(false);
	});
});

it("序列化后外部样式内容仍留在 style 标签内", async () => {
	const result = await buildFrameDocument('<link rel="stylesheet" href="theme.css"><style>@import "print.css";</style>', {
		resourcePath: "app://vault/demo.html",
		fetchText: async () => 'body::after { content: "</StYlE ><p>CSS text</p>" }',
	});
	const doc = new DOMParser().parseFromString(result, "text/html");
	expect(doc.querySelector("p")).toBeNull();
	expect([...doc.querySelectorAll("style")].map((style) => style.textContent))
		.toEqual(Array(2).fill('body::after { content: "\\3c /StYlE ><p>CSS text</p>" }'));
});

it("沙箱保留测高和外部链接权限", () => {
	expect(FRAME_SANDBOX).toBe("allow-same-origin allow-popups allow-popups-to-escape-sandbox");
});

describe("buildFrameDocument", () => {
	const resourcePath = "app://abc/vault/assets/note.html";

	it("注入 <base href> 到 head 首位", async () => {
		const out = await buildFrameDocument("<html><head><title>t</title></head><body>b</body></html>", {
			resourcePath,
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
		});
		expect(out.match(/<base /g)?.length).toBe(1);
		expect(out).toContain(resourcePath);
	});

	it("补全缺失的 html/head/body（空文件不崩）", async () => {
		const out = await buildFrameDocument("", { resourcePath });
		expect(out).toContain("<html");
		expect(out).toContain("<head");
		expect(out).toContain("<body");
	});

	it("只有注释的病态输入也不崩", async () => {
		const out = await buildFrameDocument("<!-- nothing -->", { resourcePath });
		expect(out).toContain("<body");
	});

	it("给普通 <a> 补 target=_blank 与 rel", async () => {
		const out = await buildFrameDocument(
			'<html><body><a href="https://example.com">x</a><a href="#local">y</a></body></html>',
			{ resourcePath },
		);
		const matches = out.match(/<a [^>]*>/g) ?? [];
		expect(matches.length).toBe(2);
		for (const tag of matches) {
			expect(tag).toContain('target="_blank"');
			expect(tag).toContain('rel="noopener noreferrer"');
		}
	});

	it("脚本链接留在当前 iframe", async () => {
		const out = await buildFrameDocument('<a href="java&#9;script:void(0)" target="_blank">切换</a>', { resourcePath });
		const doc = new DOMParser().parseFromString(out, "text/html");
		expect(doc.querySelector("a")?.target).toBe("_self");
	});

	it("原文档有 doctype 时保留（且只有一个）", async () => {
		const out = await buildFrameDocument("<!DOCTYPE html><html><body>x</body></html>", {
			resourcePath,
		});
		expect(out.match(/<!DOCTYPE html>/gi)?.length).toBe(1);
		expect(out.startsWith("<!DOCTYPE html>")).toBe(true);
	});

	it("原文档没有 doctype 时不硬加", async () => {
		const out = await buildFrameDocument("<html><body>x</body></html>", { resourcePath });
		expect(out.toLowerCase().startsWith("<!doctype")).toBe(false);
	});

	it("把 <meta charset=gbk> 归一化成 utf-8（避免二次解码乱码）", async () => {
		const out = await buildFrameDocument('<html><head><meta charset="gbk"></head><body>中文</body></html>', {
			resourcePath,
		});
		expect(out).toContain('charset="utf-8"');
		expect(out).not.toContain('charset="gbk"');
	});

	it("http-equiv Content-Type 里的 charset 也归一化", async () => {
		const out = await buildFrameDocument(
			'<html><head><meta http-equiv="Content-Type" content="text/html; charset=gbk"></head><body></body></html>',
			{ resourcePath },
		);
		expect(out).toContain("charset=utf-8");
		expect(out).not.toContain("charset=gbk");
	});

	it("内联外链样式表", async () => {
		const fetchText = vi.fn(async () => "p{color:red}");
		const out = await buildFrameDocument(
			'<html><head><link rel="stylesheet" href="a.css"></head><body><p>x</p></body></html>',
			{ resourcePath, fetchText },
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
				fetchText: async () => {
					throw new Error("network down");
				},
				onError: (m) => errors.push(m),
			},
		);
		expect(out).toContain("<p>keep</p>");
		expect(errors.length).toBeGreaterThan(0);
	});
});
