import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import {
  ExportError,
  copyApp,
  exportReport,
  filesContaining,
  mergeEntries,
  mainCodeLanguage,
  renderIndex,
  renderPage,
  rewriteScriptBase,
  rewriteStyleBase,
  slugOf,
  templateAssets,
  type GalleryEntry,
} from './static-export';

let tmp: string;
let counter = 0;

before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-export-'));
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const TEMPLATE = [
  '<link href="/static/normalize.css" rel="stylesheet">',
  '<link rel="stylesheet" href="/dist/prod/css/vendor-a.css">',
  '<link rel="stylesheet" href="/dist/prod/css/entry-b.css">',
  '<script type="module" src="/dist/prod/js/vendor-c.js" crossorigin></script>',
  '<script type="module" src="/dist/prod/js/entry.static-d.js" crossorigin></script>',
].join('\n');

test('addresses of the build are made relative to wherever the export lies', () => {
  assert.equal(rewriteScriptBase('w=function(e){return`/dist/prod/`+e}'), 'w=function(e){return window.__REPOMAP_BASE__+``+e}');
  assert.equal(rewriteScriptBase('h=`/dist/prod/assets/logo-1.png`,g="/dist/prod/x"'), 'h= window.__REPOMAP_BASE__+`assets/logo-1.png`,g= window.__REPOMAP_BASE__+"x"');
  assert.equal(rewriteScriptBase('const a = 1;'), 'const a = 1;');
  // A form the export does not know: better to stop than to publish pages that load nothing.
  assert.throws(() => rewriteScriptBase('fetch(base + /dist/prod/x)'), ExportError);
  assert.equal(rewriteStyleBase('a{background:url(/dist/prod/assets/x.png)}b{background:url("/dist/prod/assets/y.png")}'), 'a{background:url(../assets/x.png)}b{background:url("../assets/y.png")}');
  assert.throws(() => rewriteStyleBase('@import "/dist/prod/css/x.css";'), ExportError);
});

test('the dashboard entry is not published as a top-level script on exported pages', () => {
  const withDashboard = [
    TEMPLATE,
    '<script type="module" src="/dist/prod/js/entry.dashboard-x.js" crossorigin></script>',
  ].join('\n');
  const assets = templateAssets(withDashboard);
  assert.deepEqual(assets.js, ['js/vendor-c.js', 'js/entry.static-d.js']);
});

test('the exported shell retains shared chunks but never mounts the dashboard entry', () => {
  const scripts = [
    'js/entry.dashboard-AB12.js', 'chunks/js/entry.dashboard-CD34.js',
    'js/dashboard-utils-x.js', 'js/entry.dashboardExtra-y.js',
  ];
  const template = TEMPLATE + scripts.map((src) => `<script type="module" src="/dist/prod/${src}"></script>`).join('');
  const page = renderPage({ title: 'Report', appBase: './app/', ...templateAssets(template), id: 'sample' });
  assert.doesNotMatch(page, /entry\.dashboard-/);
  for (const script of ['js/vendor-c.js', 'js/entry.static-d.js', ...scripts.slice(2)]) {
    assert.ok(page.includes(`src="./app/${script}"`));
  }
});

test('the page loads what the built template loads, from a relative address, and names its report', () => {
  const assets = templateAssets(TEMPLATE);
  assert.deepEqual(assets, { css: ['css/vendor-a.css', 'css/entry-b.css'], js: ['js/vendor-c.js', 'js/entry.static-d.js'] });
  const page = renderPage({ title: 'a/b <x>', appBase: '../app/', ...assets, id: '20260101-000000-abcdef', indexUrl: '../' });
  assert.match(page, /<title>a\/b &lt;x&gt;<\/title>/);
  assert.match(page, /href="\.\.\/app\/css\/entry-b\.css"/);
  assert.match(page, /src="\.\.\/app\/js\/entry\.static-d\.js"/);
  assert.match(page, /window\.__REPOMAP_BASE__ = new URL\("\.\.\/app\/", document\.baseURI\)\.href;/);
  assert.match(page, /window\.__REPOMAP_STATIC__ = \{"id":"20260101-000000-abcdef","indexUrl":"\.\.\/"\};/);
  // Nothing points at a server.
  assert.doesNotMatch(page, /(?:href|src)="\//);
});

async function analysis(id: string, status: string, report: unknown, runs: Record<string, string> = {}): Promise<string> {
  counter += 1;
  const dataDir = path.join(tmp, `data-${counter}`);
  const dir = path.join(dataDir, 'analyses', id);
  await fs.mkdir(path.join(dir, 'runs'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'meta.json'),
    JSON.stringify({ id, input: 'https://github.com/Acme/Shop', repoName: 'Shop', source: 'github', language: 'en', commit: 'c0ffee1234', dirty: false, status, createdAt: '2026-12-08T10:00:00.000Z' }),
  );
  if (report !== undefined) {
    await fs.writeFile(path.join(dir, 'report.json'), JSON.stringify(report));
  }
  for (const [name, content] of Object.entries(runs)) {
    await fs.writeFile(path.join(dir, 'runs', name), content);
  }
  return dataDir;
}

const REPORT = {
  id: '20261208-100000-abcdef',
  repo: { source: 'github', name: 'Acme/Shop', commit: 'c0ffee1234', url: 'https://github.com/Acme/Shop' },
  stats: { claims: { static: 12, inferred: 5, verified: 0 }, rejected: 1, durationMs: 61_400, usage: { totalTokens: 4321 } },
};

test('a report is exported as written: report.json and the run records byte for byte', async () => {
  const id = REPORT.id;
  const dataDir = await analysis(id, 'done', REPORT, { 'run-1.json': '{"runId":"run-1",  "steps":[]}', 'notes.txt': 'not a run', '..json': '{}' });
  const outDir = path.join(tmp, 'out-one');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'stale.txt'), 'from an earlier export');

  const entry = await exportReport({ dataDir, id, outDir, appBase: './app/', template: TEMPLATE });

  const source = path.join(dataDir, 'analyses', id);
  assert.deepEqual(await fs.readFile(path.join(outDir, 'report.json')), await fs.readFile(path.join(source, 'report.json')));
  assert.deepEqual(await fs.readFile(path.join(outDir, 'runs', 'run-1.json')), await fs.readFile(path.join(source, 'runs', 'run-1.json')));
  assert.deepEqual((await fs.readdir(outDir)).sort(), ['index.html', 'meta.json', 'report.json', 'runs']);
  assert.deepEqual(await fs.readdir(path.join(outDir, 'runs')), ['run-1.json']);
  assert.equal(JSON.parse(await fs.readFile(path.join(outDir, 'meta.json'), 'utf-8')).status, 'done');
  assert.deepEqual(entry, {
    slug: 'acme-shop',
    id,
    name: 'Acme/Shop',
    url: 'https://github.com/Acme/Shop',
    commit: 'c0ffee1234',
    language: 'en',
    analysedAt: '2026-12-08T10:00:00.000Z',
    claims: { static: 12, inferred: 5 },
    rejected: 1,
    tokens: 4321,
    seconds: 61,
    reportSha256: createHash('sha256').update(JSON.stringify(REPORT)).digest('hex'),
  });
});

test('what is not a finished analysis is not exported', async () => {
  const id = REPORT.id;
  const options = { id, outDir: path.join(tmp, 'out-refused'), appBase: './app/', template: TEMPLATE };
  for (const status of ['running', 'failed', 'cancelled']) {
    await assert.rejects(exportReport({ ...options, dataDir: await analysis(id, status, REPORT) }), ExportError);
  }
  await assert.rejects(exportReport({ ...options, dataDir: await analysis(id, 'done', undefined) }), ExportError);
  await assert.rejects(exportReport({ ...options, dataDir: path.join(tmp, 'nowhere') }), ExportError);
  await assert.rejects(exportReport({ ...options, id: '../../etc', dataDir: tmp }), ExportError);
  await assert.rejects(exportReport({ ...options, dataDir: await analysis(id, 'done', REPORT), template: '<html></html>' }), /build:web/);
  await assert.rejects(fs.stat(options.outDir));
});

test('the built pages are copied with their addresses rewritten', async () => {
  const buildDir = path.join(tmp, 'build');
  await fs.mkdir(path.join(buildDir, 'js'), { recursive: true });
  await fs.mkdir(path.join(buildDir, 'css'), { recursive: true });
  await fs.mkdir(path.join(buildDir, 'assets'), { recursive: true });
  await fs.writeFile(path.join(buildDir, 'js', 'a.js'), 'const u=`/dist/prod/`+e;');
  await fs.writeFile(path.join(buildDir, 'css', 'a.css'), 'a{background:url(/dist/prod/assets/x.png)}');
  await fs.writeFile(path.join(buildDir, 'assets', 'x.png'), Buffer.from([0, 1, 2, 255]));
  const normalize = path.join(tmp, 'normalize.css');
  await fs.writeFile(normalize, 'html{line-height:1.15}');

  const appDir = path.join(tmp, 'app');
  await copyApp(buildDir, normalize, appDir);

  assert.equal(await fs.readFile(path.join(appDir, 'js', 'a.js'), 'utf-8'), 'const u= window.__REPOMAP_BASE__+``+e;');
  assert.equal(await fs.readFile(path.join(appDir, 'css', 'a.css'), 'utf-8'), 'a{background:url(../assets/x.png)}');
  assert.deepEqual(await fs.readFile(path.join(appDir, 'assets', 'x.png')), Buffer.from([0, 1, 2, 255]));
  assert.equal(await fs.readFile(path.join(appDir, 'normalize.css'), 'utf-8'), 'html{line-height:1.15}');
});

const entry = (name: string, extra: Partial<GalleryEntry> = {}): GalleryEntry => ({
  slug: slugOf(name),
  id: '20261208-100000-abcdef',
  name,
  url: `https://github.com/${name}`,
  commit: 'c0ffee1234567',
  language: 'en',
  analysedAt: '2026-12-08T10:00:00.000Z',
  claims: { static: 1200, inferred: 40 },
  rejected: 0,
  tokens: 326_439,
  seconds: 313,
  reportSha256: 'ab'.repeat(32),
  ...extra,
});

test('the list of a gallery: one row per report, a newer report of a repository replaces the older', () => {
  assert.equal(slugOf('expressjs/express'), 'expressjs-express');
  assert.equal(slugOf('Some Org/../Repo.js'), 'some-org-..-repo.js');
  assert.equal(slugOf('///'), 'report');

  const merged = mergeEntries([entry('nestjs/nest'), entry('expressjs/express', { id: 'old' })], [entry('expressjs/express', { id: 'new' }), entry('<b>/x')]);
  assert.deepEqual(merged.map((item) => `${item.name}:${item.id}`), ['<b>/x:20261208-100000-abcdef', 'expressjs/express:new', 'nestjs/nest:20261208-100000-abcdef']);

  const page = renderIndex(merged);
  assert.match(page, /<a class="name" href="expressjs-express\/">expressjs\/express<\/a>/);
  assert.match(page, /href="https:\/\/github\.com\/expressjs\/express\/tree\/c0ffee1234567"[^>]*>c0ffee1</);
  assert.match(page, /<b>1,200<\/b> static · <b>40<\/b> inferred/);
  assert.match(page, /<time datetime="2026-12-08T10:00:00\.000Z">2026-12-08 10:00 UTC<\/time>/);
  // The hash of report.json is on the page, next to the file it is the hash of.
  assert.match(page, /href="expressjs-express\/report\.json" title="SHA-256 of report\.json: (ab){32}"><code>abababababab<\/code>/);
  // The menu item that opens this page is the one marked as current.
  assert.match(page, /<a href="\.\/" class="active" data-lang="zh" hidden>在线体验<\/a>/);
  // Newest first.
  const ordered = renderIndex([entry('a/old', { analysedAt: '2026-12-01T00:00:00.000Z' }), entry('b/new', { analysedAt: '2026-12-09T00:00:00.000Z' })]);
  assert.ok(ordered.indexOf('b/new') < ordered.indexOf('a/old'));
  // The main programming language is written next to the name, when the report has one.
  assert.doesNotMatch(page, /<span class="lang">/);
  const labelled = renderIndex([entry('langchain-ai/langchain', { codeLanguage: 'Python' }), entry('langchain-ai/langchainjs', { codeLanguage: 'TypeScript' })]);
  assert.match(labelled, /langchain-ai\/langchain<\/a>\s*<span class="lang lang-Python">Python<\/span>/);
  assert.match(labelled, /langchain-ai\/langchainjs<\/a>\s*<span class="lang lang-TypeScript">TypeScript<\/span>/);
  const stack = (languages: unknown) => ({ sections: { stack: { data: { languages } } } });
  assert.equal(
    mainCodeLanguage(stack([{ name: 'Markdown', type: 'prose', share: 0 }, { name: 'JavaScript', type: 'programming', share: 0.1 }, { name: 'Python', type: 'programming', share: 0.9 }])),
    'Python',
  );
  assert.equal(mainCodeLanguage(stack([{ name: 'Markdown', type: 'prose', share: 0 }])), undefined);
  assert.equal(mainCodeLanguage({ sections: {} }), undefined);
  // Names are text, not markup; no inline script.
  assert.match(page, /&lt;b&gt;\/x/);
  assert.doesNotMatch(page, /<script>/);
  assert.match(page, /site\/site\.css/);
  assert.match(page, /site\/list\.css/);
});

test('a key from the local configuration in an export is found', async () => {
  const dir = path.join(tmp, 'leak');
  await fs.mkdir(path.join(dir, 'runs'), { recursive: true });
  await fs.writeFile(path.join(dir, 'report.json'), '{"text":"nothing here"}');
  await fs.writeFile(path.join(dir, 'runs', 'r.json'), '{"headers":{"authorization":"Bearer sk-real-key-123456"}}');
  assert.deepEqual(await filesContaining(dir, ['sk-real-key-123456']), [path.join(dir, 'runs', 'r.json')]);
  assert.deepEqual(await filesContaining(dir, ['sk-another-key-000']), []);
  // Too short to be a key: would match by accident.
  assert.deepEqual(await filesContaining(dir, ['', 'here']), []);
});
