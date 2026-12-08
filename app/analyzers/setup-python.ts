import type { Evidence, ReportLanguage } from '../evidence/types';
import type { SnapshotReader } from '../repo/snapshot-reader';
import { messagesFor } from './messages';
import type { DraftStep, SetupDraft } from './setup';

/**
 * The setup steps of a Python project, read from what its repository
 * declares at the top: lock files, `pyproject.toml`, `requirements.txt`,
 * the configuration of its test runner. Nothing is run and no model is
 * involved; each step points at the file or line it was read from.
 *
 * Commands are put together from fixed words only. Text from the
 * repository never becomes part of a command.
 */

export type PythonTool = 'uv' | 'poetry' | 'pdm' | 'pipenv' | 'pip';

const PYPROJECT = 'pyproject.toml';
const REQUIREMENTS = 'requirements.txt';

/** How each tool runs a program inside the environment it manages. */
const RUN_PREFIX: Record<PythonTool, string> = {
  uv: 'uv run ',
  poetry: 'poetry run ',
  pdm: 'pdm run ',
  pipenv: 'pipenv run ',
  pip: '',
};

interface TomlFacts {
  /** Line of each table header, by table name. */
  tables: Map<string, number>;
  /** `table.key` to its string value and line. */
  strings: Map<string, { value: string; line: number }>;
}

/** Table headers and string values of a TOML file. Enough for what is read here; not a TOML parser. */
function readToml(lines: string[]): TomlFacts {
  const facts: TomlFacts = { tables: new Map(), strings: new Map() };
  let table = '';
  lines.forEach((text, index) => {
    const header = /^\s*\[([^[\]]+)\]\s*(?:#.*)?$/.exec(text);
    if (header) {
      table = header[1]!.trim();
      if (!facts.tables.has(table)) {
        facts.tables.set(table, index + 1);
      }
      return;
    }
    const entry = /^\s*([A-Za-z0-9_-]+)\s*=\s*(["'])(.*?)\2/.exec(text);
    if (entry && !facts.strings.has(`${table}.${entry[1]!}`)) {
      facts.strings.set(`${table}.${entry[1]!}`, { value: entry[3]!, line: index + 1 });
    }
  });
  return facts;
}

/** The first line of a file that matches, counted from 1. */
async function lineMatching(snapshot: SnapshotReader, file: string, pattern: RegExp): Promise<number | undefined> {
  if (snapshot.file(file)?.kind !== 'text') {
    return undefined;
  }
  const index = (await snapshot.readLines(file)).findIndex((line) => pattern.test(line));
  return index === -1 ? undefined : index + 1;
}

const at = (file: string, line: number): Evidence => ({ file, startLine: line, endLine: line });

/** Whether the top of the repository says this is a Python project that can be set up. */
export function hasPythonSetup(snapshot: SnapshotReader): boolean {
  return [PYPROJECT, REQUIREMENTS, 'setup.py', 'setup.cfg', 'Pipfile', 'uv.lock', 'poetry.lock', 'pdm.lock'].some(
    (file) => snapshot.file(file) !== undefined,
  );
}

/** Draft the steps, without the environment file (that step is the same for every ecosystem). Null when there is nothing to go by. */
export async function draftPythonSetup(snapshot: SnapshotReader, language: ReportLanguage): Promise<SetupDraft | null> {
  const messages = messagesFor(language).setup;
  const has = (file: string): boolean => snapshot.file(file) !== undefined;
  const toml: TomlFacts =
    snapshot.file(PYPROJECT)?.kind === 'text'
      ? readToml(await snapshot.readLines(PYPROJECT))
      : { tables: new Map(), strings: new Map() };

  const steps: DraftStep[] = [];
  const claimId = (id: string): string => `setup:${id}`;
  const install = (command: string, text: string, evidence: Evidence, note?: string): void => {
    steps.push({
      id: 'install',
      kind: 'install',
      title: messages.title('install'),
      command,
      ...(note !== undefined ? { note } : {}),
      claim: { id: claimId('install'), text, source: 'static', evidence: [evidence] },
    });
  };

  // How the project can be installed as a package: what `pip install -e .` needs.
  const buildTable = toml.tables.get('build-system');
  let project: Evidence | undefined;
  if (buildTable !== undefined) {
    project = at(PYPROJECT, buildTable);
  } else if (has('setup.py')) {
    project = { file: 'setup.py' };
  } else if (has('setup.cfg')) {
    project = { file: 'setup.cfg' };
  }

  let tool: PythonTool;
  const poetryTable = toml.tables.get('tool.poetry');
  if (has('uv.lock')) {
    tool = 'uv';
    install('uv sync', messages.pythonInstallClaim('uv sync', 'uv', 'lockfile', 'uv.lock'), { file: 'uv.lock' });
  } else if (has('poetry.lock')) {
    tool = 'poetry';
    install('poetry install', messages.pythonInstallClaim('poetry install', 'Poetry', 'lockfile', 'poetry.lock'), { file: 'poetry.lock' });
  } else if (poetryTable !== undefined) {
    tool = 'poetry';
    install('poetry install', messages.pythonInstallClaim('poetry install', 'Poetry', 'table', PYPROJECT), at(PYPROJECT, poetryTable));
  } else if (has('pdm.lock')) {
    tool = 'pdm';
    install('pdm install', messages.pythonInstallClaim('pdm install', 'PDM', 'lockfile', 'pdm.lock'), { file: 'pdm.lock' });
  } else if (has('Pipfile.lock') || has('Pipfile')) {
    tool = 'pipenv';
    const file = has('Pipfile') ? 'Pipfile' : 'Pipfile.lock';
    install('pipenv install', messages.pythonInstallClaim('pipenv install', 'Pipenv', 'file', file), { file });
  } else if (has(REQUIREMENTS)) {
    tool = 'pip';
    const command = `pip install -r ${REQUIREMENTS}`;
    install(command, messages.pythonInstallClaim(command, 'pip', 'requirements', REQUIREMENTS), { file: REQUIREMENTS }, messages.venvNote());
    if (project) {
      steps.push({
        id: 'install-project',
        kind: 'install',
        title: messages.title('install', 'project'),
        command: 'pip install -e .',
        claim: {
          id: claimId('install-project'),
          text: messages.pythonInstallClaim('pip install -e .', 'pip', 'project', project.file),
          source: 'static',
          evidence: [project],
        },
      });
    }
  } else if (project) {
    tool = 'pip';
    install('pip install -e .', messages.pythonInstallClaim('pip install -e .', 'pip', 'project', project.file), project, messages.venvNote());
  } else {
    return null;
  }

  // Django's entry point, when the file really is one.
  const django = await lineMatching(snapshot, 'manage.py', /\bdjango\b/);
  if (django !== undefined) {
    steps.push({
      id: 'start',
      kind: 'start',
      title: messages.title('start', 'dev'),
      command: `${RUN_PREFIX[tool]}python manage.py runserver`,
      claim: { id: claimId('start'), text: messages.djangoClaim('manage.py'), source: 'static', evidence: [at('manage.py', django)] },
    });
  }

  // pytest, when the repository configures it.
  let pytest: Evidence | undefined;
  const pytestTable = toml.tables.get('tool.pytest.ini_options');
  const toxLine = await lineMatching(snapshot, 'tox.ini', /^\s*\[pytest\]/);
  const cfgLine = await lineMatching(snapshot, 'setup.cfg', /^\s*\[tool:pytest\]/);
  if (has('pytest.ini')) {
    pytest = { file: 'pytest.ini' };
  } else if (pytestTable !== undefined) {
    pytest = at(PYPROJECT, pytestTable);
  } else if (toxLine !== undefined) {
    pytest = at('tox.ini', toxLine);
  } else if (cfgLine !== undefined) {
    pytest = at('setup.cfg', cfgLine);
  } else {
    const conftest = ['conftest.py', 'tests/conftest.py'].find(has);
    if (conftest !== undefined) {
      pytest = { file: conftest };
    }
  }
  if (pytest) {
    steps.push({
      id: 'test',
      kind: 'test',
      title: messages.title('test'),
      command: `${RUN_PREFIX[tool]}pytest`,
      claim: { id: claimId('test'), text: messages.pytestClaim(pytest.file), source: 'static', evidence: [pytest] },
    });
  }

  // The Python version: a version file says it exactly, the project metadata gives a range.
  let pythonRequirement: string | undefined;
  if (snapshot.file('.python-version')?.kind === 'text') {
    const first = (await snapshot.readLines('.python-version'))[0]?.trim() ?? '';
    if (/^\d+(?:\.\d+)*$/.test(first)) {
      pythonRequirement = first;
    }
  }
  pythonRequirement ??= toml.strings.get('project.requires-python')?.value ?? toml.strings.get('tool.poetry.dependencies.python')?.value;

  return {
    ecosystem: 'python',
    packageManager: tool,
    ...(pythonRequirement !== undefined && pythonRequirement !== '' ? { pythonRequirement } : {}),
    steps,
  };
}
