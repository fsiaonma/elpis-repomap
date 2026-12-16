#!/usr/bin/env node
/**
 * `npm run export`: write finished analyses as static files that any static
 * host can serve (app/export/static-export.ts does the work).
 *
 *   npm run export -- <analysisId> [--out <dir>]
 *       One report, complete in itself. Default: ./export/<name>/
 *
 *   npm run export -- --gallery <analysisId> [<analysisId> ...] [--out <dir>]
 *       Add reports to a gallery: a list page, one directory per report, and
 *       one copy of the pages shared by all of them. Default: ./docs/gallery/
 *       Reports already in the gallery stay; one of the same repository is
 *       replaced.
 *
 * The pages are built first, so an export always shows what the code in
 * this directory shows.
 */

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

/** A directory as it is best typed: relative when it is inside this one. */
function shown(dir) {
  const relative = path.relative(ROOT, dir);
  return relative === '' || relative.startsWith('..') ? dir : relative;
}

function parseArgs(argv) {
  const options = { gallery: false, out: undefined, ids: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--gallery') {
      options.gallery = true;
    } else if (arg === '--out') {
      index += 1;
      options.out = argv[index];
      if (!options.out) {
        fail('--out needs a directory.');
      }
    } else if (arg.startsWith('--')) {
      fail(`Unknown option: ${arg}`);
    } else {
      options.ids.push(arg);
    }
  }
  if (options.ids.length === 0 || (!options.gallery && options.ids.length > 1)) {
    fail('Usage:\n  npm run export -- <analysisId> [--out <dir>]\n  npm run export -- --gallery <analysisId> [<analysisId> ...] [--out <dir>]');
  }
  return options;
}

/** Keys and tokens from the local configuration. None of them may end up in an export. */
function configuredSecrets() {
  const secrets = [];
  let local;
  try {
    local = require(path.join(ROOT, 'config/config.local.js'));
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') {
      return secrets;
    }
    throw error;
  }
  for (const model of Object.values(local?.ai?.llm?.models ?? {})) {
    if (typeof model?.apiKey === 'string') {
      secrets.push(model.apiKey.trim());
    }
  }
  if (typeof local?.repomap?.github?.token === 'string') {
    secrets.push(local.repomap.github.token.trim());
  }
  return secrets.filter((secret) => secret !== '');
}

async function main() {
  process.chdir(ROOT);
  const options = parseArgs(process.argv.slice(2));

  console.log('Building the pages…');
  const built = spawnSync('npm', ['run', 'build'], { cwd: ROOT, encoding: 'utf8' });
  if (built.status !== 0) {
    fail(`The build failed:\n${built.stdout}\n${built.stderr}`);
  }
  const staticBundle = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { isStaticExportBundleValid } from './mcp/lib/build-check.js';
process.exit(isStaticExportBundleValid(${JSON.stringify(ROOT)}) ? 0 : 1);`,
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );
  if (staticBundle.status !== 0) {
    fail(
      'The static export bundle is broken: entry.static imports entry.dashboard, which mounts the ' +
        'full dashboard and leaves gallery pages blank. Restore vendor/common chunks in the front-end build, then retry.',
    );
  }

  const {
    ExportError,
    copyApp,
    exportReport,
    filesContaining,
    mergeEntries,
    renderIndex,
    slugOf,
  } = require(path.join(ROOT, 'dist/export/static-export.js'));

  const defaults = require(path.join(ROOT, 'config/config.default.js'));
  const dataDir = path.resolve(ROOT, defaults.repomap.dataDir);
  const buildDir = path.join(ROOT, 'app/public/dist/prod');
  const templateFile = path.join(ROOT, 'app/public/dist/entry.static.tpl');
  if (!fs.existsSync(templateFile)) {
    fail(`The build did not produce ${templateFile}.`);
  }
  const template = fs.readFileSync(templateFile, 'utf8');
  const normalizeCss = path.join(path.dirname(require.resolve('@fsiaonma/elpis')), 'app/public/static/normalize.css');
  const secrets = configuredSecrets();

  /** Stop, and leave nothing behind, when a key from the local configuration is in what was written. */
  const checkSecrets = async (dir, written) => {
    const leaking = await filesContaining(dir, secrets);
    if (leaking.length > 0) {
      for (const target of written) {
        fs.rmSync(target, { recursive: true, force: true });
      }
      fail(`Stopped: a key from config/config.local.js appears in\n  ${leaking.join('\n  ')}\nWhat this run wrote was removed.`);
    }
  };

  try {
    if (!options.gallery) {
      const id = options.ids[0];
      const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'analyses', id, 'meta.json'), 'utf8'));
      const outDir = path.resolve(ROOT, options.out ?? path.join('export', slugOf(meta.repoName)));
      const entry = await exportReport({ dataDir, id, outDir, appBase: './app/', template });
      await copyApp(buildDir, normalizeCss, path.join(outDir, 'app'));
      await checkSecrets(outDir, [outDir]);
      console.log(`\nExported ${entry.name} (${entry.claims.static} static, ${entry.claims.inferred} inferred claims) to\n  ${outDir}`);
      if (meta.source === 'local') {
        console.log(`Note: this is a report of a local directory; report.json names its path (${meta.input}).`);
      }
      console.log(`\nTo look at it:  npx serve ${shown(outDir)}\n`);
      return;
    }

    const outDir = path.resolve(ROOT, options.out ?? 'docs/gallery');
    fs.mkdirSync(outDir, { recursive: true });
    const listFile = path.join(outDir, 'gallery.json');
    const existing = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')).reports : [];

    const added = [];
    for (const id of options.ids) {
      const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'analyses', id, 'meta.json'), 'utf8'));
      if (meta.source !== 'github') {
        fail(`Analysis ${id} is of a local directory. A gallery holds reports of GitHub repositories, which anyone can check against the code.`);
      }
      const report = JSON.parse(fs.readFileSync(path.join(dataDir, 'analyses', id, 'report.json'), 'utf8'));
      const slug = slugOf(report.repo.name);
      const entry = await exportReport({
        dataDir,
        id,
        outDir: path.join(outDir, slug),
        appBase: '../app/',
        template,
        indexUrl: '../',
      });
      added.push(entry);
      console.log(`  ${entry.slug}/  ${entry.name}: ${entry.claims.static} static, ${entry.claims.inferred} inferred, ${entry.rejected} rejected`);
    }

    await copyApp(buildDir, normalizeCss, path.join(outDir, 'app'));
    const reports = mergeEntries(existing, added);
    fs.writeFileSync(listFile, `${JSON.stringify({ reports }, null, 2)}\n`);
    fs.writeFileSync(path.join(outDir, 'index.html'), renderIndex(reports));
    await checkSecrets(outDir, added.map((entry) => path.join(outDir, entry.slug)));
    console.log(`\nThe gallery at ${outDir} now has ${reports.length} report(s).`);
    console.log(`To look at it:  npx serve ${shown(outDir)}\n`);
  } catch (error) {
    if (error instanceof ExportError || error.code === 'ENOENT') {
      fail(error.code === 'ENOENT' ? `Not found: ${error.path}` : error.message);
    }
    throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
