// Where the report page and the replay page get their data.
//
// On the server they ask its interface. In a static export (scripts/export.js)
// there is no server: the page sets `window.__REPOMAP_STATIC__`, and the same
// data is read from the files that lie next to it: `meta.json`, `report.json`
// and `runs/<runId>.json`.

import $curl from '$elpisCommon/curl.js';

const exported = typeof window !== 'undefined' ? window.__REPOMAP_STATIC__ : undefined;

/** True on an exported page. Nothing can be started, stopped or listed there. */
export const isStatic = Boolean(exported);

/** What the export wrote about itself: `{ id, indexUrl? }`. Null on the server. */
export const staticInfo = exported || null;

const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

async function readJson(name) {
  try {
    const response = await fetch(name);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** One analysis and its report: `{ success, data: { meta, report } }`. */
export async function fetchAnalysis(id) {
  if (!isStatic) {
    return $curl({ method: 'get', url: `/api/proj/analysis/${encodeURIComponent(id)}` });
  }
  const [meta, report] = await Promise.all([readJson('meta.json'), readJson('report.json')]);
  return meta && report ? { success: true, data: { meta, report } } : { success: false };
}

/** What one agent run did, step by step: `{ success, data }`; `data` is null when no record was kept. */
export async function fetchRun(analysisId, runId) {
  if (!isStatic) {
    let res = null;
    if (typeof analysisId === 'string' && analysisId !== '') {
      res = await $curl({
        method: 'get',
        url: `/api/proj/analysis/${encodeURIComponent(analysisId)}/run/${encodeURIComponent(runId)}`,
      });
    }
    if (!res?.success || !res.data) {
      res = await $curl({ method: 'get', url: `/api/ai/trace/${encodeURIComponent(runId)}` });
    }
    return res;
  }
  if (!RUN_ID_PATTERN.test(runId)) {
    return { success: false };
  }
  const run = await readJson(`runs/${runId}.json`);
  return run ? { success: true, data: run } : { success: false };
}
