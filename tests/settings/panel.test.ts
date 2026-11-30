// @vitest-environment jsdom
/**
 * 设置页渲染（故事 37）与「移动端也能打开设置页」（故事 55）。
 *
 * 故事 37 的验收点是「打开脚本开关后能看到常驻警示」，
 * 所以这里真的渲染 display()，断 DOM 里有没有那条警告，而不是只读源码。
 * 同时验证关闭后警告消失（否则用户关了开关还看到警示会以为没生效）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import { installDomHelpers } from "../fixtures/dom";
import { applyLanguage, HtmlFrameSettingTab, DEFAULT_SETTINGS, type HtmlFrameSettings } from "../../src/settings";
import { setLanguage, t } from "../../src/i18n";

const WARNING_SELECTOR = ".html-frame-settings-warning";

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
	tab.display();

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

describe("设置页：脚本开关的常驻警示（故事 37）", () => {
	it("allowScripts 关闭时没有警示", () => {
		const { containerEl } = makeTab({ allowScripts: false });
		expect(containerEl.querySelector(WARNING_SELECTOR)).toBeNull();
	});

	it("allowScripts 打开时警示存在，文案来自 i18n 且不是空串", () => {
		const { containerEl } = makeTab({ allowScripts: true });
		const warning = containerEl.querySelector(WARNING_SELECTOR);
		expect(warning).not.toBeNull();
		expect(warning?.textContent).toBe(t("settings.allowScripts.warning"));
		expect((warning?.textContent ?? "").length).toBeGreaterThan(10);
	});

	it("打开开关后立刻出现警示（无需重开设置页）", () => {
		const { containerEl, saveSettings } = makeTab({ allowScripts: false });
		expect(containerEl.querySelector(WARNING_SELECTOR)).toBeNull();
		containerEl.querySelector<HTMLInputElement>(`input[aria-label="${t("settings.allowScripts.name")}"]`)!.click();
		expect(containerEl.querySelector(WARNING_SELECTOR)).not.toBeNull();
		expect(saveSettings).toHaveBeenCalledOnce();
	});

	it("关掉开关后警示消失", () => {
		const { containerEl, settings } = makeTab({ allowScripts: true });
		expect(containerEl.querySelector(WARNING_SELECTOR)).not.toBeNull();

		containerEl.querySelector<HTMLInputElement>(`input[aria-label="${t("settings.allowScripts.name")}"]`)!.click();
		expect(settings.allowScripts).toBe(false);
		expect(containerEl.querySelector(WARNING_SELECTOR)).toBeNull();
	});

	it("重复 display 不叠加控件（每次先 empty）", () => {
		const { tab, containerEl } = makeTab();
		const firstCount = containerEl.children.length;
		const firstWarningCount = containerEl.querySelectorAll(WARNING_SELECTOR).length;
		tab.display();
		expect(containerEl.children.length).toBe(firstCount);
		expect(containerEl.querySelectorAll(WARNING_SELECTOR).length).toBe(firstWarningCount);
	});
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

		tab.display();
		const reopened = select(containerEl, "settings.appearance.name");
		expect(reopened.value).toBe("borderless");
		change(reopened, "custom");
		const restoredPreview = containerEl.querySelector<HTMLElement>(".html-frame-settings-example")!;
		expect(restoredPreview.style.borderRadius).toBe("16px");
		expect(restoredPreview.style.background).toBe("rgb(153, 0, 0)");
	});

	it("进阶默认折叠，文件大小按 MB 编辑并保存为字节", () => {
		const { containerEl, settings } = makeTab({ maxFileSize: 1_048_576 });
		const advanced = containerEl.querySelector<HTMLDetailsElement>("details.html-frame-settings-section")!;
		expect(advanced.open).toBe(false);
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
	it("移动端渲染设置页不抛错，标题存在", () => {
		Platform.isDesktop = false;
		Platform.isMobile = true;
		Platform.isDesktopApp = false;
		Platform.isMobileApp = true;

		const { containerEl } = makeTab();
		expect(containerEl.querySelector("h2")?.textContent).toBe(t("settings.heading"));
	});
});
