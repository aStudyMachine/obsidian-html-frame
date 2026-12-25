# Changelog

## 0.1.5

- Move the settings page to Obsidian's latest settings framework, so every option can be found with Obsidian's settings search.
- Resolve embeds through Obsidian's own link resolution and load stylesheets and vault files through Obsidian, instead of scanning the vault on its own.
- Scroll an embedded card to its `#anchor` section automatically once the HTML has loaded.
- Add ESLint with the community-reviewed Obsidian rules to the project checks and CI.

See the [bilingual release notes](docs/release-notes/0.1.5.md).

## 0.1.4

- Support HTML embeds with `#anchor` or `?query` suffixes, and keep the suffix when adjusting card size.
- Stop card scripts and listeners when cards leave the page, restore the original embed on disable or uninstall, and remove Live Preview leftovers on unload.
- Apply external stylesheets in the right order, keep shared or repeated imports, and leave stylesheet-like text in comments and strings untouched.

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
