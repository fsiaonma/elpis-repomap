import type { ReportLanguage, SectionKey } from '../evidence/types';
import type { EvidenceLimits } from '../evidence/validator';
import type { SnapshotReader } from '../repo/snapshot-reader';
import type { StaticFacts } from './facts';
import { buildDirectoryIndex, DEFAULT_READING_LIMITS, DirectoryIndex, ReadingLimits } from './reading';
import { SubmissionLimits, Submissions, SubmittedKind } from './submissions';
import type { TranslationJob } from './translations';

/**
 * What the skills need to know about the analysis they are called for.
 *
 * A skill is a plain module that elpis loads; it is not handed the analysis.
 * The pipeline opens a session before it starts an agent and passes the
 * analysis id through the run context (elpis `RunOptions.context`). The skill
 * looks the session up by that id. The model never sees or chooses the id,
 * so it cannot point a skill at another repository.
 */

/** Which part of the report each agent writes, and the prefix of its claim ids. */
const AGENT_SECTIONS: Record<string, { section: SectionKey; idPrefix: string; kinds: readonly SubmittedKind[] }> = {
  architect: { section: 'architecture', idPrefix: 'arch', kinds: ['component', 'relation'] },
  'flow-tracer': { section: 'flows', idPrefix: 'flow', kinds: ['flow', 'step'] },
};

export interface SessionInit {
  analysisId: string;
  snapshot: SnapshotReader;
  language: ReportLanguage;
  facts: StaticFacts;
  reading?: Partial<ReadingLimits>;
  evidence?: Partial<EvidenceLimits>;
  submissions?: Partial<SubmissionLimits>;
}

export class AnalysisSession {
  readonly analysisId: string;
  readonly snapshot: SnapshotReader;
  readonly language: ReportLanguage;
  readonly facts: StaticFacts;
  readonly index: DirectoryIndex;
  readonly reading: ReadingLimits;
  /** Set while the translator runs: what it was given and what it has submitted. */
  translation?: TranslationJob;
  private readonly byAgent = new Map<string, Submissions>();

  constructor(private readonly init: SessionInit) {
    this.analysisId = init.analysisId;
    this.snapshot = init.snapshot;
    this.language = init.language;
    this.facts = init.facts;
    this.index = buildDirectoryIndex(init.snapshot);
    this.reading = { ...DEFAULT_READING_LIMITS, ...init.reading };
  }

  /** The claims submitted by one agent. Undefined for an agent that does not submit claims. */
  submissionsOf(agentName: string | undefined): Submissions | undefined {
    const target = agentName === undefined ? undefined : AGENT_SECTIONS[agentName];
    if (agentName === undefined || !target) {
      return undefined;
    }
    let submissions = this.byAgent.get(agentName);
    if (!submissions) {
      submissions = new Submissions({
        idPrefix: target.idPrefix,
        section: target.section,
        kinds: target.kinds,
        source: this.snapshot,
        evidenceLimits: this.init.evidence,
        limits: this.init.submissions,
      });
      this.byAgent.set(agentName, submissions);
    }
    return submissions;
  }
}

const sessions = new Map<string, AnalysisSession>();

export function openSession(init: SessionInit): AnalysisSession {
  const session = new AnalysisSession(init);
  sessions.set(init.analysisId, session);
  return session;
}

export function closeSession(analysisId: string): void {
  sessions.delete(analysisId);
}

/** The run context a skill receives from elpis. */
export interface SkillRunContext {
  runId?: string;
  agentName?: string;
  context?: Record<string, unknown>;
  signal?: AbortSignal;
}

/** The context to start an agent with, so that its skills find this session. */
export function runContextFor(analysisId: string): Record<string, unknown> {
  return { analysisId };
}

/**
 * The session a skill call belongs to. Throws when there is none: the skill
 * was called outside an analysis (from the elpis playground, say), where
 * there is no repository to read.
 */
export function sessionOf(ctx: SkillRunContext | undefined): AnalysisSession {
  const analysisId = ctx?.context?.analysisId;
  const session = typeof analysisId === 'string' ? sessions.get(analysisId) : undefined;
  if (!session) {
    throw new Error('This skill only works during an analysis.');
  }
  return session;
}
