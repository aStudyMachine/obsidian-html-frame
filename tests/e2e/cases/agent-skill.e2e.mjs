import assert from "node:assert/strict";
import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { waitFor } from "../lib/dom.mjs";
import { reveal } from "../lib/obsidian.mjs";

export const slug = "agent-skill";
export const name = "Agent Skill 安装";
export const items = "预览取消 / 独立安装 / 中英库根指令与重装切换语言 / 覆盖手工旧版";

const form = "document.querySelector('.html-frame-agent-skill')";
const checkbox = `${form}?.querySelector('input[type=checkbox]')`;
const install = `${form}?.querySelector('button[type=submit]')`;

async function changeLanguage(page, language) {
	await page.ev(`(() => {
		const dropdown = document.querySelector('.html-frame-settings select:has(option[value="zh"]):has(option[value="en"])');
		dropdown.value = ${JSON.stringify(language)};
		dropdown.dispatchEvent(new Event('change', { bubbles: true }));
	})()`);
}

async function openPreview(page) {
	await page.ev(`(() => {
		const advanced = document.querySelector('.html-frame-settings details.html-frame-settings-section');
		if (!advanced.open) advanced.querySelector('summary').click();
		const button = [...advanced.querySelectorAll('button')].find(
			(button) => ['预览安装', 'Preview install'].includes(button.textContent)
		);
		if (!button?.getClientRects().length) throw new Error('安装预览按钮不可见');
		button.click();
	})()`);
	await waitFor(() => page.ev(`${install}?.disabled === false`), { label: "安装预览就绪" });
}

async function includeInstructions(page) {
	await page.ev(`${checkbox}.click()`);
	await waitFor(() => page.ev(`${install}?.disabled === false`), { label: "库根指令预览就绪" });
	return page.ev(`${form}.querySelector('pre[aria-label="AGENTS.md"]:not([hidden])')?.textContent`);
}

async function confirm(page) {
	await page.ev(`${install}.click()`);
	await waitFor(() => page.ev(`!${form} || ${form}.querySelector('[role=alert]').textContent`), { label: "安装结束" });
	assert.equal(await page.ev(`${form}?.querySelector('[role=alert]').textContent ?? null`), null);
}

export async function run({ page, vault }) {
	await reveal(page);
	await page.ev(`(() => {
		const settings = window.app.setting;
		if (settings.shouldUsePopout) settings.shouldUsePopout = () => false;
		settings.open();
		settings.openTabById('html-frame');
	})()`);
	await waitFor(() => page.ev("!!document.querySelector('.html-frame-settings button')"), { label: "HTML Frame 设置打开" });

	const skill = path.join(vault, ".agents", "skills", "html-frame-maintenance", "SKILL.md");
	const instructions = path.join(vault, "AGENTS.md");
	await changeLanguage(page, "zh");
	await openPreview(page);
	assert.equal(await page.ev(`${checkbox}.checked`), false);
	const skillPreview = await page.ev(`${form}.querySelector('pre').textContent`);
	assert.match(skillPreview, /^---\nname: html-frame-maintenance\n/);
	assert.match(await includeInstructions(page), /html-frame-maintenance:start/);
	await page.ev(`${form}.querySelector('button[type=button]').click()`);
	await waitFor(() => page.ev(`!${form}`), { label: "预览已取消" });
	await assert.rejects(access(path.join(vault, ".agents")), { code: "ENOENT" });
	await assert.rejects(access(instructions), { code: "ENOENT" });

	await openPreview(page);
	await confirm(page);
	assert.equal(await readFile(skill, "utf8"), skillPreview);
	await assert.rejects(access(instructions), { code: "ENOENT" });

	await openPreview(page);
	const chineseBlock = await includeInstructions(page);
	assert.match(chineseBlock, /请阅读 \[HTML Frame 维护 Skill\]/);
	await confirm(page);
	assert.equal(await readFile(instructions, "utf8"), chineseBlock + "\n");
	assert.equal(await readFile(skill, "utf8"), skillPreview);

	const existing = "# 现有库规则\r\n\r\n请保留这些内容。\r\n";
	await writeFile(instructions, existing, "utf8");
	await changeLanguage(page, "en");
	await openPreview(page);
	const block = await includeInstructions(page);
	assert.match(block, /Read the \[HTML Frame maintenance skill\]/);
	assert.match(block, /\.agents\/skills\/html-frame-maintenance\/SKILL\.md/);
	assert.equal(await page.ev(`${install}.textContent`), "Install or update");
	await confirm(page);
	assert.equal(await readFile(instructions, "utf8"), existing + "\r\n" + block.replace(/\n/g, "\r\n") + "\r\n");

	const suffix = "\r\n\r\n## 其他规则\r\n请保留这段内容。\r\n";
	const customized = existing + "\r\n" + block.replace("Read the", "Always read the").replace(/\n/g, "\r\n") + suffix;
	await writeFile(instructions, customized, "utf8");
	await changeLanguage(page, "zh");
	await openPreview(page);
	assert.equal(await page.ev(`${install}.textContent`), "安装或更新");
	assert.equal(await includeInstructions(page), chineseBlock);
	assert.equal(await page.ev(`${install}.textContent`), "覆盖安装");
	assert.match(await page.ev(`[...${form}.querySelectorAll('p:not([hidden])')].at(-1)?.textContent`), /替换 AGENTS\.md 中已有的 HTML Frame 指令块/);
	assert.equal(await readFile(instructions, "utf8"), customized);
	await confirm(page);
	assert.equal(await readFile(instructions, "utf8"), existing + "\r\n" + chineseBlock.replace(/\n/g, "\r\n") + suffix);
	assert.equal(await readFile(skill, "utf8"), skillPreview);

	const legacySkill = "---\nname: html-frame-maintenance\n---\n\n# 旧版说明\n";
	await writeFile(skill, legacySkill, "utf8");
	await changeLanguage(page, "en");
	await openPreview(page);
	assert.equal(await page.ev(`${install}.textContent`), "Overwrite and install");
	assert.match(await page.ev(`${form}.querySelector('p:nth-of-type(2):not([hidden])')?.textContent`), /replace the existing SKILL\.md/);
	assert.equal(await readFile(skill, "utf8"), legacySkill);
	assert.equal(await includeInstructions(page), block);
	await confirm(page);
	assert.equal(await readFile(skill, "utf8"), skillPreview);
	assert.equal(await readFile(instructions, "utf8"), existing + "\r\n" + block.replace(/\n/g, "\r\n") + suffix);
}
