# HTML Frame 发版与上架

本项目从 `dev` 开发，在 GitHub 默认分支 `main` 发布。支持平台见 [ADR-0017](adr/0017-desktop-static-release.md)，脚本权限见 [ADR-0018](adr/0018-html-script-permission.md)。开始前确认本次授权覆盖的提交、推送、发布和门户操作。

## 准备发布说明

在候选提交中写好 `docs/release-notes/<版本>.md`，文件名与 `manifest.json` 的版本一致。以 `## English` 和 `## 简体中文` 分节，按新增、变更、修复、兼容性的顺序写用户可感知的变化，省略空节。兼容性以该版本实际支持的最低 Obsidian 版本和平台为准。`CHANGELOG.md` 维护简明版本索引。[0.1.2 示例](release-notes/0.1.2.md)

补写已发布版本的正文时，用 `gh release edit <版本> --notes-file docs/release-notes/<版本>.md`，随后回读公开页面并核对 tag 和安装附件仍指向原版本。

## 验收候选提交

准备 `manifest.json`、`package.json`、`package-lock.json`、`versions.json` 及当版说明。运行 `npm run release:check` 检查版本一致、最低 Obsidian 版本映射正确，以及说明文件存在且非空。默认分支根目录应提供英文 `README.md`、`LICENSE` 和准确的 `manifest.json`。中文用户指南见 `README.zh-CN.md`，两种语言各自覆盖安装、使用、平台限制和联网行为。

在与候选提交一致的干净检出上，用与工作流相同的 Node.js 版本执行 `npm ci` 和 `npm run check`。在 Windows 桌面版 Obsidian 上执行 `npm run gen-vault` 和 `npm run test:e2e -- --strict`。用 Obsidian 官方 [ESLint 插件](https://github.com/obsidianmd/eslint-plugin)预检，记录警告和处置结果。

在用户已登录的 Chrome 中使用 `bsk` 打开 Obsidian 社区门户。先查看该仓库是否已有关联条目，草稿也算。若管理页提供 `Review branch`，输入已推送的完整候选 SHA，在预审 `Completed` 且零 `Error` 后再合入 `main`。修复后为新候选重新预审。首次建立条目时按[官方首发顺序](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin)完成本地和 CI 验收并发布 GitHub Release，再使用 `New plugin`。[官方预审说明](https://docs.obsidian.md/community-directory/manage-entry)

将已验收的候选合入 `main`。若合入产生新提交，确认其 Git tree 与预审候选一致。有内容差异时重新验收，条目有预审入口时重新预审。运行 `Release HTML Frame`，保留 `dry_run=true`。手动触发要求工作流已在默认分支。下载成功运行的构件，记录 `main` 的完整提交 SHA、运行链接和摘要中的 `checksums_digest`。用该 `main` 提交的干净本地构建和 CI 构件分别生成校验清单，核对三个文件的 SHA-256 和清单摘要一致。[GitHub 手动运行工作流](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

```powershell
New-Item -ItemType Directory -Force .agents | Out-Null
node scripts/release-checksums.mjs . .agents/local-release-checksums.json
node scripts/release-checksums.mjs <下载目录> .agents/ci-release-checksums.json
```

## 发布并核对

对已验收的 `main` 提交再次运行工作流，输入 `dry_run=false`、`expected_commit` 和 `expected_checksums_digest`。工作流验证提交和产物摘要后生成构建证明，创建与 `manifest.json` 版本一致的 tag，以当版 Markdown 为 Release 正文，并发布 `main.js`、`manifest.json` 和 `styles.css`。

回读公开 Release，核对 tag 解析到发布提交，双语正文与候选说明文件一致，附件列表正好是三个安装文件。重新下载三个文件，生成校验清单并与候选构件逐项对照。用下列命令对每个文件核验构建证明。

```powershell
gh attestation verify <文件> --repo aStudyMachine/obsidian-html-frame --signer-workflow aStudyMachine/obsidian-html-frame/.github/workflows/release.yml --source-digest <发布提交SHA> --deny-self-hosted-runners
```

## 正式审核与客户端验收

- 首次上架用 `New plugin`，使用已关联仓库的 Obsidian 账号提交。已有条目时等待目标版本的正式审核，必要时从条目管理页执行一次 `Check for new releases`，然后回管理页查看报告。记录目标版本的审核 `Completed`、错误数、警告与建议，以及 `Build verification` 结果。零 `Error` 且构建验证通过后核对公开版本。若门户仍要求 `Publish`，按本次授权完成操作。[公开条目](https://community.obsidian.md/plugins/html-frame) · [官方审核说明](https://docs.obsidian.md/community-directory/manage-entry)
- 在用于验收的版本检出中预先构建并生成样例库。在装有 Obsidian 的 Windows 上运行以下命令。脚本创建一次性配置和测试库，先卸载本地引导构建，再通过社区插件 Browse 搜索、下载、启用和核对目标版本。脚本确认磁盘上的三个文件、宿主运行版本，并复用查看器 E2E 验证实际渲染。

```powershell
npm run build
npm run gen-vault
npm run release:verify-install -- <版本>
```

- 应用内搜不到时，查公开页面和官方目录镜像是否已有 `html-frame` 条目。等待目录同步期间，可运行 `npm run release:verify-install -- <版本> --host-install`，使用桌面宿主的内部安装器验证正式版本下载和运行，并记录 Browse 待验。[官方目录镜像](https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json)
- 安装后的 `main.js` 可能附有宿主写入的 `/* nosourcemap */`。产物哈希和构建证明以从 Release 下载的原始文件为准。

## 验收记录示例

`0.1.2` 的发布提交是 `80ca1600e71a6d939197f9b06a3e76e12c8c3d24`，校验清单 SHA-256 是 `326332a142bc64d00e45a0da61dcf9f27402afe08a7c2366638c7f1477ccfe6a`。预审零 `Error`。正式审核 `Completed`、零 `Error`，有 6 组警告和 3 项建议，门户复现了 `main.js` 的原始字节。三个附件已核对哈希和构建证明。公开目录自动更新到 `0.1.2`。在 Windows Obsidian 1.15.0 的隔离库中，Browse 与宿主安装器均通过下载、启用和渲染验收。[Dry run](https://github.com/aStudyMachine/obsidian-html-frame/actions/runs/47521385003) · [发布运行](https://github.com/aStudyMachine/obsidian-html-frame/actions/runs/47521468846) · [GitHub Release](https://github.com/aStudyMachine/obsidian-html-frame/releases/tag/0.1.2)
