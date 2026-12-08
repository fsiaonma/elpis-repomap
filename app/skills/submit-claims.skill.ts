import type { SkillDefinition } from '@fsiaonma/elpis';
import { sessionOf, SkillRunContext } from '../inference/session';
import { EVIDENCE_SCHEMA } from './evidence-schema';
import { RAW_RESULT } from './result-options';

/**
 * The only way a model's conclusions enter a report. The input schema is the
 * structure of the output: nothing is parsed out of free text. Every claim is
 * checked by code against the repository before it is accepted.
 */
const submitClaims: SkillDefinition = {
  name: 'submit-claims',
  description:
    'Submit what you concluded, with the code that shows it. Each claim is checked by a program: the file must exist, the lines must be in range, and the quote must appear in the cited lines. The result lists which claims were accepted and, for each rejected one, what is wrong; a rejected claim can be corrected and submitted again under the same id. Only accepted claims appear in the report. Submit components before the relations that connect them.',
  inputSchema: {
    type: 'object',
    properties: {
      claims: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            kind: {
              type: 'string',
              description: '"component": a part of the system. "relation": one component uses, calls or depends on another.',
            },
            id: { type: 'string', description: 'A short unique name, e.g. "http-server" or "server-uses-db". Letters, digits and "-".' },
            label: {
              type: 'string',
              description: 'Component: its name in the diagram, e.g. "HTTP server". Relation: a few words on the arrow, e.g. "queries".',
            },
            text: { type: 'string', description: 'One or two sentences: what the component does, or what the relation consists of.' },
            from: { type: 'string', description: 'Relation only: id of the component the arrow starts at.' },
            to: { type: 'string', description: 'Relation only: id of the component the arrow points to.' },
            evidence: EVIDENCE_SCHEMA,
          },
          required: ['kind', 'id', 'text', 'evidence'],
        },
      },
    },
    required: ['claims'],
  },
  result: RAW_RESULT,
  async execute(input: unknown, ctx: SkillRunContext) {
    const submissions = sessionOf(ctx).submissionsOf(ctx.agentName);
    if (!submissions) {
      return { error: 'This agent does not submit claims.' };
    }
    return submissions.submit(input, ctx.runId);
  },
};

export default submitClaims;
