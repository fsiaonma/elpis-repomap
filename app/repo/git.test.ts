import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gitText, runGit } from './git';

test('git stopped through its signal rejects with the reason of the stop', async () => {
  assert.match(await gitText(['--version']), /^git version/);

  const controller = new AbortController();
  controller.abort(new Error('stopped by the user'));
  await assert.rejects(runGit(['--version'], { signal: controller.signal }), /stopped by the user/);
});
