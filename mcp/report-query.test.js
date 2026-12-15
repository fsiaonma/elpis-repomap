import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fileDependencies, findClaims } from './lib/report-query.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../fixtures/expected/js-app.json'), 'utf8'),
);

/** Fixture stores section output shape; wrap as a minimal report. */
const report = {
  graphs: fixture.graphs ?? [],
  claims: fixture.claims ?? [],
  sections: fixture.sections,
};

test('fileDependencies lists imports and importers with evidence', () => {
  const out = fileDependencies(report, 'src/App.vue', 'both');
  assert.equal(out.file, 'src/App.vue');
  assert.ok(out.imports.length >= 2);
  assert.match(out.imports[0].text, /import/i);
  assert.ok(out.imports[0].evidence.length > 0);
});

test('findClaims returns matches with limit', () => {
  const out = findClaims(report, 'express', 3);
  assert.ok(out.matches.length >= 1);
  assert.ok(out.matches.length <= 3);
});