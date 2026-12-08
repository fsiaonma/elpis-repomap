import { isSensitivePath } from '../repo/sensitive';
import type { SnapshotFile } from '../repo/snapshot';
import {
  CLAIM_SOURCES,
  Claim,
  ClaimSource,
  Evidence,
  Graph,
  RejectedClaim,
  Rejection,
} from './types';

/**
 * Checks claims against the repository snapshot (sdd/part1-mvp/spec.md §4,
 * decision 2). Plain code, no model: a model cannot vouch for its own
 * evidence.
 *
 * Input is treated as untrusted. A claim is accepted only when every one of
 * its evidence entries passes; an accepted claim is rebuilt from known fields
 * only, so nothing else from the input reaches the report.
 */

/** What the validator needs from a snapshot. `SnapshotReader` satisfies it. */
export interface EvidenceSource {
  file(relativePath: string): Pick<SnapshotFile, 'kind' | 'lines'> | undefined;
  readLines(relativePath: string): Promise<string[]>;
}

/** What graph pruning needs to check nodes that stand for a path. `SnapshotReader` satisfies it. */
export interface PathSource {
  file(relativePath: string): unknown;
  isDirectory(relativePath: string): boolean;
}

export interface EvidenceLimits {
  /** Most lines one evidence entry may cite. Stops "see the whole file". */
  maxLines: number;
  /** Fewest non-blank characters a quote needs. Stops quotes like `}` that match anywhere. */
  minQuoteChars: number;
}

/**
 * Provisional. The right values depend on how models actually cite code and
 * will be tuned with real runs in T7.
 */
export const DEFAULT_EVIDENCE_LIMITS: EvidenceLimits = {
  maxLines: 40,
  minQuoteChars: 8,
};

export interface ValidateOptions {
  limits?: Partial<EvidenceLimits>;
  /**
   * Sources the submitter may use. A model may only submit `inferred`: it
   * must not declare something `static` or `verified`. Defaults to all.
   */
  allowedSources?: readonly ClaimSource[];
  /** Ids already taken by earlier submissions. */
  existingIds?: ReadonlySet<string>;
}

export interface ValidationResult {
  /** In input order. */
  accepted: Claim[];
  /** In input order. */
  rejected: RejectedClaim[];
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const REJECTED_TEXT_LIMIT = 300;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Collapse every run of whitespace to one space, so indentation and line breaks do not matter. */
function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function describeRange(start: number, end: number): string {
  return start === end ? `line ${start}` : `lines ${start}-${end}`;
}

interface Context {
  source: EvidenceSource;
  limits: EvidenceLimits;
  /** Lines of files already read during this call. */
  cache: Map<string, Promise<string[]>>;
}

function readLines(context: Context, file: string): Promise<string[]> {
  let lines = context.cache.get(file);
  if (!lines) {
    lines = context.source.readLines(file);
    context.cache.set(file, lines);
  }
  return lines;
}

async function validateEvidence(
  input: unknown,
  index: number,
  claimSource: ClaimSource,
  context: Context,
): Promise<{ evidence?: Evidence; rejections: Rejection[] }> {
  const at = `evidence[${index}]`;
  const reject = (code: Rejection['code'], message: string): Rejection => ({
    code,
    message: `${at}: ${message}`,
    evidenceIndex: index,
  });

  if (!isRecord(input)) {
    return { rejections: [reject('MALFORMED', 'must be an object with file, startLine and endLine.')] };
  }
  const { startLine, endLine, quote } = input;
  if (typeof input.file !== 'string' || input.file.trim() === '') {
    return { rejections: [reject('MALFORMED', 'file must be a non-empty string.')] };
  }
  // Only a claim produced by code may cite a file as a whole ("this file exists").
  const wholeFile = claimSource === 'static' && startLine === undefined && endLine === undefined;
  if (!wholeFile && (!Number.isInteger(startLine) || !Number.isInteger(endLine))) {
    return { rejections: [reject('MALFORMED', 'startLine and endLine must be whole numbers.')] };
  }
  if (quote !== undefined && typeof quote !== 'string') {
    return { rejections: [reject('MALFORMED', 'quote must be a string.')] };
  }
  if (wholeFile && quote !== undefined) {
    return { rejections: [reject('MALFORMED', 'a quote needs startLine and endLine.')] };
  }
  const start = startLine as number;
  const end = endLine as number;
  const file = input.file.trim().replace(/^(\.\/)+/, '');

  // Checked first and by name alone, so the answer does not depend on what the snapshot contains.
  if (isSensitivePath(file)) {
    return { rejections: [reject('SENSITIVE_FILE', `"${file}" is a secrets file and cannot be cited.`)] };
  }

  const entry = context.source.file(file);
  if (!entry) {
    return {
      rejections: [
        reject(
          'FILE_NOT_FOUND',
          `"${file}" is not a file in this repository snapshot. Use the path relative to the repository root, exactly as listed.`,
        ),
      ],
    };
  }
  if (wholeFile) {
    // Existence is all that is claimed, so binary and oversized files qualify too.
    return { evidence: { file }, rejections: [] };
  }
  if (entry.kind !== 'text') {
    return {
      rejections: [
        reject('FILE_NOT_READABLE', `"${file}" is ${entry.kind === 'binary' ? 'a binary file' : 'too large to be read'} and cannot be cited.`),
      ],
    };
  }

  const total = entry.lines ?? 0;
  if (start > end) {
    return {
      rejections: [reject('LINE_OUT_OF_RANGE', `startLine (${start}) is greater than endLine (${end}).`)],
    };
  }
  if (start < 1 || end > total) {
    return {
      rejections: [
        reject(
          'LINE_OUT_OF_RANGE',
          `${describeRange(start, end)} ${start === end ? 'is' : 'are'} out of range; "${file}" has ${total} ${total === 1 ? 'line' : 'lines'}.`,
        ),
      ],
    };
  }

  const rejections: Rejection[] = [];
  const cited = end - start + 1;
  if (cited > context.limits.maxLines) {
    rejections.push(
      reject(
        'TOO_MANY_LINES',
        `cites ${cited} lines; the limit is ${context.limits.maxLines}. Cite only the lines that support the claim.`,
      ),
    );
  }

  if (quote === undefined || quote.trim() === '') {
    if (claimSource === 'inferred') {
      rejections.push(
        reject('QUOTE_REQUIRED', 'an inferred claim must quote the text it relies on, copied from the cited lines.'),
      );
    }
  } else {
    const wanted = normalizeWhitespace(quote);
    if (wanted.replace(/ /g, '').length < context.limits.minQuoteChars) {
      rejections.push(
        reject(
          'QUOTE_TOO_SHORT',
          `the quote needs at least ${context.limits.minQuoteChars} non-blank characters to identify the code.`,
        ),
      );
    } else {
      const lines = await readLines(context, file);
      const range = normalizeWhitespace(lines.slice(start - 1, end).join('\n'));
      if (!range.includes(wanted)) {
        rejections.push(
          reject(
            'QUOTE_MISMATCH',
            `the quote does not appear in "${file}" ${describeRange(start, end)}. Copy it exactly from those lines.`,
          ),
        );
      }
    }
  }

  if (rejections.length > 0) {
    return { rejections };
  }
  const evidence: Evidence = { file, startLine: start, endLine: end };
  if (quote !== undefined && quote.trim() !== '') {
    evidence.quote = quote;
  }
  return { evidence, rejections: [] };
}

/** The parts of a rejected input that are safe and useful to keep. */
function describeRejected(input: unknown, reasons: Rejection[]): RejectedClaim {
  const rejected: RejectedClaim = { reasons };
  if (isRecord(input)) {
    if (typeof input.id === 'string') {
      rejected.id = input.id.slice(0, 80);
    }
    if (typeof input.text === 'string') {
      rejected.text = input.text.slice(0, REJECTED_TEXT_LIMIT);
    }
    if (typeof input.source === 'string') {
      rejected.source = input.source.slice(0, 20);
    }
  }
  return rejected;
}

async function validateClaim(
  input: unknown,
  takenIds: Set<string>,
  allowedSources: readonly ClaimSource[],
  context: Context,
): Promise<{ claim?: Claim; rejections: Rejection[] }> {
  if (!isRecord(input)) {
    return { rejections: [{ code: 'MALFORMED', message: 'A claim must be an object.' }] };
  }

  const rejections: Rejection[] = [];
  const { id, text, source, runId } = input;

  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    rejections.push({
      code: 'MALFORMED',
      message: 'id must be 1-80 characters: letters, digits, ".", "_", ":" or "-", starting with a letter or digit.',
    });
  } else if (takenIds.has(id)) {
    rejections.push({ code: 'DUPLICATE_ID', message: `id "${id}" is already used by another claim.` });
  }

  if (typeof text !== 'string' || text.trim() === '') {
    rejections.push({ code: 'MALFORMED', message: 'text must be a non-empty string.' });
  }

  if (typeof source !== 'string' || !(CLAIM_SOURCES as readonly string[]).includes(source)) {
    rejections.push({
      code: 'MALFORMED',
      message: `source must be one of: ${CLAIM_SOURCES.join(', ')}.`,
    });
    // Evidence rules depend on the source, so there is nothing more to check.
    return { rejections };
  }
  const claimSource = source as ClaimSource;
  if (!allowedSources.includes(claimSource)) {
    rejections.push({
      code: 'SOURCE_NOT_ALLOWED',
      message: `source "${claimSource}" cannot be submitted here; allowed: ${allowedSources.join(', ')}.`,
    });
  }

  if (runId !== undefined && (typeof runId !== 'string' || runId.trim() === '')) {
    rejections.push({ code: 'MALFORMED', message: 'runId must be a non-empty string.' });
  } else if (claimSource === 'inferred' && runId === undefined) {
    rejections.push({ code: 'RUN_ID_REQUIRED', message: 'An inferred claim must carry the runId of the run that produced it.' });
  }

  const evidenceInput = input.evidence ?? [];
  const evidence: Evidence[] = [];
  if (!Array.isArray(evidenceInput)) {
    rejections.push({ code: 'MALFORMED', message: 'evidence must be an array.' });
  } else {
    if (evidenceInput.length === 0 && claimSource !== 'verified') {
      rejections.push({
        code: 'EVIDENCE_REQUIRED',
        message: `A ${claimSource} claim needs at least one evidence entry (file, startLine, endLine).`,
      });
    }
    for (const [index, entry] of evidenceInput.entries()) {
      const result = await validateEvidence(entry, index, claimSource, context);
      rejections.push(...result.rejections);
      if (result.evidence) {
        evidence.push(result.evidence);
      }
    }
  }

  if (rejections.length > 0) {
    return { rejections };
  }

  const claim: Claim = {
    id: id as string,
    text: (text as string).trim(),
    source: claimSource,
    evidence,
  };
  if (typeof runId === 'string') {
    claim.runId = runId;
  }
  return { claim, rejections: [] };
}

/**
 * Validate a batch of claims. Every problem of a claim is reported at once,
 * so its author can fix them in one go.
 */
export async function validateClaims(
  inputs: readonly unknown[],
  source: EvidenceSource,
  options: ValidateOptions = {},
): Promise<ValidationResult> {
  const context: Context = {
    source,
    limits: { ...DEFAULT_EVIDENCE_LIMITS, ...options.limits },
    cache: new Map(),
  };
  const allowedSources = options.allowedSources ?? CLAIM_SOURCES;
  const takenIds = new Set(options.existingIds ?? []);

  const result: ValidationResult = { accepted: [], rejected: [] };
  for (const input of inputs) {
    const { claim, rejections } = await validateClaim(input, takenIds, allowedSources, context);
    if (claim) {
      takenIds.add(claim.id);
      result.accepted.push(claim);
    } else {
      result.rejected.push(describeRejected(input, rejections));
    }
  }
  return result;
}

export interface PrunedGraph {
  graph: Graph;
  dropped: { nodes: number; edges: number };
}

/**
 * Remove what a graph may not show:
 * - nodes backed by a claim that was not accepted;
 * - nodes that stand for a path the snapshot does not have (or have neither a
 *   claim nor a path, or both);
 * - edges whose claim was not accepted, and edges left without one of their ends.
 *
 * A node whose parent was removed stays, at the top level.
 */
export function pruneGraph(
  graph: Graph,
  acceptedClaimIds: ReadonlySet<string>,
  paths?: PathSource,
): PrunedGraph {
  const backed = (node: Graph['nodes'][number]): boolean => {
    const byClaim = node.claimId !== undefined;
    const byPath = node.path !== undefined;
    if (byClaim === byPath) {
      return false;
    }
    if (byClaim) {
      return acceptedClaimIds.has(node.claimId as string);
    }
    if (!paths || isSensitivePath(node.path as string)) {
      return false;
    }
    if (node.kind === 'file') {
      return paths.file(node.path as string) !== undefined;
    }
    return node.kind === 'directory' && paths.isDirectory(node.path as string);
  };

  const seenNodes = new Set<string>();
  const nodes = graph.nodes.filter((node) => {
    if (seenNodes.has(node.id) || !backed(node)) {
      return false;
    }
    seenNodes.add(node.id);
    return true;
  });

  const keptNodes = nodes.map((node) => {
    if (node.parent === undefined || (seenNodes.has(node.parent) && node.parent !== node.id)) {
      return node;
    }
    const { parent: _removed, ...rest } = node;
    return rest;
  });

  const seenEdges = new Set<string>();
  const edges = graph.edges.filter((edge) => {
    if (
      !acceptedClaimIds.has(edge.claimId) ||
      !seenNodes.has(edge.from) ||
      !seenNodes.has(edge.to) ||
      seenEdges.has(edge.id)
    ) {
      return false;
    }
    seenEdges.add(edge.id);
    return true;
  });

  return {
    graph: { ...graph, nodes: keptNodes, edges },
    dropped: {
      nodes: graph.nodes.length - keptNodes.length,
      edges: graph.edges.length - edges.length,
    },
  };
}
