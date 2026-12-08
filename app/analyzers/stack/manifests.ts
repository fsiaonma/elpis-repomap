import ts from 'typescript';
import { lineIndex } from '../text';

/**
 * Readers for dependency manifests. Each returns what the file declares
 * together with the line it is declared on, so that every stack item can
 * point at its evidence.
 *
 * Manifests are read as data. Nothing in them is executed, and a file that
 * cannot be parsed simply declares nothing.
 */

export interface DeclaredDependency {
  name: string;
  /** As written, e.g. `^5.0.0` or `>=2,<3`. */
  version?: string;
  /** Where in the manifest, e.g. `devDependencies`. */
  section: string;
  line: number;
}

export interface ManifestField {
  /** e.g. `engines.node`. */
  field: string;
  value?: string;
  line: number;
}

export interface ParsedManifest {
  /** The package's own name. */
  name?: string;
  dependencies: DeclaredDependency[];
  fields: ManifestField[];
}

const NPM_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function propertyName(property: ts.ObjectLiteralElementLike): string | undefined {
  if (!ts.isPropertyAssignment(property)) {
    return undefined;
  }
  const { name } = property;
  return ts.isStringLiteral(name) || ts.isIdentifier(name) ? name.text : undefined;
}

export function parsePackageJson(lines: string[]): ParsedManifest {
  const result: ParsedManifest = { dependencies: [], fields: [] };
  const text = lines.join('\n');
  // Unlike JSON.parse this keeps positions, and it tolerates a damaged file.
  const source = ts.parseJsonText('package.json', text);
  const root = source.statements[0]?.expression;
  if (!root || !ts.isObjectLiteralExpression(root)) {
    return result;
  }
  const lineOf = lineIndex(text);
  const line = (node: ts.Node): number => lineOf(node.getStart(source));

  for (const property of root.properties) {
    const key = propertyName(property);
    if (key === undefined || !ts.isPropertyAssignment(property)) {
      continue;
    }
    const value = property.initializer;

    if (key === 'name' && ts.isStringLiteral(value) && value.text !== '') {
      result.name = value.text;
    } else if (NPM_SECTIONS.includes(key) && ts.isObjectLiteralExpression(value)) {
      for (const entry of value.properties) {
        const name = propertyName(entry);
        if (name === undefined || !ts.isPropertyAssignment(entry)) {
          continue;
        }
        const dependency: DeclaredDependency = { name, section: key, line: line(entry) };
        if (ts.isStringLiteral(entry.initializer) && entry.initializer.text !== '') {
          dependency.version = entry.initializer.text;
        }
        result.dependencies.push(dependency);
      }
    } else if (key === 'engines' && ts.isObjectLiteralExpression(value)) {
      for (const entry of value.properties) {
        const name = propertyName(entry);
        if (name === undefined || !ts.isPropertyAssignment(entry) || !ts.isStringLiteral(entry.initializer)) {
          continue;
        }
        result.fields.push({ field: `engines.${name}`, value: entry.initializer.text, line: line(entry) });
      }
    } else if (key === 'packageManager' && ts.isStringLiteral(value)) {
      result.fields.push({ field: 'packageManager', value: value.text, line: line(property) });
    } else if (key === 'workspaces' && (ts.isArrayLiteralExpression(value) || ts.isObjectLiteralExpression(value))) {
      result.fields.push({ field: 'workspaces', line: line(property) });
    }
  }
  return result;
}

/** PyPI treats `Foo_Bar`, `foo.bar` and `foo-bar` as one name. */
function normalizePythonName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

/** `name[extra]>=1.0; python_version < "3.9"` */
const REQUIREMENT = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*([^;#]*)/;

function parseRequirement(text: string, section: string, line: number): DeclaredDependency | undefined {
  const match = REQUIREMENT.exec(text);
  if (!match) {
    return undefined;
  }
  const dependency: DeclaredDependency = { name: normalizePythonName(match[1]!), section, line };
  const version = match[2]!.trim();
  // "pkg @ https://..." is a location, not a version.
  if (version !== '' && !version.startsWith('@')) {
    dependency.version = version;
  }
  return dependency;
}

export function parseRequirementsTxt(lines: string[]): ParsedManifest {
  const result: ParsedManifest = { dependencies: [], fields: [] };
  lines.forEach((raw, index) => {
    const text = raw.trim();
    // Comments, options (-r other.txt, --index-url) and direct URLs.
    if (text === '' || text.startsWith('#') || text.startsWith('-') || /^[a-z+]+:\/\//i.test(text)) {
      return;
    }
    const dependency = parseRequirement(text, '', index + 1);
    if (dependency) {
      result.dependencies.push(dependency);
    }
  });
  return result;
}

const QUOTED = /"([^"]*)"|'([^']*)'/g;
const POETRY_TABLE = /^tool\.poetry\.(dependencies|dev-dependencies|group\.[^.]+\.dependencies)$/;

/**
 * A line scan, not a TOML parser: it understands the layouts that dependency
 * lists are written in (PEP 621 arrays, dependency groups, Poetry tables).
 * An unusual layout is missed rather than misread.
 */
export function parsePyproject(lines: string[]): ParsedManifest {
  const result: ParsedManifest = { dependencies: [], fields: [] };
  let table = '';
  /** Section name while inside a multi-line array of requirements. */
  let openArray: string | null = null;

  const addQuoted = (text: string, section: string, line: number): void => {
    QUOTED.lastIndex = 0;
    for (let match = QUOTED.exec(text); match; match = QUOTED.exec(text)) {
      const dependency = parseRequirement(match[1] ?? match[2] ?? '', section, line);
      if (dependency) {
        result.dependencies.push(dependency);
      }
    }
  };
  const closesArray = (text: string): boolean => text.replace(QUOTED, '').includes(']');

  lines.forEach((raw, index) => {
    const line = index + 1;
    const text = raw.trim();
    if (text === '' || text.startsWith('#')) {
      return;
    }

    if (openArray !== null) {
      addQuoted(text, openArray, line);
      if (closesArray(text)) {
        openArray = null;
      }
      return;
    }

    const header = /^\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(text);
    if (header) {
      table = header[1]!;
      return;
    }

    const assignment = /^([A-Za-z0-9_.-]+|"[^"]+")\s*=\s*(.*)$/.exec(text);
    if (!assignment) {
      return;
    }
    const key = assignment[1]!.replace(/^"|"$/g, '');
    const value = assignment[2]!;

    if ((table === 'project' || table === 'tool.poetry') && key === 'name') {
      const name = /^["']([^"']+)["']/.exec(value)?.[1];
      if (name && result.name === undefined) {
        result.name = name;
      }
      return;
    }

    const isRequirementArray =
      (table === 'project' && key === 'dependencies') ||
      table === 'project.optional-dependencies' ||
      table === 'dependency-groups';
    if (isRequirementArray && value.startsWith('[')) {
      const section = table === 'project' ? 'dependencies' : `${table.replace(/^project\./, '')}.${key}`;
      const rest = value.slice(1);
      addQuoted(rest, section, line);
      if (!closesArray(rest)) {
        openArray = section;
      }
      return;
    }

    const poetry = POETRY_TABLE.exec(table);
    if (poetry && key.toLowerCase() !== 'python') {
      const dependency: DeclaredDependency = { name: normalizePythonName(key), section: poetry[1]!, line };
      const version = /^["']([^"']+)["']/.exec(value)?.[1] ?? /\bversion\s*=\s*["']([^"']+)["']/.exec(value)?.[1];
      if (version) {
        dependency.version = version;
      }
      result.dependencies.push(dependency);
    }
  });
  return result;
}

/** The module path of a go.mod, or the package name of a Cargo.toml. */
export function parseManifestName(fileName: string, lines: string[]): string | undefined {
  if (fileName === 'go.mod') {
    for (const line of lines) {
      const match = /^module\s+(\S+)/.exec(line);
      if (match) {
        return match[1];
      }
    }
    return undefined;
  }
  if (fileName === 'Cargo.toml') {
    let table = '';
    for (const raw of lines) {
      const text = raw.trim();
      const header = /^\[\s*([^\]]+?)\s*\]/.exec(text);
      if (header) {
        table = header[1]!;
      } else if (table === 'package') {
        const match = /^name\s*=\s*["']([^"']+)["']/.exec(text);
        if (match) {
          return match[1];
        }
      }
    }
  }
  return undefined;
}
