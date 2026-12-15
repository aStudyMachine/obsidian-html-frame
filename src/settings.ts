import { App, getLanguage, PluginSettingTab, Setting, SettingGroup, type ToggleComponent } from "obsidian";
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

interface CustomControl {
	row: Setting;
	input: HTMLInputElement;
	setValue: (value: string) => void;
}

interface PresetOptions {
	units: readonly Preset[];
	allowZero?: boolean;
}

/** 把 CSS 长度拆成数值与单位，无法解析时返回 null 由调用方保留原文本。 */
function parseLength(raw: string): { number: string; unit: string } | null {
	const match = raw.trim().match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(.*)$/);
	if (!match) return null;
	return { number: match[1], unit: match[2].trim().toLowerCase() };
}

export class HtmlFrameSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: HtmlFramePlugin) {
		super(app, plugin);
	}

	display(): void {
		this.containerEl.empty();
		const panel = this.containerEl.createDiv({ cls: "html-frame-settings" });

		const settings = this.plugin.settings;
		const general = this.addGroup(panel, "settings.general");
		const languageName = t("settings.language.name");
		new Setting(general).setName(languageName).addDropdown((dropdown) => {
			dropdown.selectEl.setAttribute("aria-label", languageName);
			dropdown.addOption("auto", t("settings.language.auto")).addOption("zh", "中文").addOption("en", "English");
			dropdown.setValue(settings.language).onChange(async (value) => {
				settings.language = value as HtmlFrameSettings["language"];
				applyLanguage(settings);
				this.display();
				await this.save();
			});
		});

		const cardSize = this.addGroup(panel, "settings.cardSize");
		this.addPreset(cardSize, "settings.defaultWidth", WIDTH_PRESETS, settings.defaultWidth, (value) => {
			settings.defaultWidth = value || DEFAULT_SETTINGS.defaultWidth;
			return this.save();
		}, { units: WIDTH_UNITS });
		this.addPreset(cardSize, "settings.maxHeight", HEIGHT_PRESETS, settings.maxHeight, (value) => {
			settings.maxHeight = value || DEFAULT_SETTINGS.maxHeight;
			return this.save();
		}, { units: HEIGHT_UNITS });
		this.addLength(cardSize, t("settings.minHeight.name"), settings.minHeight, PIXEL_UNITS, (value) => {
			settings.minHeight = value || DEFAULT_SETTINGS.minHeight;
			return this.save();
		}, { desc: t("settings.minHeight.desc") });

		const appearance = this.addGroup(panel, "settings.appearance");
		this.addAppearance(appearance);

		this.addRendering(panel);
		this.addAdvanced(panel);
	}

	private async save(refresh = true): Promise<void> {
		if (refresh) this.plugin.refreshAll();
		await this.plugin.saveSettings();
	}

	private addGroup(panel: HTMLElement, key: string): HTMLElement {
		return new SettingGroup(panel).setHeading(t(key)).listEl;
	}

	private addPreset(
		container: HTMLElement,
		key: string,
		presets: readonly Preset[],
		current: string,
		save: (value: string) => Promise<void>,
		options?: PresetOptions,
	): void {
		const name = t(`${key}.name`);
		const row = new Setting(container).setName(name);
		if (hasKey(`${key}.desc`)) row.setDesc(t(`${key}.desc`));

		const customName = t("settings.custom.name", { name });
		const customControl = options
			? this.addLength(container, customName, current, options.units, save, { allowZero: options.allowZero })
			: this.addText(container, customName, current, save);
		const { row: custom, input } = customControl;
		const selected = presets.some(([value]) => value === current) ? current : "custom";
		custom.settingEl.hidden = selected !== "custom";

		row.addDropdown((dropdown) => {
			dropdown.selectEl.setAttribute("aria-label", name);
			for (const [value, label] of presets) dropdown.addOption(value, t(label));
			dropdown.addOption("custom", t("settings.custom")).setValue(selected).onChange((value) => {
				custom.settingEl.hidden = value !== "custom";
				if (value === "custom") {
					input.focus();
					return;
				}
				customControl.setValue(value);
				return save(value);
			});
		});
	}

	private addAppearance(panel: HTMLElement): void {
		const settings = this.plugin.settings;
		const example = panel.createDiv({ cls: "html-frame-surface html-frame-settings-example" });
		const sample = example.createDiv({ cls: "html-frame-settings-example-content" });
		sample.createEl("strong", { text: t("settings.appearance.preview") });

		const appearanceName = t("settings.appearance.name");
		const row = new Setting(panel).setName(appearanceName);
		const custom = panel.createDiv({ cls: "html-frame-settings-subgroup" });
		const heading = custom.createDiv({ cls: "html-frame-settings-subgroup-heading" });
		heading.createSpan({ text: t("settings.appearance.custom") });
		heading.createSpan({ cls: "html-frame-settings-subgroup-desc", text: t("settings.appearance.custom.desc") });
		const appearance = settings.appearance;
		const hasOtherOverrides = Boolean(appearance.radius || appearance.padding || appearance.background);
		let legacyMode: NonNullable<HtmlFrameSettings["appearanceMode"]> = "theme";
		if (hasOtherOverrides || (appearance.border && appearance.border !== "none")) legacyMode = "custom";
		else if (appearance.border === "none") legacyMode = "borderless";
		const selected = settings.appearanceMode ?? legacyMode;
		custom.hidden = selected !== "custom";

		applyCardAppearance(example, settings);
		let customBuilt = false;
		const buildCustom = () => {
			if (customBuilt) return;
			customBuilt = true;
			this.addCustomAppearance(custom, example);
		};
		if (!custom.hidden) buildCustom();

		row.addDropdown((dropdown) => {
			dropdown.selectEl.setAttribute("aria-label", appearanceName);
			dropdown
				.addOption("theme", t("settings.appearance.theme"))
				.addOption("borderless", t("settings.appearance.borderless"))
				.addOption("custom", t("settings.custom"))
				.setValue(selected)
				.onChange((value) => {
					settings.appearanceMode = value as HtmlFrameSettings["appearanceMode"];
					custom.hidden = value !== "custom";
					applyCardAppearance(example, settings);
					if (!custom.hidden) buildCustom();
					return this.save();
				});
		});
	}

	private addCustomAppearance(container: HTMLElement, example: HTMLElement): void {
		const settings = this.plugin.settings;
		const appearance = settings.appearance;
		const save = () => {
			applyCardAppearance(example, settings);
			return this.save();
		};
		const borderName = t("settings.appearance.border");
		const borderRow = new Setting(container).setName(borderName);
		const radiusKey = "settings.appearance.radius";
		const paddingKey = "settings.appearance.padding";
		this.addPreset(container, radiusKey, RADIUS_PRESETS, appearance.radius, (value) => {
			appearance.radius = value;
			return save();
		}, { units: PIXEL_UNITS, allowZero: true });
		this.addPreset(container, paddingKey, PADDING_PRESETS, appearance.padding, (value) => {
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
		picker.value = this.backgroundPickerValue(example);
		picker.addEventListener("input", () => {
			example.style.background = picker.value;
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
			picker.value = this.backgroundPickerValue(example);
			return saved;
		};
	}

	private backgroundPickerValue(example: HTMLElement): string {
		const color = example.ownerDocument.defaultView?.getComputedStyle(example).backgroundColor;
		const channels = color?.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
		return channels ? `#${channels.slice(1).map((channel) => Number(channel).toString(16).padStart(2, "0")).join("")}` : "#dce5f5";
	}

	private addRendering(panel: HTMLElement): void {
		const rendering = this.addGroup(panel, "settings.rendering");
		const settings = this.plugin.settings;
		const scriptName = t("settings.allowHtmlScripts.name");
		new Setting(rendering).setName(scriptName).setDesc(t("settings.allowHtmlScripts.desc")).addToggle((toggle) => {
			toggle.toggleEl.setAttribute("aria-label", scriptName);
			toggle.setValue(settings.allowHtmlScripts).onChange((value) => this.plugin.setAllowHtmlScripts(value));
		});

		const toolbarName = t("settings.autoHideToolbar.name");
		new Setting(rendering).setName(toolbarName).setDesc(t("settings.autoHideToolbar.desc")).addToggle((toggle) => {
			toggle.toggleEl.setAttribute("aria-label", toolbarName);
			toggle.setValue(settings.autoHideToolbar).onChange((value) => {
				settings.autoHideToolbar = value;
				return this.save();
			});
		});

		const lazyName = t("settings.lazyMount.name");
		new Setting(rendering).setName(lazyName).setDesc(t("settings.lazyMount.desc")).addToggle((toggle) => {
			toggle.toggleEl.setAttribute("aria-label", lazyName);
			toggle.setValue(settings.lazyMount).onChange((value) => {
				settings.lazyMount = value;
				return this.save();
			});
		});
	}

	private addAdvanced(panel: HTMLElement): void {
		const advanced = panel.createEl("details", { cls: "html-frame-settings-details html-frame-settings-section" });
		advanced.createEl("summary", { cls: "setting-item", text: t("settings.advanced") });
		const settings = this.plugin.settings;
		const sizeName = t("settings.maxFileSize.name");
		const sizeRow = new Setting(advanced).setName(sizeName).setDesc(t("settings.maxFileSize.desc"));
		const { row: sizeInputRow, input: sizeInput } = this.addText(advanced, t("settings.maxFileSize.mb"), String(settings.maxFileSize / MB || DEFAULT_LIMIT_MB), (value) => {
			const bytes = Math.round(Number(value) * MB);
			if (!Number.isFinite(bytes) || bytes <= 0) {
				sizeInput.value = String(settings.maxFileSize / MB);
				return Promise.resolve();
			}
			settings.maxFileSize = bytes;
			return this.save();
		});
		sizeInput.type = "number";
		sizeInput.min = String(1 / MB);
		sizeInput.step = "any";
		const inputRow = sizeInputRow.settingEl;
		inputRow.hidden = !settings.maxFileSize;
		sizeRow.addDropdown((dropdown) => {
			dropdown.selectEl.setAttribute("aria-label", sizeName);
			dropdown.addOption("unlimited", t("settings.maxFileSize.unlimited")).addOption("limited", t("settings.maxFileSize.limited"));
			dropdown.setValue(settings.maxFileSize ? "limited" : "unlimited").onChange((value) => {
				inputRow.hidden = value === "unlimited";
				const bytes = Math.round(Number(sizeInput.value) * MB);
				settings.maxFileSize = inputRow.hidden ? 0 : Number.isFinite(bytes) && bytes > 0 ? bytes : DEFAULT_LIMIT_MB * MB;
				if (!inputRow.hidden) sizeInput.focus();
				return this.save();
			});
		});

		const debugName = t("settings.debug.name");
		new Setting(advanced).setName(debugName).setDesc(t("settings.debug.desc")).addToggle((toggle) => {
			toggle.toggleEl.setAttribute("aria-label", debugName);
			toggle.setValue(settings.debug).onChange((value) => {
				settings.debug = value;
				return this.save(false);
			});
		});

		new Setting(advanced)
			.setName(t("agentSkill.title"))
			.setDesc(t("agentSkill.description"))
			.addButton((button) => {
				button.setButtonText(t("agentSkill.open"));
				button.onClick(() => new AgentSkillModal(this.app).open());
			});
	}

	private addText(
		container: HTMLElement,
		name: string,
		current: string,
		save: (value: string) => Promise<void>,
		desc = "",
	): CustomControl {
		let input!: HTMLInputElement;
		const row = new Setting(container).setName(name).setDesc(desc).addText((text) => {
			input = text.setValue(current).inputEl;
			input.setAttribute("aria-label", name);
			input.addEventListener("change", () => void save(input.value.trim()));
		});
		return { row, input, setValue: (value) => { input.value = value; } };
	}

	private addLength(
		container: HTMLElement,
		name: string,
		current: string,
		units: readonly Preset[],
		save: (value: string) => Promise<void>,
		options: { desc?: string; allowZero?: boolean } = {},
	): CustomControl {
		const parsed = parseLength(current);
		if (current.trim() !== "" && !parsed) {
			return this.addText(container, name, current, save, options.desc ?? "");
		}

		const defaultUnit = units[0][0];
		const initialNumber = parsed?.number ?? "";
		const initialUnit = parsed?.unit || defaultUnit;
		const row = new Setting(container).setName(name).setDesc(options.desc ?? "");
		const wrap = row.controlEl.createDiv({ cls: "html-frame-settings-length" });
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
		return { row, input, setValue };
	}
}
