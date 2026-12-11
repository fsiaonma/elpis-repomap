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

/**
 * A location in the repository snapshot that supports a claim.
 *
 * Normally a line range. A `static` claim may leave both line numbers out to
 * say "this file exists" (a lock file, a Dockerfile): the file list proves
 * that, and there are no particular lines to point at. A model can never do
 * this; `inferred` claims always cite lines.
 */
export interface Evidence {
  /** Path relative to the repository root, with `/` separators. */
  file: string;
  /** First cited line, counted from 1. */
  startLine?: number;
  /** Last cited line, inclusive. */
  endLine?: number;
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
  | 'QUOTE_MISMATCH'
  /** A relation names a component that has not been accepted. */
  | 'ENDPOINT_NOT_FOUND'
  /** The same claim was submitted and rejected too many times. */
  | 'TOO_MANY_ATTEMPTS'
  /** More claims of this kind than one report takes. */
  | 'LIMIT_REACHED';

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
  /** The part of the report the claim was submitted for. */
  section?: SectionKey;
  reasons: Rejection[];
}

export type GraphKind = 'architecture' | 'dependencies' | 'flow';

/**
 * A node is backed by exactly one of two things:
 * - `claimId`: a claim says this component exists (architecture, flows);
 * - `path`: the node *is* a file or directory of the repository, which the
 *   file list proves (dependency graph).
 */
export interface GraphNode {
  id: string;
  label: string;
  claimId?: string;
  /** Path relative to the repository root, with `/` separators. */
  path?: string;
  /** Set together with `path`. */
  kind?: 'file' | 'directory';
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

export interface ReportSection<TData = unknown> {
  status: SectionStatus;
  /** Set for `unavailable` and `failed`. */
  reason?: string;
  claimIds: string[];
  graphIds: string[];
  /** What the section shows besides claims and graphs. Set when `ready`. */
  data?: TData;
}

// ---- section payloads ----

/** `programming` and `markup` count towards language shares; `data` and `prose` do not. */
export type LanguageType = 'programming' | 'markup' | 'data' | 'prose';

export interface LanguageStat {
  name: string;
  type: LanguageType;
  files: number;
  lines: number;
  bytes: number;
  /** Share of lines among programming and markup languages, 0 to 1. Zero for other types. */
  share: number;
}

export type StackCategory =
  | 'language'
  | 'runtime'
  | 'framework'
  | 'ui'
  | 'state'
  | 'build'
  | 'test'
  | 'lint'
  | 'package-manager'
  | 'monorepo'
  | 'database'
  | 'api'
  | 'ai'
  | 'ci'
  | 'container'
  | 'infra';

export interface StackItem {
  /** Stable key of the technology, e.g. `vite`. */
  id: string;
  name: string;
  category: StackCategory;
  /** As declared, e.g. `^5.0.0`. Taken from the most prominent manifest. */
  version?: string;
  /**
   * `auxiliary` when the technology is only found under directories such as
   * examples, tests, docs or fixtures.
   */
  scope: 'primary' | 'auxiliary';
  /** How many places declare or configure it. The claim cites the first few. */
  locations: number;
  claimId: string;
}

export interface StackManifest {
  file: string;
  ecosystem: string;
  /** The package's own name, when the manifest states one. */
  name?: string;
}

export interface StackData {
  /** Sorted by lines, largest first. */
  languages: LanguageStat[];
  items: StackItem[];
  /** Dependency manifests, the most prominent first. A long list is cut; see `manifestCount`. */
  manifests: StackManifest[];
  /** How many manifests the repository has. */
  manifestCount: number;
}

export interface TreeEntry {
  name: string;
  /** Path relative to the repository root. Empty for the root. */
  path: string;
  type: 'directory' | 'file';
  /** Directories: files below, at any depth. */
  files?: number;
  /** Text lines; for directories, of all files below. */
  lines: number;
  /** Files: language by extension, when known. */
  language?: string;
  /** Files: set when the content was not read. */
  kind?: 'binary' | 'oversized';
  /** Directories first, then files, each sorted by name. */
  children?: TreeEntry[];
}

export interface StructureData {
  root: TreeEntry;
  totals: { directories: number; files: number; lines: number };
}

export interface DependenciesData {
  graphId: string;
  /** Language adapters that found files to parse, e.g. `js-ts-vue`. */
  adapters: string[];
  /** Files parsed for imports. */
  files: number;
  /** Import statements by where they lead. */
  imports: { internal: number; external: number; builtin: number; unresolved: number };
  /** Packages imported from outside the repository, most imported first. */
  externals: { name: string; importers: number }[];
  /** Imports that could not be matched to a file or a package. The first few. */
  unresolved: { file: string; line: number; specifier: string }[];
}

/** Tokens used by model calls. */
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

/**
 * How an agent run ended:
 * - `completed`: the agent said it was done;
 * - `max-iterations`: it used up its steps;
 * - `timeout`: it was stopped after the time limit;
 * - `error`: the run failed (the model service refused, the network dropped).
 *
 * Claims accepted before the run ended are kept in every case.
 */
export type AgentRunEnd = 'completed' | 'max-iterations' | 'timeout' | 'error';

/** One run of an agent, as recorded in the report. */
export interface AgentRunInfo {
  agent: string;
  /** The elpis trace of the run. Missing when the run failed before it started. */
  runId?: string;
  /** The model that read the code, as configured. */
  model?: string;
  /** Host the code was sent to. */
  endpoint?: string;
  ended: AgentRunEnd;
  /** Set when `ended` is `error`. */
  error?: string;
  durationMs: number;
  /** Model calls made. */
  modelCalls: number;
  /** Skill calls made. */
  skillCalls: number;
  /** Missing when the model service does not report usage. */
  usage?: ModelUsage;
}

/** What happened to the claims an agent submitted. */
export interface SubmissionStats {
  /** Distinct claims submitted. */
  submitted: number;
  accepted: number;
  /** Never accepted. These are listed in `rejected` of the report. */
  rejected: number;
  /** Rejections that the agent then corrected. */
  corrected: number;
}

export interface ArchitectureData {
  graphId: string;
  components: number;
  relations: number;
  run: AgentRunInfo;
  submissions: SubmissionStats;
}

/** One traced flow. Its graph has a node for each step, in order. */
export interface FlowInfo {
  /** The id the model chose. */
  id: string;
  graphId: string;
  title: string;
  /** The claim that says what the flow is and where it starts. */
  claimId: string;
  steps: number;
  /**
   * Places where a step in between was not accepted. No arrow is drawn
   * across them: nothing checked says the two steps follow each other.
   */
  gaps: number;
}

export interface FlowsData {
  flows: FlowInfo[];
  /** Flows left out because their first step, or all but one step, did not pass the check. */
  incomplete: number;
  run: AgentRunInfo;
  submissions: SubmissionStats;
}

export type SetupStepKind = 'env' | 'install' | 'build' | 'start' | 'test';

export interface SetupStep {
  id: string;
  kind: SetupStepKind;
  title: string;
  /** What a reader types. */
  command: string;
  /** Something the reader has to do by hand for this step. */
  note?: string;
  /** The claim that says why this is the command: where the repository declares it. */
  claimId: string;
}

export interface SetupData {
  ecosystem: 'node' | 'python' | 'go' | 'java';
  /** npm, pnpm, yarn or bun; for Python: uv, poetry, pdm, pipenv or pip; go; maven or gradle. */
  packageManager: string;
  /** `engines.node` or the version file, as written. */
  nodeRequirement?: string;
  /** `.python-version` or `requires-python`, as written. */
  pythonRequirement?: string;
  /** The `go` line of go.mod. */
  goRequirement?: string;
  /** The Java version the build names. */
  javaRequirement?: string;
  steps: SetupStep[];
}

export interface ReportSections {
  stack: ReportSection<StackData>;
  structure: ReportSection<StructureData>;
  architecture: ReportSection<ArchitectureData>;
  dependencies: ReportSection<DependenciesData>;
  flows: ReportSection<FlowsData>;
  setup: ReportSection<SetupData>;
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
  /** Total of all agent runs. Missing when no model was used or it reported no usage. */
  usage?: ModelUsage;
}

export type ReportLanguage = 'en' | 'zh';

/**
 * The texts of a report in its second language. Everything else (evidence,
 * graphs, numbers, code) is the same in both, so only texts are kept, keyed
 * by what they replace. A text that is missing here is shown as written.
 */
export interface ReportTranslation {
  /** The text of a claim, by claim id. */
  claims: Record<string, string>;
  /**
   * For a claim that is drawn: the words in its box or on its arrow, or the
   * title of its flow. By claim id. Only model-written claims have one.
   */
  labels: Record<string, string>;
  /** The stated reason of a section that is not `ready`. */
  reasons: Partial<Record<SectionKey, string>>;
  /** Title and note of the steps of the setup guide, by step id. */
  steps: Record<string, { title: string; note?: string }>;
  /** Model-written claims without a translation. They are shown as written. */
  untranslated: number;
  /** The model run that translated the model-written claims. Missing when there were none, or no model. */
  run?: AgentRunInfo;
}

export interface Report {
  schemaVersion: typeof REPORT_SCHEMA_VERSION;
  id: string;
  createdAt: string;
  /** The language the texts of the report are written in. */
  language: ReportLanguage;
  /** The same texts in the other language. Absent in reports written before there were two. */
  translations?: Partial<Record<ReportLanguage, ReportTranslation>>;
  repo: ReportRepo;
  sections: ReportSections;
  /** Only claims that passed validation. */
  claims: Claim[];
  rejected: RejectedClaim[];
  graphs: Graph[];
  snippets: Snippet[];
  stats: ReportStats;
}
