// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { getElectron, toFileUrl, writeClipboard } from "../../src/io/electron";

type WindowWithRequire = Window & {
	require?: (id: string) => unknown;
};

function setRequire(value: unknown): void {
	(window as WindowWithRequire).require = value as (id: string) => unknown;
}

afterEach(() => {
	delete (window as WindowWithRequire).require;
});

describe("getElectron", () => {
	it("没有 require 时返回 null", () => {
		setRequire(undefined);
		expect(getElectron()).toBeNull();
	});

	it("require 抛错时返回 null", () => {
		setRequire(() => {
			throw new Error("无 Electron");
		});
		expect(getElectron()).toBeNull();
	});

	it("require 可用时返回 Electron 运行时", () => {
		const runtime = { clipboard: { writeText: () => undefined } };
		setRequire((id: string) => {
			expect(id).toBe("electron");
			return runtime;
		});
		expect(getElectron()).toBe(runtime);
	});
});

describe("writeClipboard", () => {
	it("没有 Electron 运行时时返回 false", () => {
		setRequire(undefined);
		expect(writeClipboard("text")).toBe(false);
	});

	it("走 clipboard.writeText 时返回 true", () => {
		const written: string[] = [];
		setRequire(() => ({ clipboard: { writeText: (text: string) => written.push(text) } }));
		expect(writeClipboard("hello")).toBe(true);
		expect(written).toEqual(["hello"]);
	});

	it("没有直接 clipboard 时退回 remote.clipboard", () => {
		const written: string[] = [];
		setRequire(() => ({ remote: { clipboard: { writeText: (text: string) => written.push(text) } } }));
		expect(writeClipboard("remote")).toBe(true);
		expect(written).toEqual(["remote"]);
	});

	it("写入抛错时返回 false", () => {
		setRequire(() => ({
			clipboard: {
				writeText: () => {
					throw new Error("剪贴板不可用");
				},
			},
		}));
		expect(writeClipboard("boom")).toBe(false);
	});

	it("既没有 clipboard 也没有 remote 时返回 false", () => {
		setRequire(() => ({}));
		expect(writeClipboard("none")).toBe(false);
	});
});

describe("toFileUrl", () => {
	it("Windows 路径转 file:// URL 并转义空格", () => {
		expect(toFileUrl("C:\\Users\\me\\my file.html")).toBe("file:///C:/Users/me/my%20file.html");
		expect(toFileUrl("C:\\Users\\me\\a.html")).toBe("file:///C:/Users/me/a.html");
	});

	it("POSIX 路径转 file:// URL", () => {
		expect(toFileUrl("/home/user/a.html")).toBe("file:///home/user/a.html");
		expect(toFileUrl("/home/user/my file.html")).toBe("file:///home/user/my%20file.html");
	});
});
