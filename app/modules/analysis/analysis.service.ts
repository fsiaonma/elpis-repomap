import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@fsiaonma/elpis/nest';
import { RepoError } from '../../repo/errors';
import { createSnapshot, SnapshotLimits } from '../../repo/snapshot';
import { assertLocalPathAllowed, parseRepoInput, RepoSource } from '../../repo/source';
import { AnalysisMeta, AnalysisStore } from './analysis.store';

/** Used when the configuration has no value; config/config.default.js is the documented source. */
const FALLBACK_LIMITS: SnapshotLimits = {
  maxFiles: 20_000,
  maxFileBytes: 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
};
const FALLBACK_CLONE_TIMEOUT_MS = 5 * 60 * 1000;

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Creates analyses and runs their pipeline. For now the pipeline is the
 * `fetch` stage only: take a snapshot of the repository.
 */
@Injectable()
export class AnalysisService implements OnModuleInit {
  private readonly logger = new Logger(AnalysisService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly store: AnalysisStore,
  ) {}

  /**
   * Analyses run inside this process, so one that is still `running` at
   * startup was cut off by a restart and will never finish.
   */
  async onModuleInit(): Promise<void> {
    for (const meta of await this.store.list()) {
      if (meta.status === 'running') {
        await this.store.save({
          ...meta,
          status: 'failed',
          error: { code: 'INTERRUPTED', message: 'The server stopped before this analysis finished.' },
          updatedAt: new Date().toISOString(),
        });
      }
    }
  }

  /**
   * Validate the input, record the analysis and start it in the background.
   * Rejects with a `RepoError` when the input is not acceptable.
   */
  async create(input: string): Promise<AnalysisMeta> {
    const source = await parseRepoInput(input);
    if (source.kind === 'local') {
      await assertLocalPathAllowed(source.path, {
        // Same default as elpis (app/main.ts): without IP it listens on every address.
        host: process.env.IP ?? '0.0.0.0',
        localRoots: this.localRoots(),
      });
    }

    const now = new Date().toISOString();
    const meta: AnalysisMeta = {
      id: this.store.newId(),
      input: source.kind === 'github' ? source.url : source.path,
      repoName:
        source.kind === 'github'
          ? `${source.owner}/${source.repo}`
          : (source.path.split(/[\\/]/).pop() ?? source.path),
      source: source.kind,
      commit: null,
      dirty: null,
      status: 'running',
      stage: 'fetch',
      createdAt: now,
      updatedAt: now,
    };
    await this.store.save(meta);

    void this.run(meta, source);
    return meta;
  }

  private async run(meta: AnalysisMeta, source: RepoSource): Promise<void> {
    try {
      const manifest = await createSnapshot(source, {
        destDir: this.store.snapshotDir(meta.id),
        limits: this.limits(),
        cloneTimeoutMs: positiveNumber(
          this.configService.get('repomap.cloneTimeoutMs'),
          FALLBACK_CLONE_TIMEOUT_MS,
        ),
        githubToken: this.githubToken(),
      });
      await this.store.save({
        ...meta,
        commit: manifest.commit,
        dirty: manifest.dirty,
        status: 'done',
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      const known = error instanceof RepoError;
      if (!known) {
        this.logger.error(`Analysis ${meta.id} failed`, error instanceof Error ? error.stack : String(error));
      }
      await this.store
        .save({
          ...meta,
          status: 'failed',
          error: known
            ? { code: error.code, message: error.message }
            : { code: 'INTERNAL', message: 'Unexpected error. See the server log for details.' },
          updatedAt: new Date().toISOString(),
        })
        .catch((saveError) => {
          this.logger.error(`Could not record the failure of analysis ${meta.id}`, String(saveError));
        });
    }
  }

  private limits(): SnapshotLimits {
    const configured = (this.configService.get('repomap.limits') ?? {}) as Partial<SnapshotLimits>;
    return {
      maxFiles: positiveNumber(configured.maxFiles, FALLBACK_LIMITS.maxFiles),
      maxFileBytes: positiveNumber(configured.maxFileBytes, FALLBACK_LIMITS.maxFileBytes),
      maxTotalBytes: positiveNumber(configured.maxTotalBytes, FALLBACK_LIMITS.maxTotalBytes),
    };
  }

  private localRoots(): string[] {
    const configured = this.configService.get('repomap.localRoots');
    return Array.isArray(configured)
      ? configured.filter((root): root is string => typeof root === 'string' && root !== '')
      : [];
  }

  private githubToken(): string | undefined {
    const token = this.configService.get('repomap.github.token');
    return typeof token === 'string' && token !== '' ? token : undefined;
  }
}
