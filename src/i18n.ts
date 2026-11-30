/**
 * 文案表。键名全小写点分，值用 {name} 占位。
 * 加语种只需在每个条目里加一列，不改调用点。
 */

export type Lang = "zh" | "en";

type Entry = { zh: string; en: string };

const TEXT: Record<string, Entry> = {
	"plugin.name": { zh: "HTML Frame", en: "HTML Frame" },

	// 工具条
	"toolbar.refresh": { zh: "刷新", en: "Refresh" },
	"toolbar.editSource": { zh: "编辑源码", en: "Edit source" },
	"toolbar.openExternal": { zh: "在浏览器中打开", en: "Open in browser" },
	"toolbar.more": { zh: "更多", en: "More" },
	"toolbar.expand": { zh: "展开查看", en: "Expand" },
	"toolbar.copyPath": { zh: "复制路径", en: "Copy path" },
	"toolbar.copied": { zh: "已复制路径", en: "Path copied" },

	// 降级
	"degraded.notFound": { zh: "找不到文件：{path}", en: "File not found: {path}" },
	"degraded.readFailed": { zh: "读取失败：{path}", en: "Failed to read: {path}" },
	"degraded.tooLarge": { zh: "文件超过 {size}，已跳过渲染：{path}", en: "File exceeds {size}, not rendered: {path}" },
	"degraded.reveal": { zh: "定位文件", en: "Show in folder" },
	"degraded.openExternal": { zh: "外部打开", en: "Open externally" },
	"degraded.retry": { zh: "重试", en: "Retry" },

	// 提示
	"notice.conflict": {
		zh: "检测到 Embed HTML 插件与本插件同时启用。两者会重复渲染 HTML 嵌入，请停用其中一个。",
		en: "Embed HTML and HTML Frame are both enabled. HTML embeds will render twice. Please disable one of them.",
	},
	"notice.extensionBusy": {
		zh: "html/htm 扩展名已被其他插件占用，「编辑源码」入口不可用；卡片渲染不受影响。",
		en: "The html/htm extension is taken by another plugin. \"Edit source\" is unavailable; card rendering is unaffected.",
	},
	"notice.copyFailed": { zh: "复制失败", en: "Copy failed" },
"notice.desktopOnly": {
	zh: "这个操作需要桌面版 Obsidian。",
	en: "This action requires desktop Obsidian.",
},

	// 设置页
	"settings.heading": { zh: "HTML Frame 设置", en: "HTML Frame settings" },
	"settings.maxHeight.name": { zh: "卡片高度上限", en: "Max card height" },
	"settings.maxHeight.desc": {
		zh: "超出后卡片内部滚动。可写 70vh、600px 这类 CSS 长度。",
		en: "Content taller than this scrolls inside the card. Accepts CSS lengths like 70vh or 600px.",
	},
	"settings.defaultWidth.name": { zh: "默认宽度", en: "Default width" },
	"settings.defaultWidth.desc": {
		zh: "引用未指定宽度时使用。可写 100%、920px。",
		en: "Used when the embed has no width. Accepts 100% or 920px.",
	},
	"settings.minHeight.name": { zh: "卡片最小高度", en: "Min card height" },
	"settings.minHeight.desc": {
		zh: "首帧占位高度，避免加载瞬间塌成一条线。",
		en: "Placeholder height before the content is measured.",
	},
	"settings.allowScripts.name": { zh: "允许执行脚本", en: "Allow scripts" },
	"settings.allowScripts.desc": {
		zh: "开启后 HTML 里的 <script> 会执行。安全性显著下降，只对你完全信任的文件开启。",
		en: "Runs <script> inside embedded HTML. This significantly weakens isolation; enable only for files you fully trust.",
	},
	"settings.allowScripts.warning": {
		zh: "警告：开启后嵌入的 HTML 可执行任意脚本，能读取你在这台机器上的文件、访问网络。仅用于你完全信任的内容。",
		en: "Warning: embedded HTML can run arbitrary scripts with access to local files and the network. Use only with content you fully trust.",
	},
	"settings.lazyMount.name": { zh: "懒挂载", en: "Lazy mount" },
	"settings.lazyMount.desc": {
		zh: "卡片滚动到可视区前 200px 时才加载内容。关闭后打开笔记即全部加载。",
		en: "Load content only when the card is within 200px of the viewport.",
	},
	"settings.language.name": { zh: "界面语言", en: "Language" },
	"settings.language.desc": { zh: "自动跟随 Obsidian 语言。", en: "Follows Obsidian's language." },
	"settings.language.auto": { zh: "自动", en: "Auto" },
	"settings.debug.name": { zh: "调试日志", en: "Debug logging" },
	"settings.debug.desc": { zh: "在开发者控制台输出渲染细节。", en: "Log rendering details to the developer console." },
	"settings.appearance.name": { zh: "卡片外观", en: "Card appearance" },
	"settings.appearance.desc": {
		zh: "留空则继承 Obsidian 当前主题。",
		en: "Leave empty to inherit the current Obsidian theme.",
	},
	"settings.appearance.border": { zh: "边框", en: "Border" },
	"settings.appearance.radius": { zh: "圆角", en: "Corner radius" },
	"settings.appearance.padding": { zh: "内边距", en: "Padding" },
	"settings.appearance.background": { zh: "背景", en: "Background" },
	"settings.maxFileSize.name": { zh: "跳过超大文件", en: "Skip oversized files" },
	"settings.maxFileSize.desc": {
		zh: "超过该大小的 HTML 不渲染，显示降级卡片。填 0 表示不限制。",
		en: "HTML files above this size are not rendered. Set 0 for no limit.",
	},

	// 查看器
	"viewer.title": { zh: "展开查看", en: "Expanded view" },
	"viewer.close": { zh: "关闭", en: "Close" },

	// 其它
	"print.placeholder": {
		zh: "此处为 HTML 嵌入，请用外部打开查看。",
		en: "HTML embed — open externally to view.",
	},
};

let current: Lang = "zh";

export function setLanguage(lang: Lang): void {
	current = lang;
}

export function getLanguage(): Lang {
	return current;
}

/** 从 Obsidian 的 locale 字符串推断。zh / zh-TW 都给中文，其余给英文。 */
export function resolveLanguage(locale: string | undefined): Lang {
	if (!locale) return "zh";
	return locale.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export function t(key: string, vars?: Record<string, string | number>): string {
	const entry = TEXT[key];
	if (!entry) {
		if (typeof console !== "undefined") console.warn(`[html-frame] i18n 缺键：${key}`);
		return key;
	}
	let text = entry[current] ?? entry.zh;
	if (vars) {
		for (const [k, v] of Object.entries(vars)) {
			text = text.split(`{${k}}`).join(String(v));
		}
	}
	return text;
}

/** 供测试使用：拿到全部键，便于断言没有遗漏。 */
export function allKeys(): string[] {
	return Object.keys(TEXT);
}

export function hasKey(key: string): boolean {
	return key in TEXT;
}
