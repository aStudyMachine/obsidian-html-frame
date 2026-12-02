import { describe, expect, it, vi } from "vitest";
import type { DataAdapter, Stat } from "obsidian";
import {
	INSTRUCTIONS_PATH, INSTRUCTIONS_PREVIEW, SKILL_PATH, SKILL_PREVIEW,
	installAgentSkill, prepareAgentSkill,
} from "../../src/io/agent-skill";

function makeAdapter(initial: Record<string, string> = {}) {
	const files = new Map(Object.entries(initial));
	const folders = new Set<string>();
	const io = {
		stat: vi.fn(async (path: string): Promise<Stat | null> => {
			const type = files.has(path) ? "file" : folders.has(path) ? "folder" : null;
			return type ? { type, ctime: 0, mtime: 0, size: 0 } : null;
		}),
		read: vi.fn(async (path: string) => files.get(path)!),
		write: vi.fn(async (path: string, text: string) => { files.set(path, text); }),
		process: vi.fn(async (path: string, apply: (text: string) => string) => {
			const text = apply(files.get(path)!);
			files.set(path, text);
			return text;
		}),
		mkdir: vi.fn(async (path: string) => { folders.add(path); }),
		copy: vi.fn(async (temp: string, path: string) => {
			if (files.has(path)) throw new Error("目标已存在");
			files.set(path, files.get(temp)!);
		}),
		remove: vi.fn(async (path: string) => { files.delete(path); }),
	} satisfies Partial<DataAdapter>;
	return { files, folders, io, adapter: io as unknown as DataAdapter };
}

describe("库内 Agent Skill 安装", () => {
	it("预览只读，可只安装 Skill，也可稍后创建 AGENTS.md", async () => {
		const { adapter, files, folders, io } = makeAdapter();
		const preview = await prepareAgentSkill(adapter, true);
		expect(preview.instructionsPreview).toBe(INSTRUCTIONS_PREVIEW);
		expect(files.size).toBe(0);
		expect(folders.size).toBe(0);

		await installAgentSkill(adapter, await prepareAgentSkill(adapter, false));
		expect(Object.fromEntries(files)).toEqual({ [SKILL_PATH]: SKILL_PREVIEW });
		await installAgentSkill(adapter, await prepareAgentSkill(adapter, true));
		expect(files.get(INSTRUCTIONS_PATH)).toBe(INSTRUCTIONS_PREVIEW + "\n");
		expect(io.process).not.toHaveBeenCalled();
	});

	it("同内容的手工副本可接管，新增指令时保留 BOM、CRLF 和原文", async () => {
		const legacy = "\uFEFF" + SKILL_PREVIEW.split("\n\n<!-- html-frame-maintenance:managed")[0].replace(/\n/g, "\r\n") + "\r\n";
		const original = "\uFEFF# 库规则\r\n\r\n保留指令。  \r\n";
		const { adapter, files } = makeAdapter({ [SKILL_PATH]: legacy, [INSTRUCTIONS_PATH]: original });
		await installAgentSkill(adapter, await prepareAgentSkill(adapter, true));
		expect(files.get(SKILL_PATH)).toBe(SKILL_PREVIEW);
		expect(files.get(INSTRUCTIONS_PATH)).toBe(original + "\r\n" + INSTRUCTIONS_PREVIEW.replace(/\n/g, "\r\n") + "\r\n");
	});

	it("更新已管理 Skill 并逐字保留自定义指令块，重复安装不写文件", async () => {
		const original = "# 其他规则\r\n\r\n" + INSTRUCTIONS_PREVIEW.replace("Read the", "Always read the").replace(/\n/g, "\r\n");
		const { adapter, files, io } = makeAdapter({
			[SKILL_PATH]: SKILL_PREVIEW.replace("Maintain HTML Frame Cards", "Old title"),
			[INSTRUCTIONS_PATH]: original,
		});
		const plan = await prepareAgentSkill(adapter, true);
		expect(plan.instructionsPreview).toContain("Always read the");
		await installAgentSkill(adapter, plan);
		await installAgentSkill(adapter, await prepareAgentSkill(adapter, true));
		expect(files.get(SKILL_PATH)).toBe(SKILL_PREVIEW);
		expect(files.get(INSTRUCTIONS_PATH)).toBe(original);
		expect(io.process).toHaveBeenCalledTimes(1);
		expect(io.write).toHaveBeenCalledTimes(1);
		expect(files.size).toBe(2);
	});

	it.each([
		"<!-- html-frame-maintenance:start -->",
		INSTRUCTIONS_PREVIEW + "\n\n" + INSTRUCTIONS_PREVIEW,
		"同一行 " + INSTRUCTIONS_PREVIEW,
	])("拒绝改动标记异常的 AGENTS.md，允许只安装 Skill", async (original) => {
		const { adapter, files } = makeAdapter({ [INSTRUCTIONS_PATH]: original });
		await expect(prepareAgentSkill(adapter, true)).rejects.toMatchObject({ issue: "instructionsConflict" });
		await installAgentSkill(adapter, await prepareAgentSkill(adapter, false));
		expect(files.get(INSTRUCTIONS_PATH)).toBe(original);
	});

	it("保留同名的非管理 Skill 和占用目录的文件", async () => {
		const otherSkill = makeAdapter({ [SKILL_PATH]: "another skill" });
		await expect(prepareAgentSkill(otherSkill.adapter, false)).rejects.toMatchObject({ issue: "skillConflict" });
		expect(otherSkill.files.get(SKILL_PATH)).toBe("another skill");

		const occupied = makeAdapter({ ".agents": "a file" });
		const plan = await prepareAgentSkill(occupied.adapter, true);
		await expect(installAgentSkill(occupied.adapter, plan)).rejects.toMatchObject({ issue: "skillConflict" });
		expect(Object.fromEntries(occupied.files)).toEqual({ ".agents": "a file" });
	});

	it("确认前 AGENTS.md 被外部编辑时，不写 Skill 或指令", async () => {
		const { adapter, files } = makeAdapter({ [INSTRUCTIONS_PATH]: "原文" });
		const plan = await prepareAgentSkill(adapter, true);
		files.set(INSTRUCTIONS_PATH, "外部编辑");
		await expect(installAgentSkill(adapter, plan)).rejects.toMatchObject({ issue: "stale" });
		expect(Object.fromEntries(files)).toEqual({ [INSTRUCTIONS_PATH]: "外部编辑" });
	});

	it("暂存后目标已被创建时，保留目标并清理暂存文件", async () => {
		const { adapter, files, io } = makeAdapter();
		const plan = await prepareAgentSkill(adapter, false);
		io.copy.mockImplementationOnce(async (_temp, path) => {
			files.set(path, "外部创建");
			throw new Error("目标已存在");
		});
		await expect(installAgentSkill(adapter, plan)).rejects.toMatchObject({ issue: "stale" });
		expect(Object.fromEntries(files)).toEqual({ [SKILL_PATH]: "外部创建" });
	});

	it("指令写入失败后保留已安装 Skill，重新预览可重试", async () => {
		const { adapter, files, io } = makeAdapter({ [INSTRUCTIONS_PATH]: "原文" });
		const plan = await prepareAgentSkill(adapter, true);
		io.process.mockRejectedValueOnce(new Error("写入失败"));
		await expect(installAgentSkill(adapter, plan)).rejects.toMatchObject({ issue: "instructionsFailed" });
		expect(files.get(SKILL_PATH)).toBe(SKILL_PREVIEW);
		expect(files.get(INSTRUCTIONS_PATH)).toBe("原文");
		expect(files.size).toBe(2);
		await installAgentSkill(adapter, await prepareAgentSkill(adapter, true));
		expect(files.get(INSTRUCTIONS_PATH)).toBe("原文\n\n" + INSTRUCTIONS_PREVIEW + "\n");
	});

	it("宿主中断覆盖后保留完整备份并返回恢复路径", async () => {
		const { adapter, files, io } = makeAdapter({ [INSTRUCTIONS_PATH]: "原文和其他库规则" });
		const plan = await prepareAgentSkill(adapter, true);
		io.process.mockImplementationOnce(async (path, apply) => {
			const text = apply(files.get(path)!);
			files.set(path, text.slice(0, 2));
			throw new Error("写入中断");
		});
		const backup = [...files.keys()].filter((path) => path.endsWith(".backup"));
		expect(backup).toHaveLength(0);
		await expect(installAgentSkill(adapter, plan)).rejects.toMatchObject({
			issue: "instructionsFailed",
			recovery: expect.stringMatching(/^AGENTS\.md\..+\.backup$/),
		});
		expect([...files].filter(([path]) => path.endsWith(".backup")).map(([, content]) => content))
			.toEqual(["原文和其他库规则"]);
		expect(files.get(SKILL_PATH)).toBe(SKILL_PREVIEW);
	});
});
