# HTML Frame 发版与上架

## 准备发布说明

在候选提交中写好 `docs/release-notes/<版本>.md`，文件名与 `manifest.json` 的版本一致。以 `## English` 和 `## 简体中文` 分节，按新增、变更、修复、兼容性的顺序写用户可感知的变化，省略空节。兼容性以该版本实际支持的最低 Obsidian 版本和平台为准。[0.1.1 示例](release-notes/0.1.1.md)

GitHub 自动生成的说明可能只显示 `Full Changelog` 链接。若要补写已发布版本的正文，可用 `gh release edit <版本> --notes-file docs/release-notes/<版本>.md`，随后回读公开页面。

## 验收候选提交

在与候选提交一致的干净检出上执行 `npm ci`、`npm run check`。在 Windows 桌面版 Obsidian 上执行 `npm run gen-vault` 和 `npm run test:e2e -- --strict`。用 Obsidian 官方 [ESLint 插件](https://github.com/obsidianmd/eslint-plugin)预检，保存警告和处理结论。

Obsidian 社区门户已有插件条目时，从条目的管理页用 `Review branch` 检查完整候选 SHA。预审完成且零 Error 后再合入 `main`。有 Error 时修复并重新预审。首次建立条目时按[官方首发顺序](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin)准备 GitHub Release，再在门户提交 `New plugin`。

将已验收的提交合入 GitHub 默认分支 `main`，再运行 `Release HTML Frame`，保留 `dry_run=true`。GitHub 要求手动触发的工作流先出现在默认分支。缺少当版发布说明或文件内容只有空白时，构建任务会失败。下载成功运行的构件，记录完整提交 SHA 和运行摘要中的 `checksums_digest`。本地构建和 CI 构件分别生成校验清单，三个文件的 SHA-256 应逐项一致。

```powershell
New-Item -ItemType Directory -Force .agents | Out-Null
node scripts/release-checksums.mjs . .agents/local-release-checksums.json
node scripts/release-checksums.mjs <下载目录> .agents/ci-release-checksums.json
```

## 发布并核对

对已验收的 `main` 提交再次运行工作流，输入 `dry_run=false`、`expected_commit` 和 `expected_checksums_digest`。工作流验证提交和产物摘要后生成构建证明，创建与 `manifest.json` 版本一致的 tag，以当版 Markdown 为 Release 正文，并发布 `main.js`、`manifest.json` 和 `styles.css`。

打开公开 Release，核对双语正文与候选提交中的说明文件一致。重新下载三个安装文件，再计算 SHA-256 并与候选构件逐项对照。可用下列命令对每个文件核验构建证明。

```powershell
gh attestation verify <文件> --repo aStudyMachine/obsidian-html-frame --signer-workflow aStudyMachine/obsidian-html-frame/.github/workflows/release.yml --source-digest <候选提交SHA> --deny-self-hosted-runners
```

首次上架时，在 Obsidian 社区门户提交仓库并等待正式审核。确认审核完成、无错误、构建验证通过后发布条目，再从 Obsidian 社区插件界面搜索、安装并启用，打开一篇包含 HTML 嵌入的笔记，核对卡片和展开查看器。
