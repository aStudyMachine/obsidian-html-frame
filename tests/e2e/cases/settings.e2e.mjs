import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pressKey, visibleInActiveLeaf, waitFor } from "../lib/dom.mjs";
import { openNote, reveal } from "../lib/obsidian.mjs";

export const slug = "settings";
export const name = "插件设置";
export const items = "分组和键盘折叠 / 预设保存 / 工具条显隐 / 外观预览 / 窄窗和明暗主题";

async function changeSelect(page, label, value) {
	await page.ev(`(() => {
		const select = document.querySelector('.html-frame-settings select[aria-label=${JSON.stringify(label)}]');
		select.value = ${JSON.stringify(value)};
		select.dispatchEvent(new Event('change', { bubbles: true }));
	})()`);
}

async function checkLayout(page, width, theme) {
	await page.send("Emulation.setDeviceMetricsOverride", {
		width, height: 920, deviceScaleFactor: 1, mobile: false,
	});
	const metrics = await page.ev(`(async () => {
		document.body.classList.remove('theme-dark', 'theme-light');
		document.body.classList.add('theme-${theme}');
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		const panel = document.querySelector('.html-frame-settings');
		const bounds = panel.getBoundingClientRect();
		const outside = [...panel.querySelectorAll('select, input, button')].filter((el) => {
			if (el.closest('details:not([open])')) return false;
			if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') return false;
			const rect = el.getBoundingClientRect();
			return rect.right > bounds.right + 1 || rect.left < bounds.left - 1;
		});
		return {
			width: innerWidth,
			pageScroll: document.documentElement.scrollWidth,
			panelWidth: panel.clientWidth,
			panelScroll: panel.scrollWidth,
			outside: outside.map((el) => el.getAttribute('aria-label') || el.textContent),
			rowDirection: getComputedStyle(panel.querySelector('.setting-item:has(select)')).flexDirection,
		};
	})()`);
	assert.equal(metrics.width, width);
	assert.ok(metrics.pageScroll <= width, JSON.stringify(metrics));
	assert.ok(metrics.panelWidth > 0 && metrics.panelScroll <= metrics.panelWidth + 1, JSON.stringify(metrics));
	assert.deepEqual(metrics.outside, []);
	assert.equal(metrics.rowDirection, metrics.panelWidth <= 420 ? "column" : "row");

	const screenshotDir = process.env.HF_E2E_SETTINGS_SCREENSHOTS;
	if (screenshotDir) {
		const screenshot = await page.send("Page.captureScreenshot", { format: "png" });
		await writeFile(path.join(screenshotDir, `settings-${width}-${theme}.png`), Buffer.from(screenshot.result.data, "base64"));
	}
}

export async function run({ page }) {
	await reveal(page);
	await openNote(page, "notes/viewer.md", "preview");
	const card = `${visibleInActiveLeaf(".html-frame-card")}[0]`;
	await waitFor(() => page.ev(`!!${card}?.querySelector('iframe')`), { label: "可见卡片出现" });

	await page.ev(`(() => {
		window.__htmlFrameSettingsErrors = [];
		window.addEventListener('error', (event) => window.__htmlFrameSettingsErrors.push(event.message));
		window.addEventListener('unhandledrejection', (event) => window.__htmlFrameSettingsErrors.push(String(event.reason)));
		const logError = console.error;
		console.error = (...args) => {
			window.__htmlFrameSettingsErrors.push(args.map(String).join(' '));
			logError.apply(console, args);
		};
		const settings = window.app.setting;
		// 在测试窗口打开设置，留在当前 CDP 目标内测量布局。
		if (settings.shouldUsePopout) settings.shouldUsePopout = () => false;
		settings.open();
		settings.openTabById('html-frame');
	})()`);
	await waitFor(() => page.ev("!!document.querySelector('.html-frame-settings select')"), { label: "设置面板打开" });

	const labels = await page.ev(`(() => {
		const selects = [...document.querySelectorAll('.html-frame-settings select')];
		return {
			height: selects.find((select) => select.querySelector('option[value="45vh"]')).ariaLabel,
			appearance: selects.find((select) => select.querySelector('option[value="borderless"]')).ariaLabel,
		};
	})()`);
	const panel = ".html-frame-settings";
	const groups = await page.ev(`Array.from(document.querySelector('${panel}').children, (group) => ({
                name: group.querySelector('.setting-item-heading .setting-item-name')?.textContent.trim() ?? group.firstElementChild.textContent.trim(),
                controls: Array.from(group.querySelectorAll('[aria-label]'), (control) => control.ariaLabel),
        }))`);
	const chinese = groups[0]?.name === "通用";
	assert.deepEqual(groups.map((group) => group.name), chinese
		? ["通用", "卡片尺寸", "卡片外观", "渲染与交互", "进阶"]
		: ["General", "Card size", "Card appearance", "Rendering & interactions", "Advanced"]);
	assert.ok(groups[0].controls.includes(chinese ? "界面语言" : "Language"));
	assert.ok(groups[1].controls.includes(chinese ? "卡片最小高度" : "Min card height"));
	assert.ok(groups[2].controls.includes(chinese ? "外观模式" : "Appearance mode"));
	assert.ok(groups[3].controls.includes(chinese ? "允许 HTML 执行脚本" : "Allow HTML scripts"));
	assert.ok(groups[3].controls.includes(chinese ? "自动隐藏卡片工具条" : "Auto-hide card toolbar"));
	assert.ok(groups[4].controls.includes(chinese ? "调试日志" : "Debug logging"));
	const languageLabel = chinese ? "界面语言" : "Language";
	const originalLanguage = await page.ev(`document.querySelector('${panel} select[aria-label=${JSON.stringify(languageLabel)}]').value`);
	const otherLanguage = chinese ? "en" : "zh";
	const otherHeading = otherLanguage === "zh" ? "通用" : "General";
	await changeSelect(page, languageLabel, otherLanguage);
	await waitFor(() => page.ev(`document.querySelector('${panel} .setting-item-heading .setting-item-name')?.textContent.trim() === ${JSON.stringify(otherHeading)}`), { label: "切换语言后设置页立即刷新" });
	await changeSelect(page, otherLanguage === "zh" ? "界面语言" : "Language", originalLanguage);
	const originalHeading = chinese ? "通用" : "General";
	await waitFor(() => page.ev(`document.querySelector('${panel} .setting-item-heading .setting-item-name')?.textContent.trim() === ${JSON.stringify(originalHeading)}`), { label: "恢复语言后设置页重新渲染" });
	const headingNameCounts = await page.ev(`Array.from(document.querySelectorAll('${panel} .setting-item-heading'), (heading) => heading.querySelectorAll('.setting-item-name').length)`);
	assert.ok(headingNameCounts.length > 0 && headingNameCounts.every((count) => count === 1));
	const minHeightNumber = await page.ev(`document.querySelector('${panel} input[aria-label=${JSON.stringify(chinese ? "卡片最小高度" : "Min card height")}]').type`);
	assert.equal(minHeightNumber, "number");
	const previewSpacing = await page.ev(`(() => {
                const panel = document.querySelector('${panel}');
                const example = panel.querySelector('.html-frame-settings-example');
                const items = example.closest('.setting-items');
                const rect = example.getBoundingClientRect();
                const box = items.getBoundingClientRect();
                return { top: rect.top - box.top, left: rect.left - box.left, right: box.right - rect.right };
        })()`);
	assert.ok(previewSpacing.top >= 8 && previewSpacing.left >= 8 && previewSpacing.right >= 8, JSON.stringify(previewSpacing));
	assert.equal(await page.ev(`document.querySelector('${panel} .html-frame-settings-subgroup').hidden`), true);
	// 进阶分组现在是常规分组：文件大小上限与安装按钮都直接可见、可聚焦。
	const advancedGroup = `document.querySelectorAll('${panel} > .setting-group')[4]`;
	const sizeLabel = chinese ? "HTML 文件大小" : "HTML file size";
	assert.equal(await page.ev(`!!${advancedGroup}.querySelector('select[aria-label=${JSON.stringify(sizeLabel)}]')`), true);
	const installButton = `${advancedGroup}.querySelector('button')`;
	assert.equal(await page.ev(`${installButton}.focus(); document.activeElement === ${installButton}`), true);
	const plugin = "window.app.plugins.plugins['html-frame']";
	const toolbarToggle = `document.querySelector('${panel} :is([aria-label="自动隐藏卡片工具条"], [aria-label="Auto-hide card toolbar"])')`;
	for (const enabled of [true, false]) {
		await page.ev(`${toolbarToggle}.click()`);
		await waitFor(() => page.ev(`(async () => (await ${plugin}.loadData())?.autoHideToolbar === ${enabled})()`), {
			label: `自动隐藏设为 ${enabled} 并写入设置文件`,
		});
		assert.equal(await page.ev(`${card}.classList.contains('html-frame-toolbar-auto-hide')`), enabled);
	}

	await changeSelect(page, labels.height, "45vh");
	await waitFor(() => page.ev(`(async () => (await ${plugin}.loadData())?.maxHeight === '45vh')()`), {
		label: "高度预设写入设置文件",
	});

	await changeSelect(page, labels.appearance, "borderless");
	assert.equal(await page.ev(`getComputedStyle(document.querySelector('${panel} .html-frame-settings-example')).borderTopStyle`), "none");
	await changeSelect(page, labels.appearance, "custom");
	assert.equal(await page.ev(`document.querySelector('${panel} .html-frame-settings-subgroup').hidden`), false);
	const picker = `document.querySelector('${panel} input[type="color"]')`;
	const previewColor = `getComputedStyle(document.querySelector('${panel} .html-frame-settings-example')).backgroundColor`;
	assert.equal(await page.ev(`${picker}.getClientRects().length`), 1);
	await page.ev(`${picker}.value = '#395778'; ${picker}.dispatchEvent(new Event('input'))`);
	assert.equal(await page.ev(previewColor), "rgb(57, 87, 120)");
	assert.equal(await page.ev(`${plugin}.settings.appearance.background`), "");
	await page.ev(`${picker}.dispatchEvent(new Event('change'))`);
	await waitFor(() => page.ev(`(async () => (await ${plugin}.loadData())?.appearance.background === '#395778')()`), {
		label: "选定背景色写入设置文件",
	});

	await changeSelect(page, labels.appearance, "theme");
	await checkLayout(page, 1280, "light");
	await changeSelect(page, labels.appearance, "custom");
	assert.equal(await page.ev(previewColor), "rgb(57, 87, 120)");
	const customCss = `document.querySelector('${panel} details.html-frame-settings-details')`;
	const customSummary = `${customCss}.querySelector('summary')`;
	await page.ev(`${picker}.closest('.setting-item').querySelector('button').focus()`);
	await pressKey(page, "Tab", "Tab", 9);
	assert.equal(await page.ev(`document.activeElement === ${customSummary}`), true);
	await pressKey(page, "Enter", "Enter", 13);
	assert.equal(await page.ev(`${customCss}.open`), true);
	await pressKey(page, "Enter", "Enter", 13);
	assert.equal(await page.ev(`${customCss}.open`), false);

	const lazyLabel = chinese ? "滚动到卡片附近时再加载" : "Load cards as you scroll";
	const lazyToggle = `document.querySelector('${panel} [aria-label=${JSON.stringify(lazyLabel)}]')`;
	await page.ev(`${lazyToggle}.focus()`);
	// 进阶分组现在是常规分组：Tab 可能先落在分组行上，再落到具体控件，逐次 Tab 直到命中文件大小下拉。
	let reachedSizeSelect = false;
	for (let step = 0; step < 6 && !reachedSizeSelect; step++) {
		await pressKey(page, "Tab", "Tab", 9);
		reachedSizeSelect = await page.ev(`document.activeElement === document.querySelector('${panel} select[aria-label=${JSON.stringify(sizeLabel)}]')`);
	}
	assert.equal(reachedSizeSelect, true);
	assert.equal(await page.ev(`document.activeElement.closest('.setting-group') === ${advancedGroup}`), true);
	await checkLayout(page, 640, "light");
	await checkLayout(page, 640, "dark");
	await checkLayout(page, 420, "dark");
	assert.deepEqual(await page.ev("window.__htmlFrameSettingsErrors"), []);
}
