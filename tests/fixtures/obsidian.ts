/**
 * 单测用的 obsidian 替身。
 *
 * 只实现本仓库源码真正用到的部分：TFile / Notice / Menu / setIcon / setTooltip，
 * 以及 Obsidian 注入到全局的 createDiv / createEl / createSpan。
 * 真实 API 的行为差异不该在这里模拟——需要真实行为的部分走 tests/e2e。
 */

export class TFile {
	path: string;
	name: string;
	basename: string;
	extension: string;

	constructor(path: string) {
		this.path = path;
		this.name = path.slice(path.lastIndexOf("/") + 1);
		const dot = this.name.lastIndexOf(".");
		this.basename = dot > 0 ? this.name.slice(0, dot) : this.name;
		this.extension = dot > 0 ? this.name.slice(dot + 1) : "";
	}
}

export class TAbstractFile {
	path = "";
	name = "";
}

/** 记录被弹出的提示，断言降级与复制路径用得上。 */
export const notices: string[] = [];

export class Notice {
	constructor(message: string | DocumentFragment, _timeout?: number) {
		notices.push(String(message));
	}
}

export interface MenuItemRecord {
	title: string;
	icon?: string;
	callback?: () => void;
}

/** 记录菜单项，不真的弹窗。 */
export class Menu {
	items: MenuItemRecord[] = [];

	addItem(build: (item: FakeMenuItem) => void): this {
		const item = new FakeMenuItem();
		build(item);
		this.items.push({ title: item.title, icon: item.icon, callback: item.callback });
		return this;
	}

	addSeparator(): this {
		this.items.push({ title: "---" });
		return this;
	}

	showAtMouseEvent(_event: MouseEvent): void {
		// 无窗口环境不弹
	}

	showAtPosition(_position: { x: number; y: number }): void {
		// 无窗口环境不弹
	}
}

class FakeMenuItem {
	title = "";
	icon?: string;
	callback?: () => void;

	setTitle(title: string): this {
		this.title = title;
		return this;
	}

	setIcon(icon: string): this {
		this.icon = icon;
		return this;
	}

	onClick(callback: () => void): this {
		this.callback = callback;
		return this;
	}

	setDisabled(_disabled: boolean): this {
		return this;
	}
}

/** 记录 setIcon 调用，便于断言按钮图标。 */
export const icons: string[] = [];

export function setIcon(el: HTMLElement, icon: string): void {
	icons.push(icon);
	el.setAttribute("data-icon", icon);
}

export const tooltips: string[] = [];

export function setTooltip(el: HTMLElement, tooltip: string): void {
	tooltips.push(tooltip);
	el.setAttribute("aria-label", tooltip);
}

export class Modal {
	containerEl: HTMLElement;
	modalEl: HTMLElement;
	contentEl: HTMLElement;
	scope = { register: () => undefined };

	constructor(_app: unknown) {
		this.containerEl = document.createElement("div");
		this.modalEl = document.createElement("div");
		this.contentEl = document.createElement("div");
		this.modalEl.appendChild(this.contentEl);
		this.containerEl.appendChild(this.modalEl);
		document.body.appendChild(this.containerEl);
	}

	open(): void {
		// 无窗口环境不实现动画
	}

	close(): void {
		this.containerEl.remove();
	}
}

export class Plugin {}

/**
 * 平台信息。默认是桌面版，测试里可以改字段模拟移动端：
 *   Platform.isDesktopApp = false; Platform.isMobileApp = true;
 * 每次测试后记得还原（见 tests/render/card.test.ts 的 afterEach）。
 */
export const Platform = {
	isDesktop: true,
	isMobile: false,
	isDesktopApp: true,
	isMobileApp: false,
};

export class PluginSettingTab {}

export class SettingGroup {
        listEl: HTMLElement;
        private groupEl: HTMLElement;
        private nameEl: HTMLElement;

        constructor(containerEl: HTMLElement) {
                this.groupEl = containerEl.createDiv({ cls: "setting-group" });
                const heading = this.groupEl.createDiv({ cls: "setting-item setting-item-heading" });
                this.nameEl = heading.createDiv({ cls: "setting-item-name" });
                heading.createDiv({ cls: "setting-item-control" });
                this.groupEl.createDiv({ cls: "setting-group-search", attr: { tabindex: "-1" } });
                this.listEl = this.groupEl.createDiv({ cls: "setting-items" });
        }

        setHeading(text: string | DocumentFragment): this {
                // 真实 Obsidian 会把非字符串直接写入 textContent，DocumentFragment 会变成 [object DocumentFragment]。
                this.nameEl.textContent = String(text);
                return this;
        }
}

/** 设置项替身只创建测试需要的原生控件及事件。 */
export class Setting {
	settingEl: HTMLElement;
	controlEl: HTMLElement;

	constructor(containerEl: HTMLElement) {
		this.settingEl = containerEl.createDiv({ cls: "setting-item" });
		this.controlEl = this.settingEl.createDiv({ cls: "setting-item-control" });
	}

	setName(_name: string): this {
		return this;
	}

	setDesc(_desc: string): this {
		return this;
	}

	addText(build: (control: { inputEl: HTMLInputElement; setValue(value: string): unknown }) => unknown): this {
		const inputEl = this.controlEl.createEl("input");
		const control = {
			inputEl,
			setValue(value: string) {
				inputEl.value = value;
				return control;
			},
		};
		build(control);
		return this;
	}

	addToggle(build: (control: {
		toggleEl: HTMLInputElement;
		setValue(value: boolean): unknown;
		onChange(handler: (value: boolean) => unknown): void;
	}) => unknown): this {
		const toggleEl = this.controlEl.createEl("input", { attr: { type: "checkbox" } });
		const control = {
			toggleEl,
			setValue(value: boolean) {
				toggleEl.checked = value;
				return control;
			},
			onChange(handler: (value: boolean) => unknown) {
				toggleEl.addEventListener("change", () => handler(toggleEl.checked));
			},
		};
		build(control);
		return this;
	}

	addDropdown(build: (control: {
		selectEl: HTMLSelectElement;
		addOption(value: string, label: string): unknown;
		setValue(value: string): unknown;
		onChange(handler: (value: string) => unknown): void;
	}) => unknown): this {
		const selectEl = this.controlEl.createEl("select");
		const control = {
			selectEl,
			addOption(value: string, label: string) {
				selectEl.add(new Option(label, value));
				return control;
			},
			setValue(value: string) {
				selectEl.value = value;
				return control;
			},
			onChange(handler: (value: string) => unknown) {
				selectEl.addEventListener("change", () => handler(selectEl.value));
			},
		};
		build(control);
		return this;
	}

	addButton(build: (control: {
		setButtonText(text: string): unknown;
		onClick(handler: () => unknown): void;
	}) => unknown): this {
		const button = this.controlEl.createEl("button");
		const control = {
			setButtonText(text: string) {
				button.textContent = text;
				return control;
			},
			onClick(handler: () => unknown) {
				button.addEventListener("click", () => handler());
			},
		};
		build(control);
		return this;
	}
}

export class MarkdownView {}

export const editorInfoField = {};
export const editorLivePreviewField = {};

export function getLanguage(): string {
	return "en";
}

export type App = Record<string, unknown>;
