import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@fsiaonma/elpis/nest';
import { messagesFor } from '../../analyzers/messages';
import { draftSetup } from '../../analyzers/setup';
import { runStaticAnalysis, StaticAnalysis } from '../../analyzers/static';
import { createReport } from '../../evidence/report';
import { buildSnippets } from '../../evidence/snippets';
import type {
  AgentRunInfo,
  ArchitectureData,
  FlowsData,
  ModelUsage,
  Report,
  ReportLanguage,
  ReportRepo,
  ReportSection,
  SetupData,
} from '../../evidence/types';
import { EvidenceLimits, validateClaims } from '../../evidence/validator';
import { assembleArchitecture } from '../../inference/architecture';
import { assembleFlows } from '../../inference/flows';
import { buildStaticFacts } from '../../inference/facts';
import type { ReadingLimits } from '../../inference/reading';
import { closeSession, openSession, runContextFor } from '../../inference/session';
import type { SubmissionLimits } from '../../inference/submissions';
import { RepoError } from '../../repo/errors';
import { createSnapshot, SnapshotLimits, SnapshotManifest } from '../../repo/snapshot';
import { openSnapshot, SnapshotReader } from '../../repo/snapshot-reader';
import { assertLocalPathAllowed, parseRepoInput, RepoSource } from '../../repo/source';
import { AgentRunner, AgentRunOutcome } from './agent-runner';
import { AnalysisMeta, AnalysisStore } from './analysis.store';

/** Used when the configuration has no value; config/config.default.js is the documented source. */
const FALLBACK_LIMITS: SnapshotLimits = {
  maxFiles: 20_000,
  maxFileBytes: 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
};
const FALLBACK_CLONE_TIMEOUT_MS = 5 * 60 * 1000;
const FALLBACK_AGENT_TIMEOUT_MS = 15 * 60 * 1000;

const ARCHITECT = 'architect';
const FLOW_TRACER = 'flow-tracer';

/** `repomap.agents` in the configuration. */
interface AgentSettings {
  timeoutMs?: unknown;
  reading?: Partial<ReadingLimits>;
  evidence?: Partial<EvidenceLimits>;
  submissions?: Partial<SubmissionLimits>;
}

/** Keep the entries that are positive numbers; the rest fall back to the defaults. */
function positiveNumbers<T extends object>(value: Partial<T> | undefined): Partial<T> {
  const result: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value ?? {})) {
    if (typeof entry === 'number' && Number.isFinite(entry) && entry > 0) {
      result[key] = entry;
    }
  }
  return result as Partial<T>;
}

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
 * (`fetch`), produce the parts of the report that need no model (`static`),
 * then let a model write the parts that need one (`agents`).
 *
 * The order of the stages is fixed in code. A model works inside one stage;
 * it does not decide what runs.
 */
@Injectable()
export class AnalysisService implements OnModuleInit {
  private readonly logger = new Logger(AnalysisService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly store: AnalysisStore,
    /** Absent in tests that only exercise the static part. */
    @Optional() private readonly agentRunner?: AgentRunner,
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

      const snapshot = await openSnapshot(snapshotDir);
      const analysis = await runStaticAnalysis(snapshot, meta.language);
      const report: Report = createReport({
        id: meta.id,
        createdAt: meta.createdAt,
        language: meta.language,
        repo: reportRepo(manifest),
      });
      Object.assign(report.sections, analysis.sections);
      report.claims = analysis.claims;
      report.rejected = analysis.rejected;
      report.graphs = analysis.graphs;
      report.snippets = analysis.snippets;

      await this.writeSetupGuide(report, snapshot);
      await this.runAgents(report, snapshot, analysis, () => update({ stage: 'agents' }));

      // The remaining parts do not exist yet. Saying so is better than
      // leaving them "pending" in a finished report.
      const notImplemented = messagesFor(meta.language).notImplemented();
      for (const section of Object.values(report.sections)) {
        if (section.status === 'pending') {
          section.status = 'unavailable';
          section.reason = notImplemented;
        }
      }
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

  /**
   * The setup guide: steps read from what the repository declares. No model
   * and nothing run. Never throws.
   */
  private async writeSetupGuide(report: Report, snapshot: SnapshotReader): Promise<void> {
    const section: ReportSection<SetupData> = report.sections.setup;
    const messages = messagesFor(report.language);
    try {
      const draft = await draftSetup(snapshot, report.language);
      if (!draft) {
        section.status = 'unavailable';
        section.reason = messages.setup.unsupported();
        return;
      }
      // Where each command comes from is checked like every other claim read from the code.
      const { accepted, rejected } = await validateClaims(
        draft.steps.map((step) => step.claim),
        snapshot,
        { allowedSources: ['static'], existingIds: new Set(report.claims.map((claim) => claim.id)) },
      );
      const acceptedIds = new Set(accepted.map((claim) => claim.id));
      report.rejected.push(...rejected.map((item) => ({ ...item, section: 'setup' as const })));
      // A step whose origin did not check out is not shown.
      const data: SetupData = {
        ecosystem: 'node',
        packageManager: draft.packageManager,
        ...(draft.nodeRequirement !== undefined ? { nodeRequirement: draft.nodeRequirement } : {}),
        steps: draft.steps
          .filter((step) => acceptedIds.has(step.claim.id))
          .map((step) => ({
            id: step.id,
            kind: step.kind,
            title: step.title,
            command: step.command,
            ...(step.note !== undefined ? { note: step.note } : {}),
            claimId: step.claim.id,
          })),
      };
      report.claims.push(...accepted);
      report.snippets = await buildSnippets(report.claims, snapshot);

      section.data = data;
      section.status = 'ready';
      section.claimIds = accepted.map((claim) => claim.id);
    } catch (error) {
      this.logger.error(`Setup guide failed for analysis ${report.id}`, error instanceof Error ? error.stack : String(error));
      section.status = 'failed';
      section.reason = messages.setup.failed();
    }
  }

  /**
   * The parts of the report a model writes: the architecture, then the core
   * flows. Never throws: whatever goes wrong with a model run ends up as the
   * stated reason of that part, and the rest of the report stands.
   */
  private async runAgents(
    report: Report,
    snapshot: SnapshotReader,
    analysis: StaticAnalysis,
    onStart: () => Promise<void>,
  ): Promise<void> {
    const messages = messagesFor(report.language);
    const sections = [report.sections.architecture, report.sections.flows];
    const model = this.agentRunner?.model();
    if (!this.agentRunner || !model?.ready) {
      for (const section of sections) {
        section.status = 'unavailable';
        section.reason = messages.noModel();
      }
      return;
    }

    await onStart();
    const settings = (this.configService.get('repomap.agents') ?? {}) as AgentSettings;
    const session = openSession({
      analysisId: report.id,
      snapshot,
      language: report.language,
      facts: buildStaticFacts(analysis, snapshot),
      reading: positiveNumbers(settings.reading),
      evidence: positiveNumbers(settings.evidence),
      submissions: positiveNumbers(settings.submissions),
    });
    const timeoutMs = positiveNumber(settings.timeoutMs, FALLBACK_AGENT_TIMEOUT_MS);
    const usage: ModelUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let usageReported = false;

    /** Run one agent and record the run. Its claims are in the session afterwards. */
    const runAgent = async (agent: string, input: string): Promise<{ outcome: AgentRunOutcome; run: AgentRunInfo }> => {
      const outcome = await this.agentRunner!.run({ agent, input, context: runContextFor(report.id), timeoutMs });
      const run: AgentRunInfo = {
        agent,
        ended: outcome.ended,
        durationMs: outcome.durationMs,
        modelCalls: outcome.modelCalls,
        skillCalls: outcome.skillCalls,
      };
      // A run that was cut short has no result to take the id from; the skills saw it.
      const runId = outcome.runId ?? session.submissionsOf(agent)?.runId;
      if (runId !== undefined) {
        run.runId = runId;
        if (outcome.record) {
          // Not fatal: the report stands without the replay.
          await this.store.saveRun(report.id, { runId, ...outcome.record }).catch((error) => {
            this.logger.error(`Could not keep run ${runId} of analysis ${report.id}`, String(error));
          });
        }
      }
      if (model.model !== undefined) {
        run.model = model.model;
      }
      if (model.endpoint !== undefined) {
        run.endpoint = model.endpoint;
      }
      if (outcome.error !== undefined) {
        run.error = outcome.error;
      }
      if (outcome.usage) {
        run.usage = outcome.usage;
        usageReported = true;
        usage.inputTokens += outcome.usage.inputTokens;
        usage.outputTokens += outcome.usage.outputTokens;
        usage.totalTokens += outcome.usage.totalTokens;
      }
      return { outcome, run };
    };

    /** One part must not take the other down with it. */
    const guarded = async (agent: string, section: ReportSection, work: () => Promise<void>): Promise<void> => {
      try {
        await work();
      } catch (error) {
        this.logger.error(`${agent} failed for analysis ${report.id}`, error instanceof Error ? error.stack : String(error));
        section.status = 'failed';
        section.reason = messages.agentProducedNothing('error', 0);
      }
    };

    try {
      await guarded(ARCHITECT, report.sections.architecture, async () => {
        const section: ReportSection<ArchitectureData> = report.sections.architecture;
        const { outcome, run } = await runAgent(ARCHITECT, messages.architectTask());
        const draft = assembleArchitecture(session.submissionsOf(ARCHITECT));

        report.rejected.push(...draft.rejected);
        section.data = {
          graphId: draft.graph.id,
          components: draft.components,
          relations: draft.relations,
          run,
          submissions: draft.stats,
        };
        if (draft.components === 0) {
          // Nothing that may be shown. What was accepted before a failure is kept; nothing was.
          section.status = 'failed';
          section.reason = messages.agentProducedNothing(outcome.ended, draft.rejected.length, outcome.error);
          return;
        }

        report.claims.push(...draft.claims);
        report.graphs.push(draft.graph);
        section.status = 'ready';
        section.claimIds = draft.claims.map((claim) => claim.id);
        section.graphIds = [draft.graph.id];
      });

      await guarded(FLOW_TRACER, report.sections.flows, async () => {
        const section: ReportSection<FlowsData> = report.sections.flows;
        const { outcome, run } = await runAgent(FLOW_TRACER, messages.flowTracerTask());
        const draft = assembleFlows(session.submissionsOf(FLOW_TRACER));

        report.rejected.push(...draft.rejected);
        section.data = { flows: draft.flows, incomplete: draft.incomplete, run, submissions: draft.stats };
        if (draft.flows.length > 0) {
          report.claims.push(...draft.claims);
          report.graphs.push(...draft.graphs);
          section.status = 'ready';
          section.claimIds = draft.claims.map((claim) => claim.id);
          section.graphIds = draft.graphs.map((graph) => graph.id);
        } else if (outcome.ended === 'completed' && draft.stats.submitted === 0) {
          // The model looked and submitted nothing. Not a failure: some repositories have no flow.
          section.status = 'unavailable';
          section.reason = messages.noEntryPoint();
        } else if (draft.incomplete > 0) {
          section.status = 'failed';
          section.reason = messages.noCompleteFlow(draft.incomplete, draft.rejected.length);
        } else {
          section.status = 'failed';
          section.reason = messages.agentProducedNothing(outcome.ended, draft.rejected.length, outcome.error);
        }
      });

      report.snippets = await buildSnippets(report.claims, snapshot);
      if (usageReported) {
        report.stats.usage = usage;
      }
    } finally {
      closeSession(report.id);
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
