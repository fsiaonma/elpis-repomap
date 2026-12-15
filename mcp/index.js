#!/usr/bin/env node
/**
 * elpis-repomap MCP server (stdio).
 *
 * Env:
 *   REPOMAP_HOME       path to elpis-repomap checkout (default: repo root above mcp/)
 *   REPOMAP_WORKSPACE  project directory to analyse (default: process.cwd())
 *   REPOMAP_URL        e.g. http://127.0.0.1:8080 — if set, auto-start is skipped when reachable
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { analyzeProject, cancelFor, loadReport, statusOf } from './lib/analysis.js';
import { configureFromDialog, getConfigStatus } from './lib/local-config.js';
import { fileDependencies, findClaims, setupGuide } from './lib/report-query.js';

const mcp = new McpServer({ name: 'elpis-repomap', version: '0.1.1' });

function textResult(obj) {
  return {
    content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }],
  };
}

mcp.registerTool(
  'repomap_config_status',
  {
    description:
      'Check whether a model API key is configured for architecture and flow analysis. ' +
      'If not configured, ask the user in chat for their key (e.g. DashScope 百炼 API key), then call repomap_configure — do not tell them to copy config files manually.',
    inputSchema: {},
  },
  async () => {
    try {
      return textResult(await getConfigStatus());
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

mcp.registerTool(
  'repomap_configure',
  {
    description:
      'Save the user-provided LLM API key to the local elpis-repomap config on this machine (config.local.js). ' +
      'Call after the user pastes their key in the dialog. The key is not echoed in the response.',
    inputSchema: {
      api_key: z.string().describe('LLM API key from the user (e.g. DashScope sk-...).'),
      model: z
        .string()
        .optional()
        .describe('Optional model id, e.g. qwen4-max. Defaults to framework default if omitted.'),
      github_token: z.string().optional().describe('Optional GitHub token for private repositories.'),
    },
  },
  async (args) => {
    try {
      return textResult(
        await configureFromDialog({
          apiKey: args.api_key,
          model: args.model,
          github_token: args.github_token,
        }),
      );
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

mcp.registerTool(
  'repomap_analyze',
  {
    description:
      'Start a full elpis-repomap analysis of a project (same pipeline as the web UI). ' +
      'Uses the workspace path or an explicit path. Spawns the local repomap server on 127.0.0.1 if needed. ' +
      'Returns analysisId and reportUrl; use repomap_status to poll. Does not run commands inside the analysed repo. ' +
      'If the user wants architecture/flow diagrams, call repomap_config_status first and repomap_configure when needed.',
    inputSchema: {
      project_path: z
        .string()
        .optional()
        .describe('Absolute or relative path to the repository root. Defaults to REPOMAP_WORKSPACE or cwd.'),
      language: z.enum(['en', 'zh']).optional().describe('Report language (default en).'),
      wait: z
        .boolean()
        .optional()
        .describe('If true, block until analysis finishes or wait_timeout_seconds elapses.'),
      wait_timeout_seconds: z.number().int().min(30).max(3600).optional(),
    },
  },
  async (args) => {
    try {
      const result = await analyzeProject({
        projectPath: args.project_path,
        language: args.language,
        wait: args.wait === true,
        waitTimeoutSeconds: args.wait_timeout_seconds,
      });
      return textResult(result);
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

mcp.registerTool(
  'repomap_status',
  {
    description: 'Poll an analysis started by repomap_analyze. Omits analysis_id to use the last analysis for this workspace.',
    inputSchema: {
      analysis_id: z.string().optional(),
      project_path: z.string().optional(),
    },
  },
  async (args) => {
    try {
      return textResult(await statusOf(args.analysis_id, args.project_path));
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

mcp.registerTool(
  'repomap_cancel',
  {
    description: 'Cancel a running analysis. Keeps partial results produced so far.',
    inputSchema: {
      analysis_id: z.string().optional(),
      project_path: z.string().optional(),
    },
  },
  async (args) => {
    try {
      return textResult(await cancelFor(args.analysis_id, args.project_path));
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

mcp.registerTool(
  'repomap_deps',
  {
    description:
      'Query module import edges for one file from the finished report dependency graph (static, with line citations).',
    inputSchema: {
      file: z.string().describe('Path relative to repository root, e.g. src/main.ts'),
      direction: z.enum(['in', 'out', 'both']).optional(),
      analysis_id: z.string().optional(),
      project_path: z.string().optional(),
    },
  },
  async (args) => {
    try {
      const report = await loadReport(args.analysis_id, args.project_path);
      return textResult(fileDependencies(report, args.file, args.direction ?? 'both'));
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

mcp.registerTool(
  'repomap_setup',
  {
    description: 'Read the setup guide section from a finished report (commands traced to manifest lines).',
    inputSchema: {
      analysis_id: z.string().optional(),
      project_path: z.string().optional(),
    },
  },
  async (args) => {
    try {
      const report = await loadReport(args.analysis_id, args.project_path);
      return textResult(setupGuide(report));
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

mcp.registerTool(
  'repomap_find_claims',
  {
    description: 'Search report claims by substring (stack, dependencies, architecture, flows). Returns text and evidence snippets.',
    inputSchema: {
      query: z.string(),
      limit: z.number().int().min(1).max(50).optional(),
      analysis_id: z.string().optional(),
      project_path: z.string().optional(),
    },
  },
  async (args) => {
    try {
      const report = await loadReport(args.analysis_id, args.project_path);
      return textResult(findClaims(report, args.query, args.limit ?? 20));
    } catch (error) {
      return textResult({ error: error.message || String(error) });
    }
  },
);

const transport = new StdioServerTransport();
await mcp.connect(transport);