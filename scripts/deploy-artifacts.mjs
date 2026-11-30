/**
 * 部署到 vault 的公共实现：备份 → 拷文件 → SHA-256 校验。
 *
 * 备份放到 .agents/deploy-backups/<时间戳>-<插件 id>/，出问题可以原地回滚。
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

function sha256(file) {
	return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** 时间戳：2026-11-30T18-59-45 这种可排序、无冒号（Windows 文件名不允许）的形态。 */
function stamp() {
	return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

/**
 * 把 cwd 下的产物拷进 pluginDir。
 *
 * @param {string} cwd 项目根目录
 * @param {string} pluginDir vault 里的插件目录
 * @param {string} backupRoot 备份根目录
 * @param {string[]} artifacts 要拷的文件名
 * @param {string[]} keepExistingOnBackup 备份时也要一并收录的已有产物（--css-only 用）
 * @returns {string|null} 备份目录；没有旧文件时返回 null
 */
export function deployArtifacts(cwd, pluginDir, backupRoot, artifacts, keepExistingOnBackup = []) {
	mkdirSync(pluginDir, { recursive: true });

	// 先备份：把将要被覆盖的旧文件连同其它已有产物一起存一份
	const existing = [...new Set([...artifacts, ...keepExistingOnBackup])].filter((file) =>
		existsSync(path.join(pluginDir, file)),
	);
	let backup = null;
	if (existing.length > 0) {
		backup = path.join(backupRoot, `${stamp()}-${path.basename(pluginDir)}`);
		mkdirSync(backup, { recursive: true });
		for (const file of existing) {
			copyFileSync(path.join(pluginDir, file), path.join(backup, file));
		}
	}

	// 再拷：拷完立刻逐文件校验，任何一个不一致就报错（此时旧文件还在备份里）
	for (const file of artifacts) {
		const source = path.join(cwd, file);
		if (!statSync(source, { throwIfNoEntry: false })?.isFile()) {
			throw new Error(`产物缺失：${file}`);
		}
		const target = path.join(pluginDir, file);
		copyFileSync(source, target);
		const expected = sha256(source);
		const actual = sha256(target);
		if (expected !== actual) {
			throw new Error(`校验失败：${file}（期望 ${expected}，实际 ${actual}）`);
		}
	}

	return backup;
}
