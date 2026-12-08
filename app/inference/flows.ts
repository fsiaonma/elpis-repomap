import type { Claim, FlowInfo, Graph, RejectedClaim, SubmissionStats } from '../evidence/types';
import { pruneGraph } from '../evidence/validator';
import type { AcceptedStep, Submissions } from './submissions';

/** A flow is shown when its first step and at least this many steps were accepted. */
const MIN_STEPS = 2;

export interface FlowsDraft {
  /** Accepted claims of the flows that are shown: each flow, then its steps in order. */
  claims: Claim[];
  graphs: Graph[];
  flows: FlowInfo[];
  /** Accepted flows that are not shown: the first step is missing, or there are too few steps. */
  incomplete: number;
  rejected: RejectedClaim[];
  stats: SubmissionStats;
}

export function flowGraphId(flowId: string): string {
  return `flow:${flowId}`;
}

/**
 * Turn what the flow tracer submitted into one graph per flow: a node for
 * each accepted step, in order, and an arrow between two steps that follow
 * each other directly.
 *
 * An arrow is backed by the claim of the step it points to: that step cites
 * the line where the step before hands over to it. Where a step in between
 * was rejected there is no arrow, and the gap is counted.
 *
 * A flow that does not start at its first step is left out altogether: the
 * report promises flows traced from an entry point
 * (sdd/part1-mvp/spec.md §3, row 5).
 */
export function assembleFlows(submissions: Submissions | undefined): FlowsDraft {
  const items = submissions?.acceptedItems() ?? [];
  const draft: FlowsDraft = {
    claims: [],
    graphs: [],
    flows: [],
    incomplete: 0,
    rejected: submissions?.rejectedClaims() ?? [],
    stats: submissions?.stats() ?? { submitted: 0, accepted: 0, rejected: 0, corrected: 0 },
  };

  for (const flow of items) {
    if (flow.kind !== 'flow') {
      continue;
    }
    const steps = items
      .filter((item): item is AcceptedStep => item.kind === 'step' && item.flow === flow.id)
      .sort((a, b) => a.order - b.order);
    if (steps.length < MIN_STEPS || steps[0]?.order !== 1) {
      draft.incomplete += 1;
      continue;
    }

    const graph: Graph = { id: flowGraphId(flow.id), kind: 'flow', title: flow.label, nodes: [], edges: [] };
    const nodeId = (step: AcceptedStep): string => `s:${flow.id}:${step.id}`;
    let gaps = 0;
    steps.forEach((step, index) => {
      graph.nodes.push({ id: nodeId(step), label: `${step.order}. ${step.label}`, claimId: step.claim.id });
      const previous = steps[index - 1];
      if (!previous) {
        return;
      }
      if (previous.order + 1 === step.order) {
        graph.edges.push({ id: `t:${flow.id}:${step.id}`, from: nodeId(previous), to: nodeId(step), claimId: step.claim.id });
      } else {
        gaps += 1;
      }
    });

    const claims = [flow.claim, ...steps.map((step) => step.claim)];
    // Everything here was accepted already; pruning is the same last check every graph gets.
    const pruned = pruneGraph(graph, new Set(claims.map((claim) => claim.id))).graph;
    draft.claims.push(...claims);
    draft.graphs.push(pruned);
    draft.flows.push({
      id: flow.id,
      graphId: pruned.id,
      title: flow.label,
      claimId: flow.claim.id,
      steps: pruned.nodes.length,
      gaps,
    });
  }
  return draft;
}
