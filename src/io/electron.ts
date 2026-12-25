/**
 * Electron 能力只在运行时探测（ADR-0014）。
 * 静态导入 electron 会让守卫脚本报错，也破坏非 Electron 宿主兼容。
 */

export interface ElectronRuntime {
	shell?: {
		openPath?: (path: string) => Promise<string> | string;
		openExternal?: (url: string) => Promise<void> | void;
	};
	clipboard?: { writeText?: (text: string) => void };
	remote?: { clipboard?: { writeText?: (text: string) => void } };
}

export function getElectron(): ElectronRuntime | null {
	const w = window as unknown as { require?: (id: string) => unknown };
	if (typeof w.require !== "function") return null;
	try {
		return w.require("electron") as ElectronRuntime;
	} catch {
		return null;
	}
}

/** 写入系统剪贴板。成功返回 true；没有桌面运行时或写入抛错返回 false。 */
export function writeClipboard(text: string): boolean {
	const electron = getElectron();
	if (!electron) return false;
	const direct = electron.clipboard?.writeText;
	const remote = electron.remote?.clipboard?.writeText;
	try {
		if (typeof direct === "function") {
			direct.call(electron.clipboard, text);
			return true;
		}
		if (typeof remote === "function") {
			remote.call(electron.remote?.clipboard, text);
			return true;
		}
	} catch {
		return false;
	}
	return false;
}

/** 本机绝对路径转 file:// URL（只做最小转义，不静态导入 node:url）。 */
export function toFileUrl(absolute: string): string {
	const normalized = absolute.replace(/\\/g, "/");
	const prefixed = normalized.startsWith("/") ? normalized : `/${normalized}`;
	return encodeURI(`file://${prefixed}`);
}
