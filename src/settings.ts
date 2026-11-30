import { App, PluginSettingTab, Setting } from "obsidian";
import type HtmlFramePlugin from "./main";
import { t, resolveLanguage, setLanguage, type Lang } from "./i18n";

export interface HtmlFrameSettings {
	/** 卡片高度上限，CSS 长度。超出内部滚动。 */
	maxHeight: string;
	/** 未指定宽度时的默认宽度。 */
	defaultWidth: string;
	/** 首帧占位最小高度。 */
	minHeight: string;
	/** 允许 HTML 内的 script 执行。默认关。 */
	allowScripts: boolean;
	/** 滚动到视口附近再挂载。 */
	lazyMount: boolean;
	/** auto = 跟随 Obsidian。 */
	language: "auto" | Lang;
	/** 控制台输出渲染细节。 */
	debug: boolean;
	/** 卡片外观，空串 = 继承主题。 */
	appearance: {
		border: string;
		radius: string;
		padding: string;
		background: string;
	};
	/** 超过该字节数跳过渲染，0 = 不限制。 */
	maxFileSize: number;
}

export const DEFAULT_SETTINGS: HtmlFrameSettings = {
	maxHeight: "70vh",
	defaultWidth: "100%",
	minHeight: "120px",
	allowScripts: false,
	lazyMount: true,
	language: "auto",
	debug: false,
	appearance: {
		border: "",
		radius: "",
		padding: "",
		background: "",
	},
	maxFileSize: 0,
};

/**
 * 把任意来源的 data.json 补成完整设置。
 * 每个字段单独校验，坏字段退回默认值，不整份丢弃。
 */
export function migrateSettings(raw: unknown): HtmlFrameSettings {
	const input = (raw && typeof raw === "object" ? raw : {}) as Partial<HtmlFrameSettings> & Record<string, unknown>;
	const str = (value: unknown, fallback: string): string =>
		typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;

	const appearanceRaw = (input.appearance && typeof input.appearance === "object" ? input.appearance : {}) as Record<string, unknown>;

	return {
		maxHeight: str(input.maxHeight, DEFAULT_SETTINGS.maxHeight),
		defaultWidth: str(input.defaultWidth, DEFAULT_SETTINGS.defaultWidth),
		minHeight: str(input.minHeight, DEFAULT_SETTINGS.minHeight),
		allowScripts: typeof input.allowScripts === "boolean" ? input.allowScripts : DEFAULT_SETTINGS.allowScripts,
		lazyMount: typeof input.lazyMount === "boolean" ? input.lazyMount : DEFAULT_SETTINGS.lazyMount,
		language:
			input.language === "zh" || input.language === "en" || input.language === "auto"
				? input.language
				: DEFAULT_SETTINGS.language,
		debug: typeof input.debug === "boolean" ? input.debug : DEFAULT_SETTINGS.debug,
		appearance: {
			border: typeof appearanceRaw.border === "string" ? appearanceRaw.border.trim() : "",
			radius: typeof appearanceRaw.radius === "string" ? appearanceRaw.radius.trim() : "",
			padding: typeof appearanceRaw.padding === "string" ? appearanceRaw.padding.trim() : "",
			background: typeof appearanceRaw.background === "string" ? appearanceRaw.background.trim() : "",
		},
		maxFileSize:
			typeof input.maxFileSize === "number" && Number.isFinite(input.maxFileSize) && input.maxFileSize >= 0
				? Math.floor(input.maxFileSize)
				: DEFAULT_SETTINGS.maxFileSize,
	};
}

export function applyLanguage(app: App, settings: HtmlFrameSettings): Lang {
	const lang = settings.language === "auto" ? resolveLanguage((app as unknown as { locale?: string }).locale) : settings.language;
	setLanguage(lang);
	return lang;
}

export class HtmlFrameSettingTab extends PluginSettingTab {
	private plugin: HtmlFramePlugin;

	constructor(app: App, plugin: HtmlFramePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.createEl("h2", { text: t("settings.heading") });

		new Setting(containerEl)
			.setName(t("settings.maxHeight.name"))
			.setDesc(t("settings.maxHeight.desc"))
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.maxHeight)
					.setValue(this.plugin.settings.maxHeight)
					.onChange(async (value) => {
						this.plugin.settings.maxHeight = value.trim() || DEFAULT_SETTINGS.maxHeight;
						await this.plugin.saveSettings();
						this.plugin.refreshAll();
					}),
			);

		new Setting(containerEl)
			.setName(t("settings.defaultWidth.name"))
			.setDesc(t("settings.defaultWidth.desc"))
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.defaultWidth)
					.setValue(this.plugin.settings.defaultWidth)
					.onChange(async (value) => {
						this.plugin.settings.defaultWidth = value.trim() || DEFAULT_SETTINGS.defaultWidth;
						await this.plugin.saveSettings();
						this.plugin.refreshAll();
					}),
			);

		new Setting(containerEl)
			.setName(t("settings.minHeight.name"))
			.setDesc(t("settings.minHeight.desc"))
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.minHeight)
					.setValue(this.plugin.settings.minHeight)
					.onChange(async (value) => {
						this.plugin.settings.minHeight = value.trim() || DEFAULT_SETTINGS.minHeight;
						await this.plugin.saveSettings();
						this.plugin.refreshAll();
					}),
			);

		new Setting(containerEl)
			.setName(t("settings.allowScripts.name"))
			.setDesc(t("settings.allowScripts.desc"))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.allowScripts).onChange(async (value) => {
					this.plugin.settings.allowScripts = value;
					await this.plugin.saveSettings();
					this.plugin.refreshAll();
					this.display();
				}),
			);

		if (this.plugin.settings.allowScripts) {
			containerEl.createEl("p", {
				text: t("settings.allowScripts.warning"),
				cls: "html-frame-settings-warning",
			});
		}

		new Setting(containerEl)
			.setName(t("settings.lazyMount.name"))
			.setDesc(t("settings.lazyMount.desc"))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.lazyMount).onChange(async (value) => {
					this.plugin.settings.lazyMount = value;
					await this.plugin.saveSettings();
					this.plugin.refreshAll();
				}),
			);

		containerEl.createEl("h3", { text: t("settings.appearance.name") });
		containerEl.createEl("p", { text: t("settings.appearance.desc"), cls: "setting-item-description" });

		const appearanceFields: Array<["border" | "radius" | "padding" | "background", string]> = [
			["border", "settings.appearance.border"],
			["radius", "settings.appearance.radius"],
			["padding", "settings.appearance.padding"],
			["background", "settings.appearance.background"],
		];
		for (const [key, labelKey] of appearanceFields) {
			new Setting(containerEl).setName(t(labelKey)).addText((text) =>
				text.setValue(this.plugin.settings.appearance[key]).onChange(async (value) => {
					this.plugin.settings.appearance[key] = value.trim();
					await this.plugin.saveSettings();
					this.plugin.refreshAll();
				}),
			);
		}

		new Setting(containerEl)
			.setName(t("settings.maxFileSize.name"))
			.setDesc(t("settings.maxFileSize.desc"))
			.addText((text) =>
				text.setValue(String(this.plugin.settings.maxFileSize)).onChange(async (value) => {
					const parsed = Number(value.trim());
					this.plugin.settings.maxFileSize = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
					await this.plugin.saveSettings();
					this.plugin.refreshAll();
				}),
			);

		new Setting(containerEl)
			.setName(t("settings.language.name"))
			.setDesc(t("settings.language.desc"))
			.addDropdown((dropdown) =>
				dropdown
					.addOption("auto", t("settings.language.auto"))
					.addOption("zh", "中文")
					.addOption("en", "English")
					.setValue(this.plugin.settings.language)
					.onChange(async (value) => {
						this.plugin.settings.language = value as HtmlFrameSettings["language"];
						await this.plugin.saveSettings();
						applyLanguage(this.app, this.plugin.settings);
						this.plugin.refreshAll();
						this.display();
					}),
			);

		new Setting(containerEl)
			.setName(t("settings.debug.name"))
			.setDesc(t("settings.debug.desc"))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.debug).onChange(async (value) => {
					this.plugin.settings.debug = value;
					await this.plugin.saveSettings();
				}),
			);
	}
}
