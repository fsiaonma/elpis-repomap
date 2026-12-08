import type {
  Claim,
  Evidence,
  LanguageStat,
  StackData,
  StackItem,
  StackManifest,
} from '../../evidence/types';
import { languageOf } from '../languages';
import { StackReason, messagesFor } from '../messages';
import { AnalyzerInput, AnalyzerOutput, compareStrings, isAuxiliaryPath } from '../types';
import { CATEGORY_ORDER, TECHNOLOGIES, Technology } from './catalog';
import {
  ParsedManifest,
  parseManifestName,
  parsePackageJson,
  parsePyproject,
  parseRequirementsTxt,
} from './manifests';

/**
 * The technology stack: languages by size, and the frameworks and tools the
 * repository declares.
 *
 * Every item is a `static` claim. Its evidence is the line that declares the
 * dependency, or the configuration file whose presence gives the tool away.
 */

/** Places cited per item. The rest are counted in `locations`. */
const MAX_EVIDENCE_PER_ITEM = 3;
const MAX_MANIFESTS = 100;

const MANIFEST_ECOSYSTEMS: [RegExp, string][] = [
  [/^package\.json$/, 'npm'],
  [/^pyproject\.toml$/, 'python'],
  [/^requirements[^/]*\.txt$/, 'python'],
  [/^setup\.py$/, 'python'],
  [/^Pipfile$/, 'python'],
  [/^go\.mod$/, 'go'],
  [/^Cargo\.toml$/, 'rust'],
  [/^pom\.xml$/, 'maven'],
  [/^build\.gradle(\.kts)?$/, 'gradle'],
  [/^Gemfile$/, 'ruby'],
  [/^composer\.json$/, 'php'],
];

const PACKAGE_MANAGER_IDS: Record<string, string> = { npm: 'npm', yarn: 'yarn', pnpm: 'pnpm', bun: 'bun' };

interface Detection {
  reason: StackReason;
  evidence: Evidence;
  version?: string;
  auxiliary: boolean;
  depth: number;
}

function buildLookups(): {
  byId: Map<string, Technology>;
  npm: Map<string, Technology>;
  npmScopes: [string, Technology][];
  python: Map<string, Technology>;
  withFiles: Technology[];
} {
  const byId = new Map<string, Technology>();
  const npm = new Map<string, Technology>();
  const npmScopes: [string, Technology][] = [];
  const python = new Map<string, Technology>();
  for (const technology of TECHNOLOGIES) {
    byId.set(technology.id, technology);
    for (const name of technology.npm ?? []) {
      if (name.endsWith('/*')) {
        npmScopes.push([name.slice(0, -1), technology]);
      } else {
        npm.set(name, technology);
      }
    }
    for (const name of technology.python ?? []) {
      python.set(name, technology);
    }
  }
  return { byId, npm, npmScopes, python, withFiles: TECHNOLOGIES.filter((technology) => technology.files) };
}

const LOOKUPS = buildLookups();

function languageStats(files: AnalyzerInput['snapshot']['manifest']['files']): LanguageStat[] {
  const stats = new Map<string, LanguageStat>();
  for (const file of files) {
    if (file.kind !== 'text') {
      continue;
    }
    const language = languageOf(file.path);
    if (!language) {
      continue;
    }
    let stat = stats.get(language.name);
    if (!stat) {
      stat = { name: language.name, type: language.type, files: 0, lines: 0, bytes: 0, share: 0 };
      stats.set(language.name, stat);
    }
    stat.files += 1;
    stat.lines += file.lines ?? 0;
    stat.bytes += file.size;
  }

  const counted = (stat: LanguageStat): boolean => stat.type === 'programming' || stat.type === 'markup';
  const total = [...stats.values()].filter(counted).reduce((sum, stat) => sum + stat.lines, 0);
  for (const stat of stats.values()) {
    if (counted(stat) && total > 0) {
      stat.share = Math.round((stat.lines / total) * 10000) / 10000;
    }
  }
  return [...stats.values()].sort((a, b) => b.lines - a.lines || compareStrings(a.name, b.name));
}

export async function analyzeStack({ snapshot, language }: AnalyzerInput): Promise<AnalyzerOutput<StackData>> {
  const messages = messagesFor(language);
  const files = [...snapshot.manifest.files].sort((a, b) => compareStrings(a.path, b.path));

  const detections = new Map<string, Detection[]>();
  const detect = (technology: Technology | undefined, detection: Omit<Detection, 'auxiliary' | 'depth'>): void => {
    if (!technology) {
      return;
    }
    const file = detection.evidence.file;
    const list = detections.get(technology.id) ?? [];
    list.push({ ...detection, auxiliary: isAuxiliaryPath(file), depth: file.split('/').length });
    detections.set(technology.id, list);
  };

  const manifests: StackManifest[] = [];

  for (const file of files) {
    const name = file.path.slice(file.path.lastIndexOf('/') + 1);

    // Configuration and marker files: being there is the evidence.
    for (const technology of LOOKUPS.withFiles) {
      if (technology.files!.some((pattern) => pattern.test(file.path))) {
        detect(technology, { reason: { type: 'config', file: file.path }, evidence: { file: file.path } });
      }
    }

    const ecosystem = MANIFEST_ECOSYSTEMS.find(([pattern]) => pattern.test(name))?.[1];
    if (ecosystem === undefined) {
      continue;
    }
    const manifest: StackManifest = { file: file.path, ecosystem };
    manifests.push(manifest);
    if (file.kind !== 'text') {
      continue;
    }

    let parsed: ParsedManifest | undefined;
    let lookup: (dependency: string) => Technology | undefined = () => undefined;
    if (name === 'package.json') {
      parsed = parsePackageJson(await snapshot.readLines(file.path));
      lookup = (dependency) =>
        LOOKUPS.npm.get(dependency) ?? LOOKUPS.npmScopes.find(([scope]) => dependency.startsWith(scope))?.[1];
    } else if (name === 'pyproject.toml') {
      parsed = parsePyproject(await snapshot.readLines(file.path));
      lookup = (dependency) => LOOKUPS.python.get(dependency);
    } else if (ecosystem === 'python' && name.endsWith('.txt')) {
      parsed = parseRequirementsTxt(await snapshot.readLines(file.path));
      lookup = (dependency) => LOOKUPS.python.get(dependency);
    } else if (name === 'go.mod' || name === 'Cargo.toml') {
      const manifestName = parseManifestName(name, await snapshot.readLines(file.path));
      if (manifestName !== undefined) {
        manifest.name = manifestName;
      }
    }
    if (!parsed) {
      continue;
    }
    if (parsed.name !== undefined) {
      manifest.name = parsed.name;
    }

    for (const dependency of parsed.dependencies) {
      const reason: StackReason = { type: 'dependency', file: file.path };
      if (dependency.section !== '') {
        reason.detail = dependency.section;
      }
      const detection: Omit<Detection, 'auxiliary' | 'depth'> = {
        reason,
        evidence: { file: file.path, startLine: dependency.line, endLine: dependency.line },
      };
      if (dependency.version !== undefined) {
        detection.version = dependency.version;
      }
      detect(lookup(dependency.name), detection);
    }

    for (const field of parsed.fields) {
      const evidence: Evidence = { file: file.path, startLine: field.line, endLine: field.line };
      const reason: StackReason = { type: 'field', file: file.path, detail: field.field };
      if (field.field === 'engines.node' && field.value) {
        detect(LOOKUPS.byId.get('nodejs'), { reason, evidence, version: field.value });
      } else if (field.field === 'packageManager' && field.value) {
        // "pnpm@9.1.0+sha512.abc"
        const match = /^([a-z]+)@([^+\s]+)/.exec(field.value);
        const id = match ? PACKAGE_MANAGER_IDS[match[1]!] : undefined;
        if (match && id !== undefined) {
          detect(LOOKUPS.byId.get(id), { reason, evidence, version: match[2]! });
        }
      } else if (field.field === 'workspaces') {
        detect(LOOKUPS.byId.get('workspaces'), { reason, evidence });
      }
    }
  }

  const items: StackItem[] = [];
  const claims: Claim[] = [];
  for (const technology of TECHNOLOGIES) {
    const found = detections.get(technology.id);
    if (!found) {
      continue;
    }
    // The project's own, shallowest declaration first; a declared dependency before a config file.
    found.sort(
      (a, b) =>
        Number(a.auxiliary) - Number(b.auxiliary) ||
        a.depth - b.depth ||
        Number(a.reason.type === 'config') - Number(b.reason.type === 'config') ||
        compareStrings(a.evidence.file, b.evidence.file) ||
        (a.evidence.startLine ?? 0) - (b.evidence.startLine ?? 0),
    );
    const cited = found.slice(0, MAX_EVIDENCE_PER_ITEM);
    const claimId = `stack-${technology.id}`;
    claims.push({
      id: claimId,
      text: messages.stackItem(
        technology.name,
        cited.map((detection) => detection.reason),
        found.length - cited.length,
      ),
      source: 'static',
      evidence: cited.map((detection) => detection.evidence),
    });

    const item: StackItem = {
      id: technology.id,
      name: technology.name,
      category: technology.category,
      scope: found[0]!.auxiliary ? 'auxiliary' : 'primary',
      locations: found.length,
      claimId,
    };
    const version = found.find((detection) => detection.version !== undefined)?.version;
    if (version !== undefined) {
      item.version = version;
    }
    items.push(item);
  }

  items.sort(
    (a, b) =>
      Number(a.scope === 'auxiliary') - Number(b.scope === 'auxiliary') ||
      CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
      compareStrings(a.name.toLowerCase(), b.name.toLowerCase()) ||
      compareStrings(a.id, b.id),
  );
  const claimOrder = new Map(items.map((item, index) => [item.claimId, index]));
  claims.sort((a, b) => claimOrder.get(a.id)! - claimOrder.get(b.id)!);

  manifests.sort(
    (a, b) =>
      Number(isAuxiliaryPath(a.file)) - Number(isAuxiliaryPath(b.file)) ||
      a.file.split('/').length - b.file.split('/').length ||
      compareStrings(a.file, b.file),
  );

  return {
    status: 'ready',
    data: {
      languages: languageStats(files),
      items,
      manifests: manifests.slice(0, MAX_MANIFESTS),
      manifestCount: manifests.length,
    },
    claims,
    graphs: [],
  };
}
