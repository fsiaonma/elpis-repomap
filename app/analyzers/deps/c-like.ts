/**
 * Tells code from comments and strings in languages that write them the way
 * C does: Go and Java. Not a parser; just enough that a name in a comment or
 * a string is not taken for a use of it.
 *
 * Every line keeps its length, so a position in the result is the same
 * position in the source.
 */

export interface LexOptions {
  /** Go: a string between backquotes, which may run over several lines. */
  rawStrings?: boolean;
  /** Java: a text block between triple double quotes, which runs over several lines. */
  textBlocks?: boolean;
}

export interface LexedLines {
  /** Comments blanked out; strings kept. For reading import paths. */
  code: string[];
  /** Comments and the insides of strings and characters blanked out, quotes kept. For looking for names. */
  bare: string[];
}

const blank = (text: string): string => text.replace(/[^\s]/g, ' ');

export function lexCLike(lines: string[], options: LexOptions = {}): LexedLines {
  const code: string[] = [];
  const bare: string[] = [];
  /** What is open at the end of the previous line. */
  let open: 'comment' | 'raw' | 'block' | null = null;

  for (const line of lines) {
    let c = '';
    let b = '';
    let index = 0;
    while (index < line.length) {
      if (open !== null) {
        const close = open === 'comment' ? '*/' : open === 'raw' ? '`' : '"""';
        const end = line.indexOf(close, index);
        const stop = end === -1 ? line.length : end + close.length;
        const piece = line.slice(index, stop);
        if (open === 'comment') {
          c += blank(piece);
          b += blank(piece);
        } else {
          c += piece;
          // The closing quotes stay, so that the string still reads as one.
          b += end === -1 ? blank(piece) : blank(piece.slice(0, -close.length)) + close;
        }
        index = stop;
        if (end !== -1) open = null;
        continue;
      }
      const char = line[index]!;
      const next = line[index + 1];
      if (char === '/' && next === '/') {
        const rest = line.slice(index);
        c += blank(rest);
        b += blank(rest);
        break;
      }
      if (char === '/' && next === '*') {
        c += '  ';
        b += '  ';
        index += 2;
        open = 'comment';
        continue;
      }
      if (options.textBlocks && line.startsWith('"""', index)) {
        c += '"""';
        b += '"""';
        index += 3;
        open = 'block';
        continue;
      }
      if (options.rawStrings && char === '`') {
        c += '`';
        b += '`';
        index += 1;
        open = 'raw';
        continue;
      }
      if (char === '"' || char === "'") {
        // To the closing quote on the same line; an unclosed one ends with the line.
        let end = index + 1;
        while (end < line.length && line[end] !== char) {
          end += line[end] === '\\' ? 2 : 1;
        }
        const piece = line.slice(index, Math.min(end + 1, line.length));
        c += piece;
        b += piece.length >= 2 && end < line.length ? char + blank(piece.slice(1, -1)) + char : char + blank(piece.slice(1));
        index += piece.length;
        continue;
      }
      c += char;
      b += char;
      index += 1;
    }
    code.push(c);
    bare.push(b);
  }
  return { code, bare };
}

/** Each identifier of a line that is not part of a qualified name (`x.Name`), with its position. */
export function* namesIn(line: string): Generator<{ name: string; at: number }> {
  const pattern = /[A-Za-z_$][\w$]*/g;
  for (let match = pattern.exec(line); match !== null; match = pattern.exec(line)) {
    let before = match.index - 1;
    while (before >= 0 && line[before] === ' ') before -= 1;
    // `...Name` is a variadic parameter of type Name, not a qualified name.
    if (before >= 0 && line[before] === '.' && line.slice(before - 2, before + 1) !== '...') continue;
    yield { name: match[0], at: match.index };
  }
}
