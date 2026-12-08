import { Injectable } from '@nestjs/common';
import { ConfigService } from '@fsiaonma/elpis/nest';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';

export type AnalysisStatus = 'running' | 'done' | 'failed';

/** Pipeline stages (sdd/part1-mvp/plan.md). Only `fetch` exists so far. */
export type AnalysisStage = 'fetch';

/** One analysis. Stored at <dataDir>/analyses/<id>/meta.json. */
export interface AnalysisMeta {
  id: string;
  /** The URL or path the user entered, normalised. */
  input: string;
  repoName: string;
  source: 'github' | 'local';
  /** Full commit SHA. Null until the snapshot exists, or when the directory is not a git repository. */
  commit: string | null;
  /** Whether a local working tree differs from `commit`; null when unknown. */
  dirty: boolean | null;
  status: AnalysisStatus;
  stage: AnalysisStage;
  /** Set when `status` is `failed`. */
  error?: { code: string; message: string };
  createdAt: string;
  updatedAt: string;
}

const ID_PATTERN = /^\d{8}-\d{6}-[0-9a-f]{6}$/;

/**
 * File storage for analyses and repository snapshots. No database
 * (sdd/part1-mvp/spec.md §6).
 */
@Injectable()
export class AnalysisStore {
  private readonly analysesDir: string;
  private readonly reposDir: string;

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

  /** Write through a temporary file so a reader never sees a half-written meta. */
  async save(meta: AnalysisMeta): Promise<void> {
    this.assertId(meta.id);
    const dir = path.join(this.analysesDir, meta.id);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'meta.json');
    const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(meta, null, 2));
    await fs.rename(temporary, file);
  }

  private assertId(id: string): void {
    if (!ID_PATTERN.test(id)) {
      throw new Error(`Invalid analysis id: ${id}`);
    }
  }

  private async readMeta(id: string): Promise<AnalysisMeta | null> {
    const file = path.join(this.analysesDir, id, 'meta.json');
    let raw: string;
    try {
      raw = await fs.readFile(file, 'utf-8');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return null;
      }
      throw error;
    }
    return JSON.parse(raw) as AnalysisMeta;
  }
}
