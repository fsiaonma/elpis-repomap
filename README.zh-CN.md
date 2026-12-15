# elpis-repomap

**可以自己核对的项目上手报告。** 给它一个本地项目或 GitHub 仓库，得到一份报告：图上的每一条箭头都引用到具体的代码行，启动指南的每一步都写明是从哪里读到的。

[English](./README.md) | 简体中文

![一份报告：架构图和点开的证据、依赖星图、一条业务流程、启动指南](./docs/assets/demo.gif)

**不安装也能看成品：**[官网](https://fsiaonma.github.io/elpis-repomap/)（[使用指南](https://fsiaonma.github.io/elpis-repomap/#usage)）、[案例画廊](https://fsiaonma.github.io/elpis-repomap/gallery/)里有 vuejs/core、nestjs/nest、fastapi/fastapi、facebook/react、LangChain（Python 版和 JS 版两个仓库）、gin-gonic/gin（Go）、spring-projects/spring-boot（Java）以及 elpis 的报告，都是产品原样写出来的。

## 为什么再做一个

把仓库变成图和文档的工具已经有了。它们给你的是模型对代码的一番说法，你只能选择相信。这个项目只承诺两件事：

1. **每条结论都能核对。** 每条结论标明来源：`static`（程序从代码里读到的）或 `inferred`（模型推断的），两类都带文件和行号。模型提交结论时必须引用它依据的代码原文，由程序检查文件存在、行号存在、原文确实在那几行里。没通过检查的结论不会当作事实展示；报告会写明被拒了多少条，可以展开看。
2. **启动指南有出处。** 安装、构建、启动、测试的命令由程序从仓库自己声明的内容里读出（lock 文件、`packageManager`、`package.json` 里的脚本、`pyproject.toml`、环境变量模板）。不经过模型，每一步点开都能看到它出自哪一行。

它不运行被分析仓库里的任何东西。它在本机启动的外部程序只有 `git`。

## 报告里有什么

| | 内容 | 来源 | 不配置模型时 |
|---|---|---|---|
| 1 | 技术栈 | 读到的：依赖清单、构建配置、文件统计 | 可用 |
| 2 | 目录结构 | 读到的：目录树 | 可用 |
| 3 | 系统架构图 | 推断的：组件与关系 | 不可用，页面写明原因 |
| 4 | 模块依赖图 | 读到的：`import` 语句 | 可用 |
| 5 | 核心业务流程 | 推断的：从入口沿调用链追踪 | 不可用，页面写明原因 |
| 6 | 启动指南 | 读到的：仓库声明的内容 | 可用 |

模块依赖图按目录逐层查看；它旁边还有一张依赖星图，把整张图一次画全：每个文件是一个点，每处 import 是一条线，按目录着色。鼠标移到文件上会点亮与它相连的文件；点击文件会列出它的全部引用，每一处都有对应的代码行。

点任意一个方框、箭头或步骤，侧边会显示被引用的代码行，并附上指向 GitHub 上那一次提交的链接。推断的结论还可以回放得出它的那次模型运行，一步一步看。

## MCP（Cursor / Codex）

在 IDE 里用自然语言触发与 Web 相同的完整分析，并在报告完成后查询依赖与启动指南。可用 **`npx -y @fsiaonma/elpis-repomap-mcp`**（免写路径），或本地克隆 + `REPOMAP_HOME` — 见 [mcp/README.md](./mcp/README.md)。

## 快速开始

需要 Node.js 22.12 或更高版本，以及 `git`。不需要数据库，不需要 Docker。

```bash
git clone https://github.com/fsiaonma/elpis-repomap.git
cd elpis-repomap && npm install
npm start
```

然后打开 <http://127.0.0.1:8080>，点 **New analysis**，填一个 GitHub 地址或本机路径，只需要填这一项。每份报告都可以用英文或中文阅读：在报告页右上角切换，整页随之改变，包括标题和说明文字；代码、路径、命令和技术名词保持原样。

到这一步，第 1、2、4、6 项已经可用，并且不向任何地方发送内容。模型写的两张图需要配一个 key：

```bash
cp config/config.local.example.js config/config.local.js
# 把 key 填进 config/config.local.js，然后重新启动：npm start
```

默认配置指向[阿里云百炼](https://bailian.console.aliyun.com/)（`qwen4-max`）。任何兼容 OpenAI 接口的服务都可以用：在 `config/config.local.js` 里给模型条目设置 `baseURL`、`model`、`apiKey`。`config.local.js` 不会进 git。

**用哪个模型。** 模型要连续几十步读代码，并且逐字引用。画廊里的报告都是用默认的 `qwen4-max` 生成的。用更小的 `qwen-plus` 在一个小样例上试过一次：架构图的组件偏少，业务流程一条也没有产出。如果报告的某一部分写着模型什么都没提交，先换一个更强的模型。

**要花多少。** 用 `qwen4-max` 实测：

| 仓库 | 源码文件 | 模型 token | 耗时 |
|---|---|---|---|
| 一个小样例（`fixtures/js-app`） | 16 | 9 万 | 1.6 分钟 |
| fsiaonma/elpis | 141 | 62 万 | 5.4 分钟 |
| fastapi/fastapi | 1,237 | 73 万 | 4.5 分钟 |
| nestjs/nest | 2,389 | 101 万 | 6.6 分钟 |
| facebook/react | 4,481 | 162 万 | 6.1 分钟 |
| vuejs/core | 540 | 195 万 | 8.5 分钟 |
| gin-gonic/gin | 98 | 56 万 | 4.3 分钟 |
| spring-projects/spring-boot | 8,744 | 208 万 | 11.2 分钟 |

「源码文件」指依赖图覆盖的文件数（gin 是 Go 文件，spring-boot 是 Java 文件，其余是 JavaScript、TypeScript、Vue、Python 文件）。每个数字只跑了一次，同一个仓库再跑一次会不一样。报告里会写明它自己那次运行的用量。

## 哪些内容会离开你的机器

- **没有配置模型 key：** 没有。GitHub 仓库用 `git` 克隆，这是唯一的联网操作。
- **配置了 key：** 模型要求读取的代码片段会发往你配置的那个服务，不发往别处。报告里写明了是哪个服务。为了生成第二种语言，模型就代码写下的那些句子（不是仓库里的文件）会再发给同一个服务一次；程序写的内容由程序直接生成另一种语言。
- **敏感文件不会被读取：** `.env`、私钥、凭据文件等不进快照，所以既到不了模型，也进不了报告。
- **服务只监听 `127.0.0.1`。** 要给其他机器访问，设置环境变量 `IP`；这时本地路径的分析会被拒绝，除非在 `repomap.localRoots` 里列出允许的目录。
- **私有仓库：** 把 token 写在 `config/config.local.js`（`repomap.github.token`）。它只交给 `git`，不写进报告和日志。

## 分享报告

```bash
npm run export -- <分析 id>                # 一个自包含的目录：./export/<owner>-<repo>/
npm run export -- --gallery <id> <id> …    # 把报告加进 docs/gallery/，带一个索引页
```

导出的目录只有静态文件（页面、`report.json`、模型运行的记录），可以放到任何静态托管上，包括 GitHub Pages；在本机查看需要一个静态文件服务，比如 `npx serve`。`report.json` 按字节拷贝，画廊索引页列出它的 SHA-256。

报告页上的图可以导出 SVG，也可以复制成 Mermaid 文本。

## 限制

- **依赖图：** 支持 JavaScript、TypeScript、Vue、Python、Go、Java。Go 的 import 指向包，所以线连到包里定义了被用到名字的文件；Go 和 Java 里不写 import、直接使用同包名字的地方也会连线，证据是使用的那一行。其他语言的仓库，这一部分会写明原因；技术栈、目录树和模型写的两张图照常可用。
- **启动指南：** 支持 Node.js 项目（顶层有 `package.json`）、Python 项目（`pyproject.toml`、`requirements.txt`、`setup.py` 或 `Pipfile`）、Go 项目（`go.mod`）和 Java 项目（`pom.xml` 或 `build.gradle`，仓库带 `mvnw` / `gradlew` 时用它们）。
- **大小：** 超过 20,000 个文件或 100 MB 的仓库会被拒绝并说明原因（两个上限都在 `config/config.default.js` 里）。
- **检查能证明什么：** 被引用的行存在，并且包含所引的原文。它不能证明模型对这几行代码的说法是对的，也不能证明流程的步骤顺序是对的。所以代码行就放在一次点击之外。
- **推断的部分会变：** 同一次提交跑两遍，静态部分完全相同，两张图可能不同。
- **第二种语言是译文：** 模型写的内容以英文为底稿，再译成中文。程序检查的是句子里引用的每一段代码仍然原样保留，不检查译得好不好；没有通过检查的译文不会被采用，页面会写明有几条按原文显示。这项功能之前生成的报告内容只有一种语言；在服务运行时执行 `npm run translate -- <分析 id>` 可以补上另一种，不需要重新分析。画廊里几份报告的中文就是这样补的：只增加了文字，每条结论和引用都与最初生成时一致。
- 大仓库的报告也大（react 约 10 MB），打开时整份下载。

## 怎么搭的

elpis-repomap 跑在 [elpis](https://github.com/fsiaonma/elpis) 上：Agent、Skill、Trace、Eval，以及 schema 驱动的 dashboard 页面，用的都是框架自带的能力。分析是一条流水线：在某一次提交上给仓库做快照，读出静态事实，让两个 Agent（`architect`、`flow-tracer`）通过出不了快照的 Skill 读代码，检查它们提交的每一条结论，最后拼成 `report.json`。

规格、计划（含一路实测的数据）和任务表在 [`sdd/part1-mvp/`](./sdd/part1-mvp/)。

## 开发

```bash
npm run dev        # 服务，改动后自动重启
npm run dev:web    # 页面热更新，和上一条一起开
npm test           # 单元测试
npm run eval       # 对上面几条承诺的端到端检查；配置了 key 时会调用模型
```

欢迎提 Pull Request。每个 PR 会在 GitHub Actions 上跑 `npm test`、页面构建和画廊检查（[`ci.yml`](./.github/workflows/ci.yml)），Linux 和 Windows 各一遍，不需要 key。请不要在 PR 里改 `docs/gallery/`：那里的报告由工具根据真实分析写出。

## 许可证

[MIT](./LICENSE)
