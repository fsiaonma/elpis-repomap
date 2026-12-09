import { Injectable } from '@nestjs/common';

/**
 * Progress of an analysis while it runs.
 *
 * The stages are fixed and run in this order. What a page receives uses the
 * three event names elpis streams with (sdd/part1-mvp/spec.md §6):
 * - `step`: a stage changed state;
 * - `delta`: something happened inside the running stage;
 * - `done`: the analysis ended.
 */
export const STAGE_KEYS = ['fetch', 'static', 'architecture', 'flows', 'translate', 'assemble'] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

/**
 * - `skipped`: not needed, with the reason in `detail` (no model is configured);
 * - `failed`: went wrong, with the reason in `detail`. For the stages a model
 *   works in, the analysis goes on without that part;
 * - `stopped`: the analysis was stopped by the user during or before it.
 */
export type StageState = 'pending' | 'running' | 'done' | 'skipped' | 'failed' | 'stopped';

export interface StageProgress {
  key: StageKey;
  state: StageState;
  startedAt?: string;
  endedAt?: string;
  detail?: string;
}

/** What a model run has done so far. Counts and names only, never code. */
export interface StageActivity {
  stage: StageKey;
  modelCalls: number;
  skillCalls: number;
  /** The latest thing the model asked for, e.g. `read-file src/app.ts`. */
  action?: string;
}

export interface ProgressEnd {
  status: 'done' | 'failed' | 'cancelled';
  error?: { code: string; message: string };
}

export type ProgressEvent =
  | { event: 'step'; data: StageProgress }
  | { event: 'delta'; data: StageActivity }
  | { event: 'done'; data: ProgressEnd };

type Listener = (event: ProgressEvent) => void;

interface Live {
  stages: StageProgress[];
  activity?: StageActivity;
  listeners: Set<Listener>;
}

/**
 * Holds the progress of the analyses that are running in this process and
 * passes every change on to whoever is watching. In memory only: what must
 * outlast the run is written to the analysis record by the pipeline.
 */
@Injectable()
export class ProgressHub {
  private readonly live = new Map<string, Live>();

  /** Start tracking an analysis: every stage pending. */
  open(id: string): StageProgress[] {
    const stages = STAGE_KEYS.map((key): StageProgress => ({ key, state: 'pending' }));
    this.live.set(id, { stages, listeners: new Set() });
    return stages.map((stage) => ({ ...stage }));
  }

  /** Change the state of one stage. Returns all stages, to be stored. */
  set(id: string, key: StageKey, state: StageState, detail?: string): StageProgress[] {
    const entry = this.live.get(id);
    if (!entry) {
      return [];
    }
    const stage = entry.stages.find((candidate) => candidate.key === key);
    if (stage) {
      const now = new Date().toISOString();
      stage.state = state;
      if (state === 'running') {
        stage.startedAt = now;
      } else if (state !== 'pending') {
        stage.endedAt = now;
      }
      if (detail !== undefined) {
        stage.detail = detail;
      }
      if (entry.activity?.stage === key && state !== 'running') {
        delete entry.activity;
      }
      this.emit(entry, { event: 'step', data: { ...stage } });
    }
    return entry.stages.map((item) => ({ ...item }));
  }

  /** Mark what was running or still to come as stopped. Returns all stages. */
  stopRemaining(id: string): StageProgress[] {
    const entry = this.live.get(id);
    if (!entry) {
      return [];
    }
    for (const stage of entry.stages) {
      if (stage.state === 'running' || stage.state === 'pending') {
        this.set(id, stage.key, 'stopped');
      }
    }
    return entry.stages.map((item) => ({ ...item }));
  }

  activity(id: string, activity: StageActivity): void {
    const entry = this.live.get(id);
    if (!entry) {
      return;
    }
    entry.activity = activity;
    this.emit(entry, { event: 'delta', data: activity });
  }

  /** The analysis ended: tell the watchers and forget it. */
  finish(id: string, end: ProgressEnd): void {
    const entry = this.live.get(id);
    if (!entry) {
      return;
    }
    this.live.delete(id);
    this.emit(entry, { event: 'done', data: end });
    entry.listeners.clear();
  }

  /** Where a running analysis stands, or undefined when it is not running here. */
  snapshot(id: string): { stages: StageProgress[]; activity?: StageActivity } | undefined {
    const entry = this.live.get(id);
    if (!entry) {
      return undefined;
    }
    return {
      stages: entry.stages.map((stage) => ({ ...stage })),
      ...(entry.activity ? { activity: { ...entry.activity } } : {}),
    };
  }

  /** Watch a running analysis. Returns how to stop watching, or undefined when it is not running here. */
  subscribe(id: string, listener: Listener): (() => void) | undefined {
    const entry = this.live.get(id);
    if (!entry) {
      return undefined;
    }
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
    };
  }

  private emit(entry: Live, event: ProgressEvent): void {
    for (const listener of [...entry.listeners]) {
      try {
        listener(event);
      } catch {
        // A watcher that went away must not disturb the analysis.
        entry.listeners.delete(listener);
      }
    }
  }
}
