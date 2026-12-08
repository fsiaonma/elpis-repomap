/**
 * Build a permanent link to a line of code on GitHub for the commit the
 * report is bound to. Returns null for local repositories and for reports
 * that have no commit.
 *
 * Keep in sync with `app/evidence/github-link.ts` (covered by unit tests).
 */
export function sourceUrl(repo, file, startLine, endLine) {
  if (!repo || repo.source !== 'github' || !repo.commit || !repo.url || !file) {
    return null;
  }
  const base = `${repo.url}/blob/${repo.commit}/${file.split('\\').join('/')}`;
  if (startLine === undefined || startLine === null) {
    return base;
  }
  if (endLine === undefined || endLine === null || endLine === startLine) {
    return `${base}#L${startLine}`;
  }
  return `${base}#L${startLine}-L${endLine}`;
}
