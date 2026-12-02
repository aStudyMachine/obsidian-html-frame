import { Modal, type App } from "obsidian";
import { t } from "../i18n";
import { sanitizeLength, type SizeIntent } from "../parse/embed-ref";
import type { SaveCardSize } from "../live/card-size-source";

export class CardSizeModal extends Modal {
	constructor(app: App, private readonly size: SizeIntent, private readonly save: SaveCardSize) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(t("toolbar.cardSize"));
		const form = this.contentEl.createEl("form", { cls: "html-frame-size-form", attr: { novalidate: "" } });
		const width = this.addDimension(form, t("cardSize.width"), [
			["", t("cardSize.inherit")],
			["100%", t("settings.defaultWidth.full")],
			["80%", t("settings.defaultWidth.narrow")],
			["custom", t("settings.custom")],
		], this.size.width, "720", t("cardSize.widthPercent"));
		const height = this.addDimension(form, t("cardSize.height"), [
			["", t("cardSize.autoHeight")],
			["custom", t("cardSize.fixedHeight")],
		], this.size.height, "600", t("cardSize.heightPercent"));
		const error = form.createDiv({ cls: "html-frame-size-error", attr: { role: "alert" } });
		const actions = form.createDiv({ cls: "html-frame-size-actions" });
		const reset = actions.createEl("button", { text: t("cardSize.reset"), attr: { type: "button" } });
		const cancel = actions.createEl("button", { text: t("cardSize.cancel"), attr: { type: "button" } });
		const save = actions.createEl("button", { cls: "mod-cta", text: t("cardSize.save"), attr: { type: "submit" } });
		const fields = [width.select, width.input, width.unit, height.select, height.input, height.unit, reset, cancel, save];
		reset.addEventListener("click", () => {
			width.select.value = height.select.value = "";
			width.sync();
			height.sync();
			error.textContent = "";
		});
		cancel.addEventListener("click", () => this.close());
		const saveSize = async (size: SizeIntent): Promise<void> => {
			fields.forEach((field) => { field.disabled = true; });
			try {
				const saved = await this.save(size);
				if (saved) this.close();
				else error.textContent = t("cardSize.stale");
			} catch {
				error.textContent = t("cardSize.failed");
			} finally {
				fields.forEach((field) => { field.disabled = false; });
			}
		};
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			if (save.disabled) return;
			const nextWidth = width.read();
			const nextHeight = height.read();
			if (nextWidth === null || nextHeight === null) {
				error.textContent = t("cardSize.invalid");
				(nextWidth === null ? width.input : height.input).focus();
				return;
			}
			error.textContent = "";
			void saveSize({ width: nextWidth, height: nextHeight });
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private addDimension(
		form: HTMLFormElement,
		label: string,
		options: readonly [value: string, label: string][],
		current: string | undefined,
		placeholder: string,
		percentLabel: string,
	) {
		const row = form.createDiv({ cls: "html-frame-size-row" });
		const control = row.createEl("label", { text: label });
		const select = control.createEl("select", { cls: "dropdown" });
		for (const [value, text] of options) select.createEl("option", { text, value });
		select.value = options.some(([value]) => value === (current ?? "")) ? current ?? "" : "custom";
		const custom = row.createDiv({ cls: "html-frame-size-custom" });
		const input = custom.createEl("input", {
			attr: { type: "number", inputmode: "decimal", step: "any", "aria-label": t("cardSize.number", { name: label }), placeholder },
		});
		const unit = custom.createEl("select", { cls: "dropdown", attr: { "aria-label": t("cardSize.unit", { name: label }) } });
		unit.createEl("option", { value: "px", text: t("cardSize.pixels") });
		unit.createEl("option", { value: "%", text: percentLabel });

		const [, initialNumber = "", suffix = ""] = current?.match(/^(-?\d+(?:\.\d+)?)(.*)$/) ?? [];
		const initialUnit = suffix.toLowerCase() || "px";
		if (initialUnit !== "px" && initialUnit !== "%") {
			unit.createEl("option", { value: initialUnit, text: t("cardSize.existingUnit", { unit: initialUnit }) });
		}
		input.value = initialNumber;
		unit.value = initialUnit;

		const sync = () => { custom.hidden = select.value !== "custom"; };
		select.addEventListener("change", sync);
		sync();
		const read = () => {
			if (select.value !== "custom") return select.value || undefined;
			if (input.value === initialNumber && unit.value === initialUnit && current !== undefined) return current;
			if (!Number.isFinite(input.valueAsNumber) || input.valueAsNumber <= 0) return null;
			return sanitizeLength(`${input.valueAsNumber}${unit.value}`) ?? null;
		};
		return { select, input, unit, sync, read };
	}
}
