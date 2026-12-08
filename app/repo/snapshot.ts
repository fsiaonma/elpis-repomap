import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RepoError } from './errors';
import { GitCommandError, gitText, runGit } from './git';
import { isSensitivePath } from './sensitive';
import type { RepoSource } from './source';

export const SNAPSHOT_SCHEMA_VERSION = 1;

/** Name of the manifest file inside a snapshot directory. */
export const SNAPSHOT_MANIFEST = 'snapshot.json';
/** Name of the directory inside a snapshot that holds the copied files. */
export const SNAPSHOT_FILES_DIR = 'files';

export interface SnapshotLimits {
  /** Maximum number of files after ignore rules and the sensitive-file filter. */
  maxFiles: number;
  /** Files larger than this are listed but not copied. */
  maxFileBytes: number;
  /** Maximum total size of the copied text files. */
  maxTotalBytes: number;
}

export interface SnapshotOptions {
  /** Directory to create the snapshot in. Must not exist yet. */
  destDir: string;
  limits: SnapshotLimits;
  cloneTimeoutMs: number;
  /** GitHub token for private repositories. Passed to git through the environment only. */
  githubToken?: string;
  /** Aborting it stops a clone that is under way. */
  signal?: AbortSignal;
}

export type SnapshotFileKind = 'text' | 'binary' | 'oversized';

export interface SnapshotFile {
  /** Path relative to the repository root, with `/` separators. */
  path: string;
  size: number;
  /** Only `text` files are copied into the snapshot. */
  kind: SnapshotFileKind;
  /** Present for `text` files. */
  lines?: number;
  /** Present for `text` files. */
  sha256?: string;
}

export interface SnapshotManifest {
  schemaVersion: number;
  createdAt: string;
  source:
    | { kind: 'github'; url: string; owner: string; repo: string }
    | { kind: 'local'; path: string };
  repoName: string;
  /** Full commit SHA, or null when the directory is not a git repository or has no commits. */
  commit: string | null;
  branch: string | null;
  /**
   * True when a local working tree differs from `commit`, null when that could
   * not be checked. Always false for GitHub sources.
   */
  dirty: boolean | null;
  /** Hash of the file list and contents. Equal digests mean equal snapshots. */
  contentDigest: string;
  /** Sorted by path. Sensitive files are never listed. */
  files: SnapshotFile[];
  skipped: {
    sensitive: number;
    symlinks: number;
    /** Entries that are neither regular files nor symlinks, or that vanished while listing. */
    other: number;
  };
  totals: {
    files: number;
    textFiles: number;
    textBytes: number;
    lines: number;
  };
}

/**
 * Directories that hold installed dependencies or caches, not the project's
 * own code. Excluded at any depth, whether or not git tracks them: some
 * repositories commit `node_modules`, and it would crowd out everything else.
 */
const EXCLUDED_DIRECTORIES = new Set(['node_modules', '.venv', 'venv', '__pycache__']);

const COPY_CONCURRENCY = 16;
const BINARY_SNIFF_BYTES = 8000;

async function isGitWorkTree(dir: string): Promise<boolean> {
  try {
    return (await gitText(['-C', dir, 'rev-parse', '--is-inside-work-tree'])) === 'true';
  } catch (error) {
    if (error instanceof GitCommandError) {
      return false;
    }
    throw error;
  }
}

async function gitTextOrNull(args: string[]): Promise<string | null> {
  try {
    const text = await gitText(args);
    return text === '' ? null : text;
  } catch (error) {
    if (error instanceof GitCommandError) {
      return null;
    }
    throw error;
  }
}

/**
 * Whether a local working tree differs from its HEAD commit, or null when
 * that cannot be checked safely.
 *
 * `git status` runs the clean filters named in the repository's own config.
 * A directory copied from somewhere else can carry a `.git/config` whose
 * filter is an arbitrary program, so when the repository defines one the
 * check is skipped instead of letting it run on this machine. Filters from
 * the user's global config (git-lfs, for instance) are the user's own choice.
 */
async function workingTreeDirty(workDir: string): Promise<boolean | null> {
  let filters: string;
  try {
    filters = await gitText([
      '-C',
      workDir,
      'config',
      '--show-scope',
      '--get-regexp',
      '^filter\\..*\\.(clean|process)$',
    ]);
  } catch (error) {
    if (!(error instanceof GitCommandError)) {
      throw error;
    }
    // Exit code 1 means "no match". Anything else (an old git without
    // --show-scope, a broken config) leaves the answer unknown.
    if (error.exitCode !== 1) {
      return null;
    }
    filters = '';
  }

  const definedByRepository = filters
    .split('\n')
    .some((line) => /^(local|worktree)\s/.test(line));
  if (definedByRepository) {
    return null;
  }

  const status = await gitText([
    '-C',
    workDir,
    'status',
    '--porcelain',
    '--ignore-submodules=all',
  ]);
  return status !== '';
}

/** Keeps git from walking into large untracked dependency directories. */
function excludeArgs(): string[] {
  return [...EXCLUDED_DIRECTORIES].flatMap((name) => ['-x', `${name}/`]);
}

function isExcluded(segments: string[]): boolean {
  return segments.slice(0, -1).some((segment) => EXCLUDED_DIRECTORIES.has(segment));
}

function splitNul(output: Buffer): string[] {
  return output
    .toString('utf-8')
    .split('\0')
    .filter((entry) => entry !== '');
}

/**
 * List candidate files, honouring `.gitignore`.
 *
 * Inside a git work tree this is tracked files plus untracked files that are
 * not ignored. For a plain directory the same listing is produced by pointing
 * git at a throwaway empty repository, so `.gitignore` files still apply.
 */
async function listFiles(workDir: string, insideGit: boolean): Promise<string[]> {
  if (insideGit) {
    const output = await runGit(
      ['-C', workDir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', ...excludeArgs()],
    );
    return splitNul(output);
  }

  const gitDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-gitdir-'));
  try {
    await runGit(['init', '--bare', '-q', gitDir]);
    const output = await runGit(
      [
        `--git-dir=${gitDir}`,
        `--work-tree=${workDir}`,
        'ls-files',
        '-z',
        '--others',
        '--exclude-standard',
        ...excludeArgs(),
      ],
      { cwd: workDir },
    );
    return splitNul(output);
  } finally {
    await fs.rm(gitDir, { recursive: true, force: true });
  }
}

function isBinary(content: Buffer): boolean {
  // Same heuristic git uses: a NUL byte near the start.
  return content.subarray(0, BINARY_SNIFF_BYTES).includes(0);
}

function countLines(content: Buffer): number {
  if (content.length === 0) {
    return 0;
  }
  let lines = 0;
  for (const byte of content) {
    if (byte === 0x0a) {
      lines += 1;
    }
  }
  return content[content.length - 1] === 0x0a ? lines : lines + 1;
}

/** Run `fn` over `items` with bounded concurrency, keeping results in input order. */
async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;

  const worker = async (): Promise<void> => {
    while (!failed && next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await fn(items[index]!);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function tokenEnv(token: string | undefined): Record<string, string> {
  if (!token) {
    return {};
  }
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

async function cloneGithub(
  source: Extract<RepoSource, { kind: 'github' }>,
  cloneDir: string,
  options: SnapshotOptions,
): Promise<void> {
  try {
    await runGit(
      ['clone', '--depth', '1', '--single-branch', '--no-tags', '-q', '--', source.cloneUrl, cloneDir],
      {
        timeoutMs: options.cloneTimeoutMs,
        env: tokenEnv(options.githubToken),
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    if (error instanceof GitCommandError) {
      const lines = error.stderr.trim().split('\n');
      let reason = lines[lines.length - 1] ?? 'unknown error';
      if (options.githubToken) {
        reason = reason.split(options.githubToken).join('***');
      }
      // An invalid token makes GitHub refuse public repositories too.
      const hint = options.githubToken
        ? 'Check that the repository exists and that repomap.github.token is valid and can read it.'
        : 'Check that the repository exists and is public, or set repomap.github.token for private repositories.';
      throw new RepoError('CLONE_FAILED', `Could not clone ${source.url}: ${reason}. ${hint}`);
    }
    if (error instanceof RepoError && error.code === 'GIT_TIMEOUT') {
      throw new RepoError(
        'CLONE_FAILED',
        `Cloning ${source.url} did not finish within ${Math.round(options.cloneTimeoutMs / 1000)} seconds (repomap.cloneTimeoutMs).`,
      );
    }
    throw error;
  }
}

function contentDigest(files: SnapshotFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file.kind}\0${file.path}\0${file.sha256 ?? file.size}\n`);
  }
  return hash.digest('hex');
}

/**
 * Create a read-only snapshot of a repository.
 *
 * The snapshot directory contains `snapshot.json` (the manifest) and `files/`
 * (a copy of every text file that passed the filters). Sensitive files,
 * symlinks, binaries and oversized files are not copied, so nothing that reads
 * the snapshot can reach them.
 *
 * On any failure the snapshot directory is removed.
 */
export async function createSnapshot(
  source: RepoSource,
  options: SnapshotOptions,
): Promise<SnapshotManifest> {
  const { destDir, limits } = options;
  await fs.mkdir(path.dirname(destDir), { recursive: true });
  await fs.mkdir(destDir);

  try {
    let workDir: string;
    if (source.kind === 'github') {
      workDir = path.join(destDir, '.clone');
      await cloneGithub(source, workDir, options);
    } else {
      workDir = source.path;
    }

    const insideGit = await isGitWorkTree(workDir);
    const commit = insideGit ? await gitTextOrNull(['-C', workDir, 'rev-parse', 'HEAD']) : null;
    const branch =
      insideGit && commit
        ? await gitTextOrNull(['-C', workDir, 'rev-parse', '--abbrev-ref', 'HEAD'])
        : null;
    const dirty = source.kind === 'local' && insideGit ? await workingTreeDirty(workDir) : false;

    const listed = [...new Set(await listFiles(workDir, insideGit))].sort();

    const skipped = { sensitive: 0, symlinks: 0, other: 0 };
    const candidates: { relPath: string; size: number }[] = [];

    for (const relPath of listed) {
      const segments = relPath.split('/');
      if (path.isAbsolute(relPath) || segments.includes('..')) {
        skipped.other += 1;
        continue;
      }
      if (isExcluded(segments)) {
        continue;
      }
      if (isSensitivePath(relPath)) {
        skipped.sensitive += 1;
        continue;
      }

      let stat;
      try {
        stat = await fs.lstat(path.join(workDir, ...segments));
      } catch {
        // Tracked but deleted from the working tree.
        skipped.other += 1;
        continue;
      }
      if (stat.isSymbolicLink()) {
        skipped.symlinks += 1;
        continue;
      }
      if (!stat.isFile()) {
        // Submodule placeholders, nested repositories, sockets.
        skipped.other += 1;
        continue;
      }
      candidates.push({ relPath, size: stat.size });
    }

    if (candidates.length > limits.maxFiles) {
      throw new RepoError(
        'TOO_MANY_FILES',
        `This repository has ${candidates.length} files after applying ignore rules; the limit is ${limits.maxFiles} (repomap.limits.maxFiles).`,
      );
    }

    const filesDir = path.join(destDir, SNAPSHOT_FILES_DIR);
    await fs.mkdir(filesDir);
    let textBytes = 0;

    const files = await mapPool(candidates, COPY_CONCURRENCY, async ({ relPath, size }) => {
      if (size > limits.maxFileBytes) {
        return { path: relPath, size, kind: 'oversized' } satisfies SnapshotFile;
      }

      const segments = relPath.split('/');
      const content = await fs.readFile(path.join(workDir, ...segments));
      if (isBinary(content)) {
        return { path: relPath, size: content.length, kind: 'binary' } satisfies SnapshotFile;
      }

      textBytes += content.length;
      if (textBytes > limits.maxTotalBytes) {
        throw new RepoError(
          'TOO_LARGE',
          `The text files in this repository exceed ${limits.maxTotalBytes} bytes in total (repomap.limits.maxTotalBytes).`,
        );
      }

      const target = path.join(filesDir, ...segments);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content);

      return {
        path: relPath,
        size: content.length,
        kind: 'text',
        lines: countLines(content),
        sha256: createHash('sha256').update(content).digest('hex'),
      } satisfies SnapshotFile;
    });

    if (source.kind === 'github') {
      await fs.rm(workDir, { recursive: true, force: true });
    }

    const textFiles = files.filter((file) => file.kind === 'text');
    const manifest: SnapshotManifest = {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      source:
        source.kind === 'github'
          ? { kind: 'github', url: source.url, owner: source.owner, repo: source.repo }
          : { kind: 'local', path: source.path },
      repoName:
        source.kind === 'github' ? `${source.owner}/${source.repo}` : path.basename(source.path),
      commit,
      branch: branch === 'HEAD' ? null : branch,
      dirty,
      contentDigest: contentDigest(files),
      files,
      skipped,
      totals: {
        files: files.length,
        textFiles: textFiles.length,
        textBytes,
        lines: textFiles.reduce((sum, file) => sum + (file.lines ?? 0), 0),
      },
    };

    await fs.writeFile(path.join(destDir, SNAPSHOT_MANIFEST), JSON.stringify(manifest));
    return manifest;
  } catch (error) {
    await fs.rm(destDir, { recursive: true, force: true });
    throw error;
  }
}
