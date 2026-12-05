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
import { clickAt, clickElement, elementRect, visibleInActiveLeaf, visibleMenuItem, waitFor } from "../lib/dom.mjs";

export const slug = "events";
export const name = "文件变更联动";
export const items = "手动与自动刷新期间保持内容和高度 / 删除降级 / 恢复回正常";

const CARD = visibleInActiveLeaf(".html-frame-card");
const CARD_IFRAME = visibleInActiveLeaf(".html-frame-card iframe");
const DEGRADED = visibleInActiveLeaf(".html-frame-degraded");
const REFRESH_ITEM = visibleMenuItem("刷新", "Refresh");

/** 暂停 HTML 读取，跨两次动画帧检查旧内容和卡片高度。 */
async function checkRefresh(page, trigger, label) {
	const before = await page.ev(`(() => {
    const card = ${CARD}[0];
    const frame = card.querySelector('iframe');
    const vault = window.app.vault;
    const readBinary = vault.readBinary;
    const gate = window.__htmlFrameRefresh = { frame, reads: 0, release: null };
    const paused = new Promise((resolve) => { gate.release = resolve; });
    vault.readBinary = async function (file) {
      if (file.path === 'assets/plain.html') {
        gate.reads++;
        await paused;
      }
      return readBinary.call(this, file);
    };
    gate.restore = () => { vault.readBinary = readBinary; gate.release(); };
    const height = card.getBoundingClientRect().height;
    const heading = frame.contentDocument.querySelector('h1').textContent;
    return { height, heading };
  })()`);
	try {
		await trigger();
		await waitFor(() => page.ev("window.__htmlFrameRefresh.reads > 0"), {
			label: `${label}开始读取文件`,
		});
		const during = await page.ev(`(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const card = ${CARD}[0];
      const frame = window.__htmlFrameRefresh.frame;
      return {
        visible: card.contains(frame) && getComputedStyle(frame).visibility === 'visible',
        height: card.getBoundingClientRect().height,
        heading: frame.contentDocument?.querySelector('h1')?.textContent ?? null,
        loading: !!card.querySelector('.html-frame-loading'),
      };
    })()`);
		if (!during.visible || during.loading || during.height !== before.height || during.heading !== before.heading) {
			throw new Error(`${label}时卡片发生收缩或清空：${JSON.stringify({ before, during })}`);
		}
	} finally {
		await page.ev("window.__htmlFrameRefresh.restore()");
	}
	await waitFor(() => page.ev(`(() => {
    const old = window.__htmlFrameRefresh.frame;
    const frame = ${CARD}[0]?.querySelector('iframe');
    return !old.isConnected && frame && getComputedStyle(frame).visibility === 'visible'
      && frame.contentDocument?.querySelector('h1')?.textContent
      && frame.getBoundingClientRect().height > 300;
  })()`), { timeout: 20000, label: `${label}完成后切换到已测高的新内容` });
	await page.ev("delete window.__htmlFrameRefresh");
}

export async function run(context) {
	const page = context.page;
	await reveal(page);
	await openNote(page, "notes/plain.md", "preview");
	await waitFor(() => page.ev(`(() => {
    const frame = ${CARD}[0]?.querySelector('iframe');
    return frame?.contentDocument?.querySelector('h1') && frame.getBoundingClientRect().height > 300;
  })()`), { timeout: 20000, label: "卡片渲染完成" });

	await checkRefresh(page, async () => {
		await clickElement(page, `${CARD}[0].querySelector('button:is([aria-label="更多"], [aria-label="More"])')`);
		const refresh = await waitFor(() => elementRect(page, REFRESH_ITEM), { label: "更多菜单的刷新项" });
		await clickAt(page, refresh);
	}, "手动刷新");

	// 1. 改文件内容 → 卡片自动刷新（debounce 300ms）
	// 不能断言「变高」：卡片高度受 70vh 上限夹取（1024x800 视口下只有 560px），
	// 内容从 529px 涨到 1429px 时卡片只会到 560px，差值小于阈值。改为断言新内容进去了。
	await checkRefresh(page, () => page.ev(`(async () => {
		const vault = window.app.vault;
		const file = vault.getAbstractFileByPath("assets/plain.html");
		const text = await vault.read(file);
		await vault.modify(file, text.replace("</body>", '<h2 id="after-modify">已改</h2></body>'));
	})()`), "文件变更自动刷新");
	await waitFor(() => page.ev(`(() => {
    const frame = ${CARD_IFRAME}[0];
    return !!frame?.contentDocument?.getElementById('after-modify');
  })()`), { timeout: 20000, label: "改文件后卡片内容更新" });

	// 2. 删掉文件 → 降级卡片
	await page.ev(`(async () => {
    const file = window.app.vault.getAbstractFileByPath('assets/plain.html');
    await window.app.vault.delete(file);
    return true;
  })()`);
	await waitFor(() => page.ev(`${DEGRADED}.length > 0`), {
		timeout: 20000,
		label: "删除后出现降级卡片",
	});
	const degradedText = await page.ev(`(() => {
    const el = ${DEGRADED}[0];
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
    const frame = ${CARD_IFRAME}[0];
    return frame && frame.contentDocument?.querySelector('h1')?.textContent === 'Restored';
  })()`), { timeout: 20000, label: "恢复后卡片回到正常态" });
	const restored = await page.ev(`(() => {
    const card = ${CARD}[0];
    const degraded = ${DEGRADED};
    return { ready: !!card, degraded: degraded.length };
  })()`);
	if (restored.degraded !== 0) throw new Error("恢复后降级卡片没撤掉");
}
