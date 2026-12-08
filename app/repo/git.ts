import { spawn } from 'child_process';
import { RepoError } from './errors';

export interface GitOptions {
  cwd?: string;
  timeoutMs?: number;
  /** Aborting it kills git; the call then rejects with the reason of the abort. */
  signal?: AbortSignal;
  /** Extra environment variables. Put credentials here, never in `args`. */
  env?: Record<string, string>;
}

/** A git command exited with a non-zero status. */
export class GitCommandError extends Error {
  readonly exitCode: number | null;
  readonly stderr: string;

  constructor(exitCode: number | null, stderr: string) {
    super(`git exited with code ${exitCode}: ${stderr.trim()}`);
    this.name = 'GitCommandError';
    this.exitCode = exitCode;
    this.stderr = stderr;
  }
}

/**
 * Run git without a shell and return its stdout.
 *
 * Hardening applied to every call:
 * - `core.fsmonitor=false`: a repository's own config must not make git run a program.
 * - `GIT_TERMINAL_PROMPT=0`: fail instead of waiting for a password nobody can type.
 * - `GIT_LFS_SKIP_SMUDGE=1`: do not download LFS objects during clone.
 */
export function runGit(args: string[], options: GitOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'core.fsmonitor=false', ...args], {
      cwd: options.cwd,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_LFS_SKIP_SMUDGE: '1',
        LC_ALL: 'C',
        ...options.env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdout: Buffer[] = [];
    let stderr = '';
    let timedOut = false;
    const signal = options.signal;
    const onAbort = (): void => {
      child.kill('SIGKILL');
    };
    if (signal?.aborted) {
      onAbort();
    } else {
      signal?.addEventListener('abort', onAbort, { once: true });
    }

    const timer =
      options.timeoutMs !== undefined
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
          }, options.timeoutMs)
        : undefined;

    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (error.code === 'ENOENT') {
        reject(new RepoError('GIT_NOT_FOUND', 'git is required but was not found on PATH.'));
        return;
      }
      reject(error);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error('git was stopped.'));
        return;
      }
      if (timedOut) {
        reject(
          new RepoError(
            'GIT_TIMEOUT',
            `git did not finish within ${Math.round((options.timeoutMs ?? 0) / 1000)} seconds.`,
          ),
        );
        return;
      }
      if (code !== 0) {
        reject(new GitCommandError(code, stderr));
        return;
      }
      resolve(Buffer.concat(stdout));
    });
  });
}

/** Run git and return trimmed text output. */
export async function gitText(args: string[], options: GitOptions = {}): Promise<string> {
  return (await runGit(args, options)).toString('utf-8').trim();
}
