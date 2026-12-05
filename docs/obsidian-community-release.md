# HTML Frame 发版与上架

本项目从 `dev` 开发，在 GitHub 默认分支 `main` 发布。支持平台见 [ADR-0017](adr/0017-desktop-static-release.md)，脚本权限见 [ADR-0018](adr/0018-html-script-permission.md)。开始前确认本次授权覆盖的提交、推送、发布和门户操作。

## 准备发布说明

在候选提交中写好 `docs/release-notes/<版本>.md`，文件名与 `manifest.json` 的版本一致。以 `## English` 和 `## 简体中文` 分节，按新增、变更、修复、兼容性的顺序写用户可感知的变化，省略空节。兼容性以该版本实际支持的最低 Obsidian 版本和平台为准。[0.1.1 示例](release-notes/0.1.1.md)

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

- 首次上架用 `New plugin`，使用已关联仓库的 Obsidian 账号提交。已有条目时等待目标版本的正式审核，必要时在条目管理页执行 `Check for new releases`。记录目标版本的审核 `Completed`、错误数、警告与建议，以及 `Build verification` 结果。零 `Error` 且构建验证通过后，根据门户状态完成 `Publish` 并核对[公开条目](https://community.obsidian.md/plugins/html-frame)。[官方审核说明](https://docs.obsidian.md/community-directory/manage-entry)
- 在隔离测试库的社区插件界面搜索、安装并启用目标版本。打开一篇包含 HTML 嵌入的笔记，核对卡片和展开查看器。应用内搜不到时，先看[官方目录镜像原始数据](https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json)是否已有 `id: html-frame` 和 `repo: aStudyMachine/obsidian-html-frame`，记录公开页面、镜像和客户端安装各自的结果。
- 等待镜像同步时，可以用隔离测试库调用桌面版 Obsidian 的内部安装器 `app.plugins.installPlugin(repo, version, entry)`，验证正式资产下载、启用、卡片渲染和展开查看器。记录内部安装器的验收结果，将 Browse 搜索安装标记为待验。桌面宿主可能在安装后的 `main.js` 末尾追加一行 `/* nosourcemap */`，产物哈希和证明以从 Release 下载的原始文件为准。[Sub Page 的同类验证记录](https://github.com/aStudyMachine/sub-page/blob/main/docs/obsidian-community-release.md)

## 验收记录示例

`0.1.1` 的发布提交是 `98172df11bc0f568747202fd14d30d360754945b`，校验清单 SHA-256 是 `dc2dd6796e6dedd4dfbfaa47409d645db36ce0c280ee57eccffc1c8a9e1e5b29`。预审零 `Error`，正式审核 `Completed`、零 `Error`，有 6 组警告和 3 项建议，门户复现了 `main.js` 的原始字节。三个附件已核对哈希和证明，隔离库内的宿主安装器验证通过。验收时 Browse 搜索仍待目录同步。[Dry run](https://github.com/aStudyMachine/obsidian-html-frame/actions/runs/46817171437) · [发布运行](https://github.com/aStudyMachine/obsidian-html-frame/actions/runs/46817303132) · [GitHub Release](https://github.com/aStudyMachine/obsidian-html-frame/releases/tag/0.1.1)
