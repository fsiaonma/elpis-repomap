# elpis-repomap

**Onboarding reports you can verify.** Point it at a local project or a GitHub repository and get a report in which every arrow of a diagram cites lines of code, and every setup step shows where it was read.

English | [简体中文](./README.zh-CN.md)

![A report: the architecture diagram with an arrow opened to the code it cites, the dependency map, a business flow, the setup guide](./docs/assets/demo.gif)

**See finished reports without installing anything:** the [site](https://fsiaonma.github.io/elpis-repomap/) ([usage guide](https://fsiaonma.github.io/elpis-repomap/#usage)) and [gallery](https://fsiaonma.github.io/elpis-repomap/gallery/) have reports of vuejs/core, nestjs/nest, fastapi/fastapi, facebook/react, LangChain (the Python and the JavaScript repositories), gin-gonic/gin (Go), spring-projects/spring-boot (Java) and elpis, exactly as the product wrote them.

## Why another one

Tools that turn a repository into diagrams and documentation already exist. What they give you is a model's account of the code, and you have to take it on trust. This one is built around two promises:

1. **Every conclusion can be checked.** Each one is marked with where it came from: `static` (a program read it from the code) or `inferred` (a model concluded it). Both carry file and line. When a model submits a conclusion it must quote the code it relies on, and a program checks that the file exists, the lines exist, and the quote is really there. A conclusion that fails the check is not shown as fact; the report says how many were rejected and lets you look at them.
2. **The setup guide has a source.** Install, build, start and test commands are read by a program from what the repository declares (lock files, `packageManager`, the scripts in `package.json`, `pyproject.toml`, the environment template). No model writes them, and each step opens to the line it came from.

It never runs anything from the repository it analyses. The only external program it starts is `git`.

## What is in a report

| | Content | Where it comes from | Without a model |
|---|---|---|---|
| 1 | Technology stack | read: manifests, build configuration, file statistics | yes |
| 2 | Directory structure | read: the tree | yes |
| 3 | System architecture diagram | inferred: components and relations | no, and the page says why |
| 4 | Module dependency graph | read: `import` statements | yes |
| 5 | Core business flows | inferred: traced from an entry point | no, and the page says why |
| 6 | Setup guide | read: what the repository declares | yes |

Next to the dependency graph, which is read one directory at a time, a dependency map draws all of it at once: every file a dot, every import a line, coloured by directory. Point at a file to light up what it is linked to; click it to list its imports, each with its line of code.

Click any box, arrow or step and a panel shows the cited lines, with a link to that exact commit on GitHub. For an inferred conclusion you can also replay the model run that produced it, step by step.

## MCP (Cursor / Codex)

Use repomap from the IDE: start a full report with natural language, then query dependencies and setup from the finished analysis. Configure with **`npx -y @fsiaonma/elpis-repomap-mcp`** (no paths) or a local checkout — see [mcp/README.md](./mcp/README.md).

## Quick start

Needs Node.js 22.12 or later and `git`. No database, no Docker.

```bash
git clone https://github.com/fsiaonma/elpis-repomap.git
cd elpis-repomap && npm install
npm start
```

Then open <http://127.0.0.1:8080>, choose **New analysis**, and give it a GitHub address or a path on your machine. That is the only thing it asks for. Every report can be read in English or Chinese: switch at the top right of the report, and the whole page follows, headings and explanations included; code, paths, commands and names of technologies stay as they are.

At this point items 1, 2, 4 and 6 work, and nothing is sent anywhere. For the two diagrams a model writes, add a key:

```bash
cp config/config.local.example.js config/config.local.js
# put your key in config/config.local.js, then restart: npm start
```

The default configuration points at [DashScope](https://bailian.console.aliyun.com/) (`qwen4-max`). Any OpenAI-compatible service works: set `baseURL`, `model` and `apiKey` for the model entry in `config/config.local.js`. `config.local.js` is ignored by git.

**Which model.** The model has to read code over dozens of steps and quote it exactly. Everything in the gallery was produced with the default, `qwen4-max`. In one trial with the smaller `qwen-plus` on a small sample project, the architecture diagram came out with fewer components and no business flow was produced. If a part of your report says the model submitted nothing, try a stronger model before anything else.

**What it costs.** Measured with `qwen4-max`:

| Repository | Source files | Model tokens | Time |
|---|---|---|---|
| a small sample app (`fixtures/js-app`) | 16 | 0.09 million | 1.6 min |
| fsiaonma/elpis | 141 | 0.62 million | 5.4 min |
| fastapi/fastapi | 1,237 | 0.73 million | 4.5 min |
| nestjs/nest | 2,389 | 1.01 million | 6.6 min |
| facebook/react | 4,481 | 1.62 million | 6.1 min |
| vuejs/core | 540 | 1.95 million | 8.5 min |
| gin-gonic/gin | 98 | 0.56 million | 4.3 min |
| spring-projects/spring-boot | 8,744 | 2.08 million | 11.2 min |

"Source files" counts the files the dependency graph covers (Go for gin, Java for spring-boot, JavaScript, TypeScript, Vue and Python for the others). Each number is one run; a second run of the same repository will differ. The report shows what its own run used.

## What leaves your machine

- **Without a model key:** nothing. A GitHub repository is cloned with `git`; that is the only network use.
- **With a key:** the pieces of code the model asks to read are sent to the service you configured, and nowhere else. The report names that service. For the second language, the sentences the model wrote about the code (not the files) are sent to the same service once more; everything a program wrote is put into the other language by the program.
- **Secret files are never read:** `.env`, private keys, credential files and the like are left out of the snapshot, so they reach neither the model nor the report.
- **The server listens on `127.0.0.1` only.** To serve other machines set the `IP` environment variable; local-path analyses are then refused until you list the allowed directories in `repomap.localRoots`.
- **Private repositories:** put a token in `config/config.local.js` (`repomap.github.token`). It is passed to `git` and never written to a report or a log.

## Share a report

```bash
npm run export -- <analysis id>            # one self-contained directory, ./export/<owner>-<repo>/
npm run export -- --gallery <id> <id> …    # add reports to docs/gallery/ with an index page
```

The exported directory is plain files (the page, `report.json`, the recorded model runs). Put it on any static host, GitHub Pages included; to look at it locally use a static server such as `npx serve`. `report.json` is copied byte for byte, and the gallery index lists its SHA-256.

Diagrams can be exported as SVG or copied as Mermaid text from the report page.

## Limits

- **Dependency graph:** JavaScript, TypeScript, Vue, Python, Go and Java. A Go import names a package, so it is drawn to the files of that package that define the names in use; Go and Java files that use their own package's names without an import are linked too, each line citing the use. For other languages that part says so; the stack, the tree and the two model-written diagrams still work.
- **Setup guide:** Node.js projects (a top-level `package.json`), Python projects (`pyproject.toml`, `requirements.txt`, `setup.py` or `Pipfile`), Go projects (`go.mod`) and Java projects (`pom.xml` or `build.gradle`, through `mvnw` / `gradlew` when the repository has them).
- **Size:** repositories over 20,000 files or 100 MB are refused with the reason (both limits are in `config/config.default.js`).
- **What the check proves:** that a cited line exists and contains the quoted text. It does not prove that the model's sentence about that line is right, or that the steps of a flow are in the right order. That is why the lines are one click away.
- **Inferred parts vary:** two runs on the same commit give the same static parts and can give different diagrams.
- **The second language is a translation** of what the model wrote in English. A program checks that every piece of code quoted in a sentence is still there, not that the sentence is translated well; a translation that fails the check is not used and the page says how many texts are shown as written. A report made before this existed has its content in one language; `npm run translate -- <analysis id>` (with the server running) adds the other without analysing again. The gallery reports got their Chinese that way: only texts were added, every claim and citation is as first written.
- The report of a large repository is large (10 MB for react) and is downloaded whole when opened.

## How it is built

elpis-repomap runs on [elpis](https://github.com/fsiaonma/elpis), a framework for model-driven applications: its agents, skills, traces and evals, and its schema-driven dashboard pages. The analysis is a pipeline: snapshot the repository at one commit, read the static facts, let two agents (`architect`, `flow-tracer`) read code through skills that cannot leave the snapshot, check every claim they submit, assemble `report.json`.

The specification, the plan with what was measured along the way, and the task list are in [`sdd/part1-mvp/`](./sdd/part1-mvp/) (in Chinese).

## Development

```bash
npm run dev        # server, restarts on change
npm run dev:web    # pages with hot reload, alongside the above
npm test           # unit tests
npm run eval       # end-to-end checks of the promises above; uses the model when a key is set
```

Pull requests are welcome. Each one runs `npm test`, the page build and a check of the gallery on GitHub Actions ([`ci.yml`](./.github/workflows/ci.yml)), on Linux and Windows; no key is needed. Please leave `docs/gallery/` out of a pull request: the reports there are written by the tool from a real analysis.

## License

[MIT](./LICENSE)
