import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { RepoError } from './errors';

export type RepoSource =
  | {
      kind: 'github';
      owner: string;
      repo: string;
      /** Canonical web URL, safe to store and display. */
      url: string;
      /** URL passed to `git clone`. Never contains credentials. */
      cloneUrl: string;
    }
  | {
      kind: 'local';
      /** Absolute path with symlinks resolved. */
      path: string;
    };

const GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const GITHUB_REPO = /^[A-Za-z0-9._-]+$/;

const GITHUB_HTTPS = /^https?:\/\/(?:www\.)?github\.com\/(.*)$/i;
const GITHUB_SSH = /^git@github\.com:(.*)$/i;
const ANY_URL = /^(?:[a-z][a-z0-9+.-]*:\/\/|[^/\s]+@[^/\s]+:)/i;

function githubSource(rest: string, original: string): RepoSource {
  const segments = rest
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .split('/');

  if (segments.length > 2) {
    throw new RepoError(
      'INVALID_INPUT',
      `Only repository root URLs are supported (https://github.com/owner/repo). Branch, folder and file URLs are not supported yet: ${original}`,
    );
  }

  const owner = segments[0] ?? '';
  const repo = (segments[1] ?? '').replace(/\.git$/i, '');

  if (
    !GITHUB_OWNER.test(owner) ||
    !GITHUB_REPO.test(repo) ||
    repo === '.' ||
    repo === '..'
  ) {
    throw new RepoError(
      'INVALID_INPUT',
      `Not a valid GitHub repository URL: ${original}. Expected https://github.com/owner/repo.`,
    );
  }

  const url = `https://github.com/${owner}/${repo}`;
  return { kind: 'github', owner, repo, url, cloneUrl: `${url}.git` };
}

/**
 * Turn what the user typed into a repository source.
 *
 * Accepts a github.com repository URL (https or ssh form) or an absolute local
 * directory path (`~` is expanded). Anything else is rejected with a message
 * that says what is accepted.
 */
export async function parseRepoInput(input: string): Promise<RepoSource> {
  const value = input.trim();
  if (value === '') {
    throw new RepoError('INVALID_INPUT', 'Enter a GitHub repository URL or a local directory path.');
  }

  const https = GITHUB_HTTPS.exec(value);
  if (https) {
    return githubSource(https[1] ?? '', value);
  }

  const ssh = GITHUB_SSH.exec(value);
  if (ssh) {
    return githubSource(ssh[1] ?? '', value);
  }

  if (ANY_URL.test(value)) {
    throw new RepoError(
      'INVALID_INPUT',
      `Only github.com repositories and local paths are supported: ${value}`,
    );
  }

  const expanded =
    value === '~' || value.startsWith('~/') ? path.join(os.homedir(), value.slice(1)) : value;

  if (!path.isAbsolute(expanded)) {
    throw new RepoError(
      'INVALID_INPUT',
      `Local paths must be absolute (for example /Users/me/project): ${value}`,
    );
  }

  let real: string;
  try {
    real = await fs.realpath(expanded);
    const stat = await fs.stat(real);
    if (!stat.isDirectory()) {
      throw new Error('not a directory');
    }
  } catch {
    throw new RepoError(
      'INVALID_INPUT',
      `Local path does not exist or is not a directory: ${value}`,
    );
  }

  return { kind: 'local', path: real };
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

function isInside(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
}

export interface LocalPathPolicy {
  /** The address the server listens on. */
  host: string;
  /** Directories that may be analysed. Empty means "no explicit list". */
  localRoots: string[];
}

/**
 * Decide whether a local path may be analysed (sdd/part1-mvp/spec.md §7.1).
 *
 * - When `localRoots` is set, the path must be inside one of them.
 * - Otherwise local paths are allowed only while the server listens on
 *   loopback, where every caller is already a local user.
 */
export async function assertLocalPathAllowed(
  realPath: string,
  policy: LocalPathPolicy,
): Promise<void> {
  if (policy.localRoots.length > 0) {
    for (const root of policy.localRoots) {
      let realRoot: string;
      try {
        realRoot = await fs.realpath(path.resolve(root));
      } catch {
        continue;
      }
      if (isInside(realPath, realRoot)) {
        return;
      }
    }
    throw new RepoError(
      'LOCAL_PATH_NOT_ALLOWED',
      `This path is outside the directories allowed by repomap.localRoots: ${realPath}`,
    );
  }

  if (!LOOPBACK_HOSTS.has(policy.host)) {
    throw new RepoError(
      'LOCAL_PATH_NOT_ALLOWED',
      'Local paths are disabled because the server is reachable from other machines. List the allowed directories in repomap.localRoots to enable them.',
    );
  }
}
