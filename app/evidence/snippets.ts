import type { Claim, Snippet } from './types';

/**
 * Copies the cited code into the report, so that the report can be read on
 * its own (a static export, a gallery page) without the repository.
 */

export interface SnippetOptions {
  /** Lines shown before and after the cited ones. */
  contextLines: number;
  /** Longer lines are cut: one minified line must not bloat the report. */
  maxLineLength: number;
}

export const DEFAULT_SNIPPET_OPTIONS: SnippetOptions = { contextLines: 2, maxLineLength: 400 };

export interface LineSource {
  readLines(relativePath: string): Promise<string[]>;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * One snippet per stretch of cited lines. Ranges of the same file that touch
 * or overlap are merged, so no line is stored twice. Evidence without line
 * numbers ("this file exists") has no snippet.
 *
 * Sorted by file, then by line. Only validated claims may be passed in.
 */
export async function buildSnippets(
  claims: readonly Claim[],
  source: LineSource,
  options: Partial<SnippetOptions> = {},
): Promise<Snippet[]> {
  const { contextLines, maxLineLength } = { ...DEFAULT_SNIPPET_OPTIONS, ...options };

  const ranges = new Map<string, [number, number][]>();
  for (const claim of claims) {
    for (const evidence of claim.evidence) {
      if (evidence.startLine === undefined || evidence.endLine === undefined) {
        continue;
      }
      const list = ranges.get(evidence.file) ?? [];
      list.push([evidence.startLine, evidence.endLine]);
      ranges.set(evidence.file, list);
    }
  }

  const snippets: Snippet[] = [];
  for (const file of [...ranges.keys()].sort(compareStrings)) {
    const lines = await source.readLines(file);
    const wanted = ranges
      .get(file)!
      .map(([start, end]): [number, number] => [
        Math.max(1, start - contextLines),
        Math.min(lines.length, end + contextLines),
      ])
      .filter(([start, end]) => start <= end)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    const merged: [number, number][] = [];
    for (const range of wanted) {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1] + 1) {
        last[1] = Math.max(last[1], range[1]);
      } else {
        merged.push([range[0], range[1]]);
      }
    }

    for (const [startLine, endLine] of merged) {
      snippets.push({
        file,
        startLine,
        endLine,
        lines: lines
          .slice(startLine - 1, endLine)
          .map((line) => (line.length > maxLineLength ? `${line.slice(0, maxLineLength)}…` : line)),
      });
    }
  }
  return snippets;
}
