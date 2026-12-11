import ts from 'typescript';
import type { Evidence, ReportLanguage, SetupStepKind } from '../evidence/types';
import type { SnapshotReader } from '../repo/snapshot-reader';
import { messagesFor } from './messages';
import { draftGoSetup, draftJavaSetup, hasGoSetup, hasJavaSetup } from './setup-go-java';
import { draftPythonSetup, hasPythonSetup } from './setup-python';
import { lineIndex } from './text';

/**
 * Writes down how to set a repository up, from what the repository itself
 * declares: its package manager, its lock file, its scripts. No model is
 * involved, so the same repository always gives the same steps, and each
 * step points at the line it was read from.
 *
 * Nothing is run: the guide says what the repository declares.
 *
 * This version covers Node.js projects with a package.json at the top of
 * the repository, Python projects with a pyproject.toml, a requirements.txt
 * or the like there (setup-python.ts), Go projects with a go.mod there and
 * Java projects with a pom.xml or build.gradle there (setup-go-java.ts).
 */

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

export interface DraftStep {
  id: string;
  kind: SetupStepKind;
  title: string;
  /** What a reader types. */
  command: string;
  /** A `static` claim: where the repository declares this. */
  claim: { id: string; text: string; source: 'static'; evidence: Evidence[] };
  /** Something the reader has to do by hand for this step. */
  note?: string;
}

export interface SetupDraft {
  ecosystem: 'node' | 'python' | 'go' | 'java';
  /** npm, pnpm, yarn or bun; for Python: uv, poetry, pdm, pipenv or pip; go; maven or gradle. */
  packageManager: string;
  /** `engines.node` or the content of the version file, as written. */
  nodeRequirement?: string;
  /** `.python-version` or `requires-python`, as written. */
  pythonRequirement?: string;
  /** The `go` line of go.mod. */
  goRequirement?: string;
  /** The Java version the build names. */
  javaRequirement?: string;
  steps: DraftStep[];
}

const MANIFEST = 'package.json';
const ENV_TEMPLATES = ['.env.example', '.env.sample', '.env.template', '.env.dist', '.env.defaults', 'example.env', 'sample.env'];
const VERSION_FILES = ['.nvmrc', '.node-version'];
const MAX_SCRIPT_LENGTH = 200;

/** Lock files, in the order they are looked for. */
const LOCK_FILES: { file: string; manager: PackageManager }[] = [
  { file: 'pnpm-lock.yaml', manager: 'pnpm' },
  { file: 'yarn.lock', manager: 'yarn' },
  { file: 'package-lock.json', manager: 'npm' },
  { file: 'npm-shrinkwrap.json', manager: 'npm' },
  { file: 'bun.lock', manager: 'bun' },
  { file: 'bun.lockb', manager: 'bun' },
];

interface PackageFacts {
  scripts: Map<string, { body: string; line: number }>;
  packageManager?: { name: string; major?: number; line: number };
  enginesNode?: { value: string; line: number };
}

function readPackageJson(lines: string[]): PackageFacts {
  const facts: PackageFacts = { scripts: new Map() };
  const text = lines.join('\n');
  const source = ts.parseJsonText(MANIFEST, text);
  const root = source.statements[0]?.expression;
  if (!root || !ts.isObjectLiteralExpression(root)) {
    return facts;
  }
  const lineOf = lineIndex(text);
  const line = (node: ts.Node): number => lineOf(node.getStart(source));
  const keyOf = (property: ts.ObjectLiteralElementLike): string | undefined =>
    ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name) ? property.name.text : undefined;

  for (const property of root.properties) {
    const key = keyOf(property);
    if (key === undefined || !ts.isPropertyAssignment(property)) {
      continue;
    }
    const value = property.initializer;
    if (key === 'scripts' && ts.isObjectLiteralExpression(value)) {
      for (const entry of value.properties) {
        const name = keyOf(entry);
        if (name !== undefined && ts.isPropertyAssignment(entry) && ts.isStringLiteral(entry.initializer)) {
          facts.scripts.set(name, { body: entry.initializer.text, line: line(entry) });
        }
      }
    } else if (key === 'packageManager' && ts.isStringLiteral(value)) {
      // "pnpm@9.1.0+sha512.abc"
      const match = /^([a-z]+)@(\d+)?/.exec(value.text.trim());
      if (match) {
        facts.packageManager = {
          name: match[1]!,
          ...(match[2] !== undefined ? { major: Number(match[2]) } : {}),
          line: line(property),
        };
      }
    } else if (key === 'engines' && ts.isObjectLiteralExpression(value)) {
      for (const entry of value.properties) {
        if (keyOf(entry) === 'node' && ts.isPropertyAssignment(entry) && ts.isStringLiteral(entry.initializer)) {
          facts.enginesNode = { value: entry.initializer.text.trim(), line: line(entry) };
        }
      }
    }
  }
  return facts;
}

/** What a reader types to install. Built from fixed words only, never from text in the repository. */
function installCommand(manager: PackageManager, locked: boolean, berry: boolean): string {
  if (!locked) {
    return `${manager} install`;
  }
  if (manager === 'npm') {
    return 'npm ci';
  }
  return manager === 'yarn' && berry ? 'yarn install --immutable' : `${manager} install --frozen-lockfile`;
}

function runScript(manager: PackageManager, script: string): string {
  if (script === 'start' || script === 'test') {
    return `${manager} ${script}`;
  }
  return `${manager} run ${script}`;
}

type Ecosystem = SetupDraft['ecosystem'];

/** The files of each ecosystem's code, to choose by when the top of the repository declares several. */
const CODE: Record<Ecosystem, RegExp> = {
  node: /\.(?:[cm]?[jt]s|[jt]sx|vue)$/i,
  python: /\.pyi?$/i,
  go: /\.go$/i,
  java: /\.java$/i,
};

/**
 * Draft the setup steps of a repository, or return null when it is not one
 * this version covers.
 */
export async function draftSetup(snapshot: SnapshotReader, language: ReportLanguage): Promise<SetupDraft | null> {
  const declared: Ecosystem[] = [];
  if (snapshot.file(MANIFEST)?.kind === 'text') declared.push('node');
  if (hasPythonSetup(snapshot)) declared.push('python');
  if (hasGoSetup(snapshot)) declared.push('go');
  if (hasJavaSetup(snapshot)) declared.push('java');

  // Several at the top (a Python project with front-end tooling, a Go server with a web client): go by which language has more code.
  let chosen = declared[0];
  if (declared.length > 1) {
    const size = new Map<Ecosystem, number>(declared.map((ecosystem) => [ecosystem, 0]));
    for (const file of snapshot.manifest.files) {
      const ecosystem = declared.find((candidate) => CODE[candidate].test(file.path));
      if (ecosystem !== undefined) size.set(ecosystem, size.get(ecosystem)! + file.size);
    }
    chosen = [...declared].sort((a, b) => size.get(b)! - size.get(a)!)[0];
  }

  const drafts: Record<Ecosystem, () => Promise<SetupDraft | null>> = {
    node: () => draftNodeSetup(snapshot, language),
    python: () => draftPythonSetup(snapshot, language),
    go: () => draftGoSetup(snapshot, language),
    java: () => draftJavaSetup(snapshot, language),
  };
  const draft = chosen === undefined ? null : await drafts[chosen]();
  if (!draft) {
    return null;
  }

  // The environment file comes first, whatever the ecosystem.
  const messages = messagesFor(language).setup;
  const template = ENV_TEMPLATES.find((file) => snapshot.file(file) !== undefined);
  if (template !== undefined) {
    const target = '.env';
    draft.steps.unshift({
      id: 'env',
      kind: 'env',
      title: messages.title('env'),
      command: `cp ${template} ${target}`,
      claim: { id: 'setup:env', text: messages.envClaim(template, target), source: 'static', evidence: [{ file: template }] },
      note: messages.envNote(target),
    });
  }
  return draft;
}

async function draftNodeSetup(snapshot: SnapshotReader, language: ReportLanguage): Promise<SetupDraft> {
  const messages = messagesFor(language).setup;
  const facts = readPackageJson(await snapshot.readLines(MANIFEST));

  // The package manager: what package.json names, else what the lock file says, else npm.
  const lock = LOCK_FILES.find((candidate) => snapshot.file(candidate.file) !== undefined);
  const named = facts.packageManager;
  const namedManager = named && ['npm', 'pnpm', 'yarn', 'bun'].includes(named.name) ? (named.name as PackageManager) : undefined;
  const manager: PackageManager = namedManager ?? lock?.manager ?? 'npm';
  const ownLock = LOCK_FILES.find((candidate) => candidate.manager === manager && snapshot.file(candidate.file) !== undefined);
  const berry = manager === 'yarn' && ((named?.major ?? 1) >= 2 || snapshot.file('.yarnrc.yml') !== undefined);
  const install = installCommand(manager, ownLock !== undefined, berry);

  // The Node.js version: a version file says it exactly, `engines` gives a range.
  let nodeRequirement: string | undefined;
  for (const file of VERSION_FILES) {
    if (nodeRequirement === undefined && snapshot.file(file)?.kind === 'text') {
      const first = (await snapshot.readLines(file))[0]?.trim() ?? '';
      if (/^v?\d+/.test(first)) {
        nodeRequirement = first.replace(/^v/, '');
      }
    }
  }
  nodeRequirement ??= facts.enginesNode?.value;

  const steps: DraftStep[] = [];
  const claimId = (id: string): string => `setup:${id}`;

  let installEvidence: Evidence;
  let basis: 'packageManager' | 'lockfile' | 'default';
  let basisFile: string;
  if (namedManager !== undefined && named) {
    basis = 'packageManager';
    basisFile = MANIFEST;
    installEvidence = { file: MANIFEST, startLine: named.line, endLine: named.line };
  } else if (lock) {
    basis = 'lockfile';
    basisFile = lock.file;
    installEvidence = { file: lock.file };
  } else {
    basis = 'default';
    basisFile = MANIFEST;
    installEvidence = { file: MANIFEST };
  }
  steps.push({
    id: 'install',
    kind: 'install',
    title: messages.title('install'),
    command: install,
    claim: {
      id: claimId('install'),
      text: messages.installClaim(install, manager, basis, basisFile),
      source: 'static',
      evidence: [installEvidence],
    },
  });

  const scripted: { script: string; kind: SetupStepKind }[] = [
    { script: 'build', kind: 'build' },
    { script: 'dev', kind: 'start' },
    { script: 'start', kind: 'start' },
    { script: 'test', kind: 'test' },
  ];
  for (const { script, kind } of scripted) {
    const declared = facts.scripts.get(script);
    // What `npm init` writes: a placeholder, not a test command.
    if (!declared || /no test specified/i.test(declared.body)) {
      continue;
    }
    const body = declared.body.length > MAX_SCRIPT_LENGTH ? `${declared.body.slice(0, MAX_SCRIPT_LENGTH)}…` : declared.body;
    steps.push({
      id: script,
      kind,
      title: messages.title(kind, script),
      command: runScript(manager, script),
      claim: {
        id: claimId(script),
        text: messages.scriptClaim(script, body),
        source: 'static',
        evidence: [{ file: MANIFEST, startLine: declared.line, endLine: declared.line }],
      },
    });
  }

  return {
    ecosystem: 'node',
    packageManager: manager,
    ...(nodeRequirement !== undefined ? { nodeRequirement } : {}),
    steps,
  };
}
