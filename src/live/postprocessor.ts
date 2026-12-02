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
const liveCards = new WeakMap<HTMLElement, { card: HtmlFrameCard; ref: EmbedRef; sourcePath: string }>();

/**
 * 阅读视图：接住 `.internal-embed` 里指向 html 的元素。
 *
 * 这里必须 `replaceWith`，而且必须**同步**替换：
 * `MarkdownRenderer.postProcess` 跑完所有后处理器后会同步 `findAll(".internal-embed:not(.is-loaded)")`
 * 再 `Sa.load` 一遍。先 await 再替换的话，Obsidian 已经往原元素里塞了自己的嵌入卡片，
 * 白跑一次还会闪一下。
 *
 * 也不能只隐藏：隐藏后仍然命中 `.internal-embed:not(.is-loaded)`，同样会被再塞一个 file-embed。
 */
export function registerReadingView(plugin: HtmlFramePlugin): void {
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
		const locations = getSection() && readingSizeLocators(plugin.app, ctx.sourcePath, getSection, embeds.map(({ embed, ref }) => ({
			ref,
			inTable: embed.closest("table") !== null,
		})));
		embeds.forEach(({ embed, ref }, index) => {
			embed.setAttribute(PROCESSED_ATTR, "1");
			const card = plugin.createCard(ref, ctx.sourcePath, locations?.[index]);
			embed.replaceWith(card.el);
			card.start();
		});
	});
}

/**
 * 实时预览：`.internal-embed` 是 CodeMirror widget 的**根 DOM**，不能换掉。
 *
 * asar 取证（Hx.initDOM / toDOM / resizeWidget）：
 *  - `initDOM` 返回的 containerEl 就是 widget 交给 CodeMirror 的 DOM
 *  - `resizeWidget` 拿 ResizeObserver 观察的也是这个元素
 *  - `estimatedHeight` 是 100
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

		if (existing && existing.ref.path === ref.path && existing.sourcePath === sourcePath && embed.contains(existing.card.el)) {
			existing.card.setSize(ref.size);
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
