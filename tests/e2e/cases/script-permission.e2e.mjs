import assert from "node:assert/strict";
import { visibleInActiveLeaf, waitFor } from "../lib/dom.mjs";
import { openNote, reveal } from "../lib/obsidian.mjs";

export const slug = "script-permission";
export const name = "HTML 脚本授权";
export const items = "默认关闭 / 当前文件授权 / 隔离源 / 修改后重新确认 / 撤销";

const firstPath = "assets/script-one/demo.html";
const secondPath = "assets/script-two/demo.html";
const jsonPath = "assets/script-data.html";
const notePath = "notes/script-permission.md";
const staticSandbox = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";
const scriptSandbox = "allow-scripts allow-popups";

function demo(label) {
	return `<!doctype html><h1>${label}</h1><script>
		const send = () => parent.postMessage({ htmlFrameTest: '${label}' }, '*');
		send();
		setInterval(send, 100);
	</script>`;
}

function card(path) {
	return `${visibleInActiveLeaf(`.html-frame-card[data-html-frame-path="${path}"]`)}[0]`;
}

function frame(container) {
	return `${container}?.querySelector('iframe:not(.html-frame-iframe-pending)')`;
}

async function waitForSandbox(page, container, sandbox) {
	await waitFor(() => page.ev(`${frame(container)}?.getAttribute('sandbox') === ${JSON.stringify(sandbox)}`), {
		label: `iframe 使用 ${sandbox}`,
	});
}

export async function run({ page }) {
	await reveal(page);
	const plugin = "window.app.plugins.plugins['html-frame']";
	const first = card(firstPath);
	const second = card(secondPath);
	const json = card(jsonPath);
	const modal = "document.querySelector('.html-frame-modal-body')";
	const prompt = ".html-frame-script-prompt";
	await page.ev(`(async () => {
		const { vault } = window.app;
		await vault.createFolder('assets/script-one');
		await vault.createFolder('assets/script-two');
		await vault.create(${JSON.stringify(firstPath)}, ${JSON.stringify(demo("first"))});
		await vault.create(${JSON.stringify(secondPath)}, ${JSON.stringify(demo("second"))});
		await vault.create(${JSON.stringify(jsonPath)}, '<h1>Static</h1><script type="application/ld+json">{"x":1}</script>');
		await vault.create(${JSON.stringify(notePath)}, ${JSON.stringify([firstPath, secondPath, jsonPath].map((path) => `![[${path}]]`).join("\n\n"))});
		window.__htmlFrameMessages = [];
		window.addEventListener('message', (event) => {
			if (event.data?.htmlFrameTest && event.origin === 'null') {
				window.__htmlFrameMessages.push({ name: event.data.htmlFrameTest, source: event.source });
			}
		});
	})()`);
	await openNote(page, notePath, "preview");
	await page.ev(`${plugin}.refreshAll()`);
	for (const item of [first, second, json]) await waitForSandbox(page, item, staticSandbox);
	assert.equal(await page.ev(`${plugin}.settings.allowHtmlScripts`), false);
	assert.equal(await page.ev(`!!${first}.querySelector('${prompt} button') && !!${second}.querySelector('${prompt} button')`), true);
	assert.equal(await page.ev(`!!${json}.querySelector('${prompt}')`), false);
	assert.deepEqual(await page.ev("window.__htmlFrameMessages"), []);

	await page.ev(`${first}.querySelector('button[aria-label="Expand"], button[aria-label="展开查看"]').click()`);
	await waitForSandbox(page, modal, staticSandbox);
	await page.ev(`${modal}.querySelector('${prompt} button').click()`);
	for (const item of [first, modal]) {
		await waitForSandbox(page, item, scriptSandbox);
		await waitFor(() => page.ev(`window.__htmlFrameMessages.some((item) => item.name === 'first' && item.source === ${frame(item)}?.contentWindow)`), {
			label: "脚本在独立源执行",
		});
		assert.equal(await page.ev(`${frame(item)}.contentDocument === null && !${item}.querySelector('${prompt}')`), true);
	}
	await waitForSandbox(page, second, staticSandbox);
	assert.equal(await page.ev(`!!${second}.querySelector('${prompt}') && !window.__htmlFrameMessages.some((item) => item.name === 'second')`), true);
	await waitFor(() => page.ev(`(async () => {
		const data = await ${plugin}.loadData();
		return data?.allowHtmlScripts && Object.keys(data.approvedScriptFiles).join() === ${JSON.stringify(firstPath)};
	})()`), { label: "仅授权已确认的文件" });

	await page.ev(`(() => {
		const settings = window.app.setting;
		if (settings.shouldUsePopout) settings.shouldUsePopout = () => false;
		settings.open();
		settings.openTabById('html-frame');
	})()`);
	const toggle = 'document.querySelector(\'.html-frame-settings :is([aria-label="Allow HTML scripts"], [aria-label="允许 HTML 执行脚本"])\')';
	await waitFor(() => page.ev(`!!${toggle}`), { label: "脚本设置可用" });
	await page.ev(`document.querySelector('.html-frame-settings details.html-frame-settings-section').open = true; ${toggle}.click();`);
	for (const item of [first, modal]) await waitForSandbox(page, item, staticSandbox);
	await waitFor(() => page.ev(`(async () => {
		const data = await ${plugin}.loadData();
		return data?.allowHtmlScripts === false && Object.keys(data.approvedScriptFiles).length === 0;
	})()`), { label: "关闭开关清除授权并保存" });
	await page.ev("window.app.setting.close()");
	assert.equal(await page.ev(`!!${modal}.querySelector('${prompt}') && !!${first}.querySelector('${prompt}')`), true);
	await page.ev(`(() => {
		const count = window.__htmlFrameMessages.length;
		return new Promise((resolve) => setTimeout(() => resolve(count === window.__htmlFrameMessages.length), 250));
	})()`).then((stopped) => assert.equal(stopped, true));

	await page.ev(`document.querySelector('.html-frame-modal-close').click(); ${first}.querySelector('${prompt} button').click();`);
	await waitForSandbox(page, first, scriptSandbox);
	await page.ev(`window.app.vault.modify(window.app.vault.getAbstractFileByPath(${JSON.stringify(firstPath)}), ${JSON.stringify(demo("changed"))})`);
	await waitForSandbox(page, first, staticSandbox);
	assert.equal(await page.ev(`!!${first}.querySelector('${prompt}') && !window.__htmlFrameMessages.some((item) => item.name === 'changed')`), true);
	await waitFor(() => page.ev(`(async () => {
		const data = await ${plugin}.loadData();
		return Object.keys(data.approvedScriptFiles).length === 0;
	})()`), { label: "修改文件撤销旧版本授权" });
	await page.ev(`window.app.vault.modify(window.app.vault.getAbstractFileByPath(${JSON.stringify(firstPath)}), ${JSON.stringify(demo("first"))})`);
	await waitFor(() => page.ev(`!!${first}.querySelector('${prompt}')`), { label: "回退到旧版本仍需授权" });
	await waitForSandbox(page, first, staticSandbox);
}
