import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/**
 * Static export (`npm run export`, scripts/export.js): a finished analysis
 * as a directory of files that any static host can serve. No server is
 * needed to read it: the page loads `meta.json`, `report.json` and
 * `runs/<runId>.json` from its own directory.
 *
 * `report.json` and the run records are copied byte for byte. What the tool
 * wrote is what is published (sdd/part1-mvp/spec.md §9, item 10).
 */

/** The address the built pages expect their files at. An export can lie anywhere, so it is replaced. */
const BUILD_BASE = '/dist/prod/';
/** Set by the exported page before any script runs: the address of the built files. */
const BASE_GLOBAL = 'window.__REPOMAP_BASE__';

const ID_PATTERN = /^\d{8}-\d{6}-[0-9a-f]{6}$/;
const RUN_FILE_PATTERN = /^[A-Za-z0-9_-]{1,80}\.json$/;

export class ExportError extends Error {}

/**
 * In built JavaScript, every string that starts with the build's address
 * becomes the base set by the page plus the rest of the string. The space
 * in front keeps it apart from a keyword: minified code has `return\`…\``.
 */
export function rewriteScriptBase(source: string): string {
  const rewritten = source.replaceAll(/([`'"])\/dist\/prod\//g, ` ${BASE_GLOBAL}+$1`);
  if (rewritten.includes(BUILD_BASE)) {
    throw new ExportError(`A built script refers to ${BUILD_BASE} in a form the export does not know how to rewrite.`);
  }
  return rewritten;
}

/** In built CSS, which lies in `css/`, files of the build are one directory up. */
export function rewriteStyleBase(source: string): string {
  const rewritten = source.replaceAll(/url\((["']?)\/dist\/prod\//g, 'url($1../');
  if (rewritten.includes(BUILD_BASE)) {
    throw new ExportError(`A built style sheet refers to ${BUILD_BASE} in a form the export does not know how to rewrite.`);
  }
  return rewritten;
}

/** The style sheets and scripts a built page template loads, relative to the build directory. */
export function templateAssets(template: string): { css: string[]; js: string[] } {
  const collect = (pattern: RegExp): string[] => [...template.matchAll(pattern)].map((match) => match[1]!);
  return {
    css: collect(/<link rel="stylesheet" href="\/dist\/prod\/([^"]+)">/g),
    js: collect(/<script type="module" src="\/dist\/prod\/([^"]+)"/g),
  };
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/** JSON that can sit inside a `<script>` element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export interface PageOptions {
  title: string;
  /** Where the built files are, relative to the page, ending with `/`. */
  appBase: string;
  css: string[];
  js: string[];
  id: string;
  /** Address of the list of reports, relative to the page. */
  indexUrl?: string;
}

/** The page of one exported report. */
export function renderPage(options: PageOptions): string {
  const { appBase } = options;
  const exported = { id: options.id, ...(options.indexUrl !== undefined ? { indexUrl: options.indexUrl } : {}) };
  return [
    '<!DOCTYPE html>',
    '<html class="dark">',
    '<head>',
    '\t<meta charset="utf-8">',
    '\t<meta name="viewport" content="width=device-width, initial-scale=1">',
    `\t<title>${escapeHtml(options.title)}</title>`,
    `\t<link rel="stylesheet" href="${appBase}normalize.css">`,
    ...options.css.map((file) => `\t<link rel="stylesheet" href="${appBase}${file}">`),
    '\t<script>',
    // A full address: the built scripts resolve it from their own location, not from the page's.
    `\t\t${BASE_GLOBAL} = new URL(${scriptJson(appBase)}, document.baseURI).href;`,
    `\t\twindow.__REPOMAP_STATIC__ = ${scriptJson(exported)};`,
    '\t\twindow.options = { locale: "en" };',
    '\t</script>',
    '</head>',
    '<body style="margin: 0;">',
    '\t<div id="root"></div>',
    ...options.js.map((file) => `\t<script type="module" src="${appBase}${file}" crossorigin></script>`),
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** What the export reads from a stored analysis. */
interface StoredMeta {
  id: string;
  input: string;
  repoName: string;
  source: 'github' | 'local';
  language?: string;
  commit: string | null;
  dirty: boolean | null;
  status: string;
  createdAt: string;
  updatedAt?: string;
}

interface StoredReport {
  id: string;
  repo: { source: string; name: string; commit: string | null; url?: string };
  stats: {
    claims: { static: number; inferred: number; verified: number };
    rejected: number;
    durationMs?: number;
    usage?: { totalTokens?: number };
  };
}

/** One report in a gallery. Kept in `gallery.json` so that reports can be added one at a time. */
export interface GalleryEntry {
  /** Directory of the report inside the gallery. */
  slug: string;
  id: string;
  name: string;
  /** Address of the repository, for reports of GitHub repositories. */
  url?: string;
  commit: string | null;
  language: string;
  /**
   * The programming language most of the repository is written in, as the stack part of the report has it.
   * Tells apart two repositories of one project, such as its Python and its JavaScript version.
   */
  codeLanguage?: string;
  analysedAt: string;
  claims: { static: number; inferred: number };
  rejected: number;
  tokens?: number;
  seconds?: number;
  /** SHA-256 of `report.json`, as the tool wrote it. */
  reportSha256: string;
}

/** The directory name of a report in a gallery: `owner-repo` for GitHub, the directory name otherwise. */
export function slugOf(name: string): string {
  const slug = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/g, '-')
    .replaceAll(/^[-.]+|[-.]+$/g, '');
  return slug === '' ? 'report' : slug;
}

async function readJson<T>(file: string, what: string): Promise<T> {
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf-8');
  } catch {
    throw new ExportError(`${what} was not found: ${file}`);
  }
  return JSON.parse(raw) as T;
}

export interface ExportOptions {
  /** Root of the runtime data: holds `analyses/<id>/`. */
  dataDir: string;
  id: string;
  /** Directory to write the report into. Replaced when it exists. */
  outDir: string;
  /** Where the built files are, relative to `outDir`, ending with `/`. */
  appBase: string;
  /** The built page template: `app/public/dist/entry.static.tpl`. */
  template: string;
  indexUrl?: string;
}

/**
 * Write one report: the page, `meta.json`, `report.json` and `runs/`.
 * Only finished analyses are exported; a report that is still being written
 * is not something to publish.
 */
/** The programming language with the largest share in the stack part of a report; undefined when that part has none. */
export function mainCodeLanguage(report: unknown): string | undefined {
  const languages = (report as { sections?: { stack?: { data?: { languages?: unknown } } } })?.sections?.stack?.data?.languages;
  if (!Array.isArray(languages)) return undefined;
  let best: { name: string; share: number } | undefined;
  for (const language of languages as Array<{ name?: unknown; type?: unknown; share?: unknown }>) {
    if (language.type !== 'programming' || typeof language.name !== 'string' || typeof language.share !== 'number') continue;
    if (best === undefined || language.share > best.share) best = { name: language.name, share: language.share };
  }
  return best?.name;
}

export async function exportReport(options: ExportOptions): Promise<GalleryEntry> {
  if (!ID_PATTERN.test(options.id)) {
    throw new ExportError(`Not an analysis id: ${options.id}`);
  }
  const source = path.join(options.dataDir, 'analyses', options.id);
  const meta = await readJson<StoredMeta>(path.join(source, 'meta.json'), `Analysis ${options.id}`);
  if (meta.status !== 'done') {
    throw new ExportError(`Analysis ${options.id} is ${meta.status}. Only finished analyses can be exported.`);
  }
  const reportFile = path.join(source, 'report.json');
  const report = await readJson<StoredReport>(reportFile, `The report of analysis ${options.id}`);
  const reportBytes = await fs.readFile(reportFile);

  const assets = templateAssets(options.template);
  if (assets.js.length === 0) {
    throw new ExportError('The built page template lists no script. Run `npm run build:web` first.');
  }

  await fs.rm(options.outDir, { recursive: true, force: true });
  await fs.mkdir(options.outDir, { recursive: true });
  await fs.writeFile(path.join(options.outDir, 'report.json'), reportBytes);
  await fs.writeFile(path.join(options.outDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);

  const runsDir = path.join(source, 'runs');
  const runs = (await fs.readdir(runsDir).catch(() => [] as string[])).filter((name) => RUN_FILE_PATTERN.test(name)).sort();
  if (runs.length > 0) {
    await fs.mkdir(path.join(options.outDir, 'runs'));
    for (const name of runs) {
      await fs.copyFile(path.join(runsDir, name), path.join(options.outDir, 'runs', name));
    }
  }

  await fs.writeFile(
    path.join(options.outDir, 'index.html'),
    renderPage({
      title: `${report.repo.name} · elpis-repomap`,
      appBase: options.appBase,
      css: assets.css,
      js: assets.js,
      id: options.id,
      ...(options.indexUrl !== undefined ? { indexUrl: options.indexUrl } : {}),
    }),
  );

  const tokens = report.stats.usage?.totalTokens;
  const codeLanguage = mainCodeLanguage(report);
  return {
    slug: slugOf(report.repo.name),
    id: options.id,
    name: report.repo.name,
    ...(report.repo.url !== undefined ? { url: report.repo.url } : {}),
    commit: report.repo.commit,
    language: meta.language ?? 'en',
    ...(codeLanguage !== undefined ? { codeLanguage } : {}),
    analysedAt: meta.createdAt,
    claims: { static: report.stats.claims.static, inferred: report.stats.claims.inferred },
    rejected: report.stats.rejected,
    ...(tokens !== undefined && tokens > 0 ? { tokens } : {}),
    ...(report.stats.durationMs !== undefined ? { seconds: Math.round(report.stats.durationMs / 1000) } : {}),
    reportSha256: createHash('sha256').update(reportBytes).digest('hex'),
  };
}

/**
 * Copy the built pages (`app/public/dist/prod`) to `appDir`, with their
 * addresses made relative, plus the style sheet the pages start from.
 */
export async function copyApp(buildDir: string, normalizeCss: string, appDir: string): Promise<void> {
  await fs.rm(appDir, { recursive: true, force: true });
  await fs.mkdir(appDir, { recursive: true });
  const copy = async (relative: string): Promise<void> => {
    const from = path.join(buildDir, relative);
    const to = path.join(appDir, relative);
    for (const entry of await fs.readdir(from, { withFileTypes: true })) {
      const name = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        await fs.mkdir(path.join(to, entry.name), { recursive: true });
        await copy(name);
      } else if (entry.name.endsWith('.js')) {
        await fs.writeFile(path.join(to, entry.name), rewriteScriptBase(await fs.readFile(path.join(from, entry.name), 'utf-8')));
      } else if (entry.name.endsWith('.css')) {
        await fs.writeFile(path.join(to, entry.name), rewriteStyleBase(await fs.readFile(path.join(from, entry.name), 'utf-8')));
      } else if (entry.isFile()) {
        await fs.copyFile(path.join(from, entry.name), path.join(to, entry.name));
      }
    }
  };
  await copy('');
  await fs.copyFile(normalizeCss, path.join(appDir, 'normalize.css'));
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

/** The list of reports of a gallery: plain HTML, no script. */
export function renderIndex(entries: readonly GalleryEntry[]): string {
  const cards = entries.map((entry) => {
    const commit = entry.commit ? entry.commit.slice(0, 7) : '';
    const repository =
      entry.url !== undefined
        ? `<a href="${escapeHtml(entry.url)}${entry.commit ? `/tree/${escapeHtml(entry.commit)}` : ''}" rel="noopener noreferrer">${escapeHtml(entry.url.replace(/^https?:\/\//, ''))}${commit ? ` @ ${commit}` : ''}</a>`
        : `local directory${commit ? ` @ ${commit}` : ''}`;
    const facts = [
      `<span><b>${formatNumber(entry.claims.static)}</b> static</span>`,
      `<span><b>${formatNumber(entry.claims.inferred)}</b> inferred</span>`,
      `<span><b>${formatNumber(entry.rejected)}</b> rejected</span>`,
      ...(entry.tokens !== undefined ? [`<span><b>${formatNumber(entry.tokens)}</b> tokens</span>`] : []),
      ...(entry.seconds !== undefined ? [`<span><b>${formatNumber(entry.seconds)}</b> s</span>`] : []),
    ];
    return [
      '\t\t<li class="card">',
      `\t\t\t<a class="name" href="${escapeHtml(entry.slug)}/">${escapeHtml(entry.name)}</a>${entry.codeLanguage !== undefined ? ` <span class="lang">${escapeHtml(entry.codeLanguage)}</span>` : ''}`,
      `\t\t\t<p class="repo">${repository}</p>`,
      `\t\t\t<p class="facts">${facts.join('')}</p>`,
      `\t\t\t<p class="made">Analysed ${escapeHtml(entry.analysedAt.slice(0, 10))} · <a href="${escapeHtml(entry.slug)}/report.json">report.json</a> <code title="SHA-256 of report.json">${entry.reportSha256.slice(0, 12)}</code></p>`,
      '\t\t</li>',
    ].join('\n');
  });
  return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Gallery · elpis-repomap</title>
	<style>
		body { margin: 0; background: #141414; color: #e5eaf3; font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
		main { max-width: 960px; margin: 0 auto; padding: 48px 24px 64px; }
		h1 { margin: 0 0 8px; font-size: 28px; }
		a { color: #409eff; text-decoration: none; }
		a:hover { text-decoration: underline; }
		.lead { margin: 0 0 32px; color: #a3a6ad; max-width: 720px; }
		ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
		.card { border: 1px solid #414243; border-radius: 8px; padding: 16px 18px; background: #1d1e1f; }
		.name { font-size: 18px; font-weight: 600; }
		.lang { margin-left: 6px; padding: 1px 8px; border: 1px solid #414243; border-radius: 10px; font-size: 12px; color: #a3a6ad; white-space: nowrap; vertical-align: 2px; }
		.repo, .made { margin: 4px 0 0; font-size: 13px; color: #a3a6ad; }
		.repo a { color: #a3a6ad; }
		.facts { margin: 12px 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: #a3a6ad; }
		.facts b { color: #e5eaf3; font-weight: 600; }
		code { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; color: #8d9095; }
		footer { margin-top: 40px; font-size: 13px; color: #8d9095; max-width: 720px; }
	</style>
</head>
<body>
	<main>
		<h1>elpis-repomap gallery</h1>
		<p class="lead">Onboarding reports of open-source repositories. In each one, every arrow of a diagram and every step of a flow cites lines of code; open a report and click one to see them. <b>static</b> conclusions were read from the code by a program, <b>inferred</b> ones were written by a model and their citations checked by a program.</p>
		<ul>
${cards.join('\n')}
		</ul>
		<footer>These reports were produced by <a href="https://github.com/fsiaonma/elpis-repomap">elpis-repomap</a> and are published as written: <code>report.json</code> in each directory is the file the tool wrote, byte for byte, and the code next to its name is the start of its SHA-256.</footer>
	</main>
</body>
</html>
`;
}

/** Fold new entries into the ones a gallery already has; a report of the same repository replaces the old one. */
export function mergeEntries(existing: readonly GalleryEntry[], added: readonly GalleryEntry[]): GalleryEntry[] {
  const bySlug = new Map(existing.map((entry) => [entry.slug, entry]));
  for (const entry of added) {
    bySlug.set(entry.slug, entry);
  }
  return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Files under `dir` that contain one of `secrets`. An export must hold none. */
export async function filesContaining(dir: string, secrets: readonly string[]): Promise<string[]> {
  const needles = secrets.filter((secret) => secret.length >= 8).map((secret) => Buffer.from(secret, 'utf-8'));
  const found: string[] = [];
  const walk = async (current: string): Promise<void> => {
    for (const entry of await fs.readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && needles.length > 0) {
        const content = await fs.readFile(full);
        if (needles.some((needle) => content.includes(needle))) {
          found.push(full);
        }
      }
    }
  };
  await walk(dir);
  return found.sort();
}
