import { t } from "../i18n";
import type { HtmlFrameSettings } from "../settings";

// 脚本 iframe 使用独立的源。不能与 allow-same-origin 或逃逸沙箱的弹窗权限组合。
export const SCRIPT_FRAME_SANDBOX = "allow-scripts allow-popups";

export interface ScriptRevision {
	path: string;
	digest: string;
}

export interface RenderedDocument {
	html: string;
	script: ScriptRevision | null;
}

const JAVASCRIPT_TYPES = /^(?:(?:application|text)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/;

export function isJavaScriptUrl(value: string): boolean {
	// 浏览器解析 URL 时会去掉开头的 C0 控制字符与空格，这里用字符码判断，避免控制字符正则。
	const cleaned = value.replace(/[\t\r\n]/g, "");
	let start = 0;
	while (start < cleaned.length && cleaned.charCodeAt(start) <= 0x20) start += 1;
	return /^javascript:/i.test(cleaned.slice(start));
}

export function hasExecutableScript(doc: Document): boolean {
	for (const element of doc.querySelectorAll("*")) {
		if (element.closest("noscript, template")) continue;
		if (element.localName === "script") {
			const type = element.getAttribute("type")?.trim().toLowerCase() ?? "";
			const isModule = type === "module";
			const classic = !type || JAVASCRIPT_TYPES.test(type);
			if (!isModule && (!classic || element.hasAttribute("nomodule"))) continue;
			const source = element.getAttribute("src") ?? element.getAttribute("href")
				?? element.getAttribute("xlink:href");
			if (source === null ? element.textContent?.trim() : source.trim()) return true;
			continue;
		}
		for (const { name, value } of element.attributes) {
			if (name.startsWith("on") && name in element && value.trim()) return true;
			if (name === "href" && element.matches("a, area") && isJavaScriptUrl(value)) return true;
		}
	}
	return false;
}

export async function identifyScriptRevision(path: string, html: string): Promise<ScriptRevision> {
	const bytes = new TextEncoder().encode(html);
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	const digest = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
	return { path, digest };
}

export function isScriptApproved(settings: HtmlFrameSettings, script: ScriptRevision | null): boolean {
	return Boolean(script?.digest && settings.allowHtmlScripts && settings.approvedScriptFiles[script.path] === script.digest);
}

export function showScriptPrompt(
	container: HTMLElement,
	script: ScriptRevision,
	enable: (script: ScriptRevision) => void,
): HTMLElement {
	const prompt = container.createDiv({ cls: "html-frame-script-prompt" });
	prompt.createSpan({ text: t("scripts.prompt") });
	const button = prompt.createEl("button", { text: t("scripts.enableFile"), attr: { type: "button" } });
	button.addEventListener("click", () => enable(script));
	return prompt;
}
