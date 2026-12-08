import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@fsiaonma/elpis/nest';
import { messagesFor } from '../../analyzers/messages';
import { runStaticAnalysis } from '../../analyzers/static';
import { createReport } from '../../evidence/report';
import type { Report, ReportLanguage, ReportRepo } from '../../evidence/types';
import { RepoError } from '../../repo/errors';
import { createSnapshot, SnapshotLimits, SnapshotManifest } from '../../repo/snapshot';
import { openSnapshot } from '../../repo/snapshot-reader';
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

function reportRepo(manifest: SnapshotManifest): ReportRepo {
  const repo: ReportRepo = {
    source: manifest.source.kind,
    name: manifest.repoName,
    commit: manifest.commit,
    dirty: manifest.dirty,
    contentDigest: manifest.contentDigest,
  };
  if (manifest.source.kind === 'github') {
    repo.url = manifest.source.url;
  } else {
    repo.path = manifest.source.path;
  }
  return repo;
}

/**
 * Creates analyses and runs their pipeline: take a snapshot of the repository
 * (`fetch`), then produce the parts of the report that need no model
 * (`static`).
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
  async create(input: string, language: ReportLanguage = 'en'): Promise<AnalysisMeta> {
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
      language,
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

  private async run(initial: AnalysisMeta, source: RepoSource): Promise<void> {
    const startedAt = Date.now();
    let meta = initial;
    const update = async (changes: Partial<AnalysisMeta>): Promise<void> => {
      meta = { ...meta, ...changes, updatedAt: new Date().toISOString() };
      await this.store.save(meta);
    };

    try {
      const snapshotDir = this.store.snapshotDir(meta.id);
      const manifest = await createSnapshot(source, {
        destDir: snapshotDir,
        limits: this.limits(),
        cloneTimeoutMs: positiveNumber(
          this.configService.get('repomap.cloneTimeoutMs'),
          FALLBACK_CLONE_TIMEOUT_MS,
        ),
        githubToken: this.githubToken(),
      });
      await update({ commit: manifest.commit, dirty: manifest.dirty, stage: 'static' });

      const analysis = await runStaticAnalysis(await openSnapshot(snapshotDir), meta.language);
      const report: Report = createReport({
        id: meta.id,
        createdAt: meta.createdAt,
        language: meta.language,
        repo: reportRepo(manifest),
      });
      Object.assign(report.sections, analysis.sections);
      // The stages that need a model or a sandbox do not exist yet. Saying so
      // is better than leaving them "pending" in a finished report.
      const notImplemented = messagesFor(meta.language).notImplemented();
      for (const section of Object.values(report.sections)) {
        if (section.status === 'pending') {
          section.status = 'unavailable';
          section.reason = notImplemented;
        }
      }
      report.claims = analysis.claims;
      report.rejected = analysis.rejected;
      report.graphs = analysis.graphs;
      report.snippets = analysis.snippets;
      for (const claim of report.claims) {
        report.stats.claims[claim.source] += 1;
      }
      report.stats.rejected = report.rejected.length;
      report.stats.durationMs = Date.now() - startedAt;
      await this.store.saveReport(report);

      await update({ status: 'done', claims: { ...report.stats.claims, rejected: report.stats.rejected } });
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
