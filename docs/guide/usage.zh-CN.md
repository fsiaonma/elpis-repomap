# 使用指南

在本地或 Cursor 里跑 **elpis-repomap** 的完整步骤：安装、配置模型 key、可选 GitHub token，以及 MCP 工具说明。

- 英文版：[usage.en.md](./usage.en.md)
- 在线阅读：<https://fsiaonma.github.io/elpis-repomap/guide/>

## 你需要什么

- **Node.js** 22.12 或更高
- **git**（分析 GitHub 地址时用于克隆）
- 不需要数据库或 Docker

不配模型 API key 时，技术栈、目录、模块依赖、启动指南仍可用，代码不离开本机。架构图与核心业务流程需要 key。

## 方式一：Web 界面（`npm start`）

```bash
git clone https://github.com/fsiaonma/elpis-repomap.git
cd elpis-repomap && npm install
npm start
```

浏览器打开 <http://127.0.0.1:8080>，点 **New analysis**（新建分析），填 **GitHub 仓库 URL** 或 **本机目录路径**（只需一项）。

### 配置模型 key

```bash
cp config/config.local.example.js config/config.local.js
```

编辑 `config/config.local.js`，填入 `apiKey`。改完后**重启** `npm start`。

默认对接[阿里云百炼 DashScope](https://bailian.console.aliyun.com/) 的 OpenAI 兼容接口，模型为 `qwen4-max`（可在同文件里改 `model`）。任意 OpenAI 兼容服务均可：在同一模型条目设置 `baseURL`、`model`、`apiKey`。

示例（仅结构，请换成你自己的 key）：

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

`config/config.local.js` 已被 git 忽略，不会提交到仓库，也不会写进报告或日志。

### 私有 GitHub 仓库（可选）

在同一文件取消注释并填写 token，只交给 `git`，不进报告：

```javascript
  repomap: {
    github: { token: 'ghp_your-token-here' },
  },
```

### 配置写在哪

| 你怎么跑 | `config.local.js` 位置 |
|----------|-------------------------|
| 本仓库里 `npm start` | `<克隆目录>/config/config.local.js` |
| Cursor MCP + `npx`（默认） | `~/.elpis-repomap/runtime/node_modules/elpis-repomap/config/config.local.js` |
| Cursor MCP + 本地克隆 + `REPOMAP_HOME` | `<REPOMAP_HOME>/config/config.local.js` |

用 MCP 时，若希望**只维护克隆里这一份**，在 `.cursor/mcp.json` 里设置 `REPOMAP_HOME` 指向你的 checkout，并让 Agent 通过 `repomap_configure` 写入该路径下的配置（见下文）。

## 方式二：Cursor / Codex（MCP）

与 Web 相同的完整分析；报告完成后可在对话里查依赖、启动步骤和 claims。详见仓库 [mcp/README.md](https://github.com/fsiaonma/elpis-repomap/blob/main/mcp/README.md)。

### A. 仅用 npx（不必写本机路径）

`.cursor/mcp.json`：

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

首次运行会把服务端安装到 `~/.elpis-repomap/runtime`（可能需要几分钟）。

### B. 本地克隆（固定仓库版本）

先在本仓库执行 `npm install && npm run build`，再配置：

```json
{
  "mcpServers": {
    "elpis-repomap": {
      "command": "node",
      "args": ["/绝对路径/elpis-repomap/mcp/index.js"],
      "env": {
        "REPOMAP_HOME": "/绝对路径/elpis-repomap",
        "REPOMAP_WORKSPACE": "${workspaceFolder}"
      }
    }
  }
}
```

### 检查与保存模型 key

在 Cursor 里对 Agent 说：**检查一下 repomap 配置**，或让它调用 MCP 工具 **`repomap_config_status`**。

- 若未配置：在对话里粘贴百炼（或其它兼容服务）的 API key，Agent 应调用 **`repomap_configure`** 写入本机 `config.local.js`，无需手抄到 `~/.elpis-repomap`。
- 也可在 `mcp.json` 的 `env` 里设置 `REPOMAP_LLM_API_KEY`（及可选的 `REPOMAP_LLM_MODEL`），跳过对话配置。

### MCP 工具一览

| 工具 | 作用 |
|------|------|
| `repomap_config_status` | 是否已配置模型 key |
| `repomap_configure` | 保存用户提供的 API key |
| `repomap_analyze` | 开始分析；可加 `wait: true` 等待结束 |
| `repomap_status` | 查询进度；含 `reportUrl` |
| `repomap_cancel` | 取消进行中的任务 |
| `repomap_deps` | 单个文件的 import 入/出 |
| `repomap_setup` | 启动指南 |
| `repomap_find_claims` | 搜索报告中的 claims |

在浏览器打开 **`reportUrl`** 可查看完整交互报告。若 8080 无服务，MCP 会自动启动 `node server.js`。

### 报告页空白

多半是前端 bundle 未正确构建。npx 用户可删除 `~/.elpis-repomap/runtime` 后重试 MCP，或在 runtime 目录内对 `elpis-repomap` 执行 `npm run build`。本地克隆用户对 `REPOMAP_HOME` 执行 `npm run build`。

## 数据会离开本机吗

- **无 key：** 不发送代码给模型；分析 GitHub 时仅有 `git` 联网。
- **有 key：** 模型要求阅读的代码片段发往你在 `config.local.js` 里配置的服务；报告页会写明服务名称。第二种语言的译文会把模型写下的句子（非整个文件）再发同一服务一次。
- 服务默认只监听 **127.0.0.1**。要对局域网开放需设置环境变量 `IP`，并按要求配置 `repomap.localRoots`。
- `.env`、私钥等敏感路径不会进入快照。

## 导出与分享

```bash
npm run export -- <分析 id>
npm run export -- --gallery <id> <id> …
```

画廊中的报告与工具写出时 **逐字节一致**，见[案例画廊](https://fsiaonma.github.io/elpis-repomap/gallery/)。

## 相关链接

- [官网首页](https://fsiaonma.github.io/elpis-repomap/)
- [GitHub 仓库](https://github.com/fsiaonma/elpis-repomap)
- [elpis 框架文档](https://fsiaonma.github.io/elpis/)