import path from 'node:path';
import { apiRequest } from './http.js';
import {
  lookupAnalysis,
  rememberAnalysis,
  reportPageUrl,
  workspaceRoot,
} from './config.js';
import { ensureServer } from './server-manager.js';
import { reportSummary } from './report-query.js';

/**
 * @param {string} baseUrl
 * @param {string} input GitHub URL or absolute local path
 * @param {'en' | 'zh'} language
 */
export async function startAnalysis(baseUrl, input, language = 'en') {
  const { status, data } = await apiRequest(baseUrl, 'POST', '/api/proj/analysis', {
    input,
    language,
  });
  if (status !== 200 || !data?.success) {
    throw new Error(data?.message || `Failed to start analysis (${status})`);
  }
  return data.data;
}

/**
 * @param {string} baseUrl
 * @param {string} analysisId
 */
export async function fetchAnalysis(baseUrl, analysisId) {
  const { status, data } = await apiRequest(baseUrl, 'GET', `/api/proj/analysis/${encodeURIComponent(analysisId)}`);
  if (status !== 200 || !data?.success) {
    throw new Error(data?.message || `Analysis not found (${status})`);
  }
  return data.data;
}

/**
 * @param {string} baseUrl
 * @param {string} analysisId
 */
export async function cancelAnalysis(baseUrl, analysisId) {
  const { status, data } = await apiRequest(baseUrl, 'POST', `/api/proj/analysis/${encodeURIComponent(analysisId)}/cancel`, {});
  if (status !== 200 || !data?.success) {
    throw new Error(data?.message || `Cancel failed (${status})`);
  }
  return data.data;
}

function resolveInput(projectPath) {
  const root = projectPath?.trim() ? path.resolve(projectPath) : workspaceRoot();
  return { input: root, workspaceKey: root };
}

/**
 * @param {string} baseUrl
 * @param {string} analysisId
 * @param {number} timeoutMs
 */
export async function waitForAnalysis(baseUrl, analysisId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const payload = await fetchAnalysis(baseUrl, analysisId);
    const meta = payload.meta;
    if (meta.status !== 'running') {
      return payload;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error(`Analysis ${analysisId} still running after ${Math.round(timeoutMs / 1000)}s`);
}

/**
 * @param {{ projectPath?: string, language?: string, wait?: boolean, waitTimeoutSeconds?: number }} options
 */
export async function analyzeProject(options = {}) {
  const { input, workspaceKey } = resolveInput(options.projectPath);
  const { baseUrl } = await ensureServer();
  const meta = await startAnalysis(baseUrl, input, options.language === 'zh' ? 'zh' : 'en');
  rememberAnalysis(workspaceKey, meta.id);

  if (options.wait) {
    const timeoutMs = (options.waitTimeoutSeconds ?? 900) * 1000;
    const payload = await waitForAnalysis(baseUrl, meta.id, timeoutMs);
    return formatAnalysisResult(payload.meta, payload.report);
  }

  return {
    analysisId: meta.id,
    status: meta.status,
    repoName: meta.repoName,
    reportUrl: reportPageUrl(meta.id),
    message: 'Analysis started. Call repomap_status to poll until status is done, then open reportUrl in a browser.',
  };
}

/**
 * @param {string} [analysisId]
 * @param {string} [projectPath]
 */
export async function statusOf(analysisId, projectPath) {
  const { baseUrl } = await ensureServer();
  const id = analysisId || lookupAnalysis(projectPath ? path.resolve(projectPath) : workspaceRoot());
  if (!id) {
    throw new Error('No analysis id. Run repomap_analyze first or pass analysis_id.');
  }
  const payload = await fetchAnalysis(baseUrl, id);
  return formatAnalysisResult(payload.meta, payload.report);
}

/**
 * @param {string} [analysisId]
 * @param {string} [projectPath]
 */
export async function cancelFor(analysisId, projectPath) {
  const { baseUrl } = await ensureServer();
  const id = analysisId || lookupAnalysis(projectPath ? path.resolve(projectPath) : workspaceRoot());
  if (!id) {
    throw new Error('No analysis id to cancel.');
  }
  return cancelAnalysis(baseUrl, id);
}

/**
 * @param {object} meta
 * @param {object} [report]
 */
function formatAnalysisResult(meta, report) {
  const out = {
    analysisId: meta.id,
    status: meta.status,
    stage: meta.stage,
    repoName: meta.repoName,
    input: meta.input,
    commit: meta.commit,
    dirty: meta.dirty,
    claims: meta.claims,
    reportUrl: reportPageUrl(meta.id),
    error: meta.error,
  };
  if (report && meta.status === 'done') {
    out.summary = reportSummary(report);
  }
  return out;
}

/**
 * @param {string} [analysisId]
 * @param {string} [projectPath]
 */
export async function loadReport(analysisId, projectPath) {
  const { baseUrl } = await ensureServer();
  const id = analysisId || lookupAnalysis(projectPath ? path.resolve(projectPath) : workspaceRoot());
  if (!id) {
    throw new Error('No analysis id. Run repomap_analyze and wait until done.');
  }
  const payload = await fetchAnalysis(baseUrl, id);
  if (payload.meta.status !== 'done') {
    throw new Error(`Report not ready (status: ${payload.meta.status}).`);
  }
  return payload.report;
}