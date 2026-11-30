import type { HtmlFrameSettings } from "../settings";

export function applyCardAppearance(el: HTMLElement, settings: HtmlFrameSettings): void {
	const { appearanceMode, appearance } = settings;
	const useCustom = appearanceMode === undefined || appearanceMode === "custom";
	const style = el.style;
	style.border = useCustom ? appearance.border : appearanceMode === "borderless" ? "none" : "";
	style.borderRadius = useCustom ? appearance.radius : "";
	style.padding = useCustom ? appearance.padding : "";
	style.background = useCustom ? appearance.background : "";
}
