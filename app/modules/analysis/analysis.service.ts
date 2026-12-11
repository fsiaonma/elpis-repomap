import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@fsiaonma/elpis/nest';
import { Messages, messagesFor } from '../../analyzers/messages';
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
  ReportTranslation,
  SectionKey,
  SetupData,
} from '../../evidence/types';
import { EvidenceLimits, validateClaims } from '../../evidence/validator';
import { assembleArchitecture } from '../../inference/architecture';
import { assembleFlows } from '../../inference/flows';
import { buildStaticFacts } from '../../inference/facts';
import type { ReadingLimits } from '../../inference/reading';
import { AnalysisSession, closeSession, openSession, runContextFor } from '../../inference/session';
import type { SubmissionLimits } from '../../inference/submissions';
import { TranslationJob, TranslationSource, translationTask } from '../../inference/translations';
import { RepoError } from '../../repo/errors';
import { createSnapshot, SnapshotLimits, SnapshotManifest } from '../../repo/snapshot';
import { openSnapshot, SnapshotReader } from '../../repo/snapshot-reader';
import { assertLocalPathAllowed, parseRepoInput, RepoSource } from '../../repo/source';
import { AgentRunner, AgentRunOutcome } from './agent-runner';
import { AnalysisMeta, AnalysisStage, AnalysisStore } from './analysis.store';
import { ProgressHub, StageActivity, StageKey, StageState } from './progress';

/** Used when the configuration has no value; config/config.default.js is the documented source. */
const FALLBACK_LIMITS: SnapshotLimits = {
  maxFiles: 20_000,
  maxFileBytes: 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
};
const FALLBACK_CLONE_TIMEOUT_MS = 5 * 60 * 1000;
const FALLBACK_AGENT_TIMEOUT_MS = 15 * 60 * 1000;

/** The stage recorded on the analysis for each stage of the progress display. */
const COARSE_STAGE: Partial<Record<StageKey, AnalysisStage>> = {
  fetch: 'fetch',
  static: 'static',
  architecture: 'agents',
  flows: 'agents',
  translate: 'agents',
  // Writing the report out belongs to whatever came before it.
};

/** What the pipeline hands to its parts so that they can report and be stopped. */
interface RunControl {
  signal: AbortSignal;
  stage(key: StageKey, state: StageState, detail?: string): Promise<void>;
  activity(activity: StageActivity): void;
}

/** What a model wrote and nobody translated. Counted from the report, so it is right however the analysis ended. */
function countUntranslated(report: Report): void {
  for (const translation of Object.values(report.translations ?? {})) {
    translation.untranslated = report.claims.filter(
      (claim) => claim.source === 'inferred' && translation.claims[claim.id] === undefined,
    ).length;
  }
}

/** Count the claims of a report. Can be repeated: it starts from zero. */
function countClaims(report: Report, startedAt: number): void {
  report.stats.claims = { static: 0, inferred: 0, verified: 0 };
  for (const claim of report.claims) {
    report.stats.claims[claim.source] += 1;
  }
  report.stats.rejected = report.rejected.length;
  countUntranslated(report);
  report.stats.durationMs = Date.now() - startedAt;
}

const ARCHITECT = 'architect';
const FLOW_TRACER = 'flow-tracer';
const TRANSLATOR = 'translator';

/** The language a report is not written in: the one its translation is for. */
function otherLanguage(language: ReportLanguage): ReportLanguage {
  return language === 'zh' ? 'en' : 'zh';
}

/** The translation of a report, created empty the first time it is asked for. */
function translationOf(report: Report): ReportTranslation {
  const language = otherLanguage(report.language);
  report.translations ??= {};
  report.translations[language] ??= { claims: {}, labels: {}, reasons: {}, steps: {}, untranslated: 0 };
  return report.translations[language] as ReportTranslation;
}

/**
 * A section has nothing to show: record why, in both languages. The texts
 * come from the same place, so the two always say the same thing.
 */
function withhold(report: Report, key: SectionKey, status: 'unavailable' | 'failed', text: (messages: Messages) => string): void {
  const section = report.sections[key];
  section.status = status;
  section.reason = text(messagesFor(report.language));
  translationOf(report).reasons[key] = text(messagesFor(otherLanguage(report.language)));
}

/** Leading "3. " of a step drawn in a flow. */
const STEP_NUMBER = /^\d+\.\s+/;

/**
 * What a model wrote and the report shows: the text of each of its claims
 * and, where the claim is drawn, the words in the diagram.
 */
function modelWrittenTexts(report: Report): TranslationSource[] {
  const labels = new Map<string, string>();
  for (const graph of report.graphs) {
    if (graph.kind !== 'architecture' && graph.kind !== 'flow') {
      continue;
    }
    for (const node of graph.nodes) {
      if (node.claimId !== undefined) {
        labels.set(node.claimId, graph.kind === 'flow' ? node.label.replace(STEP_NUMBER, '') : node.label);
      }
    }
    for (const edge of graph.edges) {
      if (edge.label !== undefined) {
        labels.set(edge.claimId, edge.label);
      }
    }
  }
  for (const flow of report.sections.flows.data?.flows ?? []) {
    labels.set(flow.claimId, flow.title);
  }
  return report.claims
    .filter((claim) => claim.source === 'inferred')
    .map((claim) => {
      const label = labels.get(claim.id);
      return { id: claim.id, ...(label !== undefined ? { label } : {}), text: claim.text };
    });
}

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
 * The parts that need no model are saved as soon as they exist, so a page
 * can show them while a model is still at work. A part that fails says so
 * and leaves the others standing. An analysis can be stopped; what was ready
 * by then is kept.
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
    @Optional() private readonly progress: ProgressHub = new ProgressHub(),
  ) {}

  /** The analyses running in this process, each with the means to stop it. */
  private readonly running = new Map<string, AbortController>();

  /**
   * Ask a running analysis to stop. Returns false when it is not running
   * here. The analysis ends shortly after, as `cancelled`.
   */
  cancel(id: string): boolean {
    const controller = this.running.get(id);
    if (!controller) {
      return false;
    }
    controller.abort();
    return true;
  }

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
          ...(meta.progress
            ? {
                progress: meta.progress.map((stage) =>
                  stage.state === 'running' ? { ...stage, state: 'failed' as const } : stage,
                ),
              }
            : {}),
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

    const controller = new AbortController();
    this.running.set(meta.id, controller);
    this.progress.open(meta.id);
    const control: RunControl = {
      signal: controller.signal,
      stage: async (key, state, detail) => {
        const progress = this.progress.set(meta.id, key, state, detail);
        const coarse = state === 'running' ? COARSE_STAGE[key] : undefined;
        await update({ progress, ...(coarse !== undefined ? { stage: coarse } : {}) });
      },
      activity: (activity) => this.progress.activity(meta.id, activity),
    };
    const { signal } = control;

    // Set once the parts that need no model exist; from then on there is something to keep.
    let report: Report | undefined;
    let snapshot: SnapshotReader | undefined;
    let current: StageKey = 'fetch';
    const enter = async (key: StageKey): Promise<void> => {
      current = key;
      await control.stage(key, 'running');
    };

    try {
      await enter('fetch');
      const snapshotDir = this.store.snapshotDir(meta.id);
      const manifest = await createSnapshot(source, {
        destDir: snapshotDir,
        limits: this.limits(),
        cloneTimeoutMs: positiveNumber(
          this.configService.get('repomap.cloneTimeoutMs'),
          FALLBACK_CLONE_TIMEOUT_MS,
        ),
        githubToken: this.githubToken(),
        signal,
      });
      signal.throwIfAborted();
      await update({ commit: manifest.commit, dirty: manifest.dirty });
      await control.stage('fetch', 'done');

      await enter('static');
      snapshot = await openSnapshot(snapshotDir);
      const analysis = await runStaticAnalysis(snapshot, meta.language);
      const draft: Report = createReport({
        id: meta.id,
        createdAt: meta.createdAt,
        language: meta.language,
        repo: reportRepo(manifest),
      });
      Object.assign(draft.sections, analysis.sections);
      draft.claims = analysis.claims;
      draft.rejected = analysis.rejected;
      draft.graphs = analysis.graphs;
      draft.snippets = analysis.snippets;
      await this.writeSetupGuide(draft, snapshot);
      await this.translateStaticParts(draft, snapshot);
      signal.throwIfAborted();

      // Saved now, with the parts a model writes still pending: a page can show these while it waits.
      countClaims(draft, startedAt);
      await this.store.saveReport(draft);
      report = draft;
      await control.stage('static', 'done');

      await this.runAgents(report, snapshot, analysis, control, (key) => {
        current = key;
      });
      signal.throwIfAborted();

      await enter('assemble');
      // Nothing may stay "pending" in a finished report.
      for (const [key, section] of Object.entries(report.sections) as [SectionKey, ReportSection][]) {
        if (section.status === 'pending') {
          withhold(report, key, 'unavailable', (messages) => messages.notImplemented());
        }
      }
      report.snippets = await buildSnippets(report.claims, snapshot);
      countClaims(report, startedAt);
      await this.store.saveReport(report);
      await control.stage('assemble', 'done');

      await update({ status: 'done', claims: { ...report.stats.claims, rejected: report.stats.rejected } });
      this.progress.finish(meta.id, { status: 'done' });
    } catch (error) {
      if (signal.aborted) {
        await this.recordStopped(meta, report, snapshot, startedAt);
        return;
      }
      const known = error instanceof RepoError;
      if (!known) {
        this.logger.error(`Analysis ${meta.id} failed`, error instanceof Error ? error.stack : String(error));
      }
      const failure = known
        ? { code: error.code, message: error.message }
        : { code: 'INTERNAL', message: 'Unexpected error. See the server log for details.' };
      const progress = this.progress.set(meta.id, current, 'failed', failure.message);
      await this.store
        .save({ ...meta, status: 'failed', error: failure, progress, updatedAt: new Date().toISOString() })
        .catch((saveError) => {
          this.logger.error(`Could not record the failure of analysis ${meta.id}`, String(saveError));
        });
      this.progress.finish(meta.id, { status: 'failed', error: failure });
    } finally {
      this.running.delete(meta.id);
    }
  }

  /**
   * The user stopped the analysis. The parts that were ready are kept; the
   * others say that the analysis was stopped. Never throws.
   */
  private async recordStopped(
    meta: AnalysisMeta,
    report: Report | undefined,
    snapshot: SnapshotReader | undefined,
    startedAt: number,
  ): Promise<void> {
    const progress = this.progress.stopRemaining(meta.id);
    const stopped: AnalysisMeta = { ...meta, status: 'cancelled', progress, updatedAt: new Date().toISOString() };
    try {
      if (report && snapshot) {
        for (const [key, section] of Object.entries(report.sections) as [SectionKey, ReportSection][]) {
          if (section.status === 'pending') {
            withhold(report, key, 'unavailable', (messages) => messages.stopped());
          }
        }
        report.snippets = await buildSnippets(report.claims, snapshot);
        countClaims(report, startedAt);
        await this.store.saveReport(report);
        stopped.claims = { ...report.stats.claims, rejected: report.stats.rejected };
      }
      await this.store.save(stopped);
    } catch (error) {
      this.logger.error(`Could not record that analysis ${meta.id} was stopped`, String(error));
    }
    this.progress.finish(meta.id, { status: 'cancelled' });
  }

  /**
   * The setup guide: steps read from what the repository declares. No model
   * and nothing run. Never throws.
   */
  private async writeSetupGuide(report: Report, snapshot: SnapshotReader): Promise<void> {
    const section: ReportSection<SetupData> = report.sections.setup;
    try {
      const draft = await draftSetup(snapshot, report.language);
      if (!draft) {
        withhold(report, 'setup', 'unavailable', (messages) => messages.setup.unsupported());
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
        ecosystem: draft.ecosystem,
        packageManager: draft.packageManager,
        ...(draft.nodeRequirement !== undefined ? { nodeRequirement: draft.nodeRequirement } : {}),
        ...(draft.pythonRequirement !== undefined ? { pythonRequirement: draft.pythonRequirement } : {}),
        ...(draft.goRequirement !== undefined ? { goRequirement: draft.goRequirement } : {}),
        ...(draft.javaRequirement !== undefined ? { javaRequirement: draft.javaRequirement } : {}),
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
      withhold(report, 'setup', 'failed', (messages) => messages.setup.failed());
    }
  }

  /**
   * The texts of the parts that need no model, in the other language. They
   * are written by code from the same facts, so writing them again in the
   * other language says exactly the same thing. No model. Never throws: a
   * text that is missing is shown as written.
   */
  private async translateStaticParts(report: Report, snapshot: SnapshotReader): Promise<void> {
    const language = otherLanguage(report.language);
    const translation = translationOf(report);
    try {
      const shown = new Set(report.claims.map((claim) => claim.id));
      const analysis = await runStaticAnalysis(snapshot, language);
      for (const claim of analysis.claims) {
        if (shown.has(claim.id)) {
          translation.claims[claim.id] = claim.text;
        }
      }
      for (const key of ['stack', 'structure', 'dependencies'] as const) {
        const reason = analysis.sections[key].reason;
        if (reason !== undefined) {
          translation.reasons[key] = reason;
        }
      }
      const steps = new Set((report.sections.setup.data?.steps ?? []).map((step) => step.id));
      if (steps.size > 0) {
        const draft = await draftSetup(snapshot, language);
        for (const step of draft?.steps ?? []) {
          if (steps.has(step.id) && shown.has(step.claim.id)) {
            translation.claims[step.claim.id] = step.claim.text;
            translation.steps[step.id] = { title: step.title, ...(step.note !== undefined ? { note: step.note } : {}) };
          }
        }
      }
    } catch (error) {
      this.logger.error(`Could not write the ${language} texts of analysis ${report.id}`, error instanceof Error ? error.stack : String(error));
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
    control: RunControl,
    onStage: (key: StageKey) => void,
  ): Promise<void> {
    const messages = messagesFor(report.language);
    const model = this.agentRunner?.model();
    if (!this.agentRunner || !model?.ready) {
      withhold(report, 'architecture', 'unavailable', (texts) => texts.noModel());
      withhold(report, 'flows', 'unavailable', (texts) => texts.noModel());
      await control.stage('architecture', 'skipped', messages.noModel());
      await control.stage('flows', 'skipped', messages.noModel());
      await control.stage('translate', 'skipped');
      return;
    }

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
    const runAgent = this.agentCaller(report, session, control.signal, (activity) => control.activity(activity));

    /**
     * One part must not take the other down with it: whatever goes wrong
     * becomes the stated reason of that part. Only a stop by the user gets out.
     */
    const guarded = async (agent: string, stage: StageKey, key: 'architecture' | 'flows', work: () => Promise<void>): Promise<void> => {
      const section: ReportSection = report.sections[key];
      control.signal.throwIfAborted();
      onStage(stage);
      await control.stage(stage, 'running');
      try {
        await work();
      } catch (error) {
        if (control.signal.aborted) {
          throw error;
        }
        this.logger.error(`${agent} failed for analysis ${report.id}`, error instanceof Error ? error.stack : String(error));
        withhold(report, key, 'failed', (texts) => texts.agentProducedNothing('error', 0));
      }
      // Saved after each part, so that a page can show it while the next one is written.
      report.snippets = await buildSnippets(report.claims, snapshot);
      await this.store.saveReport(report).catch((error) => {
        this.logger.error(`Could not save the report of analysis ${report.id}`, String(error));
      });
      await control.stage(stage, section.status === 'failed' ? 'failed' : 'done', section.reason);
    };

    try {
      await guarded(ARCHITECT, 'architecture', 'architecture', async () => {
        const section: ReportSection<ArchitectureData> = report.sections.architecture;
        const { outcome, run } = await runAgent(ARCHITECT, messages.architectTask(), 'architecture');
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
          withhold(report, 'architecture', 'failed', (texts) =>
            texts.agentProducedNothing(outcome.ended, draft.rejected.length, outcome.error),
          );
          return;
        }

        report.claims.push(...draft.claims);
        report.graphs.push(draft.graph);
        section.status = 'ready';
        section.claimIds = draft.claims.map((claim) => claim.id);
        section.graphIds = [draft.graph.id];
      });

      await guarded(FLOW_TRACER, 'flows', 'flows', async () => {
        const section: ReportSection<FlowsData> = report.sections.flows;
        const { outcome, run } = await runAgent(FLOW_TRACER, messages.flowTracerTask(), 'flows');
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
          withhold(report, 'flows', 'unavailable', (texts) => texts.noEntryPoint());
        } else if (draft.incomplete > 0) {
          withhold(report, 'flows', 'failed', (texts) => texts.noCompleteFlow(draft.incomplete, draft.rejected.length));
        } else {
          withhold(report, 'flows', 'failed', (texts) =>
            texts.agentProducedNothing(outcome.ended, draft.rejected.length, outcome.error),
          );
        }
      });

      // What the two runs wrote, in the other language. The report is complete without it:
      // whatever goes wrong here, those texts are shown as written and the report says how many.
      control.signal.throwIfAborted();
      onStage('translate');
      if (modelWrittenTexts(report).length === 0) {
        await control.stage('translate', 'skipped');
        return;
      }
      await control.stage('translate', 'running');
      const remaining = await this.translateModelTexts(report, session, runAgent, control.signal);
      await this.store.saveReport(report).catch((error) => {
        this.logger.error(`Could not save the report of analysis ${report.id}`, String(error));
      });
      await control.stage('translate', remaining === 0 ? 'done' : 'failed');
    } finally {
      closeSession(report.id);
    }
  }

  /**
   * The way to run one agent for a report and record the run: which model,
   * what it cost, the copy kept for the replay. What the agent submitted is
   * in the session afterwards.
   */
  private agentCaller(
    report: Report,
    session: AnalysisSession,
    signal: AbortSignal,
    onActivity: (activity: StageActivity) => void = () => undefined,
  ): (agent: string, input: string, stage: StageKey) => Promise<{ outcome: AgentRunOutcome; run: AgentRunInfo }> {
    const model = this.agentRunner!.model();
    const settings = (this.configService.get('repomap.agents') ?? {}) as AgentSettings;
    const timeoutMs = positiveNumber(settings.timeoutMs, FALLBACK_AGENT_TIMEOUT_MS);
    return async (agent, input, stage) => {
      const outcome = await this.agentRunner!.run({
        agent,
        input,
        context: runContextFor(report.id),
        timeoutMs,
        signal,
        onProgress: (progress) => onActivity({ stage, ...progress }),
      });
      // Stopped by the user: what the run left behind is not assembled.
      signal.throwIfAborted();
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
        // The total of all agent runs of the report.
        const total: ModelUsage = report.stats.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
        report.stats.usage = {
          inputTokens: total.inputTokens + outcome.usage.inputTokens,
          outputTokens: total.outputTokens + outcome.usage.outputTokens,
          totalTokens: total.totalTokens + outcome.usage.totalTokens,
        };
      }
      return { outcome, run };
    };
  }

  /**
   * Have the translator put what a model wrote into the other language of
   * the report. Returns how many texts are still without a translation.
   * Throws only when the run was stopped.
   */
  private async translateModelTexts(
    report: Report,
    session: AnalysisSession,
    runAgent: (agent: string, input: string, stage: StageKey) => Promise<{ outcome: AgentRunOutcome; run: AgentRunInfo }>,
    signal: AbortSignal,
    sources: TranslationSource[] = modelWrittenTexts(report),
  ): Promise<number> {
    const translation = translationOf(report);
    const job = new TranslationJob(otherLanguage(report.language), sources);
    session.translation = job;
    try {
      const { run } = await runAgent(TRANSLATOR, translationTask(job), 'translate');
      translation.run = run;
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      this.logger.error(`${TRANSLATOR} failed for analysis ${report.id}`, error instanceof Error ? error.stack : String(error));
    } finally {
      session.translation = undefined;
    }
    for (const [id, item] of job.results()) {
      translation.claims[id] = item.text;
      if (item.label !== undefined) {
        translation.labels[id] = item.label;
      }
    }
    countUntranslated(report);
    return job.remaining();
  }

  /**
   * Give a finished report its second language: for reports written before
   * there were two, or whose translation did not complete. Only texts of
   * the other language are added; claims, evidence and graphs stay as they
   * are. Rejects with a `RepoError` when it cannot be done.
   */
  async addSecondLanguage(id: string): Promise<{ language: ReportLanguage; translated: number; untranslated: number; run?: AgentRunInfo }> {
    const meta = await this.store.get(id);
    const report = meta ? await this.store.getReport(id) : null;
    if (!meta || !report) {
      throw new RepoError('INVALID_INPUT', 'There is no report with this id.');
    }
    if (meta.status === 'running' || this.running.has(id)) {
      throw new RepoError('INVALID_INPUT', 'This analysis is still running.');
    }
    let snapshot: SnapshotReader;
    try {
      snapshot = await openSnapshot(this.store.snapshotDir(id));
    } catch {
      throw new RepoError('INVALID_INPUT', 'The snapshot of this analysis is no longer on this machine; analyse the repository again.');
    }

    const controller = new AbortController();
    this.running.set(id, controller);
    try {
      const translation = translationOf(report);
      await this.translateStaticParts(report, snapshot);
      // Reasons that are fixed sentences can be said again in the other language.
      const own = messagesFor(report.language);
      const other = messagesFor(otherLanguage(report.language));
      const fixed: ((messages: Messages) => string)[] = [
        (messages) => messages.noModel(),
        (messages) => messages.notImplemented(),
        (messages) => messages.stopped(),
        (messages) => messages.noEntryPoint(),
        (messages) => messages.setup.unsupported(),
        (messages) => messages.setup.failed(),
      ];
      for (const [key, section] of Object.entries(report.sections) as [SectionKey, ReportSection][]) {
        const sentence = fixed.find((text) => text(own) === section.reason);
        if (sentence && translation.reasons[key] === undefined) {
          translation.reasons[key] = sentence(other);
        }
      }

      // Only what has no translation yet: asking again for a report that has both costs nothing.
      const sources = modelWrittenTexts(report).filter((source) => translation.claims[source.id] === undefined);
      if (sources.length > 0 && this.agentRunner?.model().ready) {
        // The translator reads nothing of the repository; the session is there for its skill to find the job.
        const session = openSession({
          analysisId: id,
          snapshot,
          language: report.language,
          facts: buildStaticFacts(await runStaticAnalysis(snapshot, report.language), snapshot),
        });
        try {
          await this.translateModelTexts(report, session, this.agentCaller(report, session, controller.signal), controller.signal, sources);
        } finally {
          closeSession(id);
        }
      }
      countUntranslated(report);
      await this.store.saveReport(report);
      return {
        language: otherLanguage(report.language),
        translated: Math.max(0, sources.length - translation.untranslated),
        untranslated: translation.untranslated,
        ...(translation.run ? { run: translation.run } : {}),
      };
    } finally {
      this.running.delete(id);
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
