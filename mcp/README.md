# @fsiaonma/elpis-repomap-mcp

Use **elpis-repomap** from Cursor or Codex: run the same onboarding report as the web UI, then query dependencies, setup, and claims.

Two ways to connect — pick one.

---

## A. npx only (no paths on your machine)

Published package; first run downloads and builds elpis-repomap into `~/.elpis-repomap/runtime`.

**Cursor** `.cursor/mcp.json`:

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

**Model API key (architecture / flows):** in Cursor, ask the agent to run **`repomap_config_status`**. If not configured, paste your key in chat; the agent calls **`repomap_configure`** and writes `config.local.js` for you — no manual `cp` under `~/.elpis-repomap`.

Optional: set `REPOMAP_LLM_API_KEY` (and `REPOMAP_LLM_MODEL`) in `mcp.json` `env` to skip the dialog.

Optional:

| Variable | Meaning |
|----------|---------|
| `REPOMAP_RUNTIME_PACKAGE` | npm specifier for the server (default `github:fsiaonma/elpis-repomap#main`) |
| `REPOMAP_AUTO_BOOTSTRAP=0` | Fail instead of auto-install; then you must set `REPOMAP_HOME` |

Publish (maintainers):

```bash
cd mcp && npm publish --access public
```

---

## B. Local clone (developers, exact repo revision)

No npm; point at your checkout.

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

Requires `npm install && npm run build` in `REPOMAP_HOME`.

From the monorepo you can also: `npm link` and `"command": "elpis-repomap-mcp"` with `REPOMAP_HOME` set.

---

## Tools

| Tool | Purpose |
|------|---------|
| `repomap_config_status` | Is the model key set? |
| `repomap_configure` | Save user’s API key locally (after they paste it in chat) |
| `repomap_analyze` | Start analysis; optional `wait: true` |
| `repomap_status` | Poll; includes `reportUrl` |
| `repomap_cancel` | Stop a running job |
| `repomap_deps` | Import in/out for one file |
| `repomap_setup` | Setup guide |
| `repomap_find_claims` | Search claims |

Open **`reportUrl`** in a browser for the full interactive report.

### Blank report page (black screen)

The server answers, but the browser stays empty: the **dashboard JavaScript bundle was not built correctly** (a known bad case is a ~30-byte `entry.dashboard-*.js` that only `import`s `vendor`). MCP now checks this on bootstrap and before auto-starting the server.

Fix:

1. **npx / bootstrap cache:** delete `~/.elpis-repomap/runtime` and trigger MCP again, or run `npm run build` inside `~/.elpis-repomap/runtime/node_modules/elpis-repomap`.
2. **Local clone:** set `REPOMAP_HOME` to your checkout and run `npm install && npm run build` there (section B above).

## Environment

| Variable | Default |
|----------|---------|
| `REPOMAP_HOME` | Monorepo root when developing; else bootstrap cache |
| `REPOMAP_WORKSPACE` | `process.cwd()` |
| `REPOMAP_URL` | `http://127.0.0.1:8083` |

If nothing listens on 8083, MCP starts `node server.js` automatically.

## Test (monorepo)

```bash
npm run mcp:test
```