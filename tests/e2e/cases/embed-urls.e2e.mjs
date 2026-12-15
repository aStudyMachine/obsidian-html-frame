/**
 * 已授权脚本卡片的 URL 回归：保留 <base> 提供 HTML 文件基准地址，
 * 页内锚点在卡片 iframe 内滚动而不是导航离开 about:srcdoc。
 *
 * 注意：不透明源脚本沙箱会拦截 app:// 本地 fetch 与图片（绝对地址也一样），
 * 因此这里不把运行时相对资源加载作为 base 的验收条件；静态相对资源由
 * reading-view 用例验证。
 */
import assert from "node:assert/strict";
import { visibleInActiveLeaf, waitFor } from "../lib/dom.mjs";
import { openNote, reveal } from "../lib/obsidian.mjs";

export const slug = "embed-urls";
export const name = "嵌入 URL 解析与页内锚点";
export const items = "HTML 文件 base / 锚点滚动 / 不离开 srcdoc";

const htmlPath = "assets/url-behavior/runtime.html";
const notePath = "notes/embed-urls.md";
const runtimeHtml = `<!doctype html>
<html lang="zh">
<head><meta charset="utf-8"><style>html{scroll-behavior:auto}</style></head>
<body>
<a id="go" href="#target">跳到结论</a>
<div style="height:1500px"></div>
<p id="target">结论目标</p>
<script>
const report = () => parent.postMessage({
  embedUrls: {
    href: document.getElementById('go').getAttribute('href'),
    target: document.getElementById('go').getAttribute('target'),
    hash: location.hash,
    scroll: Math.round(document.scrollingElement.scrollTop),
    top: Math.round(document.getElementById('target').getBoundingClientRect().top),
    base: document.baseURI,
    url: document.URL,
  }
}, '*');
addEventListener('message', (event) => {
  if (event.data !== 'click-anchor') return;
  document.getElementById('go').click();
  setTimeout(report, 120);
});
report();
</script>
</body>
</html>`;

export async function run({ page }) {
	await reveal(page);
	await page.ev(`(async () => {
		const { vault } = window.app;
		await vault.createFolder('assets/url-behavior');
		await vault.create(${JSON.stringify(htmlPath)}, ${JSON.stringify(runtimeHtml)});
		await vault.create(${JSON.stringify(notePath)}, ${JSON.stringify(`![[${htmlPath}|width: 100%; height: 300px]]`)});
		window.__embedUrlMessages = [];
		window.addEventListener('message', (event) => {
			if (event.data?.embedUrls) window.__embedUrlMessages.push(event.data.embedUrls);
		});
	})()`);

	await openNote(page, notePath, "preview");
	const card = `(${visibleInActiveLeaf(".html-frame-card")})[0]`;
	await waitFor(() => page.ev(`!!${card}?.querySelector('.html-frame-script-prompt button')`), { label: "授权提示出现" });
	await page.ev(`${card}.querySelector('.html-frame-script-prompt button').click()`);
	await waitFor(() => page.ev(`${card}.querySelector('iframe')?.getAttribute('sandbox') === 'allow-scripts allow-popups'`), {
		label: "脚本沙箱生效",
		timeout: 15000,
	});

	const initial = await waitFor(() => page.ev(`window.__embedUrlMessages?.at(-1) ?? null`), {
		label: "已授权脚本上报文档状态",
		timeout: 15000,
	});
	assert.equal(initial.href, "about:srcdoc#target");
	assert.equal(initial.target, null);
	assert.equal(initial.url, "about:srcdoc");
	assert.equal(initial.hash, "");
	assert.equal(initial.scroll, 0);
	assert.ok(initial.base.split(/[?#]/)[0].endsWith(`/${htmlPath}`), `document.baseURI 应为 HTML 文件地址：${initial.base}`);

	await page.ev(`(${card}.querySelector('iframe')).contentWindow.postMessage('click-anchor', '*')`);
	const scrolled = await waitFor(() => page.ev(`(() => {
		const last = window.__embedUrlMessages?.at(-1);
		return last && last.hash === '#target' && last.scroll > 100 ? last : null;
	})()`), { label: "已授权脚本卡片内锚点滚动", timeout: 10000 });
	assert.equal(scrolled.href, "about:srcdoc#target");
	assert.ok(scrolled.top >= 0 && scrolled.top <= 300, `目标未滚入 300px 视口：top=${scrolled.top}`);
	assert.ok(scrolled.url.startsWith("about:srcdoc#"), `文档不被导航离开：${scrolled.url}`);
	assert.ok(scrolled.base.startsWith("app://"), `base 保持 HTML 文件地址：${scrolled.base}`);
}
