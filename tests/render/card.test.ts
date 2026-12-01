// @vitest-environment jsdom
/**
 * 卡片（接缝 A `renderEmbed`）的单测。
 *
 * 覆盖验收表里原先标着「单测（renderEmbed）」却没人跑的那几条：
 * 文件缺失降级、读取失败降级、sandbox 属性、降级后恢复、设置变更生效、
 * 以及卡片外框的双击与工具条入口。
 *
 * io 通过 CardDeps.io 注入，不碰真实 vault；iframe 的 contentDocument 用
 * Object.defineProperty 替身（jsdom 不加载 srcdoc，也不跑 ResizeObserver 布局）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Menu, Platform, TFile } from "obsidian";
// notices 是替身模块独有的记录数组；vitest 的 alias 让 "obsidian" 指向同一个文件，实例共享。
import { notices } from "../fixtures/obsidian";
import { renderEmbed, type CardDeps, type HtmlFrameCard } from "../../src/render/card";
import { DEFAULT_SETTINGS, type HtmlFrameSettings } from "../../src/settings";
import { setLanguage, t } from "../../src/i18n";

// tsc 走 node_modules/obsidian 的声明（TFile 构造无参），运行时走 tests/fixtures 的替身（带 path 参数）。
const TFileCtor = TFile as unknown as new (path: string) => TFile;

function htmlFile(path: string): TFile {
	return new TFileCtor(path);
}

/** Obsidian 注入到全局的 DOM helper 与 HTMLElement 扩展方法（jsdom 里没有）。 */
function installDomHelpers(): void {
	type Opts = string | { cls?: string; text?: string };
	const apply = (el: HTMLElement, options?: Opts) => {
		if (typeof options === "string") el.className = options;
		else if (options) {
			if (options.cls) el.className = options.cls;
			if (options.text !== undefined) el.textContent = options.text;
		}
		return el;
	};

	(globalThis as Record<string, unknown>).createDiv = (options?: Opts) =>
		apply(document.createElement("div"), options);
	(globalThis as Record<string, unknown>).createSpan = (options?: Opts) =>
		apply(document.createElement("span"), options);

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
	proto.createEl = function (this: HTMLElement, tag: string, options?: Opts) {
		const el = apply(document.createElement(tag), options);
		this.appendChild(el);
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

const HTML_TEXT = `<html><body><h1>Hello</h1></body></html>`;

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => { resolve = done; });
	return { promise, resolve };
}

/** jsdom 会自动触发空白 iframe 的 load；这些用例手动触发 srcdoc 的完成事件。 */
function holdPendingFrameLoad(container: HTMLElement): void {
	container.addEventListener("load", (event) => {
		if (event.isTrusted && (event.target as Element).matches(".html-frame-iframe-pending")) {
			event.stopImmediatePropagation();
		}
	}, true);
}

interface Harness {
	card: HtmlFrameCard;
	container: HTMLElement;
	deps: CardDeps;
}

interface Overrides {
	settings?: Partial<HtmlFrameSettings>;
	resolve?: NonNullable<CardDeps["io"]>["resolveFile"];
	readFile?: NonNullable<CardDeps["io"]>["readFile"];
	size?: CardDeps["size"];
	onExpand?: CardDeps["onExpand"];
	canEditSource?: boolean;
	/** 引用里写的路径。默认带目录，模拟 `![[assets/a.html]]`。 */
	path?: string;
}

function makeCard(overrides: Overrides = {}): Harness {
	const settings: HtmlFrameSettings = {
		...DEFAULT_SETTINGS,
		lazyMount: false,
		...overrides.settings,
	};

	// srcdoc 在 jsdom 里不会生成文档；给 iframe 挂一个可控的 contentDocument 替身。
	const mounted = document.implementation.createHTMLDocument("frame");
	mounted.body.innerHTML = "<h1>Hello</h1>";
	Object.defineProperty(HTMLIFrameElement.prototype, "contentDocument", {
		configurable: true,
		get() {
			return mounted;
		},
	});
	// contentWindow 交给 jsdom 自己实现：覆盖它会破坏 jsdom 的 window.close teardown。
	window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
		cb(0);
		return 0;
	}) as typeof window.requestAnimationFrame;

	const deps: CardDeps = {
		// absolutePath 依赖 vault.adapter.getBasePath；真实 App 一定有，这里给个桩。
		app: { vault: { adapter: { getBasePath: () => "/vault" } } } as unknown as CardDeps["app"],
		settings,
		path: overrides.path ?? "assets/a.html",
		sourcePath: "notes/n.md",
		size: overrides.size ?? {},
		canEditSource: overrides.canEditSource ?? true,
		debug: () => undefined,
		onExpand: overrides.onExpand ?? (() => undefined),
		io: {
			resolveFile:
				overrides.resolve ??
				(() => ({ file: htmlFile("assets/a.html"), resourcePath: "app://x/assets/a.html" })),
			readFile:
				overrides.readFile ??
				(async () => ({ text: HTML_TEXT, encoding: "utf-8", size: HTML_TEXT.length })),
			fetchText: async () => "",
		},
	};

	const card = renderEmbed({
		app: deps.app,
		settings,
		path: deps.path,
		sourcePath: deps.sourcePath,
		size: deps.size,
		canEditSource: deps.canEditSource,
		debug: deps.debug,
		onExpand: deps.onExpand,
		io: deps.io,
	});

	const container = document.createElement("div");
	container.appendChild(card.el);
	document.body.appendChild(container);

	return { card, container, deps };
}

/** 等 load() 里的所有 await 走完。 */
async function flush(card: HtmlFrameCard): Promise<void> {
	for (let i = 0; i < 40; i += 1) {
		if (card.state !== "loading") return;
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

beforeEach(() => {
	installDomHelpers();
	setLanguage("zh");
	notices.length = 0;
	document.body.innerHTML = "";
	vi.restoreAllMocks();
});

afterEach(() => {
	Platform.isDesktop = true;
	Platform.isMobile = false;
	Platform.isDesktopApp = true;
	Platform.isMobileApp = false;
});

/** 把平台切成移动端（Capacitor app）。 */
function useMobile(): void {
	Platform.isDesktop = false;
	Platform.isMobile = true;
	Platform.isDesktopApp = false;
	Platform.isMobileApp = true;
}

describe("renderEmbed：正常渲染", () => {
	it("文件存在时产出卡片，状态 ready，iframe 带 sandbox", async () => {
		const { card, container } = makeCard();
		await flush(card);

		const frame = container.querySelector("iframe");
		expect(card.state).toBe("ready");
		expect(frame).not.toBeNull();
		expect(frame?.getAttribute("sandbox")).toBe(
			"allow-same-origin allow-popups allow-popups-to-escape-sandbox",
		);
		expect(frame?.getAttribute("srcdoc")).toContain("Hello");
	});

	it("脚本开关打开时 sandbox 多出 allow-scripts，且只多这一项", async () => {
		const off = makeCard({ settings: { allowScripts: false } });
		await flush(off.card);
		const on = makeCard({ settings: { allowScripts: true } });
		await flush(on.card);

		const offAttr = off.container.querySelector("iframe")?.getAttribute("sandbox") ?? "";
		const onAttr = on.container.querySelector("iframe")?.getAttribute("sandbox") ?? "";
		const offSet = new Set(offAttr.split(" ").filter(Boolean));
		const onSet = new Set(onAttr.split(" ").filter(Boolean));

		expect(onSet.has("allow-scripts")).toBe(true);
		expect([...onSet].filter((item) => !offSet.has(item))).toEqual(["allow-scripts"]);
		expect([...offSet].filter((item) => !onSet.has(item))).toEqual([]);
	});

	it("卡片带上路径属性，工具条显示文件名", async () => {
		const { card, container } = makeCard();
		await flush(card);
		expect(card.el.getAttribute("data-html-frame-path")).toBe("assets/a.html");
		expect(container.querySelector(".html-frame-filename")?.textContent).toBe("assets/a.html");
	});

	it("点工具条文件名触发展开查看", async () => {
		const onExpand = vi.fn();
		const { card, container } = makeCard({ onExpand });
		await flush(card);

		const name = container.querySelector<HTMLElement>(".html-frame-filename");
		expect(name).not.toBeNull();
		name?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

		expect(onExpand).toHaveBeenCalledTimes(1);
		expect(onExpand.mock.calls[0]?.[0]).toBe(card);
	});

	it("文件名上按 Enter / 空格也触发展开", async () => {
		const onExpand = vi.fn();
		const { card, container } = makeCard({ onExpand });
		await flush(card);

		const name = container.querySelector<HTMLElement>(".html-frame-filename");
		name?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		name?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
		name?.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));

		expect(onExpand).toHaveBeenCalledTimes(2);
		expect(onExpand.mock.calls[0]?.[0]).toBe(card);
	});

	it("点刷新按钮后保留旧内容，直到新 iframe 加载并测高", async () => {
		const initial = { text: HTML_TEXT, encoding: "utf-8", size: HTML_TEXT.length };
		const readFile = vi.fn(async () => initial);
		const { card, container } = makeCard({ readFile });
		await flush(card);
		holdPendingFrameLoad(container);
		expect(readFile).toHaveBeenCalledTimes(1);
		const first = container.querySelector("iframe")!;
		first.style.height = "400px";

		const next = deferred<typeof initial>();
		readFile.mockReturnValueOnce(next.promise);
		container.querySelector<HTMLButtonElement>('button[aria-label="刷新"]')!.click();
		expect(readFile).toHaveBeenCalledTimes(2);
		expect(first.isConnected).toBe(true);
		expect(card.state).toBe("ready");
		expect(container.querySelector(".html-frame-loading")).toBeNull();
		next.resolve({ ...initial, text: "<h1>Reloaded</h1>" });

		const second = await vi.waitFor(() => {
			const pending = container.querySelector<HTMLIFrameElement>(".html-frame-iframe-pending");
			expect(pending).not.toBeNull();
			return pending!;
		}, { interval: 0 });
		expect(first.style.height).toBe("400px");
		expect(card.documentHtml).toContain("Hello");
		expect(second.inert).toBe(true);
		const root = second.contentDocument!.documentElement;
		Object.defineProperty(root, "scrollHeight", { value: 320 });
		second.dispatchEvent(new Event("load"));

		expect(first.isConnected).toBe(false);
		expect(first.getAttribute("srcdoc")).toBe("");
		expect(container.querySelectorAll("iframe")).toHaveLength(1);
		expect(second.classList.contains("html-frame-iframe-pending")).toBe(false);
		expect(second.style.height).toBe("320px");
		expect(card.documentHtml).toContain("Reloaded");
	});

	it("更晚完成的过期读取和过期 iframe 的 load 都不能替换新内容", async () => {
		const initial = { text: HTML_TEXT, encoding: "utf-8", size: HTML_TEXT.length };
		const readFile = vi.fn(async () => initial);
		const { card, container } = makeCard({ readFile });
		await flush(card);
		holdPendingFrameLoad(container);

		const staleRead = deferred<typeof initial>();
		readFile.mockReturnValueOnce(staleRead.promise);
		const staleRefresh = card.refresh();
		await card.refresh();
		const staleFrame = container.querySelector<HTMLIFrameElement>(".html-frame-iframe-pending")!;

		readFile.mockResolvedValueOnce({ ...initial, text: "<h1>Newest</h1>" });
		await card.refresh();
		expect(staleFrame.isConnected).toBe(false);
		staleFrame.dispatchEvent(new Event("load"));
		staleRead.resolve({ ...initial, text: "<h1>Stale</h1>" });
		await staleRefresh;

		const pending = container.querySelector<HTMLIFrameElement>(".html-frame-iframe-pending")!;
		expect(pending.getAttribute("srcdoc")).toContain("Newest");
		pending.dispatchEvent(new Event("load"));
		expect(container.querySelectorAll("iframe")).toHaveLength(1);
		expect(card.documentHtml).toContain("Newest");
	});

	it("关闭脚本时立即卸载已显示和待切换的 iframe", async () => {
		const { card, container, deps } = makeCard({ settings: { allowScripts: true } });
		await flush(card);
		const first = container.querySelector("iframe")!;
		await card.refresh();
		const pending = container.querySelector<HTMLIFrameElement>(".html-frame-iframe-pending")!;

		deps.settings.allowScripts = false;
		const refresh = card.refresh();
		expect(first.isConnected).toBe(false);
		expect(pending.isConnected).toBe(false);
		expect(container.querySelector("iframe")).toBeNull();
		expect(card.documentHtml).toBe("");
		await refresh;
		expect(container.querySelector("iframe")?.getAttribute("sandbox")).not.toContain("allow-scripts");
	});

	it("点编辑源码用当前 leaf 以源码模式打开该 html", async () => {
		const openFile = vi.fn(async () => undefined);
		const getLeaf = vi.fn(() => ({ openFile }));
		const { card, container, deps } = makeCard();
		(deps.app as unknown as { workspace: unknown }).workspace = { getLeaf };
		await flush(card);

		const pencil = [...container.querySelectorAll<HTMLElement>(".html-frame-actions button")].find(
			(button) => button.getAttribute("aria-label") === "编辑源码",
		);
		expect(pencil).toBeDefined();
		pencil?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

		expect(getLeaf).toHaveBeenCalledWith(false);
		expect(openFile).toHaveBeenCalledTimes(1);
		expect(openFile).toHaveBeenCalledWith(
			expect.objectContaining({ path: "assets/a.html" }),
			{ state: { mode: "source", source: true } },
		);
	});

	it("扩展名注册失败时不显示编辑源码按钮", async () => {
		const { card, container } = makeCard({ canEditSource: false });
		await flush(card);
		const labels = [...container.querySelectorAll<HTMLElement>(".html-frame-actions button")].map(
			(button) => button.getAttribute("aria-label"),
		);
		expect(labels).not.toContain("编辑源码");
		expect(labels).toContain("刷新");
		expect(card.path).toBe("assets/a.html");
	});
});

describe("renderEmbed：降级", () => {
	it("文件不存在 → 降级卡片，含路径与重试按钮", async () => {
		const { card, container } = makeCard({ resolve: () => null });
		await flush(card);

		expect(card.state).toBe("degraded");
		expect(card.el.getAttribute("data-html-frame-state")).toBe("degraded");
		const text = container.querySelector(".html-frame-degraded-message")?.textContent ?? "";
		expect(text).toContain("assets/a.html");
		// 解析不到文件时「定位文件」「外部打开」都不出现，只留重试
		const buttons = [...container.querySelectorAll(".html-frame-degraded-actions button")];
		expect(buttons.map((button) => button.textContent)).toEqual(["重试"]);
		expect(container.querySelector("iframe")).toBeNull();
	});

	it("解析成功但文件已被删（read 抛错）→ 降级，走的是读取失败文案", async () => {
		const { card, container } = makeCard({
			readFile: async () => {
				throw new Error("ENOENT");
			},
		});
		await flush(card);

		expect(card.state).toBe("degraded");
		const text = container.querySelector(".html-frame-degraded-message")?.textContent ?? "";
		expect(text).toContain("读取失败");
		// 文件本身还在 → 定位与外部打开都在
		const buttons = [...container.querySelectorAll(".html-frame-degraded-actions button")];
		expect(buttons.length).toBeGreaterThanOrEqual(3);
	});

	it("超过 maxFileSize 时降级并提示体积", async () => {
		const { card, container } = makeCard({
			settings: { maxFileSize: 10 },
			readFile: async () => ({ text: HTML_TEXT, encoding: "utf-8", size: 9999 }),
		});
		await flush(card);

		expect(card.state).toBe("degraded");
		expect(container.querySelector(".html-frame-degraded-message")?.textContent).toContain("KB");
	});
});

describe("renderEmbed：降级后恢复（Story 45）", () => {
	it("文件删掉再回来，状态与形态都回到正常", async () => {
		let present = false;
		const { card, container } = makeCard({
			resolve: () =>
				present ? { file: htmlFile("assets/a.html"), resourcePath: "app://x/assets/a.html" } : null,
		});

		await flush(card);
		expect(card.state).toBe("degraded");
		// showDegraded 会把这两个内联样式写死
		expect(container.querySelector<HTMLElement>(".html-frame-content")?.style.height).toBe("auto");

		present = true;
		await card.refresh();

		expect(card.state).toBe("ready");
		const contentEl = container.querySelector<HTMLElement>(".html-frame-content");
		expect(contentEl?.style.height).toBe("");
		// 上限与下限都按设置恢复，不是 showDegraded 写死的 none / auto
		expect(contentEl?.style.maxHeight).toBe(DEFAULT_SETTINGS.maxHeight);
		expect(contentEl?.style.minHeight).toBe(DEFAULT_SETTINGS.minHeight);
		expect(container.querySelector("iframe")).not.toBeNull();
	});
});

describe("renderEmbed：设置变更生效（Story 46–53）", () => {
	it("refresh 后宽度、最小高度、高度上限按新设置重算", async () => {
		const { card, deps, container } = makeCard();
		await flush(card);

		deps.settings.defaultWidth = "55%";
		deps.settings.minHeight = "200px";
		deps.settings.maxHeight = "40vh";
		await card.refresh();

		expect(card.el.style.width).toBe("55%");
		const contentEl = container.querySelector<HTMLElement>(".html-frame-content");
		expect(contentEl?.style.minHeight).toBe("200px");
		expect(contentEl?.style.maxHeight).toBe("40vh");
	});

	it("refresh 后外观按新设置重算，留空即清掉内联样式", async () => {
		const { card, deps } = makeCard({
			settings: {
				appearance: { border: "2px solid red", radius: "12px", padding: "8px", background: "#eee" },
			},
		});
		await flush(card);
		expect(card.el.style.border).toBe("2px solid red");
		expect(card.el.style.borderRadius).toBe("12px");
		expect(card.el.style.padding).toBe("8px");
		expect(card.el.style.background).not.toBe("");

		deps.settings.appearance = { border: "", radius: "", padding: "", background: "" };
		await card.refresh();

		expect(card.el.style.border).toBe("");
		expect(card.el.style.borderRadius).toBe("");
		expect(card.el.style.padding).toBe("");
		expect(card.el.style.background).toBe("");
	});
});

describe("卡片交互", () => {
	it("双击外框触发展开查看", async () => {
		const onExpand = vi.fn();
		const { card } = makeCard({ onExpand });
		await flush(card);

		card.el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }));
		card.el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 11, clientY: 11 }));

		expect(onExpand).toHaveBeenCalledTimes(1);
	});

	it("拖拽过（位移超过阈值）的双击不展开", async () => {
		const onExpand = vi.fn();
		const { card } = makeCard({ onExpand });
		await flush(card);

		card.el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }));
		card.el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 60, clientY: 60 }));

		expect(onExpand).not.toHaveBeenCalled();
	});

	it("单击卡片不展开（ADR-0008）", async () => {
		const onExpand = vi.fn();
		const { card } = makeCard({ onExpand });
		await flush(card);

		card.el.dispatchEvent(new MouseEvent("click", { bubbles: true }));

		expect(onExpand).not.toHaveBeenCalled();
	});

	it("canEditSource 为 false 时不渲染「编辑源码」按钮", async () => {
		const { card, container } = makeCard({ canEditSource: false });
		await flush(card);
		const icons = [...container.querySelectorAll(".html-frame-actions [data-icon]")].map((el) =>
			el.getAttribute("data-icon"),
		);
		expect(icons).not.toContain("pencil");
	});

	it("canEditSource 为 true 时「编辑源码」按钮在（图标 pencil）", async () => {
		const { card, container } = makeCard({ canEditSource: true });
		await flush(card);
		const icons = [...container.querySelectorAll(".html-frame-actions [data-icon]")].map((el) =>
			el.getAttribute("data-icon"),
		);
		expect(icons).toContain("pencil");
	});

	it("复制路径成功时弹提示", async () => {
		const writeText = vi.fn(async () => undefined);
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

		const { card } = makeCard();
		await flush(card);
		const ok = await card.copyPath();

		expect(ok).toBe(true);
		expect(writeText).toHaveBeenCalledWith("assets/a.html");
		expect(notices.some((text) => text.includes("已复制"))).toBe(true);
	});

	it("复制路径失败时给失败提示而不是抛错", async () => {
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText: async () => Promise.reject(new Error("denied")) },
		});

		const { card } = makeCard();
		await flush(card);
		const ok = await card.copyPath();

		expect(ok).toBe(false);
		expect(notices.some((text) => text.includes("复制失败"))).toBe(true);
	});

	it("⋯ 按钮会弹出菜单", async () => {
		const { card } = makeCard();
		await flush(card);

		const more = card.el.querySelector<HTMLElement>(".html-frame-actions [data-icon='more-horizontal']");
		expect(more).not.toBeNull();
		expect(() => more?.dispatchEvent(new MouseEvent("click", { bubbles: true }))).not.toThrow();
	});
});

describe("matches", () => {
	it("裸文件名引用能匹配 vault 给的全路径", async () => {
		// 笔记里写 `![[a.html]]`：引用串没有目录，vault 事件给的是全路径
		const { card } = makeCard({ path: "a.html" });
		await flush(card);
		expect(card.matches("a.html")).toBe(true);
		expect(card.matches("other/nested/a.html")).toBe(true);
		expect(card.matches("other/nested/b.html")).toBe(false);
	});

	it("带目录的引用只按全路径比对，不按文件名放宽", async () => {
		const { card } = makeCard({ path: "assets/a.html" });
		await flush(card);
		expect(card.matches("assets/a.html")).toBe(true);
		// 同名但不同目录 → 不是同一张卡片
		expect(card.matches("other/nested/a.html")).toBe(false);
	});
});

describe("平台差异：移动端不出现点了没反应的按钮（故事 55）", () => {
	it("桌面端工具条有「在浏览器中打开」", async () => {
		const { card } = makeCard();
		await flush(card);
		const buttons = [...card.el.querySelectorAll(".html-frame-actions [data-icon]")].map((el) =>
			el.getAttribute("data-icon"),
		);
		expect(buttons).toContain("external-link");
	});

	it("移动端工具条没有「在浏览器中打开」", async () => {
		useMobile();
		const { card } = makeCard();
		await flush(card);
		const buttons = [...card.el.querySelectorAll(".html-frame-actions [data-icon]")].map((el) =>
			el.getAttribute("data-icon"),
		);
		expect(buttons).not.toContain("external-link");
		// 其余按钮不受影响
		expect(buttons).toContain("refresh-cw");
		expect(buttons).toContain("more-horizontal");
	});

	it("移动端仍渲染 iframe（核心功能不依赖 desktop）", async () => {
		useMobile();
		const { card, container } = makeCard();
		await flush(card);
		expect(container.querySelector("iframe")).not.toBeNull();
		expect(card.state).toBe("ready");
	});

	const readFail = async (): Promise<never> => {
		throw new Error("boom");
	};

	it("移动端降级卡片只留「重试」，不给定位/外部打开", async () => {
		useMobile();
		const { card } = makeCard({ readFile: readFail });
		await flush(card);
		const labels = [...card.el.querySelectorAll(".html-frame-degraded-actions button")].map((el) =>
			el.textContent,
		);
		expect(labels).toEqual([t("degraded.retry")]);
	});

	it("桌面端降级卡片三个按钮都在", async () => {
		const { card } = makeCard({ readFile: readFail });
		await flush(card);
		const labels = [...card.el.querySelectorAll(".html-frame-degraded-actions button")].map((el) =>
			el.textContent,
		);
		expect(labels).toEqual([t("degraded.reveal"), t("degraded.openExternal"), t("degraded.retry")]);
	});

	it("桌面端但拿不到 electron 时，点外部打开给明确提示（不静默）", async () => {
		// jsdom 里 window.require 不存在 → getElectron() 返回 null，等同移动端/受限环境
		const { card } = makeCard();
		await flush(card);
		const external = card.el.querySelector<HTMLElement>(
			".html-frame-actions [data-icon='external-link']",
		);
		expect(external).not.toBeNull();
		external?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(notices).toContain(t("notice.desktopOnly"));
	});
});
