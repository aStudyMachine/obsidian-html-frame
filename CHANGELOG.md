# Changelog

## 0.1.4

- Support embed references with `#anchor` or `?query` suffixes.
- Destroy detached cards and restore embed placeholders on cleanup, and clean Live Preview guard styles on unload.
- Fix CSS inlining for nested conditions, duplicate `@import` rules, and comments or strings.

See the [bilingual release notes](docs/release-notes/0.1.4.md).

## 0.1.3

- Reorganize settings by purpose and add number inputs with unit selectors for custom sizes and appearance.
- Group custom styles under Card appearance and show them when Custom is selected.
- Fix in-page anchor scrolling, Live Preview embed padding and background, and excess space above the card toolbar.

See the [bilingual release notes](docs/release-notes/0.1.3.md).

## 0.1.2

- Move the card toolbar above the HTML, add an auto-hide option, and move Refresh and Edit source into More.
- Install or update the maintenance skill from settings, with optional localized instructions in the vault's root `AGENTS.md`.
- Allow JavaScript for trusted HTML files after approval of each file version. Scripts are off by default.

See the [bilingual release notes](docs/release-notes/0.1.2.md).

## 0.1.1

- Remove the duplicate title from the settings page.
- Provide separate English and Simplified Chinese documentation with installation and usage instructions.

## 0.1.0

- Initial GitHub release for Obsidian 1.15.0 or later on desktop.
- Render static HTML embeds in Reading view and Live Preview, with automatic height, per-embed sizing, and a resizable expanded viewer.
