/**
 * Maps a character position to its line number, counted from 1.
 *
 * Only `\n` ends a line, which is how the snapshot counts lines. (The
 * TypeScript parser also breaks lines at `\r` and U+2028, so its own line
 * numbers cannot be used for evidence.)
 */
export function lineIndex(text: string): (position: number) => number {
  const starts = [0];
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) {
    starts.push(index + 1);
  }
  return (position) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= position) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low + 1;
  };
}
