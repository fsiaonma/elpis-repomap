import type { SkillDefinition } from '@fsiaonma/elpis';
import { readFileLines } from '../inference/reading';
import { sessionOf, SkillRunContext } from '../inference/session';
import { RAW_RESULT } from './result-options';

const readFile: SkillDefinition = {
  name: 'read-file',
  description:
    'Read lines of a text file of the repository. Each returned line starts with its line number and a bar ("12| const a = 1"); the number and the bar are not part of the file. Use these line numbers when you cite code. A call returns a limited number of lines: ask for the range you need.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'File, relative to the repository root, e.g. "src/server/index.ts".' },
      startLine: { type: 'integer', description: 'First line to read, counted from 1. Defaults to 1.' },
      endLine: { type: 'integer', description: 'Last line to read, inclusive. Defaults to the end of the file.' },
    },
    required: ['path'],
  },
  result: RAW_RESULT,
  async execute(input: unknown, ctx: SkillRunContext) {
    const session = sessionOf(ctx);
    return readFileLines(session.snapshot, (input ?? {}) as Record<string, unknown>, session.reading);
  },
};

export default readFile;
