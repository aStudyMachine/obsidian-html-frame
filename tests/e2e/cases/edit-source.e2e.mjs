import assert from "node:assert/strict";
import { openNote, reveal } from "../lib/obsidian.mjs";
import { clickAt, elementRect, visibleInActiveLeaf, visibleMenuItem, waitFor } from "../lib/dom.mjs";

export const slug = "edit-source";
export const name = "更多菜单编辑源码";
export const items = "实时预览和阅读视图入口 / 当前标签 / HTML 源码可编辑";

const MORE_BUTTON = visibleInActiveLeaf('button[aria-label="更多"], button[aria-label="More"]');
const EDIT_ITEM = visibleMenuItem("编辑源码", "Edit source");

export async function run({ page }) {
	await reveal(page);
	for (const mode of ["source", "preview"]) {
		await openNote(page, "notes/plain.md", mode);
		const more = await waitFor(() => elementRect(page, `(${MORE_BUTTON})[0]`), {
			label: `${mode} 下的更多按钮`,
		});
		const hostState = await page.ev(`(() => {
			const leaf = window.app.workspace.activeLeaf;
			window.__hfEditLeaf = leaf;
			return leaf.getViewState().state;
		})()`);
		assert.equal(hostState.mode, mode);
		if (mode === "source") assert.notEqual(hostState.source, true);
		await clickAt(page, more);
		const edit = await waitFor(() => elementRect(page, EDIT_ITEM), {
			label: `${mode} 下更多菜单的编辑源码项`,
		});
		await clickAt(page, edit);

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
