import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ConfigService, LangGraphOrchestratorService } from '@fsiaonma/elpis/nest';
import type { AgentRunEnd, ModelUsage } from '../../evidence/types';

/** Set by elpis as the output of a run that used up its steps (agent.graph.ts). */
const MAX_ITERATIONS_OUTPUT = 'Reached maximum iterations without a final answer.';
const MAX_ERROR_LENGTH = 300;

export interface AgentRunRequest {
  agent: string;
  input: string;
  /** Handed to every skill of the run. */
  context: Record<string, unknown>;
  /** The run is stopped after this long. */
  timeoutMs: number;
  /** Aborting it stops the run. */
  signal?: AbortSignal;
  /** Called as the run goes on, with what it has done so far. */
  onProgress?: (progress: AgentRunProgress) => void;
}

/** Counts and names only, never code. */
export interface AgentRunProgress {
  modelCalls: number;
  skillCalls: number;
  /** The latest thing the model asked for, e.g. `read-file src/app.ts`. */
  action?: string;
}

export interface AgentRunOutcome {
  /** Missing when the run did not finish. */
  runId?: string;
  ended: AgentRunEnd;
  /** Set when `ended` is `error`. Safe to show: no credentials. */
  error?: string;
  durationMs: number;
  modelCalls: number;
  skillCalls: number;
  usage?: ModelUsage;
  /** What the run did, step by step. Kept with the analysis so it can be replayed. */
  record?: AgentRunRecord;
}

/** The steps of one run, in the shape of an elpis trace. */
export interface AgentRunRecord {
  agentName: string;
  input: string;
  steps: unknown[];
  output?: string;
}

export interface ModelInfo {
  /** False when no key is set, so nothing can be sent to a model. */
  ready: boolean;
  model?: string;
  /** Host of the service the code is sent to. */
  endpoint?: string;
}

/**
 * Runs agents for the pipeline. A class, so that it can be the injection
 * token and tests can put a scripted runner in its place.
 */
export abstract class AgentRunner {
  abstract model(): ModelInfo;
  abstract run(request: AgentRunRequest): Promise<AgentRunOutcome>;
}

/** An error message that can be stored and shown: no key material, bounded length. */
export function describeRunError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const cleaned = raw
    .replace(/\b(sk|ghp|gho|github_pat)[-_][A-Za-z0-9_*.-]{4,}/g, '[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > MAX_ERROR_LENGTH ? `${cleaned.slice(0, MAX_ERROR_LENGTH)}…` : cleaned;
}

interface StepLike {
  type?: unknown;
  usage?: Partial<ModelUsage>;
  action?: unknown;
}

const MAX_ACTION_LENGTH = 120;

/**
 * What a planning step asked for, as one short line: the skill and the path
 * or search text it was given. Undefined for any other step.
 */
export function describeAction(step: StepLike): string | undefined {
  if (step.type !== 'plan' || typeof step.action !== 'object' || step.action === null) {
    return undefined;
  }
  const action = step.action as { name?: unknown; args?: unknown };
  if (typeof action.name !== 'string' || action.name === '') {
    return undefined;
  }
  const args = (typeof action.args === 'object' && action.args !== null ? action.args : {}) as Record<string, unknown>;
  const subject = [args.path, args.query].find((value) => typeof value === 'string' && value !== '');
  const text = (typeof subject === 'string' ? `${action.name} ${subject}` : action.name).replace(/\s+/g, ' ');
  return text.length > MAX_ACTION_LENGTH ? `${text.slice(0, MAX_ACTION_LENGTH)}…` : text;
}

/**
 * Whether a finished run used up its steps. elpis reports that through the
 * output text, but gives the same text to a run whose model stopped with an
 * empty answer; in that run the last planning step says the model was done.
 */
export function ranOutOfSteps(output: string, steps: readonly StepLike[]): boolean {
  if (output !== MAX_ITERATIONS_OUTPUT) {
    return false;
  }
  const lastPlan = [...steps].reverse().find((step) => step.type === 'plan');
  const action = lastPlan?.action as { type?: unknown } | null | undefined;
  return !(typeof action === 'object' && action !== null && action.type === 'final');
}

/** Add up model calls, skill calls and token usage from the steps of a run. */
export function tallySteps(steps: readonly StepLike[]): Pick<AgentRunOutcome, 'modelCalls' | 'skillCalls' | 'usage'> {
  let modelCalls = 0;
  let skillCalls = 0;
  let usage: ModelUsage | undefined;
  for (const step of steps) {
    if (step.type === 'plan') {
      modelCalls += 1;
      if (step.usage) {
        usage ??= { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
        usage.inputTokens += Number(step.usage.inputTokens) || 0;
        usage.outputTokens += Number(step.usage.outputTokens) || 0;
        usage.totalTokens += Number(step.usage.totalTokens) || 0;
      }
    } else if (step.type === 'skill' || step.type === 'tool') {
      skillCalls += 1;
    }
  }
  return { modelCalls, skillCalls, ...(usage ? { usage } : {}) };
}

interface LlmEntry {
  provider?: unknown;
  baseURL?: unknown;
  model?: unknown;
  apiKey?: unknown;
  use?: unknown;
}

/** Keys that are placeholders, not keys: the template's and the one elpis itself refuses. */
const PLACEHOLDER_KEYS = new Set(['', 'xxxx', 'sk-your-key-here']);

/**
 * Runs agents through the elpis Orchestrator, never by calling a model
 * directly (sdd/part1-mvp/spec.md §9, item 6): that is what gives every run a
 * trace that can be replayed.
 */
@Injectable()
export class ElpisAgentRunner extends AgentRunner {
  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly configService: ConfigService,
  ) {
    super();
  }

  model(): ModelInfo {
    const ai = this.configService.get('ai') as
      | { llm?: { default?: unknown; models?: Record<string, LlmEntry> } }
      | undefined;
    const name = typeof ai?.llm?.default === 'string' ? ai.llm.default : undefined;
    const entry = name === undefined ? undefined : ai?.llm?.models?.[name];
    if (!entry) {
      return { ready: false };
    }

    const info: ModelInfo = { ready: false };
    if (typeof entry.model === 'string' && entry.model !== '') {
      info.model = entry.model;
    } else if (name !== undefined) {
      info.model = name;
    }
    if (typeof entry.baseURL === 'string') {
      try {
        info.endpoint = new URL(entry.baseURL).host;
      } catch {
        // Not a URL; elpis will report it when the model is called.
      }
    }
    // A custom provider class brings its own credentials.
    info.ready =
      typeof entry.use === 'function' ||
      (typeof entry.apiKey === 'string' && !PLACEHOLDER_KEYS.has(entry.apiKey.trim()));
    return info;
  }

  async run(request: AgentRunRequest): Promise<AgentRunOutcome> {
    const startedAt = Date.now();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, request.timeoutMs);
    const onAbort = (): void => controller.abort();
    if (request.signal?.aborted) {
      onAbort();
    } else {
      request.signal?.addEventListener('abort', onAbort, { once: true });
    }
    const progress: AgentRunProgress = { modelCalls: 0, skillCalls: 0 };

    const steps: StepLike[] = [];
    let done: { runId: string; output: string; steps: StepLike[] } | undefined;
    let failure: unknown;
    try {
      // Looked up when needed: the Orchestrator lives in elpis's own module.
      const orchestrator = this.moduleRef.get(LangGraphOrchestratorService, { strict: false });
      // Streamed, so that what the run did is known even when it is cut short.
      const events = orchestrator.streamRun(request.agent, request.input, {
        context: request.context,
        signal: controller.signal,
      });
      for await (const event of events) {
        if (event.event === 'step') {
          steps.push(event.data);
          const step = event.data as StepLike;
          if (step.type === 'plan') {
            progress.modelCalls += 1;
            const action = describeAction(step);
            if (action !== undefined) {
              progress.action = action;
            }
          } else if (step.type === 'skill' || step.type === 'tool') {
            progress.skillCalls += 1;
          } else {
            // Nothing a watcher would see change.
            continue;
          }
          request.onProgress?.({ ...progress });
        } else if (event.event === 'done') {
          done = event.data;
        }
      }
    } catch (error) {
      failure = error;
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
    }

    const outcome: AgentRunOutcome = {
      ended: 'completed',
      durationMs: Date.now() - startedAt,
      ...tallySteps(done?.steps ?? steps),
    };
    if (done) {
      outcome.runId = done.runId;
    }
    outcome.record = {
      agentName: request.agent,
      input: request.input,
      steps: done?.steps ?? steps,
      ...(done ? { output: done.output } : {}),
    };
    if (timedOut) {
      outcome.ended = 'timeout';
    } else if (failure !== undefined || !done) {
      outcome.ended = 'error';
      outcome.error = describeRunError(failure ?? 'The run ended without a result.');
    } else if (ranOutOfSteps(done.output, done.steps)) {
      outcome.ended = 'max-iterations';
    }
    return outcome;
  }
}
