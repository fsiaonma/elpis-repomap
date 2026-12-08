import type { SkillDefinition } from '@fsiaonma/elpis';
import { searchCode } from '../inference/reading';
import { sessionOf, SkillRunContext } from '../inference/session';
import { RAW_RESULT } from './result-options';

const search: SkillDefinition = {
  name: 'search-code',
  description:
    'Find the lines of the repository that contain a piece of text, e.g. a function name, a route path or a package name. The text is matched literally (it is not a pattern); upper and lower case are treated the same. Returns file, line number and the line.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'The text to look for, e.g. "createServer(" or "app.listen".' },
      path: {
        type: 'string',
        description: 'Optional. A directory or file to search in, relative to the repository root.',
      },
    },
    required: ['query'],
  },
  result: RAW_RESULT,
  async execute(input: unknown, ctx: SkillRunContext) {
    const session = sessionOf(ctx);
    return searchCode(session.snapshot, (input ?? {}) as Record<string, unknown>, session.reading, ctx.signal);
  },
};

export default search;
