import type { Claim, Graph, RejectedClaim, SubmissionStats } from '../evidence/types';
import { pruneGraph } from '../evidence/validator';
import type { Submissions } from './submissions';

export const ARCHITECTURE_GRAPH_ID = 'architecture';

export interface ArchitectureDraft {
  /** Accepted claims only, components before relations. */
  claims: Claim[];
  graph: Graph;
  components: number;
  relations: number;
  rejected: RejectedClaim[];
  stats: SubmissionStats;
}

/**
 * Turn what the architect submitted into the architecture graph: a node for
 * each accepted component and an edge for each accepted relation. Rejected
 * claims are in neither (sdd/part1-mvp/spec.md §4, decision 2).
 */
export function assembleArchitecture(submissions: Submissions | undefined): ArchitectureDraft {
  const items = submissions?.acceptedItems() ?? [];
  const graph: Graph = { id: ARCHITECTURE_GRAPH_ID, kind: 'architecture', nodes: [], edges: [] };
  const claims: Claim[] = [];
  const nodeId = (id: string): string => `c:${id}`;

  for (const item of items) {
    if (item.kind === 'component') {
      claims.push(item.claim);
      graph.nodes.push({ id: nodeId(item.id), label: item.label, claimId: item.claim.id });
    }
  }
  for (const item of items) {
    if (item.kind === 'relation') {
      claims.push(item.claim);
      graph.edges.push({
        id: `r:${item.id}`,
        from: nodeId(item.from),
        to: nodeId(item.to),
        ...(item.label !== undefined ? { label: item.label } : {}),
        claimId: item.claim.id,
      });
    }
  }

  // Everything here was accepted already; pruning is the same last check every graph gets.
  const pruned = pruneGraph(graph, new Set(claims.map((claim) => claim.id))).graph;
  const shown = new Set([
    ...pruned.nodes.map((node) => node.claimId),
    ...pruned.edges.map((edge) => edge.claimId),
  ]);

  return {
    claims: claims.filter((claim) => shown.has(claim.id)),
    graph: pruned,
    components: pruned.nodes.length,
    relations: pruned.edges.length,
    rejected: submissions?.rejectedClaims() ?? [],
    stats: submissions?.stats() ?? { submitted: 0, accepted: 0, rejected: 0, corrected: 0 },
  };
}
