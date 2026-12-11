import { lexCLike } from '../c-like';

/**
 * What the Go adapter needs from one file, read from its text: the package
 * it belongs to, its imports, the names it declares at the top level, and
 * the names it declares inside functions (which hide top-level names of the
 * same package).
 */

export interface GoImport {
  path: string;
  /** The name written before the path: an identifier, `_` or `.`. */
  alias?: string;
  line: number;
}

export interface GoFile {
  /** The name in the package clause; '' when there is none. */
  pkg: string;
  imports: GoImport[];
  /** Top-level functions, types, variables and constants, with the line each is declared on. Methods are not here. */
  decls: Map<string, number>;
  /** Whether the file has an `init` function, which an import for its side effects runs. */
  hasInit: boolean;
  /** Names declared inside functions, as parameters, or with `:=`; anywhere in the file. */
  locals: Set<string>;
  /** Comments and strings blanked out. */
  bare: string[];
  /** Lines (from 0) of the package clause and the imports, where no name is a use. */
  header: Set<number>;
  /**
   * For each line (from 0), how many leading names on it are being declared
   * rather than used: field names in a struct, method names in an interface.
   */
  declaring: Map<number, Set<string>>;
}

const IDENT = '[A-Za-z_][A-Za-z0-9_]*';
const IMPORT_SPEC = new RegExp(`^\\s*(?:(${IDENT}|\\.)\\s+)?"([^"]+)"`);
const NAME_LIST = new RegExp(`^\\s*(${IDENT}(?:\\s*,\\s*${IDENT})*)`);

function count(text: string, open: string, close: string): number {
  let depth = 0;
  for (const char of text) {
    if (char === open) depth += 1;
    else if (char === close) depth -= 1;
  }
  return depth;
}

function names(list: string): string[] {
  return list
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '' && name !== '_');
}

export function parseGo(lines: string[]): GoFile {
  const { code, bare } = lexCLike(lines, { rawStrings: true });
  const file: GoFile = {
    pkg: '',
    imports: [],
    decls: new Map(),
    hasInit: false,
    locals: new Set(),
    bare,
    header: new Set(),
    declaring: new Map(),
  };
  let braces = 0;
  let parens = 0;
  /** A group `import (`, `var (`, `const (` or `type (` that is open at the top level. */
  let group: 'import' | 'var' | 'const' | 'type' | null = null;
  /** For each open brace: whether it opened a struct or interface body. */
  const bodies: ('struct' | 'interface' | 'block')[] = [];

  const declare = (name: string, line: number): void => {
    if (name === '_') return;
    if (!file.decls.has(name)) file.decls.set(name, line + 1);
  };

  bare.forEach((text, index) => {
    const topLevel = braces === 0;
    const inside = bodies[bodies.length - 1];
    const trimmed = text.trim();

    if (topLevel && group !== null && parens === 1) {
      if (group === 'import') {
        file.header.add(index);
        const spec = IMPORT_SPEC.exec(code[index]!);
        if (spec) file.imports.push({ path: spec[2]!, ...(spec[1] ? { alias: spec[1] } : {}), line: index + 1 });
      } else if (!trimmed.startsWith(')')) {
        const list = NAME_LIST.exec(text);
        if (list) {
          // `type ( A int; B = C )` names one type per line; `var ( a, b = 1, 2 )` several.
          for (const name of group === 'type' ? names(list[1]!).slice(0, 1) : names(list[1]!)) declare(name, index);
        }
      }
    } else if (topLevel && parens === 0) {
      let match: RegExpExecArray | null;
      if ((match = /^package\s+([A-Za-z_]\w*)/.exec(trimmed))) {
        file.pkg = match[1]!;
        file.header.add(index);
      } else if (/^import\s*\(/.test(trimmed)) {
        group = 'import';
        file.header.add(index);
      } else if (/^import\b/.test(trimmed)) {
        file.header.add(index);
        const spec = IMPORT_SPEC.exec(code[index]!.replace(/^\s*import/, ''));
        if (spec) file.imports.push({ path: spec[2]!, ...(spec[1] ? { alias: spec[1] } : {}), line: index + 1 });
      } else if ((match = /^(var|const|type)\s*\(/.exec(trimmed))) {
        group = match[1] as 'var' | 'const' | 'type';
      } else if ((match = new RegExp(`^(?:var|const)\\s+(${IDENT}(?:\\s*,\\s*${IDENT})*)`).exec(trimmed))) {
        for (const name of names(match[1]!)) declare(name, index);
      } else if ((match = new RegExp(`^type\\s+(${IDENT})`).exec(trimmed))) {
        declare(match[1]!, index);
      } else if ((match = new RegExp(`^func\\s+(${IDENT})`).exec(trimmed))) {
        if (match[1] === 'init') file.hasInit = true;
        else declare(match[1]!, index);
      }
    }

    // Names declared rather than used: the leading names of a field or an interface method.
    if (inside === 'struct') {
      // `A, B int` declares A and B; a lone `Embedded` or `*pkg.T` is a use.
      const field = new RegExp(`^\\s*(${IDENT}(?:\\s*,\\s*${IDENT})*)\\s+[^\\s/]`).exec(text);
      if (field) file.declaring.set(index, new Set(names(field[1]!)));
    } else if (inside === 'interface') {
      const method = new RegExp(`^\\s*(${IDENT})\\s*\\(`).exec(text);
      if (method) file.declaring.set(index, new Set([method[1]!]));
    }

    // Names declared inside functions.
    for (const match of text.matchAll(new RegExp(`(${IDENT}(?:\\s*,\\s*${IDENT})*)\\s*:=`, 'g'))) {
      for (const name of names(match[1]!)) file.locals.add(name);
    }
    if (!topLevel) {
      for (const match of text.matchAll(new RegExp(`\\b(?:var|const)\\s+(${IDENT}(?:\\s*,\\s*${IDENT})*)`, 'g'))) {
        for (const name of names(match[1]!)) file.locals.add(name);
      }
    }
    const signature = /\bfunc\b(.*)/.exec(text);
    if (signature) {
      // Parameters, results and receivers: a name followed by a type.
      const head = signature[1]!.split('{')[0]!;
      for (const match of head.matchAll(new RegExp(`(?:^|[(,])\\s*(${IDENT}(?:\\s*,\\s*${IDENT})*)\\s+(?=[*\\[\\]A-Za-z_.(]|\\.\\.\\.)`, 'g'))) {
        for (const name of names(match[1]!)) {
          if (name !== 'func' && name !== 'chan' && name !== 'map') file.locals.add(name);
        }
      }
    }

    // Depths after this line.
    parens += count(text, '(', ')');
    if (parens <= 0) {
      parens = 0;
      if (group !== null && braces === 0) group = null;
    }
    for (let at = 0; at < text.length; at += 1) {
      if (text[at] === '{') {
        const before = text.slice(0, at).trimEnd();
        bodies.push(/\bstruct$/.test(before) ? 'struct' : /\binterface$/.test(before) ? 'interface' : 'block');
        braces += 1;
      } else if (text[at] === '}') {
        bodies.pop();
        braces = Math.max(0, braces - 1);
      }
    }
  });
  return file;
}
