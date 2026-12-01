import assert from "node:assert/strict";
import { openNote, reveal } from "../lib/obsidian.mjs";
import { waitFor } from "../lib/dom.mjs";

export const slug = "card-size";
export const name = "单卡片尺寸";
export const items = "数值与单位 / 旧尺寸保留 / 重复嵌入独立设置 / 表格转义 / 撤销 / 过期与脚注拦截";

const NOTE = "notes/card-size.md";
const FORM = ".html-frame-size-form";
const FILE = `app.vault.getFileByPath(${JSON.stringify(NOTE)})`;
const CARDS = "[...document.querySelectorAll('.html-frame-card')].filter(card => card.offsetWidth)";
const BUTTON = 'button:is([aria-label="调整尺寸"], [aria-label="Adjust size"])';

async function openSize(page, index) {
	await waitFor(() => page.ev(`!document.querySelector('${FORM}')`), { label: "上一个尺寸对话框关闭" });
	await page.ev(`(() => {
		const button = ${CARDS}[${index}].querySelector(${JSON.stringify(BUTTON)});
		button.click();
		return true;
	})()`);
	await waitFor(() => page.ev(`!!document.querySelector('${FORM}')`), { label: "尺寸对话框打开" });
}

function setSize(page, width, height = "", customWidth = "", widthUnit = "px", heightUnit = "px") {
	return page.ev(`(() => {
		const form = document.querySelector('${FORM}');
		const [width, height] = form.querySelectorAll('label select');
		const [widthUnit, heightUnit] = form.querySelectorAll('.html-frame-size-custom select');
		const [customWidth, customHeight] = form.querySelectorAll('input');
		width.value = ${JSON.stringify(width)};
		height.value = ${JSON.stringify(height ? "custom" : "")};
		width.dispatchEvent(new Event('change'));
		height.dispatchEvent(new Event('change'));
		customWidth.value = ${JSON.stringify(customWidth)};
		customHeight.value = ${JSON.stringify(height)};
		widthUnit.value = ${JSON.stringify(widthUnit)};
		heightUnit.value = ${JSON.stringify(heightUnit)};
		return true;
	})()`);
}

function formClick(page, selector) {
	return page.ev(`(() => {
		document.querySelector(${JSON.stringify(`${FORM} ${selector}`)}).click();
		return true;
	})()`);
}

async function waitForSource(page, expected) {
	try {
		await waitFor(() => page.ev(`app.vault.read(${FILE}).then(text => text === ${JSON.stringify(expected)})`),
			{ label: "保存的笔记仅修改了目标嵌入" });
	} catch {
		const state = await page.ev(`(async () => ({
			text: await app.vault.read(${FILE}),
			editor: app.workspace.activeLeaf?.view.editor?.getValue(),
			error: document.querySelector('${FORM} [role=alert]')?.textContent,
		}))()`);
		assert.equal(state.text, expected, JSON.stringify(state));
	}
}

function waitForSizing(page, index, width, height, label) {
	return waitFor(() => page.ev(`(() => {
		const card = ${CARDS}[${index}];
		return card?.style.width === ${JSON.stringify(width)}
			&& card.querySelector('iframe')?.style.height === ${JSON.stringify(height)};
	})()`), { label });
}

export async function run({ page }) {
	await reveal(page);
	const original = "# 一\n\n![[plain.html]] ![[plain.html]]\n\n# 二\n\n![[plain.html|640x480]]\n\n> ![[plain.html]]\n";
	const readingChanged = original.replace("![[plain.html]] ![[plain.html]]", "![[plain.html]] ![[plain.html|width: 80%; height: 460px]]");
	const liveChanged = readingChanged.replace("![[plain.html|640x480]]", "![[plain.html|width: 120px; height: 410px]]");
	await page.ev("app.vault.create(" + JSON.stringify(NOTE) + ", " + JSON.stringify(original) + ").then(() => true)");
	await waitFor(() => page.ev("app.metadataCache.getFileCache(" + FILE + ")?.embeds?.length === 4"), { label: "嵌入位置已索引" });

	await openNote(page, NOTE, "preview");
	await waitFor(() => page.ev("(" + CARDS + ").length === 4"), { label: "阅读视图四张卡片可见" });
	await openSize(page, 1);
	await setSize(page, "80%", "460");
	await formClick(page, 'button[type="submit"]');
	await waitForSource(page, readingChanged);
	await waitForSizing(page, 1, "80%", "460px", "阅读视图按保存尺寸重新渲染");
	assert.equal(await page.ev("(" + CARDS + ")[0].style.width"), "100%", "同一行的第一处嵌入保持默认宽度");
	await openSize(page, 3);
	await setSize(page, "custom", "50", "62.5", "%", "%");
	const percentLabels = await page.ev(`[...document.querySelectorAll('${FORM} .html-frame-size-custom select')]
		.map(select => select.selectedOptions[0].textContent)`);
	assert.match(percentLabels[0], /笔记内容区宽度|note content width/);
	assert.match(percentLabels[1], /窗口高度|window height/);
	await formClick(page, 'button[type="submit"]');
	const resizedQuote = readingChanged.replace("> ![[plain.html]]", "> ![[plain.html|width: 62.5%; height: 50%]]");
	await waitForSource(page, resizedQuote);
	const halfWindow = await page.ev("Math.round(innerHeight / 2) + 'px'");
	await waitForSizing(page, 3, "62.5%", halfWindow, "百分比宽度和高度正确渲染");
	await openSize(page, 3);
	assert.deepEqual(await page.ev(`[...document.querySelectorAll('${FORM} .html-frame-size-custom :is(input, select)')]
		.map(control => control.value)`), ["62.5", "%", "50", "%"]);
	await formClick(page, 'button[type="button"]:first-child');
	await formClick(page, 'button[type="submit"]');
	await waitForSource(page, readingChanged);

	await openNote(page, NOTE, "source");
	await waitFor(() => page.ev("(" + CARDS + ").length === 4 && document.querySelectorAll('.html-frame-host').length >= 4"),
		{ label: "实时预览四张卡片可见" });
	await waitFor(() => page.ev(`app.workspace.activeLeaf.view.editor.getValue() === ${JSON.stringify(readingChanged)}`),
		{ label: "实时预览已同步阅读视图的尺寸修改" });
	await openSize(page, 2);
	assert.deepEqual(await page.ev(`[...document.querySelectorAll('${FORM} .html-frame-size-custom :is(input, select)')]
		.map(control => control.value)`), ["640", "px", "480", "px"]);
	await setSize(page, "custom", "410", "0");
	await formClick(page, 'button[type="submit"]');
	assert.ok(await page.ev("document.querySelector('" + FORM + " [role=alert]').textContent"));
	await waitForSource(page, readingChanged);

	await setSize(page, "custom", "410", "120");
	await formClick(page, 'button[type="submit"]');
	await waitForSource(page, liveChanged);
	await waitForSizing(page, 2, "120px", "410px", "实时预览按保存尺寸重新渲染");
	assert.ok(await page.ev(`(() => {
		const card = ${CARDS}[2];
		const button = card.querySelector(${JSON.stringify(BUTTON)});
		const bounds = card.getBoundingClientRect();
		const rect = button.getBoundingClientRect();
		return !!button.querySelector('svg') && rect.left >= bounds.left && rect.right <= bounds.right;
	})()`), "窄卡片上的调整尺寸图标完整可见");
	await page.ev("(() => { app.workspace.activeLeaf.view.editor.undo(); return true; })()");
	await waitForSource(page, readingChanged);
	await waitForSizing(page, 2, "640px", "480px", "撤销后实时预览恢复旧尺寸");
	await page.ev("(() => { app.workspace.activeLeaf.view.editor.redo(); return true; })()");
	await waitForSource(page, liveChanged);

	await openSize(page, 2);
	await formClick(page, 'button[type="button"]:first-child');
	await formClick(page, 'button[type="button"]:nth-child(2)');
	await waitForSource(page, liveChanged);
	await openSize(page, 2);
	await formClick(page, 'button[type="button"]:first-child');
	await formClick(page, 'button[type="submit"]');
	await waitForSource(page, readingChanged.replace("|640x480", ""));

	await openSize(page, 1);
	const editedSource = readingChanged.replace("|640x480", "") + "有新的笔记内容\n";
	await page.ev("(() => { const editor = app.workspace.activeLeaf.view.editor; editor.replaceRange('有新的笔记内容\\n',"
		+ " editor.offsetToPos(editor.getValue().length)); return true; })()");
	await setSize(page, "100%");
	await formClick(page, 'button[type="submit"]');
	await waitFor(() => page.ev("!!document.querySelector('" + FORM + " [role=alert]')?.textContent"), { label: "拒绝写回过期的嵌入位置" });
	await waitForSource(page, editedSource);
	await formClick(page, 'button[type="button"]:nth-child(2)');

	await openNote(page, NOTE, "preview");
	await waitFor(() => page.ev("(" + CARDS + ").length === 4 && !(" + CARDS + ")[0].closest('.html-frame-host')"),
		{ label: "切回阅读视图" });
	await openSize(page, 1);
	const externalSource = editedSource.replace("# 一", "# 已同步");
	await page.ev("app.vault.modify(" + FILE + ", " + JSON.stringify(externalSource) + ").then(() => true)");
	await setSize(page, "100%");
	await formClick(page, 'button[type="submit"]');
	await waitFor(() => page.ev("!!document.querySelector('" + FORM + " [role=alert]')?.textContent"), { label: "阅读视图拒绝覆盖外部更新" });
	await waitForSource(page, externalSource);
	await formClick(page, 'button[type="button"]:nth-child(2)');

	const table = "| 卡片 | 内容 |\n| --- | --- |\n| ![[plain.html]] | 第一行 |\n| ![[plain.html\\|width: 24rem; height: 50VH]] | 第二行 |\n";
	await page.ev("app.vault.modify(" + FILE + ", " + JSON.stringify(table) + ").then(() => true)");
	await waitFor(() => page.ev("(" + CARDS + ").length === 2 && app.metadataCache.getFileCache(" + FILE
		+ ")?.embeds?.length === 2"), { label: "表格内两张卡片可见并已索引" });
	await openSize(page, 0);
	await setSize(page, "80%", "400");
	await formClick(page, 'button[type="submit"]');
	const resizedTable = table.replace("![[plain.html]]", "![[plain.html\\|width: 80%; height: 400px]]");
	await waitForSource(page, resizedTable);
	await waitForSizing(page, 0, "80%", "400px", "表格内卡片更新尺寸");
	await openSize(page, 1);
	assert.deepEqual(await page.ev(`[...document.querySelectorAll('${FORM} .html-frame-size-custom :is(input, select)')]
		.map(control => control.value)`), ["24", "rem", "50", "vh"]);
	await page.ev(`(() => {
		const width = document.querySelector('${FORM} label select');
		width.value = '100%';
		width.dispatchEvent(new Event('change'));
	})()`);
	await formClick(page, 'button[type="submit"]');
	await waitForSource(page, resizedTable.replace("width: 24rem", "width: 100%"));
	assert.deepEqual(await page.ev("[...document.querySelectorAll('.markdown-reading-view table tbody tr')]"
		+ ".filter(row => row.offsetWidth).map(row => [...row.cells].slice(1).map(cell => cell.textContent.trim()))"),
		[["第一行"], ["第二行"]]);

	const footnotes = "先引用 B[^b]，再引用 A[^a]。\n\n[^a]: A ![[plain.html]]\n[^b]: B ![[plain.html]]\n";
	await page.ev(`app.vault.modify(${FILE}, ${JSON.stringify(footnotes)}).then(() => true)`);
	await waitFor(() => page.ev(`${CARDS}.filter(card => card.closest('.footnotes')).length === 2
		&& app.metadataCache.getFileCache(${FILE})?.embeds?.length === 2`), { label: "重排后的脚注卡片可见并已索引" });
	const footnoteOrder = await page.ev(`${CARDS}.map(card => card.closest('.footnotes li')?.querySelector('p')?.textContent.trim()[0])`);
	assert.deepEqual(footnoteOrder, ["B", "A"]);
	for (let index = 0; index < 2; index++) {
		await page.ev(`${CARDS}[${index}].querySelector(${JSON.stringify(BUTTON)}).click()`);
		assert.match(await page.ev("document.querySelector('.notice:last-child')?.textContent ?? ''"), /无法定位|Could not locate/);
		assert.equal(await page.ev(`!!document.querySelector('${FORM}')`), false);
	}
	await waitForSource(page, footnotes);
}
