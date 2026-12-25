import { describe, expect, it } from "vitest";
import { setRequestUrlHandler } from "../fixtures/obsidian";
import {
	absolutePathFromFileUrl,
	createResourceLoader,
	vaultPathFromResourceUrl,
} from "../../src/io/resource";

describe("absolutePathFromFileUrl", () => {
	it("Windows 的 file:/// URL 去掉前导斜杠并保留盘符", () => {
		expect(absolutePathFromFileUrl("file:///C:/x/y.html")).toBe("C:/x/y.html");
		expect(absolutePathFromFileUrl("file:///C:/x")).toBe("C:/x");
		expect(absolutePathFromFileUrl("file:///d:/mix/Case.HTML")).toBe("d:/mix/Case.HTML");
	});

	it("POSIX 的 file:/// URL 保留前导斜杠", () => {
		expect(absolutePathFromFileUrl("file:///home/user/a.html")).toBe("/home/user/a.html");
		expect(absolutePathFromFileUrl("file:///home/user")).toBe("/home/user");
	});

	it("解码百分号编码与空格", () => {
		expect(absolutePathFromFileUrl("file:///C:/my%20dir/a%20b.html")).toBe("C:/my dir/a b.html");
		expect(absolutePathFromFileUrl("file:///C:/my dir/a b.html")).toBe("C:/my dir/a b.html");
		expect(absolutePathFromFileUrl("file:///home/user/a%20b.html")).toBe("/home/user/a b.html");
	});

	it("剥离查询串与锚点", () => {
		expect(absolutePathFromFileUrl("file:///C:/x/y.html?a=1")).toBe("C:/x/y.html");
		expect(absolutePathFromFileUrl("file:///C:/x/y.html#frag")).toBe("C:/x/y.html");
		expect(absolutePathFromFileUrl("file:///C:/x/y.html?a=1#frag")).toBe("C:/x/y.html");
	});

	it("非法 URL 返回 null", () => {
		expect(absolutePathFromFileUrl("not a url")).toBeNull();
	});
});

describe("vaultPathFromResourceUrl", () => {
	it("Windows 下把 app:// URL 映射成库内相对路径", () => {
		const resourcePath = "app://local/C:/Users/me/Vault/docs/a.html?1700000000";
		expect(vaultPathFromResourceUrl("app://local/C:/Users/me/Vault/assets/b.css", resourcePath, "docs/a.html")).toBe(
			"assets/b.css",
		);
	});

	it("Unix 下把 app:// URL 映射成库内相对路径", () => {
		const resourcePath = "app://local/Users/me/Vault/docs/a.html?1700000000";
		expect(vaultPathFromResourceUrl("app://local/Users/me/Vault/assets/b.css", resourcePath, "docs/a.html")).toBe(
			"assets/b.css",
		);
	});

	it("剥离查询串与锚点", () => {
		const resourcePath = "app://local/Users/me/Vault/docs/a.html";
		expect(vaultPathFromResourceUrl("app://local/Users/me/Vault/assets/b.css?v=2", resourcePath, "docs/a.html")).toBe(
			"assets/b.css",
		);
		expect(vaultPathFromResourceUrl("app://local/Users/me/Vault/assets/b.css#x", resourcePath, "docs/a.html")).toBe(
			"assets/b.css",
		);
	});

	it("库根之外的路径返回 null", () => {
		const resourcePath = "app://local/Users/me/Vault/docs/a.html";
		expect(vaultPathFromResourceUrl("app://local/Users/me/Other/b.css", resourcePath, "docs/a.html")).toBeNull();
		expect(vaultPathFromResourceUrl("app://local/Users/me/Vault/docs/a.html", resourcePath, "docs/other.html")).toBeNull();
	});
});

interface AdapterOptions {
	read?: (path: string) => Promise<string>;
	readBinary?: (path: string) => Promise<ArrayBuffer>;
}

function makeApp(options: AdapterOptions) {
	const reads: string[] = [];
	const adapter: Record<string, unknown> = {};
	if (options.read) {
		adapter.read = async (path: string) => {
			reads.push(path);
			return options.read!(path);
		};
	}
	if (options.readBinary) {
		adapter.readBinary = async (path: string) => {
			reads.push(path);
			return options.readBinary!(path);
		};
	}
	return {
		app: { vault: { adapter } } as never,
		reads,
	};
}

describe("createResourceLoader", () => {
	it("http(s) 走 requestUrl", async () => {
		const { app } = makeApp({});
		const loader = createResourceLoader(app, "app://local/Users/me/Vault/docs/a.html", "docs/a.html");
		const calls: unknown[] = [];
		const restore = setRequestUrlHandler(async (request) => {
			calls.push(request);
			return { status: 200, text: "body" };
		});
		try {
			await expect(loader("https://example.com/a.css")).resolves.toBe("body");
		} finally {
			restore();
		}
		expect(calls).toEqual([{ url: "https://example.com/a.css", method: "GET" }]);
	});

	it("http 状态码 >= 400 时抛错", async () => {
		const { app } = makeApp({});
		const loader = createResourceLoader(app, "app://local/Users/me/Vault/docs/a.html", "docs/a.html");
		const restore = setRequestUrlHandler(async () => ({ status: 404, text: "missing" }));
		try {
			await expect(loader("https://example.com/missing.css")).rejects.toThrow("HTTP 404");
		} finally {
			restore();
		}
	});

	it("app:// URL 映射到库内路径后走 vault adapter 的 read", async () => {
		const { app, reads } = makeApp({ read: async () => "css" });
		const loader = createResourceLoader(app, "app://local/Users/me/Vault/docs/a.html", "docs/a.html");
		await expect(loader("app://local/Users/me/Vault/assets/b.css")).resolves.toBe("css");
		expect(reads).toEqual(["assets/b.css"]);
	});

	it("file:// URL 映射到库内路径后走 vault adapter 的 read", async () => {
		const { app, reads } = makeApp({ read: async () => "css" });
		const loader = createResourceLoader(app, "app://local/Users/me/Vault/docs/a.html", "docs/a.html");
		await expect(loader("file:///Users/me/Vault/assets/b.css")).resolves.toBe("css");
		expect(reads).toEqual(["assets/b.css"]);
	});

	it("Windows 下 file:// URL 同样能映射回库内路径", async () => {
		const { app, reads } = makeApp({ read: async () => "css" });
		const loader = createResourceLoader(app, "app://local/C:/Users/me/Vault/docs/a.html", "docs/a.html");
		await expect(loader("file:///C:/Users/me/Vault/assets/b.css")).resolves.toBe("css");
		expect(reads).toEqual(["assets/b.css"]);
	});

	it("adapter 只有 readBinary 时按 UTF-8 解码", async () => {
		const bytes = new TextEncoder().encode("二进制内容");
		const { app, reads } = makeApp({
			readBinary: async () => bytes.buffer as ArrayBuffer,
		});
		const loader = createResourceLoader(app, "app://local/Users/me/Vault/docs/a.html", "docs/a.html");
		await expect(loader("app://local/Users/me/Vault/assets/b.css")).resolves.toBe("二进制内容");
		expect(reads).toEqual(["assets/b.css"]);
	});

	it("不支持的协议抛错", async () => {
		const { app } = makeApp({ read: async () => "x" });
		const loader = createResourceLoader(app, "app://local/Users/me/Vault/docs/a.html", "docs/a.html");
		await expect(loader("ftp://example.com/a.css")).rejects.toThrow("不支持的资源地址");
	});

	it("无法映射回库内路径时抛错", async () => {
		const { app } = makeApp({ read: async () => "x" });
		const loader = createResourceLoader(app, "app://local/Users/me/Vault/docs/a.html", "docs/a.html");
		await expect(loader("app://local/Users/me/Other/b.css")).rejects.toThrow("无法解析库内资源");
		await expect(loader("file:///Users/me/Other/b.css")).rejects.toThrow("无法解析本地资源");
	});
});
