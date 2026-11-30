/**
 * 文件变更联动（Story 18 / 45）：外部改了 html 卡片自动刷新、删掉降级、恢复回正常。
 *
 * 用 app.vault.modify / delete / create 触发真实事件，而不是 fs 写盘，
 * 因为 fs 依赖 Obsidian 的文件监听延迟，会引入不确定的等待。
 *
 * 必须用 notes/plain.md（没有尺寸 token、自动测高）：
 * embed.md 写死了 height: 700px，改内容高度也不会变，断言「变大」永远失败。
 */
import { openNote, reveal } from "../lib/obsidian.mjs";
import { waitFor } from "../lib/dom.mjs";

export const slug = "events";
export const name = "文件变更联动";
export const items = "改文件自动刷新 / 删除降级 / 恢复回正常";

const VISIBLE = `[...window.app.workspace.activeLeaf.view.containerEl.querySelectorAll('%s')].filter((el) => el.getClientRects().length > 0)`;

export async function run(context) {
	const page = context.page;
	await reveal(page);
	await openNote(page, "notes/plain.md", "preview");

	const frameHeight = () =>
		page.ev(`(() => {
      const frame = ${VISIBLE.replace("%s", ".html-frame-card iframe")}[0];
      return frame ? Math.round(frame.getBoundingClientRect().height) : null;
    })()`);

	const ready = await waitFor(async () => {
		const value = await frameHeight();
		return value && value > 300 ? value : null;
	}, { timeout: 20000, label: "卡片渲染完成" });

	// 1. 改文件内容 → 卡片自动刷新（debounce 300ms）
	// 不能断言「变高」：卡片高度受 70vh 上限夹取（1024x800 视口下只有 560px），
	// 内容从 529px 涨到 1429px 时卡片只会到 560px，差值小于阈值。改为断言新内容进去了。
	await page.ev(`(async () => {
    const file = window.app.vault.getAbstractFileByPath('assets/plain.html');
    const text = await window.app.vault.read(file);
    await window.app.vault.modify(file, text.replace('</body>', '<h2 id="after-modify">已改</h2></body>'));
    return true;
  })()`);
	await waitFor(() => page.ev(`(() => {
    const frame = ${VISIBLE.replace("%s", ".html-frame-card iframe")}[0];
    return !!frame?.contentDocument?.getElementById('after-modify');
  })()`), { timeout: 20000, label: "改文件后卡片内容更新" });

	// 2. 删掉文件 → 降级卡片
	await page.ev(`(async () => {
    const file = window.app.vault.getAbstractFileByPath('assets/plain.html');
    await window.app.vault.delete(file);
    return true;
  })()`);
	await waitFor(() => page.ev(`(${VISIBLE.replace("%s", ".html-frame-degraded")}).length > 0`), {
		timeout: 20000,
		label: "删除后出现降级卡片",
	});
	const degradedText = await page.ev(`(() => {
    const el = ${VISIBLE.replace("%s", ".html-frame-degraded")}[0];
    return el ? el.textContent : null;
  })()`);
	if (!degradedText || !degradedText.includes("plain.html")) {
		throw new Error(`降级卡片没说明是哪个文件：${degradedText}`);
	}

	// 3. 恢复文件（只触发 create，不触发 modify）→ 回到正常卡片
	await page.ev(`(async () => {
    await window.app.vault.create('assets/plain.html', '<!doctype html><html><body><h1>Restored</h1><div style="height:500px"></div></body></html>');
    return true;
  })()`);
	await waitFor(() => page.ev(`(() => {
    const frame = ${VISIBLE.replace("%s", ".html-frame-card iframe")}[0];
    return frame && frame.contentDocument?.querySelector('h1')?.textContent === 'Restored';
  })()`), { timeout: 20000, label: "恢复后卡片回到正常态" });
	const restored = await page.ev(`(() => {
    const card = ${VISIBLE.replace("%s", ".html-frame-card")}[0];
    const degraded = ${VISIBLE.replace("%s", ".html-frame-degraded")};
    return { ready: !!card, degraded: degraded.length };
  })()`);
	if (restored.degraded !== 0) throw new Error("恢复后降级卡片没撤掉");
}
