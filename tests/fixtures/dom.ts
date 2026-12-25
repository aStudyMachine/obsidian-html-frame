/**
 * Obsidian 注入到全局的 DOM helper 与 HTMLElement 扩展方法（jsdom 里没有）。
 *
 * 真实 Obsidian 给 document/HTMLElement 挂了 createDiv / createEl / empty 等，
 * 插件源码直接在用。单测里装上最小实现，够断言 DOM 结构即可。
 */
type Opts = string | { cls?: string; text?: string; attr?: Record<string, string> };

const apply = <T extends HTMLElement>(el: T, options?: Opts): T => {
	if (typeof options === "string") el.className = options;
	else if (options) {
		if (options.cls) el.className = options.cls;
		if (options.text !== undefined) el.textContent = options.text;
		if (options.attr) for (const [key, value] of Object.entries(options.attr)) el.setAttribute(key, value);
	}
	return el;
};

export function installDomHelpers(): void {
	const globals = globalThis as Record<string, unknown>;
	// Obsidian 全局提供 activeDocument / activeWindow；jsdom 测试里用当前文档兜底。
	globals.activeDocument = document;
	globals.activeWindow = window;
	globals.createDiv = (options?: Opts) => apply(document.createElement("div"), options);
	globals.createSpan = (options?: Opts) => apply(document.createElement("span"), options);

	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	proto.createDiv = function (this: HTMLElement, options?: Opts) {
		const el = apply(document.createElement("div"), options);
		this.appendChild(el);
		return el;
	};
	proto.createSpan = function (this: HTMLElement, options?: Opts) {
		const el = apply(document.createElement("span"), options);
		this.appendChild(el);
		return el;
	};
	proto.createEl = function (this: HTMLElement, tag: string, options?: Opts, callback?: (el: HTMLElement) => void) {
		const el = apply(document.createElement(tag), options);
		this.appendChild(el);
		callback?.(el);
		return el;
	};
	proto.empty = function (this: HTMLElement) {
		while (this.firstChild) this.firstChild.remove();
	};
	proto.addClass = function (this: HTMLElement, ...cls: string[]) {
		this.classList.add(...cls);
	};
	proto.removeClass = function (this: HTMLElement, ...cls: string[]) {
		this.classList.remove(...cls);
	};
	proto.toggleClass = function (this: HTMLElement, cls: string, on: boolean) {
		this.classList.toggle(cls, on);
	};
}
