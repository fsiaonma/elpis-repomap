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

/**
 * The page the site's "Live Demo" menu item opens: the list of reports of a
 * gallery, newest first, with a filter. It is the same for every gallery: the
 * script on the page reads `gallery.json`, which lies next to it, so the
 * entries are not written into the page. Same look as the list of
 * elpis-context.
 */
const INDEX_PAGE = `<!DOCTYPE html>
<html lang="en" data-lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>代码仓库地图 — 在线体验</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='32' y2='32' gradientUnits='userSpaceOnUse'%3E%3Cstop offset='0%25' stop-color='%234d8ff5'/%3E%3Cstop offset='100%25' stop-color='%238b7bff'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='8' fill='url(%23g)'/%3E%3Cpath d='M16 11v5M10.5 20.5V18a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5' fill='none' stroke='%23fff' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3Crect x='12.5' y='7' width='7' height='5' rx='1.6' fill='%23fff'/%3E%3Ccircle cx='10.5' cy='22' r='2.75' fill='%23fff'/%3E%3Ccircle cx='21.5' cy='22' r='2.75' fill='%23fff'/%3E%3C/svg%3E">
<meta name="description" content="Onboarding reports of open-source repositories, with every diagram arrow and setup step citing real file lines. Generated by elpis-repomap.">
<script>(function(){var l;try{l=localStorage.getItem('repomap.language')||localStorage.getItem('repomap.site.lang')}catch(_){}if(l!=='en'&&l!=='zh')l='en';document.documentElement.dataset.lang=l;document.documentElement.lang=l==='zh'?'zh-CN':'en';})();</script>
<style>
:root{color-scheme:dark;--rm-bg:#070b14;--rm-surface:#0d1422;--rm-surface-2:#121a2b;--rm-line:rgba(160,186,232,.14);--rm-line-2:rgba(160,186,232,.3);--rm-ink:#e8eefc;--rm-ink-2:#c3cee3;--rm-ink-3:#8b9bb8;--rm-ink-4:#5f6f8c;--rm-accent:#68a5fc;--rm-accent-strong:#3574e2;--rm-ok:#4ade80;--rm-mono:'SF Mono',ui-monospace,Menlo,Consolas,monospace;--rm-sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
*{box-sizing:border-box}
html{background:var(--rm-bg)}
body{margin:0;background:var(--rm-bg);color:var(--rm-ink);font-family:var(--rm-sans);font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased}
html[data-lang=en] [data-l=zh],html[data-lang=zh] [data-l=en],[hidden]{display:none!important}
::selection{background:rgba(104,165,252,.38);color:#fff}
a{color:inherit;text-decoration:none}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
p{margin:0}
.home{position:relative;min-height:100vh;overflow-x:clip;text-align:left}
.home::before{content:'';position:absolute;top:-220px;left:50%;width:1100px;height:620px;transform:translateX(-50%);background:radial-gradient(600px 420px at 66% 30%,rgba(139,123,255,.13),transparent 70%),radial-gradient(closest-side,rgba(104,165,252,.14),transparent);pointer-events:none}
.bar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:14px;height:56px;padding:0 32px;background:rgba(7,11,20,.82);backdrop-filter:saturate(160%) blur(14px);-webkit-backdrop-filter:saturate(160%) blur(14px);border-bottom:1px solid var(--rm-line);font-size:13px}
.brand{display:inline-flex;align-items:center;gap:8px;font-weight:650;font-size:14px;letter-spacing:-.01em;white-space:nowrap}
.brand svg{width:22px;height:22px;flex:none;display:block;border-radius:6px}
.bar .sp{flex:1}
.nav{display:flex;gap:2px}
.nav a{padding:6px 12px;border-radius:7px;color:var(--rm-ink-3);transition:color .2s,background .2s;white-space:nowrap}
.nav a:hover{color:var(--rm-ink);background:rgba(160,186,232,.08)}
.nav a.on{color:var(--rm-ink)}
.seg{display:inline-flex;height:30px;border:1px solid var(--rm-line);border-radius:8px;overflow:hidden;flex-shrink:0}
.seg button{padding:0 11px;font-size:12px;color:var(--rm-ink-3);transition:color .15s,background .15s}
.seg button+button{border-left:1px solid var(--rm-line)}
.seg button:hover{color:var(--rm-ink)}
html[data-lang=en] .seg [data-set=en],html[data-lang=zh] .seg [data-set=zh]{background:var(--rm-ink);color:var(--rm-bg)}
.hero{position:relative;width:100%;max-width:1080px;margin:0 auto;padding:72px 32px 44px;animation:rise .7s cubic-bezier(.2,.7,.2,1) both}
.eyebrow{font-family:var(--rm-mono);font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--rm-accent)}
h1{margin:16px 0 0;max-width:18em;font-family:var(--rm-sans);font-size:clamp(32px,4.4vw,48px);font-weight:800;line-height:1.12;letter-spacing:-.025em;text-wrap:balance}
html[data-lang=zh] h1{line-height:1.25;letter-spacing:0;font-size:clamp(30px,4.2vw,44px)}
.lede{max-width:44em;margin-top:18px;font-size:16px;line-height:1.75;color:var(--rm-ink-2);text-wrap:pretty}
.list{position:relative;width:100%;max-width:1080px;margin:0 auto;padding:0 32px 96px;animation:rise .7s .08s cubic-bezier(.2,.7,.2,1) both}
.list-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;min-height:30px;padding-bottom:16px;border-bottom:1px solid var(--rm-line-2)}
.list-head h2{margin:0;font-family:var(--rm-mono);font-size:11px;font-weight:400;letter-spacing:.14em;text-transform:uppercase;color:var(--rm-ink-3)}
.count{font-family:var(--rm-mono);font-size:11px;color:var(--rm-ink-4)}
.list-head .spacer{flex:1}
.search{display:flex;align-items:center;gap:8px;width:220px;height:30px;padding:0 10px;border:1px solid var(--rm-line);border-radius:8px;color:var(--rm-ink-3);transition:border-color .15s}
.search:focus-within{border-color:var(--rm-line-2)}
.search svg{flex:none;width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round}
.search input{flex:1;min-width:0;border:0;outline:0;background:none;font:inherit;font-size:13px;color:var(--rm-ink)}
.search input::placeholder{color:var(--rm-ink-4)}
.rows{list-style:none;margin:0;padding:0}
.rows li{border-bottom:1px solid var(--rm-line)}
.row{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) 96px 104px 18px;align-items:center;column-gap:24px;margin:0 -16px;padding:20px 16px;border-radius:10px;transition:background .18s}
.row:hover,.row:focus-visible{background:rgba(104,165,252,.06);outline:0}
.row:hover .go,.row:focus-visible .go{color:var(--rm-accent);transform:translateX(3px)}
.row:hover .repo,.row:focus-visible .repo{color:#fff}
.row:focus-visible{box-shadow:inset 0 0 0 1px var(--rm-line-2)}
.who{min-width:0}
.name{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:20px;font-weight:650;line-height:1.25;letter-spacing:-.015em;white-space:nowrap}
.name .owner{flex:none;font-family:var(--rm-mono);font-size:13px;font-weight:400;letter-spacing:0;color:var(--rm-ink-3)}
.name .repo{overflow:hidden;text-overflow:ellipsis;transition:color .18s}
.meta{display:flex;flex-wrap:wrap;gap:2px 8px;margin-top:5px;font-family:var(--rm-mono);font-size:11.5px;color:var(--rm-ink-4)}
.meta span+span::before{content:'·';margin-right:8px}
.what{min-width:0;font-size:13.5px}
.what .main{color:var(--rm-ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.what .sub{margin-top:4px;font-size:12px;color:var(--rm-ink-4)}
.status-pill{--tone:var(--rm-ok);justify-self:start;display:inline-flex;align-items:center;gap:7px;height:24px;padding:0 10px 0 9px;border:1px solid color-mix(in srgb,var(--tone) 32%,transparent);border-radius:999px;background:color-mix(in srgb,var(--tone) 9%,transparent);font-size:12px;line-height:1;color:var(--tone);white-space:nowrap}
.status-pill i{width:6px;height:6px;border-radius:50%;background:currentColor}
.when{font-size:12.5px;color:var(--rm-ink-3);text-align:right;white-space:nowrap}
.go{color:var(--rm-ink-4);transition:color .18s,transform .18s}
.blank{padding:72px 0 40px;text-align:center;font-size:13.5px;color:var(--rm-ink-3)}
.blank.quiet{color:var(--rm-ink-4)}
.ghost{height:32px;margin-top:16px;padding:0 16px;border:1px solid var(--rm-line-2);border-radius:8px;font-size:13px;color:var(--rm-ink-2);transition:color .15s,border-color .15s}
.ghost:hover{color:var(--rm-ink);border-color:var(--rm-ink-3)}
@keyframes rise{from{opacity:0;transform:translateY(14px)}}
@media (max-width:820px){.hero{padding:52px 20px 36px}.list{padding:0 20px 72px}.row{grid-template-columns:minmax(0,1fr) auto;row-gap:10px;column-gap:16px}.what{grid-column:1;grid-row:2}.status-pill{grid-column:2;grid-row:1;justify-self:end}.when{grid-column:2;grid-row:2}.go{display:none}.search{width:100%}.list-head .spacer{display:none}}
@media (max-width:720px){.bar{padding:0 18px;gap:10px}.nav a:not(.keep){display:none}}
@media (prefers-reduced-motion:reduce){.hero,.list{animation:none}.row .go{transition:none}}
</style>
</head>
<body>
<div class="home">
<header class="bar">
  <a class="brand" href="../"><svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="rm-g" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#4d8ff5"/><stop offset="100%" stop-color="#8b7bff"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#rm-g)"/><path d="M16 11v5M10.5 20.5V18a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="12.5" y="7" width="7" height="5" rx="1.6" fill="#fff"/><circle cx="10.5" cy="22" r="2.75" fill="#fff"/><circle cx="21.5" cy="22" r="2.75" fill="#fff"/></svg>elpis-repomap</a>
  <span class="sp"></span>
  <nav class="nav"><a href="../"><span data-l="en">Home</span><span data-l="zh">首页</span></a><a href="../#usage"><span data-l="en">Guide</span><span data-l="zh">使用指南</span></a><a class="on keep" href="./"><span data-l="en">Live Demo</span><span data-l="zh">在线体验</span></a><a class="keep" href="https://github.com/fsiaonma/elpis-repomap" rel="noopener noreferrer">GitHub</a><a href="https://github.com/fsiaonma/elpis" rel="noopener noreferrer">Elpis</a></nav>
  <div class="seg" role="group" aria-label="Language / 语言"><button type="button" data-set="en">EN</button><button type="button" data-set="zh">中文</button></div>
</header>
<main>
  <section class="hero">
    <p class="eyebrow"><span data-l="en">Onboarding reports, with evidence</span><span data-l="zh">带证据的上手报告</span></p>
    <h1><span data-l="en">Live Demo</span><span data-l="zh">在线体验</span></h1>
    <p class="lede"><span data-l="en">Each report is what elpis-repomap produced from one repository — stack, structure, dependencies, architecture, core flows, and setup — with every claim citing the lines it rests on.</span><span data-l="zh">每一份报告都是 elpis-repomap 分析一个仓库后生成的上手文档：技术栈、目录、依赖、架构、核心流程与启动指南，每条结论都标明所依据的代码。</span></p>
  </section>
  <section class="list" id="list-section" aria-busy="true">
    <header class="list-head">
      <h2><span data-l="en">Samples</span><span data-l="zh">示例报告</span></h2>
      <span class="count" id="list-count" hidden></span>
      <span class="spacer"></span>
      <label class="search" id="search-wrap" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/></svg><input id="filter" type="search" autocomplete="off" spellcheck="false" placeholder="Filter by name…"></label>
    </header>
    <ul class="rows" id="rows" hidden></ul>
    <p class="blank quiet" id="state-loading">…</p>
    <div class="blank" id="state-error" hidden><p><span data-l="en">The list could not be loaded.</span><span data-l="zh">列表加载失败。</span></p><button type="button" class="ghost" id="retry-btn"><span data-l="en">Try again</span><span data-l="zh">重试</span></button></div>
    <p class="blank" id="state-empty" hidden><span data-l="en">Nothing matches this filter.</span><span data-l="zh">没有符合筛选条件的记录。</span></p>
  </section>
</main>
</div>
<script>
(function(){
  var KEY='repomap.language',SITE_KEY='repomap.site.lang',root=document.documentElement;
  var listSection=document.getElementById('list-section');
  var listCount=document.getElementById('list-count');
  var searchWrap=document.getElementById('search-wrap');
  var filterInput=document.getElementById('filter');
  var rowsEl=document.getElementById('rows');
  var stateLoading=document.getElementById('state-loading');
  var stateError=document.getElementById('state-error');
  var stateEmpty=document.getElementById('state-empty');
  var retryBtn=document.getElementById('retry-btn');
  var lang=root.dataset.lang==='zh'?'zh':'en',entries=[],query='',now=Date.now(),loaded=false;
  function setLang(v){
    lang=v==='zh'?'zh':'en';
    root.dataset.lang=lang;
    root.lang=lang==='zh'?'zh-CN':'en';
    try{localStorage.setItem(KEY,lang);localStorage.setItem(SITE_KEY,lang)}catch(_){}
    if(filterInput)filterInput.placeholder=lang==='zh'?'按名称筛选…':'Filter by name…';
    if(loaded)render();
  }
  setLang(lang);
  document.addEventListener('click',function(e){var b=e.target.closest('[data-set]');if(b)setLang(b.dataset.set)});
  if(filterInput)filterInput.addEventListener('input',function(){query=filterInput.value.trim().toLowerCase();if(loaded)render()});
  if(retryBtn)retryBtn.addEventListener('click',load);
  function formatDuration(sec){
    var total=Math.max(0,Math.round(sec));
    if(total<60)return lang==='zh'?total+' 秒':total+' s';
    var m=Math.floor(total/60),s=total%60;
    return lang==='zh'?m+' 分 '+s+' 秒':m+' min '+s+' s';
  }
  function formatAgo(iso){
    var then=Date.parse(iso);
    if(Number.isNaN(then))return '';
    if(typeof Intl==='undefined'||!Intl.RelativeTimeFormat)return iso.slice(0,10);
    var fmt=new Intl.RelativeTimeFormat(lang==='zh'?'zh-CN':'en',{numeric:'auto'});
    var sec=Math.round((then-now)/1000);
    var steps=[['year',31536000],['month',2592000],['day',86400],['hour',3600],['minute',60]];
    for(var i=0;i<steps.length;i+=1){
      if(Math.abs(sec)>=steps[i][1])return fmt.format(Math.round(sec/steps[i][1]),steps[i][0]);
    }
    return fmt.format(0,'minute');
  }
  function formatFull(iso){
    var d=new Date(iso);
    return Number.isNaN(d.getTime())?'':d.toLocaleString(lang==='zh'?'zh-CN':'en');
  }
  function formatNum(n){
    return Number(n||0).toLocaleString('en-US');
  }
  function el(tag,cls,text){
    var n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text!==undefined)n.textContent=text;
    return n;
  }
  function render(){
    var shown=entries.filter(function(item){return !query||item.search.indexOf(query)!==-1});
    listCount.textContent=String(entries.length);
    listCount.hidden=entries.length===0;
    searchWrap.hidden=entries.length===0;
    stateLoading.hidden=true;
    stateError.hidden=true;
    if(shown.length===0){rowsEl.hidden=true;rowsEl.textContent='';stateEmpty.hidden=false;return}
    stateEmpty.hidden=true;
    rowsEl.textContent='';
    shown.forEach(function(item){
      var li=document.createElement('li');
      var link=el('a','row');
      link.href='./'+encodeURIComponent(item.slug)+'/';
      var who=el('div','who');
      var nameP=el('p','name');
      if(item.owner)nameP.appendChild(el('span','owner',item.owner+' /'));
      nameP.appendChild(el('span','repo',item.repo));
      who.appendChild(nameP);
      var metaP=el('p','meta');
      metaP.appendChild(el('span','','GitHub'));
      if(item.commit)metaP.appendChild(el('span','','@'+item.commit));
      if(item.codeLanguage)metaP.appendChild(el('span','',item.codeLanguage));
      who.appendChild(metaP);
      link.appendChild(who);
      var what=el('div','what');
      var mainText=lang==='zh'
        ?formatNum(item.staticClaims)+' 条 static · '+formatNum(item.inferredClaims)+' 条 inferred'
        :formatNum(item.staticClaims)+' static · '+formatNum(item.inferredClaims)+' inferred';
      what.appendChild(el('p','main',mainText));
      if(item.seconds>0){var dur=formatDuration(item.seconds);what.appendChild(el('p','sub',lang==='zh'?'耗时 '+dur:'took '+dur))}
      link.appendChild(what);
      var pill=el('span','status-pill');
      var dot=document.createElement('i');dot.setAttribute('aria-hidden','true');
      pill.appendChild(dot);
      pill.appendChild(document.createTextNode(lang==='zh'?'已完成':'done'));
      link.appendChild(pill);
      var when=el('time','when',formatAgo(item.createdAt));
      if(item.createdAt){when.dateTime=item.createdAt;when.title=formatFull(item.createdAt)}
      link.appendChild(when);
      var go=el('span','go','→');go.setAttribute('aria-hidden','true');
      link.appendChild(go);
      li.appendChild(link);
      rowsEl.appendChild(li);
    });
    rowsEl.hidden=false;
  }
  function load(){
    listSection.setAttribute('aria-busy','true');
    stateLoading.hidden=false;stateError.hidden=true;stateEmpty.hidden=true;rowsEl.hidden=true;
    fetch('./gallery.json',{cache:'no-cache'})
      .then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json()})
      .then(function(data){
        var reports=Array.isArray(data.reports)?data.reports:[];
        var list=reports.map(function(entry){
          var fullName=String(entry.name||'');
          var slash=fullName.indexOf('/');
          var createdAt=entry.analysedAt||'';
          return {
            slug:entry.slug,
            owner:slash>0?fullName.slice(0,slash):'',
            repo:slash>0?fullName.slice(slash+1):fullName,
            search:(fullName+' '+(entry.codeLanguage||'')+' '+entry.slug).toLowerCase(),
            commit:String(entry.commit||'').slice(0,7),
            codeLanguage:entry.codeLanguage||'',
            staticClaims:(entry.claims&&typeof entry.claims.static==='number')?entry.claims.static:0,
            inferredClaims:(entry.claims&&typeof entry.claims.inferred==='number')?entry.claims.inferred:0,
            seconds:typeof entry.seconds==='number'?entry.seconds:0,
            createdAt:createdAt,
            createdTs:Date.parse(createdAt)||0
          };
        });
        list.sort(function(a,b){return b.createdTs-a.createdTs});
        entries=list;loaded=true;now=Date.now();
        listSection.setAttribute('aria-busy','false');
        render();
      })
      .catch(function(){
        loaded=false;listSection.setAttribute('aria-busy','false');
        stateLoading.hidden=true;stateError.hidden=false;
      });
  }
  load();
  setInterval(function(){now=Date.now();if(loaded)render()},30000);
})();
</script>
</body>
</html>
`;

/** The list of reports of a gallery. What it lists is in `gallery.json`, written next to it. */
export function renderIndex(_entries: readonly GalleryEntry[] = []): string {
  return INDEX_PAGE;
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
