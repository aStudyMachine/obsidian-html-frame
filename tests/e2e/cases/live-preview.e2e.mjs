/**
 * 实时预览：widget 根节点必须保留（ADR-0007），卡片挂在 host 里，
 * 原生子节点被守卫类按住，widget 根上的原生外框（padding/背景/圆角）被中和，
 * 高度真实撑开（不被 estimatedHeight=100 记账压住后文）。
 *
 * 同时验证原生尺寸 token `|640x480` 在两条路径都生效、以及降级卡片。
 */
import assert from "node:assert/strict";
import { openNote } from "../lib/obsidian.mjs";
import { visibleInActiveLeaf, waitFor } from "../lib/dom.mjs";

const HOST = visibleInActiveLeaf(".html-frame-host");
const CARD = visibleInActiveLeaf(".html-frame-card");
const CARD_IFRAME = visibleInActiveLeaf(".html-frame-card iframe");
const DEGRADED = visibleInActiveLeaf(".html-frame-degraded");

export const slug = "live-preview";
export const name = "实时预览接管与尺寸 token";
export const items = "widget 根保留 / 守卫类 / 原生外框中和 / 高度撑开 / 尺寸 token / 降级卡片 / 重载去重";

export async function run(context) {
	const page = context.page;

	// 1. 实时预览模式打开带 CSS 尺寸 token 的笔记
	await openNote(page, "notes/embed.md", "source");

	await waitFor(() => page.ev(`(${HOST}).length > 0`), {
		timeout: 20000,
		label: "实时预览出现 host",
	});

	// 2. `.internal-embed` 必须还在（被换掉就说明用了 replaceWith，CM 会按 100px 记账）
	const structure = await page.ev(`(() => {
    const host = (${HOST})[0];
    const widget = host?.closest('.internal-embed');
    if (!widget) return { ok: false, reason: 'host 不在 .internal-embed 里' };
    const hidden = [...widget.children].filter((c) => !c.classList.contains('html-frame-host'));
    return {
      ok: true,
      guarded: widget.classList.contains('html-frame-guarded'),
      children: widget.children.length,
      hiddenCount: hidden.length,
      hiddenVisible: hidden.filter((c) => c.tagName !== 'STYLE' && c.tagName !== 'SCRIPT' && getComputedStyle(c).display !== 'none').length,
      hostInDoc: document.contains(host),
      cardInHost: !!host.querySelector('.html-frame-card'),
    };
  })()`);

	if (!structure.ok) throw new Error(`实时预览结构不对：${structure.reason}`);
	if (!structure.guarded) throw new Error("widget 根上缺 html-frame-guarded");
	if (!structure.cardInHost) throw new Error("host 里没有卡片");
	if (!structure.hostInDoc) throw new Error("host 已脱离文档（说明被 replaceWith 了）");
	if (structure.hiddenVisible > 0) {
		throw new Error(`原生子节点没被按住：还有 ${structure.hiddenVisible} 个可见`);
	}

	// 2b. widget 根上的原生外框必须被中和：`.file-embed` 自带 padding 8px、灰底和圆角，
	// 只隐藏原生子节点盖不住它们，卡片上方会多出一条灰带、左右各内缩 8px。
	const shell = await page.ev(`(() => {
    const widget = (${HOST})[0]?.closest('.html-frame-guarded');
    const card = widget?.querySelector('.html-frame-card');
    if (!widget || !card) return null;
    const style = getComputedStyle(widget);
    const outer = widget.getBoundingClientRect();
    const inner = card.getBoundingClientRect();
    return {
      paddingTop: parseFloat(style.paddingTop),
      paddingLeft: parseFloat(style.paddingLeft),
      background: style.backgroundColor,
      radius: style.borderRadius,
      insetLeft: Math.round(inner.left - outer.left),
      gapTop: Math.round(inner.top - outer.top),
    };
  })()`);
	if (!shell) throw new Error("拿不到 widget 根或卡片，无法验证原生外框是否被中和");
	if (shell.paddingTop !== 0 || shell.paddingLeft !== 0) {
		throw new Error(`widget 根仍有原生 padding：top ${shell.paddingTop}px / left ${shell.paddingLeft}px`);
	}
	if (shell.background !== "rgba(0, 0, 0, 0)") {
		throw new Error(`widget 根仍有原生背景 ${shell.background}，卡片外会露灰带`);
	}
	if (shell.radius !== "0px") throw new Error(`widget 根仍有原生圆角 ${shell.radius}`);
	if (shell.insetLeft !== 0) {
		throw new Error(`卡片相对 widget 左右内缩 ${shell.insetLeft}px（应与文本列对齐）`);
	}
	if (shell.gapTop !== 0) {
		throw new Error(`卡片上方还留着 ${shell.gapTop}px 留白（工具条应贴着正文）`);
	}

	// 2c. 工具条贴着卡片上边缘：工具栏上内边距和卡片上边距都归零后，图标顶到卡片顶应 ≤ 1px。
	const toolbar = await page.ev(`(() => {
    const card = (${CARD})[0];
    const bar = card?.querySelector('.html-frame-toolbar');
    const buttons = bar ? [...bar.querySelectorAll('button')] : [];
    if (!card || !buttons.length) return null;
    const cardTop = card.getBoundingClientRect().top;
    const iconTop = Math.min(...buttons.map((b) => b.getBoundingClientRect().top));
    return { iconTop: Math.round(iconTop - cardTop) };
  })()`);
	if (!toolbar) throw new Error("拿不到工具条按钮，无法验证图标上方的留白");
	if (toolbar.iconTop > 1) {
		throw new Error(`工具条图标距卡片顶还有 ${toolbar.iconTop}px 留白`);
	}

	// 3. 高度：卡片要真的把 widget 撑起来（embed.md 的 token 是 height: 700px），否则后文被压
	await waitFor(() => page.ev(`(() => {
    const host = (${HOST})[0];
    const frame = host?.querySelector('iframe');
    return !!frame && Math.abs(frame.getBoundingClientRect().height - 700) < 3;
  })()`), { timeout: 20000, label: "实时预览卡片高度撑开" });
	if (structure.children < 2) throw new Error("widget 里没有原生子节点，守卫类等于没被验证");

	// 3b. 点卡片空白处不能把宿主笔记换掉（ADR-0007 的 stopPropagation）
	// 原生 file-embed 在 widget 根上挂了 click → openFile(html)。事件从卡片冒泡上去就会命中，
	// 用户单击卡片边框/工具条空白时笔记被静默替换。这里用同一条冒泡路径验证守卫。
const beforeClick = await page.ev(`(() => {
    const view = window.app.workspace.activeLeaf?.view;
    // 计数 spy：只在断言窗口内替换，避免影响别的观测量。
    // 只断 activeLeaf.file 不够严 —— openFile 是异步的，500ms 内没切完也可能读到旧值。
    window.__hfSpy = { openLinkText: 0, getLeaf: 0 };
    const ws = window.app.workspace;
    const rawOpen = ws.openLinkText.bind(ws);
    const rawLeaf = ws.getLeaf.bind(ws);
    ws.openLinkText = (...args) => { window.__hfSpy.openLinkText += 1; return rawOpen(...args); };
    ws.getLeaf = (...args) => { window.__hfSpy.getLeaf += 1; return rawLeaf(...args); };
    return { file: view?.file?.path ?? '', hostCount: (${HOST}).length };
  })()`);
if (!beforeClick.file) throw new Error("拿不到当前笔记路径，无法验证点击拦截");

await page.ev(`(() => {
    const card = (${CARD})[0];
    if (!card) throw new Error('没有卡片');
    card.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return true;
  })()`);
await new Promise((resolve) => setTimeout(resolve, 500));

const afterClick = await page.ev(`(() => {
    const view = window.app.workspace.activeLeaf?.view;
    const spy = window.__hfSpy;
    return { file: view?.file?.path ?? '', hostCount: (${HOST}).length, spy };
  })()`);
if (afterClick.spy.getLeaf !== 0 || afterClick.spy.openLinkText !== 0) {
	// 这条比「笔记有没有被换掉」更严：即使换笔记失败，也能抓到「监听被触发了」。
	// 原生 file-embed 走的是 workspace.getLeaf(...).openFile(file)，不是 openLinkText，
	// 两个都要计数。
	throw new Error(
		`点卡片触发了 getLeaf ${afterClick.spy.getLeaf} 次 / openLinkText ${afterClick.spy.openLinkText} 次（缺 stopPropagation）`,
	);
}
if (afterClick.file !== beforeClick.file) {
		throw new Error(`点卡片空白处把笔记从 ${beforeClick.file} 换成了 ${afterClick.file}（缺 stopPropagation）`);
	}
	if (afterClick.hostCount !== beforeClick.hostCount) {
		throw new Error(`点卡片后有 host 消失（${beforeClick.hostCount} → ${afterClick.hostCount}）`);
	}

	// 4. 原生尺寸 token：|640x480 应该给出 640 宽
	await openNote(page, "notes/native-size.md", "preview");
	await waitFor(() => page.ev(`(${CARD}).length > 0`), {
		timeout: 20000,
		label: "原生尺寸笔记出卡",
	});
	const native = await waitFor(() => page.ev(`(() => {
    const frame = (${CARD_IFRAME}).pop();
    if (!frame) return null;
    const rect = frame.getBoundingClientRect();
    return rect.width > 100 ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null;
  })()`), { timeout: 20000, label: "原生尺寸卡片渲染" });
	if (native.width < 500 || native.width > 700) {
		throw new Error(`原生尺寸 token 未生效：宽 ${native?.width}px（期望约 640）`);
	}

	// 5. 降级卡片：文件不存在时保留外框 + 说明 + 按钮
	await openNote(page, "notes/missing.md", "preview");
	await waitFor(() => page.ev(`(${DEGRADED}).length > 0`), {
		timeout: 20000,
		label: "降级卡片出现",
	});
	const degraded = await page.ev(`(() => {
    const box = (${DEGRADED})[0];
    return {
      inCard: !!box?.closest('.html-frame-card'),
      text: box?.textContent ?? '',
      buttons: [...(box?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim()),
      hasFrame: (${CARD_IFRAME}).length > 0,
    };
  })()`);
	if (!degraded.inCard) throw new Error("降级内容不在卡片外框里");
	if (degraded.hasFrame) throw new Error("降级时仍创建了 iframe");
	if (degraded.buttons.length < 1) throw new Error("降级卡片没有任何操作按钮");
	if (!degraded.text.includes("does-not-exist.html")) {
		throw new Error(`降级说明没带文件路径：${degraded.text.slice(0, 120)}`);
	}

	// 6. 编辑源码入口应该可用（扩展名注册成功）
	const canEdit = await page.ev(`(() => {
    const plugin = window.app.plugins.plugins['html-frame'];
    return { registered: !!plugin, canEditSource: plugin?.canEditSource ?? null };
  })()`);
	if (!canEdit.registered) throw new Error("插件实例不存在");
	if (canEdit.canEditSource !== true) {
		throw new Error(`扩展名注册失败（canEditSource=${canEdit.canEditSource}），编辑源码入口不可用`);
	}

	await openNote(page, "notes/plain.md", "source");
	await waitFor(() => page.ev(`!!(${CARD_IFRAME})[0]?.contentDocument?.querySelector('h1')`), {
		label: "重载前实时预览卡片渲染完成",
	});
	const clearedOnDetach = await page.ev(`(() => {
		const widget = (${HOST})[0].closest('.internal-embed');
		const frame = widget.querySelector('.html-frame-card iframe');
		const parent = widget.parentNode;
		const next = widget.nextSibling;
		// 模拟 CodeMirror 暂时移出 widget，期间工作区触发 file-open。
		widget.remove();
		app.workspace.trigger('file-open', app.workspace.getActiveFile());
		const cleared = frame.getAttribute('srcdoc') === '' && !widget.contains(frame);
		parent.insertBefore(widget, next);
		return cleared;
	})()`);
	await checkSingleCard(page, "游离 widget 重新挂载后恢复卡片");
	assert.equal(clearedOnDetach, true, "移出索引时销毁游离卡片的 iframe");
	await reloadPlugin(page);
	await checkSingleCard(page, "游离 widget 重新挂载后重载插件");

	await page.ev(`(() => {
		const host = (${HOST})[0];
		// 模拟从旧版升级时，host 仍有一张不在任何插件索引中的卡片。
		const orphan = host.querySelector('.html-frame-card').cloneNode(true);
		host.prepend(orphan);
		window.__htmlFrameOrphan = { host, orphan, frame: orphan.querySelector('iframe') };
	})()`);
	await reloadPlugin(page);
	await checkSingleCard(page, "重载时清理旧版留下的卡片");
	const orphanCleanup = await page.ev(`(() => {
		const { host, orphan, frame } = window.__htmlFrameOrphan;
		delete window.__htmlFrameOrphan;
		return { reused: host === (${HOST})[0], removed: !orphan.isConnected, cleared: frame.getAttribute('srcdoc') === '' };
	})()`);
	assert.deepEqual(orphanCleanup, { reused: true, removed: true, cleared: true }, "复用 host 时清空旧 iframe");
}

async function reloadPlugin(page) {
	await page.ev(`(async () => {
		await app.plugins.disablePlugin('html-frame');
		await app.plugins.enablePlugin('html-frame');
	})()`);
}

async function checkSingleCard(page, label) {
	await waitFor(() => page.ev(`!!(${CARD_IFRAME}).at(-1)?.contentDocument?.querySelector('h1')`), {
		label: `${label}，卡片内容渲染完成`,
	});
	const counts = await page.ev(`({ hosts: (${HOST}).length, cards: (${CARD}).length, frames: (${CARD_IFRAME}).length })`);
	assert.deepEqual(counts, { hosts: 1, cards: 1, frames: 1 }, label);
}
