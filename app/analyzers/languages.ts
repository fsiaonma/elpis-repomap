import type { LanguageType } from '../evidence/types';

export interface LanguageInfo {
  name: string;
  type: LanguageType;
}

const BY_EXTENSION: Record<string, LanguageInfo> = {};
const BY_FILE_NAME: Record<string, LanguageInfo> = {};

function register(name: string, type: LanguageType, extensions: string[], fileNames: string[] = []): void {
  for (const extension of extensions) {
    BY_EXTENSION[extension] = { name, type };
  }
  for (const fileName of fileNames) {
    BY_FILE_NAME[fileName] = { name, type };
  }
}

register('JavaScript', 'programming', ['.js', '.mjs', '.cjs', '.jsx']);
register('TypeScript', 'programming', ['.ts', '.mts', '.cts', '.tsx']);
register('Vue', 'programming', ['.vue']);
register('Svelte', 'programming', ['.svelte']);
register('Astro', 'programming', ['.astro']);
register('Python', 'programming', ['.py', '.pyi']);
register('Go', 'programming', ['.go']);
register('Rust', 'programming', ['.rs']);
register('Java', 'programming', ['.java']);
register('Kotlin', 'programming', ['.kt', '.kts']);
register('Scala', 'programming', ['.scala']);
register('Groovy', 'programming', ['.groovy', '.gradle']);
register('Ruby', 'programming', ['.rb'], ['rakefile', 'gemfile']);
register('PHP', 'programming', ['.php']);
register('C#', 'programming', ['.cs']);
register('C', 'programming', ['.c', '.h']);
register('C++', 'programming', ['.cc', '.cpp', '.cxx', '.hpp', '.hh', '.hxx']);
register('Objective-C', 'programming', ['.m', '.mm']);
register('Swift', 'programming', ['.swift']);
register('Dart', 'programming', ['.dart']);
register('Lua', 'programming', ['.lua']);
register('Perl', 'programming', ['.pl', '.pm']);
register('R', 'programming', ['.r']);
register('Elixir', 'programming', ['.ex', '.exs']);
register('Erlang', 'programming', ['.erl']);
register('Haskell', 'programming', ['.hs']);
register('Clojure', 'programming', ['.clj', '.cljs', '.cljc']);
register('Zig', 'programming', ['.zig']);
register('Shell', 'programming', ['.sh', '.bash', '.zsh', '.fish']);
register('PowerShell', 'programming', ['.ps1']);
register('Batchfile', 'programming', ['.bat', '.cmd']);
register('SQL', 'programming', ['.sql']);
register('Dockerfile', 'programming', ['.dockerfile'], ['dockerfile']);
register('Makefile', 'programming', ['.mk'], ['makefile']);
register('CMake', 'programming', ['.cmake'], ['cmakelists.txt']);

register('HTML', 'markup', ['.html', '.htm']);
register('CSS', 'markup', ['.css']);
register('Sass', 'markup', ['.scss', '.sass']);
register('Less', 'markup', ['.less']);
register('Stylus', 'markup', ['.styl']);

register('JSON', 'data', ['.json', '.jsonc', '.json5']);
register('YAML', 'data', ['.yml', '.yaml']);
register('TOML', 'data', ['.toml']);
register('XML', 'data', ['.xml']);
register('SVG', 'data', ['.svg']);
register('GraphQL', 'data', ['.graphql', '.gql']);
register('Protocol Buffers', 'data', ['.proto']);
register('CSV', 'data', ['.csv']);

register('Markdown', 'prose', ['.md', '.mdx', '.markdown']);
register('reStructuredText', 'prose', ['.rst']);
register('Text', 'prose', ['.txt']);

/** The language of a file, by its name alone. Undefined when not recognised. */
export function languageOf(relativePath: string): LanguageInfo | undefined {
  const name = relativePath.slice(relativePath.lastIndexOf('/') + 1).toLowerCase();
  const byName = BY_FILE_NAME[name];
  if (byName) {
    return byName;
  }
  // "Dockerfile.dev", "Dockerfile.prod".
  if (name.startsWith('dockerfile.')) {
    return BY_FILE_NAME['dockerfile'];
  }
  const dot = name.lastIndexOf('.');
  return dot > 0 ? BY_EXTENSION[name.slice(dot)] : undefined;
}
