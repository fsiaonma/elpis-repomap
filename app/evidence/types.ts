/**
 * The shape of `report.json` (sdd/part1-mvp/spec.md §4 and §6).
 *
 * Field names here are a public contract: add fields, never rename them.
 * A breaking change needs a new REPORT_SCHEMA_VERSION and a migration.
 */

export const REPORT_SCHEMA_VERSION = 1;

/** Where a claim comes from. The three names are fixed by the spec. */
export const CLAIM_SOURCES = ['static', 'inferred', 'verified'] as const;
/**
 * - `static`: read from the code by a program. Reproducible.
 * - `inferred`: concluded by a model. Must quote the code it relies on.
 * - `verified`: confirmed by actually running something.
 */
export type ClaimSource = (typeof CLAIM_SOURCES)[number];

/** A location in the repository snapshot that supports a claim. */
export interface Evidence {
  /** Path relative to the repository root, with `/` separators. */
  file: string;
  /** First cited line, counted from 1. */
  startLine: number;
  /** Last cited line, inclusive. */
  endLine: number;
  /**
   * Text copied from the cited lines. Required for `inferred` claims: it is
   * how a program can check that the model really read those lines.
   */
  quote?: string;
}

/** One statement in the report. Every graph node and edge is one too. */
export interface Claim {
  id: string;
  text: string;
  source: ClaimSource;
  /** Required for `static` and `inferred`. */
  evidence: Evidence[];
  /** Required for `inferred`: the elpis trace that shows how the model got here. */
  runId?: string;
}

export type RejectionCode =
  | 'MALFORMED'
  | 'DUPLICATE_ID'
  | 'SOURCE_NOT_ALLOWED'
  | 'EVIDENCE_REQUIRED'
  | 'RUN_ID_REQUIRED'
  | 'SENSITIVE_FILE'
  | 'FILE_NOT_FOUND'
  | 'FILE_NOT_READABLE'
  | 'LINE_OUT_OF_RANGE'
  | 'TOO_MANY_LINES'
  | 'QUOTE_REQUIRED'
  | 'QUOTE_TOO_SHORT'
  | 'QUOTE_MISMATCH';

export interface Rejection {
  code: RejectionCode;
  /** Written so that the author of the claim can fix it. */
  message: string;
  /** Which entry of `evidence` the problem is in, when it is in one. */
  evidenceIndex?: number;
}

/**
 * A claim that failed validation. Kept so the report can say how many were
 * rejected and why; never shown as a fact.
 */
export interface RejectedClaim {
  id?: string;
  text?: string;
  source?: string;
  reasons: Rejection[];
}

export type GraphKind = 'architecture' | 'dependencies' | 'flow';

export interface GraphNode {
  id: string;
  label: string;
  /** The claim that says this node exists. */
  claimId: string;
  /** Id of the node this one is nested in, for drill-down. */
  parent?: string;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  /** The claim that says this relation exists. */
  claimId: string;
}

/** Nodes and edges, not Mermaid text: the page lays them out and makes them clickable. */
export interface Graph {
  id: string;
  kind: GraphKind;
  title?: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Code embedded in the report so that it can be read without the repository. */
export interface Snippet {
  file: string;
  /** Line number of `lines[0]`. */
  startLine: number;
  endLine: number;
  lines: string[];
}

/** Outcome of one setup step. The three names are fixed by the spec. */
export const SETUP_STEP_STATUSES = ['verified', 'failed', 'not-run'] as const;
export type SetupStepStatus = (typeof SETUP_STEP_STATUSES)[number];

export const SECTION_KEYS = [
  'stack',
  'structure',
  'architecture',
  'dependencies',
  'flows',
  'setup',
] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

/**
 * - `pending`: not produced yet.
 * - `ready`: produced.
 * - `unavailable`: cannot be produced here, for the stated reason (no model key, language not supported).
 * - `failed`: was attempted and failed, for the stated reason.
 */
export type SectionStatus = 'pending' | 'ready' | 'unavailable' | 'failed';

export interface ReportSection {
  status: SectionStatus;
  /** Set for `unavailable` and `failed`. */
  reason?: string;
  claimIds: string[];
  graphIds: string[];
}

export interface ReportRepo {
  source: 'github' | 'local';
  name: string;
  /** Set for GitHub sources. */
  url?: string;
  /** Set for local sources. */
  path?: string;
  /** The commit every evidence location refers to. Null for a directory that is not a git repository. */
  commit: string | null;
  /** Whether a local working tree differed from `commit`; null when unknown. */
  dirty: boolean | null;
  /** Hash of the analysed files. Identifies the content when there is no commit. */
  contentDigest: string;
}

export interface ReportStats {
  claims: Record<ClaimSource, number>;
  rejected: number;
  durationMs?: number;
}

export type ReportLanguage = 'en' | 'zh';

export interface Report {
  schemaVersion: typeof REPORT_SCHEMA_VERSION;
  id: string;
  createdAt: string;
  language: ReportLanguage;
  repo: ReportRepo;
  sections: Record<SectionKey, ReportSection>;
  /** Only claims that passed validation. */
  claims: Claim[];
  rejected: RejectedClaim[];
  graphs: Graph[];
  snippets: Snippet[];
  stats: ReportStats;
}
