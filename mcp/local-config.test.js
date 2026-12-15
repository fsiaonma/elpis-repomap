import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { configLocalPath, isModelConfigured, writeLocalConfig } from './lib/local-config.js';

test('writeLocalConfig creates a loadable module with the key', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'repomap-cfg-'));
  writeLocalConfig(home, { apiKey: 'sk-test-key-12345', model: 'qwen4-max' });
  assert.equal(isModelConfigured(home), true);
  const text = fs.readFileSync(configLocalPath(home), 'utf8');
  assert.match(text, /sk-test-key-12345/);
  assert.doesNotMatch(text, /sk-your-key-here/);
});