import { describe, expect, it } from "vitest";
import { detectEncoding, sniffDeclaredCharset } from "../../src/io/encoding";

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("sniffDeclaredCharset", () => {
	it("读 <meta charset>", () => {
		expect(sniffDeclaredCharset(utf8('<html><head><meta charset="gbk">'))).toBe("gbk");
		expect(sniffDeclaredCharset(utf8('<meta charset="GB2312">'))).toBe("gb2312");
	});

	it("读 http-equiv Content-Type", () => {
		const html = '<meta http-equiv="Content-Type" content="text/html; charset=gbk">';
		expect(sniffDeclaredCharset(utf8(html))).toBe("gbk");
	});

	it("没有声明时返回 null", () => {
		expect(sniffDeclaredCharset(utf8("<html><body>hi</body></html>"))).toBe(null);
	});
});

describe("detectEncoding", () => {
	it("UTF-8 BOM", () => {
		const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x61]);
		expect(detectEncoding(bytes)).toBe("utf-8");
	});

	it("合法 UTF-8 按 utf-8", () => {
		expect(detectEncoding(utf8("<p>中文内容</p>"))).toBe("utf-8");
	});

	it("HTML 声明 gbk 时按 gbk", () => {
		const bytes = utf8('<meta charset="gbk"><p>内容</p>');
		expect(detectEncoding(bytes)).toBe("gbk");
	});

	it("非法 UTF-8 且无声明时退到 gbk", () => {
		// 0xD6 0xD0 是 GBK 的「中」，在 UTF-8 下是非法序列
		const bytes = new Uint8Array([0x3c, 0x70, 0x3e, 0xd6, 0xd0, 0x3c, 0x2f, 0x70, 0x3e]);
		expect(detectEncoding(bytes)).toBe("gbk");
	});
});
