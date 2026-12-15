/**
 * 展开查看器：工具栏按钮 / 视口上限 / 内容渲染 / 拖边 / Esc / 遮罩 / 关闭按钮。
 *
 * 注意点：
 * - 同一 leaf 里源码视图与预览视图并存，querySelector 会先命中隐藏副本，必须筛可见元素。
 * - Esc 走 Modal 的 scope.register，DOM dispatchEvent 不进 scope，必须用 CDP Input.dispatchKeyEvent。
 * - 页面内的 helper 必须在页面里赋值，表达式里不能引用 Node 侧变量。
 */
import { openNote, reveal } from "../lib/obsidian.mjs";
import { clickAt, clickElement, pressKey, visibleInActiveLeaf, waitFor } from "../lib/dom.mjs";

export const slug = "viewer";
export const name = "展开查看器";
export const items = "工具条布局和显隐 / 按钮和键盘打开 / 视口上限 / 顶栏贴顶 / 内容渲染 / 拖边 / 最小宽 / 三种关闭方式 / 标题和外框不展开、不跳转";

const EXPAND_BUTTON = `${visibleInActiveLeaf('.html-frame-actions button:is([aria-label="展开查看"], [aria-label="Expand"])')}[0]`;
const CARD = `${visibleInActiveLeaf(".html-frame-card")}[0]`;
const CARD_IFRAME = `${visibleInActiveLeaf(".html-frame-card iframe")}[0]`;

const HELPERS = `(() => {
  window.__hf = {
    pick: (sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length > 0) || null,
    modal: () => {
      const m = window.__hf.pick('.html-frame-modal');
      if (!m) return null;
      const r = m.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    },
  };
  return true;
})()`;

export async function run(context) {
	const page = context.page;
	const results = [];
	const check = (label, ok, detail) => {
		results.push({ label, ok });
		if (!ok) throw new Error(`${label}${detail ? `（${detail}）` : ""}`);
	};

	// 恢复透明隐藏的窗口，让鼠标点击和键盘事件命中查看器。
	await reveal(page);
	await openNote(page, "notes/viewer.md", "preview");
	await waitFor(() => page.ev(HELPERS), { timeout: 15000, label: "注入 helper" });
	await waitFor(() => page.ev(`!!${CARD_IFRAME}`), {
		timeout: 20000,
		label: "可见卡片出现",
	});

	const openViaButton = () => clickElement(page, EXPAND_BUTTON, "left", "展开查看按钮");

	// 1 + 2. 点击展开按钮，尺寸不超过 92% x 88% 视口
	await openViaButton();
	const opened = await waitFor(() => page.ev(`window.__hf.modal()`), {
		timeout: 10000,
		label: "查看器打开",
	});
	const viewport = await page.ev(`({ w: window.innerWidth, h: window.innerHeight })`);
	check(
		"尺寸不超过 92%x88% 视口上限",
		opened.w <= Math.ceil(viewport.w * 0.92) + 2 && opened.h <= Math.ceil(viewport.h * 0.88) + 2,
		`${opened.w}x${opened.h} / 视口 ${viewport.w}x${viewport.h}`,
	);

	// 3. 顶栏贴着浮层顶部：Modal 基类自建的 .modal-header / 空的 .modal-content
	//    必须被收起，否则它们会分走剩余高度，把顶栏和 iframe 一起推下去，
	//    表现为浮层上方一条与内容同宽的纯白带（真实 Vault 上出现过 363px）。
	//    自带的 .modal-header-button 也要收起，它会和我们的 × 叠在同一个角。
	const layout = await page.ev(`(() => {
    const m = window.__hf.pick('.html-frame-modal');
    if (!m) return null;
    const box = m.getBoundingClientRect();
    const header = m.querySelector('.html-frame-modal-header')?.getBoundingClientRect();
    const frame = m.querySelector('.html-frame-modal-iframe')?.getBoundingClientRect();
    const native = ['.modal-header', '.modal-content', '.modal-header-button'].map((sel) => m.querySelector(':scope > ' + sel));
    return {
      gap: header ? Math.round(header.top - box.top) : -1,
      frameTop: frame ? Math.round(frame.top - box.top) : -1,
      frameH: frame ? Math.round(frame.height) : 0,
      nativeShown: native.filter((el) => el && getComputedStyle(el).display !== 'none').length,
    };
  })()`);
	check(
		"顶栏贴着浮层顶部（无原生空容器撑高）",
		layout?.gap >= 0 && layout.gap <= 2,
		JSON.stringify(layout),
	);
	check(
		"原生 .modal-header/.modal-content/.modal-header-button 均已收起",
		layout?.nativeShown === 0,
		JSON.stringify(layout),
	);
	check(
		"iframe 占满剩余高度",
		layout?.frameH >= opened.h - 60,
		`iframe ${layout?.frameH} / 浮层 ${opened.h}`,
	);

	// 4. 内容真的渲染了、sandbox 仍是同源三值
	const frameInfo = await waitFor(() => page.ev(`(() => {
    const f = window.__hf.pick('.html-frame-modal iframe');
    const h1 = f?.contentDocument?.querySelector('h1');
    if (!h1) return null;
    return {
      h1: h1.textContent,
      sandbox: f.getAttribute('sandbox'),
      docH: f.contentDocument?.documentElement?.scrollHeight ?? 0,
    };
  })()`), { label: "查看器内 HTML 加载" });
	check("查看器内 iframe 渲染了内容", frameInfo?.h1 === "Viewer Target", JSON.stringify(frameInfo));
	check(
		"查看器内 sandbox 允许测高和打开外部链接",
		frameInfo?.sandbox === "allow-same-origin allow-popups allow-popups-to-escape-sandbox",
		String(frameInfo?.sandbox),
	);

	// 5. 拖右边收窄：pointermove 绑在 handle 上，必须派发给 handle 本身
	const drag = await page.ev(`(() => {
    const h = window.__hf.pick('.html-frame-modal-handle-e');
    if (!h) return { started: false };
    const r = h.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    h.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true }));
    h.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x - 150, clientY: y, pointerId: 1, isPrimary: true }));
    h.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x - 150, clientY: y, pointerId: 1, isPrimary: true }));
    return { started: true };
  })()`);
	await new Promise((resolve) => setTimeout(resolve, 250));
	const afterDrag = await page.ev(`window.__hf.modal()`);
	check("拖右边能改大小", drag.started && afterDrag.w < opened.w, `${opened.w} → ${afterDrag?.w}`);
	check("不越过最小宽度 480", afterDrag.w >= 480, String(afterDrag.w));

	// 6. Esc 关闭
	await page.send("Input.dispatchKeyEvent", {
		type: "keyDown",
		key: "Escape",
		code: "Escape",
		windowsVirtualKeyCode: 27,
	});
	await page.send("Input.dispatchKeyEvent", {
		type: "keyUp",
		key: "Escape",
		code: "Escape",
		windowsVirtualKeyCode: 27,
	});
	await new Promise((resolve) => setTimeout(resolve, 500));
	check("Esc 能关闭查看器", !(await page.ev(`!!window.__hf.modal()`)));

	// 7. 点遮罩关闭（真实遮罩是 container 内的 .modal-bg 兄弟节点）
	await openViaButton();
	await waitFor(() => page.ev(`!!window.__hf.modal()`), { timeout: 10000, label: "再次打开" });
	await page.ev(`(() => {
    const c = window.__hf.pick('.html-frame-modal-container');
    const bg = window.__hf.pick('.html-frame-modal-container .modal-bg') ?? c;
    bg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 3, clientY: 3, pointerId: 2, isPrimary: true }));
    bg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 3, clientY: 3 }));
    return true;
  })()`);
	await new Promise((resolve) => setTimeout(resolve, 500));
	check("点遮罩能关闭", !(await page.ev(`!!window.__hf.modal()`)));

	// 8. 键盘激活展开按钮，再用关闭按钮退出。
	const focused = await page.ev(`(() => {
		const button = ${EXPAND_BUTTON};
		button.focus();
		const toolbar = button.closest(".html-frame-toolbar");
		return document.activeElement === button && getComputedStyle(toolbar).pointerEvents === "auto";
	})()`);
	check("展开按钮聚焦时工具条可交互", focused);
	await pressKey(page, " ", "Space", 32);
	await waitFor(() => page.ev(`!!window.__hf.modal()`), { timeout: 10000, label: "第三次打开" });
	await page.ev(`(() => { window.__hf.pick('.html-frame-modal-close').click(); return true; })()`);
	await new Promise((resolve) => setTimeout(resolve, 500));
	check("关闭按钮能关闭", !(await page.ev(`!!window.__hf.modal()`)));

	// 实时预览的原生 widget 在插件卡片外还有一圈留白，坐标点击必须直接命中它。
	await openNote(page, "notes/viewer.md", "source");
	await page.ev(`(() => {
		window.app.workspace.activeLeaf.view.editor.setCursor({ line: 0, ch: 0 });
		return true;
	})()`);
	const gutter = await waitFor(() => page.ev(`(() => {
		const card = ${CARD};
		const widget = card?.closest(".html-frame-guarded");
		if (!widget) return null;
		const outer = widget.getBoundingClientRect();
		const inner = card.getBoundingClientRect();
		const x = inner.left + inner.width / 2;
		// 卡片上边距已归零，改取卡片下方的留白做坐标点击。
		const y = (inner.bottom + outer.bottom) / 2;
		return document.elementFromPoint(x, y) === widget ? { x, y } : null;
	})()`), { label: "原生嵌入外框可点击区域" });
	await clickAt(page, gutter);
	const afterGutterClick = await page.ev(`({
		path: window.app.workspace.getActiveFile()?.path,
		expanded: !!window.__hf.modal(),
		cursor: window.app.workspace.activeLeaf?.view?.editor?.getCursor(),
	})`);
	check("点击实时预览的嵌入外框不跳转、不展开",
		afterGutterClick.path === "notes/viewer.md" && !afterGutterClick.expanded,
		JSON.stringify(afterGutterClick));
	check("点击实时预览的嵌入外框不移动编辑光标",
		afterGutterClick.cursor?.line === 0 && afterGutterClick.cursor?.ch === 0,
		JSON.stringify(afterGutterClick));

	// 9. 被动区域用箭头光标，单击、双击都留在当前笔记。
	for (const mode of ["source", "preview"]) {
		await openNote(page, "notes/viewer.md", mode);
		await waitFor(() => page.ev(`!!${CARD_IFRAME}`), { label: "可见卡片出现" });
		const cursors = await page.ev(`(() => {
			const card = ${CARD};
			const widget = card.closest(".html-frame-guarded");
			return {
				frame: getComputedStyle(card).cursor,
				title: getComputedStyle(card.querySelector(".html-frame-filename")).cursor,
				toolbar: getComputedStyle(card.querySelector(".html-frame-toolbar")).cursor,
				button: getComputedStyle(${EXPAND_BUTTON}).cursor,
				widget: widget && getComputedStyle(widget).cursor,
			};
		})()`);
		check(`${mode} 中工具条默认常显且位于卡片内容上方`, await page.ev(`(() => {
			const card = ${CARD};
			const toolbar = card.querySelector(".html-frame-toolbar");
			const surface = card.querySelector(".html-frame-surface");
			const style = getComputedStyle(toolbar);
			return style.opacity === "1" && style.pointerEvents === "auto" &&
				toolbar.getBoundingClientRect().bottom <= surface.getBoundingClientRect().top;
		})()`));
		check(
			`${mode} 中被动区域显示普通光标`,
			[cursors.frame, cursors.title, cursors.toolbar].every((cursor) => cursor === "default") &&
			(mode !== "source" || cursors.widget === "default"),
			JSON.stringify(cursors),
		);
		check(`${mode} 中展开按钮显示手形光标`, cursors.button === "pointer", cursors.button);
		for (const selector of [".html-frame-filename", ".html-frame-toolbar", ".html-frame-card"]) {
			for (const gesture of ["click", "dblclick"]) {
				const afterClick = await page.ev(`(() => {
					const el = ${visibleInActiveLeaf(selector)}[0];
					el.dispatchEvent(new MouseEvent(${JSON.stringify(gesture)}, { bubbles: true }));
					return new Promise((resolve) => requestAnimationFrame(() => resolve({
						path: window.app.workspace.getActiveFile()?.path,
						expanded: !!window.__hf.modal(),
					})));
				})()`);
				check(`${mode} 中 ${selector} 的 ${gesture} 不跳转、不展开`,
					afterClick.path === "notes/viewer.md" && !afterClick.expanded,
					JSON.stringify(afterClick));
			}
		}
	}

	// 启用自动隐藏后，键盘聚焦和悬停都能唤出工具条，内容位置保持稳定。
	const toolbar = `${CARD}.querySelector(".html-frame-toolbar")`;
	const surfaceOffset = `${CARD}.querySelector(".html-frame-surface").offsetTop - ${CARD}.offsetTop`;
	const initialOffset = await page.ev(surfaceOffset);
	await clickElement(page, `${visibleInActiveLeaf(".markdown-preview-view h1")}[0]`, "left", "笔记标题");
	await page.ev(`(() => {
		const plugin = window.app.plugins.plugins['html-frame'];
		plugin.settings.autoHideToolbar = true;
		plugin.refreshAll();
		document.activeElement.blur();
	})()`);
	await page.send("DOM.getDocument");
	await page.send("CSS.enable");
	const cardObject = (await page.send("Runtime.evaluate", { expression: CARD })).result.result.objectId;
	const cardNode = (await page.send("DOM.requestNode", { objectId: cardObject })).result.nodeId;
	const waitForOpacity = (opacity, label) => waitFor(
		() => page.ev(`getComputedStyle(${toolbar}).opacity === "${opacity}"`),
		{ label },
	);
	await waitForOpacity(0, "工具条自动隐藏");
	await page.ev(`${EXPAND_BUTTON}.focus()`);
	await waitForOpacity(1, "聚焦按钮时显示工具条");
	await page.ev(`${EXPAND_BUTTON}.blur()`);
	await waitForOpacity(0, "焦点移开后隐藏工具条");
	await page.send("CSS.forcePseudoState", { nodeId: cardNode, forcedPseudoClasses: ["hover"] });
	await waitForOpacity(1, "悬停卡片时显示工具条");
	check("工具条显隐不改变卡片内容位置", await page.ev(surfaceOffset) === initialOffset);
}
