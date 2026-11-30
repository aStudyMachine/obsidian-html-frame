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
import { HtmlFrameSettingTab, DEFAULT_SETTINGS, type HtmlFrameSettings } from "../../src/settings";
import { t } from "../../src/i18n";

const WARNING_SELECTOR = ".html-frame-settings-warning";

interface Harness {
	tab: HtmlFrameSettingTab;
	containerEl: HTMLElement;
	settings: HtmlFrameSettings;
	saveSettings: ReturnType<typeof vi.fn>;
}

function makeTab(overrides: Partial<HtmlFrameSettings> = {}): Harness {
	const settings: HtmlFrameSettings = { ...DEFAULT_SETTINGS, ...overrides };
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

	it("打开开关后立刻出现警示（无需重开设置页）", async () => {
		const { tab, containerEl } = makeTab({ allowScripts: false });
		expect(containerEl.querySelector(WARNING_SELECTOR)).toBeNull();

		// 设置页每个 onChange 都会 saveSettings + display()，所以只要改值再 display 就等同用户拨了开关
		(tab as unknown as { plugin: { settings: HtmlFrameSettings } }).plugin.settings.allowScripts = true;
		tab.display();

		expect(containerEl.querySelector(WARNING_SELECTOR)).not.toBeNull();
	});

	it("关掉开关后警示消失", () => {
		const { tab, containerEl } = makeTab({ allowScripts: true });
		expect(containerEl.querySelector(WARNING_SELECTOR)).not.toBeNull();

		(tab as unknown as { plugin: { settings: HtmlFrameSettings } }).plugin.settings.allowScripts = false;
		tab.display();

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
