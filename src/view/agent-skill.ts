import { Modal, Notice } from "obsidian";
import { getCurrentLanguage, t } from "../i18n";
import {
	AgentSkillError, INSTRUCTIONS_PATH, SKILL_PATH, SKILL_PREVIEW,
	installAgentSkill, prepareAgentSkill,
} from "../io/agent-skill";

export class AgentSkillModal extends Modal {
	onOpen(): void {
		this.setTitle(t("agentSkill.title"));
		const adapter = this.app.vault.adapter;
		const language = getCurrentLanguage();
		const form = this.contentEl.createEl("form", { cls: "html-frame-agent-skill" });
		form.createEl("p", { text: t("agentSkill.target", { vault: this.app.vault.getName() }) });
		form.createEl("code", { text: SKILL_PATH });
		const overwriteNotice = form.createEl("p", { text: t("agentSkill.overwriteNotice") });
		overwriteNotice.hidden = true;
		form.createEl("pre", { text: SKILL_PREVIEW, attr: { tabindex: "0", "aria-label": SKILL_PATH } });

		const option = form.createEl("label");
		const include = option.createEl("input", { type: "checkbox" });
		option.createSpan({ text: t("agentSkill.includeInstructions", { path: INSTRUCTIONS_PATH }) });
		const replaceInstructionsNotice = form.createEl("p", {
			text: t("agentSkill.replaceInstructionsNotice", { path: INSTRUCTIONS_PATH }),
		});
		replaceInstructionsNotice.hidden = true;
		const instructions = form.createEl("pre", { attr: { tabindex: "0", "aria-label": INSTRUCTIONS_PATH } });
		instructions.hidden = true;
		const error = form.createDiv({ cls: "html-frame-agent-skill-error", attr: { role: "alert" } });
		const actions = form.createDiv({ cls: "html-frame-agent-skill-actions" });
		const cancel = actions.createEl("button", { text: t("cardSize.cancel"), attr: { type: "button" } });
		const install = actions.createEl("button", {
			cls: "mod-cta",
			text: t("agentSkill.confirm"),
			attr: { type: "submit" },
		});

		let plan: Awaited<ReturnType<typeof prepareAgentSkill>> | undefined;
		const showError = (failure: unknown, fallback: "readFailed" | "writeFailed") => {
			const issue = failure instanceof AgentSkillError ? failure.issue : fallback;
			const recovery = failure instanceof AgentSkillError ? failure.recovery : undefined;
			const message = t(`agentSkill.${issue}`, { skill: SKILL_PATH, instructions: INSTRUCTIONS_PATH }) +
				(recovery ? ` ${t("agentSkill.recovery", { path: recovery })}` : "");
			if (form.isConnected) error.textContent = message;
			else if (fallback === "writeFailed") new Notice(message);
		};
		const load = async () => {
			plan = undefined;
			include.disabled = install.disabled = true;
			instructions.hidden = true;
			overwriteNotice.hidden = true;
			replaceInstructionsNotice.hidden = true;
			install.textContent = t("agentSkill.confirm");
			error.textContent = "";
			try {
				plan = await prepareAgentSkill(adapter, include.checked, language);
				const overwritesSkill = plan.skill.before !== null && plan.skill.before !== plan.skill.after;
				overwriteNotice.hidden = !overwritesSkill;
				replaceInstructionsNotice.hidden = !plan.replacesInstructions;
				if (overwritesSkill || plan.replacesInstructions) install.textContent = t("agentSkill.overwrite");
				instructions.textContent = plan.instructionsPreview ?? "";
				instructions.hidden = !plan.instructions;
			} catch (failure) {
				showError(failure, "readFailed");
			} finally {
				include.disabled = false;
				install.disabled = !plan;
			}
		};
		const submit = async () => {
			if (install.disabled || !plan) return;
			include.disabled = cancel.disabled = install.disabled = true;
			error.textContent = "";
			try {
				await installAgentSkill(adapter, plan);
				new Notice(t(plan.instructions ? "agentSkill.doneWithInstructions" : "agentSkill.done"));
				if (form.isConnected) this.close();
			} catch (failure) {
				showError(failure, "writeFailed");
			} finally {
				include.disabled = cancel.disabled = false;
			}
		};
		cancel.addEventListener("click", () => this.close());
		include.addEventListener("change", () => { void load(); });
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			void submit();
		});
		void load();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
