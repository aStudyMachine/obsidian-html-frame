import { TFile } from "obsidian";
import { describe, expect, it } from "vitest";
import { resolveEmbedFile } from "../../src/io/resolve-file";

const TFileCtor = TFile as unknown as new (path: string) => TFile;

function makeApp(paths: string[]) {
	const files = paths.map((path) => new TFileCtor(path));
	return {
		vault: {
			getAbstractFileByPath: (path: string) => files.find((file) => file.path === path) ?? null,
			getFiles: () => files,
			getResourcePath: (file: TFile) => `app://vault/${file.path}`,
		},
	} as never;
}

describe("resolveEmbedFile", () => {
	it("优先按笔记所在目录解析相对路径，剥掉 # 锚点与 ? 查询串", () => {
		const app = makeApp(["notes/a.html", "assets/a.html", "assets/sub/b.html"]);
		expect(resolveEmbedFile(app, "a.html#top", "notes/n.md")?.file.path).toBe("notes/a.html");
		expect(resolveEmbedFile(app, "./sub/b.html?x=1", "assets/report.md")?.file.path).toBe("assets/sub/b.html");
	});

	it("相对目录找不到时退回库根路径，且规范化 ../ 与 ./", () => {
		const app = makeApp(["assets/a.html", "assets/sub/b.html"]);
		expect(resolveEmbedFile(app, "../assets/sub/../a.html#s", "notes/n.md")?.file.path).toBe("assets/a.html");
		expect(resolveEmbedFile(app, "assets/a.html?foo=1&bar=2", "notes/n.md")?.resourcePath).toBe("app://vault/assets/a.html");
	});

	it("裸文件名全库唯一命中时不区分大小写，多处同名返回 null", () => {
		const app = makeApp(["notes/a.html", "assets/a.html", "other/Root.html"]);
		expect(resolveEmbedFile(app, "ROOT.html#top", "notes/n.md")?.file.path).toBe("other/Root.html");
		expect(resolveEmbedFile(app, "a.html#top", "elsewhere/n.md")).toBeNull();
		// 笔记所在目录有同名文件时仍优先命中本目录，不算歧义
		expect(resolveEmbedFile(app, "a.html#top", "notes/n.md")?.file.path).toBe("notes/a.html");
	});

	it("纯锚点或纯查询串剥完后路径为空时返回 null", () => {
		const app = makeApp(["a.html"]);
		expect(resolveEmbedFile(app, "#top", "n.md")).toBeNull();
		expect(resolveEmbedFile(app, "?x=1", "n.md")).toBeNull();
	});
});
