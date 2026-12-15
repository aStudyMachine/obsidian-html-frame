/**
 * 阅读视图：卡片出现、外链 CSS 生效、@import 生效、url() 重写后图片能加载、
 * 渐变没被改坏、高度撑开（不是默认几百像素）、外部链接带 target=_blank。
 */
import { openNote } from "../lib/obsidian.mjs";
import { visibleInActiveLeaf, waitFor } from "../lib/dom.mjs";

const CARD = visibleInActiveLeaf(".html-frame-card");
const CARD_IFRAME = visibleInActiveLeaf(".html-frame-card iframe");

export const slug = "reading-view";
export const name = "阅读视图渲染与样式内联";
export const items = "卡片出现 / 外链 CSS / @import / url() 重写 / 测高 / 链接加固";

export async function run(context) {
	const page = context.page;

	await openNote(page, "notes/embed.md", "preview");

	// 1. 卡片出现
	await waitFor(() => page.ev(`(${CARD}).length > 0`), {
		timeout: 20000,
		label: "阅读视图出现卡片",
	});

	// 2. iframe 就绪（srcdoc 是内联完才设的，出现 iframe 就已经是最终文档）
	await waitFor(() => page.ev(`(() => {
    const frame = (${CARD_IFRAME})[0];
    return !!frame && frame.getAttribute('srcdoc')?.includes('from-link');
  })()`), { timeout: 20000, label: "iframe 填入内联后的文档" });

	// 3. 卡片里不能再残留 Obsidian 自己的 file-embed
	const leftover = await page.ev(`document.querySelectorAll('.html-frame-card .internal-embed').length`);
	if (leftover !== 0) throw new Error(`卡片里残留了 ${leftover} 个 .internal-embed`);

	// 4. 进 iframe 内部量样式。sandbox 带 allow-same-origin，contentDocument 可读。
	const styles = await waitFor(() => page.ev(`(() => {
    const frame = (${CARD_IFRAME})[0];
    const doc = frame?.contentDocument;
    if (!doc) return null;
    const link = doc.getElementById('link');
    const imported = doc.getElementById('import');
    const bg = doc.getElementById('bg');
    if (!link || !imported || !bg) return null;
    const linkStyle = getComputedStyle(link);
    const importStyle = getComputedStyle(imported);
    const bgStyle = getComputedStyle(bg);
    return {
      border: linkStyle.borderTopWidth + ' ' + linkStyle.borderTopColor,
      fontColor: importStyle.color,
      fontWeight: importStyle.fontWeight,
      bodyBg: getComputedStyle(doc.body).backgroundColor,
      bgImage: bgStyle.backgroundImage,
    };
  })()`), { timeout: 20000, label: "读取 iframe 内部样式" });

	// 外链 base.css 的 3px 红边框
	if (!styles.border.startsWith("3px")) {
		throw new Error(`外链样式表未生效：border = ${styles.border}（期望 3px …rgb(200, 0, 0)）`);
	}
	// @import 二级 deep.css 的蓝色 + 粗体
	if (!styles.fontColor.includes("0, 0, 200")) {
		throw new Error(`@import 二级样式未生效：color = ${styles.fontColor}`);
	}
	if (styles.fontWeight !== "700") {
		throw new Error(`@import 二级 font-weight 未生效：${styles.fontWeight}`);
	}
	// url(./pic.png) 被重写成绝对地址后应真的加载出图
	if (!/app:|data:/.test(styles.bgImage)) {
		throw new Error(`url() 未按 CSS 自身位置重写：background-image = ${styles.bgImage}`);
	}

	// 5a. 显式高度：embed.md 写的是 CSS 形态 `height: 700px`，必须原样生效（ADR-0003）
	const height = await page.ev(`(() => {
    const card = (${CARD})[0];
    const frame = card?.querySelector('iframe');
    return { card: card?.getBoundingClientRect().height ?? 0, frame: frame?.getBoundingClientRect().height ?? 0 };
  })()`);
	if (Math.abs(height.frame - 700) > 2) {
		// 现场细节交给 run.mjs 的 diagnose()，这里只报数值
		throw new Error(`显式高度未生效：iframe 高 ${height.frame}px（token 写的是 700px）`);
	}


	// 6. 链接加固：外部链接必须有 target=_blank 与 noopener
	const anchor = await page.ev(`(() => {
    const doc = (${CARD_IFRAME})[0]?.contentDocument;
    const link = doc?.getElementById('link-out');
    return link ? { target: link.getAttribute('target'), rel: link.getAttribute('rel') } : null;
  })()`);
        if (!anchor || anchor.target !== "_blank" || !anchor.rel?.includes("noopener")) {
                throw new Error(`外部链接未加固：${JSON.stringify(anchor)}`);
        }

        // 6b. 页内锚点：卡片内滚动到目标，不补 target=_blank，也不离开当前文档
        await page.ev(`(${CARD_IFRAME})[0]?.contentDocument?.getElementById('link-local')?.click()`);
        const anchorState = await waitFor(() => page.ev(`(() => {
    const doc = (${CARD_IFRAME})[0]?.contentDocument;
    if (!doc) return null;
    const scroll = doc.scrollingElement?.scrollTop ?? 0;
    if (scroll <= 100) return null;
    const link = doc.getElementById('link-local');
    const target = doc.getElementById('anchor-target');
    return {
      targetAttr: link?.getAttribute('target'),
      href: link?.getAttribute('href'),
      base: doc.querySelector('base')?.getAttribute('href'),
      scroll,
      top: Math.round(target?.getBoundingClientRect().top ?? -1),
    };
  })()`), { timeout: 5000, label: "页内锚点滚动到目标" });
        if (anchorState.targetAttr !== null || anchorState.href !== "about:srcdoc#anchor-target") {
                throw new Error(`页内锚点未保留在卡片内：${JSON.stringify(anchorState)}`);
        }
        if (!anchorState.base?.split(/[?#]/)[0].endsWith("/assets/sample.html")) {
                throw new Error(`缺少指向 HTML 文件的 base：${JSON.stringify(anchorState)}`);
        }
        // 6c. 相对图片由 base 按 HTML 文件位置解析并加载
        const relativeImageWidth = await page.ev(`(() => {
    const img = (${CARD_IFRAME})[0]?.contentDocument?.getElementById('rel-img');
    return img ? { src: img.src, width: img.naturalWidth } : null;
  })()`);
        if (!relativeImageWidth || relativeImageWidth.width !== 1 || !relativeImageWidth.src.split(/[?#]/)[0].endsWith("/assets/external/pic.png")) {
                throw new Error(`相对图片未按 HTML 文件地址解析：${JSON.stringify(relativeImageWidth)}`);
        }
        if (anchorState.top < 0 || anchorState.top > 700) {
                throw new Error(`页内锚点目标未滚入视口：${JSON.stringify(anchorState)}`);
        }

	// 7. 渐变里的 url(#local) 不能被改写成绝对地址（会被浏览器丢弃）
	const gradient = await page.ev(`(() => {
    const doc = (${CARD_IFRAME})[0]?.contentDocument;
    const el = doc?.getElementById('gradient');
    return el ? getComputedStyle(el).backgroundImage : '';
  })()`);
	if (gradient.includes("app://") || gradient.includes("file://")) {
		throw new Error(`url(#id) 被错误重写：${gradient}`);
	}

	// 5b. 自动测高：plain.md 没有尺寸 token，内容 400px
	await openNote(page, "notes/plain.md", "preview");
	const measured = await waitFor(() => page.ev(`(() => {
    const frame = (${CARD_IFRAME})[0];
    if (!frame) return null;
    const h = frame.getBoundingClientRect().height;
    return h > 200 ? Math.round(h) : null;
  })()`), { timeout: 20000, label: "无 token 时自动测高" });
	// 内容是 400px 的 div，加上 body padding(20+20) 与 h1 的外边距，实测约 529px。
	// 断言区间而不是精确值：这里验的是「按内容撑开」，不是「像素级等于内容高度」。
	if (measured < 380 || measured > 700) {
		throw new Error(`自动测高不符：${measured}px（内容 400px，期望 380–700）`);
	}

	// 5c. 反向依赖容器高度的布局（height:100vh + flex:1）
	// 这类页面在「塌缩到 0」时内容高度也是 0，测高必须换参考高度再读，
	// 否则会永远停在最小高度 120px。这里验的是「没被压成最小高度」。
	await openNote(page, "notes/viewport.md", "preview");
	const viewportHeight = await waitFor(() => page.ev(`(() => {
    const frame = (${CARD_IFRAME})[0];
    if (!frame) return null;
    const h = frame.getBoundingClientRect().height;
    return h > 200 ? Math.round(h) : null;
  })()`), { timeout: 20000, label: "100vh 布局的卡片高度" });
	if (viewportHeight < 400) {
		throw new Error(`100vh 布局被压成 ${viewportHeight}px（应换参考高度再测，不该退到最小高度）`);
	}

}
