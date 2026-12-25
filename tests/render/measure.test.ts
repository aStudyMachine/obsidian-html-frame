import { describe, expect, it } from "vitest";
import { clampHeight, resolveLengthToPx } from "../../src/render/measure";

const viewport = { width: 1000, height: 800 };

describe("resolveLengthToPx", () => {
	it("px 原值", () => {
		expect(resolveLengthToPx("700px", viewport)).toBe(700);
		expect(resolveLengthToPx("0", viewport)).toBe(0);
	});

	it("百分比按视口高度（此函数只用于高度换算）", () => {
		expect(resolveLengthToPx("100%", viewport)).toBe(800);
		expect(resolveLengthToPx("50%", viewport)).toBe(400);
	});

	it("vh / vw 按视口", () => {
		expect(resolveLengthToPx("70vh", viewport)).toBe(560);
		expect(resolveLengthToPx("10vw", viewport)).toBe(100);
	});

	it("em / rem 按 16px", () => {
		expect(resolveLengthToPx("2rem", viewport)).toBe(32);
		expect(resolveLengthToPx("1.5em", viewport)).toBe(24);
	});

	it("ch 按 8px 估算，pt 按 96/72", () => {
		expect(resolveLengthToPx("10ch", viewport)).toBe(80);
		expect(resolveLengthToPx("72pt", viewport)).toBe(96);
	});

	it("无法解析返回 null（不猜）", () => {
		expect(resolveLengthToPx("calc(100% - 10px)", viewport)).toBe(null);
		expect(resolveLengthToPx("auto", viewport)).toBe(null);
		expect(resolveLengthToPx("", viewport)).toBe(null);
		expect(resolveLengthToPx("-10px", viewport)).toBe(null);
		expect(resolveLengthToPx("-50%", viewport)).toBe(null);
	});
});

describe("clampHeight", () => {
	it("低于最小值抬到最小值", () => {
		expect(clampHeight(50, 120, 600)).toBe(120);
	});

	it("高于最大值压到最大值", () => {
		expect(clampHeight(900, 120, 600)).toBe(600);
	});

	it("区间内原样返回", () => {
		expect(clampHeight(300, 120, 600)).toBe(300);
	});

	it("上限为 null 表示不限制", () => {
		expect(clampHeight(5000, 120, null)).toBe(5000);
	});

	it("min > max 时以 min 为准（配置写反的保护）", () => {
		expect(clampHeight(300, 600, 200)).toBe(600);
	});
});
