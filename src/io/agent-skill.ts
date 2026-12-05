import type { DataAdapter } from "obsidian";
import sourceSkill from "../../skills/html-frame-maintenance/SKILL.md?raw";
import sourceInstructionsEn from "../../skills/html-frame-maintenance/AGENTS.snippet.md?raw";
import sourceInstructionsZh from "../../skills/html-frame-maintenance/AGENTS.snippet.zh-CN.md?raw";
import type { Lang } from "../i18n";

const SKILL_DIR = ".agents/skills/html-frame-maintenance";
export const SKILL_PATH = `${SKILL_DIR}/SKILL.md`;
export const INSTRUCTIONS_PATH = "AGENTS.md";
const SKILL_MARKER = "<!-- html-frame-maintenance:managed -->";
const BLOCK_START = "<!-- html-frame-maintenance:start -->";
const BLOCK_END = "<!-- html-frame-maintenance:end -->";
export const SKILL_PREVIEW = `${normalize(sourceSkill).trimEnd()}\n\n${SKILL_MARKER}\n`;
const INSTRUCTIONS_PREVIEWS: Record<Lang, string> = {
	zh: normalize(sourceInstructionsZh).trimEnd(),
	en: normalize(sourceInstructionsEn).trimEnd(),
};
const activeInstalls = new WeakSet<DataAdapter>();

interface FileChange {
	path: string;
	before: string | null;
	after: string;
}

interface InstallPlan {
	skill: FileChange;
	instructions?: FileChange;
	instructionsPreview?: string;
	replacesInstructions?: boolean;
}

export type AgentSkillIssue = "skillConflict" | "instructionsConflict" | "stale" | "busy" | "readFailed" | "writeFailed" | "instructionsFailed";

export class AgentSkillError extends Error {
	constructor(readonly issue: AgentSkillIssue, readonly recovery?: string) {
		super(issue);
	}
}

function normalize(text: string): string {
	return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

async function readFile(adapter: DataAdapter, path: string): Promise<string | null> {
	const stat = await adapter.stat(path);
	if (!stat) return null;
	if (stat.type !== "file") {
		throw new AgentSkillError(path === SKILL_PATH ? "skillConflict" : "instructionsConflict");
	}
	return adapter.read(path);
}

function prepareInstructions(before: string | null, language: Lang): { change: FileChange; preview: string; replacesBlock?: boolean } {
	const original = before ?? "";
	const preview = INSTRUCTIONS_PREVIEWS[language];
	const newline = original.includes("\r\n") ? "\r\n" : "\n";
	const lines = normalize(original).split("\n");
	const start = lines.findIndex((line) => line.trim() === BLOCK_START);
	const end = lines.findIndex((line) => line.trim() === BLOCK_END);
	const starts = original.split(BLOCK_START).length - 1;
	const ends = original.split(BLOCK_END).length - 1;
	if (starts || ends) {
		if (starts !== 1 || ends !== 1 || start < 0 || end <= start) {
			throw new AgentSkillError("instructionsConflict");
		}
		const blockStart = original.indexOf(BLOCK_START);
		const blockEnd = original.indexOf(BLOCK_END) + BLOCK_END.length;
		const previousBlock = original.slice(blockStart, blockEnd);
		const replacesBlock = normalize(previousBlock) !== preview;
		const blockNewline = previousBlock.match(/\r\n?|\n/)?.[0] ?? newline;
		const after = replacesBlock
			? original.slice(0, blockStart) + preview.replace(/\n/g, blockNewline) + original.slice(blockEnd)
			: original;
		return {
			change: { path: INSTRUCTIONS_PATH, before, after },
			preview,
			replacesBlock,
		};
	}
	const separator = !normalize(original) || /(?:\r?\n){2}$/.test(original)
		? ""
		: original.endsWith("\n") ? newline : newline + newline;
	const block = preview.replace(/\n/g, newline);
	return {
		change: { path: INSTRUCTIONS_PATH, before, after: original + separator + block + newline },
		preview,
	};
}

export async function prepareAgentSkill(adapter: DataAdapter, includeInstructions: boolean, language: Lang): Promise<InstallPlan> {
	try {
		const before = await readFile(adapter, SKILL_PATH);
		const skill = { path: SKILL_PATH, before, after: SKILL_PREVIEW };
		if (!includeInstructions) return { skill };
		const { change, preview, replacesBlock } = prepareInstructions(await readFile(adapter, INSTRUCTIONS_PATH), language);
		return { skill, instructions: change, instructionsPreview: preview, replacesInstructions: replacesBlock };
	} catch (error) {
		if (error instanceof AgentSkillError) throw error;
		throw new AgentSkillError("readFailed");
	}
}

async function verifyBefore(adapter: DataAdapter, change: FileChange): Promise<void> {
	if (await readFile(adapter, change.path) !== change.before) throw new AgentSkillError("stale");
}

async function replaceFile(adapter: DataAdapter, change: FileChange, before: string): Promise<void> {
	const backup = `${change.path}.${crypto.randomUUID()}.backup`;
	let retainBackup = false;
	let writing = false;
	try {
		await adapter.write(backup, before);
		if (await adapter.read(backup) !== before) throw new AgentSkillError("writeFailed");
		await adapter.process(change.path, (current) => {
			if (current !== before) throw new AgentSkillError("stale");
			writing = true;
			return change.after;
		});
		if (await adapter.read(change.path) !== change.after) throw new AgentSkillError("writeFailed");
	} catch (error) {
		// 宿主可能已开始覆盖原文件，保留原文备份以便恢复。
		retainBackup = writing;
		if (retainBackup) throw new AgentSkillError("writeFailed", backup);
		throw error;
	} finally {
		if (!retainBackup) await adapter.remove(backup).catch(() => {});
	}
}

async function applyChange(adapter: DataAdapter, change: FileChange): Promise<void> {
	if (change.before === change.after) {
		await verifyBefore(adapter, change);
		return;
	}
	if (change.before !== null) {
		await replaceFile(adapter, change, change.before);
		return;
	}

	if (change.path === SKILL_PATH) {
		for (const dir of [".agents", ".agents/skills", SKILL_DIR]) {
			const stat = await adapter.stat(dir);
			if (stat?.type === "file") throw new AgentSkillError("skillConflict");
			if (!stat) {
				try {
					await adapter.mkdir(dir);
				} catch (error) {
					if ((await adapter.stat(dir))?.type !== "folder") throw error;
				}
			}
		}
	}
	// 校验暂存内容后用拒绝覆盖的 copy 创建目标。
	const temp = `${change.path}.${crypto.randomUUID()}.tmp`;
	try {
		await adapter.write(temp, change.after);
		if (await adapter.read(temp) !== change.after) throw new AgentSkillError("writeFailed");
		await verifyBefore(adapter, change);
		try {
			await adapter.copy(temp, change.path);
		} catch (error) {
			await verifyBefore(adapter, change);
			throw error;
		}
	} finally {
		await adapter.remove(temp).catch(() => {});
	}
}

export async function installAgentSkill(adapter: DataAdapter, plan: InstallPlan): Promise<void> {
	if (activeInstalls.has(adapter)) throw new AgentSkillError("busy");
	activeInstalls.add(adapter);
	try {
		await verifyBefore(adapter, plan.skill);
		if (plan.instructions) await verifyBefore(adapter, plan.instructions);
		await applyChange(adapter, plan.skill);
		if (plan.instructions) {
			try {
				await applyChange(adapter, plan.instructions);
			} catch (error) {
				throw new AgentSkillError("instructionsFailed", error instanceof AgentSkillError ? error.recovery : undefined);
			}
		}
	} catch (error) {
		if (error instanceof AgentSkillError) throw error;
		throw new AgentSkillError("writeFailed");
	} finally {
		activeInstalls.delete(adapter);
	}
}
