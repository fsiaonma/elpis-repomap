import { execFile } from 'node:child_process';
import { constants as fsConstants, promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { AnalysisMeta, AnalysisStore } from '../modules/analysis/analysis.store';
import {
  buildKnowledgeHtml,
  knowledgePdfFilename,
  type KnowledgeExtraFile,
  type KnowledgeLanguage,
  type KnowledgeRun,
  type KnowledgeSnapshotInfo,
} from './knowledge-html';

const execFileAsync = promisify(execFile);

const MAX_EXTRA_FILE_BYTES = 40 * 1024;
const MAX_TOTAL_EXTRA_BYTES = 320 * 1024;
const MAX_EXTRA_FILES = 40;
const CHROME_TIMEOUT_MS = 90_000;

export class PdfExportError extends Error {
  constructor(
    public readonly code: 'CHROME_NOT_FOUND' | 'PDF_RENDER_FAILED' | 'REPORT_MISSING',
    message: string,
  ) {
    super(message);
  }
}

const EXCLUDED_PATH_PATTERNS = [
  /(^|\/)\.env($|\.)/i,
  /(^|\/)config\.local\./i,
  /\.(pem|key|p12|pfx|crt|jks|keystore)$/i,
  /(^|\/)(id_rsa|id_ed25519|secrets?\.)/i,
  /(^|\/)(node_modules|vendor|dist|build|coverage|\.git|\.next|docs\/gallery)\//i,
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|go\.sum)$/i,
];

const DOC_PATTERNS = [
  /^readme(\.[a-z0-9_-]+)?\.(md|markdown|txt)$/i,
  /^(deploy|deployment|contributing|architecture|design|guide|overview|changelog|security)(\.[a-z0-9_-]+)?\.(md|markdown)$/i,
  /^docs\/.+\.(md|markdown)$/i,
];

const CONFIG_PATTERNS = [
  /^(package\.json|tsconfig(\.[a-z0-9_-]+)?\.json|pyproject\.toml|requirements(\.[a-z0-9_-]+)?\.txt|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|Makefile|Dockerfile(\.[a-z0-9_-]+)?|docker-compose(\.[a-z0-9_-]+)?\.ya?ml)$/i,
  /^\.github\/workflows\/.+\.ya?ml$/i,
  /^config\/config\.default\.(js|cjs|mjs|ts|json|ya?ml)$/i,
  /^[a-z0-9_.-]+\.config\.(js|cjs|mjs|ts)$/i,
];

function classifyExtraFile(relPath: string): { category: 'doc' | 'config'; priority: number } | null {
  if (EXCLUDED_PATH_PATTERNS.some((re) => re.test(relPath))) return null;
  for (let i = 0; i < DOC_PATTERNS.length; i += 1) {
    if (DOC_PATTERNS[i]!.test(relPath)) {
      return { category: 'doc', priority: i * 10 };
    }
  }
  for (let i = 0; i < CONFIG_PATTERNS.length; i += 1) {
    if (CONFIG_PATTERNS[i]!.test(relPath)) {
      return { category: 'config', priority: 100 + i * 10 };
    }
  }
  return null;
}

export async function collectSnapshotExtras(snapshotDir: string): Promise<{
  snapshot: KnowledgeSnapshotInfo | null;
  extraFiles: KnowledgeExtraFile[];
}> {
  let raw: string;
  try {
    raw = await fs.readFile(path.join(snapshotDir, 'snapshot.json'), 'utf-8');
  } catch {
    return { snapshot: null, extraFiles: [] };
  }

  let snapshot: KnowledgeSnapshotInfo;
  try {
    snapshot = JSON.parse(raw) as KnowledgeSnapshotInfo;
  } catch {
    return { snapshot: null, extraFiles: [] };
  }

  const filesRoot = path.resolve(snapshotDir, 'files');
  const candidates: Array<{ path: string; lines?: number; size: number; category: 'doc' | 'config'; priority: number }> = [];

  for (const entry of snapshot.files ?? []) {
    if (entry.kind && entry.kind !== 'text') continue;
    const rel = String(entry.path || '').replaceAll('\\', '/');
    if (!rel || rel.startsWith('/') || rel.includes('..')) continue;
    const match = classifyExtraFile(rel);
    if (!match) continue;
    candidates.push({
      path: rel,
      lines: entry.lines,
      size: Number(entry.size) || 0,
      category: match.category,
      priority: match.priority,
    });
  }

  candidates.sort((a, b) => a.priority - b.priority || a.path.localeCompare(b.path));

  const extraFiles: KnowledgeExtraFile[] = [];
  let totalBytes = 0;

  for (const c of candidates) {
    if (extraFiles.length >= MAX_EXTRA_FILES || totalBytes >= MAX_TOTAL_EXTRA_BYTES) break;
    const abs = path.resolve(filesRoot, c.path);
    if (!abs.startsWith(filesRoot + path.sep)) continue;
    try {
      const buf = await fs.readFile(abs);
      if (buf.includes(0)) continue; // skip accidental binary
      const remaining = MAX_TOTAL_EXTRA_BYTES - totalBytes;
      const limit = Math.min(MAX_EXTRA_FILE_BYTES, remaining);
      const truncated = buf.byteLength > limit;
      const slice = truncated ? buf.subarray(0, limit) : buf;
      const content = slice.toString('utf-8') + (truncated ? '\n\n... [truncated]' : '');
      totalBytes += slice.byteLength;
      extraFiles.push({
        path: c.path,
        category: c.category,
        lines: c.lines,
        size: buf.byteLength,
        truncated,
        content,
      });
    } catch {
      // Skip unreadable file
    }
  }

  return { snapshot, extraFiles };
}

export function extractRunIds(report: Record<string, any>): string[] {
  const ids = new Set<string>();
  const archId = report?.sections?.architecture?.data?.run?.runId;
  if (typeof archId === 'string' && archId) ids.add(archId);
  const flowsId = report?.sections?.flows?.data?.run?.runId;
  if (typeof flowsId === 'string' && flowsId) ids.add(flowsId);
  for (const trans of Object.values(report?.translations ?? {}) as any[]) {
    const tid = trans?.run?.runId;
    if (typeof tid === 'string' && tid) ids.add(tid);
  }
  return Array.from(ids);
}

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath, fsConstants.X_OK);
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

export async function findChromeExecutable(): Promise<string | null> {
  const envPath = process.env.CHROME_PATH?.trim();
  if (envPath && (await isExecutable(envPath))) {
    return envPath;
  }

  const candidates =
    process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
        ]
      : process.platform === 'win32'
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/snap/bin/chromium',
          ];

  for (const candidate of candidates) {
    if (await isExecutable(candidate)) {
      return candidate;
    }
  }

  // Look up installed browsers directly, without starting a shell or a locator process.
  if (process.platform !== 'win32') {
    for (const cmd of ['google-chrome', 'chromium', 'chromium-browser']) {
      for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
        if (!path.isAbsolute(dir)) continue;
        const candidate = path.join(dir, cmd);
        if (await isExecutable(candidate)) return candidate;
      }
    }
  }

  return null;
}

export async function renderHtmlToPdf(html: string): Promise<Buffer> {
  const chrome = await findChromeExecutable();
  if (!chrome) {
    throw new PdfExportError(
      'CHROME_NOT_FOUND',
      'Chrome/Chromium was not found on this machine. Set CHROME_PATH or use browser print to save as PDF.',
    );
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-pdf-'));
  const htmlFile = path.join(tmpDir, 'report.html');
  const pdfFile = path.join(tmpDir, 'report.pdf');

  try {
    await fs.writeFile(htmlFile, html, 'utf-8');
    const args = [
      '--headless',
      '--disable-gpu',
      `--user-data-dir=${path.join(tmpDir, 'profile')}`,
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-pdf-header-footer',
      `--print-to-pdf=${pdfFile}`,
      pathToFileURL(htmlFile).href,
    ];
    await execFileAsync(chrome, args, { timeout: CHROME_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 });
    return await fs.readFile(pdfFile);
  } catch (error) {
    if (error instanceof PdfExportError) throw error;
    const msg = error instanceof Error ? error.message : String(error);
    throw new PdfExportError('PDF_RENDER_FAILED', `Failed to render PDF with headless browser: ${msg}`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function generateAnalysisPdf(
  store: AnalysisStore,
  id: string,
  meta: AnalysisMeta,
  report: Record<string, any>,
  language?: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const runIds = extractRunIds(report);
  const runs: KnowledgeRun[] = [];
  for (const runId of runIds) {
    const run = await store.getRun(id, runId).catch(() => null);
    if (run) {
      runs.push({
        runId: run.runId,
        agentName: run.agentName,
        output: run.output,
      });
    }
  }

  const { snapshot, extraFiles } = await collectSnapshotExtras(store.snapshotDir(id));
  const resolvedLang: KnowledgeLanguage = language === 'zh' ? 'zh' : language === 'en' ? 'en' : report.language === 'zh' ? 'zh' : 'en';
  const html = buildKnowledgeHtml({
    meta,
    report,
    runs,
    snapshot,
    extraFiles,
    language: resolvedLang,
  });
  const buffer = await renderHtmlToPdf(html);
  const filename = knowledgePdfFilename(String(report?.repo?.name || meta.repoName || id), report?.repo?.commit || meta.commit);
  return { buffer, filename };
}
