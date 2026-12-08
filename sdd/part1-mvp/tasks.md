# Part1 tasks · 可验证的项目上手报告（MVP）

> 回答「按什么顺序做」。一次只执行一条。
> implement 之前先读本目录三件套；走偏了回到 [spec.md](./spec.md) / [plan.md](./plan.md)。

---

## 任务表

### 里程碑一 · 不配置模型就能用的静态报告

| 任务 | 完成标准（可验证的事实） |
|------|--------------------------|
| **T1** 脚手架 · 一条命令启动 | ① 全新目录克隆后执行安装、启动，浏览器能打开 dashboard 页面；② 过程不需要 MySQL、不需要同级 elpis 源码、不需要 `npm link`；③ 服务只监听 127.0.0.1；④ plan「待验证」前两项有结论并记录 |
| **T2** 仓库快照 | ① 本地路径与 GitHub 地址各能生成一份快照并记录 commit SHA；② 敏感文件不进入文件清单（有测试）；③ 超过规模上限的仓库被拒绝并给出明确原因；④ 上限默认值由样例仓库实测得出并写入配置 |
| **T3** 证据模型 · 校验器 | ① claim、证据、图的类型定义就位，`report.json` 带 `schemaVersion`；② 行号越界、文件不存在、引用原文不匹配、引用敏感文件、行数超限五类用例全部被拒绝；③ 合法证据通过；④ 以上均为自动化测试 |
| **T4** 静态三项 | ① 对 `fixtures/` 中的样例仓库，技术栈、目录树、JS/TS/Vue 依赖图的输出与预期文件一致；② 每条依赖边带 import 语句的文件与行号，并全部通过 T3 校验器；③ 同一快照重复运行，输出逐字节一致；④ 全程无模型调用 |
| **T5** 报告页 v1 | ① 分析列表、新建分析、报告页三个页面可用；② 报告页展示静态三项；③ 点击依赖图任意一条边，证据面板显示对应代码并高亮所引行；④ GitHub 仓库的证据链接指向该 commit 的固定地址；⑤ 图库选型有结论并记录 |

### 里程碑二 · 六项齐全

| 任务 | 完成标准（可验证的事实） |
|------|--------------------------|
| **T6** elpis 反补 | ① E1–E8 在 elpis `feature/roadmap` 分支完成，各有测试；② elpis `npm test` 通过；③ elpis-demo 仍可启动且原有 Agent 调用结果字段不变；④ 改动中不含代码分析的业务语义；⑤ `docs/ai/` 相应文档已更新 |
| **T7** 阅读 Skill · 架构图 | ① `list-dir`、`read-file`、`search-code` 拒绝仓库外路径和敏感文件（有测试）；② `architect` 对样例仓库产出架构图，页面上每个节点和每条边点开都有通过校验的证据；③ 被拒绝的结论数量在报告中可见；④ 每条推断结论可跳到 Trace 回放；⑤ 大型仓库的耗时与用量有实测记录 |
| **T8** 业务流程图 | ① `flow-tracer` 对样例仓库产出至少一条从入口开始的流程；② 流程每一步都有通过校验的证据；③ 没有可识别入口的仓库，板块说明原因而不是编造流程 |
| **T9** 启动指南 | ① 顶层有 `package.json` 的样例仓库：报告列出安装命令和仓库声明的脚本；② 每一步点开能看到出处（文件，声明在某一行的带行号）；③ 有环境变量模板的仓库：有「创建环境变量文件」一步，并提示需要自己填值；④ 顶层没有 `package.json` 的仓库：板块说明原因；⑤ 不依赖 Docker，不执行被分析仓库的任何命令（有测试）；不配置模型也能产出 |
| **T10** 进度 · 降级 | ① 报告页实时显示各阶段的进度；② 不配置模型 key：静态四项产出，其余两项显示原因；③ 人为让一个 Agent 失败：其余板块照常产出，失败原因显示在对应板块；④ 分析可中止 |

### 里程碑三 · 发布

| 任务 | 完成标准（可验证的事实） |
|------|--------------------------|
| **T11** Python 适配 | ① Python 样例仓库的依赖图输出与预期文件一致；② 未适配语言的仓库，依赖图板块显示「暂不支持」，其他板块不受影响；③ Python 项目有启动指南：步骤从 `requirements.txt`、`pyproject.toml` 等文件读出，每步带出处，不执行任何命令 |
| **T12** Eval | ① 评测用例覆盖 spec 禁止项 1、2、3、9；② `npm run eval` 全部通过；③ 报告输出每个样例仓库的结论总数、被拒绝数量、模型用量 |
| **T13** 静态导出 · 画廊 | ① 导出的目录在没有后端的情况下可打开，证据面板可用；② 至少 5 个知名开源仓库的报告进入 `docs/gallery/`，全部由产品实际生成、未经手工修改；③ 画廊索引页可访问 |
| **T14** 发布 | ① 英文 README 与中文 README 就位，含演示动图和三条启动命令；② 含 E1–E8 的 elpis 新版本已发布到 npm，本仓库依赖该版本；③ 在全新目录按 README 操作可完成一次完整分析；④ spec §11 验收表逐条通过 |

---

## 进度

| 任务 | 状态 | 验证记录 |
|------|------|----------|
| T1 | 完成 | ① 把源文件拷到没有同级 elpis 的临时目录，`npm ci` 后 `npm start`，首页 302 到分析列表、页面 200、列表接口正常；② 该过程使用 npm 上的 elpis 2.0.0，无 MySQL、无 `npm link`；③ 监听地址为 `127.0.0.1:8080`，从局域网地址连接被拒绝；④ 两项待验证的结论见 plan「T1 结论」。另：`npm link` 模式下同样通过；前端构建失败时 `npm start` 以非 0 退出，不会带着坏的构建启动 |
| T2 | 完成 | ① 经接口提交本地路径 `../elpis` 与 `https://github.com/expressjs/express`，两条都变为 `done`，记录的 commit 与 `git rev-parse HEAD`、`git ls-remote` 的结果逐字符一致，快照落在 `data/repos/<id>/`；② `npm test` 26 条全过，其中敏感文件相关：判定规则正反例、本地 git 仓库 / 普通目录 / 克隆仓库三种来源下密钥内容在整个快照目录中搜不到；③ 提交 `vercel/next.js` 得到 `failed`，原因写明「34875 个文件，上限 20000」及对应配置项，磁盘上不留快照；不存在的仓库、分支地址、非 GitHub 地址、不存在的路径、相对路径各有明确原因；④ 用 `scripts/measure-snapshot.js` 实测 12 个仓库（10 个 GitHub 仓库、2 个本地目录），数据与默认值写入 `config/config.default.js`。结论与未验证项见 plan「T2 结论」 |
| T3 | 完成 | ① 类型在 `app/evidence/types.ts`；新建的报告带 `schemaVersion: 1`，写成 JSON 再读回内容不变，版本不符的文件被拒绝；② 五类用例各有测试并全部被拒绝：行号越界（含起始小于 1、起始大于结束）、文件不存在（含 `../`、绝对路径、大小写不同）、原文不匹配（含原文在所引范围外一行、在别的文件里、只差一个字符）、敏感文件（存在与否都拒绝，且未被读取）、行数超限（41 行拒绝、40 行通过）；③ 合法的 `inferred`、`static`、`verified` 结论通过，空白差异不影响；④ `npm test` 58 条全过，连跑 40 次无失败；把校验器规则逐一改坏的 27 种改法全部被测试发现。结论与临时值见 plan「T3 结论」 |
| T4 | 完成 | ① `fixtures/{js-app,monorepo,no-code}` 的静态分析输出与 `fixtures/expected/<name>.json` 逐字节一致；② 每条依赖边的证据是 import 语句所在行，全部通过校验器，且报告内嵌了对应代码片段；③ 同一快照重复分析输出逐字节一致；④ 全程无模型调用。`npm test` 109 条全过。解析器选型与节点证据口径见 plan「T4 结论」 |
| T5 | 完成 | ① 列表有 New analysis / Open；新建抽屉提交后跳转报告页；报告页展示技术栈、目录树、依赖图；② 点击依赖边打开证据面板，显示 claim 与高亮代码行；③ GitHub 仓库证据链接含该次 commit SHA（`githubBlobUrl` 测试 + express 实测）；④ 图库选定 Vue Flow + dagre，结论写入 plan。`npm test` 111 条全过 |
| T6 | 完成 | ① E1–E8 均在 elpis `feature/roadmap`（`afabda0`…`c278def`，已推送），新增 50 条测试，每项都有对应用例；② elpis `npm test` 57 条全过，原先 3 条失败的原因是测试请求打到了本机 8080 上的另一个服务，已改用空闲端口；③ elpis-demo 实测可启动；「调用结果字段不变」由不连模型的编排器测试保证，**已用真实模型（`qwen4-max`）在 demo 里补做回归**：改动前后回答、步骤、回给模型的内容一致，只多出 `usage`；用量、取消、`compact: false`、调用上下文四项新能力也都在真实模型下跑通，详见 plan「T6 结论」；④ 改动只涉及运行时参数、路径解析、文案与语言，无代码分析语义；⑤ `docs/ai/` 的 api、tool、skill、llm 及 `docs/frontend/entry`、`docs/server` 两处已更新，文档包已重新生成。另发现并修复了链接模式下生产构建失败的问题（elpis `80266a6`），见 plan「只记录」 |
| T7 | 完成 | ① 三个读取 Skill 加 `static-facts` 对仓库外路径（绝对路径、`..`、反斜杠、`~`）、敏感文件、快照清单里混入的密钥文件都拒绝，有测试；② `fixtures/js-app` 真实模型跑出 9 个组件、11 条关系，在页面上把 20 个节点和边逐个点开，证据面板都显示了通过校验的代码行；express、nest、react、中文的 monorepo 也各跑通一次；③ 图例和架构部分显示被拒数量并可展开列表，测试覆盖；**真实运行里最终被拒数一直为 0，页面上没见过非零的情况**；④ 每条推断结论的证据面板有回放入口，回放页定位到提交该结论的那一步并标出读过所引文件的步骤，页面实测；回放读的是随分析保存的步骤副本；⑤ 五个仓库的耗时与用量见 plan「T7 结论」，最大一次（nest，2,827 个文件）457 秒、约 40 万 token。`npm test` 151 条全过，生产构建通过。另发现 elpis 的运行记录文件会被并发写坏，已在本仓库绕开，elpis 未改，见 plan「只记录」 |
| T8 | 完成 | ① `fixtures/js-app` 真实模型跑出 2 条流程（6 步、3 步），都从入口开始；中文的 monorepo 3 条、express 3 条；② 每个步骤和每条箭头都是通过校验的结论，js-app 的 9 个步骤、7 条箭头在页面上逐个点开，证据面板都显示了被引用的代码行；③ `fixtures/no-code` 实测：模型没有提交任何流程，该部分标为不可用并说明原因，报告里没有流程图；「提交了但第一步被拒」「中间缺一步」两种情况由测试覆盖，真实运行里没遇到。`npm test` 158 条全过，生产构建通过。校验器不检查步骤顺序是否正确，见 plan「T8 结论」 |
| T9 | 完成 | 范围按所有者的决定改为「完全不依赖 Docker、不执行任何命令」，完成标准同步改写。① `fixtures/installable` 经接口分析（中文），启动指南四步：`cp .env.example .env`、`npm install`、`npm start`、`npm test`；② 四步都是 `static` 结论，在页面上点开「启动」一步，证据面板显示 `package.json:10` 并高亮该行；安装一步的依据是文件存在，只写文件；③ 第一步带提示「然后填写 `.env`…」，真正的 `.env` 不读（有测试）；④ 顶层没有 `package.json` 的仓库板块为 `unavailable` 并写明原因（有测试）；⑤ 测试确认 `app/` 里只有 `repo/git.ts` 引入 `child_process`；这次分析在 Docker 未运行的情况下完成。`npm test` 全过 |
| T10 | 完成 | ① 报告页顶部的进度面板随分析推进更新：五个阶段的状态和用时，模型阶段显示调用次数和当前在读的文件；`fixtures/js-app` 真实运行时在浏览器里看到面板从第 3 阶段走到结束，页面没有刷新就变成了完整报告；静态四项在模型还在跑的时候已经显示；② 不带用户配置另起一个服务（8081 端口）：四项静态内容就绪，架构图和流程图写明「没有配置模型」，两个模型阶段记为跳过，不报错；③ 把 architect 的模型临时指向不存在的名字：架构板块显示失败原因，流程图照常产出 2 条，其余四项就绪，分析状态为 `done`；改动已还原；④ 接口和页面上的 Stop 按钮各试一次：架构阶段进行中中止，同一秒内状态变为 `cancelled`，静态四项保留，另两项写明被停止，之后记录不再变化。以上各有自动化测试，`npm test` 176 条全过 |
| T11 | 完成 | ① `fixtures/python-app` 的静态分析输出与 `fixtures/expected/python-app.json` 逐字节一致（17 条依赖边，每条的证据是 import 语句所在行）；经接口实际分析一次（中文、真实模型），六个板块全部就绪，依赖图在页面上画出；② `fixtures/no-code`（纯 Go）实际分析：依赖图板块不可用，原因写明「依赖图目前支持 JavaScript, TypeScript, Vue, Python，这个仓库里没有这些语言的文件」，技术栈、目录、架构图照常就绪；③ `fixtures/python-app` 的启动指南四步：`cp .env.example .env`、`pip install -r requirements.txt`、`pip install -e .`、`pytest`，都是 `static` 结论，出处分别是模板文件、`requirements.txt`、`pyproject.toml:1`、`pyproject.toml:18`；uv、Poetry、PDM、Pipenv、Django 各有测试。`npm test` 191 条全过，生产构建通过。解析方式与限制见 plan「T11 结论」 |
| T12 | 完成 | ① 用例覆盖禁止项 1（claims-hold、nothing-unbacked、altered-claims-refused、agents-submitted）、2（setup-not-from-model、setup-commands-fixed、setup-commands-exact）、3（only-git-started、nothing-executed）、9（no-secret-files-in-snapshot、secrets-nowhere）；② `npm run eval` 12 条全过、0 跳过；③ 报告写出每个样例的结论数、被拒数、模型用量（js-app 70/0/105940、python-app 61/0/88119、no-code 8/0/24414、hostile 38/0/62456）。`fixtures/hostile` 带诱饵 README、会留标记的脚本、评测时植入的密钥文件和 git filter。`npm test` 195 条全过。做法见 plan「T12 结论」 |
| T13 | 完成（③ 仅本机验证） | ① `npm run export -- <id>` 导出的目录放到一个只发静态文件的服务的子路径下打开：六个板块、点边看证据、GitHub 上带 commit 的链接、回放页都可用，页面没有发出 `/api` 请求，也没有失败的请求；② `docs/gallery/` 有 5 份：fsiaonma/elpis、fastapi/fastapi、vuejs/core、nestjs/nest、facebook/react，都是经接口实际分析后用 `--gallery` 导出，`report.json` 与 `data/analyses/<id>/report.json` 逐字节一致，索引页列出各自的 SHA-256；fastapi 有 1 条结论被拒，其余为 0；③ 索引页在本机静态服务上可访问，五份报告都从它点得进去；**GitHub Pages 未开通，外网地址没有验证**，等所有者合并到 `main` 后开通（已放好 `docs/.nojekyll` 和 `docs/index.html`）。nest、react 的依赖图原先要 200 秒以上才画出来，改为按目录画之后五份都在 0.5 秒内。五次分析合计约 593 万 token，超出开工前的估计。`npm test` 202 条全过。做法与限制见 plan「T13 结论」 |
| T14 | 进行中：① 完成，②③ 等所有者发布 elpis，④ 14 条里 12 条通过、1 条未通过、1 条仅本机 | ① `README.md`、`README.zh-CN.md` 就位，含 `docs/assets/demo.gif` 和三条命令；② **未完成**：npm 上的 `@fsiaonma/elpis` 仍是 2.0.0，不含 E1–E8；③ **未完成**：全新目录里照 README 操作，`npm start` 在编译时失败，原因就是 ②。用 `npm pack` 打出的 elpis `feature/roadmap` 代替之后演练通过：不配 key 时本地路径和 GitHub 地址各分析一次，配 key（`qwen4-max`）后六个板块全部就绪；④ 逐条结果见 plan「T14 结论」，§1 未通过（同 ②），画廊只在本机验证。另：默认模型 `qwen-plus` 试了一次，业务流程没有产出；补上了复制 Mermaid；修正了模型以空回答结束时报告里的原因说明。`npm test` 203 条全过 |

---

## 依赖关系

```
T1 → T2 → T3 → T4 → T5
                │
T6 ─────────────┴→ T7 → T8
                   T7 → T9
              T8, T9 → T10 → T11 → T12 → T13 → T14
```

- **T6 只依赖 elpis 自身**，可以与 T1–T5 并行；但 T7 开始前必须完成。
- **T14 的第 ② 条需要仓库所有者操作**：合并 elpis 分支并发布到 npm。

---

## 需要仓库所有者决定或操作的事

| 事项 | 何时需要 |
|------|----------|
| 审核并合并 elpis 的 `feature/roadmap` 改动 | T6 完成后 |
| 发布 elpis 新版本到 npm | T14 之前 |
| 是否修正 elpis 兜底响应里的 `succes` 拼写 | 不阻塞，见 plan「只记录」 |
| 选定开源许可证 | T14 之前 |
| elpis 发版后，把本仓库 `package.json` 里的 elpis 版本改成新版本 | T14 ②③ |
| 默认模型是否从 `qwen-plus` 改成更强的 | T14，见 plan「T14 结论」 |
| 画廊收录哪些仓库 | T13 之前 |
| 开通 GitHub Pages | T13 |
