<div align="center">

# elpis-repomap

**Codebase onboarding reports you can verify.**

Point it at a local folder or a GitHub repository. Get an interactive report where every diagram arrow cites exact lines of code and every setup step links to the file it was read from.

[![CI](https://github.com/fsiaonma/elpis-repomap/actions/workflows/ci.yml/badge.svg)](https://github.com/fsiaonma/elpis-repomap/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.12-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![MCP](https://img.shields.io/npm/v/@fsiaonma/elpis-repomap-mcp?label=MCP&color=4d8ff5)](https://www.npmjs.com/package/@fsiaonma/elpis-repomap-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Built on elpis](https://img.shields.io/badge/built%20on-elpis-8b7bff)](https://github.com/fsiaonma/elpis)

**English** · [简体中文](./README.zh-CN.md)

[Live Site](https://fsiaonma.github.io/elpis-repomap/) · [Live Demo](https://fsiaonma.github.io/elpis-repomap/gallery/) · [Usage Guide](./docs/guide/usage.en.md) · [MCP Server](./mcp/README.md)

<br />

<img src="./docs/assets/demo.gif" alt="elpis-repomap report preview: architecture diagram with cited code evidence, dependency map, business flow, and setup guide" width="100%" />

</div>

---

## Why elpis-repomap?

Most repository documentation tools hand you an LLM's narrative of a codebase and ask you to take it on trust. **elpis-repomap** is built around two strict guarantees:

1. **Every claim is verifiable.** Every statement is labeled as either `static` (extracted deterministically from source code) or `inferred` (concluded by a model). Both carry file paths and line numbers. Whenever a model submits a claim, it must quote the exact supporting lines; a deterministic verifier checks that the file exists, the line range is valid, and the quote matches verbatim. Unverified claims are never presented as facts—the report records how many were rejected and lets you inspect them.
2. **Setup instructions have a source.** Install, build, start, and test commands are parsed directly from repository declarations (lockfiles, `packageManager`, `package.json` scripts, `pyproject.toml`, `go.mod`, `pom.xml`, `build.gradle`, and `.env` templates). No model writes them, and every step opens directly to the line it came from.

> **Zero code execution.** `elpis-repomap` never installs, builds, or runs anything from the repository it analyses. Analysis invokes only `git`. A separate PDF download request uses a local Chrome or Chromium-based browser to render the report. Set `CHROME_PATH` to select a trusted browser executable.

---

## Live Demo

Explore **11 real, unmodified reports** in your browser—no installation required—in the [Live Demo](https://fsiaonma.github.io/elpis-repomap/gallery/). Each `report.json` is exported byte-for-byte with a SHA-256 checksum recorded in [`docs/gallery/gallery.json`](./docs/gallery/gallery.json).

| Repository | Language | Static Claims | Inferred Claims | Rejected | Report |
| :--- | :--- | ---: | ---: | ---: | :--- |
| `vuejs/core` | TypeScript | 1,869 | 59 | 0 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/vuejs-core/) |
| `facebook/react` | JavaScript | 8,443 | 47 | 0 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/facebook-react/) |
| `nestjs/nest` | TypeScript | 6,939 | 47 | 0 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/nestjs-nest/) |
| `fastapi/fastapi` | Python | 1,838 | 55 | 1 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/fastapi-fastapi/) |
| `langchain-ai/langchain` | Python | 5,981 | 47 | 0 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/langchain-ai-langchain/) |
| `langchain-ai/langchainjs` | TypeScript | 7,847 | 33 | 3 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/langchain-ai-langchainjs/) |
| `gin-gonic/gin` | Go | 308 | 43 | 0 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/gin-gonic-gin/) |
| `spring-projects/spring-boot` | Java | 27,066 | 46 | 0 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/spring-projects-spring-boot/) |
| `zju3dv/INTACT-JEPA` | Python | 40 | 47 | 1 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/zju3dv-intact-jepa/) |
| `fsiaonma/elpis` | TypeScript | 254 | 47 | 0 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/fsiaonma-elpis/) |
| `fsiaonma/ai-radar` | JavaScript | 54 | 49 | 1 | [Open report →](https://fsiaonma.github.io/elpis-repomap/gallery/fsiaonma-ai-radar/) |

---

## What's in a Report

Each report is organized into six sections. Four work completely offline without an API key; two use an LLM agent when a key is configured.

| # | Section | Origin | How It Is Built | Works Without API Key |
| :---: | :--- | :--- | :--- | :---: |
| 1 | **Technology Stack** | `static` | Manifests, build configs, and file statistics | Yes |
| 2 | **Directory Structure** | `static` | Filtered repository tree | Yes |
| 3 | **System Architecture** | `inferred` | Components and relationships verified against code quotes | No (explains why) |
| 4 | **Module Dependency Graph** | `static` | Parsed `import` / package-level references | Yes |
| 5 | **Core Business Flows** | `inferred` | Call paths traced from entry points with cited quotes | No (explains why) |
| 6 | **Setup Guide** | `static` | Declared install, build, start, and test commands | Yes |

### Interactive Report Features

- **Dependency Graph & Dependency Map:** Browse dependencies one directory at a time, or switch to the full-repo force-directed map—every file is a node, every import is an edge, colored by directory. Hover to highlight neighbors; click to inspect every cited import line.
- **Evidence Panel & Commit Permalinks:** Click any node, arrow, or setup step to inspect the cited code lines, with a direct link to that exact commit on GitHub.
- **Agent Trace Replay:** For any inferred architecture component or business flow, replay the model run step by step to see what it read and how it arrived at the conclusion.
- **Bilingual Reading (EN / 中文):** Toggle between English and Simplified Chinese at the top right of any report. Headings and explanations switch; code, file paths, commands, and technology names remain untouched.
- **Diagram Export:** Export diagrams as SVG or copy them as Mermaid markup straight from the report page.

---

## Quick Start

### Prerequisites

- **Node.js** `>= 22.12`
- **`git`** (for cloning GitHub repositories)
- No database and no Docker required.

### Option 1: Web UI

```bash
git clone https://github.com/fsiaonma/elpis-repomap.git
cd elpis-repomap
npm install
npm start
```

Open **<http://127.0.0.1:8083>**, click **New analysis**, and paste a GitHub URL or a local directory path.

Out of the box, sections **1, 2, 4, and 6** run locally and nothing is sent off your machine.

### Option 2: MCP Server (Cursor / Codex)

Trigger full analyses and query dependencies, setup steps, and claims directly from your IDE using [`@fsiaonma/elpis-repomap-mcp`](https://www.npmjs.com/package/@fsiaonma/elpis-repomap-mcp).

Add to `.cursor/mcp.json`:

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

Available tools: `repomap_config_status`, `repomap_configure`, `repomap_analyze`, `repomap_status`, `repomap_cancel`, `repomap_deps`, `repomap_setup`, and `repomap_find_claims`.

See [`mcp/README.md`](./mcp/README.md) for local-clone setup, in-chat API key configuration, and troubleshooting.

### Enabling Model-Inferred Sections (Optional)

To generate **System Architecture** and **Core Business Flows**, copy the example config and add an API key:

```bash
cp config/config.local.example.js config/config.local.js
```

`config/config.local.js` is git-ignored. The default entry points to [Alibaba DashScope](https://bailian.console.aliyun.com/) (`qwen4-max`), and any OpenAI-compatible endpoint works by overriding `baseURL`, `model`, and `apiKey`:

```js
module.exports = {
  ai: {
    llm: {
      models: {
        qwen: {
          apiKey: 'sk-your-key-here',
          // Optional: use another model or OpenAI-compatible endpoint
          // baseURL: 'https://api.openai.com/v1',
          // model: 'qwen4-max',
        },
      },
    },
  },
  // Optional: access private GitHub repositories
  // repomap: {
  //   github: { token: 'ghp_your-token-here' },
  // },
};
```

Restart `npm start` after editing `config/config.local.js`.

> **Model choice matters.** Agents read code across dozens of steps and must quote lines verbatim. All gallery reports were generated with `qwen4-max`. In testing with the smaller `qwen-plus` on a small sample app, the architecture diagram had fewer components and no business flows passed verification. If an inferred section reports no submitted items, switch to a stronger model first.

---

## How It Works

```mermaid
flowchart LR
  A[GitHub URL / Local Path] --> B[Snapshot at Commit<br/>secrets excluded]
  B --> C[Static Analyzers<br/>stack · tree · deps · setup]
  B --> D[LLM Agents<br/>architect · flow-tracer]
  D --> E[Evidence Verifier<br/>file · lines · exact quote]
  C --> F[Report Assembler<br/>report.json + traces]
  E -->|verified| F
  E -->|rejected| F
  F --> G[Optional Translator<br/>EN ↔ 中文]
  G --> H[Interactive Web UI /<br/>Static Export / MCP]
```

`elpis-repomap` is built on [elpis](https://github.com/fsiaonma/elpis), using its native agents, skills, traces, evals, and schema-driven dashboard pages.

```text
elpis-repomap/
├── app/
│   ├── agents/       # architect, flow-tracer, translator agents
│   ├── analyzers/    # deterministic stack, tree, deps, and setup parsers
│   ├── eval/         # end-to-end verification & promise checks
│   ├── evidence/     # file/line/quote verification engine
│   ├── export/       # static report & gallery export helpers
│   ├── inference/    # agent pipeline orchestration
│   ├── modules/      # backend API controllers & services
│   ├── pages/        # Vue dashboard & interactive report UI
│   ├── prompts/      # agent prompt templates
│   ├── repo/         # git clone & safe snapshot creation
│   └── skills/       # sandboxed read/search/submit skills
├── config/           # default & local-override configuration
├── docs/             # GitHub Pages site, usage guides & sample gallery
├── fixtures/         # sample repositories & expected static outputs
├── mcp/              # @fsiaonma/elpis-repomap-mcp server package
├── scripts/          # export, translate, eval & gallery check scripts
└── sdd/part1-mvp/    # spec, plan with measurements & task list (zh-CN)
```

---

## Benchmarks & Cost

Measured using the default model (`qwen4-max`). *"Source files"* counts files covered by the dependency graph (Go for `gin`, Java for `spring-boot`, and JS/TS/Vue/Python for the others). Each row is a single run; actual token usage and duration vary across runs and are recorded inside every generated report.

| Repository | Source Files | Model Tokens | Duration |
| :--- | ---: | ---: | ---: |
| `fixtures/js-app` (sample) | 16 | 0.09M | 1.6 min |
| `gin-gonic/gin` | 98 | 0.56M | 4.3 min |
| `fsiaonma/elpis` | 141 | 0.62M | 5.4 min |
| `vuejs/core` | 540 | 1.95M | 8.5 min |
| `fastapi/fastapi` | 1,237 | 0.73M | 4.5 min |
| `nestjs/nest` | 2,389 | 1.01M | 6.6 min |
| `facebook/react` | 4,481 | 1.62M | 6.1 min |
| `spring-projects/spring-boot` | 8,744 | 2.08M | 11.2 min |

---

## Security & Privacy

| Area | Behavior |
| :--- | :--- |
| **No API key** | Nothing leaves your machine. Cloning a GitHub URL via `git` is the only network call. |
| **With API key** | Only the code snippets requested by the agents are sent to your configured endpoint, and nowhere else. The report displays which service was used. Translation sends only the model's prose—never repository files. |
| **Secret files** | `.env`, private keys, credential files, and similar sensitive files are excluded from the snapshot and never reach the model or the report. |
| **Network binding** | Listens on `127.0.0.1:8083` by default. If you expose it via the `IP` environment variable, local-path analyses are refused unless allowed directories are explicitly listed in `repomap.localRoots`. |
| **Private repos** | Configure `repomap.github.token` in `config/config.local.js`. It is passed to `git` via environment variables and never written to reports or logs. |
| **Execution** | Never executes code, build scripts, or hooks from the analysed repository. |

---

## Exporting & Sharing Reports

Export any analysis into a self-contained static bundle (HTML/JS/CSS, `report.json`, and recorded model traces) that can be hosted on GitHub Pages or any static server:

```bash
# Export a single report to ./export/<owner>-<repo>/
npm run export -- <analysis-id>

# Export one or more reports into docs/gallery/ with an updated index
npm run export -- --gallery <id> <id> ...

# Add the second language to an existing report without re-analysing (server running)
npm run translate -- <analysis-id>
```

To preview an exported directory locally, serve it over HTTP (e.g. `npx serve ./export/<owner>-<repo>`). `report.json` is copied byte-for-byte, and the gallery index stores its SHA-256 digest.

---

## Language Support & Limitations

- **Dependency graph:** Supports **JavaScript, TypeScript, Vue, Python, Go, and Java**. Go imports resolve to the files in that package defining the referenced symbols; same-package references without explicit imports are linked in both Go and Java. For other languages, this section explains the gap while stack, tree, and inferred diagrams continue to work.
- **Setup guide:** Supports **Node.js** (top-level `package.json`), **Python** (`pyproject.toml`, `requirements.txt`, `setup.py`, `Pipfile`), **Go** (`go.mod`), and **Java** (`pom.xml`, `build.gradle`, using `mvnw`/`gradlew` when present).
- **Repository size limits:** Repositories exceeding **20,000 files** or **100 MB** of text (after excluding `.gitignore`, dependencies, binaries, and secrets) are rejected with a clear reason; individual files over **1 MB** are listed but not read. All limits are configurable in `config/config.default.js`.
- **What verification proves:** Verification proves that a cited file and line range exist and contain the quoted text. It does not guarantee that the model's interpretation or flow ordering is semantically right—which is why the exact lines stay one click away.
- **Non-determinism:** Running twice on the same commit yields identical static sections, while inferred diagrams may differ.
- **Translation verification:** The second language is translated from English. A checker ensures every inline code quote is preserved verbatim; translations that fail are skipped and shown in the original language, with a count displayed on the page.
- **Report payload size:** Large repositories produce large reports (e.g. ~10 MB for `facebook/react`), which are downloaded in full when opened.

---

## Development & Contributing

```bash
npm run dev        # Compile TypeScript & run server with auto-restart
npm run dev:web    # Run frontend dev server with hot reload (alongside dev)
npm test           # Run unit tests & fixture static-analysis checks
npm run mcp:test   # Run MCP server helper & config tests
npm run eval       # End-to-end guarantee checks (calls model when key is set)
```

Pull requests are welcome! Every PR runs `npm test`, `npm run build:web`, `node ./scripts/check-gallery.js`, and `npm run mcp:test` via [GitHub Actions](./.github/workflows/ci.yml) on both **Linux** and **Windows**—no API key required.

> Please leave `docs/gallery/` out of pull requests. Reports in the gallery are generated by the tool from real analyses.

For full documentation, see the [Usage Guide](./docs/guide/usage.en.md) or the original design docs in [`sdd/part1-mvp/`](./sdd/part1-mvp/) (in Chinese).

---

## License

[MIT](./LICENSE) © 2026 [fsiaonma](https://github.com/fsiaonma)
