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

/** Dashboard entry must not be a top-level script on exported pages: it mounts the full app and breaks the static shell. */
const DASHBOARD_ENTRY_SCRIPT = /(?:^|\/)js\/entry\.dashboard-/;

/** The style sheets and scripts a built page template loads, relative to the build directory. */
export function templateAssets(template: string): { css: string[]; js: string[] } {
  const collect = (pattern: RegExp): string[] => [...template.matchAll(pattern)].map((match) => match[1]!);
  return {
    css: collect(/<link rel="stylesheet" href="\/dist\/prod\/([^"]+)">/g),
    js: collect(/<script type="module" src="\/dist\/prod\/([^"]+)"/g).filter((file) => !DASHBOARD_ENTRY_SCRIPT.test(file)),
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

/** Inline SVG favicon (same 32x32 mark as app/pages/common/brand.js). */
const FAVICON_HREF =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='32' y2='32' gradientUnits='userSpaceOnUse'%3E%3Cstop offset='0%25' stop-color='%234d8ff5'/%3E%3Cstop offset='100%25' stop-color='%238b7bff'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='8' fill='url(%23g)'/%3E%3Cpath d='M16 11v5M10.5 20.5V18a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5' fill='none' stroke='%23fff' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3Crect x='12.5' y='7' width='7' height='5' rx='1.6' fill='%23fff'/%3E%3Ccircle cx='10.5' cy='22' r='2.75' fill='%23fff'/%3E%3Ccircle cx='21.5' cy='22' r='2.75' fill='%23fff'/%3E%3C/svg%3E";

/** The white repo-map glyph drawn inside `.brand-mark` on the gallery index. */
const BRAND_GLYPH_SVG =
  '<svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 11v5M10.5 20.5V18a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12.5" y="7" width="7" height="5" rx="1.6" fill="#fff"/><circle cx="10.5" cy="22" r="2.75" fill="#fff"/><circle cx="21.5" cy="22" r="2.75" fill="#fff"/></svg>';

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
    `\t<link rel="icon" type="image/svg+xml" href="${FAVICON_HREF}">`,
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

function langClass(codeLanguage: string | undefined): string {
  if (codeLanguage === undefined) {
    return 'lang-default';
  }
  const known = new Set(['JavaScript', 'TypeScript', 'Python', 'Go', 'Java']);
  return known.has(codeLanguage) ? `lang-${codeLanguage}` : 'lang-default';
}

function galleryTotals(entries: readonly GalleryEntry[]): { reports: number; staticClaims: number; tokens: number } {
  let staticClaims = 0;
  let tokens = 0;
  for (const entry of entries) {
    staticClaims += entry.claims.static;
    tokens += entry.tokens ?? 0;
  }
  return { reports: entries.length, staticClaims, tokens };
}

/** `2026-12-08 10:00 UTC` from an ISO time; the text as it is when it is not one. */
function formatMoment(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : iso;
}

/** Text in both languages of the site; site.js shows the one in use. */
function bilingual(en: string, zh: string): string {
  return `<span data-lang="en">${en}</span><span data-lang="zh" hidden>${zh}</span>`;
}

/**
 * The list of reports of a gallery, newest first: the page the site's
 * "Live Demo" menu item opens. Plain HTML; site.js handles language only.
 */
export function renderIndex(entries: readonly GalleryEntry[]): string {
  const totals = galleryTotals(entries);
  const rows = [...entries]
    .sort((a, b) => b.analysedAt.localeCompare(a.analysedAt) || a.name.localeCompare(b.name))
    .map((entry) => {
      const slug = escapeHtml(entry.slug);
      const commit = entry.commit ? entry.commit.slice(0, 7) : '';
      const commitCell =
        entry.url !== undefined && entry.commit
          ? `<a href="${escapeHtml(entry.url)}/tree/${escapeHtml(entry.commit)}" rel="noopener noreferrer" title="${escapeHtml(entry.commit)}">${commit}</a>`
          : commit || '-';
      const langBadge =
        entry.codeLanguage !== undefined
          ? ` <span class="lang ${langClass(entry.codeLanguage)}">${escapeHtml(entry.codeLanguage)}</span>`
          : '';
      return [
        '\t\t\t\t\t\t<tr class="analysis-row">',
        `\t\t\t\t\t\t\t<td class="col-repo"><a class="name" href="${slug}/">${escapeHtml(entry.name)}</a>${langBadge}</td>`,
        `\t\t\t\t\t\t\t<td class="col-commit">${commitCell}</td>`,
        `\t\t\t\t\t\t\t<td class="col-status"><span class="status-pill" data-status="done">${bilingual('done', '已完成')}</span></td>`,
        `\t\t\t\t\t\t\t<td class="col-claims"><b>${formatNumber(entry.claims.static)}</b> static · <b>${formatNumber(entry.claims.inferred)}</b> inferred</td>`,
        `\t\t\t\t\t\t\t<td class="col-hash"><a href="${slug}/report.json" title="SHA-256 of report.json: ${escapeHtml(entry.reportSha256)}"><code>${escapeHtml(entry.reportSha256.slice(0, 12))}</code></a></td>`,
        `\t\t\t\t\t\t\t<td class="col-created"><time datetime="${escapeHtml(entry.analysedAt)}">${escapeHtml(formatMoment(entry.analysedAt))}</time></td>`,
        `\t\t\t\t\t\t\t<td class="col-actions"><a class="btn-open" href="${slug}/">${bilingual('Open', '打开')}</a></td>`,
        '\t\t\t\t\t\t</tr>',
      ].join('\n');
    });
  const body =
    rows.length > 0
      ? rows.join('\n')
      : `\t\t\t\t\t\t<tr class="table-empty"><td colspan="7">${bilingual('No reports yet.', '暂无报告。')}</td></tr>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Live Demo · elpis-repomap</title>
	<meta name="description" content="Onboarding reports of open-source repositories, generated by elpis-repomap and published byte-for-byte. Open one in your browser: no install, no model calls.">
	<link rel="icon" type="image/svg+xml" href="${FAVICON_HREF}">
	<link rel="stylesheet" href="../site/site.css">
	<link rel="stylesheet" href="../site/list.css">
</head>
<body>
	<header class="site-header">
		<a class="brand" href="../">
			<span class="brand-mark">${BRAND_GLYPH_SVG}</span>
			<span class="brand-text">
				<strong>elpis-repomap</strong>
				<span data-lang="en">Verify before you trust</span>
				<span data-lang="zh" hidden>先核对，再相信</span>
			</span>
		</a>
		<nav class="site-nav">
			<a href="../" data-lang="en">Home</a>
			<a href="../" data-lang="zh" hidden>首页</a>
			<a href="../#usage" data-lang="en">Guide</a>
			<a href="../#usage" data-lang="zh" hidden>使用指南</a>
			<a href="./" class="active" data-lang="en">Live Demo</a>
			<a href="./" class="active" data-lang="zh" hidden>在线体验</a>
			<a href="https://github.com/fsiaonma/elpis-repomap" class="nav-github" rel="noopener noreferrer">GitHub</a>
			<a href="https://github.com/fsiaonma/elpis" rel="noopener noreferrer" data-lang="en">Elpis</a>
			<a href="https://github.com/fsiaonma/elpis" rel="noopener noreferrer" data-lang="zh" hidden>Elpis 框架</a>
			<div class="lang-switch" aria-label="Language">
				<button type="button" data-lang="en" class="active">EN</button>
				<button type="button" data-lang="zh">中文</button>
			</div>
		</nav>
	</header>
	<div class="page-hero">
		<h1 data-lang="en">Live Demo</h1>
		<h1 data-lang="zh" hidden>在线体验</h1>
		<p class="lead" data-lang="en">Finished reports of open-source repositories, exactly as the tool wrote them. Open one and click a diagram arrow or a flow step to see the lines it cites. This is the real report page running as static files: nothing to install, no model is called. <strong>static</strong> claims were read by a program; <strong>inferred</strong> claims were written by a model and checked against the code.</p>
		<p class="lead" data-lang="zh" hidden>开源仓库的成品报告，与工具写出时完全一致。打开任意一份，点图上的箭头或流程步骤，就能看到它引用的代码行。这里运行的是真实报告页面的纯静态版本：无需安装，也不调用模型。<strong>static</strong> 为程序读出；<strong>inferred</strong> 为模型写出并经程序校验。</p>
		<div class="gallery-stats">
			<span class="gallery-stat"><b>${formatNumber(totals.reports)}</b><span data-lang="en">reports</span><span data-lang="zh" hidden>份报告</span></span>
			<span class="gallery-stat"><b>${formatNumber(totals.staticClaims)}</b><span data-lang="en">static claims</span><span data-lang="zh" hidden>条 static</span></span>
			${totals.tokens > 0 ? `<span class="gallery-stat"><b>${formatNumber(totals.tokens)}</b><span data-lang="en">tokens total</span><span data-lang="zh" hidden>token 合计</span></span>` : ''}
		</div>
	</div>
	<div class="demo-list">
		<div class="table-panel">
			<div class="table-panel-body">
				<div class="table-scroll">
					<table class="analysis-table">
						<thead>
							<tr>
								<th class="col-repo">${bilingual('Repository', '仓库')}</th>
								<th class="col-commit">${bilingual('Commit', '提交')}</th>
								<th class="col-status">${bilingual('Status', '状态')}</th>
								<th class="col-claims">${bilingual('Claims', '结论')}</th>
								<th class="col-hash">report.json</th>
								<th class="col-created">${bilingual('Analysed', '分析时间')}</th>
								<th class="col-actions">${bilingual('Actions', '操作')}</th>
							</tr>
						</thead>
						<tbody>
${body}
						</tbody>
					</table>
				</div>
				<div class="table-footer">${bilingual(`Total ${formatNumber(totals.reports)}`, `共 ${formatNumber(totals.reports)} 条`)}</div>
			</div>
		</div>
	</div>
	<footer class="site-footer">
		<div class="site-footer-inner">
			<p data-lang="en">These reports were produced by <a href="https://github.com/fsiaonma/elpis-repomap">elpis-repomap</a> and published as written: <code>report.json</code> in each directory is byte-for-byte what the tool wrote; the short hash is the start of its SHA-256.</p>
			<p data-lang="zh" hidden>报告由 <a href="https://github.com/fsiaonma/elpis-repomap">elpis-repomap</a> 生成并原样发布：各目录下的 <code>report.json</code> 与工具写出时逐字节一致；短哈希为 SHA-256 开头。</p>
		</div>
	</footer>
	<script src="../site/site.js"></script>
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
