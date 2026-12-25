import { App, TFile } from "obsidian";

export interface ResolvedEmbed {
	file: TFile;
	/** getResourcePath(file)，用作相对 URL 与样式表相对路径的基准。 */
	resourcePath: string;
}

/**
 * 把嵌入里写的路径解析成库内文件。
 *
 * 先剥掉 `#锚点` / `?查询` 子路径，再按三条顺序查：
 * 1. 按笔记所在目录拼相对路径（相对路径是 Obsidian 的主流写法）；
 * 2. 退回库根按路径查（支持从根写起的路径）；
 * 3. 不含 `/` 的裸文件名在全库按文件名不区分大小写找唯一命中，
 *    多处同名时返回 null，避免指向随机一个。
 */
export function resolveEmbedFile(app: App, rawPath: string, sourcePath: string): ResolvedEmbed | null {
	const path = rawPath.trim().replace(/[?#].*$/, "").replace(/^\.\//, "");
	if (!path) return null;

	const sourceDir = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : "";

	const candidates: string[] = [];
	if (sourceDir) candidates.push(normalize(`${sourceDir}/${path}`));
	candidates.push(normalize(path));

	for (const candidate of candidates) {
		const file = app.vault.getAbstractFileByPath(candidate);
		if (file instanceof TFile) {
			return { file, resourcePath: app.vault.getResourcePath(file) };
		}
	}

	// 链接里可能写成 wiki 的短路径（`![[report.html]]`），按文件名在全库找唯一命中
	if (!path.includes("/")) {
		const matches = app.vault
			.getFiles()
			.filter((f) => f.name.toLowerCase() === path.toLowerCase());
		if (matches.length === 1) {
			return { file: matches[0], resourcePath: app.vault.getResourcePath(matches[0]) };
		}
	}

	return null;
}

/** 折叠 `.` 与 `..`，并去掉开头多余的 `/`。 */
export function normalize(path: string): string {
	const parts: string[] = [];
	for (const segment of path.split("/")) {
		if (!segment || segment === ".") continue;
		if (segment === "..") {
			parts.pop();
			continue;
		}
		parts.push(segment);
	}
	return parts.join("/");
}
