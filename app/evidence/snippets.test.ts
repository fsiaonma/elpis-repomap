import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSnippets } from './snippets';
import type { Claim, Evidence } from './types';

const FILES: Record<string, string[]> = {
  'a.ts': Array.from({ length: 30 }, (_, index) => `line ${index + 1}`),
  'b.ts': ['first', 'x'.repeat(50), 'third'],
};

/** Paths handed to `readLines`. */
let reads: string[] = [];
const source = {
  readLines: async (file: string) => {
    reads.push(file);
    const lines = FILES[file];
    if (!lines) {
      throw new Error(`unexpected read: ${file}`);
    }
    return lines;
  },
};

function claim(id: string, ...evidence: Evidence[]): Claim {
  return { id, text: id, source: 'static', evidence };
}

test('a snippet holds the cited lines with context, clipped to the file', async () => {
  const snippets = await buildSnippets(
    [
      claim('c1', { file: 'a.ts', startLine: 10, endLine: 11 }),
      claim('c2', { file: 'a.ts', startLine: 1, endLine: 1 }),
      claim('c3', { file: 'a.ts', startLine: 30, endLine: 30 }),
    ],
    source,
  );
  assert.deepEqual(
    snippets.map((snippet) => [snippet.file, snippet.startLine, snippet.endLine, snippet.lines[0], snippet.lines.length]),
    [
      ['a.ts', 1, 3, 'line 1', 3],
      ['a.ts', 8, 13, 'line 8', 6],
      ['a.ts', 28, 30, 'line 28', 3],
    ],
  );
});

test('ranges that overlap or touch are merged, so no line is stored twice', async () => {
  const snippets = await buildSnippets(
    [
      claim('c1', { file: 'a.ts', startLine: 5, endLine: 5 }, { file: 'a.ts', startLine: 6, endLine: 9 }),
      claim('c2', { file: 'a.ts', startLine: 5, endLine: 5 }),
      // Context ends at 11 and the next starts at 12: adjacent, one snippet.
      claim('c3', { file: 'a.ts', startLine: 14, endLine: 14 }),
      // Context starts at 18, one line after the previous ends: a gap, a new snippet.
      claim('c4', { file: 'a.ts', startLine: 20, endLine: 20 }),
    ],
    source,
  );
  assert.deepEqual(
    snippets.map((snippet) => [snippet.startLine, snippet.endLine]),
    [
      [3, 16],
      [18, 22],
    ],
  );
  const stored = snippets.flatMap((snippet) => snippet.lines);
  assert.equal(new Set(stored).size, stored.length);
});

test('snippets are sorted by file, then by line, whatever the order of the claims', async () => {
  const snippets = await buildSnippets(
    [
      claim('c1', { file: 'b.ts', startLine: 1, endLine: 1 }),
      claim('c2', { file: 'a.ts', startLine: 20, endLine: 20 }),
      claim('c3', { file: 'a.ts', startLine: 2, endLine: 2 }),
    ],
    source,
    { contextLines: 0 },
  );
  assert.deepEqual(
    snippets.map((snippet) => [snippet.file, snippet.startLine]),
    [
      ['a.ts', 2],
      ['a.ts', 20],
      ['b.ts', 1],
    ],
  );
});

test('a very long line is cut', async () => {
  const [snippet] = await buildSnippets([claim('c1', { file: 'b.ts', startLine: 2, endLine: 2 })], source, {
    contextLines: 1,
    maxLineLength: 10,
  });
  assert.deepEqual(snippet?.lines, ['first', `${'x'.repeat(10)}…`, 'third']);
});

test('evidence that cites a file as a whole has no snippet, and the file is not read', async () => {
  reads = [];
  const snippets = await buildSnippets([claim('c1', { file: 'logo.png' }), claim('c2')], source);
  assert.deepEqual(snippets, []);
  assert.deepEqual(reads, []);
});
