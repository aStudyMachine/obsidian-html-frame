import { App, Menu, Notice, Platform, TFile, setIcon, setTooltip } from "obsidian";
import type { HtmlFrameSettings } from "../settings";
import { t } from "../i18n";
import { buildFrameDocument, buildSandboxAttribute } from "./iframe";
import { clampHeight, resolveLengthToPx } from "./measure";
import type { SizeIntent } from "../parse/embed-ref";
import { resolveEmbedFile } from "../io/resolve-file";
import { readHtmlFile, type ReadResult } from "../io/read-html";

export const CARD_CLASS = "html-frame-card";
export const CARD_PATH_ATTR = "data-html-frame-path";

/** 卡片的状态。测试与插件都用它判断当前形态。 */
export type CardState = "loading" | "ready" | "degraded";

/** 判为「拖拽过」的位移阈值（px），沿用 clean-mermaid 的口径。 */
const DRAG_CLICK_TOLERANCE = 4;

/** 塌缩测高失败时的参考高度（px）。 */
const REFERENCE_HEIGHT_PX = 640;

export interface CardDeps {
	app: App;
	settings: HtmlFrameSettings;
	/** 引用里写的库内路径。 */
	path: string;
	/** 宿主笔记路径，用于解析相对引用。 */
	sourcePath: string;
	/** 尺寸意图。 */
	size: SizeIntent;
	/** 是否提供「编辑源码」入口（扩展名被占用时关闭）。 */
	canEditSource: boolean;
	debug: (message: string) => void;
	/** 展开查看的回调，由插件弹 Modal。 */
	onExpand: (card: HtmlFrameCard) => void;
	/** 覆盖 IO，便于单测。 */
	io?: {
		resolveFile?: () => { file: TFile; resourcePath: string } | null;
		readFile?: (file: TFile) => Promise<ReadResult>;
		fetchText?: (url: string) => Promise<string>;
	};
}

export class HtmlFrameCard {
	readonly el: HTMLElement;

	private readonly deps: CardDeps;
	private readonly contentEl: HTMLElement;
	private readonly toolbarEl: HTMLElement;
	private readonly fileNameEl: HTMLElement;

	private frame: HTMLIFrameElement | null = null;
	private frameAllowsScripts = false;
	private pendingFrame: HTMLIFrameElement | null = null;
	private loadId = 0;
	private resizeObserver: ResizeObserver | null = null;
	private lazyObserver: IntersectionObserver | null = null;
	private mounted = false;
	private destroyed = false;
	private builtDocument = "";
	/**
	 * 最近一次解析到的库内全路径。
	 *
	 * 笔记里常写成 `![[a.html]]`（只有文件名），而 vault 事件给的是全路径，
	 * 归到卡片上必须用这个值比对，否则删除/改名/恢复都命中不了。
	 */
	private resolvedPath = "";

	private _state: CardState = "loading";
	private _errorMessage = "";

	/** 最近一次构建好的完整文档，供展开查看器复用，避免重复读取与内联。 */
	get documentHtml(): string {
		return this.builtDocument;
	}

	constructor(deps: CardDeps) {
		this.deps = deps;

		this.el = createDiv(CARD_CLASS);
		this.el.setAttribute(CARD_PATH_ATTR, deps.path);
		this.el.setAttribute("role", "group");

		this.toolbarEl = this.el.createDiv({ cls: "html-frame-toolbar" });
		this.fileNameEl = this.toolbarEl.createDiv({ cls: "html-frame-filename", text: deps.path });
		const actionsEl = this.toolbarEl.createDiv({ cls: "html-frame-actions" });

		this.buildActions(actionsEl);

		this.contentEl = this.el.createDiv({ cls: "html-frame-content" });
		this.contentEl.style.minHeight = deps.settings.minHeight;

		// 打印时用文字替代 iframe（ADR-0009 的打印说明）
		const printNote = this.el.createDiv({ cls: "html-frame-print-note", text: t("print.placeholder") });
		printNote.setAttribute("aria-hidden", "true");

		this.applySizing();
		this.bindGestures();
		this.setState("loading");
		this.contentEl.createDiv({ cls: "html-frame-loading", text: "…" });
	}

	get state(): CardState {
		return this._state;
	}

	get errorMessage(): string {
		return this._errorMessage;
	}

	get path(): string {
		return this.deps.path;
	}

	/** 库内全路径；尚未解析成功时为笔记里写的原始路径。 */
	get filePath(): string {
		return this.resolvedPath || this.deps.path;
	}

	/** vault 事件拿到的路径是否指向这张卡片。 */
	matches(filePath: string): boolean {
		if (this.filePath === filePath || this.deps.path === filePath) return true;
		// 笔记里写的是裸文件名（`![[a.html]]`），事件给的是全路径：按文件名对上。
		if (this.deps.path.includes("/")) return false;
		const base = filePath.includes("/") ? filePath.slice(filePath.lastIndexOf("/") + 1) : filePath;
		return base.toLowerCase() === this.deps.path.toLowerCase();
	}

	/** 首次挂载：决定立即加载还是懒挂载。 */
	start(): void {
		const lazy = this.deps.settings.lazyMount;
		const IO = (globalThis as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
		if (!lazy || typeof IO !== "function") {
			void this.mount();
			return;
		}
		this.lazyObserver = new IO(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) {
						this.lazyObserver?.disconnect();
						this.lazyObserver = null;
						void this.mount();
						return;
					}
				}
			},
			{ rootMargin: "200px 0px" },
		);
		this.lazyObserver.observe(this.el);
	}

	/** 重新读文件并渲染。用于刷新按钮、文件变更、设置变更。 */
	async refresh(): Promise<void> {
		if (this.destroyed) return;
		this.mounted = true;
		this.lazyObserver?.disconnect();
		this.lazyObserver = null;
		const loadId = ++this.loadId;
		this.discardPendingFrame();
		// 收紧脚本权限时立即停止旧文档，不能等新文档加载。
		if (!this.deps.settings.allowScripts && this.frameAllowsScripts) {
			this.teardownFrame();
		}
		// 设置可能变了：宽度、高度上限、最小高度、外观都要按当前值重算
		this.applySizing();
		this.applyAppearance();
		if (!this.frame) {
			this.clearContent();
			this.contentEl.createDiv({ cls: "html-frame-loading", text: "…" });
			this.setState("loading");
		}
		await this.load(loadId);
	}

	private async mount(): Promise<void> {
		if (this.mounted || this.destroyed) return;
		this.mounted = true;
		await this.load(++this.loadId);
	}

	private resolve(): { file: TFile; resourcePath: string } | null {
		if (this.deps.io?.resolveFile) return this.deps.io.resolveFile();
		return resolveEmbedFile(this.deps.app, this.deps.path, this.deps.sourcePath);
	}

	private async read(file: TFile): Promise<ReadResult> {
		if (this.deps.io?.readFile) return this.deps.io.readFile(file);
		return readHtmlFile(this.deps.app, file);
	}

	private async load(loadId: number): Promise<void> {
		const resolved = this.resolve();
		if (!resolved) {
			// 解析不到时保留上一次的解析结果：文件被删后重建同路径文件，仍能对上。
			this.showDegraded(t("degraded.notFound", { path: this.deps.path }));
			return;
		}

		const { file, resourcePath } = resolved;
		this.resolvedPath = file.path;

		let result: ReadResult;
		try {
			result = await this.read(file);
		} catch (error) {
			if (this.destroyed || loadId !== this.loadId) return;
			this.deps.debug(`读取失败 ${this.deps.path}: ${String(error)}`);
			this.showDegraded(t("degraded.readFailed", { path: this.deps.path }));
			return;
		}

		if (this.destroyed || loadId !== this.loadId) return;
		const limit = this.deps.settings.maxFileSize;
		if (limit > 0 && result.size > limit) {
			this.showDegraded(t("degraded.tooLarge", { path: this.deps.path, size: `${Math.round(limit / 1024)} KB` }));
			return;
		}

		this.deps.debug(`读取 ${this.deps.path}（${result.encoding}，${result.size} 字节）`);

		let doc: string;
		try {
			doc = await buildFrameDocument(result.text, {
				resourcePath,
				allowScripts: this.deps.settings.allowScripts,
				fetchText: this.deps.io?.fetchText,
				onError: (message) => this.deps.debug(message),
			});
		} catch (error) {
			if (this.destroyed || loadId !== this.loadId) return;
			this.deps.debug(`构建文档失败 ${this.deps.path}: ${String(error)}`);
			this.showDegraded(t("degraded.readFailed", { path: this.deps.path }));
			return;
		}

		if (this.destroyed || loadId !== this.loadId) return;
		this.renderFrame(doc);
	}

	private renderFrame(doc: string): void {
		const frame = this.el.ownerDocument.createElement("iframe");
		const allowScripts = this.deps.settings.allowScripts;
		// ADR-0011：必须 createElement + setAttribute，走 innerHTML 会被 DOMPurify 摘掉 allow-same-origin
		frame.setAttribute("sandbox", buildSandboxAttribute({ allowScripts }));
		frame.setAttribute("title", this.deps.path);
		frame.className = "html-frame-iframe";
		frame.style.height = `${this.initialHeightPx()}px`;
		frame.setAttribute("srcdoc", doc);

		frame.addEventListener("load", () => {
			if (this.destroyed || (this.pendingFrame !== frame && this.frame !== frame)) return;
			this.measure(frame);
			if (this.pendingFrame === frame) {
				this.teardownFrame();
				this.pendingFrame = null;
				this.frame = frame;
				this.frameAllowsScripts = allowScripts;
				this.builtDocument = doc;
				frame.classList.remove("html-frame-iframe-pending");
				frame.inert = false;
			}
			this.observeResize(frame);
		}, { once: true });

		if (this.frame) {
			// 旧 iframe 继续占据正常布局，新 iframe 在相同宽度下加载和测高。
			frame.classList.add("html-frame-iframe-pending");
			frame.inert = true;
			this.pendingFrame = frame;
			this.contentEl.appendChild(frame);
			return;
		}

		this.clearContent();
		this.frame = frame;
		this.frameAllowsScripts = allowScripts;
		this.builtDocument = doc;
		this.contentEl.appendChild(frame);
		this.setState("ready");
	}

	/** 首次占位高度：有显式 token 用它，否则用最小高度。 */
	private initialHeightPx(): number {
		const explicit = this.deps.size.height;
		if (explicit) {
			const px = resolveLengthToPx(explicit, this.viewport());
			if (px !== null) return px;
		}
		const minPx = resolveLengthToPx(this.deps.settings.minHeight, this.viewport());
		return minPx ?? 120;
	}

	private viewport(): { width: number; height: number } {
		const win = this.el.ownerDocument?.defaultView;
		return { width: win?.innerWidth ?? 1024, height: win?.innerHeight ?? 768 };
	}

	/** 受 ADR-0003 约束：有显式高度就用它，否则测量后按上限夹取。 */
	private measure(frame: HTMLIFrameElement): void {
		let doc: Document | null = null;
		try {
			doc = frame.contentDocument;
		} catch {
			doc = null;
		}
		if (!doc || !doc.documentElement) return;

		const explicit = this.deps.size.height;
		if (explicit) {
			const px = resolveLengthToPx(explicit, this.viewport());
			if (px !== null) {
				this.applyHeight(frame, px);
				return;
			}
		}

		const minPx = resolveLengthToPx(this.deps.settings.minHeight, this.viewport()) ?? 120;
		const maxPx = resolveLengthToPx(this.deps.settings.maxHeight, this.viewport());
		this.applyHeight(frame, clampHeight(this.measureNaturalHeight(frame), minPx, maxPx));
	}

	private applyHeight(frame: HTMLIFrameElement, px: number): void {
		const height = `${Math.round(px)}px`;
		if (frame.style.height !== height) frame.style.height = height;
	}

	/**
 * 测「自然高度」。
 *
 * 直接读 scrollHeight 不可靠：`height:100vh` / `min-height:100%` / `flex:1` 这类布局的
 * 内容高度反向依赖 iframe 自身高度，读到的是当前高度而不是内容想要的高度。
 *
 * 做法两步：
 *  1) 塌缩到 0 再读 —— 正常文档流的内容此时给出真实高度（embed-html 也是这么做的）。
 *  2) 结果为 0 说明内容依赖视口高度，改用参考高度 640 再读一次，让这类布局有个合理起点。
 * 读完全部还原，最终由 clampHeight 夹进 [minHeight, maxHeight]。
 */
	private measureNaturalHeight(frame: HTMLIFrameElement): number {
		const previous = frame.style.height;
		const doc = frame.contentDocument;
		if (!doc?.documentElement) return 0;

		const read = (): number => {
			const root = doc.documentElement;
			const body = doc.body;
			const values = [root.scrollHeight, root.offsetHeight, body?.scrollHeight ?? 0, body?.offsetHeight ?? 0];
			return values.reduce((max, value) => (Number.isFinite(value) && value > max ? value : max), 0);
		};

		let measured = 0;
		try {
			frame.style.height = "0px";
			measured = read();
			if (measured < REFERENCE_HEIGHT_PX / 8) {
				// 依赖视口高度的布局在 0 高度下测不出东西，换个参考高度再读
				frame.style.height = `${REFERENCE_HEIGHT_PX}px`;
				measured = read();
			}
		} finally {
			frame.style.height = previous;
		}
		return measured;
	}

	private observeResize(frame: HTMLIFrameElement): void {
		const RO = (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
		if (typeof RO !== "function") return;

		let doc: Document | null = null;
		try {
			doc = frame.contentDocument;
		} catch {
			doc = null;
		}
		if (!doc) return;

		this.resizeObserver?.disconnect();
		this.resizeObserver = new RO(() => {
			if (this.destroyed || this.frame !== frame) return;
			// 显式高度不需要跟随内容变化
			if (this.deps.size.height) return;
			this.measure(frame);
		});
		if (doc.documentElement) this.resizeObserver.observe(doc.documentElement);
		if (doc.body) this.resizeObserver.observe(doc.body);
	}

private applySizing(): void {
const width = this.deps.size.width ?? this.deps.settings.defaultWidth;
if (width) this.el.style.width = width;
this.contentEl.style.minHeight = this.deps.settings.minHeight;
this.contentEl.style.maxHeight = this.deps.settings.maxHeight;
// 降级时写死过 height:auto / maxHeight:none（见 showDegraded），回正常态必须复位，
// 否则 70vh 上限失效、残留的 auto 又和测高得到的 px 高度打架（Story 45）。
this.contentEl.style.height = "";
}

/** 设置变更后重排：外观与尺寸都按当前设置重算。 */
private applyAppearance(): void {
const style = this.el.style;
const appearance = this.deps.settings.appearance;
style.border = appearance.border;
style.borderRadius = appearance.radius;
style.padding = appearance.padding;
style.background = appearance.background;
}

	private bindGestures(): void {
		this.applyAppearance();

		// 单击不响应；双击外框展开（ADR-0008）
		let downAt: { x: number; y: number } | null = null;
		this.el.addEventListener("pointerdown", (event) => {
			downAt = { x: event.clientX, y: event.clientY };
		});
		this.el.addEventListener("dblclick", (event) => {
			if (downAt && Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y) > DRAG_CLICK_TOLERANCE) {
				return;
			}
			const target = event.target as HTMLElement | null;
			// 点在工具条按钮上不该展开
			if (target && target.closest(".html-frame-actions")) return;
			this.deps.onExpand(this);
		});
	}

	private buildActions(container: HTMLElement): void {
		const addButton = (icon: string, label: string, onClick: (event: MouseEvent) => void): HTMLElement => {
			const button = container.createEl("button", { cls: "html-frame-button" });
			button.setAttribute("aria-label", label);
			setTooltip(button, label);
			setIcon(button, icon);
			button.addEventListener("click", (event) => {
				event.stopPropagation();
				onClick(event);
			});
			return button;
		};

		addButton("refresh-cw", t("toolbar.refresh"), () => void this.refresh());

		if (this.deps.canEditSource) {
			addButton("pencil", t("toolbar.editSource"), () => this.openSource());
		}

		// 移动端没有 electron，也没有能打开本地 html 的系统入口，这个按钮点了只会没反应。
		if (Platform.isDesktopApp) {
			addButton("external-link", t("toolbar.openExternal"), () => this.openExternal());
		}

		addButton("more-horizontal", t("toolbar.more"), (event) => {
			const menu = new Menu();
			menu.addItem((item) =>
				item
					.setTitle(t("toolbar.copyPath"))
					.setIcon("clipboard")
					.onClick(() => void this.copyPath()),
			);
			menu.addItem((item) =>
				item
					.setTitle(t("toolbar.expand"))
					.setIcon("maximize")
					.onClick(() => this.deps.onExpand(this)),
			);
			menu.showAtMouseEvent(event);
		});

		this.fileNameEl.addEventListener("click", (event) => {
			event.stopPropagation();
			this.deps.onExpand(this);
		});
		this.fileNameEl.setAttribute("role", "button");
		this.fileNameEl.setAttribute("tabindex", "0");
		this.fileNameEl.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				this.deps.onExpand(this);
			}
		});
	}

	/** 打开 html 文件的源码。依赖扩展名注册；注册失败时按钮不出现。 */
	private openSource(): void {
		const resolved = this.resolve();
		if (!resolved) return;
		const leaf = this.deps.app.workspace.getLeaf(false);
		void leaf.openFile(resolved.file);
	}

	private openExternal(): void {
		const resolved = this.resolve();
		if (!resolved) return;
		const absolute = this.absolutePath(resolved.file);
		if (!absolute) {
			new Notice(t("notice.desktopOnly"));
			return;
		}
		const electron = this.getElectron();
		if (electron?.shell?.openPath) {
			void electron.shell.openPath(absolute);
			return;
		}
		// 移动端没有 electron，也没有可用的“系统浏览器”入口。
		// 静默无反应会被当成插件坏了，明确说一句。
		new Notice(t("notice.desktopOnly"));
	}

	private absolutePath(file: TFile): string | null {
		const adapter = this.deps.app.vault.adapter as unknown as { getBasePath?: () => string; basePath?: string };
		const base = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
		if (!base) return null;
		const sep = base.includes("\\") ? "\\" : "/";
		return `${base}${sep}${file.path.split("/").join(sep)}`;
	}

	private getElectron(): { shell?: { openPath: (p: string) => Promise<string> } } | null {
		const w = window as unknown as { require?: (id: string) => unknown };
		if (typeof w.require !== "function") return null;
		try {
			return w.require("electron") as { shell?: { openPath: (p: string) => Promise<string> } };
		} catch {
			return null;
		}
	}

	async copyPath(): Promise<boolean> {
		try {
			await navigator.clipboard.writeText(this.deps.path);
			new Notice(t("toolbar.copied"));
			return true;
		} catch {
			new Notice(t("notice.copyFailed"));
			return false;
		}
	}

	private showDegraded(message: string): void {
		this._errorMessage = message;
		this.setState("degraded");
		this.teardownFrame();
		this.clearContent();

		this.contentEl.style.height = "auto";
		this.contentEl.style.maxHeight = "none";

		const box = this.contentEl.createDiv({ cls: "html-frame-degraded" });
		box.createDiv({ cls: "html-frame-degraded-message", text: message });

		const actions = box.createDiv({ cls: "html-frame-degraded-actions" });
		const resolved = this.resolve();

		if (resolved) {
			// 两个按钮都依赖 electron：showInFolder 内部对非桌面直接 return，
			// shell.openPath 根本不存在。移动端只留「重试」，不给点了没反应的按钮。
			if (Platform.isDesktopApp) {
				const reveal = actions.createEl("button", { text: t("degraded.reveal") });
				reveal.addEventListener("click", () => {
					// showInFolder 在 App 上，不在 fileManager 上（obsidian.d.ts 未收录，asar 4061574 有实现）。
					const app = this.deps.app as unknown as { showInFolder?: (path: string) => void };
					app.showInFolder?.(resolved.file.path);
				});

				const open = actions.createEl("button", { text: t("degraded.openExternal") });
				open.addEventListener("click", () => this.openExternal());
			}
		}

		const retry = actions.createEl("button", { text: t("degraded.retry") });
		retry.addEventListener("click", () => void this.refresh());
	}

	private setState(state: CardState): void {
		this._state = state;
		this.el.setAttribute("data-html-frame-state", state);
	}

	private clearContent(): void {
		this.contentEl.empty();
	}

	private removeFrame(frame: HTMLIFrameElement): void {
		// 先置空 srcdoc 再移除，避免定时器/媒体继续跑（ADR-0010）
		frame.setAttribute("srcdoc", "");
		frame.remove();
	}

	private discardPendingFrame(): void {
		if (!this.pendingFrame) return;
		const frame = this.pendingFrame;
		this.pendingFrame = null;
		this.removeFrame(frame);
	}

	private teardownFrame(): void {
		this.resizeObserver?.disconnect();
		this.resizeObserver = null;
		this.frameAllowsScripts = false;
		this.builtDocument = "";
		if (this.frame) {
			this.removeFrame(this.frame);
			this.frame = null;
		}
	}

	destroy(): void {
		this.destroyed = true;
		this.lazyObserver?.disconnect();
		this.lazyObserver = null;
		this.discardPendingFrame();
		this.teardownFrame();
		this.el.remove();
	}
}

export interface RenderEmbedInput {
	app: App;
	settings: HtmlFrameSettings;
	path: string;
	sourcePath: string;
	size: SizeIntent;
	canEditSource: boolean;
	debug: (message: string) => void;
	onExpand: (card: HtmlFrameCard) => void;
	io?: CardDeps["io"];
}

/**
 * 接缝 A：给定一个嵌入引用，产出一张卡片。
 * 同步返回元素，内容异步填充。
 */
export function renderEmbed(input: RenderEmbedInput): HtmlFrameCard {
	const card = new HtmlFrameCard({
		app: input.app,
		settings: input.settings,
		path: input.path,
		sourcePath: input.sourcePath,
		size: input.size,
		canEditSource: input.canEditSource,
		debug: input.debug,
		onExpand: input.onExpand,
		io: input.io,
	});
	card.start();
	return card;
}
