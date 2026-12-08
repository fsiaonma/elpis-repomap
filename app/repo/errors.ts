export type RepoErrorCode =
  | 'INVALID_INPUT'
  | 'LOCAL_PATH_NOT_ALLOWED'
  | 'GIT_NOT_FOUND'
  | 'GIT_TIMEOUT'
  | 'CLONE_FAILED'
  | 'TOO_MANY_FILES'
  | 'TOO_LARGE';

/**
 * A failure the user can act on: bad input, a repository that cannot be fetched,
 * or one that exceeds the configured limits. `message` is shown to the user as is.
 */
export class RepoError extends Error {
  readonly code: RepoErrorCode;

  constructor(code: RepoErrorCode, message: string) {
    super(message);
    this.name = 'RepoError';
    this.code = code;
  }
}
