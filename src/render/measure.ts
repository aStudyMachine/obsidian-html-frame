/**
 * 把 CSS 长度换算成像素。只处理我们放行的几种单位（见 parse/embed-ref 的 sanitizeLength）。
 * 换算不了返回 null，调用方退回「不限制」。
 */
export function resolveLengthToPx(value: string | undefined, viewport: { width: number; height: number }): number | null {
	if (!value) return null;
	const match = value.trim().match(/^(-?\d+(?:\.\d+)?)(px|%|em|rem|vh|vw|ch|pt)?$/i);
	if (!match) return null;
	const number = Number(match[1]);
	if (!Number.isFinite(number) || number < 0) return null;
	const unit = (match[2] ?? "px").toLowerCase();
	switch (unit) {
		case "px":
			return number;
		case "vh":
			return (number / 100) * viewport.height;
		case "vw":
			return (number / 100) * viewport.width;
		case "%":
			return (number / 100) * viewport.height;
		case "em":
		case "rem":
			return number * 16;
		case "ch":
			return number * 8;
		case "pt":
			return (number * 96) / 72;
		default:
			return null;
	}
}

/**
 * 把测得的内容高度夹进 [min, max]。max 为 null 表示不限制。
 * 返回值一定是有限的正数，避免把 NaN/Infinity 写进 style。
 */
export function clampHeight(measured: number, min: number, max: number | null): number {
	const safeMeasured = Number.isFinite(measured) && measured > 0 ? measured : min;
	const lowerBounded = Math.max(safeMeasured, min);
	if (max === null || !Number.isFinite(max) || max <= 0) return Math.ceil(lowerBounded);
	return Math.ceil(Math.min(lowerBounded, Math.max(max, min)));
}
