<div align="center">

# elpis-repomap

**可以自己核对的代码仓库上手报告。**

输入一个本地目录或 GitHub 仓库，生成一份交互式报告：架构图上的每一条箭头都引用到具体的代码行，启动指南的每一步都能点开查看它出自哪个文件。

[![CI](https://github.com/fsiaonma/elpis-repomap/actions/workflows/ci.yml/badge.svg)](https://github.com/fsiaonma/elpis-repomap/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![MCP](https://img.shields.io/npm/v/@fsiaonma/elpis-repomap-mcp?label=MCP&color=4d8ff5)](https://www.npmjs.com/package/@fsiaonma/elpis-repomap-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Built on elpis](https://img.shields.io/badge/built%20on-elpis-8b7bff)](https://github.com/fsiaonma/elpis)

[English](./README.md) · **简体中文**

[在线官网](https://fsiaonma.github.io/elpis-repomap/) · [在线体验](https://fsiaonma.github.io/elpis-repomap/gallery/) · [使用指南](./docs/guide/usage.zh-CN.md) · [MCP 服务](./mcp/README.md)

<br />

<img src="./docs/assets/demo.gif" alt="elpis-repomap 报告预览：带代码证据的架构图、依赖星图、业务流程与启动指南" width="100%" />

</div>

---

## 为什么做 elpis-repomap？

把仓库变成图和文档的工具已经很多，但它们大多只给出模型对代码的一番说法，你只能选择相信。**elpis-repomap** 只围绕两条严格承诺构建：

1. **每条结论都能核对。** 每一条结论都会标明来源：`static`（程序从代码里确定性读取）或 `inferred`（模型推断得出），两类都附带文件路径和行号。模型提交结论时必须逐字引用依据的代码原文，由程序核验文件存在、行号有效、原文确实出现在对应行内。未通过校验的结论绝不会作为事实展示——报告会写明被拒了多少条，并支持展开查看。
2. **启动指南有据可查。** 安装、构建、启动、测试命令均由程序直接从仓库声明中解析（lock 文件、`packageManager`、`package.json` 脚本、`pyproject.toml`、`go.mod`、`pom.xml`、`build.gradle` 及环境变量模板）。不经过模型改写，每一步点开都能直接定位到出处行。

> **零代码执行。** `elpis-repomap` 永远不会安装、构建或运行被分析仓库里的任何代码。分析过程只启动 `git`。单独请求 PDF 下载时，服务端会调用本机的 Chrome 或 Chromium 系浏览器渲染报告，可通过 `CHROME_PATH` 指定受信任的浏览器路径。

---

## 在线体验

无需安装，直接在[在线体验](https://fsiaonma.github.io/elpis-repomap/gallery/)里浏览 **11 份真实、未经修改的成品报告**。每份 `report.json` 均按字节导出，并在 [`docs/gallery/gallery.json`](./docs/gallery/gallery.json) 中记录了 SHA-256 校验值。

| 仓库 | 主要语言 | 静态结论 | 推断结论 | 被拒条目 | 报告链接 |
| :--- | :--- | ---: | ---: | ---: | :--- |
| `vuejs/core` | TypeScript | 1,869 | 59 | 0 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/vuejs-core/) |
| `facebook/react` | JavaScript | 8,443 | 47 | 0 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/facebook-react/) |
| `nestjs/nest` | TypeScript | 6,939 | 47 | 0 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/nestjs-nest/) |
| `fastapi/fastapi` | Python | 1,838 | 55 | 1 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/fastapi-fastapi/) |
| `langchain-ai/langchain` | Python | 5,981 | 47 | 0 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/langchain-ai-langchain/) |
| `langchain-ai/langchainjs` | TypeScript | 7,847 | 33 | 3 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/langchain-ai-langchainjs/) |
| `gin-gonic/gin` | Go | 308 | 43 | 0 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/gin-gonic-gin/) |
| `spring-projects/spring-boot` | Java | 27,066 | 46 | 0 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/spring-projects-spring-boot/) |
| `zju3dv/INTACT-JEPA` | Python | 40 | 47 | 1 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/zju3dv-intact-jepa/) |
| `fsiaonma/elpis` | TypeScript | 254 | 47 | 0 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/fsiaonma-elpis/) |
| `fsiaonma/ai-radar` | JavaScript | 54 | 49 | 1 | [查看报告 →](https://fsiaonma.github.io/elpis-repomap/gallery/fsiaonma-ai-radar/) |

---

## 报告包含什么

每份报告包含六个部分。其中四项无需 API Key 即可完全离线运行；另外两项在配置模型后由 Agent 生成。

| # | 模块 | 来源 | 生成方式 | 无 API Key 可用 |
| :---: | :--- | :--- | :--- | :---: |
| 1 | **技术栈** | `static` | 依赖清单、构建配置与文件统计 | 是 |
| 2 | **目录结构** | `static` | 过滤后的仓库目录树 | 是 |
| 3 | **系统架构图** | `inferred` | 组件与关系，经代码原文引用校验 | 否（页面说明原因） |
| 4 | **模块依赖图** | `static` | 解析 `import` 与包级引用关系 | 是 |
| 5 | **核心业务流程** | `inferred` | 从入口沿调用链追踪，带原文引用 | 否（页面说明原因） |
| 6 | **启动指南** | `static` | 仓库声明的安装、构建、启动与测试命令 | 是 |

### 报告交互能力

- **模块依赖图 & 依赖星图：** 既可以按目录逐层浏览依赖，也可以切换到全仓库力导向依赖星图——每个文件是一个节点，每条 import 是一条连线，按目录着色。悬停高亮关联文件，点击列出全部引用及对应代码行。
- **证据面板 & Commit 永久链接：** 点击任意方框、箭头或启动步骤，侧边栏即展示被引用的代码行，并附上指向 GitHub 该次精确提交的链接。
- **Agent 运行回放：** 对于任何模型推断的架构组件或业务流程，都可以逐步回放得出该结论的模型运行轨迹，看清它读了哪些文件、如何推导。
- **中英文双语阅读（EN / 中文）：** 在报告页右上角一键切换英文或简体中文。标题和说明文字随之切换；代码、路径、命令和技术名词保持原样。
- **图表导出：** 支持直接从报告页将图表导出为 SVG，或复制为 Mermaid 文本。

---

## 快速开始

### 环境要求

- **Node.js** `>= 22.12`
- **`git`**（用于克隆 GitHub 仓库）
- 无需数据库，无需 Docker。

### 方式一：Web 界面

```bash
git clone https://github.com/fsiaonma/elpis-repomap.git
cd elpis-repomap
npm install
npm start
```

打开 **<http://127.0.0.1:8083>**，点击 **New analysis**，填入一个 GitHub 仓库地址或本机目录路径即可开始。

默认情况下，第 **1、2、4、6** 项完全在本地运行，不会向任何外部服务发送数据。

### 方式二：MCP 服务（Cursor / Codex）

通过 [`@fsiaonma/elpis-repomap-mcp`](https://www.npmjs.com/package/@fsiaonma/elpis-repomap-mcp)，直接在 IDE 中用自然语言发起完整分析，并查询依赖、启动指南和结论。

在 `.cursor/mcp.json` 中添加：

```json
{
  "mcpServers": {
    "elpis-repomap": {
      "command": "npx",
      "args": ["-y", "@fsiaonma/elpis-repomap-mcp"],
      "env": {
        "REPOMAP_WORKSPACE": "${workspaceFolder}"
      }
    }
  }
}
```

可用工具：`repomap_config_status`、`repomap_configure`、`repomap_analyze`、`repomap_status`、`repomap_cancel`、`repomap_deps`、`repomap_setup`、`repomap_find_claims`。

本地克隆接入、对话内配置 API Key 与常见问题排查请参阅 [`mcp/README.md`](./mcp/README.md)。

### 配置模型以启用推断模块（可选）

如需生成**系统架构图**与**核心业务流程**，复制示例配置并填入 API Key：

```bash
cp config/config.local.example.js config/config.local.js
```

`config/config.local.js` 已被 git 忽略。默认配置指向[阿里云百炼](https://bailian.console.aliyun.com/)（`qwen4-max`），也支持任何兼容 OpenAI 接口的服务（设置 `baseURL`、`model`、`apiKey` 即可）：

```js
module.exports = {
  ai: {
    llm: {
      models: {
        qwen: {
          apiKey: 'sk-your-key-here',
          // 可选：切换其他模型或 OpenAI 兼容服务
          // baseURL: 'https://api.openai.com/v1',
          // model: 'qwen4-max',
        },
      },
    },
  },
  // 可选：分析私有 GitHub 仓库
  // repomap: {
  //   github: { token: 'ghp_your-token-here' },
  // },
};
```

修改 `config/config.local.js` 后重新执行 `npm start`。

> **关于模型选择。** Agent 需要连续几十步阅读代码并逐字引用。画廊中的所有报告均使用 `qwen4-max` 生成。在一次使用较小模型 `qwen-plus` 的小样例测试中，架构图组件偏少，且没有业务流程通过校验。如果报告中某推断模块提示未提交内容，请优先更换更强的模型。

---

## 工作原理

```mermaid
flowchart LR
  A[GitHub 地址 / 本地路径] --> B[固定提交快照<br/>自动排除敏感文件]
  B --> C[静态分析器<br/>技术栈 · 目录 · 依赖 · 启动]
  B --> D[LLM Agent<br/>architect · flow-tracer]
  D --> E[证据核验器<br/>文件 · 行号 · 原文匹配]
  C --> F[报告组装<br/>report.json + Trace]
  E -->|通过| F
  E -->|拒绝| F
  F --> G[可选翻译<br/>EN ↔ 中文]
  G --> H[交互式 Web 报告 /<br/>静态导出 / MCP]
```

`elpis-repomap` 基于 [elpis](https://github.com/fsiaonma/elpis) 构建，直接复用了其 Agent、Skill、Trace、Eval 以及 Schema 驱动的 Dashboard 页面能力。

```text
elpis-repomap/
├── app/
│   ├── agents/       # architect、flow-tracer、translator Agent
│   ├── analyzers/    # 确定性技术栈、目录、依赖与启动指南解析器
│   ├── eval/         # 端到端核验与承诺检查
│   ├── evidence/     # 文件 / 行号 / 原文引用校验引擎
│   ├── export/       # 静态报告与画廊导出工具
│   ├── inference/    # Agent 分析流水线编排
│   ├── modules/      # 后端 API 控制器与服务
│   ├── pages/        # Vue 控制台与交互式报告页面
│   ├── prompts/      # Agent 提示词模板
│   ├── repo/         # git 克隆与安全快照构建
│   └── skills/       # 沙箱化的读取 / 搜索 / 提交 Skill
├── config/           # 默认配置与本地覆盖配置
├── docs/             # GitHub Pages 站点、使用指南与案例画廊
├── fixtures/         # 示例仓库与预期静态分析输出
├── mcp/              # @fsiaonma/elpis-repomap-mcp 服务包
├── scripts/          # 导出、翻译、评测与画廊校验脚本
└── sdd/part1-mvp/    # 规格说明、含实测数据的计划与任务表
```

---

## 实测开销与耗时

以下数据基于默认模型（`qwen4-max`）实测。**源码文件数**指依赖图覆盖的文件数（`gin` 为 Go，`spring-boot` 为 Java，其余为 JS/TS/Vue/Python）。每行为单次运行结果，同一仓库再次运行的 token 与耗时会有波动，具体用量均记录在每份报告内部。

| 仓库 | 源码文件数 | 模型 Token | 耗时 |
| :--- | ---: | ---: | ---: |
| `fixtures/js-app`（小样例） | 16 | 9 万 | 1.6 分钟 |
| `gin-gonic/gin` | 98 | 56 万 | 4.3 分钟 |
| `fsiaonma/elpis` | 141 | 62 万 | 5.4 分钟 |
| `vuejs/core` | 540 | 195 万 | 8.5 分钟 |
| `fastapi/fastapi` | 1,237 | 73 万 | 4.5 分钟 |
| `nestjs/nest` | 2,389 | 101 万 | 6.6 分钟 |
| `facebook/react` | 4,481 | 162 万 | 6.1 分钟 |
| `spring-projects/spring-boot` | 8,744 | 208 万 | 11.2 分钟 |

---

## 安全与隐私

| 维度 | 行为说明 |
| :--- | :--- |
| **未配置 API Key** | 不向外界发送任何数据。通过 `git` 克隆 GitHub 仓库是唯一的联网操作。 |
| **已配置 API Key** | 仅将 Agent 请求读取的代码片段发送至你配置的接口，不发往别处；报告中会明确标注使用的服务。翻译阶段仅发送模型生成的说明文字，不会发送仓库源码。 |
| **敏感文件隔离** | `.env`、私钥、凭据等敏感文件会被排除在快照之外，既不会进入模型，也不会出现在报告中。 |
| **网络监听** | 默认仅监听 `127.0.0.1:8083`。若通过环境变量 `IP` 对外暴露，则会拒绝本地路径分析，除非在 `repomap.localRoots` 中显式列出允许访问的目录。 |
| **私有仓库** | 在 `config/config.local.js` 中配置 `repomap.github.token`。该 token 仅通过环境变量传递给 `git`，不会写入报告或日志。 |
| **代码执行** | 绝不执行被分析仓库中的任何代码、构建脚本或钩子。 |

---

## 导出与分享报告

可将任意分析结果导出为完全自包含的静态目录（页面资源、`report.json` 与模型运行记录），直接托管至 GitHub Pages 或任意静态文件服务器：

```bash
# 导出单份报告至 ./export/<owner>-<repo>/
npm run export -- <分析 id>

# 导出一份或多份报告至 docs/gallery/ 并更新索引页
npm run export -- --gallery <id> <id> ...

# 为已有报告补充第二种语言，无需重新分析（需保持服务运行）
npm run translate -- <分析 id>
```

在本地预览导出目录时，请使用静态文件服务器（如 `npx serve ./export/<owner>-<repo>`）。`report.json` 按字节原样拷贝，画廊索引会记录其 SHA-256 摘要。

---

## 语言支持与限制

- **模块依赖图：** 支持 **JavaScript、TypeScript、Vue、Python、Go、Java**。Go 的 import 会解析到目标包中定义了被引用符号的具体文件；Go 和 Java 中未显式 import 的同包引用同样会被连线。其他语言会在该模块说明原因，技术栈、目录树与推断图表仍正常可用。
- **启动指南：** 支持 **Node.js**（顶层 `package.json`）、**Python**（`pyproject.toml`、`requirements.txt`、`setup.py`、`Pipfile`）、**Go**（`go.mod`）和 **Java**（`pom.xml`、`build.gradle`，存在 `mvnw`/`gradlew` 时优先使用）。
- **仓库规模限制：** 排除 `.gitignore`、依赖目录、二进制文件与敏感文件后，超过 **20,000 个文件**或 **100 MB** 文本的仓库会被拒绝并给出原因；单个超过 **1 MB** 的文件仅列出路径而不读取内容。所有阈值均可在 `config/config.default.js` 中调整。
- **核验能证明什么：** 核验能证明被引用的文件和行号确实存在且包含所引原文，但不能保证模型对代码语义的解释或流程顺序一定正确——因此原文始终保持一键可达。
- **推断的非确定性：** 对同一次提交运行两次，静态部分完全一致，但推断生成的两张图可能有所差异。
- **译文校验：** 第二种语言由英文底稿翻译而来。程序会检查句子中每一段内联代码引用是否原样保留；未通过检查的译文会被跳过并保留原文，页面同时显示未替换条数。
- **报告体积：** 大型仓库的报告体积也较大（例如 `facebook/react` 约 10 MB），打开时会整份下载。

---

## 开发与贡献

```bash
npm run dev        # 编译 TypeScript 并启动服务端（改动自动重启）
npm run dev:web    # 启动前端热更新开发服务（与上一条配合使用）
npm test           # 运行单元测试与 fixture 静态分析校验
npm run mcp:test   # 运行 MCP 服务辅助函数与配置测试
npm run eval       # 运行端到端承诺检查（配置了 key 时会调用模型）
```

欢迎提交 Pull Request！每个 PR 都会在 [GitHub Actions](./.github/workflows/ci.yml) 的 **Linux** 和 **Windows** 环境中自动执行 `npm test`、`npm run build:web`、`node ./scripts/check-gallery.js` 和 `npm run mcp:test`，无需配置 API Key。

> 请不要在 PR 中修改 `docs/gallery/`。画廊中的报告均由工具根据真实分析生成。

更多说明请参阅[使用指南](./docs/guide/usage.zh-CN.md)，或查看原始设计文档 [`sdd/part1-mvp/`](./sdd/part1-mvp/)。

---

## 许可证

[MIT](./LICENSE) © 2026 [fsiaonma](https://github.com/fsiaonma)
