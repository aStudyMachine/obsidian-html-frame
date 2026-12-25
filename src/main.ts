import { Notice, Plugin, TFile } from "obsidian";
import { createLivePreviewExtension } from "./live/view-plugin";
import { registerReadingView, restoreReadingView, teardownLivePreview, teardownReadingView } from "./live/postprocessor";
import { t } from "./i18n";
import { applyLanguage, DEFAULT_SETTINGS, HtmlFrameSettingTab, migrateSettings, type HtmlFrameSettings } from "./settings";
import { HtmlFrameCard } from "./render/card";
import { isScriptApproved, type ScriptRevision } from "./render/script-permission";
import { HtmlFrameViewerModal } from "./view/viewer";
import { CardSizeModal } from "./view/card-size";
import type { LocateCardSize } from "./live/card-size-source";
import type { EmbedRef } from "./parse/embed-ref";

const EMBED_HTML_ID = "embed-html";
const DEBOUNCE_MS = 300;

export default class HtmlFramePlugin extends Plugin {
	settings: HtmlFrameSettings = { ...DEFAULT_SETTINGS };
	/** 扩展名注册是否成功。失败时隐藏「编辑源码」入口。 */
	canEditSource = false;

	private cards = new Map<string, Set<HtmlFrameCard>>();
	private viewers = new Set<HtmlFrameViewerModal>();
	private settingsWrite = Promise.resolve();
	/** 按路径分别计时：共用一只 timer 时，A、B 在同窗口内各改一次只会刷到最后一个。 */
	private modifyTimers = new Map<string, number>();
	private conflictNoticed = false;

	async onload(): Promise<void> {
		await this.loadSettings();
		applyLanguage(this.settings);

		// 第一件事：扩展名占用探测。embed-html 已占用 html/htm 时直通注册会 throw 并让整个 onload 失败。
		this.canEditSource = this.tryRegisterExtensions();

		this.addSettingTab(new HtmlFrameSettingTab(this.app, this));

		registerReadingView(this);
		this.registerEditorExtension(createLivePreviewExtension(this));
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.pruneDetachedCards();
			}),
		);

		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (!(file instanceof TFile)) return;
				if (!/^html?$/i.test(file.extension)) return;
				this.invalidateScripts(file.path);
				this.scheduleRefresh(file.path);
			}),
		);

		// 恢复被删掉的文件只会触发 create，不会触发 modify。
		// 不监听它，降级卡片会一直停在那里直到重开笔记。
		this.registerEvent(
			this.app.vault.on("create", (file) => {
				if (!(file instanceof TFile)) return;
				if (!/^html?$/i.test(file.extension)) return;
				this.refreshPath(file.path);
			}),
		);

		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				if (!(file instanceof TFile)) return;
				this.invalidateScripts(file.path);
				this.refreshPath(file.path);
			}),
		);

		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				if (!(file instanceof TFile)) return;
				this.invalidateScripts(oldPath);
				this.invalidateScripts(file.path);
				// 两个方向都要刷：引用里写的是旧路径的卡片要重新解析，
				// 引用里写的是新路径的（改名后裸名正好命中）也要重新解析。
				this.refreshPath(oldPath);
				this.refreshPath(file.path);
			}),
		);

		this.registerEvent(
			this.app.workspace.on("css-change", () => {
				this.refreshAll();
			}),
		);

		this.watchPluginConflicts();

		this.app.workspace.onLayoutReady(() => {
			this.warnIfConflict();
			if (!this.canEditSource) new Notice(t("notice.extensionBusy"), 8000);
		});
	}

	/** 监听插件启停：Embed HTML 启用时撤下已有卡片，禁用后恢复接管。 */
	private watchPluginConflicts(): void {
		const plugins = (this.app as unknown as {
			plugins?: { on?: (name: string, callback: () => void) => unknown };
		}).plugins;
		if (typeof plugins?.on !== "function") return;
		const ref = plugins.on("change", () => {
			if (this.shouldRender()) {
				restoreReadingView(this);
				this.refreshAll();
				this.refreshEditors();
				return;
			}
			this.warnIfConflict();
			for (const viewer of this.viewers) viewer.close();
			this.viewers.clear();
			teardownLivePreview(activeDocument);
			for (const bucket of this.cards.values()) {
				for (const card of bucket) card.destroy();
			}
			this.cards.clear();
		});
		if (ref) this.registerEvent(ref as never);
	}

	/** 通知当前打开的编辑器重新扫描，恢复实时预览卡片。 */
	private refreshEditors(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view as unknown as {
				editor?: { refresh?: () => void };
				previewMode?: { rerender?: (full: boolean) => void };
			};
			view.previewMode?.rerender?.(true);
			view.editor?.refresh?.();
		});
	}
	onunload(): void {
		for (const viewer of this.viewers) viewer.close();
		this.viewers.clear();
		for (const timer of this.modifyTimers.values()) window.clearTimeout(timer);
		this.modifyTimers.clear();
		teardownReadingView();
		teardownLivePreview(activeDocument);
		for (const cards of this.cards.values()) {
			for (const card of cards) card.destroy();
		}
		this.cards.clear();
	}

	async loadSettings(): Promise<void> {
		this.settings = migrateSettings(await this.loadData());
	}

	saveSettings(): Promise<void> {
		const snapshot = structuredClone(this.settings);
		const write = this.settingsWrite.then(() => this.saveData(snapshot));
		this.settingsWrite = write.catch(() => undefined);
		return write;
	}

	async setAllowHtmlScripts(value: boolean): Promise<void> {
		this.settings.allowHtmlScripts = value;
		if (!value) {
			this.settings.approvedScriptFiles = {};
			for (const viewer of this.viewers) viewer.refreshScriptPermission();
			for (const bucket of this.cards.values()) {
				for (const card of bucket) card.revokeScriptPermission();
			}
		}
		await this.saveScriptSettings();
	}

	private enableScripts = (script: ScriptRevision): void => {
		if (!script.digest) {
			new Notice(t("scripts.unavailable"));
			return;
		}
		if (isScriptApproved(this.settings, script)) return;
		this.settings.allowHtmlScripts = true;
		this.settings.approvedScriptFiles = { ...this.settings.approvedScriptFiles, [script.path]: script.digest };
		for (const viewer of this.viewers) {
			if (viewer.scriptPath === script.path) viewer.refreshScriptPermission();
		}
		for (const bucket of this.cards.values()) {
			for (const card of bucket) {
				if (card.filePath === script.path) void card.refresh();
			}
		}
		void this.saveScriptSettings();
	};

	private async saveScriptSettings(): Promise<void> {
		try {
			await this.saveSettings();
		} catch (error) {
			this.debug(`保存脚本设置失败: ${String(error)}`);
			new Notice(t("scripts.saveFailed"));
		}
	}

	private invalidateScripts(path: string): void {
		if (Object.prototype.hasOwnProperty.call(this.settings.approvedScriptFiles, path)) {
			delete this.settings.approvedScriptFiles[path];
			void this.saveScriptSettings();
		}
		for (const viewer of this.viewers) {
			if (viewer.scriptPath === path) viewer.close();
		}
		for (const bucket of this.cards.values()) {
			for (const card of bucket) card.invalidateScripts(path);
		}
	}

	debug = (message: string): void => {
		if (this.settings.debug) console.debug(`[html-frame] ${message}`);
	};

	/**
	 * 是否接管渲染。
	 *
	 * 检测放在每次扫描时而不是 onload 缓存：用户中途禁用 Embed HTML 后，
	 * 重载笔记就能立刻恢复，不必重启 Obsidian。
	 *
	 * 为什么冲突时两条路径都不接管：两个渲染器抢同一个元素，谁先跑谁赢，
	 * 同一份笔记两次打开可能结果不同。宁可确定地不渲染，也不给不确定的渲染。
	 */
	shouldRender(): boolean {
		const plugins = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins;
		const enabled = plugins?.enabledPlugins;
		if (enabled && typeof enabled.has === "function" && enabled.has(EMBED_HTML_ID)) {
			return false;
		}
		return true;
	}

	/** 两条渲染路径共用的卡片工厂。 */
	createCard(ref: EmbedRef, sourcePath: string, locateSize?: LocateCardSize): HtmlFrameCard {
		const hashAt = ref.subpath.indexOf("#");
		const card = new HtmlFrameCard({
			app: this.app,
			settings: this.settings,
			path: ref.path,
			sourcePath,
			size: ref.size,
			anchor: hashAt >= 0 ? ref.subpath.slice(hashAt) : undefined,
			canEditSource: this.canEditSource,
			debug: this.debug,
			onEnableScripts: this.enableScripts,
			onExpand: (target) => this.openViewer(target),
			onResize: locateSize && (() => {
				const save = locateSize();
				if (!save) {
					new Notice(t("cardSize.unavailable"));
					return;
				}
				new CardSizeModal(this.app, ref.size, save).open();
			}),
		});
		this.track(card, sourcePath);
		// 不在这里 start()：卡片此刻还没进 DOM，IntersectionObserver 观察游离节点永不回调。
		// 由调用方插入 DOM 之后再调用 card.start()。
		return card;
	}

	/** 记录卡片归属，便于按文件路径或整篇刷新。 */
	track(card: HtmlFrameCard, sourcePath: string): void {
		let bucket = this.cards.get(sourcePath);
		if (!bucket) {
			bucket = new Set();
			this.cards.set(sourcePath, bucket);
		}
		bucket.add(card);
	}

	refreshPath(path: string): void {
		const affected: HtmlFrameCard[] = [];
		for (const bucket of this.cards.values()) {
			for (const card of bucket) {
				if (card.matches(path)) affected.push(card);
			}
		}
		for (const card of affected) void card.refresh();
	}

	refreshAll(): void {
		for (const bucket of this.cards.values()) {
			for (const card of bucket) void card.refresh();
		}
	}

	openViewer(card: HtmlFrameCard): void {
		// 文档还没构建好（懒挂载未触发 / 正在加载）时不弹空窗
		if (!card.document) {
			this.debug(`展开查看跳过：${card.path} 尚未构建文档`);
			return;
		}
		const viewer = new HtmlFrameViewerModal(this.app, {
			title: card.path,
			anchor: card.anchor,
			document: card.document,
			settings: this.settings,
			onEnableScripts: this.enableScripts,
			onClose: () => this.viewers.delete(viewer),
		});
		this.viewers.add(viewer);
		viewer.open();
	}

	/**
	 * 注册 html/htm → markdown 视图，让 `openFile` 以文本方式打开源码。
	 * 已被占用时返回 false，不抛错。
	 */
	private tryRegisterExtensions(): boolean {
		// Plugin.registerExtensions 内部转发给 app.viewRegistry.registerExtensions，
		// 且会自动登记卸载回调。注意 app.vault 上没有这个方法（asar 里无此成员）。
		try {
			this.registerExtensions(["html", "htm"], "markdown");
			return true;
		} catch (error) {
			// 典型：Attempting to register an existing file extension "html"（被 embed-html 占了）
			this.debug(`扩展名注册失败：${String(error)}`);
			return false;
		}
	}

	private warnIfConflict(): void {
		if (this.conflictNoticed) return;
		if (this.shouldRender()) return;
		this.conflictNoticed = true;
		new Notice(t("notice.conflict"), 10000);
	}

	private scheduleRefresh(path: string): void {
		const pending = this.modifyTimers.get(path);
		if (pending !== undefined) window.clearTimeout(pending);
		this.modifyTimers.set(
			path,
			window.setTimeout(() => {
				this.modifyTimers.delete(path);
				this.refreshPath(path);
			}, DEBOUNCE_MS),
		);
	}

	private pruneDetachedCards(): void {
		for (const [path, bucket] of this.cards) {
			for (const card of bucket) {
				if (card.el.isConnected) continue;
				// CodeMirror widget 或虚拟滚动 section 重新挂载时不会重跑 postProcess。
				// 先销毁卡片停掉脚本与监听；阅读视图会在原占位重新挂载时自动接管回来。
				card.destroy();
				bucket.delete(card);
			}
			if (bucket.size === 0) this.cards.delete(path);
		}
	}
}
