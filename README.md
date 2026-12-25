# HTML Frame

[简体中文](README.zh-CN.md)

Embed HTML files from your vault as framed cards in Obsidian's Reading view and Live Preview. Each card renders with the file's own styles, fits its content up to a configurable height limit, and opens in a resizable viewer.

![A styled HTML report embedded in an Obsidian note](docs/screenshots/html-report.png)

## Features

- **Render local HTML and CSS.** Relative resources resolve from the HTML file, and relative CSS URLs resolve from their own stylesheet.
- **Load remote and vault resources through Obsidian.** Remote resources go through Obsidian's `requestUrl`; resources inside the vault go through the vault adapter.
- **Set the size of each embed.** Use the card toolbar or add a width and height to the wiki embed. Separate embeds of the same file can have different sizes.
- **Work with the file from the card.** Refresh it, edit its source in Obsidian, open it in your system browser, or copy its path.
- **Customize the card.** Choose the default size, set a custom border, radius, padding, or background, and preview the appearance in settings.

## Install

HTML Frame requires **Obsidian 1.15.0 or later on desktop**.

Once HTML Frame is listed in the community directory, open **Settings → Community plugins → Browse**, search for **HTML Frame**, and choose **Install**, then **Enable**.

For manual installation, download `main.js`, `manifest.json`, and `styles.css` from [GitHub Releases](https://github.com/aStudyMachine/obsidian-html-frame/releases), place them in `<your-vault>/.obsidian/plugins/html-frame/`, and enable the plugin in **Settings → Community plugins**.

If **Embed HTML** is active, disable it and reopen the note. HTML Frame pauses its own rendering while that plugin is enabled.

## Get started

Save an HTML file in your vault and embed it in a note. Use a vault-relative path when more than one file has the same name.

```markdown
![[report.html]]
![[reports/report.html|800]]
![[reports/report.html|800x600]]
![[reports/report.html|width: 100%; height: 700px]]
```

To try the report shown above, copy [report.html](docs/examples/report.html) into your vault and embed it with `![[report.html]]`.

| Size after the pipe | Width | Height |
| --- | --- | --- |
| Omitted | Plugin default, initially 100% | Automatic |
| `800` | 800px | Automatic |
| `800x600` | 800px | 600px |
| `width: 100%; height: 700px` | 100% | 700px |

Subpaths after `#` or `?` (such as `![[report.html#top]]`) are stripped when resolving files, matching vault events, and copying the path. The subpath stays in the embed source for size write-back, and the card scrolls to that `#anchor` automatically once the page has loaded.

CSS-style sizes may specify either dimension. The supported units are `px`, `%`, `em`, `rem`, `vh`, `vw`, `ch`, and `pt`. Bare numbers mean pixels. The visible card height remains capped by the plugin setting. Escape the pipe as `\|` inside a Markdown table cell.

The toolbar is visible above the card by default. Choose **Adjust size** to set width and height for that embed, or reset its overrides. Saving updates the embed in the note. A width percentage refers to the card's container. A height percentage refers to the window height. If the resize action is unavailable in a Live Preview table or callout, try Reading view. You can always edit the embed syntax directly.

Open **More** (⋯) to refresh the card, edit the HTML source when available, or copy the file path.

Choose **Expand** to open a viewer within Obsidian. Drag an edge or corner to resize it. Press **Esc**, click outside, or use the close button to dismiss it.

## Settings

| Setting | Default | Options |
| --- | --- | --- |
| Interface language | Follow Obsidian | English or Simplified Chinese. Find it under **General**. |
| Default width | Full note width | Full, 80%, or custom. Per-embed sizing takes precedence. |
| Maximum card height | 70% of the window height | Compact, standard, tall, or custom. Taller content scrolls inside the card. |
| Min card height | `120px` | Reserves space during loading and sets a minimum for short content. |
| Appearance mode | Follow the Obsidian theme | Theme, borderless, or custom, with a live preview. Choosing Custom expands the custom styles panel. |
| Auto-hide card toolbar | Off | When enabled, reveals the toolbar on card hover or keyboard focus. It remains visible on touch devices. |

Card sizes are under **Card size**, and card styling is under **Card appearance**. **Rendering & interactions** contains script permissions, toolbar visibility, and lazy loading, which is on by default. Expand **Advanced** for the HTML file size limit, debug logging, and Agent Skill installation. Page colors come from the HTML file. The host color scheme is available to the page through `prefers-color-scheme`.

The settings page uses Obsidian's declarative settings API, so every option appears in Obsidian's own settings search. Type a keyword such as "height", "script", or "border" in the settings search box to jump straight to the matching option.

## Compatibility and network access

- Supported embeds are local HTML file links such as `![[report.html]]` (with optional `#...` or `?...` suffixes, which are stripped for file lookup). Inline HTML and remote page URLs are outside this scope.
- JavaScript is off by default. When a card or expanded viewer detects JavaScript, choose **Enable for this file** to run the current version of a file you trust. Turning off **Allow HTML scripts** under **Rendering & interactions** stops running scripts and clears approvals. Editing an approved HTML file requires approval for the new version.
- Approved pages run in an isolated iframe. Cards use their specified height or the vault's height limit. For pages that need browser storage, form submissions, or other APIs restricted by the sandbox, use **Open in browser**.
- Ordinary links open externally; in-page anchors (`#...`) and links to the current HTML file (`file.html#...`) scroll inside the card. Scripts that insert anchors at runtime are not rewritten automatically; call `scrollIntoView()` or target `about:srcdoc#...`. When printing or exporting to PDF, the card displays a placeholder.
- Relative URLs resolve against the HTML file via a single kept `<base>`. Root-relative `/...` and protocol-relative `//...` URLs keep `app://` semantics instead of resolving to the vault root or HTTPS; prefer relative paths or full `https://` URLs. `<meta http-equiv="refresh">` is removed so cards cannot navigate themselves away.
- HTML Frame has no telemetry or backend. Remote stylesheets, images, fonts, and other remote resources are loaded through Obsidian's own `requestUrl`, so they bypass browser CORS restrictions and follow Obsidian's network policy. Resources inside the vault are read through the vault adapter (`app://` and `file://` paths), never through direct file system or Node APIs. Obsidian's web renderer may still request resources from the hosts an HTML file names. For offline use, keep resources inside the vault and reference them with relative paths.

## Work with an agent

In **Settings → HTML Frame → Advanced**, find **Install or update Agent Skill** and click **Preview install**. Review the vault, destination, and contents. The dialog shows **Overwrite and install** when the existing `.agents/skills/html-frame-maintenance/SKILL.md` differs from the preview, including for older copies installed manually.

To write the skill instruction to the vault's root `AGENTS.md`, select the checkbox in the preview. The instruction follows the HTML Frame interface language on every install. If a marked HTML Frame block already exists and differs from the preview, **Overwrite and install** replaces that block in place and preserves the rest of the file.

For manual installation, copy the maintenance skill and the English or Chinese instruction snippet with its boundary markers. If you already have an unmarked HTML Frame section, add the markers around it before installing to avoid a duplicate. [Maintenance skill](skills/html-frame-maintenance/SKILL.md) · [English snippet](skills/html-frame-maintenance/AGENTS.snippet.md) · [Chinese snippet](skills/html-frame-maintenance/AGENTS.snippet.zh-CN.md)

## Development

Use Node.js 24. Run `npm ci` followed by `npm run check` to build and run the unit tests; `npm run check` also runs the ESLint pre-check (`npm run lint`) and the source import guard. To try the generated sample vault, run `npm run gen-vault` and open `test-vault/sandbox` in Obsidian. For local deployment and reload commands, see the [Chinese guide](README.zh-CN.md#本地部署与重载).

Maintainers can follow the [release runbook](docs/obsidian-community-release.md), [design decisions](docs/adr/), [troubleshooting lessons](docs/agent-lessons.md), and the [glossary](GLOSSARY.md).

[Changelog](CHANGELOG.md) · [Issue tracker](https://github.com/aStudyMachine/obsidian-html-frame/issues) · [MIT License](LICENSE)
