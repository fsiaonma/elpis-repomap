// Measure what a snapshot of a repository looks like: file counts, sizes, time.
// The default limits in config/config.default.js come from running this on
// the sample repositories listed in sdd/part1-mvp/plan.md.
//
//   npm run build:modules
//   node scripts/measure-snapshot.js https://github.com/expressjs/express /path/to/project ...

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseRepoInput } = require('../dist/repo/source.js');
const { createSnapshot } = require('../dist/repo/snapshot.js');

const UNLIMITED = { maxFiles: Infinity, maxFileBytes: 1024 * 1024, maxTotalBytes: Infinity };

function dirBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      total += fs.statSync(path.join(entry.parentPath, entry.name)).size;
    }
  }
  return total;
}

function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

async function measure(input, tmp, index) {
  const source = await parseRepoInput(input);
  const destDir = path.join(tmp, `s${index}`);
  const started = Date.now();
  const manifest = await createSnapshot(source, {
    destDir,
    limits: UNLIMITED,
    cloneTimeoutMs: 10 * 60 * 1000,
  });
  const seconds = (Date.now() - started) / 1000;

  const textSizes = manifest.files
    .filter((file) => file.kind === 'text')
    .map((file) => file.size)
    .sort((a, b) => a - b);

  return {
    repo: manifest.repoName,
    commit: (manifest.commit ?? '-').slice(0, 7),
    seconds: Number(seconds.toFixed(1)),
    files: manifest.totals.files,
    text: manifest.totals.textFiles,
    binary: manifest.files.filter((file) => file.kind === 'binary').length,
    'over1MB': manifest.files.filter((file) => file.kind === 'oversized').length,
    textMB: Number((manifest.totals.textBytes / 1024 / 1024).toFixed(1)),
    lines: manifest.totals.lines,
    p99KB: Number((percentile(textSizes, 0.99) / 1024).toFixed(0)),
    maxKB: Number(((textSizes[textSizes.length - 1] ?? 0) / 1024).toFixed(0)),
    sensitive: manifest.skipped.sensitive,
    symlinks: manifest.skipped.symlinks,
    manifestMB: Number((fs.statSync(path.join(destDir, 'snapshot.json')).size / 1024 / 1024).toFixed(2)),
    diskMB: Number((dirBytes(destDir) / 1024 / 1024).toFixed(1)),
  };
}

async function main() {
  const inputs = process.argv.slice(2);
  if (inputs.length === 0) {
    console.error('Usage: node scripts/measure-snapshot.js <github-url-or-local-path> ...');
    process.exit(1);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'repomap-measure-'));
  const rows = [];
  try {
    for (const [index, input] of inputs.entries()) {
      try {
        rows.push(await measure(input, tmp, index));
      } catch (error) {
        rows.push({ repo: input, error: `${error.code ?? error.name}: ${error.message}` });
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.table(rows);
}

main();
