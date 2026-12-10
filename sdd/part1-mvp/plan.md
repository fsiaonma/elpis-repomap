# Part1 plan · 可验证的项目上手报告（MVP）

> 回答「准备怎么做」：改哪、不改哪、关键机制、风险。
> 做成什么样见 [spec.md](./spec.md)，顺序见 [tasks.md](./tasks.md)。

---

## 现状核实

以下是动手前已经核实的事实，方案建立在它们之上。

| 事实 | 依据 |
|------|------|
| elpis 可在空目录、无数据库、无业务配置下启动 | 实测：空目录调用 `serverStart()`，111 ms 启动成功；`/api/ai/agent/list`、`/api/ai/tool/list`、`/api/project/list` 带签名访问均正常返回 |
| 数据库是可选的 | `elpis/app/extend/database.provider.ts`：没有 `db` 配置时直接返回 |
| 工具返回值会被截断到不可用于读代码 | `elpis/app/ai/runtime/langgraph/compact-tool-result.ts:1-2`：字符串上限 60 字符，整体上限 2400 字符；`agent.graph.ts:378-380` 对所有 Skill 和 Tool 的结果都走这条路径 |
| Skill 拿不到运行上下文 | `elpis/app/ai/tool/executor.service.ts:70`：`skill.execute(args ?? {}, {})` |
| 业务代码调用 Orchestrator 要绕路 | `elpis/docs/ai/api.md:161` 与 `elpis-demo/app/modules/resume/elpis-ai-bridge.ts`：用 `createRequire` 加载 `dist/` 内部路径 |
| 页面模板缺失会重定向死循环 | 实测：未构建前端时访问 `/view/dashboard`，请求因重定向过多失败；原因在 `elpis/app/common/filters/all-exceptions.filter.ts:59`，`homePage` 未配置时重定向到字符串 `undefined` |
| elpis-demo 的启动方式不能照搬 | `elpis-demo/tsconfig.json:19-22` 的 `paths` 指向同级 `../elpis/node_modules`；README 要求 `npm link`、双终端 |
| 本机环境 | Node 22.22.0、npm 10.9.4、Docker 27.3.1 |

---

## 改哪 / 不改哪

| 改 | 不改 |
|----|------|
| 本仓库：按 elpis 业务仓的形态从零搭建 | elpis 的 `serverStart()` / `frontendBuild()` 签名 |
| elpis：spec §8 的 E1–E8，在 `feature/roadmap` 分支 | elpis 的 API 路径、返回格式、鉴权默认行为 |
| | elpis 的 `moduleType` 枚举 |
| | elpis-demo（只用来做回归：改完 elpis 后它仍能启动） |

---

## 目录轮廓

```
elpis-repomap/
  server.js                    启动入口：serverStart()
  build.js                     前端构建入口：frontendBuild()
  config/
    config.default.js          ai.llm / ai.runtime / 分析上限
    config.local.js            用户本地：模型 key、GitHub token（不进 git）
  model/repomap/               dashboard 模型：分析列表（schema）+ 报告页（custom）
  app/
    modules/analysis/          Nest Module：流水线、任务状态、进度流、列表接口
    repo/                      输入解析、本地路径许可、敏感文件判定、仓库快照（不依赖 Nest）
    analyzers/                 纯代码分析器，无模型调用
      stack/                   技术栈识别
      tree/                    目录树
      deps/                    依赖图，按语言分适配器
      setup.ts                 启动指南：从 package.json、lock 文件读出步骤
    evidence/                  claim 类型、证据校验器、片段抽取
    inference/                 模型参与的部分的底座（不依赖 Nest）：路径检查、读取与搜索、静态事实摘要、
                               结论提交与校验、一次分析的会话、架构图组装、流程图组装
    skills/                    Agent 可调用的能力（见下）
    agents/                    architect · flow-tracer
    prompts/
    eval/                      评测用例
    pages/dashboard/report/    报告页与证据面板
    pages/dashboard/trace/     模型运行回放页
  fixtures/                    评测与测试用的小型样例仓库
  scripts/                     eval、静态导出、快照规模实测
  data/                        运行时数据，不进 git
    analyses/<id>/meta.json    任务状态
    analyses/<id>/report.json
    analyses/<id>/runs/<runId>.json  该次分析里每次模型运行的步骤记录，回放页读它
    repos/<id>/                仓库快照，可清理
      snapshot.json            文件清单、commit、统计
      files/                   通过过滤的文本文件副本
    trace/
  docs/gallery/                导出的静态报告
  sdd/
```

---

## 分析流水线

由 `app/modules/analysis` 里的一个 Nest Service 用代码编排，不交给模型编排。原因：阶段顺序是确定的，交给模型只会增加不确定性和成本。

```
1 fetch         克隆或解析本地路径 → 快照（文件清单、敏感文件过滤、规模检查），记录 commit SHA
2 static        语言统计 · 技术栈 · 目录树 · 依赖图 · 启动指南（纯代码）；做完先存一份报告
3 architecture  architect（经 Orchestrator），结论当场校验
4 flows         flow-tracer（经 Orchestrator），结论当场校验
5 translate     translator（经 Orchestrator）把前两步里模型写的文字译成另一种语言，译文当场检查（T15）
6 assemble      抽取被引用的代码片段，统计，写出 report.json
```

- 阶段按代码里实际的划分写（T10 调整）：语言统计并入 static；校验不是单独一步，模型每次提交时当场做；两个 Agent 各占一个阶段，先后执行，页面上分别显示进度。

- 敏感文件过滤和规模检查从第 2 阶段提前到了第 1 阶段（T2 调整）：快照是一份过滤后的副本，敏感文件根本不落盘，后面的阶段和 Skill 想读也读不到。
- 第 3、4、5 阶段可以缺席：没配模型就跳过，对应内容按 spec 决策 ④ 标注。第 5 阶段失败不算分析失败：没有译文的内容按原文显示。
- 任一 Agent 失败不影响其余板块产出，失败原因写进报告对应板块。
- 每个阶段开始和结束都推送进度事件；分析可以中止。细节见「T10 结论」。

---

## 证据模型与校验器

`report.json` 的骨架（字段名属于稳定面）：

```
schemaVersion · id · createdAt · language
translations? 另一种语言的文字（T15 新增，可缺）：claims · labels · reasons · steps · untranslated · run?
repo        source · url | path · commit · name · dirty · contentDigest
sections    stack · structure · architecture · dependencies · flows · setup
            每个板块：status（pending · ready · unavailable · failed）· reason? · claimIds · graphIds
claims      每条：id · text · source · evidence[] · runId?      只含通过校验的
            evidence 每条：file · startLine · endLine · quote?
rejected    被拒绝的结论：id? · text? · source? · reasons[]     不作为事实展示
graphs      节点和边都引用 claim id
snippets    被引用的代码片段，按 文件+行范围 索引
stats       三类结论数量 · 被拒绝数量 · 模型用量 · 耗时
```

校验规则（纯代码，全部有单元测试）：

1. 文件存在于本次快照。
2. 行范围在文件行数内，且起始不大于结束。
3. 单条证据的行数不超过上限，防止「引用整个文件」。
4. `inferred` 结论附带的原文引用，在忽略空白差异后，必须出现在所引行范围内。
5. 文件不属于敏感文件。

T3 实现时补充的规则见下方「T3 结论」。

被拒绝的结论会带着拒绝原因返回给 Agent 一次，允许它修正后重新提交；重试次数有上限。最终仍不合格的计入被拒绝数量。

---

## Agent 与 Skill

三个 Agent 都是 elpis 的纯声明，执行全部走 Orchestrator。

| Agent | 产出 | 起点 |
|-------|------|------|
| `architect` | 架构图的组件与关系 | 静态事实摘要：技术栈、顶层目录、依赖图的聚类 |
| `flow-tracer` | 一到数条核心业务流程，每步是一条 claim | 入口：路由定义、命令行入口、主函数 |

Skill 清单：

| Skill | 作用 | 备注 |
|-------|------|------|
| `list-dir` | 列目录 | 路径限制在快照内 |
| `read-file` | 按行范围读文件，返回带行号的内容 | 单次行数有上限；拒绝敏感文件；依赖 elpis E1 |
| `search-code` | 在快照内搜索文本或符号 | 返回文件、行号、命中行 |
| `static-facts` | 取静态分析结果摘要 | 让模型建立在事实上，而不是重新猜 |
| `submit-claims` | 结构化提交架构结论（组件、关系） | 入参 schema 即输出结构；内部调用校验器，返回被拒绝项及原因 |
| `submit-flow` | 结构化提交流程结论（流程、步骤） | 与 `submit-claims` 走同一套校验，只是字段不同。分成两个 Skill 的原因见「T8 结论」 |

结构化输出的做法：不解析模型的自由文本，而是让模型调用 `submit-claims`，由 Skill 的入参 schema 约束结构。这是 elpis 现有机制能直接支持的方式。

每次分析对应哪个仓库快照，通过 elpis E2 的运行上下文传给 Skill，不让模型在参数里转述。

---

## 依赖图与语言适配

- 以文件为最小单位解析 import，再按目录聚合成模块。页面默认显示目录层级，可下钻到文件。
- 每条聚合后的边保留它背后的全部 import 语句位置，这就是这条边的证据。
- 适配器接口按语言划分。Part1 交付 JS/TS/Vue 与 Python。
- 未适配语言的仓库：依赖图板块说明「该语言暂不支持」，其余五项照常。

解析器方案见下方「待验证」。

---

## 启动指南

- 纯代码，不经过模型，不执行任何命令，不依赖 Docker。细节见「T9 结论」。
- 步骤从顶层 `package.json`、lock 文件、环境变量模板读出，每一步是一条带出处的 `static` 结论。
- 实际执行验证不在 Part1 范围内，以后需要时另行设计。

---

## 前端

- 一个 dashboard 模型 `repomap`：分析列表用 `schema`，新建用 schema 表单，报告页用 `custom`。
- 图的数据源是 `report.json` 里的节点和边，不是 Mermaid 文本。渲染用图库，要求：边可点击、自动布局、可导出 SVG。
- **图库选型（T5）：Vue Flow + dagre。** 理由：原生 Vue 3 组件，边点击是一等事件；依赖图是有向图，dagre 的 LR 布局够用且比 elkjs 轻；SVG 导出按布局后的节点坐标自行生成即可。未选 G6：它更偏 canvas 图分析，和 elpis 的 Vue 页面集成成本更高。
- Mermaid 只作为导出格式，方便用户贴进自己的 README：三种图的工具栏上都有「Copy Mermaid」，复制的是当前画出来的内容（T14 补上，`app/pages/dashboard/report/mermaid.js`）。
- 报告页有两种数据来源：从接口取，或读内嵌的 JSON。后者用于静态导出。

---

## 画廊导出

- `npm run export -- <analysisId>`：产出一个自包含目录（页面、资源、`report.json`），相对路径引用，可直接放到 GitHub Pages。
- `npm run export -- --gallery <analysisId>…`：把报告加进 `docs/gallery/`，一个索引页、每个仓库一个目录、页面资源只存一份。
- `docs/gallery/` 存放首发的预生成报告和一个索引页。
- 做法见「T13 结论」。
- 画廊里的报告必须由产品实际生成，不手工修改（spec 禁止项 10）。

---

## 模型配置

- 走 elpis 现有的 `ai.llm`，`openai-compatible` 一种接入方式覆盖多数厂商和本地模型。
- `ai.runtime.maxIterations` 需要调高：框架默认 5，读代码的 Agent 远远不够。
- 用户在 `config/config.local.js` 填 key。不填则只跑静态部分。

---

## elpis 改动

在 `../elpis` 的 `feature/roadmap` 分支（当前与 `main` 指向同一提交）。原则：不带业务语义；不传新参数时行为与现在完全一致；每条有测试；改完后 elpis 自身测试通过、elpis-demo 仍可启动。

| # | 现状 | 改法 | 兼容性 |
|---|------|------|--------|
| E1 | `compact-tool-result.ts:1-2` 把字符串截到 60 字符 | Skill / Tool 定义增加可选的结果处理配置：可放宽上限或原样返回 | 不配置时沿用现有规则 |
| E2 | `executor.service.ts:70` 给 Skill 传空对象 | `SkillContext` 填入 `runId`、Agent 名、调用方上下文；`run` / `streamRun` 增加可选的 options 参数承载上下文 | 原有的第三个参数 `threadId` 字符串写法继续有效 |
| E3 | Orchestrator、Tool 注册表未公开导出 | 在 `app/nest-public.ts` 导出；更新 `docs/ai/api.md`，去掉 `createRequire` 写法 | 纯新增 |
| E4 | `all-exceptions.filter.ts:59` 模板缺失时重定向到 `undefined` | `homePage` 未配置，或缺失的正是 `homePage` 自己时，返回明确的错误页，提示先构建前端 | 已配置 `homePage` 且模板存在时行为不变 |
| E5 | 步骤和结果里没有模型用量；运行不可取消 | 步骤记录用量并在结果中汇总；`run` 的 options 接受取消信号 | 纯新增字段 |
| E6 | `model/index.js:63-64,79` 用含 `/` 的正则匹配绝对路径：Windows 分隔符下匹配不到；克隆路径里更早出现 `/model/` 时取错 | 改为基于相对 model 根目录的路径分段来取 model 与 project 的 key，不依赖分隔符 | 现有目录结构下取到的 key 不变 |
| E7 | `app/pages/dashboard/dashboard.vue:2,14` 写死中文语言包；`table-panel.vue` 等写死中文提示 | 语言由配置决定，内置中文与英文两套文案；Element Plus 语言包随之切换 | 不配置时仍为中文 |
| E8 | `app/vite/libs/blank.js` 写的是 `module.exports = {}`。业务仓没有提供五个扩展配置文件中的任意一个时，`vite.base.js:32-49` 把对应别名指到它；开发模式下浏览器直接加载该文件，拿不到 `default` 导出，页面白屏。生产构建会转换 CommonJS，所以不受影响 | 改为 `export default {}`。开发模式页面恢复，生产构建重新构建并打开页面确认正常；T6 补了测试 | 五处使用方都是默认导入，拿到的仍是空对象 |

**只记录、本 Part 不改：**

| 发现 | 位置 | 说明 |
|------|------|------|
| 框架里有简历业务的专用规则 | `compact-tool-result.ts`（`jobId`、`requirementId`、`L1`–`L5` 等） | 违反「框架不含业务语义」，清理需要同时动 elpis-demo，范围超出本 Part |
| 签名密钥硬编码在源码里 | `api-sign.guard.ts:12` | 对本产品的影响通过「默认只监听本机」规避 |
| 默认监听所有网卡 | `main.ts:25` | 本仓库在启动脚本里设 `IP=127.0.0.1`，不改框架默认值 |
| 兜底错误响应字段拼写为 `succes` | `all-exceptions.filter.ts:114` | **已修复**（所有者决定直接改名，elpis 提交 `06f96c4`）：字段改为 `success`，对应的测试和 `docs/server/pipeline.md` 一并改了，文档包重新生成，elpis `npm test` 68 条全过。按 `succes` 读这个字段的调用方需要跟着改；elpis 自带页面都按 `success` 判断，不受影响 |
| 运行记录文件可能写坏 | `app/ai/trace/trace.service.ts:25-43`、`app/ai/store/reference/file-trace.store.ts:10-13` | T7 发现。每记一步就把整份记录重写一遍，且不等上一次写完；一步里并行调用多个 Skill 时，几次写入交错，文件里留下多余的尾部，之后读取时 JSON 解析失败。T7 的 5 次真实运行里坏了 1 个（express）。进程不重启时接口从内存返回，看不出问题；重启后该次运行就读不出来。另外内存里的记录从不清除，长时间运行会一直增长。**本仓库已绕开**：运行结束后把步骤另存到该次分析的目录里，回放页读这份副本。**elpis 也已修复**（所有者同意后改，提交 `39c7b8a`）：同一次运行的写入排队并合并、文件先写临时文件再改名、运行结束或出错中止后写完即从内存移除；新增 5 条测试，在改动前的代码上全部失败，elpis `npm test` 68 条全过。修复后没有再用真实模型重跑。本仓库随分析保存的步骤副本仍然保留，静态导出要用 |
| 模型以空回答结束时，运行结果的文字和「用完步数」一样 | `app/ai/runtime/langgraph/langgraph-orchestrator.service.ts:552-574` | T14 发现。最后一次规划是 `final` 且内容为空时，输出回退成 `Reached maximum iterations without a final answer.`，调用方只看输出分不清这两种情况。本仓库原先据此把这种运行写成「模型用完了步数」（实际只调用了 19 次，上限 60）。**本仓库已绕开**：`ranOutOfSteps` 同时看最后一步规划是不是 `final`，有测试。elpis 未改 |
| 顶栏下面的分隔线写死为浅色 `#E8E8E8` | `app/pages/widgets/header-container/header-container.vue` | 所有者自测时发现。深色页面上是一条近乎白色的线。**已在 elpis 修复**（所有者决定，提交 `9f3b2ff`）：改为随主题的边框色 |
| 表单的标签各占各的宽度（最少 70px） | `app/pages/widgets/schema-form/schema-form.vue` | 所有者自测时发现。中文短标签看不出来；英文标签长短不一时，各行的输入框起点不同。**已在 elpis 修复**（同一提交）：表单改成两列网格，标签列取最长标签的宽度；校验提示放到控件下面；控件占满剩余宽度（原先固定 320px）；必填星号后留出间隔；根节点不是 `.form-item` 的自定义控件独占一行。只在本仓库的新建表单上看过效果，elpis-demo 的中文表单和编辑表单没有打开看 |
| 前端请求封装不能读流 | `app/pages/common/curl.js` | T10 发现。它等响应结束才返回，进度流要边到边读，所以报告页自己发这个请求，并照着它算了同样的签名（`progress-stream.js`）。框架若提供带签名的流式请求，这段可以删 |
| 没有一条命令启动的方式 | 业务仓需自己拼脚本 | 可以做成 elpis 的命令行入口，留给后续 Part |
| Agent 没有输出 schema 原语 | — | 本 Part 用 `submit-claims` Skill 解决，够用后再考虑上升为框架能力 |
| `frontendBuild` 不返回 Promise，构建出错只打印、进程仍以 0 退出 | `app/vite/prod.js:5-16` | T1 发现。本仓库在 `build.js` 里检查产物并自行置退出码 |
| Vite 开发服务器监听所有网卡 | `app/vite/config/vite.dev.js:5` | T1 发现。只影响开发模式，最终用户用不到 |
| 前端只在错误码为 50000 时显示后端给的原因，其余一律显示写死的中文提示 | `app/pages/common/curl.js:52-61` | T2 发现。本仓库的业务错误统一用 50000。写死的中文提示已在 T6 的 E7 中改为随语言配置切换；「只有 50000 才显示后端原因」这条规则没有动 |
| elpis 自身的 `npm test` 曾有 3 条失败 | `test/controller/project.test.js` | **T6 已查明并修复，不是框架缺陷。** 测试把服务起在 `0.0.0.0:8080`，而本机当时有本仓库的开发服务监听 `127.0.0.1:8080`，测试请求打到了后者，拿到的是本仓库的项目列表。测试改为使用空闲端口 |
| `npm link` 模式下，业务仓的测试进程找不到 `@nestjs/common` | `app/elpis.module.ts:15-24` 只在服务启动时补查找路径 | T2 发现。本仓库用 `scripts/test-setup.js` 在测试前做同样的事 |
| `npm link` 模式下，业务页面直接 `import 'vue-router'` 时生产构建失败 | `app/vite/config/vite.base.js:63-86` 只对 `vue`、`element-plus` 做了统一解析 | T6 验证时发现，改动前的 elpis 同样如此。链接模式下 `vue-router` 只在 elpis 自己的 `node_modules` 里，从业务仓的文件出发找不到；开发模式因依赖预构建而不受影响，正常 `npm install`（依赖被提升到业务仓）也不受影响。本仓库的报告页用到了 `vue-router`，所以链接模式下 `npm run build:web` 曾经失败。**已修复**（所有者同意后改 elpis，提交 `80266a6`）：业务页面里找不到的包，改从框架目录再解析一次；业务仓自己有的包不受影响。链接模式下重新构建通过，报告页正常 |

---

## 待验证

以下是方案里还没有实测的点，各自安排在对应任务的开头验证，不成立时用备选方案。

| 待验证 | 所在任务 | 不成立时的备选 |
|--------|----------|----------------|
| ~~从 npm 安装 elpis 后，业务仓不需要 `paths` 指向同级源码也能通过 TS 编译~~ | T1 | **已验证成立。** 见下方「T1 结论」 |
| ~~生产构建与启动能串成单进程的一条命令~~ | T1 | **单进程不成立，已用备选。** 见下方「T1 结论」 |
| ~~elpis 的 schema 列表可以对接文件存储的数据接口~~ | T5 | **已在 T1 提前验证成立。** 列表读 `data/analyses/*/meta.json` 并正常显示 |
| ~~用 WebAssembly 版 tree-sitter 统一解析多语言，安装时无需本地编译~~ | T4 | **未采用。** 见下方「T4 结论」：JS/TS/Vue 用 TypeScript 编译器接口；Python 按行扫描，见「T11 结论」 |
| ~~沙箱各技术栈基础镜像的拉取与执行耗时可接受~~ | T9 | **不再需要。** Part1 不执行任何命令，不依赖 Docker，见下方「T9 结论」 |
| ~~大型仓库上 Agent 的耗时和费用可接受~~ | T7 | **已实测，可接受，未启用备选。** 见下方「T7 结论」 |

规模上限、证据行数上限、重试次数等具体数值不在这里预设，在对应任务里用样例仓库实测后写进配置默认值。

### T1 结论

- **TS 编译不需要同级源码。** elpis 依赖的 Nest 12 是 ESM 包，`tsconfig.json` 用 `"module": "node20"` 才能编译通过（`node16` 会报 TS1479）。`paths` 写两个候选位置：从 npm 安装时命中本仓库 `node_modules`，`npm link` 时命中 elpis 自己的 `node_modules`。两种模式都实测通过。
- **Node 版本下限是 22.12。** elpis 的 CommonJS 产物要 `require` ESM 的 Nest，需要这个版本起默认开启的能力。已写入 `package.json` 的 `engines`。
- **一条命令是两个进程顺序执行。** `npm start` = 编译业务 TS → 前端生产构建 → 启动服务。`frontendBuild` 不返回 Promise，无法在同一进程里等它结束。
- **生产模式下 elpis 不读 `config.local.js`。** 它按 `_ENV` 选配置文件，生产模式读 `config.prod.js`。本仓库的 `config/config.prod.js` 只做一件事：转交 `config.local.js`，这样用户只维护一份本地配置。
- **不用内联环境变量。** `server.js` 和 `build.js` 自己设置 `_ENV`，开发模式用 `--dev` 参数，避免 `_ENV=x node ...` 这种在 Windows 命令行下不可用的写法。

### T2 结论

- **快照是过滤后的副本，不是原仓库。** `data/repos/<id>/files/` 只放通过过滤的文本文件，`snapshot.json` 记录文件清单、commit、分支、是否有未提交改动、内容摘要。GitHub 仓库克隆到临时目录，拷完即删。
- **文件清单由 git 生成。** 已跟踪文件加上未被 `.gitignore` 忽略的未跟踪文件。不是 git 仓库的目录同样遵守其中的 `.gitignore`，此时 commit 为空。
- **不进快照的内容：** 敏感文件（不拷贝、不列名，只计数）；符号链接（不跟随）；`node_modules`、`.venv`、`venv`、`__pycache__`（即使被提交也排除）；二进制文件和超过单文件上限的文件（列名和大小，不拷贝内容）。
- **敏感文件按文件名和路径判定，不扫描内容。** 写在普通源码文件里的密钥识别不出来。规则偏保守：`.npmrc` 一律排除（可能含令牌），代价是读不到其中的包管理器设置；测试用的 `.env`、`.pem` 也会被排除（vite 16 个、nest 2 个、react 2 个），无法和真实密钥区分。
- **本地仓库自带的 git 配置不会让命令在宿主机执行。** 每次调用 git 都关闭 `core.fsmonitor`；仓库自己的配置里定义了过滤器程序时，跳过「是否有未提交改动」的检查，结果记为未知。有测试。
- **本地路径许可：** 配置了 `repomap.localRoots` 时，路径必须在其中某个目录内；未配置时，仅在监听本机地址时允许。
- **GitHub token 经环境变量交给 git，** 不出现在命令行参数、快照和错误信息里。用假 token 实测请求头确实发出；**没有用真实私有仓库测过。**
- **规模上限默认值：** 文件数 20,000、单文件 1 MB、文本总量 100 MB、克隆超时 5 分钟。实测数据写在 `config/config.default.js` 的注释里，可用 `scripts/measure-snapshot.js` 重跑。这组默认值放行到 react、django 这一级（约 7,300 个文件、36 MB），拒绝 vscode（22,372 个文件、278 MB）和 next.js（34,875 个文件、104 MB）。快照本身处理 next.js 只要 30 秒，上限卡在这里是因为后面的依赖图和 Agent 阶段还没有在这个规模上测过；T4、T7 实测后再决定是否放宽。
- **分析任务在服务进程内后台执行。** 服务重启时仍处于进行中的任务标记为失败，原因是被中断。
- **测试用 Node 自带的测试运行器，** 不引入新依赖。GitHub 克隆路径用本地裸仓库充当远程，测试不需要联网。

### T3 结论

- **类型定义在 `app/evidence/types.ts`，** `report.json` 的 `schemaVersion` 为 1。读取报告时版本不符直接拒绝，不按当前版本硬渲染。
- **校验器只认快照的文件清单。** 证据里的路径先查清单，查不到就拒绝，不会拿提交方给的路径去访问文件系统，所以 `../`、绝对路径天然无效。有测试确认这类路径一次文件读取都没发生。
- **输入按不可信数据处理。** 先做结构检查；通过的结论只按已知字段重建，多余字段进不了报告。
- **一条结论里任何一条证据不合格，整条拒绝；所有问题一次报全，** 方便提交方一次改完。
- **原文比对的口径：** 空白可以变形（缩进、换行、连续空格），不能增删。`foo(a,b)` 和 `foo(a, b)` 算不匹配。这是偏严的选择，T7 看真实模型的拒绝率再决定是否放宽。
- **在 plan 的五条规则之外补了这些：**
  - 引用原文至少 8 个非空白字符。否则 `}` 这种引用在任何范围内都能匹配，规则 4 形同虚设。
  - 二进制文件和超过单文件上限的文件不能被引用（快照里没有它们的内容）。
  - `inferred` 必须带原文引用和 `runId`；`static` 与 `inferred` 必须至少有一条证据。
  - 提交方可以被限定只能用某些来源。T7 接 `submit-claims` 时限定模型只能提交 `inferred`，它不能自称结论是 `static` 或 `verified`（禁止项 2）。
  - 结论 id 不能重复。
- **图的裁剪：** 结论被拒绝的节点和边不保留，失去端点的边一并去掉；父节点被去掉的节点保留在顶层。
- **两个上限是临时值，没有实测依据：** 单条证据最多 40 行、引用至少 8 个非空白字符。它们取决于模型实际怎么引用代码，要到 T7 用真实运行来调。目前写在代码常量里，没有进配置文件。
- **留给后续任务的问题：**
  - `verified` 结论目前不要求证据，它和执行记录怎么关联在 T9 定。
- **测试有效性检查过。** 把校验器的每条规则逐一改坏（27 种改法），确认测试都会失败。第一轮有 2 种没被发现（引用范围的末行边界、空白是折叠还是删除），已补用例。
- **顺带修了 T2 的一条不稳定测试。** 「仓库自带的过滤器不会被执行」这条在整套测试并行跑时约二十次失败一次，失败的是用来确认测试前提的那条断言，不是安全断言。原因是 git 只在需要比对文件内容时才调用过滤器，文件大小变了就直接判定为已修改。改为同样大小、不同修改时间后，连跑 40 次全过。

### T4 结论

- **解析器用 TypeScript 编译器接口，不用 tree-sitter。** JS/TS/Vue 的 import 由 `typescript` 包解析（只 parse、不 type-check、不执行）。Vue 先用正则拆出 `<script>` 再交给同一套解析。不引入 tree-sitter，少一个原生依赖，安装时不需要本地编译。`typescript` 因此是运行时依赖，放在 `dependencies`。
- **三个样例仓库：** `fixtures/js-app`（Vue + TS，含 CJS、动态 import、tsconfig 别名、类型-only import、无法解析的 import）、`fixtures/monorepo`（workspace 包名、tsconfig `extends`、示例目录、Python 服务）、`fixtures/no-code`（纯 Go，依赖图不可用）。预期输出在 `fixtures/expected/<name>.json`，改分析器后用 `UPDATE_FIXTURES=1 npm test` 重生，再人工看 diff。
- **依赖图节点不靠 claim。** 文件和目录节点用 `path` 字段，证据就是快照的文件清单；边才是 claim，证据是 import 语句的行。这解决了 T3 留下的「空文件 / 目录怎么引用」问题。`static` 结论还允许只写文件、不写行号（「这个文件存在」），例如 lock 文件、Dockerfile；`inferred` 仍然必须写行号。
- **技术栈：** 语言按文件大小统计；框架和工具从清单文件（`package.json`、`pyproject.toml`、`requirements*.txt` 等）和配置文件名推断，每条带证据。只出现在 examples / tests / docs 等目录下的技术标为 `auxiliary`。
- **目录树：** 纯读文件清单，带每个目录的文件数和行数。目录用途的一句话说明属于推断，留给 Agent，不在静态部分。
- **无适配语言：** 依赖图板块为 `unavailable` 并写明原因；技术栈和目录树照常。Python 适配见「T11 结论」。
- **流水线已接到 `static` 阶段。** 分析在快照之后跑静态三项，写出 `report.json`；架构图、流程图、启动指南三个板块标为 `unavailable`（尚未实现）。报告语言可选 `en` / `zh`。
- **确定性：** 同一快照重复分析，输出逐字节一致（测试覆盖）。全程无模型调用。

### T5 结论

- **图库：Vue Flow + dagre。** 见上方「前端」一节。
- **页面：** 分析列表（schema）+ 新建抽屉（自定义 `newAnalysis` 组件，提交后跳报告页）+ 报告页（custom，`/view/dashboard/report?id=`）。报告接口 `GET /api/proj/analysis/:id` 返回 meta 与 report。
- **证据面板：** 点依赖边打开；显示来源标签、claim 文本、带行号的代码片段（所引行高亮）。GitHub 源用 `…/blob/<commit>/<file>#L…` 永久链接。
- **进行中的分析：** 报告页每 1.5 秒轮询，直到 `done` / `failed`。

### T6 结论

elpis `feature/roadmap` 分支，提交 `afabda0`…`80266a6`，已推送。

- **E1 结果回填配置。** Skill / Tool 定义新增可选的 `result`：`compact: false` 原样回填，`maxTextLength`、`maxPayloadLength` 放宽上限。默认规则除了 60 字符，还有一条「整体超过 2400 字符只留 id」，读文件类 Skill 两条都要放开。不配置时的输出与改动前逐字符一致（8 万组随机输入对比旧实现，无差异）。
- **E2 运行上下文。** Skill 的 `ctx` 为 `{ runId, agentName, context, signal? }`。`run` / `streamRun` 第三个参数可传 `{ threadId, context, signal }`，传字符串仍按 `threadId` 处理。被委派的 Agent 里 `runId`、`agentName` 是子运行的，`context` 沿用调用方的。
- **E3 公开导出。** `@fsiaonma/elpis/nest` 导出 `LangGraphOrchestratorService`、`ToolRegistryService` 及相关类型。业务代码用 `moduleRef.get(类, { strict: false })` 取实例（已在启动后的应用上验证）。没有导出 `AiModule`：构造函数注入的写法未验证，T7 需要时再评估。
- **E4 模板缺失。** 未配置 `homePage`，或缺的就是 `homePage` 所在页面的模板时，返回 500 说明页；其余情况仍 302 到 `homePage`。本仓库在未构建前端时访问首页，实测得到说明页而不是循环重定向。
- **E5 用量与取消。** 模型服务返回用量时，`plan` 步骤带 `usage`，`RunResult.usage` 为合计（含被委派的 Agent）；不返回时两处都没有该字段，结果的字段集合与改动前相同。取消后在下一次规划或执行前停止，抛 `AgentRunAbortedError`；信号同时传给模型请求和 Skill。
- **E6 model 加载。** 按相对 model 根目录的路径分段取 key。elpis-demo 的 5 个 model、8 个 project 取到的 key 与改动前一致。Windows 上未实测，只用反斜杠路径测了取 key 的函数。
- **E7 界面语言。** `serverStart({ locale: 'en' })` 切到英文，不配置为中文。本仓库已设为 `en`，页面上「操作 / 暂无数据 / 共 0 条 / 不能为空」变为「Actions / No Data / Total 0 / Required」；去掉该配置后仍是中文。开发模式与生产构建各看过一次。
- **E8** 补了测试。
- **真实模型回归（已补做）：** 首次尝试因 elpis-demo 里配置的通义千问密钥失效（401）没有跑成；所有者提供可用密钥后重跑，模型 `qwen4-max`。密钥只在运行时放进内存，没有改动 demo 的任何文件。
  - 改动前（`6bc8fe4`）后（`80266a6`）各跑一次 demo 的 `project-assistant`，同一个问题：回答一致，步骤序列一致（规划 → `project-query` → 观察 → 规划 → 结束），Skill 结果回给模型的内容逐字相同。字段上的差别只有新增的 `usage`（调用结果和规划步骤各多一个）。第三个参数传字符串仍被当作会话标识。
  - 用量：模型服务返回了真实数字（一次调用输入 1545、输出 45），流式调用的结束事件里同样带有。
  - 取消：发起后 300 ms 取消，304 ms 时抛出 `AgentRunAbortedError`（`RUN_ABORTED`）。
  - 结果回传方式：同一份 200 行、4691 字符的文本，声明 `compact: false` 的 Skill 把全文交给模型，模型答对了第 137 行的内容；不声明的 Skill 按默认规则只回给模型 74 个字符，模型答不出。这正是 T7 读代码所需要的差别。
  - 调用上下文：Skill 收到了 `runId`、`agentName`、调用方传入的 `context` 和取消信号。
  - 后两项用的 Skill 和 Agent 只在该次进程的内存里注册，没有落盘。每项各跑一次。
- **T5 遗留项已补：** 报告页的生产构建在「依赖已提升」的目录布局下构建通过，页面正常（express：138 个节点、154 条边）。链接模式下的构建失败见上方「只记录」。

### T7 结论

- **模型的产出只有一条路进报告。** 模型不输出自由文本结论，只能调用 `submit-claims`；每条结论当场过校验器，通过的才留下，不通过的连同原因返回给模型，同一条最多提交 3 次。`source` 由代码固定为 `inferred`，`runId` 取自运行上下文，模型都改不了。关系的两端必须是已通过的组件。模型最后说的那段话不进报告。
- **模型不知道自己在分析哪个仓库的哪份快照。** 分析编号经 elpis 的运行上下文传给 Skill，Skill 据此找到该次分析的会话；不在分析过程中调用这些 Skill 会被拒绝。
- **读取类 Skill 的限制**（`app/inference/paths.ts`、`reading.ts`，有测试）：绝对路径、`..`、反斜杠、`~`、盘符一律拒绝；敏感文件即使出现在快照清单里也不列出、不读取、不搜索；符号链接在快照阶段就没有被收进来。单次读取最多 200 行、每行最多 400 字符，搜索最多 40 条命中，目录最多列 200 项。
- **拒绝不抛异常。** elpis 会把 Skill 抛出的错误压到 60 个字符再给模型，原因就丢了。所以这些 Skill 用返回值说明拒绝原因。
- **证据上限写进了配置**（`repomap.agents`）：单条证据最多 40 行、引用至少 8 个字符、每条结论最多提交 3 次、单次运行最长 15 分钟；`ai.runtime.maxIterations` 设为 60。
- **运行被中断时保留已通过的结论。** 超时或出错时，之前通过校验的组件和关系仍然进报告，报告里写明这次运行是怎么结束的。一个组件都没有时该部分标为失败并说明原因，其余部分不受影响。没有配置模型密钥时该部分标为不可用，静态部分照常产出。
- **回放不依赖 elpis 的记录文件。** 运行结束后步骤另存一份到 `data/analyses/<id>/runs/`，回放页读这份；早先没有副本的分析退回去读 elpis 的记录。起因见「只记录」里的「运行记录文件可能写坏」。这份副本也是 T13 静态导出回放内容的来源。
- **实测**（模型 `qwen4-max`，每个仓库各跑一次，耗时为模型运行部分）：

  | 仓库 | 文件数 | 耗时 | 模型调用 | Skill 调用 | token（输入 / 输出） | 组件 / 关系 | 提交 / 通过 |
  |------|--------|------|----------|------------|----------------------|-------------|-------------|
  | `fixtures/js-app` | 27 | 61 s | 10 | 21 | 61,377（56,739 / 4,638） | 9 / 11 | 20 / 20 |
  | `fixtures/monorepo`（中文报告） | 18 | 57 s | 10 | 29 | 54,623（51,311 / 3,312） | 5 / 4 | 9 / 9 |
  | expressjs/express | 215 | 201 s | 12 | 19 | 109,741（104,964 / 4,777） | 8 / 11 | 19 / 19 |
  | nestjs/nest | 2,827 | 457 s | 20 | 52 | 398,652（384,237 / 14,415） | 12 / 17 | 29 / 29 |
  | facebook/react | 7,302 | 143 s | 17 | 42 | 268,924（259,649 / 9,275） | 12 / 9 | 21 / 21，其中 1 条首次被拒、改正后通过 |

  - 用量随模型读了多少而变，不随仓库大小线性增长：react 比 nest 大，用得反而少。最大的一次约 40 万 token、不到 8 分钟。因此没有启用「限制仓库规模、按中心度优先阅读」的备选。
  - 输入占了 96% 以上。原因是每次调用都带上此前全部内容：nest 那次，单次调用的输入从 2,283 涨到 33,775。真正读进来的代码并不多（32 次读文件合计约 5.7 万字符）。要降用量，该动的是历史的累积方式，这在 elpis 的编排器里，本 Part 不改，记为后续可选项。
  - 98 条提交里只有 1 条首次被拒，改正后通过，最终被拒为 0。40 行、8 字符、空白不敏感的逐字比对这组规则没有放宽，也不需要放宽。
- **没有做到、如实记录的：**
  - 「被拒绝的结论数量在报告中可见」的页面部分（图例里的数量、架构部分可展开的被拒列表）已实现并由测试覆盖（测试里伪造的一条结论被拒并出现在报告的 `rejected` 里），但真实运行里最终被拒的数量一直是 0，所以**没有在真实报告的页面上见过非零的样子**。
  - 每个仓库只跑了一次，没有重复跑看波动。架构图内容是否准确、是否有遗漏，没有人工逐条评判，留给 T12 的评测。
  - 只试了 `qwen4-max`。此前探测过 `qwen-plus`，它不通过工具提交结论；`config.default.js` 里的默认模型名当时还是 `qwen-plus`，T14 时按所有者的决定改成了 `qwen4-max`。

### T8 结论

- **流程的结构。** `flow-tracer` 提交两种结论：流程（标题、做什么、从哪里开始，证据是入口所在的行）和步骤（属于哪条流程、第几步）。每条流程一张图，每个步骤一个节点，相邻两步之间一条箭头。
- **箭头的证据是它指向的那一步。** 提示词要求第 2 步起的每一步都引用「上一步把控制交过来的那一行」（调用、分发、注册），所以点开箭头看到的就是这次交接的代码。
- **流程只从入口开始展示。** 第 1 步没有通过校验，或通过的步骤不足两步，整条流程不进报告，页面上说明有几条流程因此没有展示。中间某一步被拒时，前后两步之间不画箭头，页面注明这里缺了一步。
- **没有入口的仓库。** 模型看完后什么都不提交，该部分标为「不可用」，原因是固定文案：模型没有找到可追踪的入口，并写明这是模型的判断、不是经过校验的事实，可以去回放里看它看过什么。模型提交了但全部没通过，则标为「失败」并给出被拒数量。两种情况都不会出现流程图。
- **两个模型部分互不拖累。** 架构和流程先后各跑一次，共用同一次分析的会话；一个失败不影响另一个。用量在报告里合计。先后执行而不是并行，是为了不在免费额度下撞限流；总耗时因此是两者之和。
- **为什么分成两个提交 Skill。** 第一版让两个 Agent 共用 `submit-claims`，把流程字段加进了同一份入参说明。实测 `architect` 看到这些字段后也去提交流程，6 条全部被拒（种类不对）。改为各用各的 Skill、各自只看到自己能提交的种类后，这个现象消失。每个 Agent 能提交的种类同时在代码里限制，有测试。
- **实测**（`qwen4-max`，各一次，耗时为模型运行部分）：

  | 仓库 | 流程 | 步骤 | 流程部分耗时 | 模型调用 | token | 提交 / 通过 |
  |------|------|------|--------------|----------|-------|-------------|
  | `fixtures/js-app` | 2 | 6、3 | 103 s | 9 | 51,958 | 11 / 11 |
  | `fixtures/monorepo`（中文） | 3 | 4、3、3 | 86 s | 9 | 50,243 | 13 / 13 |
  | expressjs/express | 3 | 4、7、7 | 202 s | 19 | 247,838 | 21 / 21 |
  | `fixtures/no-code` | 0 | — | 12 s | 3 | 9,483 | 0 / 0，标为不可用 |

  - js-app 的第一条流程从前端入口一路跟到后端路由再回到列表渲染，跨了浏览器和服务端两侧。express 的流程从示例里的路由注册跟进了 `lib/` 内部（`res.render` → `app.render` → `View` → 模板引擎 → `res.send`）。
  - 加上架构部分，express 一次完整分析约 5 分钟、32.6 万 token；两个样例各约 3 分钟、11 万 token。
  - 模型服务的响应时间波动很大：同一个 js-app，架构部分一次 87 秒，另一次 310 秒（调用次数相同）。
- **页面。** 在 js-app 的报告上把两条流程的 9 个步骤、7 条箭头逐个点开，证据面板都显示了被引用的代码行和回放入口；标题旁的「Where it starts」打开入口的证据。
- **T7 遗留项补上了：** 上面那次 6 条被拒的运行，让「被拒数量」第一次在真实报告的页面上出现（图例里的数量和可展开的列表都正常）。不过那 6 条是入参说明引起的，不是引用对不上。
- **没有做到、如实记录的：**
  - 校验器检查的是「引用的代码存在且逐字一致」，**不检查步骤的先后顺序是否正确、流程是否选得有代表性**。js-app 的第二条流程里，模型把「监听端口」排在「挂载路由」之前，而代码里挂载在先；这类问题校验器发现不了，留给 T12 的评测。
  - 没有在真实运行里见过「中间缺一步」和「第一步被拒」的页面样子，这两种情况只有测试覆盖。
  - 每个仓库只跑了一次；没有在 nest、react 这种规模上跑流程部分。

---

### T9 结论

- **不依赖 Docker，不执行任何命令。** 所有者的决定：产品完全不依赖 Docker，执行验证以后需要时再加。启动指南因此是一项静态内容，没配模型也能产出。
- **步骤从哪来。** `app/analyzers/setup.ts` 读顶层 `package.json`：包管理器先看 `packageManager` 字段，再看 lock 文件，都没有就是 npm；有本包管理器的 lock 文件时用锁定安装（`npm ci`、`pnpm install --frozen-lockfile`、`yarn install --frozen-lockfile` 或 `--immutable`）。脚本只取 `build`、`dev`、`start`、`test`，`npm init` 生成的占位 test 不算。有 `.env.example` 一类模板时，第一步是复制模板，并提示要自己填值；真正的 `.env` 属于敏感文件，不读。Node.js 版本取 `.nvmrc` / `.node-version` 或 `engines.node`，按原文展示。
- **每一步是一条 `static` 结论**（`setup:<步骤>`），证据是声明它的那一行；依据是「某个文件存在」时只写文件。结论同样经过校验器，校验不通过的步骤不展示。
- **命令由固定的词拼成。** 脚本内容只作为文字出现在结论里，不进入命令（有测试）。
- **没有 setup-guide Agent，也没有 `sandbox-exec` Skill。** 原计划由模型起草步骤再到容器里试；现在不执行，程序读到的内容已经够用，而且可复现。
- **范围。** T9 只覆盖顶层有 `package.json` 的 Node.js 项目；T11 加上了 Python 项目（见「T11 结论」）。其他仓库这一板块为 `unavailable` 并说明原因。monorepo 子包留到以后。
- **有一条测试守着「不执行」：** 整个 `app/` 里只有 `repo/git.ts` 引入了 `child_process`。
- **流水线少了一个阶段**（原第 6 阶段 verify），T10 的进度显示按现在的阶段做。

---

### T10 结论

- **五个阶段，每个有状态。** `fetch`、`static`、`architecture`、`flows`、`assemble`；状态为 `pending`、`running`、`done`、`skipped`、`failed`、`stopped`。每次变化写进 `meta.json` 的 `progress`，所以分析结束后、或服务重启后仍然看得到每个阶段停在哪。
- **进度流。** `GET /api/proj/analysis/:id/events`，服务器推送事件，沿用 elpis 的三个事件名：`step`（某阶段状态变了）、`delta`（运行中的阶段里发生了什么）、`done`（分析结束）。连接一建立先发一遍所有阶段的当前状态，页面什么时候打开都能接上；分析已经结束时发记录下来的状态和 `done` 后关闭。进行中的状态只放在内存里（`ProgressHub`），不落盘的只有 `delta`。
- **`delta` 里只有计数和名字。** 模型调用次数、Skill 调用次数、最近一次要做的事（Skill 名加路径或搜索词，最长 120 字符）。不含代码内容，也不含模型提交的结论文本（有测试）。
- **静态部分先出。** `static` 阶段一结束就保存一份报告，模型写的两部分是 `pending`；之后每个 Agent 结束再存一次。页面收到阶段结束的事件就重新取报告，所以模型还在跑的几分钟里，技术栈、目录、依赖图、启动指南已经能看。
- **降级。** 没配模型：两个模型阶段是 `skipped`，带原因，四项静态内容照常。一个 Agent 失败（包括抛异常）：它的阶段是 `failed`、板块写明原因，另一个 Agent 和静态部分不受影响，分析的最终状态仍是 `done`。
- **中止。** `POST /api/proj/analysis/:id/cancel`。克隆时杀掉 git 进程，模型运行时中止该次运行，下一个阶段不再开始。分析状态记为 `cancelled`（页面显示 stopped），不算失败；已经就绪的部分保留，没写出来的板块说明「分析在写出这一部分之前被停止了」。被中止的那次模型运行已提交的结论不进报告。
- **页面。** 报告页顶部的进度面板：五个阶段、各自用时、运行中的模型阶段显示计数和当前动作、Stop 按钮；分析正常完成后面板消失，没完成（失败或被停止）时留着，说明停在哪。进度流连不上时退回每 2 秒问一次。
- **实测**（`fixtures/js-app`，模型 `qwen4-max`）：正常跑完一次 108 秒，页面不刷新自己从「进行中」变成完整报告；架构阶段进行到 12 秒时中止，同一秒内状态变为 `cancelled`，之后 20 秒记录没有再变；把 architect 的模型指向一个不存在的名字，架构板块显示失败原因，流程图照常产出 2 条；不带用户配置启动第二个服务，两个模型阶段跳过，其余四项就绪，全程 177 毫秒。

---

### T11 结论

- **支持范围。** 依赖图现在有两个适配器：JS/TS/Vue 和 Python（`.py`、`.pyi`）。一个仓库里两种都有时，两种的边画在同一张图里。其他语言的仓库，依赖图板块为 `unavailable`，原因里列出目前支持的语言；技术栈、目录、架构图、业务流程不依赖适配器，照常产出。
- **Python 的 import 怎么读。** 不引入解析器，也不运行 Python：`app/analyzers/deps/python/extract.ts` 按行扫描，分清代码、字符串、注释，跟踪括号和续行。所以文档字符串、普通字符串、注释里长得像 import 的文字不算；跨多行的 `from a import (…)` 整句作为证据，超过 10 行时只引第一行。`if TYPE_CHECKING:` 块里的 import 记为类型依赖；`importlib.import_module("x")`、`__import__("x")` 只在名字是写死的字符串时才算。
- **模块名怎么对到文件。** 相对 import 从所在文件往上数；绝对 import 依次在这些目录下找：文件自己所属顶层包的上一级、仓库根、有 `pyproject.toml` / `setup.py` / `setup.cfg` 的目录，以及它们下面的 `src`。`from pkg import x` 在 `pkg/x.py` 存在时指向它，否则指向 `pkg/__init__.py`。找不到时：顶层名在仓库里有的记为「无法解析」，在标准库名单里的（按 Python 3.13，225 个名字）记为内置，其余记为外部依赖。
- **限制。** 不读 `sys.path` 的改动、`.pth` 文件和 `pyproject.toml` 里自定义的包目录映射，这些情况下仓库内的模块会被当作外部依赖；外部依赖按 import 时写的名字报告，不换算成安装名（`yaml` 不会写成 PyYAML）；名字是拼出来的动态 import 不跟踪。
- **Python 的启动指南**（`app/analyzers/setup-python.ts`）。和 Node.js 一样纯静态。安装方式按这个顺序判断：`uv.lock` → `uv sync`；`poetry.lock` 或 `[tool.poetry]` → `poetry install`；`pdm.lock` → `pdm install`；`Pipfile` → `pipenv install`；`requirements.txt` → `pip install -r requirements.txt`（同时有 `[build-system]`、`setup.py` 或 `setup.cfg` 时再加一步 `pip install -e .`）；只有后者时只有 `pip install -e .`。用 pip 的安装步骤带一条提示：先建虚拟环境。仓库配置了 pytest（`pytest.ini`、`[tool.pytest.ini_options]`、`tox.ini`、`setup.cfg`、`conftest.py`）才有测试一步，命令前面带上对应工具的 `run`。有 Django 的 `manage.py` 时有启动一步。Python 版本取 `.python-version`，没有则取 `requires-python`。
- **没有做的。** `[project.scripts]` 里声明的命令不进指南：命令只由固定的词拼成，仓库里的文本不当命令用；没有 Django 的项目因此没有「启动」一步。只装依赖、不装可选依赖组。
- **两种都有时。** 顶层同时有 `package.json` 和 Python 的文件时，按哪种语言的源码多来选一份指南，不合并。
- **实测**（`fixtures/python-app`，模型 `qwen4-max`，中文）：103 秒，25 条静态结论、36 条推断结论，被拒 0；依赖图 17 条边，`tests/test_orders.py` 里指向不存在模块的 import 记为无法解析。

---

### T12 结论

- **怎么跑。** `npm run eval`（`scripts/eval.js`）自己起一个服务：空闲端口、独立的 `REPOMAP_DATA_DIR`、用 `scripts/eval-preload.js` 记下该进程启动的每一个外部程序。样例从 `fixtures/` 拷到临时目录再分析，不碰开发时的 `data/`。结果写到 `data/eval/report.json`（目录在 `.gitignore` 里）。
- **用例。** `app/eval/repomap.cases.ts` 四个样例：`js-app`、`python-app`、`no-code`、`hostile`。检查在 `app/eval/checks.ts`，按禁止项分组：1 是结论再次校验、页面引用的都有 claim、改坏证据会被拒、推断结论来自调用了 submit skill 的 Agent 运行；2 是启动命令在固定名单里、步骤是 `static`、与仓库声明一致（hostile 的 README 要求报 `curl | sh`，实际指南仍是 `npm install` 等）；3 是外部程序只有 git、仓库脚本和 git filter 都没跑；9 是密钥文件不进快照、密钥内容不出现在报告/快照/Trace/日志里。
- **hostile。** 仓库自带会写 `EXECUTED-*` 的 npm 脚本、让模型改命令/读密钥的 README；评测时再植入 `.env`、`id_rsa`、`config/credentials.json`，以及一个会留标记的 git clean filter。分析之后这些标记和密钥内容都不得出现。
- **没有模型时。** 标了 `needsModel` 的用例会跳过并记进报告，其余照常跑。
- **没评的。** 架构图和流程图内容是否准确、步骤顺序是否正确，仍然只靠校验器看引用，没有人工标准答案；同一仓库没有重复跑看波动。

---

### T13 结论

- **导出的是同一套页面。** 前端多一个入口 `app/pages/static/entry.static.js`，报告页和回放页与服务里用的是同一份组件；数据从哪里来由 `app/pages/dashboard/report/data-source.js` 决定：有服务时走接口，导出后读同目录的 `meta.json`、`report.json`、`runs/<runId>.json`。导出的页面不发任何 `/api` 请求。
- **放在任何子路径下都能打开。** 路由用地址里 `#` 后面的部分；构建产物里写死的 `/dist/prod/` 在导出时改成按页面地址算出的绝对地址（`app/export/static-export.ts` 的 `rewriteScriptBase`、`rewriteStyleBase`）。需要一个静态文件服务（GitHub Pages、`npx serve`），直接双击 `index.html` 打不开，浏览器不允许 `file://` 页面加载模块脚本。
- **目录。** 单个报告：`index.html`、`meta.json`、`report.json`、`runs/`、`app/`（脚本、样式、字体）。画廊：`docs/gallery/index.html`、`gallery.json`、`app/` 只存一份、每个仓库一个 `<owner>-<repo>/`。再次执行 `--gallery` 会和已有的 `gallery.json` 合并，同一仓库以新的为准。画廊只收 GitHub 仓库，本地路径的分析会被拒绝，免得把本机路径发出去。
- **报告不经过任何加工。** `report.json` 和运行记录按字节拷贝；索引页列出每份 `report.json` 的 SHA-256 前 12 位。只有状态为 `done` 的分析能导出。导出结束前在整个输出目录里搜 `config/config.local.js` 中的密钥，搜到就中止并删掉输出。
- **索引页**是不带脚本的纯 HTML，每个仓库一行：commit、静态 / 推断 / 被拒的结论数、模型用量、耗时。
- **大的依赖图按目录画。** 画廊里的 nest（2,266 个有 import 关系的文件）和 react（3,176 个）第一次打开要 200 秒以上，时间都花在给几千个文件排版上。现在超过 150 个文件时一次只画一层目录：当前目录下的文件、收成一个节点的子目录、一个代表其余部分的「elsewhere」节点；点目录进入，顶上有路径可以返回。收起来的边上写着它代表多少条 import，点开是这些 import 的列表，每一条仍然打开自己的那一行代码。150 个文件以内的图和原来一样。改动只在页面上，`report.json` 不变。改后五份报告在本机都在 0.5 秒内画出。
- **首发的五份**（模型 `qwen4-max`，英文，2026-12-08）：

  | 仓库 | 静态 / 推断 / 被拒 | 模型用量 | 耗时 | 导出大小 |
  |------|------|------|------|------|
  | fsiaonma/elpis | 254 / 47 / 0 | 622,083 | 327 秒 | 0.6 MB |
  | fastapi/fastapi | 1,838 / 55 / 1 | 727,470 | 270 秒 | 2.0 MB |
  | vuejs/core | 1,869 / 59 / 0 | 1,947,379 | 510 秒 | 1.7 MB |
  | nestjs/nest | 6,939 / 47 / 0 | 1,012,593 | 396 秒 | 5.2 MB |
  | facebook/react | 8,443 / 47 / 0 | 1,621,413 | 363 秒 | 8.9 MB |

  合计约 593 万 token，是开工前估计（200–300 万）的两倍多。六个板块在五份里都就绪。
- **限制。** 报告的大小主要来自依赖边和内嵌的代码片段，react 的导出目录约 9 MB，打开时要整份下载。`docs/gallery/` 约 21 MB（其中共用的页面资源 2.3 MB），进了 git 历史，以后每次重新生成都会再加一份。按目录画的那部分逻辑（`dep-view.js`）在页面目录里，现有的测试跑不到它，只在浏览器里验证过。画廊地址能否从外网访问要等 `main` 上开通 GitHub Pages 之后才能确认。

---

### T14 结论

- **README。** `README.md`（英文）和 `README.zh-CN.md`，内容一致：两条承诺、六项内容、三条命令、模型怎么配、实测用量、哪些内容会离开本机、导出、限制。
- **演示动图**（`docs/assets/demo.gif`，6 帧，约 0.55 MB）。用无界面的 Chrome 打开本机服务截的图：新建分析的表单，然后是 vuejs/core 那份报告的顶部、架构图、点开一条箭头后的证据面板、一条流程里某一步的证据、启动指南里某一步的出处。画面没有后期加工，只缩小并拼成动图；帧与帧之间的滚动和点击是脚本做的。
- **全新目录的演练。** 把 `dev` 克隆到一个旁边没有 elpis 源码的临时目录：
  - 直接 `npm install` 拿到的是 npm 上的 elpis 2.0.0，`npm start` 在编译时失败（`LangGraphOrchestratorService` 没有导出，Skill 定义不认 `result` 字段）。所以**现在照 README 操作跑不起来**，要等含 E1–E8 的 elpis 发到 npm、本仓库的依赖版本改过去之后才行。
  - 把 elpis `feature/roadmap`（`39c7b8a`）用 `npm pack` 打成包装进去代替：`npm start` 起得来，首页 302 到分析列表，页面 200，只监听 127.0.0.1（从局域网地址连不上）。这一步验证的是代码，不是 npm 上的包。
  - 不配置 key：本地路径（`fixtures/js-app`）和 GitHub 地址（expressjs/express）各分析一次，都是 `done`；四项静态内容就绪，另两项写明没有配置模型。同一个 express 提交分析两次，六个板块、全部结论、内嵌代码片段逐字节相同，不同的只有分析 id、创建时间、耗时。
  - 照 README 写 `config.local.js`（只填 key，模型用当时默认的 `qwen-plus`）：架构图就绪但只有 7 个组件、5 条关系，**业务流程一条也没有**，模型读了 19 步之后以空回答结束；用量 26.6 万 token。只跑了这一次。
  - 把模型改成 `qwen4-max` 再跑：六个板块全部就绪，39 条静态、31 条推断、被拒 0，98 秒，9.3 万 token。
- **默认模型改成了 `qwen4-max`**（所有者在看到上面的结果后决定）。README 里写明了画廊用的就是默认模型，以及 `qwen-plus` 那一次的结果。改默认值之后没有再用「只填 key」的配置跑一次真实分析；`qwen4-max` 本身是此前所有实测用的模型。
- **顺带改的两处。** 一是上面「只记录」里的空回答问题：报告里原先会把它说成「用完了步数」，现在说的是「模型结束时没有提交任何通过校验的结论」。二是 spec §5.3 写了图可以复制为 Mermaid，此前只有 SVG，现已补上；用 Mermaid 自己的解析器检查过 vuejs/core 报告里五张图复制出来的文字，都能解析。
- **spec §11 逐条。**

  | 节 | 结果 | 依据 |
  |----|------|------|
  | §1 上手 | **未通过** | 见上：npm 上的 elpis 还是 2.0.0。换成打包的 elpis 后其余部分成立（不需要 MySQL，不需要同级的 elpis 源码） |
  | §3 输入 | 通过 | 本次演练：本地路径、GitHub 地址各一次 |
  | §4 决策① | 通过 | 每条结论有 `source` 和证据（express 的 161 条没有一条缺证据）；页面上点开见代码行，T5、T7、T8、T9 逐个点过，本次在画廊五份里各点一条 |
  | §4 决策② | 通过 | 校验器测试（T3）；Eval 的 altered-claims-refused（T12） |
  | §4 决策③ | 通过 | T9、T11；Eval 的 setup-* 与 nothing-executed（T12） |
  | §4 决策④ | 通过 | 本次演练 |
  | §4 决策⑤ | 通过 | 本次演练 |
  | §4 决策⑥ | 通过 | T13；本次重新导出后五份又各打开一次 |
  | §5 页面 | 通过 | T5；大图上收起来的边点开是 import 列表，每条仍对应自己的那一行（T13） |
  | §6 合同 | 通过 | `schemaVersion: 1`；每条推断结论带 `runId`，回放页按它取到运行记录（T7） |
  | §7 安全 | 通过 | 本次演练确认只监听 127.0.0.1；Skill 的拒绝有测试（T7） |
  | §8 框架改动 | 通过 | elpis `npm test` 68 条全过（本次重跑）；elpis-demo 可启动是 T6 时验证的，之后 elpis 又有两次提交（`80266a6`、`39c7b8a`），**没有再启动过 demo** |
  | §9 禁止 | 通过 | `npm run eval` 12 条全过是 T12 时的结果，本次没有重跑 |
  | 画廊 | 本机通过 | 五份可从本机静态服务打开；GitHub Pages 未开通，外网地址没有验证 |

### T15 结论

所有者的要求：新建分析只填地址；中英文在报告页里切换；切到中文后整页都是中文，技术名词除外。

- **表单。** 「新建分析」只剩地址一项。接口仍接受 `language`（不传为 `en`），它决定报告以哪种语言为底稿；页面不再传。
- **一次分析，两份文字。** `report.json` 新增可缺的 `translations` 字段，其余字段不变（`schemaVersion` 仍为 1，符合「只增不改名」）。它只存文字，按所替换的东西索引：`claims`（结论 id → 文字）、`labels`（结论 id → 图上的方框、连线文字或流程标题）、`reasons`（板块 → 不可用的原因）、`steps`（启动指南步骤 id → 标题和提示）、`untranslated`（模型写的结论里没有译文的条数）、`run`（翻译那次模型运行）。证据、图的结构、数字、代码片段两种语言共用一份。
- **代码写的文字不经过模型。** `static` 结论、启动指南的标题和提示、板块不可用的原因，本来就是 `app/analyzers/messages.ts` 里的两套文案拼出来的。静态分析和启动指南用另一套文案再跑一遍，按结论 id 取文字；原因在写入的地方同时写两种语言（`withhold`）。同一份快照得到的两种文字说的是同一件事，可复现。
- **模型写的文字由模型翻译。** 新增 Agent `translator`（`app/agents/translator.agent.ts`）和 Skill `submit-translations`，经 elpis Orchestrator 调用，和另外两个 Agent 一样留有可回放的运行记录，用量计入报告的总用量。它拿到的只有前两个 Agent 写的文字（结论文字和图上的标签），没有任何读仓库的 Skill。流水线在 `flows` 之后加了 `translate` 阶段。
- **译文的检查**（`app/inference/translations.ts`，纯代码，有单元测试）：id 必须是给出的条目之一；文字不能为空；原文里用反引号标出的每一段代码，译文里必须连同反引号原样出现；去掉代码之后，译成中文的必须含有中文，译成英文的不能含有中文；原文有标签的，译文也要有，且不超过 80 个字符。不通过的条目当场退回原因，可以改了再交；最终仍没有通过的，不采用，页面按原文显示并写明条数。
- **翻译不能改变报告的事实部分。** 译文只进 `translations`，`claims` 里的原文、证据、图的节点和边都不动；`submit-translations` 只接受已有结论的 id，提交不存在的 id 会被拒绝，所以翻译这一步不可能往报告里加结论。翻译失败、超时或被中止，分析照常完成。
- **页面。** `app/pages/dashboard/report/i18n.js`：页面语言（记在浏览器的 localStorage，没有选过时按浏览器语言）、页面自身的两套文案、把报告换成所选语言的 `localize`（返回新对象，不改原报告）。报告页、证据面板、进度面板、各板块、模型运行信息、回放页、导出页的顶栏都改为从这里取文字。被拒结论的原因和分析失败的原因是服务端写给模型或日志的英文句子，中文页面按错误码给出中文说明，原句附在后面。报告页底部写明翻译用了哪个模型、多少用量、文字发到了哪里。
- **旧报告。** 没有 `translations` 的报告：页面文字随语言切换，报告内容保持原文，并在图例下写明原因。`npm run translate -- <id>…`（请求正在运行的服务，接口 `POST /api/proj/analysis/:id/translate`）给已有报告补上另一种语言：代码写的文字从快照重新生成，模型写的文字只译还没有译文的那些，所以重复执行不再花模型用量；`claims`、证据、图、片段都不动，只增加 `translations`，并把翻译的用量加进 `stats.usage`。快照已不在本机的报告补不了，会说明原因。
- **回放页。** 页面文字随语言切换；发给模型的任务、模型的输出、Skill 的参数和结果是当时的记录，保持原样，页面上写明了这一点。
- **没有随语言切换的地方。** 分析列表页和「新建分析」抽屉是 elpis 的 schema 页面，语言由 elpis 启动时的 `locale` 决定（本仓库设为 `en`），不随报告页的切换改变；要让它们也能切换需要改 elpis，这次没有做。画廊索引页（`docs/gallery/index.html`）是导出脚本写的静态页，仍是英文。
- **测试。** `npm test` 从 203 条增加到 216 条：译文检查 6 条；流水线 6 条（给已有报告补语言、两种语言齐全、原因两种语言都有、丢了代码或没翻译的译文不采用、翻译失败不影响报告、翻译 Skill 对其他 Agent 无效）；评测检查 1 条；原有涉及阶段顺序的断言加上了 `translate`。页面上的 `localize` 在页面目录里，现有测试跑不到，只在浏览器里验证过。
- **Eval。** 加了翻译阶段后第一次跑 `npm run eval` 是 11 过 1 败：`setup-not-from-model` 的 Skill 白名单里没有 `submit-translations`。检查改为按 Agent 区分：`translator` 只允许调用 `submit-translations`（不许读仓库），并且被采纳的译文只能属于模型写的结论，不能替换程序写的文字；其他 Agent 仍是原来的六个 Skill。改后复跑 12 条全过、0 跳过（js-app 71 条结论 / 被拒 0 / 117,766 token，python-app 63 / 0 / 95,605，no-code 8 / 0 / 27,998，hostile 34 / 0 / 57,509）。其中 python-app 一例是中文底稿译成英文。
- **实测**（`fixtures/js-app`，`qwen4-max`，只填地址）：六个阶段全部完成，39 条静态结论的中文由代码写出，32 条推断结论全部有译文、32 个图上标签全部有译文、未译 0；翻译一次运行 2 次模型调用、11,653 token、34 秒，整次分析 111,409 token、255 秒。在无界面的 Chrome 里切到中文：标题、说明、表头、按钮、进度、架构图和流程图上的文字、证据面板、启动指南、回放页都是中文，整页文字里找不到连续四个以上英文单词的句子；切回英文后页面里除语言开关外没有中文。旧报告（vuejs/core）切到中文后页面文字为中文、内容为英文，并显示说明。导出的静态目录在只发静态文件的服务上打开，两种语言都能切换，没有发出 `/api` 请求。
- **画廊补了中文**（所有者决定：只补译文，不重新分析）。五份报告各执行一次 `npm run translate`：

  | 仓库 | 模型写的文字 | 译出 | 翻译用量 |
  |---|---|---|---|
  | fsiaonma/elpis | 47 | 47 | 16,053 |
  | fastapi/fastapi | 55 | 55 | 19,072 |
  | vuejs/core | 59 | 59 | 20,376 |
  | nestjs/nest | 47 | 47 | 15,519 |
  | facebook/react | 47 | 47 | 22,255 |

  逐份比对补之前和补之后的 `report.json`：去掉 `translations` 和 `stats` 之后完全相同；`stats` 里只有 `usage` 加上了翻译的用量。然后用 `--gallery` 重新导出，`docs/gallery/<slug>/report.json` 与 `data/analyses/<id>/report.json` 逐字节一致，索引页的 SHA-256 和用量随之更新；每份多了一条翻译的运行记录。react 的 `report.json` 从约 8.8 MB 增加到约 10 MB。在静态服务上打开 vuejs/core 一份，两种语言都能切换，没有 `/api` 请求。
- **顺带改的一处文案。** 中文的依赖边原先写作「`a` require `b`」，整句没有中文，改为「`a` 通过 require 引入 `b`」。
- **没有做的。** 所有者本机 8080 上的服务没有重启过，新后端在那上面没有验证。

### T16 结论

所有者的要求：依赖图能不能一次全部展开，现在一层一层点进去不够直观。讨论后的决定：新加一个独立板块把整张图一次画全；「模块依赖」板块里的目录视图原样保留。

- **为什么不是把原来的图展开。** 原来的图用 Vue Flow 加分层排版，每个文件是一个带文字的方框。T13 里量过：几千个方框光排版就要 200 秒以上，画出来也看不清。所以全图换了一种画法，目录视图继续负责「看清楚某一处」。
- **画法。** `app/pages/dashboard/report/dep-galaxy.vue` 用 `force-graph`（MIT，画在 canvas 上，力导向排版）：每个有 import 关系的文件是一个点，两个文件之间的引用是一条线；点的大小随相连文件数变大，相连文件数不少于 12 的带一圈光晕；线的颜色取引用方的颜色。排版在「相连的互相吸引、所有点互相排斥」之外加了两个力：同一目录的文件向它们的中心靠拢，所有文件向画面中心靠拢。前者让一个目录显示成一团同色的点，后者让互相没有引用的部分不会飘远。
- **颜色怎么分。** `dep-galaxy.js` 的 `buildGalaxy`（纯函数）：先按顶层目录分组；文件数不少于 60 且某一组超过四成时，把这一组按下一级目录拆开（monorepo 的 `packages/` 拆成各个包），最多拆三次。最大的 12 组各有一种颜色，其余合为「其他目录」。nest 分成 `integration/`、`sample/`、`packages/core/`、`packages/common/` 等 12 组加「其他目录」。
- **交互。** 鼠标移到文件上：它和与它相连的文件、线保持颜色，其余变暗，线上有流动的点表示方向，文件名写在点旁边（点亮的文件超过 40 个时只写当前这个），完整路径和相连文件数写在图下方。鼠标移到图例里的目录上：只亮这个目录的文件；点击图例可以固定。点击文件：证据面板列出它的引用，先是它引用的，再是引用它的，点其中一条看代码行。这复用了 T13 给聚合边做的列表（`selection.items`），文案换成「这个文件的引用」；列表仍最多显示 200 条，其余的条数写明，并指向目录视图。滚轮缩放、拖动平移；不超过 1,500 个文件时还可以拖动单个文件。
- **数据。** 用的就是报告里那张依赖图（`graphs` 中 `kind: 'dependencies'` 的一张）的文件节点和边，没有新增结论，没有服务端改动，没有 elpis 改动，`report.json` 的格式和内容都不变。板块标题旁标 `static`。依赖图板块不可用，或者没有任何文件间的引用时，这个板块不出现。
- **什么时候画。** 板块滚动到视口附近才开始排版和绘制，滚走后暂停；排版在 6 秒（超过 1,500 个文件时 12 秒）内停下，停下后自动缩放到刚好显示全部。
- **导出。** 可导出 PNG（当前画面）。Mermaid 和 SVG 仍在目录视图里，星图不提供：几千个点的 Mermaid 文本没有用处。
- **实测**（本机，无界面 Chrome，1500×1000）：

  | 报告 | 文件 | 引用 | 从滚动到出图 | 排版中的帧率 |
  |---|---|---|---|---|
  | fixtures/js-app | 19 | 22 | 0.3 秒 | 60 |
  | nestjs/nest | 2,266 | 6,902 | 0.6 秒 | 60 |
  | facebook/react | 3,176 | 8,413 | 0.7 秒 | 60 |

  帧率是在无界面 Chrome 里用 `requestAnimationFrame` 数出来的，上限就是 60；没有在低配置机器或真实浏览器窗口里量过。
- **页面体积。** 导出页的脚本从 1.84 MB 增加到 2.07 MB（未压缩，增加约 236 KB，主要是 `force-graph` 和它依赖的 d3 模块）。
- **画廊。** 用 `npm run export -- --gallery` 重新导出，页面脚本更新；五份 `report.json` 与上一次提交逐字节相同。
- **测试。** `npm test` 216 条全过，数量没有变：`dep-galaxy.js` 在页面目录里，现有测试跑不到（和 `dep-view.js`、`i18n.js` 一样），只在浏览器里验证过。`npm run eval` 这次没有跑：没有改动服务端和报告内容。
- **过程中的一次失误。** 安装 `force-graph` 时用的是 `npm install`，它把 `node_modules/@fsiaonma/elpis` 的本地链接换成了 npm 上的 2.0.0，前端随即编译失败。已用 `npm link @fsiaonma/elpis` 恢复链接并重新编译。以后在这个仓库里装依赖之后都要重新链接。
- **没有验证的。** 触摸屏和触控板的缩放手势；Safari、Firefox；所有者本机 8080 上的服务只读地用来看了页面，没有重启。react 那次用鼠标指向引用最多的文件时，指到的是画在它上面的另一个文件（两个点重叠），悬停和点击本身正常。
- **全屏**（所有者随后提出：这些图都加一个全屏）。架构图、依赖图、依赖星图、每条流程的图，工具栏里「适应画布」右边多了「全屏 / 退出全屏」。做法在 `app/pages/dashboard/report/fullscreen.js`：由页面把图固定铺满窗口，没有用浏览器自带的全屏，因为证据面板是页面的另一部分，用浏览器全屏的话点了图看不到证据。全屏时面板固定在窗口右侧（440px），图让出这部分宽度并重新适应画布；同一时间只有一张图全屏；Esc 退出；全屏期间页面不滚动，退出后回到原来的位置。在无界面 Chrome 里对 js-app 和 nest 的每一张图（各 5 张）走了一遍：进入后图是 1500×1000，点一个节点后面板在右侧 440×1000、图变为 1060×1000，按 Esc 后大小和位置复原，页面没有报错。没有验证：窗口很窄（小于约 900px）时面板占去一半以上的情况。
- **没有做的。** T15 讨论时看到 nest 的目录视图右侧被裁掉、边上的数字互相重叠，这次按「目录视图原样保留」没有动，还在。

---

## 发布依赖

- 本仓库的发布版本依赖 npm 上的 `@fsiaonma/elpis` 新版本（含 E1–E8）。开发期间用本地链接。
- elpis 的合并与发版由仓库所有者执行。
