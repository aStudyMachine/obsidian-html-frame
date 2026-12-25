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

/**
 * 声明式设置定义。跟 Obsidian 的类型对齐到单测需要的程度。
 */
export interface SettingDefinitionBase {
	name: string;
	desc?: string | DocumentFragment;
	aliases?: string[];
	searchable?: boolean | (() => boolean);
	visible?: boolean | (() => boolean);
}

export interface SettingDefinitionRender extends SettingDefinitionBase {
	render: (setting: Setting, group: SettingGroup) => void | (() => void);
}

export interface SettingDefinitionGroup {
	type: "group" | "list";
	heading?: string;
	cls?: string;
	items?: SettingDefinitionItem[];
	visible?: boolean | (() => boolean);
}

export type SettingDefinitionItem = SettingDefinitionRender | SettingDefinitionGroup;

export class SettingGroup {
	groupEl: HTMLElement;
	listEl: HTMLElement;
	private nameEl: HTMLElement;
	private headerEl: HTMLElement;

	constructor(containerEl: HTMLElement) {
		this.groupEl = containerEl.createDiv({ cls: "setting-group" });
		this.headerEl = this.groupEl.createDiv({ cls: "setting-item setting-item-heading" });
		this.nameEl = this.headerEl.createDiv({ cls: "setting-item-name" });
		this.headerEl.createDiv({ cls: "setting-item-control" });
		this.groupEl.createDiv({ cls: "setting-group-search", attr: { tabindex: "-1" } });
		this.listEl = this.groupEl.createDiv({ cls: "setting-items" });
	}

	setHeading(text: string | DocumentFragment): this {
		// 真实 Obsidian 会把非字符串直接写入 textContent，DocumentFragment 会变成 [object DocumentFragment]。
		const value = String(text);
		this.nameEl.textContent = value;
		// 空标题时标题会被摘掉，非空才回到分组顶部。
		if (!value) {
			this.headerEl.remove();
		} else if (!this.headerEl.isConnected) {
			this.groupEl.prepend(this.headerEl);
		}
		return this;
	}

	addClass(...cls: string[]): this {
		this.groupEl.classList.add(...cls);
		return this;
	}

	addSetting(build: (setting: Setting) => void): Setting {
		const setting = new Setting(this.listEl);
		build(setting);
		return setting;
	}

	addSearch(): this {
		return this;
	}

	addExtraButton(): this {
		return this;
	}
}

/**
 * 设置页替身。
 *
 * 真实的 Obsidian 会用 `getSettingDefinitions()` 声明式渲染设置页；
 * 这里复刻一份最小渲染器，让单测能覆盖真实的渲染路径。
 */
export class PluginSettingTab {
	containerEl: HTMLElement;
	app: unknown;
	plugin: unknown;
	settingItems: SettingDefinitionItem[] = [];

	constructor(app?: unknown, plugin?: unknown) {
		this.app = app;
		this.plugin = plugin;
		this.containerEl = document.createElement("div");
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [];
	}

	/** 重新渲染整页：清空容器，按分组和定义重建设置项。 */
	update(): void {
		this.settingItems = this.getSettingDefinitions();
		this.containerEl.empty();
		for (const definition of this.settingItems) {
			if (!("type" in definition)) continue;
			const group = new SettingGroup(this.containerEl);
			if (definition.heading) group.setHeading(definition.heading);
			for (const item of definition.items ?? []) {
				if (!("render" in item)) continue;
				const setting = new Setting(group.listEl);
				setting.setName(item.name);
				if (item.desc !== undefined) setting.setDesc(item.desc as string);
				const visible = typeof item.visible === "function" ? item.visible() : item.visible !== false;
				setting.settingEl.hidden = !visible;
				item.render(setting, group);
			}
		}
	}

	refreshDomState(): void {
		// 单测里没有依赖可见性谓词的状态变化，空实现即可。
	}
}

/** 设置项替身只创建测试需要的原生控件及事件。 */
export class Setting {
	settingEl: HTMLElement;
	infoEl: HTMLElement;
	nameEl: HTMLElement;
	descEl: HTMLElement;
	controlEl: HTMLElement;

	constructor(containerEl: HTMLElement) {
		this.settingEl = containerEl.createDiv({ cls: "setting-item" });
		this.infoEl = this.settingEl.createDiv({ cls: "setting-item-info" });
		this.nameEl = this.infoEl.createDiv({ cls: "setting-item-name" });
		this.descEl = this.infoEl.createDiv({ cls: "setting-item-description" });
		this.controlEl = this.settingEl.createDiv({ cls: "setting-item-control" });
	}

	setName(name: string): this {
		this.nameEl.textContent = name;
		return this;
	}

	setDesc(desc: string): this {
		this.descEl.textContent = desc;
		return this;
	}

	setClass(cls: string): this {
		this.settingEl.classList.add(...cls.split(" ").filter(Boolean));
		return this;
	}

	setDisabled(disabled: boolean): this {
		this.settingEl.classList.toggle("is-disabled", disabled);
		return this;
	}

	clear(): this {
		this.controlEl.empty();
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

/**
 * requestUrl 替身。
 *
 * 真实 Obsidian 的 `requestUrl` 走宿主网络层，单测里改成可注入的处理器：
 * 测试用 `setRequestUrlHandler` 覆盖行为，用 `resetRequestUrlHandler` 还原默认行为。
 */
export interface RequestUrlRequest {
	url: string;
	method?: string;
	headers?: Record<string, string>;
}

export interface RequestUrlResponse {
	status: number;
	text: string;
	arrayBuffer?: ArrayBuffer;
}

export type RequestUrlHandler = (request: RequestUrlRequest) => Promise<RequestUrlResponse>;

const defaultRequestUrlHandler: RequestUrlHandler = async () => {
	throw new Error("requestUrl 替身未配置处理器");
};

let requestUrlHandler: RequestUrlHandler = defaultRequestUrlHandler;

/** 覆盖 requestUrl 行为，返回还原函数。 */
export function setRequestUrlHandler(handler: RequestUrlHandler): () => void {
	const previous = requestUrlHandler;
	requestUrlHandler = handler;
	return () => {
		requestUrlHandler = previous;
	};
}

/** 还原为默认（抛错）的 requestUrl 行为。 */
export function resetRequestUrlHandler(): void {
	requestUrlHandler = defaultRequestUrlHandler;
}

export async function requestUrl(request: RequestUrlRequest): Promise<RequestUrlResponse> {
	return requestUrlHandler(request);
}
