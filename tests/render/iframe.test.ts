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

	it("移除作者原有 base，注入唯一 base 到 head 首位", async () => {
		const out = await buildFrameDocument(
			'<html><head><title>t</title></head><body><base href="old.html"><img src="./pic.png"><a href="other.html">x</a></body></html>',
			{ resourcePath },
		);
		const doc = new DOMParser().parseFromString(out, "text/html");
		const bases = [...doc.querySelectorAll("base")];
		expect(bases).toHaveLength(1);
		expect(bases[0].getAttribute("href")).toBe(resourcePath);
		expect(doc.head.firstElementChild?.localName).toBe("base");
		// 相对资源不再静态改写，由 <base> 按 HTML 文件地址解析。
		expect(doc.querySelector("img")?.getAttribute("src")).toBe("./pic.png");
		expect(doc.querySelector("a")?.getAttribute("href")).toBe("other.html");
	});

	it("保留根相对、协议相对路径与 <style>/style 内的相对 url() 交给 base 解析", async () => {
		const out = await buildFrameDocument(
			'<html><head><style>.a{background:url(./a.png)}.b{fill:url(#grad)}</style></head>' +
				'<body><img src="/root.png" srcset="./a.png 1x, //cdn.example.com/b.png 2x">' +
				'<div style="background:url(./b.png)"></div></body></html>',
			{ resourcePath },
		);
		const doc = new DOMParser().parseFromString(out, "text/html");
		expect(doc.querySelector("base")?.getAttribute("href")).toBe(resourcePath);
		const imgs = [...doc.querySelectorAll("img")];
		expect(imgs[0].getAttribute("src")).toBe("/root.png");
		expect(imgs[0].getAttribute("srcset")).toBe("./a.png 1x, //cdn.example.com/b.png 2x");
		expect(doc.querySelector("style")?.textContent).toContain("url(./a.png)");
		expect(doc.querySelector("style")?.textContent).toContain("url(#grad)");
		expect(doc.querySelector("div")?.getAttribute("style")).toBe("background:url(./b.png)");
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

	it("普通 <a> 补 target=_blank 与 rel，页内锚点留在当前卡片", async () => {
		const out = await buildFrameDocument(
			'<html><body><a href="https://example.com">x</a><a href="#local">y</a><a href="note.html#sum">z</a></body></html>',
			{ resourcePath },
		);
		const doc = new DOMParser().parseFromString(out, "text/html");
		const [external, local, sameFile] = [...doc.querySelectorAll("a")];
		expect(external.getAttribute("target")).toBe("_blank");
		expect(external.getAttribute("rel")).toBe("noopener noreferrer");
		for (const anchor of [local, sameFile]) {
			expect(anchor.getAttribute("href")).toBe(anchor === local ? "about:srcdoc#local" : "about:srcdoc#sum");
			expect(anchor.hasAttribute("target")).toBe(false);
			expect(anchor.hasAttribute("rel")).toBe(false);
		}
	});

	it("area 与 SVG 链接同步改写页内锚点并加固外链", async () => {
		const out = await buildFrameDocument(
			'<html><body><map name="m"><area id="a1" href="#x"><area id="a2" href="https://example.com"></map>' +
				'<svg><a id="s1" xlink:href="#icon"><text>i</text></a><a id="s2" href="https://example.com">o</a></svg></body></html>',
			{ resourcePath },
		);
		const doc = new DOMParser().parseFromString(out, "text/html");
		for (const [id, expected] of [["a1", "about:srcdoc#x"], ["s1", "about:srcdoc#icon"]] as const) {
			const link = doc.getElementById(id)!;
			const attr = link.hasAttribute("xlink:href") ? "xlink:href" : "href";
			expect(link.getAttribute(attr)).toBe(expected);
			expect(link.hasAttribute("target")).toBe(false);
		}
		for (const id of ["a2", "s2"]) {
			const link = doc.getElementById(id)!;
			const attr = link.hasAttribute("xlink:href") ? "xlink:href" : "href";
			expect(link.getAttribute(attr)).toBe("https://example.com");
			expect(link.getAttribute("target")).toBe("_blank");
			expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		}
	});

	it("移除 meta refresh，避免卡片自导航", async () => {
		const out = await buildFrameDocument(
			'<html><head><meta http-equiv="Refresh" content="0;url=https://example.com/">' +
				'<meta http-equiv="Content-Type" content="text/html; charset=gbk"></head><body>x</body></html>',
			{ resourcePath },
		);
		const doc = new DOMParser().parseFromString(out, "text/html");
		const refresh = [...doc.querySelectorAll("meta")].filter(
			(meta) => (meta.getAttribute("http-equiv") ?? "").toLowerCase() === "refresh",
		);
		expect(refresh).toHaveLength(0);
		expect(doc.querySelector('meta[http-equiv="Content-Type"]')?.getAttribute("content")).toContain("charset=utf-8");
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
