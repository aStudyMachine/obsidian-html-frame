import { createHash } from "node:crypto";

/** 完整安装所需的产物。顺序也用于生成发布校验清单。 */
export const PLUGIN_ARTIFACTS = Object.freeze(["main.js", "manifest.json", "styles.css"]);

export function sha256(bytes) {
	return createHash("sha256").update(bytes).digest("hex");
}
