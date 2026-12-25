import { App, Menu, Notice, Platform, TFile, setIcon, setTooltip } from "obsidian";
import type { HtmlFrameSettings } from "../settings";
import { t } from "../i18n";
import { applyCardAppearance } from "./appearance";
import { buildFrameDocument, FRAME_SANDBOX } from "./iframe";
import { identifyScriptRevision, isScriptApproved, SCRIPT_FRAME_SANDBOX, showScriptPrompt, type RenderedDocument, type ScriptRevision } from "./script-permission";
import { clampHeight, resolveLengthToPx } from "./measure";
import { splitSubpath, type SizeIntent } from "../parse/embed-ref";
import { resolveEmbedFile } from "../io/resolve-file";
import { readHtmlFile, type ReadResult } from "../io/read-html";
import { getElectron, toFileUrl, writeClipboard } from "../io/electron";
import { createResourceLoader } from "../io/resource";

export const CARD_CLASS = "html-frame-card";
export const CARD_PATH_ATTR = "data-html-frame-path";

/** 卡片的状态。测试与插件都用它判断当前形态。 */
export type CardState = "loading" | "ready" | "degraded";

/** 塌缩测高失败时的参考高度（px）。 */
const REFERENCE_HEIGHT_PX = 640;

/** 加载完成后滚动到嵌入引用里的 # 锚点。 */
export function scrollToAnchor(frame: HTMLIFrameElement, anchor: string): void {
	const raw = anchor.startsWith("#") ? anchor.slice(1) : anchor;
	if (!raw) return;
	let decoded = raw;
	try {
		decoded = decodeURIComponent(raw);
	} catch {
		decoded = raw;
	}
	try {
		const doc = frame.contentDocument;
		if (!doc) return;
		const target = doc.getElementById(decoded)
			?? doc.getElementsByName(decoded)[0]
			?? (decoded !== raw ? doc.getElementById(raw) : null);
		const scrollIntoView = (target as { scrollIntoView?: (options?: ScrollIntoViewOptions) => void } | null)?.scrollIntoView;
		if (typeof scrollIntoView === "function") scrollIntoView.call(target, { block: "start" });
	} catch {
		// 跨源或文档尚未就绪时忽略，不影响卡片其余功能。
	}
}

export interface CardDeps {
	app: App;
	settings: HtmlFrameSettings;
	/** 引用里写的库内路径。 */
	path: string;
	/** 宿主笔记路径，用于解析相对引用。 */
	sourcePath: string;
	/** 尺寸意图。 */
	size: SizeIntent;
	/** 可选的 # 锚点（含 #）。 */
	anchor?: string;
	/** 是否提供「编辑源码」入口（扩展名被占用时关闭）。 */
	canEditSource: boolean;
	debug: (message: string) => void;
	/** 展开查看的回调，由插件弹 Modal。 */
	onExpand: (card: HtmlFrameCard) => void;
	onEnableScripts?: (script: ScriptRevision) => void;
	onResize?: () => void;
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
	private readonly surfaceEl: HTMLElement;
	private readonly contentEl: HTMLElement;

	private frame: HTMLIFrameElement | null = null;
	private pendingFrame: HTMLIFrameElement | null = null;
	private loadId = 0;
	private resizeObserver: ResizeObserver | null = null;
	private resizeRaf: number | null = null;
	private readonly actionButtons: { el: HTMLElement; labelKey: string }[] = [];
	private lazyObserver: IntersectionObserver | null = null;
	private mounted = false;
	private destroyed = false;
	private builtDocument: RenderedDocument | null = null;
	private scriptPrompt: HTMLElement | null = null;
	/**
	 * 最近一次解析到的库内全路径。
	 *
	 * 笔记里常写成 `![[a.html]]`（只有文件名），而 vault 事件给的是全路径，
	 * 归到卡片上必须用这个值比对，否则删除/改名/恢复都命中不了。
	 */
	private resolvedPath = "";

	private _state: CardState = "loading";
	private _errorMessage = "";

	/** 当前显示的文档与脚本授权标识，展开查看器可以直接复用。 */
	get document(): RenderedDocument | null {
		return this.builtDocument;
	}

	constructor(deps: CardDeps) {
		// 防御直接传入带 `#` / `?` 的 path：卡片属性、文件名、matches、复制路径一律用纯路径。
		const hashAt = deps.path.indexOf("#");
		const anchor = deps.anchor ?? (hashAt >= 0 ? deps.path.slice(hashAt) : undefined);
		this.deps = { ...deps, path: splitSubpath(deps.path).path, anchor };

		this.el = createDiv(CARD_CLASS);
		this.el.setAttribute(CARD_PATH_ATTR, this.deps.path);
		this.el.setAttribute("role", "group");

		const toolbarEl = this.el.createDiv({ cls: "html-frame-toolbar" });
		toolbarEl.createDiv({ cls: "html-frame-filename", text: this.deps.path });
		const actionsEl = toolbarEl.createDiv({ cls: "html-frame-actions" });

		this.buildActions(actionsEl);

		this.surfaceEl = this.el.createDiv({ cls: "html-frame-surface" });
		this.contentEl = this.surfaceEl.createDiv({ cls: "html-frame-content" });

		// 打印时用文字替代 iframe（ADR-0009 的打印说明）
		const printNote = this.surfaceEl.createDiv({ cls: "html-frame-print-note", text: t("print.placeholder") });
		printNote.setAttribute("aria-hidden", "true");

		this.applySizing();
		this.applyAppearance();
		this.setState("loading");
		this.contentEl.createDiv({ cls: "html-frame-loading", text: "…" });
	}

	get state(): CardState {
		return this._state;
	}

	get errorMessage(): string {
		return this._errorMessage;
	}

	/** 嵌入引用里的锚点（含 #），没有则为 undefined。 */
	get anchor(): string | undefined {
		return this.deps.anchor;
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

	/** 宿主复用嵌入节点时，沿用当前 iframe 并应用更新后的尺寸。 */
	setSize(size: SizeIntent): void {
		if (size.width === this.deps.size.width && size.height === this.deps.size.height) return;
		this.deps.size = size;
		this.applyWidth();
		if (this.frame) {
			const approved = this.frame.getAttribute("sandbox") === SCRIPT_FRAME_SANDBOX;
			this.applyHeight(this.frame, this.initialHeightPx(approved));
			if (!approved) this.measure(this.frame);
		}
	}

	/** 宿主复用卡片时更新锚点；已加载的页面立即滚动。 */
	setAnchor(anchor: string | undefined): void {
		if (anchor === this.deps.anchor) return;
		this.deps.anchor = anchor;
		if (anchor && this.frame) scrollToAnchor(this.frame, anchor);
	}

	/** 首次挂载：决定立即加载还是懒挂载。 */
	start(): void {
		const lazy = this.deps.settings.lazyMount;
		const win = this.el.ownerDocument.defaultView ?? window;
		const IO = (win as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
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

	/** 重新读文件并渲染。用于手动刷新、文件变更、设置变更。 */
	async refresh(): Promise<void> {
		if (this.destroyed) return;
		this.mounted = true;
		this.lazyObserver?.disconnect();
		this.lazyObserver = null;
		const loadId = ++this.loadId;
		this.discardPendingFrame();
		if (this.frame?.getAttribute("sandbox") === SCRIPT_FRAME_SANDBOX
			&& !isScriptApproved(this.deps.settings, this.builtDocument?.script ?? null)) this.teardownFrame();
		// 设置可能变了：宽度、高度上限、最小高度、外观都要按当前值重算
		this.applySizing();
		this.applyAppearance();
		this.updateLabels();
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

	/** vault 文件变化时，停止执行旧版本并撤下其授权入口。 */
	invalidateScripts(path: string): void {
		if (this.resolvedPath === path) {
			this.loadId++;
			this.discardPendingFrame();
		}
		if (this.builtDocument?.script?.path !== path) return;
		this.scriptPrompt?.remove();
		this.scriptPrompt = null;
		if (this.frame?.getAttribute("sandbox") === SCRIPT_FRAME_SANDBOX) this.teardownFrame();
		else this.builtDocument = null;
	}

	/** 关闭脚本开关时只刷新已加载或正在加载脚本的卡片。 */
	revokeScriptPermission(): void {
		if (this.frame?.getAttribute("sandbox") === SCRIPT_FRAME_SANDBOX
			|| this.pendingFrame?.getAttribute("sandbox") === SCRIPT_FRAME_SANDBOX) void this.refresh();
	}

	private async load(loadId: number): Promise<void> {
		const resolved = this.resolve();
		if (!resolved) {
			// 解析不到时保留上一次的解析结果：文件被删后重建同路径文件，仍能对上。
			this.showDegraded(t("degraded.notFound", { path: this.deps.path }));
			return;
		}

		const { file, resourcePath } = resolved;
		const resolvedPath = file.path;
		this.resolvedPath = resolvedPath;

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
		let needsScripts = false;
		try {
			doc = await buildFrameDocument(result.text, {
				resourcePath,
				fetchText: this.deps.io?.fetchText ?? createResourceLoader(this.deps.app, resourcePath, file.path),
				onError: (message) => this.deps.debug(message),
				onScriptDetected: () => { needsScripts = true; },
			});
		} catch (error) {
			if (this.destroyed || loadId !== this.loadId) return;
			this.deps.debug(`构建文档失败 ${this.deps.path}: ${String(error)}`);
			this.showDegraded(t("degraded.readFailed", { path: this.deps.path }));
			return;
		}

		let script: ScriptRevision | null = null;
		if (needsScripts) {
			try {
				script = await identifyScriptRevision(resolvedPath, result.text);
			} catch (error) {
				this.deps.debug(`无法计算脚本授权摘要 ${file.path}: ${String(error)}`);
				script = { path: resolvedPath, digest: "" };
			}
		}
		if (this.destroyed || loadId !== this.loadId) return;
		this.renderFrame({ html: doc, script });
	}

	private renderFrame(doc: RenderedDocument): void {
		// 替换前停止旧脚本，避免两份页面同时运行。
		if (this.frame?.getAttribute("sandbox") === SCRIPT_FRAME_SANDBOX) this.teardownFrame();
		const approved = isScriptApproved(this.deps.settings, doc.script);
		const pending = Boolean(this.frame);
		if (!pending) this.clearContent();

		this.contentEl.createEl("iframe", {
			cls: pending ? "html-frame-iframe html-frame-iframe-pending" : "html-frame-iframe",
		}, (el) => {
			if (pending) {
				el.inert = true;
				this.pendingFrame = el;
			} else {
				this.frame = el;
				this.builtDocument = doc;
			}
			// ADR-0011：sandbox 必须通过属性设置，走 innerHTML 会被 DOMPurify 摘掉 allow-same-origin。
			el.setAttribute("sandbox", approved ? SCRIPT_FRAME_SANDBOX : FRAME_SANDBOX);
			el.setAttribute("title", this.deps.path);
			this.applyHeight(el, this.initialHeightPx(approved));
			el.setAttribute("srcdoc", doc.html);
			el.addEventListener("load", () => {
				if (this.destroyed || (this.pendingFrame !== el && this.frame !== el)) return;
				if (approved) this.applyHeight(el, this.initialHeightPx(true));
				else this.measure(el);
				if (this.deps.anchor) scrollToAnchor(el, this.deps.anchor);
				if (this.pendingFrame === el) {
					this.teardownFrame();
					this.pendingFrame = null;
					this.frame = el;
					this.builtDocument = doc;
					el.classList.remove("html-frame-iframe-pending");
					el.inert = false;
					this.updateScriptPrompt(doc, approved);
				}
				if (!approved) this.observeResize(el);
			}, { once: true });
		});

		if (pending) {
			// 旧 iframe 继续占据正常布局，新 iframe 在相同宽度下加载和测高。
			return;
		}
		this.updateScriptPrompt(doc, approved);
		this.setState("ready");
	}

	private updateScriptPrompt(doc: RenderedDocument, approved: boolean): void {
		this.scriptPrompt?.remove();
		this.scriptPrompt = null;
		const enable = this.deps.onEnableScripts;
		if (doc.script && !approved && enable) {
			this.scriptPrompt = showScriptPrompt(this.surfaceEl, doc.script, (script) => {
				if (!this.destroyed && this.builtDocument === doc) enable(script);
			});
			this.surfaceEl.insertBefore(this.scriptPrompt, this.contentEl);
		}
	}

	/** 显式高度优先。隔离源的 iframe 无法测高，直接使用卡片高度上限。 */
	private initialHeightPx(approved = false): number {
		const explicit = this.deps.size.height;
		if (explicit) {
			const px = resolveLengthToPx(explicit, this.viewport());
			if (px !== null) return px;
		}
		const minPx = resolveLengthToPx(this.deps.settings.minHeight, this.viewport());
		if (approved) {
			const maxPx = resolveLengthToPx(this.deps.settings.maxHeight, this.viewport());
			return Math.max(minPx ?? 120, maxPx ?? REFERENCE_HEIGHT_PX);
		}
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
	 * 测量内容高度。先把 iframe 高度设为 0，避免读到上一次的可用高度。
	 * 读数低于参考高度的八分之一时，按参考高度补测一次，兼顾依赖视口高度的布局。
	 * 测完还原原高度，由调用方按设置的上下限夹取。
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
			this.applyHeight(frame, 0);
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
		const win = frame.ownerDocument.defaultView ?? window;
		const RO = (win as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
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
			// 连续回调合并到下一帧，避免反复强制布局。
			if (this.resizeRaf !== null) return;
			const raf = win.requestAnimationFrame?.bind(win);
			if (typeof raf !== "function") {
				this.measure(frame);
				return;
			}
			this.resizeRaf = raf(() => {
				this.resizeRaf = null;
				if (this.destroyed || this.frame !== frame) return;
				this.measure(frame);
			});
		});
		if (doc.documentElement) this.resizeObserver.observe(doc.documentElement);
		if (doc.body) this.resizeObserver.observe(doc.body);
	}

	private applyWidth(): void {
		this.el.style.width = this.deps.size.width ?? this.deps.settings.defaultWidth;
	}

	private applySizing(): void {
		this.applyWidth();
		this.contentEl.style.minHeight = this.deps.settings.minHeight;
		this.contentEl.style.maxHeight = this.deps.settings.maxHeight;
	}

	private applyAppearance(): void {
		this.el.classList.toggle("html-frame-toolbar-auto-hide", this.deps.settings.autoHideToolbar);
		applyCardAppearance(this.surfaceEl, this.deps.settings);
	}

	private buildActions(container: HTMLElement): void {
		const addButton = (icon: string, labelKey: string, onClick: (event: MouseEvent) => void): HTMLElement => {
			const button = container.createEl("button", { cls: "html-frame-button" });
			const label = t(labelKey);
			button.setAttribute("aria-label", label);
			setTooltip(button, label);
			setIcon(button, icon);
			this.actionButtons.push({ el: button, labelKey });
			button.addEventListener("click", (event) => {
				event.stopPropagation();
				onClick(event);
			});
			return button;
		};

		// 移动端没有 electron，也没有能打开本地 html 的系统入口，这个按钮点了只会没反应。
		if (Platform.isDesktopApp) {
			addButton("external-link", "toolbar.openExternal", () => this.openExternal());
		}

		addButton("maximize", "toolbar.expand", () => this.deps.onExpand(this));
		const resize = this.deps.onResize;
		if (resize) addButton("scaling", "toolbar.cardSize", resize);
		addButton("more-horizontal", "toolbar.more", (event) => {
			const menu = new Menu();
			menu.addItem((item) =>
				item
					.setTitle(t("toolbar.refresh"))
					.setIcon("refresh-cw")
					.onClick(() => void this.refresh()),
			);
			if (this.deps.canEditSource) {
				menu.addItem((item) =>
					item
						.setTitle(t("toolbar.editSource"))
						.setIcon("pencil")
						.onClick(() => this.openSource()),
				);
			}
			menu.addItem((item) =>
				item
					.setTitle(t("toolbar.copyPath"))
					.setIcon("clipboard")
					.onClick(() => void this.copyPath()),
			);
			menu.showAtMouseEvent(event);
		});
	}

	/** 语言切换后刷新已创建按钮的无障碍标签与提示。 */
	private updateLabels(): void {
		for (const { el, labelKey } of this.actionButtons) {
			const label = t(labelKey);
			el.setAttribute("aria-label", label);
			setTooltip(el, label);
		}
	}

	/** 打开 html 文件的源码。依赖扩展名注册；注册失败时隐藏菜单项。 */
	private openSource(): void {
		const resolved = this.resolve();
		if (!resolved) return;
		const leaf = this.deps.app.workspace.getLeaf(false);
		// mode 为 source 时仍可能使用实时预览；source 为 true 才显示原始源码。
		void leaf.openFile(resolved.file, { state: { mode: "source", source: true } });
	}

	private openExternal(): void {
		const resolved = this.resolve();
		if (!resolved) return;
		const absolute = this.absolutePath(resolved.file);
		if (!absolute) {
			new Notice(t("notice.desktopOnly"));
			return;
		}
		const electron = getElectron();
		// 优先用系统默认浏览器打开 file:// URL；openPath 走默认关联程序，可能仍落回编辑器。
		if (electron?.shell?.openExternal) {
			void electron.shell.openExternal(toFileUrl(absolute));
			return;
		}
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

	async copyPath(): Promise<boolean> {
		if (writeClipboard(this.deps.path)) {
			new Notice(t("toolbar.copied"));
			return true;
		}
		new Notice(t("notice.copyFailed"));
		return false;
	}

	private showDegraded(message: string): void {
		this._errorMessage = message;
		this.setState("degraded");
		this.teardownFrame();
		this.clearContent();

		this.contentEl.style.removeProperty("max-height");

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
		if (this.resizeRaf !== null) {
			const win = this.el.ownerDocument.defaultView ?? window;
			win.cancelAnimationFrame?.(this.resizeRaf);
			this.resizeRaf = null;
		}
		this.builtDocument = null;
		this.scriptPrompt?.remove();
		this.scriptPrompt = null;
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

