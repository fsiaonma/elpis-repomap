# Elpis 2.2.0 升级任务

- [x] 核对原工作区和依赖基线。
- [x] 固定正式版并验证锁文件和实际安装。
- [x] 执行 npm run build、npm test、npm run mcp:test 和框架 T07 验证，记录结果。

## 验收记录 · 2026-12-22

- 原声明 `^2.1.0`，原锁定 `2.1.0`。清单精确固定为 2.2.0，已核验 npm 官方地址、SHA-512、工作区实际安装路径和 432 个框架文件。
- v22.22.0，npm 10.9.4。升级前后均在隔离副本按锁文件执行 `npm ci --offline --ignore-scripts`。`npm run build` 通过。核对 2 个生产模板。test 237 通过、0 失败、2 跳过，mcp:test 6 通过、0 失败、0 跳过。
- 使用框架 T07 的 verify 与正式归档隔离复验，入口、最小 Job、构建及可用测试通过。报告在 Elpis 本地 `outputs/compat/2026-12-22T09-12-07-385Z-hiHIDA/report.md`。未连接真实外部模型。
- 旧锁文件将应用版本写作 0.1.0，按原清单单独制锁后复现自动对齐到 1.0.0，本轮同步两处根版本。保留未提交改动，包含 MCP 回归，2 条 Windows 专用测试在 macOS 跳过。

### 仅升级依赖的提交复验

上述 237 项通过来自含本地业务改动的工作区。以 `2e2aa75cc1` 为基线，仅替换依赖与锁文件后，`npm ci`、`npm run build` 和 6 项 MCP 测试通过。原有 `npm test` 在新旧版本均执行 0 项。单独借用工作区的 `tsconfig.test.json` 编译并运行基线测试，两版均为 232 通过、1 失败、2 跳过，失败项均为 `the dashboard entry is not published as a top-level script on exported pages`。测试修复与业务改动另行处理，不属于本次依赖提交。

### 后续回归修复 · 2026-12-22

以 `2df2422` 为基线，排除 PDF 和画廊改动。独立编译测试到 `dist-test`，修正静态导出对 `js/` 开头及嵌套路径下 Dashboard 入口的过滤，验证共享脚本仍保留。在全新副本先执行 `npm test`，234 项通过、0 失败、2 项 Windows 专用测试跳过。随后页面构建、11 份画廊报告校验、6 项 MCP 测试均通过。
