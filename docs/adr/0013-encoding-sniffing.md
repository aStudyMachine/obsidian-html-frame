# ADR-0013：编码嗅探，不能假定 UTF-8

- 状态：已采纳
- 日期：2026-11-30

## 背景

读取 HTML 文件的自然写法是 `vault.readBinary(file)` → `new TextDecoder("utf-8").decode(bytes)`。

这在中文用户的 Vault 里会静默出错：十几年前写的 GBK 页面、或 Windows 记事本默认另存的 ANSI 文件，用 UTF-8 解码得到一堆问号与乱码，而且不报错 —— 用户只会看到「我的页面怎么全是乱码」，不知道是编码问题。

## 决策

`readHtmlFile` 按以下顺序确定编码：

1. **BOM 优先**：`EF BB BF` → utf-8；`FF FE` → utf-16le；`FE FF` → utf-16be。
2. **无 BOM 时先试 UTF-8 严格模式**：`new TextDecoder("utf-8", { fatal: true })`。不抛错就说明确实是 UTF-8 —— 这是绝大多数情况，也是最快路径。
3. **抛错则嗅探声明**：在前 1024 字节里找 `<meta charset="xxx">` 或 `<meta http-equiv="Content-Type" content="text/html; charset=xxx">`，取出声明值。
4. **声明值可用就用它**：`new TextDecoder(declared)`，同样 try/catch。
5. **都没有则退回 `gbk`**：中文场景下最可能。`TextDecoder("gbk")` 在 Chromium 内置支持。
6. **最后兜底**：退回非 fatal 的 UTF-8 解码（会产生替换字符，但不会抛错）。

全程 try/catch，任何一步失败都往下一步走，不向上抛。

## 为什么不是「声明优先」

很多 GBK 文件根本没有 `<meta charset>`（或声明与实际不符，比如声明 utf-8 实际是 GBK）。先试 UTF-8 严格解码能识别出「这不是合法 UTF-8」，比盲信声明更可靠。BOM 是唯一比严格解码更强的证据，所以排在最前。

## 后果

- `readHtmlFile` 返回 `{ text, encoding }`，`encoding` 用于调试日志（用户排查乱码时能看到实际判定结果）。
- 编码嗅探是纯函数 `detectEncoding(bytes) → string`，无 IO，可单测。测试样本：纯 UTF-8 无 BOM、带 BOM 的 UTF-8、GBK 中文、声明 charset 与实际不符。
- 不做编码转换后的二次校验（比如检查替换字符比例）。过度工程，且会带来误判。
- 已知限制：若文件声明 `gb2312` 而实际是 `gbk`，`TextDecoder("gb2312")` 在 Chromium 里会当作 gbk 处理，结果正确；若声明某种 Chromium 不认识的编码，第 4 步会抛错，走到第 5 步退回 gbk。
