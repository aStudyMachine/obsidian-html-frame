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

/**
 * 设置项替身：真实 Obsidian 的 Setting 在页面里建一行控件，
 * 这里只保留控件对象，让测试能触发 onChange。
 */
export class FakeControl {
	value: unknown;
	/** onChange 注册的回调；测试里直接调 `control.fire(newValue)` 模拟用户操作。 */
	handler: ((value: unknown) => unknown) | null = null;

	setPlaceholder(_text: string): this {
		return this;
	}
	setValue(value: unknown): this {
		this.value = value;
		return this;
	}
	setDisabled(_disabled: boolean): this {
		return this;
	}
	addOption(_value: string, _label: string): this {
		return this;
	}
	onChange(handler: (value: unknown) => unknown): this {
		this.handler = handler;
		return this;
	}
	/** 模拟用户改了值：先更新 value，再跑回调（真实控件也是这个顺序）。 */
	async fire(value: unknown): Promise<void> {
		this.value = value;
		await this.handler?.(value);
	}
}

export class Setting {
	containerEl: HTMLElement;
	name = "";
	desc = "";
	control = new FakeControl();

	constructor(containerEl: HTMLElement) {
		this.containerEl = containerEl;
		const el = document.createElement("div");
		el.className = "setting-item";
		containerEl.appendChild(el);
	}

	setName(name: string): this {
		this.name = name;
		return this;
	}

	setDesc(desc: string): this {
		this.desc = desc;
		return this;
	}

	addText(build: (control: FakeControl) => unknown): this {
		build(this.control);
		return this;
	}

	addToggle(build: (control: FakeControl) => unknown): this {
		build(this.control);
		return this;
	}

	addDropdown(build: (control: FakeControl) => unknown): this {
		build(this.control);
		return this;
	}
}

export type App = Record<string, unknown>;
