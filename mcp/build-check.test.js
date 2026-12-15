import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DASHBOARD_TPL,
  STATIC_TPL,
  dashboardEntryScript,
  isFrontendBuilt,
} from './lib/build-check.js';

function writeDashboardBuild(home, { entryBody, entryName = 'entry.dashboard-test.js' }) {
  const dist = path.join(home, 'app/public/dist/prod/js');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(home, STATIC_TPL), '<html></html>');
  fs.writeFileSync(
    path.join(home, DASHBOARD_TPL),
    `<script type="module" src="/dist/prod/js/${entryName}"></script>`,
  );
  fs.writeFileSync(path.join(dist, entryName), entryBody);
}

test('isFrontendBuilt rejects vendor-only dashboard stub', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'repomap-build-'));
  writeDashboardBuild(home, { entryBody: 'import"./vendor-C8utv3zr.js";' });
  assert.equal(isFrontendBuilt(home), false);
});

test('isFrontendBuilt accepts a non-trivial dashboard chunk', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'repomap-build-'));
  writeDashboardBuild(home, { entryBody: `console.log('${'x'.repeat(3000)}');` });
  assert.equal(isFrontendBuilt(home), true);
  assert.ok(dashboardEntryScript(home)?.endsWith('entry.dashboard-test.js'));
});

test('isFrontendBuilt passes on this repo after npm run build:web', () => {
  const home = path.resolve(import.meta.dirname, '..');
  const tpl = path.join(home, DASHBOARD_TPL);
  if (!fs.existsSync(tpl)) {
    return;
  }
  assert.equal(isFrontendBuilt(home), true);
});