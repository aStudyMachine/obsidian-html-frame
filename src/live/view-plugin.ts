import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { editorInfoField, editorLivePreviewField } from "obsidian";
import type HtmlFramePlugin from "../main";
import { GUARD_CLASS, scanLivePreview, teardownLivePreview } from "./postprocessor";
import { liveSizeSaver } from "./card-size-source";

/**
 * 实时预览接管。
 *
 * clean-mermaid 的经验：在同一次测量流程内接管（docViewUpdate 内部），
 * rAF 会慢一帧导致滚动抖动。这里的做法更简单 —— 直接复用 postprocessor 的扫描函数，
 * 由 ViewPlugin 在 update 时调用，不引入额外的 WidgetType。
 */
export function createLivePreviewExtension(plugin: HtmlFramePlugin) {
	return ViewPlugin.fromClass(
		class {
			private readonly view: EditorView;
			private observer: MutationObserver | null = null;

			constructor(view: EditorView) {
				this.view = view;
				view.contentDOM.addEventListener("click", this.blockWidgetClick, true);
				this.attachObserver();
				this.scan();
			}

			update(update: ViewUpdate): void {
				if (!update.docChanged && !update.viewportChanged && !update.selectionSet) return;
				this.scan();
			}

			destroy(): void {
				this.view.contentDOM.removeEventListener("click", this.blockWidgetClick, true);
				this.observer?.disconnect();
				this.observer = null;
				teardownLivePreview(this.view.contentDOM);
			}

			private readonly blockWidgetClick = (event: MouseEvent): void => {
				// 留白直接命中原生 widget，在事件到达它的打开文件监听之前拦截。
				const target = event.target as Element | null;
				if (target?.classList?.contains(GUARD_CLASS)) event.stopPropagation();
			};

			private attachObserver(): void {
				const win = this.view.contentDOM.ownerDocument.defaultView ?? window;
				const MO = (win as { MutationObserver?: typeof MutationObserver }).MutationObserver;
				if (typeof MO !== "function") return;
				// 内容变化可能来自 Obsidian 自己的异步渲染（图片、嵌入），同步流程抓不到
				this.observer = new MO((records) => {
					if (records.some(({ type, target }) =>
						type === "childList" || (target as Element).classList.contains("internal-embed")
					)) this.scan();
				});
				// Obsidian 会复用 DOM 并更新嵌入属性，即使子节点未改变。
				this.observer.observe(this.view.contentDOM, {
					childList: true,
					subtree: true,
					attributeFilter: ["src", "alt", "width", "height"],
				});
			}

			private scan(): void {
				// 只在实时预览模式下接管；源码模式不碰
				const state = this.view.state.field(editorLivePreviewField, false);
				if (state === false) return;
				const info = this.view.state.field(editorInfoField, false);
				const file = info?.file;
				scanLivePreview(plugin, this.view.contentDOM, file?.path ?? "", (embed, ref) => () => {
					const editor = info?.editor;
					const isCurrent = () => this.view.state.field(editorInfoField, false)?.file === file
						&& this.view.state.field(editorLivePreviewField, false) !== false
						&& embed.isConnected && this.view.contentDOM.contains(embed);
					if (!file || !editor || !isCurrent()) return null;
					try {
						return liveSizeSaver(editor, this.view.posAtDOM(embed), ref, isCurrent);
					} catch {
						// widget 可能仍在 DOM，但已从 CodeMirror 的文档视图移除。
						return null;
					}
				});
			}
		},
	);
}
