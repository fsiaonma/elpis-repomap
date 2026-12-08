import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ModuleRef } from '@nestjs/core';
import type { ConfigService } from '@fsiaonma/elpis/nest';
import { AgentRunProgress, describeAction, describeRunError, ElpisAgentRunner, tallySteps } from './agent-runner';

function runnerWith(llm: unknown, orchestrator?: unknown): ElpisAgentRunner {
  const config = { get: (key: string) => (key === 'ai' ? { llm } : undefined) } as unknown as ConfigService;
  const moduleRef = { get: () => orchestrator } as unknown as ModuleRef;
  return new ElpisAgentRunner(moduleRef, config);
}

const entry = { provider: 'openai-compatible', baseURL: 'https://models.example.com/v1/', model: 'reader-1' };

test('a model is ready only when it has a real key', () => {
  for (const apiKey of [undefined, '', '   ', 'xxxx', 'sk-your-key-here', 42]) {
    const info = runnerWith({ default: 'm', models: { m: { ...entry, apiKey } } }).model();
    assert.equal(info.ready, false, JSON.stringify(apiKey));
  }
  assert.deepEqual(runnerWith({ default: 'm', models: { m: { ...entry, apiKey: 'sk-real' } } }).model(), {
    ready: true,
    model: 'reader-1',
    endpoint: 'models.example.com',
  });
  assert.equal(runnerWith(undefined).model().ready, false);
  assert.equal(runnerWith({ default: 'other', models: { m: { ...entry, apiKey: 'sk-real' } } }).model().ready, false);
  // A provider class of the user's own brings its own credentials.
  assert.equal(runnerWith({ default: 'm', models: { m: { use: class {} } } }).model().ready, true);
});

test('the description of the model never includes the key', () => {
  const info = runnerWith({ default: 'm', models: { m: { ...entry, apiKey: 'sk-real-key-123456' } } }).model();
  assert.ok(!JSON.stringify(info).includes('sk-real'));
});

test('error messages are stored without credentials', () => {
  assert.equal(
    describeRunError(new Error('401 Incorrect API key provided: sk-ws-abc123DEF456. Authorization: Bearer sk-ws-abc123DEF456')),
    '401 Incorrect API key provided: [redacted] Authorization: Bearer [redacted]',
  );
  assert.equal(describeRunError('clone failed for ghp_abcdefghijklmnop'), 'clone failed for [redacted]');
  assert.equal(describeRunError(new Error('x'.repeat(1000))).length, 301);
});

test('steps are tallied into model calls, skill calls and usage', () => {
  assert.deepEqual(
    tallySteps([
      { type: 'plan', usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 } },
      { type: 'skill' },
      { type: 'skill' },
      { type: 'observe' },
      { type: 'plan', usage: { inputTokens: 200, outputTokens: 20, totalTokens: 220 } },
      { type: 'final' },
    ]),
    { modelCalls: 2, skillCalls: 2, usage: { inputTokens: 300, outputTokens: 30, totalTokens: 330 } },
  );
  assert.deepEqual(tallySteps([{ type: 'plan' }, { type: 'final' }]), { modelCalls: 1, skillCalls: 0 });
});

function orchestratorYielding(events: unknown[], failure?: Error, delayMs = 0) {
  return {
    streamRun(_agent: string, _input: string, options: { signal: AbortSignal }) {
      return (async function* () {
        for (const event of events) {
          yield event;
        }
        if (delayMs > 0) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, delayMs);
            options.signal.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(new Error('agent run aborted'));
            });
          });
        }
        if (failure) {
          throw failure;
        }
      })();
    },
  };
}

const request = { agent: 'architect', input: 'go', context: {}, timeoutMs: 5000 };
const plan = { event: 'step', data: { type: 'plan', usage: { inputTokens: 5, outputTokens: 1, totalTokens: 6 } } };
const skill = { event: 'step', data: { type: 'skill' } };
const llm = { default: 'm', models: { m: { ...entry, apiKey: 'sk-real' } } };

test('a finished run reports its id and what it used', async () => {
  const done = { event: 'done', data: { runId: 'run-1', output: 'Done.', steps: [plan.data, skill.data, plan.data] } };
  const outcome = await runnerWith(llm, orchestratorYielding([plan, skill, plan, done])).run(request);
  assert.equal(outcome.ended, 'completed');
  assert.equal(outcome.runId, 'run-1');
  assert.equal(outcome.modelCalls, 2);
  assert.equal(outcome.skillCalls, 1);
  assert.deepEqual(outcome.usage, { inputTokens: 10, outputTokens: 2, totalTokens: 12 });
});

test('a run that used up its steps is reported as such', async () => {
  const done = { event: 'done', data: { runId: 'run-1', output: 'Reached maximum iterations without a final answer.', steps: [plan.data] } };
  assert.equal((await runnerWith(llm, orchestratorYielding([plan, done])).run(request)).ended, 'max-iterations');
});

test('a model that stops with an empty answer has not used up its steps', async () => {
  // elpis gives such a run the same output text as one that ran out of steps.
  const stopped = { type: 'plan', action: { type: 'final', output: '' } };
  const final = { type: 'final', output: '' };
  const done = {
    event: 'done',
    data: { runId: 'run-1', output: 'Reached maximum iterations without a final answer.', steps: [plan.data, stopped, final] },
  };
  assert.equal((await runnerWith(llm, orchestratorYielding([plan, done])).run(request)).ended, 'completed');
});

test('a failed run keeps what is known of it, with a message that is safe to show', async () => {
  const outcome = await runnerWith(llm, orchestratorYielding([plan, skill], new Error('403 quota exhausted for sk-ws-abc123DEF456'))).run(request);
  assert.equal(outcome.ended, 'error');
  assert.equal(outcome.error, '403 quota exhausted for [redacted]');
  assert.equal(outcome.runId, undefined);
  assert.equal(outcome.modelCalls, 1);
  assert.equal(outcome.skillCalls, 1);
});

test('a run is stopped at the time limit', async () => {
  const outcome = await runnerWith(llm, orchestratorYielding([plan], undefined, 10_000)).run({ ...request, timeoutMs: 30 });
  assert.equal(outcome.ended, 'timeout');
  assert.equal(outcome.error, undefined);
  assert.equal(outcome.modelCalls, 1);
  assert.ok(outcome.durationMs < 2000);
});

test('a run is stopped when its signal is aborted, and that is not a timeout', async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 30);
  const outcome = await runnerWith(llm, orchestratorYielding([plan], undefined, 10_000)).run({ ...request, signal: controller.signal });
  assert.notEqual(outcome.ended, 'timeout');
  assert.notEqual(outcome.ended, 'completed');
  assert.ok(outcome.durationMs < 2000);
});

test('progress is reported after every step, as counts and the latest action', async () => {
  const read = { event: 'step', data: { type: 'plan', action: { type: 'skill', name: 'read-file', args: { path: 'src/app.ts', startLine: 1 } } } };
  const done = { event: 'done', data: { runId: 'run-1', output: 'Done.', steps: [] } };
  const seen: AgentRunProgress[] = [];
  const observe = { event: 'step', data: { type: 'observe' } };
  await runnerWith(llm, orchestratorYielding([read, skill, observe, plan, done])).run({ ...request, onProgress: (progress) => seen.push(progress) });
  assert.deepEqual(seen, [
    { modelCalls: 1, skillCalls: 0, action: 'read-file src/app.ts' },
    { modelCalls: 1, skillCalls: 1, action: 'read-file src/app.ts' },
    { modelCalls: 2, skillCalls: 1, action: 'read-file src/app.ts' },
  ]);
});

test('an action is described by the skill and what it was pointed at, never by content', () => {
  assert.equal(describeAction({ type: 'plan', action: { name: 'search-code', args: { query: 'createServer' } } }), 'search-code createServer');
  assert.equal(describeAction({ type: 'plan', action: { name: 'static-facts', args: { path: '' } } }), 'static-facts');
  assert.equal(describeAction({ type: 'plan', action: { name: 'submit-claims', args: { claims: [{ text: 'secret thought' }] } } }), 'submit-claims');
  assert.equal(describeAction({ type: 'skill', action: { name: 'read-file' } }), undefined);
  assert.equal(describeAction({ type: 'plan', action: { type: 'final' } }), undefined);
  assert.ok((describeAction({ type: 'plan', action: { name: 'read-file', args: { path: 'x'.repeat(500) } } }) ?? '').length <= 121);
});
