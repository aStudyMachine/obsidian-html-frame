import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { PLUGIN_ARTIFACTS } from "../../scripts/plugin-artifacts.mjs";
import { run as checkViewer } from "./cases/viewer.e2e.mjs";
import { listTargets, openTarget } from "./lib/cdp.mjs";
import { waitFor } from "./lib/dom.mjs";
import {
	PLUGIN_ID, cleanupWorkDir, createSession, locateObsidian, prepareProfile, prepareVault, reveal,
} from "./lib/obsidian.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const entry = { id: PLUGIN_ID, name: "HTML Frame", author: "aStudyMachine", repo: "aStudyMachine/obsidian-html-frame" };
const communityDialog = ".modal.mod-community-modal";
const search = visibleElement(`${communityDialog} input[type="search"]`);

function visibleElement(selector, condition = "true") {
	return `[...document.querySelectorAll(${JSON.stringify(selector)})].find(
		(element) => element.getClientRects().length && (${condition})
	)`;
}

async function clickVisible(page, expression, label) {
	await waitFor(() => page.ev(`(() => {
		const element = ${expression};
		if (!element || element.disabled) return false;
		element.click();
		return true;
	})()`), { timeout: 25000, label });
}

async function findCommunityPage(session) {
	return waitFor(async () => {
		if (await session.page.ev(`!!(${search})`)) return session.page;

		// 社区插件面板可能在独立窗口，设置页自己的搜索框不会匹配。
		for (const target of await listTargets(session.port)) {
			if (target.type !== "page" || target.url !== "about:blank" || !target.webSocketDebuggerUrl) continue;
			const page = await openTarget(target.webSocketDebuggerUrl);
			let found = false;
			try {
				found = await page.ev(`!!(${search})`);
				if (found) return page;
			} finally {
				if (!found) page.close();
			}
		}
		return null;
	}, { timeout: 15000, label: "社区插件搜索框" });
}

async function installFromBrowse(session, version) {
	const main = session.page;
	await main.ev(`(() => {
		const settings = app.setting;
		if (settings.shouldUsePopout) settings.shouldUsePopout = () => false;
		settings.open();
		settings.openTabById("community-plugins");
	})()`);
	await clickVisible(main, visibleElement(".modal button", "/^(Browse|浏览)$/i.test(element.textContent.trim())"), "社区插件 Browse");

	const page = await findCommunityPage(session);
	console.log(page === main ? "社区插件面板位于主窗口" : "社区插件面板位于独立窗口");
	try {
		await page.ev(`(() => {
			const input = ${search};
			input.value = ${JSON.stringify(entry.name)};
			input.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
		const item = visibleElement(`${communityDialog} .community-item`,
			`element.querySelector(".community-item-name")?.textContent.trim() === ${JSON.stringify(entry.name)}`);
		await clickVisible(page, item, "Browse 中的 HTML Frame 搜索结果");
		await clickVisible(page, visibleElement(`${communityDialog} button`, "/^(Install|安装)$/i.test(element.textContent.trim())"), "安装正式版本");
		const installed = await waitFor(() => main.ev(`app.plugins.manifests["${PLUGIN_ID}"]?.version`),
			{ timeout: 30000, label: "安装后的插件版本" });
		assert.equal(installed, version, `Browse 安装了 ${installed}，目标版本是 ${version}`);
		await clickVisible(page, visibleElement(`${communityDialog} button`, "/^(Enable|启用)$/i.test(element.textContent.trim())"), "启用插件");
	} finally {
		if (page !== main) page.close();
	}
	await main.ev("app.setting.close()");
}

async function installFromHost(page, version) {
	await page.ev(`(async () => {
		await app.plugins.installPlugin(${JSON.stringify(entry.repo)}, ${JSON.stringify(version)}, ${JSON.stringify({ ...entry, version })});
		await app.plugins.enablePluginAndSave("${PLUGIN_ID}");
	})()`, { timeoutMs: 60000 });
}

async function verifyInstall(version, hostInstall) {
	assert.equal(process.platform, "win32", "请在装有 Obsidian 的 Windows 上运行");
	const exe = locateObsidian();
	assert.ok(exe, "找不到 Obsidian.exe（可用环境变量 OBSIDIAN_EXE 指定）");
	const sandbox = path.join(repo, "test-vault", "sandbox");
	assert.ok(fs.existsSync(sandbox), "缺少样例库，请先运行 npm run gen-vault");
	for (const file of PLUGIN_ARTIFACTS) {
		assert.ok(fs.existsSync(path.join(repo, file)), `缺少 ${file}，请先运行 npm run build`);
	}

	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "hf-release-install-"));
	let session;
	try {
		const vault = prepareVault(workDir, sandbox, repo);
		const { profile } = prepareProfile(workDir, vault, null);
		session = await createSession({ exe, profile, log: console.log });
		const page = session.page;
		await reveal(page);
		// 复用 E2E 的信任与启动流程，下载前卸载隔离库内的引导构建。
		await page.ev(`(async () => {
			await app.plugins.disablePluginAndSave("${PLUGIN_ID}");
			await app.plugins.uninstallPlugin("${PLUGIN_ID}");
		})()`);
		const pluginDir = path.join(vault, ".obsidian", "plugins", PLUGIN_ID);
		for (const file of PLUGIN_ARTIFACTS) {
			assert.ok(!fs.existsSync(path.join(pluginDir, file)), `本地引导构建仍有残留：${file}`);
		}
		assert.ok(await page.ev(`!app.plugins.manifests["${PLUGIN_ID}"] && !app.plugins.plugins["${PLUGIN_ID}"]`),
			"本地引导构建仍出现在宿主插件列表中");

		const route = hostInstall ? "宿主安装器" : "社区插件 Browse";
		console.log(`验收 ${version}（${route}）`);
		if (hostInstall) await installFromHost(page, version);
		else await installFromBrowse(session, version);

		const runtime = await waitFor(() => page.ev(`app.plugins.plugins["${PLUGIN_ID}"]?.manifest?.version`),
			{ timeout: 15000, label: "已启用插件的运行版本" });
		assert.equal(runtime, version, `插件运行版本是 ${runtime}，目标版本是 ${version}`);
		for (const file of PLUGIN_ARTIFACTS) {
			assert.ok(fs.statSync(path.join(pluginDir, file), { throwIfNoEntry: false })?.isFile(),
				`安装后缺少插件文件：${file}`);
		}
		const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, "manifest.json"), "utf8"));
		assert.equal(manifest.id, PLUGIN_ID, "磁盘上的插件 ID 与目标不同");
		assert.equal(manifest.version, version, `磁盘上的版本是 ${manifest.version}，目标版本是 ${version}`);
		await checkViewer({ page, vault, workDir, repo });
		console.log(`PASS ${version}（${route}）：安装文件、运行版本、卡片与展开查看器均已核对。`);
	} finally {
		try {
			await session?.stop();
		} finally {
			cleanupWorkDir(workDir);
		}
	}
}

try {
	const { values, positionals } = parseArgs({
		options: { "host-install": { type: "boolean" } },
		allowPositionals: true,
	});
	assert.ok(positionals.length === 1 && /^\d+\.\d+\.\d+$/.test(positionals[0]),
		"用法：npm run release:verify-install -- <版本> [--host-install]");
	await verifyInstall(positionals[0], values["host-install"]);
} catch (error) {
	console.error(`FAIL: ${error.message}`);
	process.exitCode = 1;
}
