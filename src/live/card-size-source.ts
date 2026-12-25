import { MarkdownView, type App, type Editor, type MarkdownSectionInformation, type TFile } from "obsidian";
import { isHtmlPath, parseSizeToken, readWikiEmbed, writeWikiEmbed, type EmbedRef, type SizeIntent } from "../parse/embed-ref";

export type SaveCardSize = (size: SizeIntent) => Promise<boolean>;
export type LocateCardSize = () => SaveCardSize | null;

interface EmbedLocation {
	text: string;
	from: number;
	embed: NonNullable<ReturnType<typeof readWikiEmbed>>;
}

const normalizeLines = (text: string): string => text.replace(/\r\n/g, "\n");

function locate(text: string, from: number, ref: EmbedRef): EmbedLocation | null {
	if (!Number.isInteger(from) || from < 0 || from >= text.length) return null;
	const embed = readWikiEmbed(text.slice(from));
	if (!embed || embed.path.trim() !== ref.rawPath) return null;
	const size = parseSizeToken(embed.token);
	if (size.width !== ref.size.width || size.height !== ref.size.height) return null;
	return { text, from, embed };
}

function editEditor(editor: Editor, location: EmbedLocation, replacement: string): boolean {
	if (editor.getValue() !== location.text) return false;
	editor.replaceRange(
		replacement,
		editor.offsetToPos(location.from),
		editor.offsetToPos(location.from + location.embed.original.length),
	);
	return true;
}

/** 阅读视图按渲染段落的范围与顺序绑定源码。所有嵌入都吻合才开放写回。 */
export function readingSizeLocators(
	app: App,
	sourcePath: string,
	getSection: () => MarkdownSectionInformation | null,
	targets: readonly { ref: EmbedRef; inTable: boolean }[],
): LocateCardSize[] {
	return targets.map(({ inTable }, index) => () => {
		const section = getSection();
		if (!section) return null;
		const file = app.vault.getFileByPath(sourcePath);
		if (!file || file.extension !== "md") return null;
		const indexed = app.metadataCache.getFileCache(file)?.embeds?.filter(({ link, position }) =>
			isHtmlPath(link) && position.start.line >= section.lineStart && position.end.line <= section.lineEnd,
		);
		if (indexed?.length !== targets.length) return null;

		const text = normalizeLines(section.text);
		const lineOffsets = [0];
		for (const { index } of text.matchAll(/\n/g)) lineOffsets.push(index + 1);
		const locations = indexed.map(({ original, position }, order) => {
			const { line, col } = position.start;
			const location = locate(text, lineOffsets[line] + col, targets[order].ref);
			return location?.embed.original === original ? location : null;
		});
		if (locations.some((location) => !location)) return null;
		const location = locations[index];
		return location && ((size) => saveReadingSize(app, file, location, size, inTable));
	});
}

async function saveReadingSize(app: App, file: TFile, location: EmbedLocation, size: SizeIntent, inTable: boolean): Promise<boolean> {
	if (app.vault.getFileByPath(file.path) !== file) return false;
	const replacement = writeWikiEmbed(location.embed, size, inTable);
	if (replacement === location.embed.original) return true;

	// 同一文件也可能在另一个标签的编辑器内打开，优先走编辑器事务。
	const editors = app.workspace.getLeavesOfType("markdown").flatMap(({ view }) =>
		view instanceof MarkdownView && view.file === file && view.getMode() === "source" ? [view.editor] : [],
	);
	if (editors.some((editor) => editor.getValue() !== location.text)) return false;
	if (editors.length) return editEditor(editors[0], location, replacement);

	let matched = false;
	await app.vault.process(file, (text) => {
		if (normalizeLines(text) !== location.text) return text;
		matched = true;
		// 渲染文本可能已把 CRLF 归一化，换回磁盘偏移但保留原有换行。
		let from = location.from;
		for (const { index = 0 } of text.matchAll(/\r\n/g)) {
			if (index >= from) break;
			from++;
		}
		return text.slice(0, from) + replacement + text.slice(from + location.embed.original.length);
	});
	return matched;
}

/** 实时预览以 widget 的实时位置和当前编辑器内容为准，保留撤销记录。 */
export function liveSizeSaver(
	editor: Editor,
	from: number,
	ref: EmbedRef,
	isCurrent: () => boolean,
): SaveCardSize | null {
	const location = locate(editor.getValue(), from, ref);
	if (!location) return null;
	return async (size) => {
		if (!isCurrent()) return false;
		const replacement = writeWikiEmbed(location.embed, size);
		return replacement === location.embed.original || editEditor(editor, location, replacement);
	};
}
