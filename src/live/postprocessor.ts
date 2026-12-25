import type { MarkdownSectionInformation } from "obsidian";
import type HtmlFramePlugin from "../main";
import { isHtmlPath, parseEmbedRef, type EmbedRef } from "../parse/embed-ref";
import type { HtmlFrameCard } from "../render/card";
import { readingSizeLocators, type LocateCardSize } from "./card-size-source";

/** 卡片在实时预览里的宿主 div。 */
export const HOST_CLASS = "html-frame-host";
/** 加在 widget 根上的守卫类，CSS 用它按住官方异步追加的同级节点。 */
export const GUARD_CLASS = "html-frame-guarded";
/** 加在 widget 根其它子节点上的隐藏类。 */
export const HIDDEN_CLASS = "html-frame-native-hidden";

const PROCESSED_ATTR = "data-html-frame-processed";
const RESTORE_ATTR = "data-html-frame-restore";
const liveCards = new WeakMap<HTMLElement, { card: HtmlFrameCard; ref: EmbedRef; sourcePath: string }>();

interface RestoreContext {
	sourcePath: string;
	getSection: () => MarkdownSectionInformation | null;
	locateSize?: LocateCardSize;
}

// 占位节点只放进 `WeakMap`：section 被 Obsidian 丢弃后，占位与上下文都能被 GC，不强引用整棵子树。
const restoreContexts = new WeakMap<HTMLElement, RestoreContext>();
let restorePlugin: HtmlFramePlugin | null = null;
let restoreObserver: MutationObserver | null = null;

/** 卸载时先停掉阅读视图的重挂监听；须在销毁卡片之前调用。 */
export function teardownReadingView(): void {
	restorePlugin = null;
	restoreObserver?.disconnect();
	restoreObserver = null;
	for (const el of activeDocument.querySelectorAll(`[${RESTORE_ATTR}]`)) {
		el.removeAttribute(RESTORE_ATTR);
	}
}

/** 重新接管当前文档里等待恢复的阅读视图占位（Embed HTML 被禁用后调用）。 */
export function restoreReadingView(plugin: HtmlFramePlugin): void {
	if (!plugin.shouldRender()) return;
	for (const placeholder of Array.from(activeDocument.querySelectorAll<HTMLElement>(`[${RESTORE_ATTR}]`))) {
		if (!placeholder.isConnected) continue;
		const context = restoreContexts.get(placeholder);
		placeholder.removeAttribute(RESTORE_ATTR);
		restoreContexts.delete(placeholder);
		if (!context) continue;
		takeOverReadingEmbed(plugin, placeholder, context.sourcePath, context.getSection, context.locateSize);
	}
}

function ensureRestoreObserver(plugin: HtmlFramePlugin): void {
	if (restoreObserver) return;
	const doc = activeDocument;
	const win = doc.defaultView ?? activeWindow;
	const MO = (win as { MutationObserver?: typeof MutationObserver }).MutationObserver;
	if (typeof MO !== "function") return;
	restoreObserver = new MO(() => {
		if (restorePlugin !== plugin || !plugin.shouldRender()) return;
		for (const placeholder of Array.from(doc.querySelectorAll<HTMLElement>(`[${RESTORE_ATTR}]`))) {
			if (!placeholder.isConnected) continue;
			const context = restoreContexts.get(placeholder);
			placeholder.removeAttribute(RESTORE_ATTR);
			restoreContexts.delete(placeholder);
			if (!context) continue;
			takeOverReadingEmbed(plugin, placeholder, context.sourcePath, context.getSection, context.locateSize);
		}
	});
	restoreObserver.observe(doc, { childList: true, subtree: true });
}

/**
 * 接管阅读视图里的一个 HTML 嵌入。
 *
 * 包装 `card.destroy`：若卡片仍挂在父容器里（未被 `rerender(true)` 清空），先原位放回干净的原嵌入占位再销毁。
 * 这样游离卡片被 prune 销毁时既停掉脚本与监听，又不会在虚拟滚动重挂后留白。
 */
function takeOverReadingEmbed(
	plugin: HtmlFramePlugin,
	embed: HTMLElement,
	sourcePath: string,
	getSection: () => MarkdownSectionInformation | null,
	locateSize?: LocateCardSize,
): void {
	if (embed.hasAttribute(PROCESSED_ATTR) || !plugin.shouldRender()) return;
	const ref = parseEmbedRef(embed);
	if (!ref || !isHtmlPath(ref.path)) return;

	embed.setAttribute(PROCESSED_ATTR, "1");
	const card = plugin.createCard(ref, sourcePath, locateSize);
	const destroyCard = card.destroy.bind(card);
	let destroyed = false;
	card.destroy = () => {
		if (destroyed) return;
		destroyed = true;
		if (card.el.parentNode) {
			const placeholder = embed.cloneNode(false) as HTMLElement;
			placeholder.removeAttribute(PROCESSED_ATTR);
			placeholder.classList.remove("is-loaded");
			card.el.replaceWith(placeholder);
			if (restorePlugin === plugin) {
				placeholder.setAttribute(RESTORE_ATTR, "1");
				restoreContexts.set(placeholder, { sourcePath, getSection, locateSize });
				ensureRestoreObserver(plugin);
			}
		}
		destroyCard();
	};

	embed.replaceWith(card.el);
	card.start();
}

/**
 * 阅读视图：接住 .internal-embed 里指向 html 的元素。
 *
 * 这里必须 replaceWith，而且必须**同步**替换：
 * MarkdownRenderer.postProcess 跑完所有后处理器后会同步 findAll(".internal-embed:not(.is-loaded)")
 * 再 load 一遍。先 await 再替换的话，Obsidian 已经往原元素里塞了自己的嵌入卡片，
 * 白跑一次还会闪一下。
 *
 * 也不能只隐藏：隐藏后仍然命中 .internal-embed:not(.is-loaded)，同样会被再塞一个 file-embed。
 */
export function registerReadingView(plugin: HtmlFramePlugin): void {
	restorePlugin = plugin;
	plugin.registerMarkdownPostProcessor((element, ctx) => {
		if (!plugin.shouldRender()) return;
		const embeds: { embed: HTMLElement; ref: EmbedRef }[] = [];
		for (const embed of element.querySelectorAll<HTMLElement>(".internal-embed[src]")) {
			if (embed.closest("[data-html-frame-path]")) continue;
			if (embed.hasAttribute(PROCESSED_ATTR)) continue;

			const ref = parseEmbedRef(embed);
			if (!ref || !isHtmlPath(ref.path)) continue;
			embeds.push({ embed, ref });
		}
		if (!embeds.length) return;
		const getSection = () => ctx.getSectionInfo(element);
		const locations = getSection() && readingSizeLocators(plugin.app, ctx.sourcePath, getSection, embeds.map(({ ref, embed }) => ({
			ref,
			inTable: embed.closest("table") !== null,
		})));
		embeds.forEach(({ embed }, index) => {
			takeOverReadingEmbed(plugin, embed, ctx.sourcePath, getSection, locations?.[index]);
		});
	});
}

/**
 * 实时预览：.internal-embed 是 CodeMirror widget 的**根 DOM**，不能换掉。
 *
 * asar 取证（Hx.initDOM / toDOM / resizeWidget）：
 *  - initDOM 返回的 containerEl 就是 widget 交给 CodeMirror 的 DOM
 *  - resizeWidget 拿 ResizeObserver 观察的也是这个元素
 *  - estimatedHeight 是 100
 * 摘掉它 → CM 量不到高度，按 100px 记账，我们的卡片会压到后面的正文上；
 * ResizeObserver 观察游离节点再也收不到回调，测高全废。
 *
 * 所以：保留根节点，往里挂一个 host，卡片放 host 里，再给其余子节点加隐藏类。
 * 隐藏必须靠**父级上的类选择器**（见 styles.css），因为官方渲染器之后还会异步
 * 往这个 widget 里追加节点，一次性加类盖不住后来的。
 */
export function scanLivePreview(
	plugin: HtmlFramePlugin,
	root: HTMLElement,
	sourcePath: string,
	locateSize: (embed: HTMLElement, ref: EmbedRef) => LocateCardSize,
): void {
	if (!plugin.shouldRender()) return;

	const embeds = root.querySelectorAll<HTMLElement>(".internal-embed:is([src], .html-frame-guarded)");
	for (const embed of embeds) {
		if (embed.closest("[data-html-frame-path]")) continue;

		const existing = liveCards.get(embed);
		const ref = parseEmbedRef(embed);
		if (!ref || !isHtmlPath(ref.path)) {
			if (existing) {
				existing.card.destroy();
				embed.querySelector(`:scope > .${HOST_CLASS}`)?.remove();
				embed.removeClass(GUARD_CLASS);
				for (const child of embed.children) child.removeClass(HIDDEN_CLASS);
				liveCards.delete(embed);
			}
			continue;
		}

		if (existing && existing.ref.rawPath === ref.rawPath && existing.sourcePath === sourcePath && embed.contains(existing.card.el)) {
			existing.card.setSize(ref.size);
			const hashAt = ref.subpath.indexOf("#");
			existing.card.setAnchor(hashAt >= 0 ? ref.subpath.slice(hashAt) : undefined);
			Object.assign(existing.ref, ref);
		} else {
			let host = embed.querySelector<HTMLElement>(`:scope > .${HOST_CLASS}`);
			if (!host) {
				host = embed.createDiv({ cls: HOST_CLASS });
				// 拦掉 widget 根节点的原生单击，避免打开 HTML 并替换宿主笔记。
				host.addEventListener("click", (event) => event.stopPropagation());
			}
			existing?.card.destroy();
			// 插件重载后索引是新的，复用的 host 仍可能含有旧版留下的 iframe。
			for (const frame of host.querySelectorAll("iframe")) frame.setAttribute("srcdoc", "");
			const card = plugin.createCard(ref, sourcePath, locateSize(embed, ref));
			host.replaceChildren(card.el);
			liveCards.set(embed, { card, ref, sourcePath });
			card.start();
		}
		embed.addClass(GUARD_CLASS);
		hideNativeChildren(embed);
	}
}

/** 把 widget 根节点里除了 host 之外的子节点全部隐藏。 */
export function hideNativeChildren(widget: HTMLElement): void {
	for (const child of Array.from(widget.children)) {
		if (!child.classList.contains(HOST_CLASS) && !child.classList.contains(HIDDEN_CLASS)) {
			child.addClass(HIDDEN_CLASS);
		}
	}
}

/**
 * 卸载时销毁实时预览卡片并松开 widget 上的守卫类与隐藏类，让原生子节点恢复显示。
 * 保留空 host 元素：重载插件时 `scanLivePreview` 会复用它并填入新卡片。
 */
export function teardownLivePreview(root: Document | HTMLElement): void {
	for (const widget of root.querySelectorAll<HTMLElement>(`.internal-embed.${GUARD_CLASS}`)) {
		const existing = liveCards.get(widget);
		if (existing) {
			liveCards.delete(widget);
			existing.card.destroy();
		}
		for (const host of widget.querySelectorAll<HTMLElement>(`:scope > .${HOST_CLASS}`)) {
			for (const frame of host.querySelectorAll("iframe")) frame.setAttribute("srcdoc", "");
			host.replaceChildren();
		}
		widget.removeClass(GUARD_CLASS);
		for (const child of widget.children) child.removeClass(HIDDEN_CLASS);
	}
}
