import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeSpans, TranslationJob, translationTask } from './translations';

const items = [
  { id: 'arch:server', label: 'HTTP server', text: 'Starts in `app/main.ts` and calls `listen()`.' },
  { id: 'flow:login:check', text: 'Compares the password.' },
];

test('code in a text is what stands between backticks', () => {
  assert.deepEqual(codeSpans('Starts in `app/main.ts` and calls `listen()`.'), ['app/main.ts', 'listen()']);
  assert.deepEqual(codeSpans('No code here.'), []);
});

test('a translation is kept when it is of a known item, in the language asked for, with the code intact', () => {
  const job = new TranslationJob('zh', items);
  const result = job.submit({
    items: [
      { id: 'arch:server', label: 'HTTP 服务', text: '从 `app/main.ts` 启动，并调用 `listen()`。' },
      { id: 'flow:login:check', text: '比对密码。', label: '多余的标签' },
    ],
  });
  assert.deepEqual(result, { accepted: ['arch:server', 'flow:login:check'], rejected: [], remaining: 0 });
  assert.deepEqual(job.results().get('arch:server'), { label: 'HTTP 服务', text: '从 `app/main.ts` 启动，并调用 `listen()`。' });
  // An item without a label gets none, whatever was sent.
  assert.deepEqual(job.results().get('flow:login:check'), { text: '比对密码。' });
});

test('what does not pass is rejected with the reason, and can be sent again', () => {
  const job = new TranslationJob('zh', items);
  const first = job.submit({
    items: [
      { id: 'arch:server', label: 'HTTP 服务', text: '从 app/main.ts 启动，并调用 `listen()`。' },
      { id: 'flow:login:check', text: 'Compares the password.' },
      { id: 'arch:unknown', text: '不存在的条目。' },
      { id: 'arch:server', text: '从 `app/main.ts` 启动，并调用 `listen()`。' },
      'not an object',
    ],
  });
  assert.deepEqual(first.accepted, []);
  assert.deepEqual(first.rejected.map((entry) => entry.id), ['arch:server', 'flow:login:check', 'arch:unknown', 'arch:server', '']);
  assert.match(first.rejected[0]?.reason ?? '', /`app\/main\.ts`/);
  assert.match(first.rejected[1]?.reason ?? '', /not in Chinese/);
  assert.match(first.rejected[3]?.reason ?? '', /label is required/);
  assert.equal(first.remaining, 2);

  const second = job.submit({ items: [{ id: 'arch:server', label: 'HTTP 服务', text: '从 `app/main.ts` 启动，并调用 `listen()`。' }] });
  assert.deepEqual(second.accepted, ['arch:server']);
  assert.equal(second.remaining, 1);
});

test('input that is not a list of items is refused as a whole', () => {
  const job = new TranslationJob('zh', items);
  assert.equal(job.submit(null).rejected.length, 1);
  assert.equal(job.submit({ items: 'all of them' }).rejected.length, 1);
  assert.equal(job.remaining(), 2);
});

test('into English: a text left in Chinese is rejected', () => {
  const job = new TranslationJob('en', [{ id: 'arch:a', label: '路由', text: '把请求交给 `Router`。' }]);
  const left = job.submit({ items: [{ id: 'arch:a', label: '路由', text: '把请求交给 `Router`。' }] });
  assert.match(left.rejected[0]?.reason ?? '', /not in English/);
  const done = job.submit({ items: [{ id: 'arch:a', label: 'Router', text: 'Hands the request to `Router`.' }] });
  assert.deepEqual(done.accepted, ['arch:a']);
});

test('the task names the language and carries the items as data', () => {
  const task = translationTask(new TranslationJob('zh', items));
  assert.match(task, /Simplified Chinese/);
  assert.deepEqual(JSON.parse(task.slice(task.indexOf('\n\n') + 2)), items);
});
