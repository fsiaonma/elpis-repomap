# 回归任务

基线为 main 的 2e2aa75 及本轮开始时的工作树。隔离副本含现有 PDF 与静态页改动，保留原暂存状态。

| 任务 | 状态 | 验收 |
| --- | --- | --- |
| R1 复现 | 完成 | npm run build:modules 后 npm test 发现 0 条。临时 tsconfig 包含 app/**/*.test.ts，编译无类型错误，运行得到 231 通过、2 失败、2 跳过。 |
| R2 进程边界 | 完成 | 旧全局断言与新增 PDF 接口冲突。按 part2 细化约定，同步双语说明。保留进程入口清单检查，实测带 start、postinstall 的样本分析只启动 Git。修复查找程序会接受目录、额外启动 which、渲染关闭浏览器沙箱的问题。验证固定参数、隔离配置及失败清理。 |
| R3 静态导出 | 完成 | 源码正则要求 js 前有斜杠，模板却传入 js/ 开头的相对路径。原断言和新增页面断言均先失败，再修复相对与嵌套路径匹配。静态导出 9 条全部通过，实际 entry.static.tpl 渲染无 Dashboard 顶层脚本。 |
| R4 构建与回归 | 完成 | npm run build 通过。npm test 严格编译到 dist-test，239 条中 237 通过、0 失败、2 跳过。npm run mcp:test 6 条通过。node scripts/check-gallery.js 校验 11 份报告通过。 |
| R5 T07 | 完成 | 2026-12-22 本地 Elpis 2.1.6 试装、入口、最小 Job 及构建通过。2 个模板，237 通过、0 失败、2 跳过，MCP 另 6 条通过。 |

## 验证范围

- 定向验证使用 npm run build:test 和 node --require ./scripts/test-setup.js --test 配合 dist-test 下的用例。在 macOS 上调用构建后的 renderHtmlToPdf 渲染固定测试页，实际 Chrome 输出 8016 字节，文件头为 %PDF-。
- 跳过 2 条 Windows 专用的元数据互斥及共享冲突重试用例。未调用付费模型。PDF 运行环境须支持 Chrome 沙箱，未在 Linux 容器或 Windows 上验证。

## T07 复验

框架仓库运行 `npm run compat -- --project elpis-context --project elpis-repomap`，退出码 0。macOS、Node 22.22.0、npm 10.9.4。两项目通过，均直接使用各自的测试构建，无需 T07 补编译。本地报告位于 Elpis 的 `outputs/compat/2026-12-21T18-47-42-938Z-dFmaAX/report.md`。候选包与首轮验证的 SHA-512 一致。业务仓库锁定版本仍为 2.1.0，未发布 npm。
