import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../scripts/check-release.mjs", import.meta.url));
const tempRoot = realpathSync(tmpdir());
const notes = "docs/release-notes/0.1.2.md";
let workspace: string;

function write(file: string, content: string) {
	writeFileSync(path.join(workspace, file), content);
}

function check() {
	return spawnSync(process.execPath, [script], { cwd: workspace, encoding: "utf8" });
}

beforeEach(() => {
	workspace = mkdtempSync(path.join(tempRoot, "html-frame-release-test-"));
	write("manifest.json", '{"version":"0.1.2","minAppVersion":"1.15.0"}');
	write("package.json", '{"version":"0.1.2"}');
	write("package-lock.json", '{"version":"0.1.2","packages":{"":{"version":"0.1.2"}}}');
	write("versions.json", '{"0.1.0":"1.15.0","0.1.2":"1.15.0"}');
	mkdirSync(path.dirname(path.join(workspace, notes)), { recursive: true });
});

afterEach(() => {
	expect(path.dirname(realpathSync(workspace))).toBe(tempRoot);
	rmSync(workspace, { recursive: true, force: true });
});

it("发布元数据一致时只输出供工作流使用的版本号", () => {
	write(notes, "## English\nRelease notes\n\n## 简体中文\n版本说明\n");
	expect(check()).toMatchObject({ status: 0, stdout: "0.1.2\n", stderr: "" });
});

it("拒绝缺失或只有空白的发布说明", () => {
	expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(notes) });
	write(notes, " \r\n\t");
	expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(notes) });
});

it.each([
	["manifest.json", '{"version":"v0.1.2","minAppVersion":"1.15.0"}', "version must use x.y.z"],
	["package.json", '{"version":"0.1.1"}', "package.json version"],
	["package-lock.json", '{"version":"0.1.1","packages":{"":{"version":"0.1.2"}}}', "package-lock.json version"],
	["package-lock.json", '{"version":"0.1.2","packages":{"":{"version":"0.1.1"}}}', 'packages[""].version'],
	["versions.json", '{"0.1.2":"1.14.0"}', "versions.json[0.1.2]"],
])("拒绝 %s 中无效或不一致的发布字段", (file, content, field) => {
	write(file, content);
	write(notes, "## English\nNotes\n");
	expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining(field) });
});
