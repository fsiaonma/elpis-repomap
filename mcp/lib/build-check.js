import fs from 'node:fs';
import path from 'node:path';

/** Same markers the server and static export use. */
export const STATIC_TPL = path.join('app', 'public', 'dist', 'entry.static.tpl');
export const DASHBOARD_TPL = path.join('app', 'public', 'dist', 'entry.dashboard.tpl');

/** Real dashboard chunks are megabytes; a broken vendor-split stub is ~30 bytes. */
const MIN_DASHBOARD_ENTRY_BYTES = 2048;

/**
 * @param {string} home elpis-repomap package root
 * @returns {string | null} absolute path to the dashboard entry script referenced by the template
 */
export function dashboardEntryScript(home) {
  const tplFile = path.join(home, DASHBOARD_TPL);
  if (!fs.existsSync(tplFile)) {
    return null;
  }
  const tpl = fs.readFileSync(tplFile, 'utf8');
  const match = tpl.match(/src="(\/dist\/prod\/js\/entry\.dashboard-[^"]+\.js)"/);
  if (!match) {
    return null;
  }
  const rel = match[1].replace(/^\//, '');
  return path.join(home, 'app/public', rel);
}

/**
 * @param {string} home elpis-repomap package root
 * @returns {string | null} absolute path to the static export entry script referenced by the template
 */
export function staticEntryScript(home) {
  const tplFile = path.join(home, STATIC_TPL);
  if (!fs.existsSync(tplFile)) {
    return null;
  }
  const tpl = fs.readFileSync(tplFile, 'utf8');
  const match = tpl.match(/src="(\/dist\/prod\/js\/entry\.static-[^"]+\.js)"/);
  if (!match) {
    return null;
  }
  const rel = match[1].replace(/^\//, '');
  return path.join(home, 'app/public', rel);
}

/** True when the static entry is a shared chunk, not the dashboard entry (which mounts on import). */
export function isStaticExportBundleValid(home) {
  const entry = staticEntryScript(home);
  if (!entry || !fs.existsSync(entry)) {
    return false;
  }
  const text = fs.readFileSync(entry, 'utf8');
  return !/from\s*["']\.\/entry\.dashboard-/.test(text);
}

function isBrokenDashboardStub(filePath) {
  const text = fs.readFileSync(filePath, 'utf8').trim();
  if (text.length >= 120) {
    return false;
  }
  return /^import\s*(?:\.\/)?["'][^"']*vendor[^"']*["'];?\s*$/s.test(text);
}

/**
 * @param {string} home
 */
export function isFrontendBuilt(home) {
  if (!fs.existsSync(path.join(home, STATIC_TPL))) {
    return false;
  }
  if (!fs.existsSync(path.join(home, DASHBOARD_TPL))) {
    return false;
  }
  const entry = dashboardEntryScript(home);
  if (!entry || !fs.existsSync(entry)) {
    return false;
  }
  const { size } = fs.statSync(entry);
  if (size < MIN_DASHBOARD_ENTRY_BYTES) {
    return false;
  }
  if (isBrokenDashboardStub(entry)) {
    return false;
  }
  return true;
}

/**
 * @param {string} home
 */
export function assertFrontendBuilt(home) {
  if (isFrontendBuilt(home)) {
    return;
  }
  const entry = dashboardEntryScript(home);
  const detail = entry && fs.existsSync(entry)
    ? `dashboard entry ${path.basename(entry)} is ${fs.statSync(entry).size} bytes`
    : 'dashboard entry script is missing from the template';
  throw new Error(
    `elpis-repomap front end is missing or broken in ${home} (${detail}). ` +
      `Run: cd ${home} && npm install && npm run build`,
  );
}