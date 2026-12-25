import { App, requestUrl } from "obsidian";

/** 拉取文本资源（样式表等）。 */
export type FetchText = (url: string) => Promise<string>;

const HTTP_URL = /^https?:/i;
const FILE_URL = /^file:/i;

function stripQuery(url: string): string {
	const hash = url.indexOf("#");
	const clean = hash >= 0 ? url.slice(0, hash) : url;
	const query = clean.indexOf("?");
	return query >= 0 ? clean.slice(0, query) : clean;
}

function decodePath(pathname: string): string {
	return pathname
		.split("/")
		.map((segment) => {
			try {
				return decodeURIComponent(segment);
			} catch {
				return segment;
			}
		})
		.join("/");
}

/** 从 file:// URL 取出本机绝对路径（Windows 去掉前导斜杠）。 */
export function absolutePathFromFileUrl(url: string): string | null {
	try {
		const pathname = decodePath(new URL(stripQuery(url)).pathname);
		if (/^\/[a-zA-Z]:\//.test(pathname) || /^\/[a-zA-Z]:$/.test(pathname)) return pathname.slice(1);
		return pathname;
	} catch {
		return null;
	}
}

/**
 * 把资源 URL 映射回库内路径。
 *
 * getResourcePath 的形态是 `app://<host>/<绝对路径去 file:/// 前缀>?mtime`。
 * 以当前 HTML 自己的 resourcePath 为基准算出库根绝对前缀，再从目标 URL 的
 * pathname 里剥掉前缀得到库内相对路径，全程不枚举库文件。
 */
export function vaultPathFromResourceUrl(
	url: string,
	resourcePath: string,
	filePath: string,
): string | null {
	const normalizedFile = filePath.replace(/^\/+/, "");
	if (!normalizedFile) return null;
	let basePathname: string;
	let targetPathname: string;
	try {
		basePathname = decodePath(new URL(stripQuery(resourcePath), "app://local/").pathname);
		targetPathname = decodePath(new URL(stripQuery(url), "app://local/").pathname);
	} catch {
		return null;
	}
	const suffix = `/${normalizedFile}`;
	if (!basePathname.endsWith(suffix)) return null;
	const root = basePathname.slice(0, basePathname.length - suffix.length + 1);
	if (!targetPathname.startsWith(root)) return null;
	const relative = targetPathname.slice(root.length).replace(/^\/+/, "");
	return relative || null;
}

function filePathFromFileUrl(url: string, resourcePath: string, filePath: string): string | null {
	const absolute = absolutePathFromFileUrl(url);
	if (!absolute) return null;
	const basePathname = decodePath(new URL(stripQuery(resourcePath), "app://local/").pathname);
	const normalizedFile = filePath.replace(/^\/+/, "");
	const suffix = `/${normalizedFile}`;
	if (!basePathname.endsWith(suffix)) return null;
	const root = basePathname.slice(0, basePathname.length - suffix.length + 1);
	const target = absolute.startsWith("/") ? absolute : `/${absolute}`;
	if (!target.startsWith(root)) return null;
	return target.slice(root.length).replace(/^\/+/, "") || null;
}

async function readVaultText(app: App, path: string): Promise<string> {
	const adapter = app.vault.adapter as unknown as {
		read?: (path: string) => Promise<string>;
		readBinary?: (path: string) => Promise<ArrayBuffer>;
	};
	if (typeof adapter.read === "function") return adapter.read(path);
	if (typeof adapter.readBinary === "function") {
		const bytes = new Uint8Array(await adapter.readBinary(path));
		return new TextDecoder("utf-8").decode(bytes);
	}
	throw new Error(`无法读取库内资源：${path}`);
}

/**
 * 创建资源加载器。
 *
 * - http(s)：走宿主 `requestUrl`（绕开 CORS，也符合社区审核要求）。
 * - app:// 与 file://：映射回库内路径后走 vault.adapter，不枚举文件、不用全局 fetch。
 */
export function createResourceLoader(app: App, resourcePath: string, filePath: string): FetchText {
	return async (url: string): Promise<string> => {
		if (HTTP_URL.test(url)) {
			const response = await requestUrl({ url, method: "GET" });
			if (response.status >= 400) throw new Error(`HTTP ${response.status}`);
			return response.text;
		}
		if (url.startsWith("app:")) {
			const path = vaultPathFromResourceUrl(url, resourcePath, filePath);
			if (!path) throw new Error(`无法解析库内资源：${url}`);
			return readVaultText(app, path);
		}
		if (FILE_URL.test(url)) {
			const path = filePathFromFileUrl(url, resourcePath, filePath);
			if (!path) throw new Error(`无法解析本地资源：${url}`);
			return readVaultText(app, path);
		}
		throw new Error(`不支持的资源地址：${url}`);
	};
}
