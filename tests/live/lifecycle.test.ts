// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HtmlFramePlugin from "../../src/main";
import { installDomHelpers } from "../fixtures/dom";
import { DEFAULT_SETTINGS } from "../../src/settings";
import type { EmbedRef } from "../../src/parse/embed-ref";
import type { HtmlFrameCard } from "../../src/render/card";
import {
	registerReadingView,
	restoreReadingView,
	scanLivePreview,
	teardownReadingView,
} from "../../src/live/postprocessor";

interface FakeCard {
	el: HTMLElement;
	frame: HTMLIFrameElement;
	start: ReturnType<typeof vi.fn>;
	destroy: ReturnType<typeof vi.fn>;
	destroySpy: ReturnType<typeof vi.fn>;
	setSize: ReturnType<typeof vi.fn>;
	matches: ReturnType<typeof vi.fn>;
	invalidateScripts: ReturnType<typeof vi.fn>;
	refresh: ReturnType<typeof vi.fn>;
}

type PostProcessor = (el: HTMLElement, ctx: { sourcePath: string; getSectionInfo: (el: HTMLElement) => null }) => void;

function makeFakeCard(path: string): FakeCard {
	const el = document.createElement("div");
	el.className = "html-frame-card";
	el.setAttribute("data-html-frame-path", path);
	const frame = document.createElement("iframe");
	frame.setAttribute("srcdoc", "<p>ok</p>");
	el.appendChild(frame);
	const card: FakeCard = {
		el,
		frame,
		start: vi.fn(),
		destroy: vi.fn(),
		destroySpy: vi.fn(),
		setSize: vi.fn(),
		matches: vi.fn(() => true),
		invalidateScripts: vi.fn(),
		refresh: vi.fn(),
	};
	card.destroySpy = card.destroy;
	card.destroy.mockImplementation(() => {
		frame.setAttribute("srcdoc", "");
		el.remove();
	});
	return card;
}

function makePluginHarness() {
	const processors: PostProcessor[] = [];
	const created: { ref: EmbedRef; card: FakeCard }[] = [];
	const plugin = Object.create(HtmlFramePlugin.prototype) as HtmlFramePlugin;
	Object.assign(plugin, {
		app: { metadataCache: { getFileCache: () => null } },
		settings: { ...DEFAULT_SETTINGS, approvedScriptFiles: {} },
		viewers: new Set(),
		modifyTimers: new Map(),
		cards: new Map<string, Set<HtmlFrameCard>>(),
		shouldRender: () => true,
		registerMarkdownPostProcessor: (cb: PostProcessor) => {
			processors.push(cb);
			return cb;
		},
	});
	plugin.createCard = (ref: EmbedRef, sourcePath: string) => {
		const card = makeFakeCard(ref.path);
		created.push({ ref, card });
		plugin.track(card as unknown as HtmlFrameCard, sourcePath);
		return card as unknown as HtmlFrameCard;
	};
	const internals = plugin as unknown as {
		cards: Map<string, Set<HtmlFrameCard>>;
		pruneDetachedCards: () => void;
		invalidateScripts: (path: string) => void;
	};
	return { plugin, processors, created, internals };
}

function runReadingProcessor(processors: PostProcessor[], section: HTMLElement, sourcePath = "notes/n.md") {
	for (const processor of processors) {
		processor(section, { sourcePath, getSectionInfo: () => null });
	}
}

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
	installDomHelpers();
	teardownReadingView();
	document.body.innerHTML = "";
});

afterEach(() => {
	teardownReadingView();
	document.body.innerHTML = "";
	vi.restoreAllMocks();
});

describe("阅读视图卡片生命周期", () => {
	it("带 # 子路径的嵌入接管后卡片引用带纯路径", () => {
		const { plugin, processors, created } = makePluginHarness();
		const section = document.createElement("div");
		section.innerHTML = '<div class="internal-embed" src="assets/a.html#top" alt="a.html > top"></div>';
		document.body.appendChild(section);

		registerReadingView(plugin);
		runReadingProcessor(processors, section);

		expect(created.length).toBe(1);
		expect(created[0].ref.path).toBe("assets/a.html");
		expect(created[0].ref.rawPath).toBe("assets/a.html#top");
		expect(created[0].ref.subpath).toBe("#top");
		expect(section.querySelector(".internal-embed")).toBeNull();
		expect(section.querySelector(".html-frame-card")).toBe(created[0].card.el);
		expect(created[0].card.start).toHaveBeenCalledOnce();
	});

	it("游离阅读视图卡触发 prune 时 destroy（清空 srcdoc）、移出索引，section 重挂后自动恢复", async () => {
		const { plugin, processors, created, internals } = makePluginHarness();
		const section = document.createElement("div");
		section.innerHTML = '<div class="internal-embed" src="assets/a.html#top"></div>';
		document.body.appendChild(section);
		registerReadingView(plugin);
		runReadingProcessor(processors, section);
		const first = created[0].card;

		// 模拟虚拟滚动把整块 section 移出 DOM（card.el.parentNode 仍在 section 内）
		section.remove();
		expect(first.el.isConnected).toBe(false);
		internals.pruneDetachedCards();

		expect(first.destroySpy).toHaveBeenCalledOnce();
		expect(first.frame.getAttribute("srcdoc")).toBe("");
		expect(internals.cards.size).toBe(0);
		// 已销毁并移出索引的卡不再被 invalidateScripts 遍历
		internals.invalidateScripts("assets/a.html");
		expect(first.invalidateScripts).not.toHaveBeenCalled();
		// 原位置已放回干净占位（去掉 processed 标记）
		const placeholder = section.querySelector<HTMLElement>(".internal-embed[src]");
		expect(placeholder).not.toBeNull();
		expect(placeholder?.hasAttribute("data-html-frame-processed")).toBe(false);

		// section 重新挂回文档 → MutationObserver 自动恢复新卡片
		document.body.appendChild(section);
		await tick(20);
		expect(created.length).toBe(2);
		expect(section.querySelectorAll(".html-frame-card").length).toBe(1);
		expect(section.querySelector(".html-frame-card")).toBe(created[1].card.el);
		expect(created[1].card.el.isConnected).toBe(true);
		expect(internals.cards.size).toBe(1);
	});

	it("rerender 清空 section 后游离卡仍被 prune 销毁，不在已丢弃容器里残留占位", () => {
		const { plugin, processors, created, internals } = makePluginHarness();
		const section = document.createElement("div");
		section.innerHTML = '<div class="internal-embed" src="assets/a.html"></div>';
		document.body.appendChild(section);
		registerReadingView(plugin);
		runReadingProcessor(processors, section);
		const first = created[0].card;

		// Obsidian rerender(true) 先 section.el.empty() 再触发清理/后续事件
		section.replaceChildren();
		internals.pruneDetachedCards();

		expect(first.destroySpy).toHaveBeenCalledOnce();
		expect(first.frame.getAttribute("srcdoc")).toBe("");
		expect(internals.cards.size).toBe(0);
		expect(section.children.length).toBe(0);
	});

	it("onunload 销毁全部卡片、原位还原阅读视图占位、清理实时预览守卫，且卸载后不再自动重建；重开可恢复", async () => {
		const { plugin, processors, created, internals } = makePluginHarness();
		const section = document.createElement("div");
		section.innerHTML = '<div class="internal-embed" src="assets/a.html#top"></div>';
		const lpRoot = document.createElement("div");
		lpRoot.innerHTML = '<div class="internal-embed" src="assets/b.html"><span class="native-child">native</span></div>';
		document.body.append(section, lpRoot);

		registerReadingView(plugin);
		runReadingProcessor(processors, section);
		scanLivePreview(plugin, lpRoot, "notes/n.md", () => () => null);

		const lpWidget = lpRoot.querySelector<HTMLElement>(".internal-embed")!;
		const nativeChild = lpWidget.querySelector<HTMLElement>(".native-child")!;
		expect(created.length).toBe(2);
		expect(lpWidget.classList.contains("html-frame-guarded")).toBe(true);
		expect(nativeChild.classList.contains("html-frame-native-hidden")).toBe(true);

		plugin.onunload();

		expect(internals.cards.size).toBe(0);
		for (const { card } of created) {
			expect(card.frame.getAttribute("srcdoc")).toBe("");
		}
		// 阅读视图占位已还原（供原生嵌入或下次 postProcess 接管），不留 restore 标记
		const restored = section.querySelector<HTMLElement>(".internal-embed[src='assets/a.html#top']");
		expect(restored).not.toBeNull();
		expect(section.querySelector(".html-frame-card")).toBeNull();
		expect(document.querySelectorAll("[data-html-frame-restore]").length).toBe(0);
		// 实时预览守卫松开、host 清空
		expect(lpWidget.classList.contains("html-frame-guarded")).toBe(false);
		expect(nativeChild.classList.contains("html-frame-native-hidden")).toBe(false);
		expect(lpWidget.querySelector(".html-frame-card")).toBeNull();
		expect(lpWidget.querySelector("iframe")).toBeNull();

		await tick(20);
		expect(created.length).toBe(2);

		// 模拟重新启用插件：阅读视图与实时预览都能重新接管
		registerReadingView(plugin);
		runReadingProcessor(processors, section);
		scanLivePreview(plugin, lpRoot, "notes/n.md", () => () => null);
		expect(created.length).toBe(4);
		expect(section.querySelector(".html-frame-card")).toBe(created[2].card.el);
		expect(lpWidget.querySelector(".html-frame-card")).toBe(created[3].card.el);
	});

	it("实时预览卡片原地替换尺寸/内容时 destroy 不拆掉 host（保住 LP 复用契约）", () => {
		const { plugin, created } = makePluginHarness();
		const lpRoot = document.createElement("div");
		lpRoot.innerHTML = '<div class="internal-embed" src="assets/a.html#one"></div>';
		document.body.appendChild(lpRoot);
		scanLivePreview(plugin, lpRoot, "notes/n.md", () => () => null);
		const lpWidget = lpRoot.querySelector<HTMLElement>(".internal-embed")!;
		const host = lpWidget.querySelector<HTMLElement>(":scope > .html-frame-host")!;
		expect(host).not.toBeNull();

		// 子路径变化 → 不复用旧卡，走 existing.card.destroy() + host.replaceChildren
		lpWidget.setAttribute("src", "assets/a.html#two");
		scanLivePreview(plugin, lpRoot, "notes/n.md", () => () => null);
		expect(created.length).toBe(2);
		expect(created[0].card.destroy).toHaveBeenCalled();
		expect(lpWidget.querySelectorAll(":scope > .html-frame-host").length).toBe(1);
		expect(host.querySelector(".html-frame-card")).toBe(created[1].card.el);
	});
});

describe("restoreReadingView", () => {
	const RESTORE_ATTR = "data-html-frame-restore";

	function makePlugin(render: boolean): HtmlFramePlugin {
		const plugin = Object.create(HtmlFramePlugin.prototype) as HtmlFramePlugin;
		Object.assign(plugin, { shouldRender: () => render });
		return plugin;
	}

	it("不可渲染时不接管占位", () => {
		const placeholder = document.createElement("div");
		placeholder.setAttribute(RESTORE_ATTR, "1");
		document.body.appendChild(placeholder);
		restoreReadingView(makePlugin(false));
		expect(placeholder.hasAttribute(RESTORE_ATTR)).toBe(true);
	});

	it("可渲染时交回接管并清理占位标记", () => {
		const placeholder = document.createElement("div");
		placeholder.setAttribute(RESTORE_ATTR, "1");
		document.body.appendChild(placeholder);
		restoreReadingView(makePlugin(true));
		expect(placeholder.hasAttribute(RESTORE_ATTR)).toBe(false);
	});

	it("没有占位时不抛错", () => {
		expect(() => restoreReadingView(makePlugin(true))).not.toThrow();
	});
});
