/**
 * 设置迁移与设置页渲染。
 *
 * migrateSettings 是「插件更新后不丢设置」的唯一保障（故事 56）：
 * 每个字段单独校验，坏字段退默认，不整份丢弃。
 */
import { describe, expect, it } from "vitest";
import {
	DEFAULT_SETTINGS,
	migrateSettings,
	type HtmlFrameSettings,
} from "../../src/settings";

describe("migrateSettings：逐字段校验", () => {
	it("空输入 → 全部默认值", () => {
		for (const input of [null, undefined, {}, "", 0, [], "not an object"]) {
			expect(migrateSettings(input)).toEqual(DEFAULT_SETTINGS);
		}
	});

	it("完整合法输入被原样保留", () => {
		const full: HtmlFrameSettings = {
			maxHeight: "50vh",
			defaultWidth: "80%",
			minHeight: "60px",
			lazyMount: false,
			autoHideToolbar: true,
			allowHtmlScripts: true,
			approvedScriptFiles: { "assets/example.htm": "a".repeat(64) },
			language: "en",
			debug: true,
			appearance: { border: "1px solid red", radius: "4px", padding: "2px", background: "#fff" },
			maxFileSize: 2048,
		};
		expect(migrateSettings(full)).toEqual(full);
	});

	it("坏字段单独退默认，好字段保留", () => {
		const result = migrateSettings({
			maxHeight: "50vh", // 好
			defaultWidth: 123, // 坏
			minHeight: "", // 空串算坏
			lazyMount: false, // 好
			autoHideToolbar: "true", // 坏
			language: "fr", // 坏
			debug: 1, // 坏
			maxFileSize: -1, // 坏
		});

		expect(result.maxHeight).toBe("50vh");
		expect(result.lazyMount).toBe(false);
		expect(result.autoHideToolbar).toBe(false);
		expect(result.defaultWidth).toBe(DEFAULT_SETTINGS.defaultWidth);
		expect(result.minHeight).toBe(DEFAULT_SETTINGS.minHeight);
		expect(result.language).toBe(DEFAULT_SETTINGS.language);
		expect(result.debug).toBe(DEFAULT_SETTINGS.debug);
		expect(result.maxFileSize).toBe(DEFAULT_SETTINGS.maxFileSize);
	});

	it("字符串字段两端空白被剪掉", () => {
		const result = migrateSettings({ maxHeight: "  50vh  ", minHeight: " 60px " });
		expect(result.maxHeight).toBe("50vh");
		expect(result.minHeight).toBe("60px");
	});

	it("appearance 缺失或字段类型不对时退成空串（空串 = 继承主题）", () => {
		expect(migrateSettings({}).appearance).toEqual({ border: "", radius: "", padding: "", background: "" });
		expect(migrateSettings({ appearance: "nope" }).appearance).toEqual({
			border: "",
			radius: "",
			padding: "",
			background: "",
		});
		expect(
			migrateSettings({ appearance: { border: 1, radius: " 8px ", padding: null, background: "red" } })
				.appearance,
		).toEqual({ border: "", radius: "8px", padding: "", background: "red" });
	});

	it("分别迁移外观模式和自定义 CSS", () => {
		const appearance = { border: "2px solid red", radius: "1em", padding: "2px", background: "#fff" };
		expect(migrateSettings({ appearance, appearanceMode: "theme" })).toMatchObject({
			appearanceMode: "theme",
			appearance,
		});
		expect(migrateSettings({ appearance, appearanceMode: "invalid" })).not.toHaveProperty("appearanceMode");
	});

	it("maxFileSize 取整，负数与 NaN 退默认", () => {
		expect(migrateSettings({ maxFileSize: 1024.9 }).maxFileSize).toBe(1024);
		expect(migrateSettings({ maxFileSize: Number.NaN }).maxFileSize).toBe(0);
		expect(migrateSettings({ maxFileSize: Number.POSITIVE_INFINITY }).maxFileSize).toBe(0);
	});

	it("language 只认 auto/zh/en", () => {
		expect(migrateSettings({ language: "auto" }).language).toBe("auto");
		expect(migrateSettings({ language: "zh" }).language).toBe("zh");
		expect(migrateSettings({ language: "en" }).language).toBe("en");
		expect(migrateSettings({ language: "ja" }).language).toBe("auto");
	});

	it("旧版本没有的字段自动补齐（向后兼容）", () => {
		// 假设 0.0.x 时代只有 maxHeight
		const legacy = { maxHeight: "40vh" };
		const result = migrateSettings(legacy);
		expect(result.maxHeight).toBe("40vh");
		expect(result.autoHideToolbar).toBe(false);
		expect(result.appearance).toEqual(DEFAULT_SETTINGS.appearance);
		expect(result.maxFileSize).toBe(DEFAULT_SETTINGS.maxFileSize);
	});

	it("忽略旧版的脚本开关并保留其他设置", () => {
		const result = migrateSettings({ allowScripts: true, maxHeight: "50vh" });
		expect(result).not.toHaveProperty("allowScripts");
		expect(result.allowHtmlScripts).toBe(false);
		expect(result.maxHeight).toBe("50vh");
	});

	it("只保留有效且已开启的按文件脚本授权", () => {
		const digest = "0a".repeat(32);
		const approvals = { "page.html": digest, "notes/a.md": digest, "bad.htm": "invalid" };
		expect(migrateSettings({ approvedScriptFiles: approvals }).approvedScriptFiles).toEqual({});
		expect(migrateSettings({ allowHtmlScripts: "true", approvedScriptFiles: approvals }).approvedScriptFiles).toEqual({});
		expect(migrateSettings({ allowHtmlScripts: true, approvedScriptFiles: approvals }).approvedScriptFiles)
			.toEqual({ "page.html": digest });
	});

	it("迁移不修改传入对象", () => {
		const input = { maxHeight: "50vh", appearance: { border: "1px" } };
		const snapshot = JSON.parse(JSON.stringify(input));
		migrateSettings(input);
		expect(input).toEqual(snapshot);
	});
});
