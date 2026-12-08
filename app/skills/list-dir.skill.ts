import type { SkillDefinition } from '@fsiaonma/elpis';
import { listDirectory } from '../inference/reading';
import { sessionOf, SkillRunContext } from '../inference/session';
import { RAW_RESULT } from './result-options';

const listDir: SkillDefinition = {
  name: 'list-dir',
  description:
    'List what is directly inside a directory of the repository: sub-directories (with how many files and lines they hold) and files (with their line count). Use it to find your way before reading files.',
  inputSchema: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Directory, relative to the repository root, e.g. "src/server". Leave out for the top level.',
      },
    },
  },
  result: RAW_RESULT,
  async execute(input: unknown, ctx: SkillRunContext) {
    const session = sessionOf(ctx);
    return listDirectory(session.index, (input as { path?: unknown } | null)?.path, session.reading);
  },
};

export default listDir;
