import ts from 'typescript';
import type { ImportKind } from '../../messages';
import { lineIndex } from '../../text';
import type { ImportRef } from '../adapter';

/**
 * Finds imports in JavaScript, TypeScript and Vue files with the TypeScript
 * parser. The code is only parsed, never run.
 */

/** A longer statement is cited by the line of its module name alone. */
const MAX_STATEMENT_LINES = 10;

const MAY_NEED_DEEP_WALK = /\b(?:require|import)\s*\(/;

/** Attributes may contain `>` inside quotes, e.g. generic="T extends Foo<Bar>". */
const VUE_SCRIPT = /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/gi;

function scriptKindOf(relativePath: string): ts.ScriptKind {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (lower.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (lower.endsWith('.ts') || lower.endsWith('.mts') || lower.endsWith('.cts')) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function scriptKindOfLang(lang: string | undefined): ts.ScriptKind {
  if (lang === 'ts') return ts.ScriptKind.TS;
  if (lang === 'tsx') return ts.ScriptKind.TSX;
  if (lang === 'jsx') return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) {
    return false;
  }
  if (clause.isTypeOnly) {
    return true;
  }
  // import { type A, type B } from 'x'
  const bindings = clause.namedBindings;
  return (
    clause.name === undefined &&
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

function parseScript(
  text: string,
  kind: ts.ScriptKind,
  firstLine: number,
  refs: ImportRef[],
): void {
  const source = ts.createSourceFile('module', text, ts.ScriptTarget.Latest, false, kind);
  const lineOf = lineIndex(text);

  const add = (statement: ts.Node, specifier: ts.Node, importKind: ImportKind): void => {
    if (!ts.isStringLiteralLike(specifier) || specifier.text === '') {
      return;
    }
    const specifierLine = lineOf(specifier.getStart(source)) + firstLine - 1;
    let startLine = lineOf(statement.getStart(source)) + firstLine - 1;
    let endLine = lineOf(Math.max(statement.getStart(source), statement.getEnd() - 1)) + firstLine - 1;
    if (endLine - startLine + 1 > MAX_STATEMENT_LINES) {
      startLine = specifierLine;
      endLine = specifierLine;
    }
    refs.push({ specifier: specifier.text, kind: importKind, startLine, endLine });
  };

  const visitStatement = (node: ts.Node): boolean => {
    if (ts.isImportDeclaration(node)) {
      add(node, node.moduleSpecifier, isTypeOnlyImport(node) ? 'type' : 'import');
      return true;
    }
    if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) {
        add(node, node.moduleSpecifier, node.isTypeOnly ? 'type' : 'export');
      }
      return true;
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(node, node.moduleReference.expression, node.isTypeOnly ? 'type' : 'require');
      return true;
    }
    return false;
  };

  if (!MAY_NEED_DEEP_WALK.test(text)) {
    // Static imports and exports can only be top-level statements.
    for (const statement of source.statements) {
      visitStatement(statement);
    }
    return;
  }

  const visit = (node: ts.Node): void => {
    if (visitStatement(node)) {
      return;
    }
    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword) {
        add(node, node.arguments[0]!, 'dynamic');
      } else if (ts.isIdentifier(callee) && callee.text === 'require' && node.arguments.length === 1) {
        add(node, node.arguments[0]!, 'require');
      }
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node, node.argument.literal, 'type');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attributes);
  return match ? (match[1] ?? match[2]) : undefined;
}

function countNewlines(text: string, end: number): number {
  let count = 0;
  for (let index = text.indexOf('\n'); index !== -1 && index < end; index = text.indexOf('\n', index + 1)) {
    count += 1;
  }
  return count;
}

/** The imports of one file, in source order. A file that cannot be parsed has none. */
export function extractJsImports(relativePath: string, lines: string[]): ImportRef[] {
  const text = lines.join('\n');
  const refs: ImportRef[] = [];

  try {
    if (relativePath.toLowerCase().endsWith('.vue')) {
      VUE_SCRIPT.lastIndex = 0;
      for (let match = VUE_SCRIPT.exec(text); match; match = VUE_SCRIPT.exec(text)) {
        const attributes = match[1] ?? '';
        const content = match[2] ?? '';
        const tagLine = countNewlines(text, match.index) + 1;

        // <script src="./logic.ts"></script>
        const src = attribute(attributes, 'src');
        if (src) {
          refs.push({ specifier: src, kind: 'import', startLine: tagLine, endLine: tagLine });
        }
        if (content.trim() !== '') {
          // "<script" + attributes + ">"
          const contentStart = match.index + '<script'.length + attributes.length + 1;
          parseScript(content, scriptKindOfLang(attribute(attributes, 'lang')), countNewlines(text, contentStart) + 1, refs);
        }
      }
    } else {
      parseScript(text, scriptKindOf(relativePath), 1, refs);
    }
  } catch {
    return [];
  }

  return refs.sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
}
