import { App, Modal, setIcon, setTooltip } from "obsidian";
import { t } from "../i18n";
import type { HtmlFrameSettings } from "../settings";
import { FRAME_SANDBOX } from "../render/iframe";
import { scrollToAnchor } from "../render/card";
import { isScriptApproved, SCRIPT_FRAME_SANDBOX, showScriptPrompt, type RenderedDocument, type ScriptRevision } from "../render/script-permission";

/** 窗口允许的最小尺寸（px）。沿用 clean-mermaid 的口径。 */
const VIEWER_MIN_WIDTH = 480;
const VIEWER_MIN_HEIGHT = 360;

/** 判为「拖拽过」的位移阈值（px）：小于它仍算一次点击。 */
const DRAG_CLICK_TOLERANCE = 4;

/** 打开时的窗口 = 视口上限，与 styles.css 里 .html-frame-modal 的 max-* 同口径。 */
const VIEWER_MAX_WIDTH_RATIO = 0.92;
const VIEWER_MAX_HEIGHT_RATIO = 0.88;

interface ResizeState {
	dir: ResizeDir;
	pointerId: number;
	startX: number;
	startY: number;
	startWidth: number;
	startHeight: number;
	startShiftX: number;
	startShiftY: number;
}

type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export interface ViewerOptions {
	title: string;
	/** 卡片引用里的 # 锚点（含 #）。 */
	anchor?: string;
	document: RenderedDocument;
	settings: HtmlFrameSettings;
	onEnableScripts: (script: ScriptRevision) => void;
	onClose: () => void;
}

/**
 * 展开查看器：铺满视口的浮层，复用卡片的文档，可拖八条边改大小。
 *
 * 关闭方式三条并存（ADR-0010）：Esc、点遮罩、右上角 × 。
 */
export class HtmlFrameViewerModal extends Modal {
	private readonly options: ViewerOptions;
	private body: HTMLElement | null = null;
	private frame: HTMLIFrameElement | null = null;
	private resizeState: ResizeState | null = null;

	constructor(app: App, options: ViewerOptions) {
		super(app);
		this.options = options;
	}

	get scriptPath(): string | undefined {
		return this.options.document.script?.path;
	}

	onOpen(): void {
		const { modalEl, containerEl } = this;
		modalEl.addClass("html-frame-modal");
		containerEl.addClass("html-frame-modal-container");

		const { maxW, maxH } = this.viewportMaxSize();
		modalEl.style.width = `${maxW}px`;
		modalEl.style.height = `${maxH}px`;

		// 顶栏
		const header = modalEl.createDiv({ cls: "html-frame-modal-header" });
		header.createDiv({ cls: "html-frame-modal-title", text: this.options.title });

		const closeButton = header.createEl("button", { cls: "html-frame-modal-close" });
		closeButton.setAttribute("aria-label", t("viewer.close"));
		setTooltip(closeButton, t("viewer.close"));
		setIcon(closeButton, "x");
		closeButton.addEventListener("click", () => this.close());

		// 内容
		this.body = modalEl.createDiv({ cls: "html-frame-modal-body" });
		this.refreshScriptPermission();

		this.buildResizeHandles();

		// 点遮罩关闭：位移小于阈值才算点击（拖拽在边缘松手不能误关）
		// 遮罩是 containerEl 内的 .modal-bg 兄弟节点，真实点击的 target 是它而不是 containerEl
		let downAt: { x: number; y: number } | null = null;
		containerEl.addEventListener("pointerdown", (event) => {
			downAt = { x: event.clientX, y: event.clientY };
		});
		containerEl.addEventListener("click", (event) => {
			const target = event.target as HTMLElement | null;
			const onBackdrop = target === containerEl || !!target?.classList.contains("modal-bg");
			if (!onBackdrop) return;
			if (downAt && Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y) > DRAG_CLICK_TOLERANCE) return;
			this.close();
		});

		// Esc：Modal 基类默认处理；这里显式注册，确保焦点仍在弹层内时也关闭。
		// 焦点进入 iframe 后按键事件不会冒泡到父文档，需先点回弹层或用关闭按钮。
		this.scope.register([], "Escape", () => {
			this.close();
			return false;
		});
	}

	onClose(): void {
		this.resizeState = null;
		this.removeFrame();
		this.body = null;
		this.contentEl.empty();
		this.modalEl.empty();
		this.options.onClose();
	}

	refreshScriptPermission(): void {
		const body = this.body;
		if (!body) return;
		const { html, script } = this.options.document;
		const approved = isScriptApproved(this.options.settings, script);
		const sandbox = approved ? SCRIPT_FRAME_SANDBOX : FRAME_SANDBOX;
		if (this.frame?.getAttribute("sandbox") === sandbox) return;

		this.removeFrame();
		body.empty();
		if (script && !approved) showScriptPrompt(body, script, this.options.onEnableScripts);
		const frame = body.createEl("iframe", { cls: "html-frame-modal-iframe" }, (el) => {
			el.setAttribute("sandbox", sandbox);
			el.setAttribute("title", this.options.title);
			el.setAttribute("srcdoc", html);
			el.addEventListener("load", () => {
				if (this.frame === el && this.options.anchor) scrollToAnchor(el, this.options.anchor);
			}, { once: true });
		});
		this.frame = frame;
	}

	private removeFrame(): void {
		if (!this.frame) return;
		// 先置空 srcdoc 再移除，避免定时器/媒体继续跑（ADR-0010）。
		this.frame.setAttribute("srcdoc", "");
		this.frame.remove();
		this.frame = null;
	}

	private viewportMaxSize(): { maxW: number; maxH: number } {
		const win = this.modalEl.ownerDocument?.defaultView;
		const width = win?.innerWidth ?? 1280;
		const height = win?.innerHeight ?? 800;
		return {
			maxW: Math.round(width * VIEWER_MAX_WIDTH_RATIO),
			maxH: Math.round(height * VIEWER_MAX_HEIGHT_RATIO),
		};
	}

	private buildResizeHandles(): void {
		const dirs: ResizeDir[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
		for (const dir of dirs) {
			const handle = this.modalEl.createDiv({ cls: `html-frame-modal-handle html-frame-modal-handle-${dir}` });
			handle.setAttribute("aria-hidden", "true");
			handle.addEventListener("pointerdown", (event) => {
				if (event.button !== 0) return;
				event.preventDefault();
				const rect = this.modalEl.getBoundingClientRect();
				this.resizeState = {
					dir,
					pointerId: event.pointerId,
					startX: event.clientX,
					startY: event.clientY,
					startWidth: rect.width,
					startHeight: rect.height,
					startShiftX: parseFloat(this.modalEl.style.left) || 0,
					startShiftY: parseFloat(this.modalEl.style.top) || 0,
				};
				// 指针可能已失效（合成事件、触控被取消），捕获失败不该让拖拽整体失效
				try {
					handle.setPointerCapture(event.pointerId);
				} catch {
					// pointermove 仍由 handle 自身的监听器接住
				}
			});
			handle.addEventListener("pointermove", (event) => {
				if (this.resizeState?.pointerId === event.pointerId) {
					this.resizeTo(event.clientX, event.clientY);
				}
			});
			const endResize = (event: PointerEvent) => {
				if (this.resizeState?.pointerId !== event.pointerId) return;
				this.resizeState = null;
				try {
					handle.releasePointerCapture(event.pointerId);
				} catch {
					// 指针捕获可能已被释放
				}
			};
			handle.addEventListener("pointerup", endResize);
			handle.addEventListener("pointercancel", endResize);
		}
	}

	private resizeTo(clientX: number, clientY: number): void {
		const state = this.resizeState;
		if (!state) return;
		const { maxW, maxH } = this.viewportMaxSize();
		let width = state.startWidth;
		let height = state.startHeight;

		if (state.dir.includes("e")) width += clientX - state.startX;
		if (state.dir.includes("w")) width -= clientX - state.startX;
		if (state.dir.includes("s")) height += clientY - state.startY;
		if (state.dir.includes("n")) height -= clientY - state.startY;

		width = Math.max(VIEWER_MIN_WIDTH, Math.min(width, maxW));
		height = Math.max(VIEWER_MIN_HEIGHT, Math.min(height, maxH));

		const modal = this.modalEl;
		modal.style.width = `${Math.round(width)}px`;
		modal.style.height = `${Math.round(height)}px`;

		// 弹层被 flex 居中：宽高各变 Δ，两边各让出 Δ/2。按方向补回偏移，锚定的对边保持不动。
		const dw = width - state.startWidth;
		const dh = height - state.startHeight;
		let shiftX = state.startShiftX;
		let shiftY = state.startShiftY;
		if (state.dir.includes("e")) shiftX += dw / 2;
		if (state.dir.includes("w")) shiftX -= dw / 2;
		if (state.dir.includes("s")) shiftY += dh / 2;
		if (state.dir.includes("n")) shiftY -= dh / 2;
		modal.style.left = `${Math.round(shiftX)}px`;
		modal.style.top = `${Math.round(shiftY)}px`;
	}
}
