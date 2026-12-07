# Repository Guidelines

## 项目结构

- `src/main.ts` 是插件入口，负责注册插件功能。`src/live/` 处理阅读视图和实时预览，`src/parse/` 解析嵌入引用，`src/io/` 解析文件路径并读取 HTML。`src/render/` 负责卡片和 iframe 渲染，`src/view/` 存放弹窗。
- `styles.css` 存放插件样式，`manifest.json` 声明 Obsidian 插件元数据。`docs/examples/` 和 `docs/screenshots/` 存放 README 使用的示例和截图。修改渲染逻辑或平台行为前，查阅[架构决策记录](docs/adr/)。

## 构建与开发

- 使用 Node.js 24，运行 `npm ci` 按锁文件安装依赖。
- `npm run dev` 监听源文件改动并重新生成 `main.js`。`npm run build` 执行 TypeScript 类型检查并生成生产构建产物。
- `npm run check` 依次检查源码导入、执行生产构建并运行单元测试。
- `npm run gen-vault` 生成示例库 `test-vault/sandbox`。安装或重载本地构建时，参照[本地部署指南](README.zh-CN.md#本地部署与重载)。

## 编码风格

沿用现有风格。TypeScript 和 CSS 使用制表符缩进，TypeScript 字符串使用双引号，语句以分号结尾。文件名用短横线分隔，函数名用小驼峰，类名用大驼峰，CSS 选择器使用 `.html-frame-*` 前缀。界面文案集中放在 `src/i18n.ts`，代码注释使用中文。通过 Obsidian API 访问库文件。修改脚本检测、授权或 iframe 权限前读 [ADR-0018](docs/adr/0018-html-script-permission.md)，脚本 iframe 始终使用不透明源。

## 测试

Vitest 单元测试放在 `tests/` 下，文件名以 `*.test.ts` 结尾，目录尽量与源码对应。复用 `tests/fixtures/` 中的 Obsidian 和 DOM 测试夹具。运行 `npm test`，为受影响的行为补充回归覆盖。

修改渲染或交互后，先构建插件并生成示例库，再在安装了 Obsidian 的 Windows 上运行 `npm run test:e2e -- --strict`。端到端用例位于 `tests/e2e/cases/`，文件名以 `*.e2e.mjs` 结尾，使用隔离的 Obsidian 配置运行。

## 提交与拉取请求

在 `dev` 分支开发。提交信息采用历史中的 `type(scope): summary` 格式，例如 `fix(render): 修复实时预览重复渲染 HTML 卡片`。提交 PR 时说明变更内容和验证结果，有对应的规格或任务时链接到具体文件，界面有变化时附截图。规格和任务的存放位置见[任务跟踪说明](docs/agents/issue-tracker.md)。准备发版、门户预审或核验公开产物时，读取[发版 Skill](.agents/skills/html-frame-release/SKILL.md)。

仅加载项目级指令的 Agent 应在会话开始时一并读取 `~/.agents/AGENTS.md`。
