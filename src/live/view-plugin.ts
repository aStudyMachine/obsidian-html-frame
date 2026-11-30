import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import type HtmlFramePlugin from "../main";
import { scanLivePreview } from "./postprocessor";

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
			private sourcePath: string;

			constructor(view: EditorView) {
				this.view = view;
				this.sourcePath = plugin.app.workspace.getActiveFile()?.path ?? "";
				this.attachObserver();
				this.scan();
			}

			update(update: ViewUpdate): void {
				if (!update.docChanged && !update.viewportChanged && !update.selectionSet) return;
				const path = plugin.app.workspace.getActiveFile()?.path ?? this.sourcePath;
				if (path !== this.sourcePath) this.sourcePath = path;
				this.scan();
			}

			destroy(): void {
				this.observer?.disconnect();
				this.observer = null;
			}

			private attachObserver(): void {
				const MO = (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
				if (typeof MO !== "function") return;
				// 内容变化可能来自 Obsidian 自己的异步渲染（图片、嵌入），同步流程抓不到
				this.observer = new MO(() => this.scan());
				this.observer.observe(this.view.contentDOM, { childList: true, subtree: true });
			}

			private scan(): void {
				// 只在实时预览模式下接管；源码模式不碰
				const state = this.view.state.field(editorLivePreviewField, false);
				if (state === false) return;
				scanLivePreview(plugin, this.view.contentDOM as HTMLElement, this.sourcePath);
			}
		},
	);
}
