import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function baseUrl() {
  const fromEnv = process.env.REPOMAP_URL?.trim();
  if (fromEnv) {
    return fromEnv.replace(/\/$/, '');
  }
  const port = process.env.REPOMAP_PORT?.trim() || '8083';
  return `http://127.0.0.1:${port}`;
}

export function parseBaseUrl(url) {
  const parsed = new URL(url);
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  return { hostname: parsed.hostname, port: Number(port) };
}

/** Workspace root for analyses (Cursor can set REPOMAP_WORKSPACE or use cwd). */
export function workspaceRoot() {
  const raw = process.env.REPOMAP_WORKSPACE?.trim();
  if (raw) {
    return path.resolve(raw);
  }
  return process.cwd();
}

export function stateFile() {
  const dir = process.env.REPOMAP_STATE_DIR?.trim() || path.join(os.homedir(), '.cache', 'elpis-repomap');
  return path.join(dir, 'mcp-state.json');
}

export function loadState() {
  const file = stateFile();
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { workspaces: {} };
    }
    throw error;
  }
}

export function saveState(state) {
  const file = stateFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
}

export function rememberAnalysis(workspacePath, analysisId) {
  const key = path.resolve(workspacePath);
  const state = loadState();
  state.workspaces ??= {};
  state.workspaces[key] = { analysisId, updatedAt: new Date().toISOString() };
  saveState(state);
}

export function lookupAnalysis(workspacePath) {
  const key = path.resolve(workspacePath);
  return loadState().workspaces?.[key]?.analysisId;
}

export function reportPageUrl(analysisId) {
  return `${baseUrl()}/view/dashboard/report?proj_key=workspace&id=${encodeURIComponent(analysisId)}`;
}