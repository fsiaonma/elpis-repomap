import type { SkillDefinition } from '@fsiaonma/elpis';
import { sessionOf, SkillRunContext } from '../inference/session';
import { RAW_RESULT } from './result-options';

/**
 * How translations of what a model wrote enter a report. Like the other
 * submit skills, the input schema is the structure of the output, and a
 * program checks every item before it is kept.
 */
const submitTranslations: SkillDefinition = {
  name: 'submit-translations',
  description:
    'Submit translated items. Each one is checked by a program: the id must be one you were given, the text must be in the language asked for, and every piece of code in backticks must still be there, unchanged. The result lists which items were accepted, what is wrong with each rejected one, and how many are still missing; a rejected item can be corrected and submitted again.',
  inputSchema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The id of the item, exactly as given.' },
            label: { type: 'string', description: 'The translated label. Required when the item has a label.' },
            text: { type: 'string', description: 'The translated text.' },
          },
          required: ['id', 'text'],
        },
      },
    },
    required: ['items'],
  },
  result: RAW_RESULT,
  async execute(input: unknown, ctx: SkillRunContext) {
    const job = sessionOf(ctx).translation;
    if (!job || ctx.agentName !== 'translator') {
      return { error: 'There is nothing to translate in this run.' };
    }
    return job.submit(input);
  },
};

export default submitTranslations;
