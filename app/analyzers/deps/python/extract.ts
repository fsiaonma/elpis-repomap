import type { ImportKind } from '../../messages';

/**
 * Finds imports in Python files by reading the text: no Python is needed on
 * the machine and nothing is run.
 *
 * It is not a full parser. It knows enough of the language to tell code from
 * strings and comments (so `import x` inside a docstring is not an import),
 * to follow a statement over several lines, and to notice blocks that only
 * exist for type checkers.
 */

export interface PythonImport {
  kind: ImportKind;
  /** Leading dots of a relative import; 0 for an absolute one. */
  level: number;
  /** Dotted module name after the dots; empty for `from . import x`. */
  module: string;
  /** `from m import a, b`: the names, `*` included. Undefined for `import m`. */
  names?: string[];
  startLine: number;
  endLine: number;
}

/** A longer statement is cited by its first line alone. */
const MAX_STATEMENT_LINES = 10;

const NAME = '[\\p{L}_][\\p{L}\\p{N}_]*';
const DOTTED = new RegExp(`^${NAME}(?:\\.${NAME})*$`, 'u');
const FROM = new RegExp(`^from\\s*(\\.*)\\s*((?:${NAME}(?:\\.${NAME})*)?)\\s+import\\s+(.+)$`, 'u');
const TYPE_CHECKING = /^if\s+(?:typing\.|t\.)?TYPE_CHECKING\s*:/;
const DYNAMIC = /(?:\bimport_module|\b__import__)\s*\(\s*(['"])([A-Za-z_][\w.]*)\1/g;

interface ScannedLine {
  /** The line without its comment. Strings are kept. */
  code: string;
  /** True when the line begins inside a string that started on an earlier line. */
  insideString: boolean;
  /** Brackets opened minus brackets closed, outside strings. */
  depth: number;
  /** True when the line ends with a backslash that joins it to the next. */
  continues: boolean;
}

/** Tell code from strings and comments, line by line. */
function scan(lines: string[]): ScannedLine[] {
  const result: ScannedLine[] = [];
  /** The delimiter of the triple-quoted string that is open, if any. */
  let open: string | null = null;

  for (const line of lines) {
    const insideString = open !== null;
    let depth = 0;
    let code = '';
    let index = 0;

    while (index < line.length) {
      if (open !== null) {
        const end = line.indexOf(open, index);
        if (end === -1) {
          index = line.length;
          break;
        }
        // A backslash before the delimiter escapes its first quote.
        if (end > 0 && line[end - 1] === '\\' && line[end - 2] !== '\\') {
          index = end + 1;
          continue;
        }
        index = end + 3;
        open = null;
        code += '""';
        continue;
      }

      const char = line[index]!;
      if (char === '#') {
        break;
      }
      if (char === '"' || char === "'") {
        if (line.startsWith(char.repeat(3), index)) {
          open = char.repeat(3);
          index += 3;
          continue;
        }
        // A string on one line: copy it whole, minding escapes.
        let end = index + 1;
        while (end < line.length && line[end] !== char) {
          end += line[end] === '\\' ? 2 : 1;
        }
        code += line.slice(index, Math.min(end + 1, line.length));
        index = end + 1;
        continue;
      }
      if (char === '(' || char === '[' || char === '{') {
        depth += 1;
      } else if (char === ')' || char === ']' || char === '}') {
        depth -= 1;
      }
      code += char;
      index += 1;
    }

    const trimmed = code.trimEnd();
    result.push({
      code,
      insideString,
      depth,
      continues: open === null && trimmed.endsWith('\\'),
    });
  }
  return result;
}

function indentOf(code: string): number {
  let width = 0;
  for (const char of code) {
    if (char === ' ') width += 1;
    else if (char === '\t') width += 8;
    else break;
  }
  return width;
}

/** Parse one `import …` or `from … import …` statement, already on one line. */
function parseStatement(text: string): Pick<PythonImport, 'level' | 'module' | 'names'>[] {
  const found: Pick<PythonImport, 'level' | 'module' | 'names'>[] = [];
  const statement = text.replace(/[()\\]/g, ' ').replace(/\s+/g, ' ').trim();

  if (statement.startsWith('import ')) {
    for (const part of statement.slice(7).split(',')) {
      const name = part.trim().split(/\s+/)[0] ?? '';
      if (DOTTED.test(name)) {
        found.push({ level: 0, module: name });
      }
    }
    return found;
  }

  const match = FROM.exec(statement);
  if (!match) {
    return found;
  }
  const level = match[1]!.length;
  const module = match[2]!;
  if (level === 0 && module === '') {
    return found;
  }
  const names: string[] = [];
  for (const part of match[3]!.split(',')) {
    const name = part.trim().split(/\s+/)[0] ?? '';
    if (name === '*' || new RegExp(`^${NAME}$`, 'u').test(name)) {
      names.push(name);
    }
  }
  if (names.length > 0) {
    found.push({ level, module, names });
  }
  return found;
}

/** The imports of one Python file, in source order. Never throws. */
export function parsePythonImports(lines: string[]): PythonImport[] {
  const scanned = scan(lines);
  const imports: PythonImport[] = [];

  /** Brackets open at the start of the current line. */
  let depth = 0;
  let joined = false;
  /** Indentation of the `if TYPE_CHECKING:` whose block the lines are in, if any. */
  let typeBlock: number | null = null;

  for (let index = 0; index < scanned.length; index += 1) {
    const line = scanned[index]!;
    const startsStatement = depth === 0 && !joined && !line.insideString;
    const code = line.code.trim();

    if (startsStatement && code !== '') {
      const indent = indentOf(line.code);
      if (typeBlock !== null && indent <= typeBlock) {
        typeBlock = null;
      }
      if (TYPE_CHECKING.test(code)) {
        typeBlock = indent;
      }
    }

    let last = index;
    if (startsStatement && /^(?:import|from)\s/.test(code)) {
      // Gather the whole statement: it goes on while a bracket is open or a line ends with a backslash.
      let text = line.code;
      let open = line.depth;
      let more = line.continues;
      while ((open > 0 || more) && last + 1 < scanned.length) {
        last += 1;
        const next = scanned[last]!;
        text += ` ${next.code}`;
        open += next.depth;
        more = next.continues;
      }
      const startLine = index + 1;
      const endLine = last - index + 1 > MAX_STATEMENT_LINES ? startLine : last + 1;
      // `import a; import b` on one line.
      for (const part of text.split(';')) {
        const piece = part.trim();
        if (/^(?:import|from)\s/.test(piece)) {
          for (const item of parseStatement(piece)) {
            imports.push({ kind: typeBlock !== null ? 'type' : 'import', ...item, startLine, endLine });
          }
        }
      }
    } else if (!line.insideString || code !== '') {
      // importlib.import_module("pkg.mod") and __import__("pkg.mod"), when the name is written out.
      for (const match of line.code.matchAll(DYNAMIC)) {
        imports.push({ kind: 'dynamic', level: 0, module: match[2]!, startLine: index + 1, endLine: index + 1 });
      }
    }

    // Carry the bracket and backslash state over every line that was consumed.
    for (let consumed = index; consumed <= last; consumed += 1) {
      depth = Math.max(0, depth + scanned[consumed]!.depth);
      joined = scanned[consumed]!.continues;
    }
    index = last;
  }
  return imports;
}
