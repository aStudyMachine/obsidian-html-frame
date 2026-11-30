/**
 * 编码嗅探。
 *
 * 中文 Vault 里 GBK 文件很常见，用 UTF-8 硬解会静默乱码。
 * 顺序：BOM → UTF-8 严格解码 → HTML 里声明的 charset → gbk → UTF-8 宽松。
 */

export interface DecodedHtml {
	text: string;
	encoding: string;
}

function tryDecode(bytes: Uint8Array, encoding: string, fatal: boolean): string | null {
	try {
		return new TextDecoder(encoding, { fatal }).decode(bytes);
	} catch {
		return null;
	}
}

function bomEncoding(bytes: Uint8Array): string | null {
	if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
	if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
	if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
	return null;
}

/** 从前 1024 字节里找 <meta charset> 或 <meta http-equiv Content-Type>。按 ascii 粗暴扫即可，声明部分一定是 ascii。 */
export function sniffDeclaredCharset(bytes: Uint8Array): string | null {
	const limit = Math.min(bytes.length, 1024);
	let head = "";
	for (let i = 0; i < limit; i += 1) head += String.fromCharCode(bytes[i]);

	const direct = head.match(/<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9_-]+)/i);
	if (direct) return direct[1].toLowerCase();

	const equiv = head.match(/content\s*=\s*["'][^"']*charset\s*=\s*([a-zA-Z0-9_-]+)/i);
	if (equiv) return equiv[1].toLowerCase();

	return null;
}

/**
 * 判断字节流该用什么编码解码。
 *
 * 顺序：BOM → 文档自己声明的 charset → UTF-8 严格解码 → gbk。
 * 声明优先于猜测：一个真 GBK 文件里若恰好没有非 ASCII 字节，UTF-8 也能解，
 * 此时按声明解才符合原意；声明本身解不通（写错 charset 的常见情况）再退回猜测。
 */
export function detectEncoding(bytes: Uint8Array): string {
	const bom = bomEncoding(bytes);
	if (bom) return bom;

	const declared = sniffDeclaredCharset(bytes);
	if (declared) {
		const aliased = declared === "gb2312" ? "gbk" : declared;
		if (tryDecode(bytes, aliased, false) !== null) return aliased;
	}

	// BOM 与有效声明都已排除，UTF-8 严格解码成功即认定 UTF-8
	if (tryDecode(bytes, "utf-8", true) !== null) return "utf-8";

	return "gbk";
}

export function decodeHtml(bytes: Uint8Array): DecodedHtml {
	if (bytes.length === 0) return { text: "", encoding: "utf-8" };

	// BOM 处理：TextDecoder 会自动剥掉 BOM，这里只需选对编码
	const encoding = detectEncoding(bytes);
	const strict = tryDecode(bytes, encoding, true);
	if (strict !== null) return { text: strict, encoding };

	const loose = tryDecode(bytes, encoding, false);
	if (loose !== null) return { text: loose, encoding };

	const utf8 = tryDecode(bytes, "utf-8", false);
	return { text: utf8 ?? "", encoding: "utf-8" };
}
