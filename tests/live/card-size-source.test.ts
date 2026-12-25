// @vitest-environment jsdom
import { TFile, type App, type Editor } from "obsidian";
import { describe, expect, it } from "vitest";
import { liveSizeSaver, readingSizeLocators } from "../../src/live/card-size-source";
import { parseEmbedRef, type SizeIntent } from "../../src/parse/embed-ref";

const TFileCtor = TFile as unknown as new (path: string) => TFile;

function posToOffset(text: string, pos: { line: number; ch: number }): number {
	const lines = text.split("\n");
	let offset = 0;
	for (let i = 0; i < pos.line; i++) offset += lines[i].length + 1;
	return offset + pos.ch;
}

function makeEditor(initial: string): Editor {
	let value = initial;
	return {
		getValue: () => value,
		offsetToPos(offset: number) {
			const lines = value.slice(0, offset).split("\n");
			return { line: lines.length - 1, ch: lines[lines.length - 1].length };
		},
		replaceRange(replacement: string, from: { line: number; ch: number }, to: { line: number; ch: number }) {
			const start = posToOffset(value, from);
			const end = posToOffset(value, to);
			value = value.slice(0, start) + replacement + value.slice(end);
		},
	} as unknown as Editor;
}

function refFor(src: string, alt: string) {
	const el = document.createElement("div");
	el.setAttribute("src", src);
	el.setAttribute("alt", alt);
	const ref = parseEmbedRef(el);
	if (!ref) throw new Error("parseEmbedRef failed");
	return ref;
}

describe("带 # / ? 子路径嵌入的尺寸写回", () => {
	it("liveSizeSaver 按完整引用路径定位并保留 # 锚点", async () => {
		const editor = makeEditor("![[a.html#top|100]]\n");
		const ref = refFor("a.html#top", "100");
		expect(ref.path).toBe("a.html");
		const save = liveSizeSaver(editor, 0, ref, () => true);
		expect(save).not.toBeNull();
		expect(await save!({ width: "300px" })).toBe(true);
		expect(editor.getValue()).toBe("![[a.html#top|width: 300px]]\n");
	});

	it("liveSizeSaver 对 ? 查询串嵌入同样保留原引用", async () => {
		const editor = makeEditor("前文 ![[assets/a.html?v=2|100x200]] 后文");
		const ref = refFor("assets/a.html?v=2", "100x200");
		const from = editor.getValue().indexOf("![[");
		const save = liveSizeSaver(editor, from, ref, () => true);
		expect(save).not.toBeNull();
		expect(await save!({ width: "100px", height: "480px" })).toBe(true);
		expect(editor.getValue()).toBe("前文 ![[assets/a.html?v=2|width: 100px; height: 480px]] 后文");
	});

	it("liveSizeSaver 引用路径不一致时不误改其它嵌入", () => {
		const editor = makeEditor("![[b.html#top|100]]");
		const ref = refFor("a.html#top", "100");
		expect(liveSizeSaver(editor, 0, ref, () => true)).toBeNull();
	});

	it("readingSizeLocators 对带锚点嵌入写回保留锚点", async () => {
		const source = "![[a.html#top|100]]";
		let diskText = source;
		const file = new TFileCtor("notes/n.md");
		const app = {
			vault: {
				getFileByPath: (path: string) => (path === file.path ? file : null),
				process: async (_target: TFile, fn: (text: string) => string) => {
					diskText = fn(diskText);
				},
			},
			metadataCache: {
				getFileCache: () => ({
					embeds: [{
						link: "a.html#top",
						original: source,
						position: { start: { line: 0, col: 0 }, end: { line: 0, col: source.length } },
					}],
				}),
			},
			workspace: { getLeavesOfType: () => [] },
		} as unknown as App;

		const ref = refFor("a.html#top", "100");
		const [locate] = readingSizeLocators(
			app,
			file.path,
			() => ({ text: source, lineStart: 0, lineEnd: 0 }),
			[{ ref, inTable: false }],
		);
		const save = locate();
		expect(save).not.toBeNull();
		expect(await (save as (size: SizeIntent) => Promise<boolean>)({ width: "500px" })).toBe(true);
		expect(diskText).toBe("![[a.html#top|width: 500px]]");
	});
});
