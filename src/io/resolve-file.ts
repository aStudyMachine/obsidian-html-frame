import { App, TFile } from "obsidian";

export interface ResolvedEmbed {
	file: TFile;
	/** getResourcePath(file)，用作 <base href> 与样式表相对路径的基准。 */
	resourcePath: string;
}

/**
 * 把嵌入里写的路径解析成库内文件。
 *
 * 两条查法：先按笔记所在目录解析（相对路径是 Obsidian 的主流写法），
 * 再退回全库按路径查（支持从根写起的绝对路径）。
 * 不做「按文件名模糊匹配」—— 那会让 `![[a.html]]` 在多处同名时指向随机一个。
 */
export function resolveEmbedFile(app: App, rawPath: string, sourcePath: string): ResolvedEmbed | null {
	const path = rawPath.trim().replace(/^\.\//, "");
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
