#!/usr/bin/env node
/**
 * Check that the gallery in docs/gallery/ is consistent with its own list.
 *
 *   node ./scripts/check-gallery.js [<dir>]
 *
 * For every report listed in gallery.json: its directory exists, its
 * report.json has the SHA-256 the list records, and its meta.json carries
 * the same analysis id. Every report directory is in the list.
 *
 * This catches a report.json edited after the tool wrote it. It cannot tell
 * a report edited together with its recorded hash; a pull request that
 * touches the gallery is flagged separately (scripts/pr-notes.js).
 */

const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const dir = path.resolve(process.argv[2] ?? path.join(ROOT, 'docs', 'gallery'));

/** Directories in a gallery that are not reports. */
const SHARED = new Set(['app']);

const problems = [];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    problems.push(`${path.relative(dir, file)}: cannot be read as JSON (${error.message})`);
    return undefined;
  }
}

const list = readJson(path.join(dir, 'gallery.json'));
const reports = Array.isArray(list?.reports) ? list.reports : [];

if (list !== undefined && !Array.isArray(list.reports)) {
  problems.push('gallery.json: "reports" is not a list');
}

const listed = new Set();

for (const entry of reports) {
  const slug = String(entry.slug);

  // A slug is a directory name, never a path.
  if (!/^[A-Za-z0-9._-]+$/.test(slug) || slug.startsWith('.')) {
    problems.push(`gallery.json: "${slug}" is not a directory name`);
    continue;
  }

  if (listed.has(slug)) {
    problems.push(`gallery.json: "${slug}" is listed twice`);
    continue;
  }

  listed.add(slug);

  const reportFile = path.join(dir, slug, 'report.json');

  if (!fs.existsSync(reportFile)) {
    problems.push(`${slug}: listed in gallery.json, but ${slug}/report.json does not exist`);
    continue;
  }

  const actual = createHash('sha256').update(fs.readFileSync(reportFile)).digest('hex');

  if (actual !== entry.reportSha256) {
    problems.push(`${slug}/report.json: SHA-256 is ${actual}, gallery.json records ${entry.reportSha256}`);
  }

  const metaFile = path.join(dir, slug, 'meta.json');

  if (!fs.existsSync(metaFile)) {
    problems.push(`${slug}: meta.json does not exist`);
    continue;
  }

  const meta = readJson(metaFile);

  if (meta !== undefined && meta.id !== entry.id) {
    problems.push(`${slug}/meta.json: analysis id is ${meta.id}, gallery.json records ${entry.id}`);
  }
}

if (fs.existsSync(dir)) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.isDirectory() && !SHARED.has(item.name) && !listed.has(item.name)) {
      problems.push(`${item.name}/: a directory in the gallery that gallery.json does not list`);
    }
  }
}

if (problems.length > 0) {
  console.error(`The gallery in ${path.relative(ROOT, dir) || '.'} does not match its list:\n`);

  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }

  console.error('\nReports in the gallery are written by `npm run export -- --gallery`, not by hand.');
  process.exit(1);
}

console.log(`Gallery: ${reports.length} reports, each report.json matches the SHA-256 in gallery.json.`);
