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
	"toolbar.cardSize": { zh: "调整尺寸", en: "Adjust size" },
	"toolbar.copyPath": { zh: "复制路径", en: "Copy path" },
	"toolbar.copied": { zh: "已复制路径", en: "Path copied" },

	"cardSize.width": { zh: "宽度", en: "Width" },
	"cardSize.height": { zh: "高度", en: "Height" },
	"cardSize.inherit": { zh: "跟随默认", en: "Use default width" },
	"cardSize.autoHeight": { zh: "自动测高", en: "Automatic height" },
	"cardSize.fixedHeight": { zh: "固定高度", en: "Fixed height" },
	"cardSize.number": { zh: "{name}数值", en: "{name} value" },
	"cardSize.unit": { zh: "{name}单位", en: "{name} unit" },
	"cardSize.pixels": { zh: "像素（px）", en: "Pixels (px)" },
	"cardSize.widthPercent": { zh: "笔记内容区宽度的 %", en: "% of note content width" },
	"cardSize.heightPercent": { zh: "窗口高度的 %", en: "% of window height" },
	"cardSize.existingUnit": { zh: "当前单位（{unit}）", en: "Current unit ({unit})" },
	"cardSize.reset": { zh: "恢复默认", en: "Restore defaults" },
	"cardSize.cancel": { zh: "取消", en: "Cancel" },
	"cardSize.save": { zh: "保存", en: "Save" },
	"cardSize.invalid": { zh: "请输入大于 0 的数字。", en: "Enter a number greater than 0." },
	"cardSize.unavailable": {
		zh: "无法定位这条 HTML 嵌入。可切换笔记视图后重试，或直接编辑嵌入语法。",
		en: "Could not locate this HTML embed. Switch note views and try again, or edit the embed syntax directly.",
	},
	"cardSize.stale": {
		zh: "笔记或卡片位置已变化。请关闭此窗口，从卡片重新打开尺寸设置。",
		en: "The note or embed position has changed. Close this dialog and reopen it from the card.",
	},
	"cardSize.failed": { zh: "保存尺寸失败，请重试。", en: "Could not save the card size. Try again." },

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
	"settings.custom": { zh: "自定义", en: "Custom" },
	"settings.custom.name": { zh: "自定义{name}", en: "Custom {name}" },
	"settings.security": { zh: "安全", en: "Security" },
	"settings.advanced": { zh: "进阶设置", en: "Advanced settings" },
	"settings.maxHeight.name": { zh: "卡片高度上限", en: "Max card height" },
	"settings.maxHeight.desc": {
		zh: "内容超过这个高度时，可以在卡片内滚动。",
		en: "Taller content scrolls inside the card.",
	},
	"settings.maxHeight.compact": { zh: "紧凑（窗口高度的 45%）", en: "Compact (45% of window height)" },
	"settings.maxHeight.standard": { zh: "标准（窗口高度的 70%）", en: "Standard (70% of window height)" },
	"settings.maxHeight.tall": { zh: "高一些（窗口高度的 90%）", en: "Tall (90% of window height)" },
	"settings.defaultWidth.name": { zh: "默认宽度", en: "Default width" },
	"settings.defaultWidth.desc": {
		zh: "单张卡片也可以在笔记里单独指定宽度。",
		en: "You can set a different width for an individual card in the note.",
	},
	"settings.defaultWidth.full": { zh: "铺满笔记", en: "Full note width" },
	"settings.defaultWidth.narrow": { zh: "稍窄（笔记宽度的 80%）", en: "Narrow (80% of note width)" },
	"settings.minHeight.name": { zh: "卡片最小高度", en: "Min card height" },
	"settings.minHeight.desc": {
		zh: "卡片加载时预留的高度，内容较少时也会保持这个高度。",
		en: "The height reserved while a card loads. Short content keeps at least this height.",
	},
	"settings.allowScripts.name": { zh: "允许 HTML 执行脚本", en: "Allow HTML to run scripts" },
	"settings.allowScripts.desc": {
		zh: "对当前库内所有嵌入的 HTML 生效。仅在完全信任这些文件时开启。",
		en: "Applies to all embedded HTML in this vault. Enable only if you fully trust these files.",
	},
	"settings.allowScripts.warning": {
		zh: "警告：开启后嵌入的 HTML 可执行任意脚本，能读取你在这台机器上的文件、访问网络。仅用于你完全信任的内容。",
		en: "Warning: embedded HTML can run arbitrary scripts with access to local files and the network. Use only with content you fully trust.",
	},
	"settings.lazyMount.name": { zh: "滚动到卡片附近时再加载", en: "Load cards as you scroll" },
	"settings.lazyMount.desc": {
		zh: "有多张卡片时可以加快笔记打开速度。关闭后，打开笔记时会加载全部卡片。",
		en: "Can speed up opening notes with several cards. Turn off to load all cards when a note opens.",
	},
	"settings.language.name": { zh: "界面语言", en: "Language" },
	"settings.language.auto": { zh: "跟随 Obsidian", en: "Follow Obsidian" },
	"settings.debug.name": { zh: "调试日志", en: "Debug logging" },
	"settings.debug.desc": { zh: "在开发者控制台输出渲染细节。", en: "Log rendering details to the developer console." },
	"settings.appearance.name": { zh: "卡片外观", en: "Card appearance" },
	"settings.appearance.theme": { zh: "跟随 Obsidian 主题", en: "Follow Obsidian theme" },
	"settings.appearance.borderless": { zh: "无边框", en: "Borderless" },
	"settings.appearance.preview": { zh: "卡片外观预览", en: "Card appearance preview" },
	"settings.appearance.previewDesc": { zh: "示例内容", en: "Sample content" },
	"settings.appearance.css": { zh: "自定义 CSS", en: "Custom CSS" },
	"settings.appearance.border": { zh: "边框", en: "Border" },
	"settings.appearance.radius.name": { zh: "圆角", en: "Corners" },
	"settings.appearance.radius.square": { zh: "直角", en: "Square" },
	"settings.appearance.radius.soft": { zh: "小圆角", en: "Slightly rounded" },
	"settings.appearance.radius.round": { zh: "大圆角", en: "More rounded" },
	"settings.appearance.padding.name": { zh: "留白", en: "Spacing" },
	"settings.appearance.padding.none": { zh: "无留白", en: "None" },
	"settings.appearance.padding.small": { zh: "少量留白", en: "Small" },
	"settings.appearance.padding.large": { zh: "较多留白", en: "Large" },
	"settings.appearance.background": { zh: "背景颜色", en: "Background color" },
	"settings.appearance.resetBackground": { zh: "恢复主题颜色", en: "Use theme color" },
	"settings.maxFileSize.name": { zh: "HTML 文件大小", en: "HTML file size" },
	"settings.maxFileSize.desc": {
		zh: "超过上限时，卡片会提示文件太大。",
		en: "Cards show a message when a file exceeds the limit.",
	},
	"settings.maxFileSize.unlimited": { zh: "不限大小", en: "No limit" },
	"settings.maxFileSize.limited": { zh: "设置上限", en: "Set a limit" },
	"settings.maxFileSize.mb": { zh: "大小上限（MB）", en: "Size limit (MB)" },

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
