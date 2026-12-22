# 实施计划

1. 对工作树隔离副本分别执行原始和补编译后的测试，区分遗漏、过期约定和真实实现缺陷。
2. 生产 tsconfig 保持不变，另设严格的测试构建。将进程来源检查限定到 Git 与显式 PDF 渲染入口，实测分析时的进程调用。测试用模拟进程检查 PDF 参数、失败清理与查找路径，不调用外部服务。同步中英文说明。
3. 对照构建模板捕获的相对路径修复 Dashboard 过滤。新增相似文件名与实际页面验证，保留静态资源。
4. 依次执行 npm run build、npm test、npm run mcp:test、node scripts/check-gallery.js。最后从 Elpis 执行 npm run compat -- --project elpis-context --project elpis-repomap。
