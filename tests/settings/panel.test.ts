// @vitest-environment jsdom
/** 设置页渲染和不同平台的控件行为。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import { installDomHelpers } from "../fixtures/dom";
import { applyLanguage, HtmlFrameSettingTab, DEFAULT_SETTINGS, type HtmlFrameSettings } from "../../src/settings";
import { setLanguage, t } from "../../src/i18n";

interface Harness {
	tab: HtmlFrameSettingTab;
	containerEl: HTMLElement;
	settings: HtmlFrameSettings;
	saveSettings: ReturnType<typeof vi.fn>;
}

function makeTab(overrides: Partial<HtmlFrameSettings> = {}): Harness {
	const settings: HtmlFrameSettings = {
		...DEFAULT_SETTINGS,
		...overrides,
		appearance: { ...DEFAULT_SETTINGS.appearance, ...overrides.appearance },
	};
	const saveSettings = vi.fn(async () => undefined);
	const plugin = {
		settings,
		saveSettings,
		refreshAll: vi.fn(),
	};
	const containerEl = document.createElement("div");
	document.body.appendChild(containerEl);
	const tab = new HtmlFrameSettingTab({} as never, plugin as never);
	(tab as unknown as { containerEl: HTMLElement }).containerEl = containerEl;
	(tab as unknown as { app: unknown }).app = {};
	tab.update();

	return {
		tab,
		containerEl,
		settings,
		saveSettings,
	};
}

beforeEach(() => {
	installDomHelpers();
	document.body.innerHTML = "";
	Platform.isDesktop = true;
	Platform.isMobile = false;
	Platform.isDesktopApp = true;
	Platform.isMobileApp = false;
});

afterEach(() => {
	setLanguage("zh");
	document.body.innerHTML = "";
	Platform.isDesktop = true;
	Platform.isMobile = false;
	Platform.isDesktopApp = true;
	Platform.isMobileApp = false;
});

it("重复 update 不叠加控件", () => {
	const { tab, containerEl } = makeTab();
	const firstCount = containerEl.children.length;
	expect(firstCount).toBe(5);
	tab.update();
	expect(containerEl.children.length).toBe(firstCount);
});

it("设置按用途分组，进阶只放低频设置", () => {
	const { containerEl } = makeTab();
	const headings = Array.from(containerEl.querySelectorAll(".setting-item-heading"));
	expect(headings.map((heading) => heading.textContent)).toEqual([
		t("settings.general"), t("settings.cardSize"), t("settings.appearance"), t("settings.rendering"), t("settings.advanced"),
	]);
	const [general, cardSize, appearance, rendering, advanced] = headings.map((heading) => heading.parentElement!);
	expect(general.querySelector(`[aria-label="${t("settings.language.name")}"]`)).not.toBeNull();
	expect(cardSize.querySelector(`[aria-label="${t("settings.minHeight.name")}"]`)).not.toBeNull();
	expect(cardSize.querySelector(`[aria-label="${t("settings.maxHeight.name")}"]`)).not.toBeNull();
	expect(appearance.querySelector(`[aria-label="${t("settings.appearance.name")}"]`)).not.toBeNull();
	expect(appearance.querySelector(".html-frame-settings-example")).not.toBeNull();
	expect(rendering.querySelector(`[aria-label="${t("settings.allowHtmlScripts.name")}"]`)).not.toBeNull();
	expect(rendering.querySelector(`[aria-label="${t("settings.lazyMount.name")}"]`)).not.toBeNull();
	expect(rendering.querySelector(`[aria-label="${t("settings.autoHideToolbar.name")}"]`)).not.toBeNull();
	expect(advanced.querySelector(`[aria-label="${t("settings.maxFileSize.name")}"]`)).not.toBeNull();
	expect(advanced.querySelector(`[aria-label="${t("settings.debug.name")}"]`)).not.toBeNull();
	expect(advanced.querySelector("button")?.textContent).toBe(t("agentSkill.open"));
});

describe("设置页：预设与已有自定义值", () => {
	const select = (container: HTMLElement, key: string) =>
		container.querySelector<HTMLSelectElement>(`select[aria-label="${t(key)}"]`)!;
	const change = (control: HTMLSelectElement | HTMLInputElement, value: string) => {
		control.value = value;
		control.dispatchEvent(new Event("change"));
	};

	it("已有尺寸和 CSS 保持原值，选择预设才改写", () => {
		const appearance = { border: "2px dashed red", radius: "11px", padding: "1em", background: "navy" };
		const { containerEl, saveSettings, settings } = makeTab({ maxHeight: "610px", defaultWidth: "75%", appearance });
		const height = select(containerEl, "settings.maxHeight.name");
		const width = select(containerEl, "settings.defaultWidth.name");
		expect(height.value).toBe("custom");
		expect(width.value).toBe("custom");
		expect(select(containerEl, "settings.appearance.name").value).toBe("custom");
		expect(settings).toMatchObject({ maxHeight: "610px", defaultWidth: "75%", appearance });
		expect(saveSettings).not.toHaveBeenCalled();

		change(height, "45vh");
		change(width, "80%");
		expect(settings).toMatchObject({ maxHeight: "45vh", defaultWidth: "80%", appearance });
		expect(saveSettings).toHaveBeenCalledTimes(2);
	});

	it("自定义样式收进外观模式下的子面板", () => {
		const { containerEl } = makeTab();
		const subgroup = containerEl.querySelector<HTMLElement>(".html-frame-settings-subgroup")!;
		expect(subgroup.hidden).toBe(true);
		expect(subgroup.querySelector(".html-frame-settings-subgroup-heading")?.textContent)
			.toContain(t("settings.appearance.custom"));

		const appearance = select(containerEl, "settings.appearance.name");
		change(appearance, "custom");
		expect(subgroup.hidden).toBe(false);
		expect(subgroup.querySelector(`[aria-label="${t("settings.appearance.radius.name")}"]`)).not.toBeNull();
		const customRowCount = subgroup.querySelectorAll(".setting-item").length;
		change(appearance, "borderless");
		expect(subgroup.hidden).toBe(true);
		change(appearance, "custom");
		expect(subgroup.hidden).toBe(false);
		expect(subgroup.querySelectorAll(".setting-item")).toHaveLength(customRowCount);
	});

	it("长度设置使用数字输入和固定或可选的单位", () => {
		const { containerEl, settings, saveSettings } = makeTab();
		const minHeight = containerEl.querySelector<HTMLInputElement>(`input[aria-label="${t("settings.minHeight.name")}"]`)!;
		expect(minHeight.type).toBe("number");
		expect(minHeight.value).toBe("120");
		expect(minHeight.closest(".html-frame-settings-length")?.querySelector(".html-frame-settings-unit")?.textContent)
			.toBe("px");
		change(minHeight, "200");
		expect(settings.minHeight).toBe("200px");
		change(minHeight, "0");
		expect(minHeight.value).toBe("200");
		expect(settings.minHeight).toBe("200px");
		expect(saveSettings).toHaveBeenCalledTimes(1);

		const widthPreset = select(containerEl, "settings.defaultWidth.name");
		change(widthPreset, "custom");
		const widthName = t("settings.custom.name", { name: t("settings.defaultWidth.name") });
		const widthInput = containerEl.querySelector<HTMLInputElement>(`input[aria-label="${widthName}"]`)!;
		const widthUnit = containerEl.querySelector<HTMLSelectElement>(
			`select[aria-label="${t("cardSize.unit", { name: widthName })}"]`,
		)!;
		expect(widthInput.value).toBe("100");
		expect(widthUnit.value).toBe("%");
		change(widthInput, "75");
		expect(settings.defaultWidth).toBe("75%");
		change(widthUnit, "px");
		expect(settings.defaultWidth).toBe("75px");

		const heightPreset = select(containerEl, "settings.maxHeight.name");
		change(heightPreset, "custom");
		const heightName = t("settings.custom.name", { name: t("settings.maxHeight.name") });
		const heightInput = containerEl.querySelector<HTMLInputElement>(`input[aria-label="${heightName}"]`)!;
		const heightUnit = containerEl.querySelector<HTMLSelectElement>(
			`select[aria-label="${t("cardSize.unit", { name: heightName })}"]`,
		)!;
		expect(heightInput.value).toBe("70");
		expect(heightUnit.value).toBe("vh");
		change(heightInput, "640");
		change(heightUnit, "px");
		expect(settings.maxHeight).toBe("640px");
	});

	it("旧配置里不在选项内的单位保留并可切换到 px", () => {
		const appearance = { ...DEFAULT_SETTINGS.appearance, radius: "1em" };
		const { containerEl, settings, saveSettings } = makeTab({ appearance });
		const radiusName = t("settings.custom.name", { name: t("settings.appearance.radius.name") });
		const radiusInput = containerEl.querySelector<HTMLInputElement>(`input[aria-label="${radiusName}"]`)!;
		const radiusUnit = containerEl.querySelector<HTMLSelectElement>(
			`select[aria-label="${t("cardSize.unit", { name: radiusName })}"]`,
		)!;
		expect(radiusInput.value).toBe("1");
		expect(radiusUnit.value).toBe("em");
		expect(settings.appearance.radius).toBe("1em");
		expect(saveSettings).not.toHaveBeenCalled();

		change(radiusInput, "0");
		expect(settings.appearance.radius).toBe("0em");
		change(radiusUnit, "px");
		expect(settings.appearance.radius).toBe("0px");
	});

	it("自定义外观即时预览，切换预设后可以恢复", () => {
		const { tab, containerEl, settings } = makeTab();
		const preview = containerEl.querySelector<HTMLElement>(".html-frame-settings-example")!;
		const appearance = select(containerEl, "settings.appearance.name");
		change(appearance, "custom");
		change(select(containerEl, "settings.appearance.radius.name"), "16px");
		const picker = containerEl.querySelector<HTMLInputElement>('input[type="color"]')!;
		picker.value = "#990000";
		picker.dispatchEvent(new Event("input"));
		expect(preview.style.background).toBe("rgb(153, 0, 0)");
		expect(settings.appearance.background).toBe("");
		change(picker, "#990000");
		expect(preview.style.borderRadius).toBe("16px");
		expect(preview.style.background).toBe("rgb(153, 0, 0)");
		change(appearance, "borderless");
		expect(preview.style.borderRadius).toBe("");
		expect(preview.style.background).toBe("");
		expect(settings.appearanceMode).toBe("borderless");
		expect(settings.appearance).toMatchObject({ radius: "16px", background: "#990000" });

		tab.update();
		const reopened = select(containerEl, "settings.appearance.name");
		expect(reopened.value).toBe("borderless");
		change(reopened, "custom");
		const restoredPreview = containerEl.querySelector<HTMLElement>(".html-frame-settings-example")!;
		expect(restoredPreview.style.borderRadius).toBe("16px");
		expect(restoredPreview.style.background).toBe("rgb(153, 0, 0)");
	});

	it("文件大小按 MB 编辑并保存为字节，可切回不限制", () => {
		const { containerEl, settings } = makeTab({ maxFileSize: 1_048_576 });
		const advanced = containerEl.querySelectorAll<HTMLElement>(".setting-item-heading")[4].parentElement!;
		const limit = select(advanced, "settings.maxFileSize.name");
		const input = advanced.querySelector<HTMLInputElement>('input[type="number"]')!;
		expect(limit.value).toBe("limited");
		expect(input.value).toBe("1.048576");
		change(input, "2.5");
		expect(settings.maxFileSize).toBe(2_500_000);
		change(limit, "unlimited");
		expect(settings.maxFileSize).toBe(0);
		expect(input.closest<HTMLElement>(".setting-item")?.hidden).toBe(true);
	});

	it("自动语言读取 Obsidian 的语言，手动设置优先", () => {
		expect(applyLanguage(DEFAULT_SETTINGS)).toBe("en");
		expect(t("settings.language.auto")).toBe("Follow Obsidian");
		expect(applyLanguage({ ...DEFAULT_SETTINGS, language: "zh" })).toBe("zh");
		expect(t("settings.language.auto")).toBe("跟随 Obsidian");
	});
});

describe("设置页：移动端可用（故事 55）", () => {
	it("移动端渲染设置页不抛错，可选择高度预设", () => {
		Platform.isDesktop = false;
		Platform.isMobile = true;
		Platform.isDesktopApp = false;
		Platform.isMobileApp = true;

		const { containerEl } = makeTab();
		expect(containerEl.querySelector(`select[aria-label="${t("settings.maxHeight.name")}"] option[value="45vh"]`)).not.toBeNull();
	});
});
