import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";

import { deployArtifacts } from "../../scripts/deploy-artifacts.mjs";

it("在同一秒部署多个库时分别备份各库旧文件", () => {
	const tempRoot = realpathSync(tmpdir());
	const workDir = mkdtempSync(path.join(tempRoot, "html-frame-deploy-test-"));
	const artifact = "styles.css";
	const backupRoot = path.join(workDir, "backups");
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
	try {
		writeFileSync(path.join(workDir, artifact), "new");
		const backups = ["first", "second"].map((vault) => {
			const pluginDir = path.join(workDir, vault, "html-frame");
			mkdirSync(pluginDir, { recursive: true });
			writeFileSync(path.join(pluginDir, artifact), vault);
			return deployArtifacts(workDir, pluginDir, backupRoot, [artifact]);
		});

		expect(backups[0]).not.toBe(backups[1]);
		expect(readFileSync(path.join(backups[0]!, artifact), "utf8")).toBe("first");
		expect(readFileSync(path.join(backups[1]!, artifact), "utf8")).toBe("second");
	} finally {
		vi.useRealTimers();
		expect(path.dirname(realpathSync(workDir))).toBe(tempRoot);
		rmSync(workDir, { recursive: true, force: true });
	}
});
