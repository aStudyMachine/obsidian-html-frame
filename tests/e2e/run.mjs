#!/usr/bin/env node
/**
 * CDP end-to-end 验收：真实启动 Obsidian（隔离 profile + 临时库），
 * 一条用例一次全新实例，跑完自动清理。
 *
 *   npm run test:e2e                 无 Obsidian 或没建样例库时 SKIP（不阻塞日常构建）
 *   npm run test:e2e -- --strict     环境不全时直接 FAIL
 *   npm run test:e2e -- --only=reading-view
 *   npm run test:e2e -- --verbose    打印每个阶段的耗时
 *
 * 前置：npm run build 且 npm run gen-vault（生成 test-vault/sandbox）。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { PLUGIN_ARTIFACTS } from "../../scripts/deploy-artifacts.mjs";
import { cleanupWorkDir, createSession, locateObsidian, prepareProfile, prepareVault } from "./lib/obsidian.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const sandbox = process.env.HF_E2E_SANDBOX ?? path.join(repo, "test-vault", "sandbox");
const template = process.env.HF_E2E_TEMPLATE && process.env.HF_E2E_TEMPLATE !== "none" ? process.env.HF_E2E_TEMPLATE : null;

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const verbose = args.includes("--verbose");
const only = args.find((arg) => arg.startsWith("--only="))?.slice("--only=".length) ?? null;

function log(message) {
	if (verbose) console.log(`    ${message}`);
}

function preflight() {
	const problems = [];
	if (process.platform !== "win32") problems.push("当前系统不是 Windows，本框架只支持 Windows 上的 Obsidian");

	const exe = locateObsidian();
	if (!exe) problems.push("找不到 Obsidian.exe（可用环境变量 OBSIDIAN_EXE 指定路径）");
	if (!fs.existsSync(sandbox)) problems.push(`样例库不存在：${sandbox}（先 npm run gen-vault）`);
	for (const file of PLUGIN_ARTIFACTS) {
		if (!fs.existsSync(path.join(repo, file))) problems.push(`缺少构建产物 ${file}（先 npm run build）`);
	}

	return { problems, exe };
}

async function loadCases() {
	const directory = path.join(here, "cases");
	const files = fs
		.readdirSync(directory)
		.filter((file) => file.endsWith(".e2e.mjs"))
		.sort();

	const cases = [];
	for (const file of files) {
		const module = await import(pathToFileURL(path.join(directory, file)).href);
		if (only && !file.includes(only) && !module.slug?.includes(only)) continue;
		cases.push({ file, ...module });
	}
	return cases;
}

async function diagnose(page) {
	if (!page) return null;
	try {
		return await page.ev(`(() => ({
      active: window.app?.workspace?.getActiveFile?.()?.path ?? null,
      cards: document.querySelectorAll('.html-frame-card').length,
      hosts: document.querySelectorAll('.html-frame-host').length,
      degraded: document.querySelectorAll('.html-frame-degraded').length,
      embeds: document.querySelectorAll('.internal-embed').length,
      iframeSrcdoc: (document.querySelector('.html-frame-card iframe')?.getAttribute('srcdoc') ?? '').length,
    }))()`);
	} catch {
		return null;
	}
}

async function runCase(testCase, env) {
	const started = Date.now();
	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `hf-e2e-${testCase.slug}-`));
	let session = null;

	try {
		const vault = prepareVault(workDir, sandbox, repo);
		const { profile } = prepareProfile(workDir, vault, template);
		session = await createSession({ exe: env.exe, profile, log });
		await testCase.run({ vault, repo, page: session.page, workDir });
		return { status: "pass", ms: Date.now() - started };
	} catch (error) {
		const snapshot = await diagnose(session?.page);
		return { status: "fail", ms: Date.now() - started, error, snapshot };
	} finally {
		try {
			if (session) await session.stop();
		} finally {
			cleanupWorkDir(workDir);
		}
	}
}

async function main() {
	const { problems, exe } = preflight();
	if (problems.length > 0) {
		const message = problems.join("；");
		if (strict) {
			console.error(`FAIL: ${message}`);
			process.exit(1);
		}
		console.log(`SKIP: ${message}`);
		return;
	}

	const cases = await loadCases();
	if (cases.length === 0) {
		const message = only ? `没有匹配 --only=${only} 的用例` : "tests/e2e/cases 下没有用例";
		if (strict) {
			console.error(`FAIL: ${message}`);
			process.exit(1);
		}
		console.log(`SKIP: ${message}`);
		return;
	}

	console.log(`HTML Frame CDP 验收 · ${cases.length} 条用例`);
	console.log(`  Obsidian  ${exe}`);
	console.log(`  样例库    ${sandbox}（每个用例复制到临时目录）`);
	console.log(`  模式      ${strict ? "strict（不可用即失败）" : "默认（不可用即跳过）"}`);
	console.log("");

	const results = [];
	for (const testCase of cases) {
		process.stdout.write(`▶ ${testCase.slug} ${testCase.name}${testCase.items ? `（${testCase.items}）` : ""}\n`);
		const result = await runCase(testCase, { exe });
		results.push({ testCase, ...result });
		if (result.status === "pass") {
			console.log(`  ✓ 通过 ${(result.ms / 1000).toFixed(1)}s`);
		} else {
			console.log(`  ✗ 失败 ${(result.ms / 1000).toFixed(1)}s`);
			console.log(`    ${result.error?.message ?? result.error}`);
			if (verbose && result.error?.stack) console.log(result.error.stack.split("\n").slice(1, 4).join("\n"));
			if (result.snapshot) console.log(`    现场：${JSON.stringify(result.snapshot)}`);
		}
	}

	const passed = results.filter((result) => result.status === "pass").length;
	const failed = results.length - passed;
	const total = results.reduce((sum, result) => sum + result.ms, 0);
	console.log("");
	console.log(`${passed} 通过，${failed} 失败，共 ${results.length} 条（${(total / 1000).toFixed(1)}s）`);
	process.exit(failed > 0 ? 1 : 0);
}

await main();
