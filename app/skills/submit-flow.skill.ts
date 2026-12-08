import type { SkillDefinition } from '@fsiaonma/elpis';
import { sessionOf, SkillRunContext } from '../inference/session';
import { EVIDENCE_SCHEMA } from './evidence-schema';
import { RAW_RESULT } from './result-options';

/**
 * How the flow tracer's conclusions enter a report: the same check as
 * `submit-claims`, with the fields of flows and steps. A separate skill, so
 * that each agent is only shown the kinds of claim it may submit.
 */
const submitFlow: SkillDefinition = {
  name: 'submit-flow',
  description:
    'Submit flows and their steps, with the code that shows them. Each claim is checked by a program: the file must exist, the lines must be in range, and the quote must appear in the cited lines. The result lists which claims were accepted and, for each rejected one, what is wrong; a rejected claim can be corrected and submitted again under the same id. Only accepted claims appear in the report, and a flow is only shown when its step 1 and at least one more step were accepted. Submit a flow before, or together with, its steps.',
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
              description: '"flow": one thing the system does, followed from its entry point. "step": one step of a flow.',
            },
            id: { type: 'string', description: 'A short unique name, e.g. "list-users" or "list-users-query-store". Letters, digits and "-".' },
            label: {
              type: 'string',
              description:
                'Flow: its title, e.g. "List users". Step: a few words for its box, e.g. "Handler queries the store". At most 60 characters.',
            },
            text: {
              type: 'string',
              description: 'One or two sentences. Flow: what it achieves and where it starts. Step: what happens here.',
            },
            flow: { type: 'string', description: 'Step only: id of the flow the step belongs to.' },
            order: { type: 'integer', description: 'Step only: position in the flow. The entry point is 1; no numbers left out.' },
            evidence: EVIDENCE_SCHEMA,
          },
          required: ['kind', 'id', 'label', 'text', 'evidence'],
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

export default submitFlow;
