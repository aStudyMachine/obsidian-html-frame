# ADR-0013：编码嗅探，不能假定 UTF-8

- 状态：已采纳
- 日期：2026-11-30

## 背景

读取 HTML 文件的自然写法是 `vault.readBinary(file)` → `new TextDecoder("utf-8").decode(bytes)`。

这在中文用户的 Vault 里会静默出错：十几年前写的 GBK 页面、或 Windows 记事本默认另存的 ANSI 文件，用 UTF-8 解码得到一堆问号与乱码，而且不报错 —— 用户只会看到「我的页面怎么全是乱码」，不知道是编码问题。

## 决策

`readHtmlFile` 按以下顺序确定编码：

1. **BOM 优先**：`EF BB BF` → utf-8；`FF FE` → utf-16le；`FE FF` → utf-16be。
2. **嗅探声明**：在前 1024 字节里找 `<meta charset="xxx">` 或 `<meta http-equiv="Content-Type" content="text/html; charset=xxx">`，取出声明值。`gb2312` 归一到 `gbk`。
3. **声明值可解码就用它**：`new TextDecoder(declared)` 严格解码，失败则继续下一步；无法识别的编码名会被忽略。
4. **无 BOM、无可用声明时先试 UTF-8 严格模式**：`new TextDecoder("utf-8", { fatal: true })`。这是无声明情况下最快也最可靠的路径。
5. **仍失败则退回 `gbk`**：中文场景下最可能。`TextDecoder("gbk")` 在 Chromium 内置支持。
6. **最后兜底**：退回非 fatal 的 UTF-8 解码（会产生替换字符，但不会抛错）。

全程 try/catch，任何一步失败都往下一步走，不向上抛。

## 为什么声明优先于 UTF-8 严格解码

声明是作者在文件里写下的明确意图，应优先于插件的猜测。纯 ASCII 字节在声明为 `gbk` 时也能通过 UTF-8 严格解码，若先试 UTF-8 会把作者声明的 GBK 浏览器行为改掉；单测 `tests/io/encoding.test.ts` 用「UTF-8 可解码的 ASCII + `<meta charset="gbk">`」钉住这一优先级。BOM 是比声明更强的字节级证据，所以排在最前。声明与实际严重不符时仍可能乱码，这属于文件自身问题。

## 后果

- `readHtmlFile` 返回 `{ text, encoding, size }`，`encoding` 用于调试日志（用户排查乱码时能看到实际判定结果）。
- 编码嗅探是纯函数 `detectEncoding(bytes) → string`，无 IO，可单测。测试样本：纯 UTF-8 无 BOM、带 BOM 的 UTF-8、GBK 中文、声明 charset 与实际不符。
- 不做编码转换后的二次校验（比如检查替换字符比例）。过度工程，且会带来误判。
- 已知限制：声明某种 Chromium 不认识的编码时，第 3 步失败，继续走 UTF-8 严格解码与 GBK 兜底。
