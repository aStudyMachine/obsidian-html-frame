---
name: html-frame-maintenance
description: Maintain HTML Frame embeds in an Obsidian vault. Use when adding or editing local HTML embeds, resizing a single card, moving embedded HTML or its assets, or troubleshooting card rendering.
---

# Maintain HTML Frame Cards

Start at the vault root and read its instructions. Identify the host note, the specific embed, and the HTML file it resolves to. Check the vault's plugin status and settings when troubleshooting rendering or default dimensions.

## Add an embed or adjust its size

- Embed a local HTML file with `![[assets/report.html]]`. Use a bare filename only when it is unique across the vault. When names collide, use the vault-relative path and verify which file the embed resolves to.
- Locate the exact occurrence in the note source, including when the same embed appears multiple times on one line. Preserve its path, alias, and dimensions outside the requested edit. In a paragraph, use `![[assets/report.html|width: 80%; height: 600px]]`. In a table cell, use `![[assets/report.html\|width: 80%; height: 600px]]` to preserve neighboring cells. Remove the corresponding dimension to restore the vault's default width or automatic height.
- If **Adjust size** is missing in Live Preview, try Reading view. When the plugin still cannot locate the embed, as can happen in footnotes, edit that occurrence directly in the Markdown source.

## Move files or assets

- Before moving files, identify affected note embeds and relative paths in HTML and CSS. Moving a host note can change how relative wiki paths resolve. Images and stylesheets referenced by HTML resolve relative to the HTML file. In an external stylesheet, `@import` and `url()` resolve relative to the stylesheet that contains the declaration.
- After the move, verify each affected embed and resource path. If Obsidian is available, open the affected notes in Reading view and check that the cards and their assets render.

## Troubleshoot display

- If a card is missing, verify that HTML Frame is enabled and check the target file's path and extension. If Embed HTML is enabled, HTML Frame leaves embed rendering to that plugin.
- If there is empty space to the right of a card, check the embed's width and then the default width saved in the vault. If the card already fills its container, inspect the embedded HTML's `max-width`, margins, and padding. A fixed height controls the HTML layout, while the vault's height limit caps the visible area.
- If an embedded page needs JavaScript, check the installed version and the card or expanded viewer for **Enable for this file**. JavaScript starts off. Let the user approve the current version of a trusted file from its prompt. Use **Open in browser** for trusted files when the installed version lacks script approval or a browser feature requires it.

## Verify changes

Compare the note source before and after the edit. Check other references to the same file and adjacent table cells. In Obsidian, use the card's **More → Refresh** action or reopen the note to verify the card, styles, and dimensions. If you can only inspect files, report which checks you ran.
