import { isSensitivePath } from '../repo/sensitive';
import type { SnapshotFile } from '../repo/snapshot';
import type { SnapshotReader } from '../repo/snapshot-reader';
import { normalizeRepoPath } from './paths';

/**
 * What the reading skills do: list a directory, read lines of a file, search
 * the code. Plain functions over a snapshot, so they can be tested without a
 * model.
 *
 * A refusal is returned as `{ error }` rather than thrown: elpis shortens
 * error messages before the model sees them, and the model needs the whole
 * sentence to correct itself.
 */

export interface ReadingLimits {
  /** Most entries `list-dir` returns for one directory. */
  maxEntries: number;
  /** Most lines `read-file` returns in one call. */
  maxLines: number;
  /** Longer lines are cut, in `read-file` and in search results. */
  maxLineLength: number;
  /** Most matches `search-code` returns. */
  maxMatches: number;
}

export const DEFAULT_READING_LIMITS: ReadingLimits = {
  maxEntries: 200,
  maxLines: 200,
  maxLineLength: 400,
  maxMatches: 40,
};

export interface Refusal {
  error: string;
}

export function isRefusal(value: unknown): value is Refusal {
  return typeof value === 'object' && value !== null && typeof (value as Refusal).error === 'string';
}

interface DirectoryNode {
  directories: Set<string>;
  files: SnapshotFile[];
  /** Files below, at any depth. */
  fileCount: number;
  /** Lines of the text files below. */
  lines: number;
}

/** The snapshot's file list arranged by directory. Built once per analysis. */
export interface DirectoryIndex {
  get(path: string): DirectoryNode | undefined;
}

export function buildDirectoryIndex(snapshot: SnapshotReader): DirectoryIndex {
  const nodes = new Map<string, DirectoryNode>();
  const nodeFor = (path: string): DirectoryNode => {
    let node = nodes.get(path);
    if (!node) {
      node = { directories: new Set(), files: [], fileCount: 0, lines: 0 };
      nodes.set(path, node);
    }
    return node;
  };
  nodeFor('');

  for (const file of snapshot.manifest.files) {
    // Never in a snapshot; checked again so that this does not rest on how the snapshot was made.
    if (isSensitivePath(file.path)) {
      continue;
    }
    const segments = file.path.split('/');
    let parent = '';
    for (let depth = 0; depth < segments.length - 1; depth += 1) {
      const node = nodeFor(parent);
      node.fileCount += 1;
      node.lines += file.lines ?? 0;
      const child = parent === '' ? segments[depth]! : `${parent}/${segments[depth]!}`;
      node.directories.add(child);
      parent = child;
    }
    const node = nodeFor(parent);
    node.fileCount += 1;
    node.lines += file.lines ?? 0;
    node.files.push(file);
  }
  return { get: (path) => nodes.get(path) };
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export interface DirectoryListing {
  path: string;
  entries: Array<
    | { name: string; type: 'directory'; files: number; lines: number }
    | { name: string; type: 'file'; lines?: number; note?: string }
  >;
  /** Set when the directory has more entries than were returned. */
  omitted?: number;
}

/** Directories first, then files, each sorted by name. */
export function listDirectory(
  index: DirectoryIndex,
  input: unknown,
  limits: ReadingLimits = DEFAULT_READING_LIMITS,
): DirectoryListing | Refusal {
  const target = normalizeRepoPath(input);
  if (!target.ok) {
    return { error: target.error };
  }
  const node = index.get(target.path);
  if (!node) {
    return {
      error: `"${target.path}" is not a directory of this repository. List "" to see the top level.`,
    };
  }

  const entries: DirectoryListing['entries'] = [];
  for (const directory of [...node.directories].sort()) {
    const child = index.get(directory)!;
    entries.push({ name: baseName(directory), type: 'directory', files: child.fileCount, lines: child.lines });
  }
  for (const file of [...node.files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    if (file.kind === 'text') {
      entries.push({ name: baseName(file.path), type: 'file', lines: file.lines ?? 0 });
    } else {
      entries.push({
        name: baseName(file.path),
        type: 'file',
        note: file.kind === 'binary' ? 'binary, cannot be read' : 'too large, cannot be read',
      });
    }
  }

  const listing: DirectoryListing = { path: target.path, entries: entries.slice(0, limits.maxEntries) };
  if (entries.length > limits.maxEntries) {
    listing.omitted = entries.length - limits.maxEntries;
  }
  return listing;
}

export interface FileExcerpt {
  path: string;
  totalLines: number;
  startLine: number;
  endLine: number;
  /** Each line as `<number>| <text>`. The number and the bar are not part of the file. */
  content: string;
  note?: string;
}

function toLineNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

export async function readFileLines(
  snapshot: SnapshotReader,
  input: { path?: unknown; startLine?: unknown; endLine?: unknown },
  limits: ReadingLimits = DEFAULT_READING_LIMITS,
): Promise<FileExcerpt | Refusal> {
  const target = normalizeRepoPath(input.path);
  if (!target.ok) {
    return { error: target.error };
  }
  if (target.path === '') {
    return { error: 'path is required: the file to read, relative to the repository root.' };
  }
  const entry = snapshot.file(target.path);
  if (!entry) {
    return {
      error: snapshot.isDirectory(target.path)
        ? `"${target.path}" is a directory. Use list-dir to see what it contains.`
        : `"${target.path}" is not a file of this repository. Use list-dir or search-code to find the exact path.`,
    };
  }
  if (entry.kind !== 'text') {
    return {
      error: `"${target.path}" is ${entry.kind === 'binary' ? 'a binary file' : 'too large'} and cannot be read.`,
    };
  }

  const lines = await snapshot.readLines(target.path);
  const total = lines.length;
  if (total === 0) {
    return { path: target.path, totalLines: 0, startLine: 0, endLine: 0, content: '', note: 'The file is empty.' };
  }

  const start = toLineNumber(input.startLine) ?? 1;
  if (start < 1 || start > total) {
    return { error: `startLine ${start} is out of range; "${target.path}" has ${total} lines.` };
  }
  const wantedEnd = toLineNumber(input.endLine) ?? total;
  if (wantedEnd < start) {
    return { error: `endLine (${wantedEnd}) is smaller than startLine (${start}).` };
  }
  const end = Math.min(wantedEnd, total, start + limits.maxLines - 1);

  const content = lines
    .slice(start - 1, end)
    .map((line, offset) => {
      const text = line.length > limits.maxLineLength ? `${line.slice(0, limits.maxLineLength)} …[line cut]` : line;
      return `${start + offset}| ${text}`;
    })
    .join('\n');

  const excerpt: FileExcerpt = { path: target.path, totalLines: total, startLine: start, endLine: end, content };
  if (end < Math.min(wantedEnd, total)) {
    excerpt.note = `Only ${limits.maxLines} lines are returned per call. Continue from line ${end + 1} if you need more.`;
  }
  return excerpt;
}

export interface SearchResult {
  matches: { file: string; line: number; text: string }[];
  /** Set when there are more matches than were returned. */
  truncated?: boolean;
  filesSearched: number;
}

const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 200;

/**
 * Find lines that contain the text. Plain text, not a pattern, and
 * upper/lower case does not matter. `path` narrows the search to a directory
 * or a single file.
 */
export async function searchCode(
  snapshot: SnapshotReader,
  input: { query?: unknown; path?: unknown },
  limits: ReadingLimits = DEFAULT_READING_LIMITS,
  signal?: AbortSignal,
): Promise<SearchResult | Refusal> {
  if (typeof input.query !== 'string' || input.query.trim().length < MIN_QUERY_LENGTH) {
    return { error: `query must be text of at least ${MIN_QUERY_LENGTH} characters.` };
  }
  const query = input.query.trim();
  if (query.length > MAX_QUERY_LENGTH) {
    return { error: `query is too long; the limit is ${MAX_QUERY_LENGTH} characters.` };
  }
  const scope = normalizeRepoPath(input.path);
  if (!scope.ok) {
    return { error: scope.error };
  }
  if (scope.path !== '' && !snapshot.file(scope.path) && !snapshot.isDirectory(scope.path)) {
    return { error: `"${scope.path}" is not a file or directory of this repository.` };
  }

  const needle = query.toLowerCase();
  const result: SearchResult = { matches: [], filesSearched: 0 };
  const prefix = `${scope.path}/`;

  for (const file of snapshot.manifest.files) {
    if (signal?.aborted) {
      break;
    }
    if (file.kind !== 'text' || isSensitivePath(file.path)) {
      continue;
    }
    if (scope.path !== '' && file.path !== scope.path && !file.path.startsWith(prefix)) {
      continue;
    }
    result.filesSearched += 1;
    const lines = await snapshot.readLines(file.path);
    for (const [index, line] of lines.entries()) {
      if (!line.toLowerCase().includes(needle)) {
        continue;
      }
      if (result.matches.length >= limits.maxMatches) {
        result.truncated = true;
        return result;
      }
      const text = line.trim();
      result.matches.push({
        file: file.path,
        line: index + 1,
        text: text.length > limits.maxLineLength ? `${text.slice(0, limits.maxLineLength)} …` : text,
      });
    }
  }
  return result;
}
