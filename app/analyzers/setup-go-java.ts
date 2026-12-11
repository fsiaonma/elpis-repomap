import type { Evidence, ReportLanguage } from '../evidence/types';
import type { SnapshotReader } from '../repo/snapshot-reader';
import { parseGo } from './deps/go/parse';
import { messagesFor } from './messages';
import type { DraftStep, SetupDraft } from './setup';

/**
 * The setup steps of a Go project (a `go.mod` at the top) and of a Java
 * project (a `pom.xml` or `build.gradle` at the top), read from what the
 * repository declares. Nothing is run and no model is involved; each step
 * points at the file or line it was read from.
 *
 * Commands are put together from fixed words only. Text from the
 * repository never becomes part of a command: a Go program under
 * `cmd/<name>` gets no start step, because its name would have to be.
 */

const GO_MOD = 'go.mod';
const POM = 'pom.xml';
const GRADLE_FILES = ['build.gradle', 'build.gradle.kts'];

const at = (file: string, line: number): Evidence => ({ file, startLine: line, endLine: line });

async function linesOf(snapshot: SnapshotReader, file: string): Promise<string[]> {
  return snapshot.file(file)?.kind === 'text' ? snapshot.readLines(file) : [];
}

/** The first line that matches, counted from 1, with what the pattern captured. */
function find(lines: string[], pattern: RegExp): { line: number; value?: string } | undefined {
  for (let index = 0; index < lines.length; index += 1) {
    const match = pattern.exec(lines[index]!);
    if (match) {
      const value = match.slice(1).find((group) => group !== undefined);
      return { line: index + 1, ...(value !== undefined ? { value } : {}) };
    }
  }
  return undefined;
}

export function hasGoSetup(snapshot: SnapshotReader): boolean {
  return snapshot.file(GO_MOD)?.kind === 'text';
}

export function hasJavaSetup(snapshot: SnapshotReader): boolean {
  return [POM, ...GRADLE_FILES].some((file) => snapshot.file(file) !== undefined);
}

export async function draftGoSetup(snapshot: SnapshotReader, language: ReportLanguage): Promise<SetupDraft | null> {
  const messages = messagesFor(language).setup;
  const mod = await linesOf(snapshot, GO_MOD);
  const module = find(mod, /^\s*module\s+"?([^\s"]+)"?/);
  if (!module) return null;
  const steps: DraftStep[] = [];
  const step = (id: string, kind: DraftStep['kind'], command: string, text: string, evidence: Evidence, script?: string): void => {
    steps.push({ id, kind, title: messages.title(kind, script), command, claim: { id: `setup:${id}`, text, source: 'static', evidence: [evidence] } });
  };

  step('install', 'install', 'go mod download', messages.goInstallClaim(GO_MOD, module.value!), at(GO_MOD, module.line));
  step('build', 'build', 'go build ./...', messages.goBuildClaim(GO_MOD), at(GO_MOD, module.line));

  // A program at the top of the module.
  const top = snapshot.manifest.files
    .filter((file) => file.kind === 'text' && /^[^/]+\.go$/.test(file.path) && !file.path.endsWith('_test.go'))
    .map((file) => file.path)
    .sort((a, b) => Number(b === 'main.go') - Number(a === 'main.go') || (a < b ? -1 : 1));
  for (const file of top) {
    // Read as Go, so that `package main` in an example inside a comment does not count.
    const parsed = parseGo(await snapshot.readLines(file));
    const clause = [...parsed.header].find((index) => /^\s*package\b/.test(parsed.bare[index]!));
    if (parsed.pkg === 'main' && clause !== undefined) {
      step('start', 'start', 'go run .', messages.goRunClaim(file), at(file, clause + 1));
      break;
    }
  }

  const test = snapshot.manifest.files
    .map((file) => file.path)
    .filter((path) => path.endsWith('_test.go') && !/(?:^|\/)(?:vendor|testdata)\//.test(path))
    .sort()[0];
  if (test !== undefined) {
    step('test', 'test', 'go test ./...', messages.goTestClaim(test), { file: test });
  }

  const version = find(mod, /^\s*go\s+(\d+(?:\.\d+)*)\s*$/);
  return { ecosystem: 'go', packageManager: 'go', ...(version ? { goRequirement: version.value! } : {}), steps };
}

export async function draftJavaSetup(snapshot: SnapshotReader, language: ReportLanguage): Promise<SetupDraft | null> {
  const messages = messagesFor(language).setup;
  const has = (file: string): boolean => snapshot.file(file) !== undefined;
  const gradleFile = GRADLE_FILES.find(has);
  // Maven when there is a pom.xml, unless only Gradle comes with its wrapper.
  const maven = has(POM) && (gradleFile === undefined || has('mvnw') || !has('gradlew'));
  const file = maven ? POM : gradleFile;
  if (file === undefined) return null;
  const wrapper = maven ? (has('mvnw') ? 'mvnw' : undefined) : has('gradlew') ? 'gradlew' : undefined;
  const tool = maven ? 'Maven' : 'Gradle';
  const run = wrapper !== undefined ? `./${wrapper}` : maven ? 'mvn' : 'gradle';
  const lines = await linesOf(snapshot, file);

  const steps: DraftStep[] = [];
  const basis: Evidence[] = wrapper !== undefined ? [{ file: wrapper }, { file }] : [{ file }];
  const step = (id: string, kind: DraftStep['kind'], command: string, text: string, evidence: Evidence[]): void => {
    steps.push({ id, kind, title: messages.title(kind), command, claim: { id: `setup:${id}`, text, source: 'static', evidence } });
  };

  step('build', 'build', maven ? `${run} package` : `${run} build`, messages.javaBuildClaim(tool, file, wrapper), basis);

  // Started by the plugin that knows how: Spring Boot's, or Gradle's `application`.
  const boot = maven
    ? find(lines, /<artifactId>\s*spring-boot-maven-plugin\s*<\/artifactId>/)
    : find(lines, /(?:id\s*\(?\s*["']org\.springframework\.boot["']|apply\s+plugin\s*:\s*["']org\.springframework\.boot["'])/);
  const application = maven ? undefined : find(lines, /^\s*(?:id\s*\(?\s*["']application["']\s*\)?|application)\s*$/);
  if (boot) {
    step('start', 'start', maven ? `${run} spring-boot:run` : `${run} bootRun`, messages.javaRunClaim(file, 'spring-boot'), [at(file, boot.line)]);
  } else if (application) {
    step('start', 'start', `${run} run`, messages.javaRunClaim(file, 'application'), [at(file, application.line)]);
  }

  const tests = snapshot.manifest.files.map((entry) => entry.path).filter((path) => /(?:^|\/)src\/test\/java\/.+\.java$/.test(path)).sort();
  if (tests.length > 0) {
    step('test', 'test', `${run} test`, messages.javaTestClaim(tool, tests[0]!), [{ file: tests[0]! }]);
  }

  // The Java version, as written: a property of the pom, or the toolchain of the Gradle build.
  const version = maven
    ? find(lines, /<(?:java\.version|maven\.compiler\.release|maven\.compiler\.source|release)>\s*(\d+(?:\.\d+)?)\s*</)
    : find(lines, /(?:JavaLanguageVersion\.of\(\s*(\d+)\s*\)|sourceCompatibility\s*=\s*["']?(?:JavaVersion\.VERSION_)?(\d+(?:[._]\d+)?))/);
  const value = version?.value;
  return {
    ecosystem: 'java',
    packageManager: maven ? 'maven' : 'gradle',
    ...(value !== undefined ? { javaRequirement: value.replace('_', '.') } : {}),
    steps,
  };
}
