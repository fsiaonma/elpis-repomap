import { Injectable } from '@nestjs/common';
import { ConfigService } from '@fsiaonma/elpis/nest';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import { setTimeout as delay } from 'node:timers/promises';
import * as path from 'path';
import { parseReport } from '../../evidence/report';
import type { Report, ReportLanguage } from '../../evidence/types';
import type { StageProgress } from './progress';

/** `cancelled`: stopped by the user. What was ready by then is kept. */
export type AnalysisStatus = 'running' | 'done' | 'failed' | 'cancelled';

/**
 * Pipeline stages (sdd/part1-mvp/plan.md), in the order they run:
 * - `fetch`: take a snapshot of the repository;
 * - `static`: technology stack, directory tree and dependency graph, without a model;
 * - `agents`: the parts a model writes. Skipped when no model is configured.
 */
export type AnalysisStage = 'fetch' | 'static' | 'agents';

const META_FILE = 'meta.json';
const REPORT_FILE = 'report.json';
const RENAME_RETRY_DELAYS = [10, 25, 50, 100];

async function replaceFile(temporary: string, file: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.rename(temporary, file);
      return;
    } catch (error) {
      // A reader outside this store can briefly block replacement on Windows.
      const waitMs = RENAME_RETRY_DELAYS[attempt];
      const code = (error as NodeJS.ErrnoException).code;
      if (waitMs === undefined || process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY')) {
        throw error;
      }
      await delay(waitMs);
    }
  }
}

/** One analysis. Stored at <dataDir>/analyses/<id>/meta.json. */
export interface AnalysisMeta {
  id: string;
  /** The URL or path the user entered, normalised. */
  input: string;
  repoName: string;
  source: 'github' | 'local';
  /** Language the report is written in. */
  language: ReportLanguage;
  /** Full commit SHA. Null until the snapshot exists, or when the directory is not a git repository. */
  commit: string | null;
  /** Whether a local working tree differs from `commit`; null when unknown. */
  dirty: boolean | null;
  status: AnalysisStatus;
  stage: AnalysisStage;
  /** Every stage of the pipeline and how far it got. Absent in records written before stages were tracked. */
  progress?: StageProgress[];
  /** Set when `status` is `failed`. */
  error?: { code: string; message: string };
  /** Claims in the report by source, and how many were rejected. Set when `status` is `done`. */
  claims?: { static: number; inferred: number; verified: number; rejected: number };
  createdAt: string;
  updatedAt: string;
}

/** One agent run, as replayed by the trace page. Stored at <dataDir>/analyses/<id>/runs/<runId>.json. */
export interface StoredRun {
  runId: string;
  agentName: string;
  input: string;
  steps: unknown[];
  output?: string;
}

const RUNS_DIR = 'runs';
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const ID_PATTERN = /^\d{8}-\d{6}-[0-9a-f]{6}$/;

/**
 * File storage for analyses and repository snapshots. No database
 * (sdd/part1-mvp/spec.md §6).
 */
@Injectable()
export class AnalysisStore {
  private readonly analysesDir: string;
  private readonly reposDir: string;
  private readonly fileOperations = new Map<string, Promise<unknown>>();

  constructor(configService: ConfigService) {
    const configured = (configService.get('repomap.dataDir') as string | undefined) ?? './data';
    const dataDir = path.resolve(process.cwd(), configured);
    this.analysesDir = path.join(dataDir, 'analyses');
    this.reposDir = path.join(dataDir, 'repos');
  }

  /** A new id that sorts by creation time, e.g. `20261207-153045-a1b2c3`. */
  newId(): string {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    return `${stamp}-${randomBytes(3).toString('hex')}`;
  }

  /** Where the repository snapshot of an analysis lives. */
  snapshotDir(id: string): string {
    this.assertId(id);
    return path.join(this.reposDir, id);
  }

  /** All analyses, newest first. Empty when the data directory does not exist yet. */
  async list(): Promise<AnalysisMeta[]> {
    let entries: string[];
    try {
      entries = await fs.readdir(this.analysesDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const metas: AnalysisMeta[] = [];
    for (const id of entries) {
      if (!ID_PATTERN.test(id)) {
        continue;
      }
      const meta = await this.readMeta(id);
      if (meta) {
        metas.push(meta);
      }
    }

    return metas.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async get(id: string): Promise<AnalysisMeta | null> {
    return ID_PATTERN.test(id) ? this.readMeta(id) : null;
  }

  async save(meta: AnalysisMeta): Promise<void> {
    await this.write(meta.id, META_FILE, JSON.stringify(meta, null, 2));
  }

  async saveReport(report: Report): Promise<void> {
    await this.write(report.id, REPORT_FILE, JSON.stringify(report));
  }

  /**
   * The report of an analysis, or null when it has none (yet). Throws
   * `ReportFormatError` for a report written by another schema version.
   */
  async getReport(id: string): Promise<Report | null> {
    if (!ID_PATTERN.test(id)) {
      return null;
    }
    const raw = await this.read(id, REPORT_FILE);
    return raw === null ? null : parseReport(JSON.parse(raw));
  }

  /**
   * Keep what an agent run did next to the report that cites it, so the
   * replay does not depend on any other record of the run.
   */
  async saveRun(id: string, run: StoredRun): Promise<void> {
    if (!RUN_ID_PATTERN.test(run.runId)) {
      throw new Error(`Invalid run id: ${run.runId}`);
    }
    await this.write(id, path.join(RUNS_DIR, `${run.runId}.json`), JSON.stringify(run));
  }

  async getRun(id: string, runId: string): Promise<StoredRun | null> {
    if (!ID_PATTERN.test(id) || !RUN_ID_PATTERN.test(runId)) {
      return null;
    }
    const raw = await this.read(id, path.join(RUNS_DIR, `${runId}.json`));
    return raw === null ? null : (JSON.parse(raw) as StoredRun);
  }

  /** Write through a temporary file so a reader never sees a half-written file. */
  private async write(id: string, name: string, content: string): Promise<void> {
    this.assertId(id);
    const file = path.join(this.analysesDir, id, name);
    await this.withFile(file, async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        await fs.writeFile(temporary, content);
        await replaceFile(temporary, file);
      } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => undefined);
        throw error;
      }
    });
  }

  private assertId(id: string): void {
    if (!ID_PATTERN.test(id)) {
      throw new Error(`Invalid analysis id: ${id}`);
    }
  }

  private async readMeta(id: string): Promise<AnalysisMeta | null> {
    const raw = await this.read(id, META_FILE);
    return raw === null ? null : (JSON.parse(raw) as AnalysisMeta);
  }

  private async read(id: string, name: string): Promise<string | null> {
    const file = path.join(this.analysesDir, id, name);
    try {
      return await this.withFile(file, () => fs.readFile(file, 'utf-8'));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return null;
      }
      throw error;
    }
  }

  /** Windows can refuse to replace a file until every reader has closed it. */
  private async withFile<T>(file: string, operation: () => Promise<T>): Promise<T> {
    if (process.platform !== 'win32') {
      return operation();
    }
    const previous = this.fileOperations.get(file);
    const current = previous ? previous.then(operation, operation) : operation();
    this.fileOperations.set(file, current);
    try {
      return await current;
    } finally {
      if (this.fileOperations.get(file) === current) {
        this.fileOperations.delete(file);
      }
    }
  }
}
