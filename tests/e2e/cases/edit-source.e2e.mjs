import assert from "node:assert/strict";
import { openNote } from "../lib/obsidian.mjs";
import { waitFor } from "../lib/dom.mjs";

export const slug = "edit-source";
export const name = "工具条编辑源码";
export const items = "实时预览和阅读视图入口 / 当前标签 / HTML 源码可编辑";

export async function run({ page }) {
	for (const mode of ["source", "preview"]) {
		await openNote(page, "notes/native-size.md", mode);
		const click = await waitFor(() => page.ev(`(() => {
			const leaf = window.app.workspace.activeLeaf;
			const button = [...leaf.view.containerEl.querySelectorAll(
				'button[aria-label="编辑源码"], button[aria-label="Edit source"]'
			)].find((el) => el.getClientRects().length > 0);
			if (!button) return null;
			window.__hfEditLeaf = leaf;
			const hostState = leaf.getViewState().state;
			button.click();
			return hostState;
		})()`), { label: `${mode} 下的编辑源码按钮` });
		assert.equal(click.mode, mode);
		if (mode === "source") assert.notEqual(click.source, true);

		const opened = await waitFor(() => page.ev(`(() => {
			const leaf = window.app.workspace.activeLeaf;
			const state = leaf.getViewState().state;
			if (state.file !== 'assets/plain.html') return null;
			return {
				sameLeaf: leaf === window.__hfEditLeaf,
				mode: state.mode,
				source: state.source,
			};
		})()`), { label: "打开 HTML 文件" });
		assert.deepEqual(opened, {
			sameLeaf: true,
			mode: "source",
			source: true,
		});
		await waitFor(() => page.ev(`(() => {
			const view = window.app.workspace.activeLeaf.view;
			const content = view.containerEl.querySelector('.cm-content[contenteditable="true"]');
			return !!content?.getClientRects().length && content.textContent.includes('<!doctype html>');
		})()`), { label: "编辑器显示 HTML 源码" });
	}
}
