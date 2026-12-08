import type { ReportRepo } from './types';

/**
 * Permanent GitHub URL for a file (and optional line range) at the commit the
 * report is bound to. Null when the report is not from GitHub or has no commit.
 *
 * Same rules as the report page helper `app/pages/dashboard/report/source-link.js`.
 */
export function githubBlobUrl(
  repo: Pick<ReportRepo, 'source' | 'url' | 'commit'>,
  file: string,
  startLine?: number,
  endLine?: number,
): string | null {
  if (repo.source !== 'github' || !repo.commit || !repo.url || !file) {
    return null;
  }
  const base = `${repo.url}/blob/${repo.commit}/${file.split('\\').join('/')}`;
  if (startLine === undefined) {
    return base;
  }
  if (endLine === undefined || endLine === startLine) {
    return `${base}#L${startLine}`;
  }
  return `${base}#L${startLine}-L${endLine}`;
}
