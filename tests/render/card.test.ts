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
import { Platform, TFile } from "obsidian";
// notices 是替身模块独有的记录数组；vitest 的 alias 让 "obsidian" 指向同一个文件，实例共享。
import { Menu, notices } from "../fixtures/obsidian";
import { installDomHelpers } from "../fixtures/dom";
import { HtmlFrameCard, scrollToAnchor, type CardDeps } from "../../src/render/card";
import { DEFAULT_SETTINGS, type HtmlFrameSettings } from "../../src/settings";
import { setLanguage, t } from "../../src/i18n";

// tsc 走 node_modules/obsidian 的声明（TFile 构造无参），运行时走 tests/fixtures 的替身（带 path 参数）。
const TFileCtor = TFile as unknown as new (path: string) => TFile;

function htmlFile(path: string): TFile {
	return new TFileCtor(path);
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

	const card = new HtmlFrameCard(deps);

	const container = document.createElement("div");
	container.appendChild(card.el);
	document.body.appendChild(container);
	card.start();

	return { card, container, deps };
}

/** 等 load() 里的所有 await 走完。 */
async function flush(card: HtmlFrameCard): Promise<void> {
	for (let i = 0; i < 40; i += 1) {
		if (card.state !== "loading") return;
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

function openMoreMenu(card: HtmlFrameCard) {
	const showMenu = vi.spyOn(Menu.prototype, "showAtMouseEvent");
	const button = card.el.querySelector<HTMLButtonElement>(".html-frame-actions [data-icon='more-horizontal']");
	expect(button).not.toBeNull();
	button?.click();
	expect(showMenu).toHaveBeenCalledOnce();
	return (showMenu.mock.contexts[0] as Menu).items;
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
	delete (window as unknown as { require?: unknown }).require;
});

/** 模拟桌面 Electron 运行时（ADR-0014：仅运行时探测 window.require）。 */
function stubElectron(electron: unknown): void {
	(window as unknown as { require?: (id: string) => unknown }).require = (id: string) => {
		if (id === "electron") return electron;
		throw new Error(`unexpected require: ${id}`);
	};
}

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

	it("卡片带上路径属性，工具条显示文件名", async () => {
		const { card, container } = makeCard();
		await flush(card);
		expect(card.el.getAttribute("data-html-frame-path")).toBe("assets/a.html");
		expect(container.querySelector(".html-frame-filename")?.textContent).toBe("assets/a.html");
	});

	it("点工具条的独立按钮触发展开查看", async () => {
		const onExpand = vi.fn();
		const { card, container } = makeCard({ onExpand });
		await flush(card);

		const expand = container.querySelector<HTMLButtonElement>('.html-frame-actions button[data-icon="maximize"]');
		expect(expand?.getAttribute("aria-label")).toBeTruthy();
		expand?.click();

		expect(onExpand).toHaveBeenCalledTimes(1);
		expect(onExpand.mock.calls[0]?.[0]).toBe(card);
	});

	it("文件名为普通文本，单击和按键均不展开", async () => {
		const onExpand = vi.fn();
		const { card, container } = makeCard({ onExpand });
		await flush(card);

		const name = container.querySelector<HTMLElement>(".html-frame-filename");
		expect(name?.getAttribute("role")).toBeNull();
		expect(name?.getAttribute("tabindex")).toBeNull();
		name?.click();
		name?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		name?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));

		expect(onExpand).not.toHaveBeenCalled();
	});

	it("从更多菜单刷新后保留旧内容，直到新 iframe 加载并测高", async () => {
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
		openMoreMenu(card).find((item) => item.title === "刷新")?.callback?.();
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
		expect(card.document?.html).toContain("Hello");
		expect(second.inert).toBe(true);
		const root = second.contentDocument!.documentElement;
		Object.defineProperty(root, "scrollHeight", { value: 320 });
		second.dispatchEvent(new Event("load"));

		expect(first.isConnected).toBe(false);
		expect(first.getAttribute("srcdoc")).toBe("");
		expect(container.querySelectorAll("iframe")).toHaveLength(1);
		expect(second.classList.contains("html-frame-iframe-pending")).toBe(false);
		expect(second.style.height).toBe("320px");
		expect(card.document?.html).toContain("Reloaded");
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
		expect(card.document?.html).toContain("Newest");
	});

	it("从更多菜单编辑源码用当前 leaf 以源码模式打开该 html", async () => {
		const openFile = vi.fn(async () => undefined);
		const getLeaf = vi.fn(() => ({ openFile }));
		const { card, deps } = makeCard();
		(deps.app as unknown as { workspace: unknown }).workspace = { getLeaf };
		await flush(card);

		const editSource = openMoreMenu(card).find((item) => item.title === "编辑源码");
		expect(editSource?.icon).toBe("pencil");
		editSource?.callback?.();

		expect(getLeaf).toHaveBeenCalledWith(false);
		expect(openFile).toHaveBeenCalledTimes(1);
		expect(openFile).toHaveBeenCalledWith(
			expect.objectContaining({ path: "assets/a.html" }),
			{ state: { mode: "source", source: true } },
		);
	});

	it("扩展名注册失败时更多菜单只提供刷新和复制路径", async () => {
		const { card } = makeCard({ canEditSource: false });
		await flush(card);
		expect(openMoreMenu(card).map((item) => item.title)).toEqual(["刷新", "复制路径"]);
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
		expect(container.querySelector<HTMLElement>(".html-frame-content")?.style.maxHeight).toBe("");

		present = true;
		await card.refresh();

		expect(card.state).toBe("ready");
		const contentEl = container.querySelector<HTMLElement>(".html-frame-content");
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
		const surface = card.el.querySelector<HTMLElement>(".html-frame-surface")!;
		expect(surface.style.border).toBe("2px solid red");
		expect(surface.style.borderRadius).toBe("12px");
		expect(surface.style.padding).toBe("8px");
		expect(surface.style.background).not.toBe("");

		deps.settings.appearance = { border: "", radius: "", padding: "", background: "" };
		await card.refresh();

		expect(surface.style.border).toBe("");
		expect(surface.style.borderRadius).toBe("");
		expect(surface.style.padding).toBe("");
		expect(surface.style.background).toBe("");
	});
});

describe("卡片交互", () => {
	it("单击或双击卡片空白区不展开（ADR-0008）", async () => {
		const onExpand = vi.fn();
		const { card } = makeCard({ onExpand });
		await flush(card);

		card.el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		card.el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));

		expect(onExpand).not.toHaveBeenCalled();
	});

	it("复制路径成功时弹提示", async () => {
		const writeText = vi.fn();
		stubElectron({ clipboard: { writeText } });

		const { card } = makeCard();
		await flush(card);
		const ok = await card.copyPath();

		expect(ok).toBe(true);
		expect(writeText).toHaveBeenCalledWith("assets/a.html");
		expect(notices.some((text) => text.includes("已复制"))).toBe(true);
	});

	it("复制路径失败时给失败提示而不是抛错", async () => {
		stubElectron({
			clipboard: {
				writeText: () => {
					throw new Error("denied");
				},
			},
		});

		const { card } = makeCard();
		await flush(card);
		const ok = await card.copyPath();

		expect(ok).toBe(false);
		expect(notices.some((text) => text.includes("复制失败"))).toBe(true);
	});

	it("刷新和编辑源码位于更多菜单", async () => {
		const { card } = makeCard();
		await flush(card);

		expect(card.el.querySelector(".html-frame-actions :is([data-icon='refresh-cw'], [data-icon='pencil'])"))
			.toBeNull();
		expect(openMoreMenu(card).map((item) => item.title)).toEqual(["刷新", "编辑源码", "复制路径"]);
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

	it("引用带 # 或 ? 子路径时，卡片属性、文件名、matches 与复制路径只用纯路径", async () => {
		const writeText = vi.fn();
		stubElectron({ clipboard: { writeText } });

		const { card } = makeCard({ path: "assets/a.html#top" });
		await flush(card);
		expect(card.path).toBe("assets/a.html");
		expect(card.el.getAttribute("data-html-frame-path")).toBe("assets/a.html");
		expect(card.el.querySelector(".html-frame-filename")?.textContent).toBe("assets/a.html");
		expect(card.el.querySelector("iframe")?.getAttribute("title")).toBe("assets/a.html");
		expect(card.matches("assets/a.html")).toBe(true);
		expect(card.matches("assets/a.html#top")).toBe(false);
		expect(card.matches("other/a.html")).toBe(false);
		expect(await card.copyPath()).toBe(true);
		expect(writeText).toHaveBeenCalledWith("assets/a.html");
		card.destroy();

		const query = makeCard({ path: "assets/a.html?v=2" });
		await flush(query.card);
		expect(query.card.path).toBe("assets/a.html");
		expect(query.card.matches("assets/a.html")).toBe(true);
		expect(await query.card.copyPath()).toBe(true);
		expect(writeText).toHaveBeenLastCalledWith("assets/a.html");
	});
});

describe("平台能力分支：模拟非桌面宿主", () => {
	it("桌面端工具条有「在浏览器中打开」", async () => {
		const { card } = makeCard();
		await flush(card);
		const buttons = [...card.el.querySelectorAll(".html-frame-actions [data-icon]")].map((el) =>
			el.getAttribute("data-icon"),
		);
		expect(buttons).toContain("external-link");
	});

	it("非桌面宿主不显示「在浏览器中打开」", async () => {
		useMobile();
		const { card } = makeCard();
		await flush(card);
		const buttons = [...card.el.querySelectorAll(".html-frame-actions [data-icon]")].map((el) =>
			el.getAttribute("data-icon"),
		);
		expect(buttons).not.toContain("external-link");
		expect(buttons).toContain("more-horizontal");
	});

	it("模拟非桌面分支仍可创建卡片 iframe", async () => {
		useMobile();
		const { card, container } = makeCard();
		await flush(card);
		expect(container.querySelector("iframe")).not.toBeNull();
		expect(card.state).toBe("ready");
	});

	const readFail = async (): Promise<never> => {
		throw new Error("boom");
	};

	it("非桌面宿主的降级卡片只显示「重试」", async () => {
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

describe("scrollToAnchor", () => {
	function makeFrame(): HTMLIFrameElement {
		const frame = document.createElement("iframe");
		document.body.appendChild(frame);
		return frame;
	}

	it("按 id 滚动到锚点", () => {
		const frame = makeFrame();
		const doc = frame.contentDocument!;
		const target = doc.createElement("h2");
		target.id = "section-a";
		let scrolled = 0;
		target.scrollIntoView = (() => {
			scrolled += 1;
		}) as unknown as HTMLElement["scrollIntoView"];
		doc.body.appendChild(target);

		scrollToAnchor(frame, "#section-a");
		expect(scrolled).toBe(1);
	});

	it("对百分号编码的锚点解码后滚动", () => {
		const frame = makeFrame();
		const doc = frame.contentDocument!;
		const target = doc.createElement("h2");
		target.id = "a b";
		let scrolled = 0;
		target.scrollIntoView = (() => {
			scrolled += 1;
		}) as unknown as HTMLElement["scrollIntoView"];
		doc.body.appendChild(target);

		scrollToAnchor(frame, "#a%20b");
		expect(scrolled).toBe(1);
	});

	it("找不到 id 时回退到 name 属性", () => {
		const frame = makeFrame();
		const doc = frame.contentDocument!;
		const target = doc.createElement("a");
		target.setAttribute("name", "named-anchor");
		let scrolled = 0;
		target.scrollIntoView = (() => {
			scrolled += 1;
		}) as unknown as HTMLElement["scrollIntoView"];
		doc.body.appendChild(target);

		scrollToAnchor(frame, "#named-anchor");
		expect(scrolled).toBe(1);
	});

	it("目标缺失时不抛错", () => {
		const frame = makeFrame();
		expect(() => scrollToAnchor(frame, "#missing")).not.toThrow();
	});
});
