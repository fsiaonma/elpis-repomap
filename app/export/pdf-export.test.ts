import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChromeExecutable, PdfExportError, renderHtmlToPdf } from './pdf-export';

// Node exposes this hook at runtime, as used in scripts/eval-preload.js.
const processPrototype = ChildProcess.prototype as ChildProcess & {
  spawn(options: { file: string; args: string[] }): number;
};

test('browser discovery does not spawn helper commands or use directories as executables', async (t) => {
  const original = process.env.CHROME_PATH;
  t.after(() => {
    if (original === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = original;
  });
  process.env.CHROME_PATH = __dirname;
  const spawn = t.mock.method(processPrototype, 'spawn', () => { throw new Error('unexpected helper'); });
  t.mock.method(fs, 'access', async (file: string) => {
    if (file !== __dirname) throw new Error('not installed');
  });
  assert.equal(await findChromeExecutable(), null);
  assert.equal(spawn.mock.callCount(), 0);
});

test('explicit PDF export passes only fixed flags and isolated paths, and cleans up after failure', async (t) => {
  const original = process.env.CHROME_PATH;
  process.env.CHROME_PATH = process.execPath;
  t.after(() => {
    if (original === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = original;
  });
  const calls: { file: string; args: string[] }[] = [];
  // As in eval-preload, intercept after Node has selected the executable. Do not start a browser.
  t.mock.method(processPrototype, 'spawn', (options: { file: string; args: string[] }) => {
    calls.push(options);
    throw new Error('simulated browser failure');
  });
  await assert.rejects(renderHtmlToPdf('<p>REPORT_CONTENT</p>'), (error: unknown) =>
    error instanceof PdfExportError && error.code === 'PDF_RENDER_FAILED');
  assert.equal(calls.length, 1);
  const [{ file, args }] = calls;
  assert.equal(file, process.execPath);
  assert.ok(args.includes('--headless'));
  assert.ok(!args.includes('--no-sandbox'));
  assert.ok(!args.join(' ').includes('REPORT_CONTENT'));
  const html = fileURLToPath(args.at(-1)!);
  const dir = path.dirname(html);
  assert.ok(args.includes('--print-to-pdf=' + path.join(dir, 'report.pdf')));
  assert.ok(args.includes('--user-data-dir=' + path.join(dir, 'profile')));
  assert.equal(existsSync(dir), false);
});
