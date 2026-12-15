# Usage guide

Install elpis-repomap locally or in Cursor: model API key, optional GitHub token, and MCP tools.

- 中文版：[usage.zh-CN.md](./usage.zh-CN.md)
- On the site: <https://fsiaonma.github.io/elpis-repomap/#usage>

## Requirements

- **Node.js** 22.12+
- **git** (for GitHub URLs)
- No database or Docker

Without a model API key you still get stack, directory tree, module dependencies, and the setup guide on this machine. Architecture and core flows need a key.

## Option 1: Web UI (`npm start`)

```bash
git clone https://github.com/fsiaonma/elpis-repomap.git
cd elpis-repomap && npm install
npm start
```

Open <http://127.0.0.1:8080>, click **New analysis**, and enter a **GitHub URL** or **local path** (one field).

### Model API key

```bash
cp config/config.local.example.js config/config.local.js
```

Edit `config/config.local.js` and set `apiKey`. **Restart** `npm start` after changes.

The default targets [Alibaba DashScope](https://bailian.console.aliyun.com/) OpenAI-compatible API with model `qwen4-max` (override `model` in the same file). Any OpenAI-compatible endpoint works: set `baseURL`, `model`, and `apiKey` on the model entry.

Example shape (use your own key):

```javascript
module.exports = {
  ai: {
    llm: {
      models: {
        qwen: {
          apiKey: 'sk-your-key-here',
          model: 'qwen4-max',
        },
      },
    },
  },
};
```

`config/config.local.js` is gitignored and is never written into reports or logs.

### Private GitHub repos (optional)

In the same file, set a token (passed only to `git`):

```javascript
  repomap: {
    github: { token: 'ghp_your-token-here' },
  },
```

### Where config lives

| How you run | `config.local.js` path |
|-------------|-------------------------|
| `npm start` in a clone | `<clone>/config/config.local.js` |
| Cursor MCP + `npx` (default) | `~/.elpis-repomap/runtime/node_modules/elpis-repomap/config/config.local.js` |
| Cursor MCP + clone + `REPOMAP_HOME` | `<REPOMAP_HOME>/config/config.local.js` |

To maintain **one file in your clone**, set `REPOMAP_HOME` in `.cursor/mcp.json` and use `repomap_configure` (below).

## Option 2: Cursor / Codex (MCP)

Same full report as the web UI; query deps, setup, and claims after it finishes. See [mcp/README.md](https://github.com/fsiaonma/elpis-repomap/blob/main/mcp/README.md).

### A. npx only (no paths)

`.cursor/mcp.json`:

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

First run installs the server under `~/.elpis-repomap/runtime` (may take a few minutes).

### B. Local clone (pinned revision)

Run `npm install && npm run build` in the repo, then:

```json
{
  "mcpServers": {
    "elpis-repomap": {
      "command": "node",
      "args": ["/absolute/path/to/elpis-repomap/mcp/index.js"],
      "env": {
        "REPOMAP_HOME": "/absolute/path/to/elpis-repomap",
        "REPOMAP_WORKSPACE": "${workspaceFolder}"
      }
    }
  }
}
```

### Check and save the model key

Ask the agent to run **`repomap_config_status`**.

- If missing: paste your API key in chat; the agent should call **`repomap_configure`** (no manual copy under `~/.elpis-repomap`).
- Or set `REPOMAP_LLM_API_KEY` (and optional `REPOMAP_LLM_MODEL`) in `mcp.json` `env`.

### MCP tools

| Tool | Purpose |
|------|---------|
| `repomap_config_status` | Is the model key set? |
| `repomap_configure` | Save the user’s API key locally |
| `repomap_analyze` | Start analysis; optional `wait: true` |
| `repomap_status` | Poll; includes `reportUrl` |
| `repomap_cancel` | Cancel a running job |
| `repomap_deps` | Import in/out for one file |
| `repomap_setup` | Setup guide |
| `repomap_find_claims` | Search claims |

Open **`reportUrl`** in a browser for the full report. MCP auto-starts `node server.js` on port 8080 when needed.

### Blank report page

Usually a broken dashboard bundle. For npx: remove `~/.elpis-repomap/runtime` and retry, or `npm run build` inside the runtime package. For a clone: `npm run build` at `REPOMAP_HOME`.

## What leaves your machine

- **No key:** no code sent to a model; `git` is the only network use for GitHub URLs.
- **With key:** code snippets the model asks to read go to the service in `config.local.js`; the report names it. A second language sends the model’s sentences (not whole files) to the same service once more.
- The server listens on **127.0.0.1** by default. Set `IP` for remote access and configure `repomap.localRoots` as documented.
- `.env`, keys, and credential paths are excluded from the snapshot.

## Export

```bash
npm run export -- <analysis id>
npm run export -- --gallery <id> <id> …
```

Gallery reports match tool output byte-for-byte: [gallery](https://fsiaonma.github.io/elpis-repomap/gallery/).

## Links

- [Home](https://fsiaonma.github.io/elpis-repomap/)
- [GitHub](https://github.com/fsiaonma/elpis-repomap)
- [elpis docs](https://fsiaonma.github.io/elpis/)