import {
	App,
	getLanguage,
	PluginSettingTab,
	Setting,
	type SettingDefinition,
	type SettingDefinitionItem,
	type ToggleComponent,
} from "obsidian";
import type HtmlFramePlugin from "./main";
import { applyCardAppearance } from "./render/appearance";
import { hasKey, t, resolveLanguage, setLanguage, type Lang } from "./i18n";
import { AgentSkillModal } from "./view/agent-skill";

export interface HtmlFrameSettings {
	/** 卡片高度上限，CSS 长度。超出内部滚动。 */
	maxHeight: string;
	/** 未指定宽度时的默认宽度。 */
	defaultWidth: string;
	/** 首帧占位最小高度。 */
	minHeight: string;
	/** 滚动到视口附近再挂载。 */
	lazyMount: boolean;
	autoHideToolbar: boolean;
	allowHtmlScripts: boolean;
	/** 按库内路径记录已确认的 HTML 内容摘要。 */
	approvedScriptFiles: Record<string, string>;
	/** auto = 跟随 Obsidian。 */
	language: "auto" | Lang;
	/** 控制台输出渲染细节。 */
	debug: boolean;
	/** 未设置外观模式时沿用旧版本的 CSS 值。 */
	appearanceMode?: "theme" | "borderless" | "custom";
	/** 自定义卡片外观，空串 = 继承主题。 */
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
	lazyMount: true,
	autoHideToolbar: false,
	allowHtmlScripts: false,
	approvedScriptFiles: {},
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
	const allowHtmlScripts = input.allowHtmlScripts === true;
	const approvals = input.approvedScriptFiles;
	const approvedScriptFiles = allowHtmlScripts && approvals && typeof approvals === "object" && !Array.isArray(approvals)
		? Object.fromEntries(Object.entries(approvals).filter(([path, digest]) => /\.html?$/i.test(path)
			&& typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest)))
		: {};

	return {
		maxHeight: str(input.maxHeight, DEFAULT_SETTINGS.maxHeight),
		defaultWidth: str(input.defaultWidth, DEFAULT_SETTINGS.defaultWidth),
		minHeight: str(input.minHeight, DEFAULT_SETTINGS.minHeight),
		lazyMount: typeof input.lazyMount === "boolean" ? input.lazyMount : DEFAULT_SETTINGS.lazyMount,
		autoHideToolbar: typeof input.autoHideToolbar === "boolean" ? input.autoHideToolbar : DEFAULT_SETTINGS.autoHideToolbar,
		allowHtmlScripts,
		approvedScriptFiles,
		language:
			input.language === "zh" || input.language === "en" || input.language === "auto"
				? input.language
				: DEFAULT_SETTINGS.language,
		debug: typeof input.debug === "boolean" ? input.debug : DEFAULT_SETTINGS.debug,
		...(input.appearanceMode === "theme" || input.appearanceMode === "borderless" || input.appearanceMode === "custom"
			? { appearanceMode: input.appearanceMode }
			: {}),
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

export function applyLanguage(settings: HtmlFrameSettings): Lang {
	const lang = settings.language === "auto" ? resolveLanguage(getLanguage()) : settings.language;
	setLanguage(lang);
	return lang;
}

type Preset = readonly [value: string, labelKey: string];

const HEIGHT_PRESETS: readonly Preset[] = [
	["45vh", "settings.maxHeight.compact"],
	[DEFAULT_SETTINGS.maxHeight, "settings.maxHeight.standard"],
	["90vh", "settings.maxHeight.tall"],
];
const WIDTH_PRESETS: readonly Preset[] = [
	[DEFAULT_SETTINGS.defaultWidth, "settings.defaultWidth.full"],
	["80%", "settings.defaultWidth.narrow"],
];
const RADIUS_PRESETS: readonly Preset[] = [
	["", "settings.appearance.theme"],
	["0px", "settings.appearance.radius.square"],
	["8px", "settings.appearance.radius.soft"],
	["16px", "settings.appearance.radius.round"],
];
const PADDING_PRESETS: readonly Preset[] = [
	["", "settings.appearance.theme"],
	["0px", "settings.appearance.padding.none"],
	["8px", "settings.appearance.padding.small"],
	["16px", "settings.appearance.padding.large"],
];
const WIDTH_UNITS: readonly Preset[] = [
	["%", "cardSize.widthPercent"],
	["px", "cardSize.pixels"],
];
const HEIGHT_UNITS: readonly Preset[] = [
	["vh", "cardSize.heightPercent"],
	["px", "cardSize.pixels"],
];
const PIXEL_UNITS: readonly Preset[] = [["px", "cardSize.pixels"]];
const MB = 1_000_000;
const DEFAULT_LIMIT_MB = 10;

/** 把 CSS 长度拆成数值与单位，无法解析时返回 null 由调用方保留原文本。 */
function parseLength(raw: string): { number: string; unit: string } | null {
	const match = raw.trim().match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(.*)$/);
	if (!match) return null;
	return { number: match[1], unit: match[2].trim().toLowerCase() };
}

interface LengthOptions {
	desc?: string;
	allowZero?: boolean;
}

interface LengthControl {
	input: HTMLInputElement;
	setValue: (value: string) => void;
}

/**
 * 设置页。
 *
 * 用 Obsidian 1.13+ 的声明式设置 API（`getSettingDefinitions()`）渲染，
 * 这样每一项都能被 Obsidian 的设置搜索找到。
 */
export class HtmlFrameSettingTab extends PluginSettingTab {
	/** 外观预览元素。 */
	private previewEl: HTMLElement | null = null;
	/** 卡片尺寸的自定义输入框，键为设置键。 */
	private customInputs = new Map<string, LengthControl>();
	/** 文件大小上限输入框。 */
	private limitInput: HTMLInputElement | null = null;
	/** 用户选了“自定义”但还没填值的设置键。 */
	private pendingCustom = new Set<string>();
	/** 自定义尺寸行，键为设置键。 */
	private customRows = new Map<string, HTMLElement>();
	/** 外观自定义子面板。 */
	private customSubgroup: HTMLElement | null = null;
	/** 文件大小上限所在行。 */
	private limitRow: HTMLElement | null = null;

	constructor(app: App, private plugin: HtmlFramePlugin) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		// 声明式渲染时分组直接挂在 containerEl 上，补一个类名给样式用。
		this.containerEl?.addClass?.("html-frame-settings");
		return [
			{
				type: "group",
				heading: t("settings.general"),
				items: [this.languageDefinition()],
			},
			{
				type: "group",
				heading: t("settings.cardSize"),
				items: [
					this.presetDefinition("settings.defaultWidth", WIDTH_PRESETS, (value) => {
						this.plugin.settings.defaultWidth = value || DEFAULT_SETTINGS.defaultWidth;
						void this.save();
					}),
					this.customPresetDefinition("settings.defaultWidth", WIDTH_PRESETS, WIDTH_UNITS, (value) => {
						this.plugin.settings.defaultWidth = value || DEFAULT_SETTINGS.defaultWidth;
						void this.save();
					}),
					this.presetDefinition("settings.maxHeight", HEIGHT_PRESETS, (value) => {
						this.plugin.settings.maxHeight = value || DEFAULT_SETTINGS.maxHeight;
						void this.save();
					}),
					this.customPresetDefinition("settings.maxHeight", HEIGHT_PRESETS, HEIGHT_UNITS, (value) => {
						this.plugin.settings.maxHeight = value || DEFAULT_SETTINGS.maxHeight;
						void this.save();
					}),
					this.minHeightDefinition(),
				],
			},
			{
				type: "group",
				heading: t("settings.appearance"),
				items: [this.previewDefinition(), this.appearanceModeDefinition(), this.customAppearanceDefinition()],
			},
			{
				type: "group",
				heading: t("settings.rendering"),
				items: [this.allowHtmlScriptsDefinition(), this.autoHideToolbarDefinition(), this.lazyMountDefinition()],
			},
			{
				type: "group",
				heading: t("settings.advanced"),
				items: [
					this.fileSizeDefinition(),
					this.fileSizeLimitDefinition(),
					this.debugDefinition(),
					this.agentSkillDefinition(),
				],
			},
		];
	}

	private async save(refresh = true): Promise<void> {
		if (refresh) this.plugin.refreshAll();
		await this.plugin.saveSettings();
	}

	/** 通用：界面语言。 */
	private languageDefinition(): SettingDefinition {
		const name = t("settings.language.name");
		return {
			name,
			render: (setting) => {
				setting.addDropdown((dropdown) => {
					dropdown.selectEl.setAttribute("aria-label", name);
					dropdown.addOption("auto", t("settings.language.auto")).addOption("zh", "中文").addOption("en", "English");
					dropdown.setValue(this.plugin.settings.language).onChange(async (value) => {
						this.plugin.settings.language = value as HtmlFrameSettings["language"];
						applyLanguage(this.plugin.settings);
						await this.save();
						this.update();
					});
				});
			},
		};
	}

	/** 卡片尺寸：预设下拉行。 */
	private presetDefinition(
		key: string,
		presets: readonly Preset[],
		apply: (value: string) => void,
	): SettingDefinition {
		const name = t(`${key}.name`);
		return {
			name,
			...(hasKey(`${key}.desc`) ? { desc: t(`${key}.desc`) } : {}),
			render: (setting) => {
				const selected = this.presetSelection(key, presets);
				setting.addDropdown((dropdown) => {
					dropdown.selectEl.setAttribute("aria-label", name);
					for (const [value, label] of presets) dropdown.addOption(value, t(label));
					dropdown.addOption("custom", t("settings.custom")).setValue(selected).onChange((value) => {
						if (value === "custom") {
							this.pendingCustom.add(key);
							const row = this.customRows.get(key);
							if (row) row.hidden = false;
							this.customInputs.get(key)?.input.focus();
							return;
						}
						this.pendingCustom.delete(key);
						const row = this.customRows.get(key);
						if (row) row.hidden = true;
						this.customInputs.get(key)?.setValue(value);
						apply(value);
					});
				});
			},
		};
	}

	/** 卡片尺寸：自定义行，只在选中“自定义”时显示。 */
	private customPresetDefinition(
		key: string,
		presets: readonly Preset[],
		units: readonly Preset[],
		apply: (value: string) => void,
	): SettingDefinition {
		const name = t("settings.custom.name", { name: t(`${key}.name`) });
		return {
			name,
			render: (setting) => {
				const control = this.buildLengthControl(
					setting.controlEl,
					name,
					this.presetValue(key),
					units,
					(value) => {
						apply(value);
						return Promise.resolve();
					},
				);
				this.customInputs.set(key, control);
				this.customRows.set(key, setting.settingEl);
				setting.settingEl.hidden = !this.isCustom(key, presets);
			},
		};
	}

	/** 卡片尺寸：最小高度。 */
	private minHeightDefinition(): SettingDefinition {
		const name = t("settings.minHeight.name");
		return {
			name,
			desc: t("settings.minHeight.desc"),
			render: (setting) => {
				this.buildLengthControl(
					setting.controlEl,
					name,
					this.plugin.settings.minHeight,
					PIXEL_UNITS,
					(value) => {
						this.plugin.settings.minHeight = value || DEFAULT_SETTINGS.minHeight;
						return this.save();
					},
				);
			},
		};
	}

	/** 卡片外观：预览。 */
	private previewDefinition(): SettingDefinition {
		return {
			name: t("settings.appearance.preview"),
			render: (setting) => {
				setting.settingEl.empty();
				setting.settingEl.classList.add("html-frame-settings-preview-row");
				const example = setting.settingEl.createDiv({ cls: "html-frame-surface html-frame-settings-example" });
				const sample = example.createDiv({ cls: "html-frame-settings-example-content" });
				sample.createEl("strong", { text: t("settings.appearance.preview") });
				this.previewEl = example;
				applyCardAppearance(example, this.plugin.settings);
			},
		};
	}

	/** 卡片外观：外观模式。 */
	private appearanceModeDefinition(): SettingDefinition {
		const name = t("settings.appearance.name");
		return {
			name,
			render: (setting) => {
				setting.addDropdown((dropdown) => {
					dropdown.selectEl.setAttribute("aria-label", name);
					dropdown
						.addOption("theme", t("settings.appearance.theme"))
						.addOption("borderless", t("settings.appearance.borderless"))
						.addOption("custom", t("settings.custom"))
						.setValue(this.appearanceMode())
						.onChange(async (value) => {
							this.plugin.settings.appearanceMode = value as HtmlFrameSettings["appearanceMode"];
							if (this.customSubgroup) this.customSubgroup.hidden = value !== "custom";
							if (this.previewEl) applyCardAppearance(this.previewEl, this.plugin.settings);
							await this.save();
						});
				});
			},
		};
	}

	/** 卡片外观：自定义子面板。 */
	private customAppearanceDefinition(): SettingDefinition {
		return {
			name: t("settings.appearance.custom"),
			desc: t("settings.appearance.custom.desc"),
			aliases: ["border", "radius", "padding", "background", "css"],
			render: (setting) => {
				setting.settingEl.empty();
				setting.settingEl.classList.add("html-frame-settings-subgroup-host");
				const custom = setting.settingEl.createDiv({ cls: "html-frame-settings-subgroup" });
				const heading = custom.createDiv({ cls: "html-frame-settings-subgroup-heading" });
				heading.createSpan({ text: t("settings.appearance.custom") });
				heading.createSpan({ cls: "html-frame-settings-subgroup-desc", text: t("settings.appearance.custom.desc") });
				this.addCustomAppearance(custom);
				this.customSubgroup = custom;
				custom.hidden = this.appearanceMode() !== "custom";
			},
		};
	}

	/** 渲染与交互：允许 HTML 脚本。 */
	private allowHtmlScriptsDefinition(): SettingDefinition {
		const name = t("settings.allowHtmlScripts.name");
		return {
			name,
			desc: t("settings.allowHtmlScripts.desc"),
			render: (setting) => {
				setting.addToggle((toggle) => {
					toggle.toggleEl.setAttribute("aria-label", name);
					toggle.setValue(this.plugin.settings.allowHtmlScripts).onChange((value) => {
						void this.plugin.setAllowHtmlScripts(value);
					});
				});
			},
		};
	}

	/** 渲染与交互：自动隐藏工具条。 */
	private autoHideToolbarDefinition(): SettingDefinition {
		const name = t("settings.autoHideToolbar.name");
		return {
			name,
			desc: t("settings.autoHideToolbar.desc"),
			render: (setting) => {
				setting.addToggle((toggle) => {
					toggle.toggleEl.setAttribute("aria-label", name);
					toggle.setValue(this.plugin.settings.autoHideToolbar).onChange((value) => {
						this.plugin.settings.autoHideToolbar = value;
						void this.save();
					});
				});
			},
		};
	}

	/** 渲染与交互：滚动到附近再加载。 */
	private lazyMountDefinition(): SettingDefinition {
		const name = t("settings.lazyMount.name");
		return {
			name,
			desc: t("settings.lazyMount.desc"),
			render: (setting) => {
				setting.addToggle((toggle) => {
					toggle.toggleEl.setAttribute("aria-label", name);
					toggle.setValue(this.plugin.settings.lazyMount).onChange((value) => {
						this.plugin.settings.lazyMount = value;
						void this.save();
					});
				});
			},
		};
	}

	/** 进阶：文件大小上限的选择方式。 */
	private fileSizeDefinition(): SettingDefinition {
		const name = t("settings.maxFileSize.name");
		return {
			name,
			desc: t("settings.maxFileSize.desc"),
			render: (setting) => {
				setting.addDropdown((dropdown) => {
					dropdown.selectEl.setAttribute("aria-label", name);
					dropdown.addOption("unlimited", t("settings.maxFileSize.unlimited")).addOption("limited", t("settings.maxFileSize.limited"));
					dropdown.setValue(this.plugin.settings.maxFileSize ? "limited" : "unlimited").onChange(async (value) => {
						const bytes = Math.round(Number(this.limitInput?.value || DEFAULT_LIMIT_MB) * MB);
						this.plugin.settings.maxFileSize = value === "unlimited"
							? 0
							: Number.isFinite(bytes) && bytes > 0 ? bytes : DEFAULT_LIMIT_MB * MB;
						if (this.limitRow) this.limitRow.hidden = value === "unlimited";
						await this.save();
						if (value !== "unlimited") this.limitInput?.focus();
					});
				});
			},
		};
	}

	/** 进阶：文件大小上限的 MB 数值。 */
	private fileSizeLimitDefinition(): SettingDefinition {
		const name = t("settings.maxFileSize.mb");
		return {
			name,
			render: (setting) => {
				setting.addText((text) => {
					const input = text.setValue(String(this.plugin.settings.maxFileSize / MB || DEFAULT_LIMIT_MB)).inputEl;
					input.setAttribute("aria-label", name);
					input.type = "number";
					input.min = String(1 / MB);
					input.step = "any";
					this.limitInput = input;
					input.addEventListener("change", () => {
						const bytes = Math.round(Number(input.value) * MB);
						if (!Number.isFinite(bytes) || bytes <= 0) {
							input.value = String(this.plugin.settings.maxFileSize / MB);
							return;
						}
						this.plugin.settings.maxFileSize = bytes;
						void this.save();
					});
				});
				this.limitRow = setting.settingEl;
				setting.settingEl.hidden = !this.plugin.settings.maxFileSize;
			},
		};
	}

	/** 进阶：调试日志。 */
	private debugDefinition(): SettingDefinition {
		const name = t("settings.debug.name");
		return {
			name,
			desc: t("settings.debug.desc"),
			render: (setting) => {
				setting.addToggle((toggle) => {
					toggle.toggleEl.setAttribute("aria-label", name);
					toggle.setValue(this.plugin.settings.debug).onChange((value) => {
						this.plugin.settings.debug = value;
						void this.save(false);
					});
				});
			},
		};
	}

	/** 进阶：安装维护 Skill。 */
	private agentSkillDefinition(): SettingDefinition {
		return {
			name: t("agentSkill.title"),
			desc: t("agentSkill.description"),
			render: (setting) => {
				setting.addButton((button) => {
					button.setButtonText(t("agentSkill.open"));
					button.onClick(() => new AgentSkillModal(this.app).open());
				});
			},
		};
	}

	/** 自定义外观面板内容。 */
	private addCustomAppearance(container: HTMLElement): void {
		const appearance = this.plugin.settings.appearance;
		const save = () => {
			if (this.previewEl) applyCardAppearance(this.previewEl, this.plugin.settings);
			return this.save();
		};
		const borderName = t("settings.appearance.border");
		const borderRow = new Setting(container).setName(borderName);
		this.addPreset(container, "settings.appearance.radius", RADIUS_PRESETS, appearance.radius, (value) => {
			appearance.radius = value;
			return save();
		}, { units: PIXEL_UNITS, allowZero: true });
		this.addPreset(container, "settings.appearance.padding", PADDING_PRESETS, appearance.padding, (value) => {
			appearance.padding = value;
			return save();
		}, { units: PIXEL_UNITS, allowZero: true });

		const backgroundName = t("settings.appearance.background");
		const backgroundRow = new Setting(container).setName(backgroundName);
		const css = container.createEl("details", { cls: "html-frame-settings-details" });
		// 设置面板的 Tab 导航只遍历设置项及其控件。
		css.createEl("summary", { cls: "setting-item", text: t("settings.appearance.css") });
		const { input: borderCss } = this.addText(css, t("settings.custom.name", { name: borderName }), appearance.border, (value) => {
			appearance.border = value;
			return changed();
		});
		const { input: backgroundCss } = this.addText(css, t("settings.custom.name", { name: backgroundName }), appearance.background, (value) => {
			appearance.background = value;
			return changed();
		});

		let borderToggle!: ToggleComponent;
		borderRow.addToggle((toggle) => {
			borderToggle = toggle;
			toggle.toggleEl.setAttribute("aria-label", borderName);
			toggle.setValue(appearance.border !== "none").onChange((value) => {
				appearance.border = value ? "" : "none";
				return changed();
			});
		});

		const picker = backgroundRow.controlEl.createEl("input", { attr: { type: "color", "aria-label": backgroundName } });
		picker.value = this.backgroundPickerValue();
		picker.addEventListener("input", () => {
			if (this.previewEl) this.previewEl.style.background = picker.value;
		});
		picker.addEventListener("change", () => {
			appearance.background = picker.value;
			void changed();
		});
		backgroundRow.addButton((button) => {
			button.setButtonText(t("settings.appearance.resetBackground")).onClick(() => {
				appearance.background = "";
				return changed();
			});
		});

		const changed = () => {
			borderToggle.setValue(appearance.border !== "none");
			borderCss.value = appearance.border;
			backgroundCss.value = appearance.background;
			const saved = save();
			picker.value = this.backgroundPickerValue();
			return saved;
		};
	}

	/** 自定义外观面板里的预设 + 自定义两行。 */
	private addPreset(
		container: HTMLElement,
		key: string,
		presets: readonly Preset[],
		current: string,
		save: (value: string) => Promise<void>,
		options: { units: readonly Preset[]; allowZero?: boolean },
	): void {
		const name = t(`${key}.name`);
		const row = new Setting(container).setName(name);
		if (hasKey(`${key}.desc`)) row.setDesc(t(`${key}.desc`));
		const customName = t("settings.custom.name", { name });
		const custom = this.addLength(container, customName, current, options.units, save, { allowZero: options.allowZero });
		const selected = presets.some(([value]) => value === current) ? current : "custom";
		custom.row.settingEl.hidden = selected !== "custom";
		row.addDropdown((dropdown) => {
			dropdown.selectEl.setAttribute("aria-label", name);
			for (const [value, label] of presets) dropdown.addOption(value, t(label));
			dropdown.addOption("custom", t("settings.custom")).setValue(selected).onChange((value) => {
				custom.row.settingEl.hidden = value !== "custom";
				if (value === "custom") {
					custom.input.focus();
					return;
				}
				custom.setValue(value);
				return save(value);
			});
		});
	}

	/** 自定义面板里的一行文本输入。 */
	private addText(
		container: HTMLElement,
		name: string,
		current: string,
		save: (value: string) => Promise<void>,
		desc = "",
	): LengthControl & { row: Setting } {
		let input!: HTMLInputElement;
		const row = new Setting(container).setName(name).setDesc(desc).addText((text) => {
			input = text.setValue(current).inputEl;
			input.setAttribute("aria-label", name);
			input.addEventListener("change", () => void save(input.value.trim()));
		});
		return { row, input, setValue: (value) => { input.value = value; } };
	}

	/** 自定义面板里的一行长度输入。 */
	private addLength(
		container: HTMLElement,
		name: string,
		current: string,
		units: readonly Preset[],
		save: (value: string) => Promise<void>,
		options: LengthOptions = {},
	): LengthControl & { row: Setting } {
		const parsed = parseLength(current);
		if (current.trim() !== "" && !parsed) {
			return this.addText(container, name, current, save, options.desc ?? "");
		}
		const row = new Setting(container).setName(name).setDesc(options.desc ?? "");
		const control = this.buildLengthControl(row.controlEl, name, current, units, save, options);
		return { row, input: control.input, setValue: control.setValue };
	}

	/** 在给定容器里生成长度输入控件（数字输入 + 可选单位）。 */
	private buildLengthControl(
		controlEl: HTMLElement,
		name: string,
		current: string,
		units: readonly Preset[],
		save: (value: string) => Promise<void>,
		options: LengthOptions = {},
	): LengthControl {
		const parsed = parseLength(current);
		const defaultUnit = units[0][0];
		const initialNumber = parsed?.number ?? "";
		const initialUnit = parsed?.unit || defaultUnit;
		const wrap = controlEl.createDiv({ cls: "html-frame-settings-length" });
		const input = wrap.createEl("input", {
			attr: {
				type: "number",
				inputmode: "decimal",
				step: "any",
				min: "0",
				"aria-label": name,
			},
		});
		input.value = initialNumber;

		const knownUnits = units.map(([value]) => value);
		const showUnitSelect = units.length > 1 || !knownUnits.includes(initialUnit);
		let unitSelect: HTMLSelectElement | null = null;
		if (showUnitSelect) {
			unitSelect = wrap.createEl("select", {
				cls: "dropdown html-frame-settings-unit",
				attr: { "aria-label": t("cardSize.unit", { name }) },
			});
			for (const [value, label] of units) {
				const option = unitSelect.createEl("option", { text: t(label) });
				option.value = value;
			}
			if (!knownUnits.includes(initialUnit)) {
				const option = unitSelect.createEl("option", { text: t("cardSize.existingUnit", { unit: initialUnit }) });
				option.value = initialUnit;
			}
			unitSelect.value = initialUnit;
		} else {
			wrap.createSpan({ cls: "html-frame-settings-unit", text: initialUnit });
		}

		let lastNumber = initialNumber;
		let lastUnit = initialUnit;
		const commit = () => {
			const number = Number(input.value);
			const valid = input.value.trim() !== "" && Number.isFinite(number)
				&& (options.allowZero ? number >= 0 : number > 0);
			if (!valid) {
				input.value = lastNumber;
				if (unitSelect) unitSelect.value = lastUnit;
				return Promise.resolve();
			}
			lastNumber = String(number);
			lastUnit = unitSelect?.value ?? initialUnit;
			return save(`${number}${lastUnit}`);
		};
		input.addEventListener("change", () => void commit());
		unitSelect?.addEventListener("change", () => void commit());

		const setValue = (value: string) => {
			const raw = value.trim();
			if (raw === "") {
				input.value = "";
				return;
			}
			const next = parseLength(raw);
			if (!next) return;
			input.value = next.number;
			lastNumber = next.number;
			if (unitSelect) {
				const unit = next.unit || defaultUnit;
				if (!Array.from(unitSelect.options).some((option) => option.value === unit)) {
					const option = unitSelect.createEl("option", { text: t("cardSize.existingUnit", { unit }) });
					option.value = unit;
				}
				unitSelect.value = unit;
				lastUnit = unit;
			}
		};
		return { input, setValue };
	}

	/** 外观模式：优先用显式设置，否则按旧值推断。 */
	private appearanceMode(): "theme" | "borderless" | "custom" {
		const settings = this.plugin.settings;
		if (settings.appearanceMode) return settings.appearanceMode;
		const appearance = settings.appearance;
		const hasOtherOverrides = Boolean(appearance.radius || appearance.padding || appearance.background);
		if (hasOtherOverrides || (appearance.border && appearance.border !== "none")) return "custom";
		if (appearance.border === "none") return "borderless";
		return "theme";
	}

	/** 卡片尺寸预设的当前取值。 */
	private presetValue(key: string): string {
		if (key === "settings.defaultWidth") return this.plugin.settings.defaultWidth;
		if (key === "settings.maxHeight") return this.plugin.settings.maxHeight;
		return "";
	}

	/** 卡片尺寸预设的选中项：命中预设用预设值，否则视为自定义。 */
	private presetSelection(key: string, presets: readonly Preset[]): string {
		if (this.pendingCustom.has(key)) return "custom";
		const current = this.presetValue(key);
		return presets.some(([value]) => value === current) ? current : "custom";
	}

	/** 是否处于自定义模式：用户刚选了“自定义”，或当前值不在预设里。 */
	private isCustom(key: string, presets: readonly Preset[]): boolean {
		if (this.pendingCustom.has(key)) return true;
		const current = this.presetValue(key);
		return !presets.some(([value]) => value === current);
	}

	private backgroundPickerValue(): string {
		const color = this.previewEl?.ownerDocument.defaultView?.getComputedStyle(this.previewEl).backgroundColor;
		const channels = color?.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
		return channels ? `#${channels.slice(1).map((channel) => Number(channel).toString(16).padStart(2, "0")).join("")}` : "#dce5f5";
	}
}
