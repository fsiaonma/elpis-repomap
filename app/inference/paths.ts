import { isSensitivePath } from '../repo/sensitive';

/**
 * Paths that a model passes to a skill (sdd/part1-mvp/spec.md §7.2, §7.3).
 *
 * A path is only ever used to look something up in the snapshot's file list,
 * so one that points outside the repository could not reach the file system
 * anyway. It is still refused here, by its shape, so that the model gets a
 * clear answer and nothing depends on what the snapshot happens to contain.
 */

export type RepoPath = { ok: true; path: string } | { ok: false; error: string };

const MAX_PATH_LENGTH = 1024;

/**
 * Turn a path given by a model into the form the snapshot uses: relative to
 * the repository root, `/` separators, no leading `./`, no trailing `/`. The
 * root itself is the empty string.
 */
export function normalizeRepoPath(input: unknown): RepoPath {
  if (input === undefined || input === null) {
    return { ok: true, path: '' };
  }
  if (typeof input !== 'string') {
    return { ok: false, error: 'path must be a string, relative to the repository root.' };
  }
  const raw = input.trim();
  if (raw.length > MAX_PATH_LENGTH || raw.includes('\0')) {
    return { ok: false, error: 'path is not valid.' };
  }
  if (raw.includes('\\')) {
    return { ok: false, error: 'Use "/" as the separator, and a path relative to the repository root.' };
  }
  if (raw.startsWith('/') || raw.startsWith('~') || /^[A-Za-z]:/.test(raw)) {
    return {
      ok: false,
      error: 'Only paths inside the repository can be read. Give the path relative to the repository root.',
    };
  }

  const segments: string[] = [];
  for (const segment of raw.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      return {
        ok: false,
        error: 'Only paths inside the repository can be read; ".." is not allowed.',
      };
    }
    segments.push(segment);
  }
  const path = segments.join('/');

  if (path !== '' && isSensitivePath(path)) {
    return { ok: false, error: `"${path}" is a secrets file. It is never read.` };
  }
  return { ok: true, path };
}
