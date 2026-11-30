import { App, TFile } from "obsidian";
import { decodeHtml } from "./encoding";

export interface ReadResult {
	text: string;
	encoding: string;
	size: number;
}

/**
 * 读一个 HTML 文件并解码。
 *
 * 用 readBinary 而不是 read：read 假定 UTF-8，GBK 文件会静默乱码。
 * 解码策略见 io/encoding.ts（ADR-0013）。
 */
export async function readHtmlFile(app: App, file: TFile): Promise<ReadResult> {
	const buffer = await app.vault.readBinary(file);
	const bytes = new Uint8Array(buffer);
	const { text, encoding } = decodeHtml(bytes);
	return { text, encoding, size: bytes.byteLength };
}
