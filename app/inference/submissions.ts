import type { Claim, RejectedClaim, Rejection, SectionKey, SubmissionStats } from '../evidence/types';
import { EvidenceLimits, EvidenceSource, validateClaims } from '../evidence/validator';

/**
 * Takes the claims a model submits, checks each against the snapshot and
 * remembers which were accepted (sdd/part1-mvp/spec.md §4, decision 2).
 *
 * The model fills in what it concluded and where it read it. It does not get
 * to say where a claim comes from: `source` is always `inferred` and `runId`
 * is the run the skill was called in, both set here.
 *
 * A rejected claim goes back to the model with the reasons, and may be
 * submitted again under the same id a limited number of times.
 */

/**
 * Architecture: `component` and `relation` (between two accepted components).
 * Flows: `flow` (what it is and where it starts) and `step` (one step of an accepted flow).
 */
export type SubmittedKind = 'component' | 'relation' | 'flow' | 'step';

const KIND_TOTALS: Record<SubmittedKind, string> = {
  component: 'components',
  relation: 'relations',
  flow: 'flows',
  step: 'steps',
};

export interface AcceptedComponent {
  kind: 'component';
  /** The id the model chose. */
  id: string;
  label: string;
  claim: Claim;
}

export interface AcceptedRelation {
  kind: 'relation';
  id: string;
  from: string;
  to: string;
  label?: string;
  claim: Claim;
}

export interface AcceptedFlow {
  kind: 'flow';
  id: string;
  /** Title of the flow. */
  label: string;
  claim: Claim;
}

export interface AcceptedStep {
  kind: 'step';
  id: string;
  /** Id of the flow the step belongs to. */
  flow: string;
  /** Position in the flow, from 1. */
  order: number;
  label: string;
  claim: Claim;
}

export type AcceptedItem = AcceptedComponent | AcceptedRelation | AcceptedFlow | AcceptedStep;

export interface SubmissionLimits {
  /** Times one claim may be submitted, the first one included. */
  maxAttempts: number;
  maxComponents: number;
  maxRelations: number;
  maxFlows: number;
  maxStepsPerFlow: number;
  /** Evidence entries per claim. */
  maxEvidence: number;
  /** Claims per call. */
  maxBatch: number;
}

export const DEFAULT_SUBMISSION_LIMITS: SubmissionLimits = {
  maxAttempts: 3,
  maxComponents: 20,
  maxRelations: 40,
  maxFlows: 5,
  maxStepsPerFlow: 12,
  maxEvidence: 5,
  maxBatch: 40,
};

const MAX_LABEL_LENGTH = 60;
const MAX_TEXT_LENGTH = 400;
/** Rejections kept for claims that had no usable id. */
const MAX_ANONYMOUS_REJECTIONS = 50;

export interface SubmissionOptions {
  /** Put before the model's ids, so they cannot collide with ids of other parts of the report. */
  idPrefix: string;
  section: SectionKey;
  /** The kinds of claim this part of the report takes. Components and relations when not given. */
  kinds?: readonly SubmittedKind[];
  source: EvidenceSource;
  evidenceLimits?: Partial<EvidenceLimits>;
  limits?: Partial<SubmissionLimits>;
}

/** What the model is told after a call. */
export interface SubmitResult {
  accepted: string[];
  rejected: { id?: string; problems: string[]; attemptsLeft?: number }[];
  /** Accepted so far, by kind: `components` and `relations`, or `flows` and `steps`. */
  totals: Record<string, number>;
  note?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The claims one agent has submitted during one analysis. */
export class Submissions {
  private readonly limits: SubmissionLimits;
  private readonly kinds: readonly SubmittedKind[];
  private readonly accepted = new Map<string, AcceptedItem>();
  private readonly attempts = new Map<string, number>();
  /** The latest rejection of each id that has not been accepted. */
  private readonly pending = new Map<string, RejectedClaim>();
  private readonly anonymous: RejectedClaim[] = [];
  private everRejected = new Set<string>();
  /** The run the latest submission came from. */
  runId: string | undefined;

  constructor(private readonly options: SubmissionOptions) {
    this.limits = { ...DEFAULT_SUBMISSION_LIMITS, ...options.limits };
    this.kinds = options.kinds ?? ['component', 'relation'];
  }

  /** Check a batch and record the outcome. `input` is what the model sent, untrusted. */
  async submit(input: unknown, runId: string | undefined): Promise<SubmitResult> {
    if (runId !== undefined) {
      this.runId = runId;
    }
    const result: SubmitResult = { accepted: [], rejected: [], totals: this.totals() };
    const items = isRecord(input) ? input.claims : undefined;
    if (!Array.isArray(items) || items.length === 0) {
      result.rejected.push({ problems: ['claims must be a non-empty array.'] });
      return result;
    }
    if (items.length > this.limits.maxBatch) {
      result.rejected.push({
        problems: [`${items.length} claims in one call; the limit is ${this.limits.maxBatch}. Send fewer at a time.`],
      });
      return result;
    }

    // Components and flows first, so that a relation or a step may refer to one from the same call.
    const first = (item: unknown): boolean => isRecord(item) && (item.kind === 'component' || item.kind === 'flow');
    const ordered = [...items.filter(first), ...items.filter((item) => !first(item))];
    for (const item of ordered) {
      await this.submitOne(item, runId, result);
    }
    result.totals = this.totals();
    if (result.rejected.length > 0) {
      result.note =
        'Rejected claims are not part of the report. Read the cited lines again, fix the problems and resubmit under the same id, or leave the claim out.';
    }
    return result;
  }

  private async submitOne(item: unknown, runId: string | undefined, result: SubmitResult): Promise<void> {
    const id = isRecord(item) && typeof item.id === 'string' ? item.id.trim() : undefined;
    const reject = (reasons: Rejection[]): void => {
      const rejected: RejectedClaim = { section: this.options.section, source: 'inferred', reasons };
      if (isRecord(item) && typeof item.text === 'string') {
        rejected.text = item.text.slice(0, MAX_TEXT_LENGTH);
      }
      if (id === undefined || id === '') {
        if (this.anonymous.length < MAX_ANONYMOUS_REJECTIONS) {
          this.anonymous.push(rejected);
        }
        result.rejected.push({ problems: reasons.map((reason) => reason.message) });
        return;
      }
      rejected.id = this.reportId(id).slice(0, 80);
      this.pending.set(id, rejected);
      this.everRejected.add(id);
      result.rejected.push({
        id,
        problems: reasons.map((reason) => reason.message),
        attemptsLeft: Math.max(0, this.limits.maxAttempts - (this.attempts.get(id) ?? 0)),
      });
    };

    if (!isRecord(item)) {
      reject([{ code: 'MALFORMED', message: 'A claim must be an object.' }]);
      return;
    }
    if (id === undefined || id === '') {
      reject([{ code: 'MALFORMED', message: 'id is required: a short name such as "api-server".' }]);
      return;
    }
    if (this.accepted.has(id)) {
      // Not a rejection of the claim in the report: that one stands.
      result.rejected.push({
        id,
        problems: [`"${id}" is already accepted and cannot be changed. Use a new id for a different claim.`],
      });
      return;
    }

    const attempt = (this.attempts.get(id) ?? 0) + 1;
    if (attempt > this.limits.maxAttempts) {
      // Keep what was wrong with it, and add that it is no longer taken.
      const earlier = (this.pending.get(id)?.reasons ?? []).filter((reason) => reason.code !== 'TOO_MANY_ATTEMPTS');
      reject([
        ...earlier,
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: `"${id}" was rejected ${this.limits.maxAttempts} times and is not accepted any more. Leave it out.`,
        },
      ]);
      return;
    }
    this.attempts.set(id, attempt);

    const problems: Rejection[] = [];
    const kind = item.kind;
    if (!this.kinds.includes(kind as SubmittedKind)) {
      problems.push({
        code: 'MALFORMED',
        message: `kind must be ${this.kinds.map((name) => `"${name}"`).join(' or ')}.`,
      });
    }

    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (kind === 'component' && label === '') {
      problems.push({ code: 'MALFORMED', message: 'label is required for a component: its name as shown in the diagram.' });
    }
    if (kind === 'flow' && label === '') {
      problems.push({ code: 'MALFORMED', message: 'label is required for a flow: its title.' });
    }
    if (kind === 'step' && label === '') {
      problems.push({ code: 'MALFORMED', message: 'label is required for a step: a few words shown in its box.' });
    }
    if (label.length > MAX_LABEL_LENGTH) {
      problems.push({ code: 'MALFORMED', message: `label is too long; the limit is ${MAX_LABEL_LENGTH} characters.` });
    }
    if (typeof item.text === 'string' && item.text.length > MAX_TEXT_LENGTH) {
      problems.push({ code: 'MALFORMED', message: `text is too long; the limit is ${MAX_TEXT_LENGTH} characters.` });
    }
    if (Array.isArray(item.evidence) && item.evidence.length > this.limits.maxEvidence) {
      problems.push({
        code: 'MALFORMED',
        message: `${item.evidence.length} evidence entries; the limit is ${this.limits.maxEvidence}. Keep the ones that show it best.`,
      });
    }

    let from = '';
    let to = '';
    if (kind === 'relation') {
      from = typeof item.from === 'string' ? item.from.trim() : '';
      to = typeof item.to === 'string' ? item.to.trim() : '';
      if (from === '' || to === '') {
        problems.push({ code: 'MALFORMED', message: 'from and to are required for a relation: the ids of two components.' });
      } else if (from === to) {
        problems.push({ code: 'MALFORMED', message: 'from and to must be two different components.' });
      } else {
        for (const end of [from, to]) {
          if (this.accepted.get(end)?.kind !== 'component') {
            problems.push({
              code: 'ENDPOINT_NOT_FOUND',
              message: `"${end}" is not an accepted component. Accepted components: ${this.componentIds().join(', ') || 'none yet'}.`,
            });
          }
        }
      }
      if (this.count('relation') >= this.limits.maxRelations) {
        problems.push({ code: 'LIMIT_REACHED', message: `The report takes at most ${this.limits.maxRelations} relations.` });
      }
    } else if (kind === 'component' && this.count('component') >= this.limits.maxComponents) {
      problems.push({ code: 'LIMIT_REACHED', message: `The report takes at most ${this.limits.maxComponents} components.` });
    } else if (kind === 'flow' && this.count('flow') >= this.limits.maxFlows) {
      problems.push({ code: 'LIMIT_REACHED', message: `The report takes at most ${this.limits.maxFlows} flows.` });
    }

    let flow = '';
    let order = 0;
    if (kind === 'step') {
      flow = typeof item.flow === 'string' ? item.flow.trim() : '';
      order = typeof item.order === 'number' ? item.order : Number.NaN;
      const siblings = this.stepsOf(flow);
      if (this.accepted.get(flow)?.kind !== 'flow') {
        const flows = [...this.accepted.values()].filter((entry) => entry.kind === 'flow').map((entry) => entry.id);
        problems.push({
          code: 'ENDPOINT_NOT_FOUND',
          message: `flow must be the id of an accepted flow. Accepted flows: ${flows.join(', ') || 'none yet'}.`,
        });
      } else if (siblings.length >= this.limits.maxStepsPerFlow) {
        problems.push({ code: 'LIMIT_REACHED', message: `A flow takes at most ${this.limits.maxStepsPerFlow} steps.` });
      }
      if (!Number.isInteger(order) || order < 1 || order > this.limits.maxStepsPerFlow) {
        problems.push({
          code: 'MALFORMED',
          message: `order must be a whole number from 1 to ${this.limits.maxStepsPerFlow}: the position of the step in its flow.`,
        });
      } else {
        const taken = siblings.find((step) => step.order === order);
        if (taken) {
          problems.push({ code: 'MALFORMED', message: `order ${order} of flow "${flow}" is already taken by step "${taken.id}".` });
        }
      }
    }

    // Built from known fields only. Whatever the model wrote in `source` or `runId` is not used.
    const { accepted, rejected } = await validateClaims(
      [{ id: this.reportId(id), text: item.text, source: 'inferred', runId, evidence: item.evidence }],
      this.options.source,
      {
        allowedSources: ['inferred'],
        limits: this.options.evidenceLimits,
        existingIds: new Set([...this.accepted.values()].map((entry) => entry.claim.id)),
      },
    );
    problems.push(...(rejected[0]?.reasons ?? []));

    const claim = accepted[0];
    if (problems.length > 0 || !claim) {
      reject(problems);
      return;
    }

    this.pending.delete(id);
    if (kind === 'component' || kind === 'flow') {
      this.accepted.set(id, { kind, id, label, claim });
    } else if (kind === 'step') {
      this.accepted.set(id, { kind, id, flow, order, label, claim });
    } else {
      this.accepted.set(id, { kind: 'relation', id, from, to, ...(label !== '' ? { label } : {}), claim });
    }
    result.accepted.push(id);
  }

  private reportId(id: string): string {
    return `${this.options.idPrefix}:${id}`;
  }

  private count(kind: SubmittedKind): number {
    let count = 0;
    for (const item of this.accepted.values()) {
      if (item.kind === kind) {
        count += 1;
      }
    }
    return count;
  }

  private componentIds(): string[] {
    return [...this.accepted.values()].filter((item) => item.kind === 'component').map((item) => item.id);
  }

  private stepsOf(flow: string): AcceptedStep[] {
    return [...this.accepted.values()].filter((item): item is AcceptedStep => item.kind === 'step' && item.flow === flow);
  }

  private totals(): SubmitResult['totals'] {
    return Object.fromEntries(this.kinds.map((kind) => [KIND_TOTALS[kind], this.count(kind)]));
  }

  /** Accepted items, in the order they were accepted. */
  acceptedItems(): AcceptedItem[] {
    return [...this.accepted.values()];
  }

  /** Claims that were never accepted. They are counted and listed, never shown as facts. */
  rejectedClaims(): RejectedClaim[] {
    return [...this.pending.values(), ...this.anonymous];
  }

  stats(): SubmissionStats {
    const rejected = this.pending.size + this.anonymous.length;
    let corrected = 0;
    for (const id of this.everRejected) {
      if (this.accepted.has(id)) {
        corrected += 1;
      }
    }
    return {
      submitted: this.accepted.size + rejected,
      accepted: this.accepted.size,
      rejected,
      corrected,
    };
  }
}
