// ESLint 9 扁平配置（flat config）。
// 结构参考仓库内 .agents/release-lint/config.mjs（Obsidian 门户审核用的预检规则），
// 在此基础上扩展到 tests/、scripts/ 与仓库根的构建配置脚本。
import obsidian from "eslint-plugin-obsidianmd";
import tseslint from "typescript-eslint";

const projectRoot = new URL("./", import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, "");

// 仅取 eslint-plugin-obsidianmd 自身命名空间（obsidianmd/*）的推荐规则。
// 该插件的 recommended 里还包含针对 package.json / manifest.json 的配置，本仓库另行处理。
const obsidianmdRules = Object.assign(
	{},
	...obsidian.configs.recommended.map(({ rules = {} }) =>
		Object.fromEntries(Object.entries(rules).filter(([name]) => name.startsWith("obsidianmd/"))),
	),
);

export default [
	{
		// 构建产物、依赖、测试库与本地临时目录不参与检查。
		ignores: [
			"node_modules/**",
			"main.js",
			"**/*.js.map",
			"test-vault/**",
			"tmp/**",
			".agents/**",
			"coverage/**",
		],
	},
	{
		// 插件源码：类型感知 + Obsidian 插件专项规则（与门户预检保持一致）。
		files: ["src/**/*.ts"],
		languageOptions: {
			parser: tseslint.parser,
			parserOptions: {
				projectService: true,
				tsconfigRootDir: projectRoot,
			},
		},
		plugins: { obsidianmd: obsidian, "@typescript-eslint": tseslint.plugin },
		rules: {
			...obsidianmdRules,
			// 类型感知规则：异步调用必须 await，避免未处理的 Promise。
			"@typescript-eslint/no-floating-promises": "error",
			"@typescript-eslint/no-misused-promises": "error",
			"@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
		},
	},
	{
		// 测试代码：使用 TypeScript 解析器与类型信息，但关闭 Obsidian 专项规则。
		// 原因：测试夹具需要直接操作 document / createElement / console 来模拟 DOM，
		// 这些正是 obsidianmd/prefer-active-doc、prefer-create-el、rule-custom-message
		// 等规则所禁止的写法，与测试目的冲突（插件自身也不会对测试目录启用这些规则）。
		files: ["tests/**/*.ts"],
		languageOptions: {
			parser: tseslint.parser,
			parserOptions: {
				projectService: true,
				tsconfigRootDir: projectRoot,
			},
		},
		plugins: { "@typescript-eslint": tseslint.plugin },
		rules: {
			"@typescript-eslint/no-floating-promises": "error",
			"@typescript-eslint/no-misused-promises": "error",
			"@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
		},
	},
	{
		// 非 TypeScript 的脚本（Node ESM）：使用默认解析器。
		files: ["scripts/**/*.mjs", "tests/e2e/**/*.mjs", "*.mjs", "*.mts"],
		languageOptions: {
			ecmaVersion: "latest",
			sourceType: "module",
			globals: {
				console: "readonly",
				process: "readonly",
				Buffer: "readonly",
				URL: "readonly",
				setTimeout: "readonly",
				clearTimeout: "readonly",
				__dirname: "readonly",
				__filename: "readonly",
			},
		},
		rules: {
			// 通用规则：只挑不会与现有代码风格冲突的少数几条。
			"no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
			// no-undef 关闭：仓库未安装 globals 包，Node/浏览器全局难以完整判定。
			"no-undef": "off",
			// prefer-const / no-var 关闭：现有脚本中存在 let 提升后再赋值的写法
			// （例如 scripts/guard.mjs），修改这些脚本超出本任务范围。
			"prefer-const": "off",
			"no-var": "off",
			"eqeqeq": ["error", "always", { null: "ignore" }],
		},
	},
];
