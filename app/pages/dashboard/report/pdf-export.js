import md5 from 'md5';
import { buildKnowledgeHtml, knowledgePdfFilename } from '../../../export/knowledge-html.ts';
import { fetchRun, isStatic } from './data-source.js';

const SIGN_KEY = 'klx05hb3n1c9ujp8uhxbs2ikkiowp212';

function signedHeaders() {
  const st = Date.now();
  const headers = { s_t: String(st), s_sign: md5(`${SIGN_KEY}_${st}`) };
  if (window.projKey) {
    headers.proj_key = window.projKey;
  }
  return headers;
}

function collectRunIds(report) {
  const ids = new Set();
  const archId = report?.sections?.architecture?.data?.run?.runId;
  if (typeof archId === 'string' && archId) ids.add(archId);
  const flowsId = report?.sections?.flows?.data?.run?.runId;
  if (typeof flowsId === 'string' && flowsId) ids.add(flowsId);
  for (const trans of Object.values(report?.translations ?? {})) {
    const tid = trans?.run?.runId;
    if (typeof tid === 'string' && tid) ids.add(tid);
  }
  return Array.from(ids);
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1500);
}

function printHtmlViaIframe(html, suggestedTitle) {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';

    const previousTitle = document.title;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.title = previousTitle;
      iframe.remove();
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          cleanup();
          reject(new Error('Could not open print frame.'));
          return;
        }
        document.title = suggestedTitle;
        win.addEventListener('afterprint', cleanup, { once: true });
        win.focus();
        win.print();
        // Safety cleanup in case the browser does not fire `afterprint`.
        setTimeout(cleanup, 60_000);
        resolve();
      } catch (error) {
        cleanup();
        reject(error);
      }
    };

    iframe.onerror = () => {
      cleanup();
      reject(new Error('Failed to load printable document.'));
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

/**
 * Export a RAG-friendly knowledge-base PDF for the current analysis.
 *
 * - On the local server: requests `GET /api/proj/analysis/:id/pdf` for a
 *   1-click `.pdf` download that also includes snapshot README/docs/configs.
 *   Falls back to browser print if headless Chrome is unavailable.
 * - On a static export (e.g. GitHub Pages): builds the same single-column
 *   HTML in-browser and opens the print dialog ("Save as PDF").
 */
export async function exportReportPdf({ id, meta, rawReport, language }) {
  const repoName = rawReport?.repo?.name || meta?.repoName || id;
  const commit = rawReport?.repo?.commit || meta?.commit || '';
  const filename = knowledgePdfFilename(repoName, commit);
  const lang = language === 'zh' ? 'zh' : 'en';

  let fallbackFromNoChrome = false;

  if (!isStatic && id) {
    const response = await fetch(`/api/proj/analysis/${encodeURIComponent(id)}/pdf?lang=${encodeURIComponent(lang)}`, {
      headers: signedHeaders(),
    });
    const contentType = response.headers.get('content-type') || '';
    if (response.ok && contentType.includes('application/pdf')) {
      const blob = await response.blob();
      triggerBlobDownload(blob, filename);
      return { mode: 'download', filename };
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // non-JSON error
    }
    if (payload?.errorCode === 'CHROME_NOT_FOUND') {
      fallbackFromNoChrome = true;
    } else {
      throw new Error(payload?.message || `PDF export failed (${response.status})`);
    }
  }

  const runIds = collectRunIds(rawReport);
  const runs = [];
  for (const runId of runIds) {
    const res = await fetchRun(id, runId).catch(() => null);
    if (res?.success && res.data) {
      runs.push({
        runId: res.data.runId || runId,
        agentName: res.data.agentName,
        output: res.data.output,
      });
    }
  }

  const html = buildKnowledgeHtml({
    meta,
    report: rawReport,
    runs,
    snapshot: null,
    extraFiles: [],
    language: lang,
  });
  await printHtmlViaIframe(html, filename.replace(/\.pdf$/i, ''));
  return { mode: 'print', filename, fallbackFromNoChrome };
}
