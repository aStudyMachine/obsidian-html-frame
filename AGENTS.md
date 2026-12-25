# Repository Guidelines

## 项目结构

- `src/main.ts` 是插件入口，负责注册插件功能。`src/live/` 处理阅读视图和实时预览，`src/parse/` 解析嵌入引用，`src/io/` 解析文件路径并读取 HTML。`src/render/` 负责卡片和 iframe 渲染，`src/view/` 存放弹窗。
- `styles.css` 存放插件样式，`manifest.json` 声明 Obsidian 插件元数据。`docs/examples/` 和 `docs/screenshots/` 存放 README 使用的示例和截图。修改渲染逻辑或平台行为前，查阅[架构决策记录](docs/adr/)。

## 构建与开发

- 使用 Node.js 24，运行 `npm ci` 按锁文件安装依赖。
- `npm run dev` 监听源文件改动并重新生成 `main.js`。`npm run build` 执行 TypeScript 类型检查并生成生产构建产物。
- `npm run check` 依次检查源码导入、执行生产构建并运行单元测试。
- `npm run gen-vault` 生成示例库 `test-vault/sandbox`。安装或重载本地构建时，参照[本地部署指南](README.zh-CN.md#本地部署与重载)。`npm run deploy -- <库名>` 默认会先跑单测和构建；仅样式改动可用 `--css-only` 跳过测试与构建，刚构建过可用 `--no-check` 只拷贝现有产物。

## 编码风格

沿用现有风格。TypeScript 和 CSS 使用制表符缩进，TypeScript 字符串使用双引号，语句以分号结尾。文件名用短横线分隔，函数名用小驼峰，类名用大驼峰，CSS 选择器使用 `.html-frame-*` 前缀。界面文案集中放在 `src/i18n.ts`，代码注释使用中文。通过 Obsidian API 访问库文件。修改脚本检测、授权或 iframe 权限前读 [ADR-0018](docs/adr/0018-html-script-permission.md)，脚本 iframe 始终使用不透明源。修改 `src/render/iframe.ts` 的 base 注入、链接加固、URL/锚点或 meta refresh 处理前读 [ADR-0019](docs/adr/0019-srcdoc-base-and-anchors.md)，并同步维护 `tests/render/iframe.test.ts` 与 `reading-view`、`embed-urls` E2E 契约。

## 查证方式

- 对 Obsidian API 或宿主行为有疑惑时，优先查网上官方文档 `docs.obsidian.md`（含各版本的迁移指南专页），再查 `node_modules/obsidian/obsidian.d.ts` 的类型签名，最后才考虑阅读宿主运行时源码；不要动不动就反编译 `obsidian.asar`。
- 反编译只用于确认「写错会崩或会静默错」的具体语义问题，且只查那一个点，不通读整包；能靠类型签名与官方文档推断的一律不查。经验见 [§2.12](docs/agent-lessons.md)。
- 查证与调研超过约十分钟时，先向用户同步一次进展与已确认结论，别闷头读源码；可自行查证的事实先查证，查不到再说缺什么。

## 测试

Vitest 单元测试放在 `tests/` 下，文件名以 `*.test.ts` 结尾，目录尽量与源码对应。复用 `tests/fixtures/` 中的 Obsidian 和 DOM 测试夹具。运行 `npm test`，为受影响的行为补充回归覆盖。

修改渲染或交互后，按改动范围选择验证档位，不要每次小改都跑全量回归：

| 改动范围 | 迭代中验证 | 提交/推送前 |
| --- | --- | --- |
| 仅 `styles.css` 样式微调 | `npm run test:e2e -- --only=settings --strict` | 全量 `npm run test:e2e -- --strict` 一次 |
| 设置页 TypeScript 逻辑或控件交互 | `npm run check`，再跑 `npm run test:e2e -- --only=settings --strict` | 全量 strict 一次 |
| 核心渲染、解析、`io/`、`main.ts`、共享样式 | `npm run check` 与对应单测/用例 | 全量 strict 一次，必要时先 `npm run gen-vault` |
| 仅文档或规格 | 无需测试 | — |

端到端用例位于 `tests/e2e/cases/`，文件名以 `*.e2e.mjs` 结尾，使用隔离的 Obsidian 配置运行。运行器不会自动构建；首次或改动 TypeScript 后先构建并生成示例库，只改样式可复用已有产物和示例库。全量回归每个提交/交付批次最多跑一次，同一轮连续微调合并验证；准备发版、门户预审或核验公开产物时，仍按[发版 Skill](.agents/skills/html-frame-release/SKILL.md)执行 clean build、全量 strict 和 ESLint 预检。

## 提交与拉取请求

在 `dev` 分支开发。提交信息采用历史中的 `type(scope): summary` 格式，例如 `fix(render): 修复实时预览重复渲染 HTML 卡片`。提交 PR 时说明变更内容和验证结果，有对应的规格或任务时链接到具体文件，界面有变化时附截图。规格和任务的存放位置见[任务跟踪说明](docs/agents/issue-tracker.md)。准备发版、门户预审或核验公开产物时，读取[发版 Skill](.agents/skills/html-frame-release/SKILL.md)。

仅加载项目级指令的 Agent 应在会话开始时一并读取 `~/.agents/AGENTS.md`。
