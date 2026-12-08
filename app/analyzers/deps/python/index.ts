import type { ImportRef, LanguageAdapter } from '../adapter';
import { parsePythonImports } from './extract';
import { PythonResolver } from './resolve';

const HANDLED = /\.pyi?$/i;

export const pythonAdapter: LanguageAdapter = {
  id: 'python',
  label: 'Python',
  handles: (relativePath) => HANDLED.test(relativePath),
  async prepare(snapshot) {
    const resolver = await PythonResolver.create(snapshot);
    return {
      extract(relativePath, lines) {
        const refs: ImportRef[] = [];
        const add = (specifier: string, item: { kind: ImportRef['kind']; startLine: number; endLine: number }): void => {
          // `from m import a, b` names one module once.
          if (!refs.some((ref) => ref.specifier === specifier && ref.startLine === item.startLine)) {
            refs.push({ specifier, kind: item.kind, startLine: item.startLine, endLine: item.endLine });
          }
        };

        for (const item of parsePythonImports(lines)) {
          const base = `${'.'.repeat(item.level)}${item.module}`;
          if (item.names === undefined) {
            add(base, item);
            continue;
          }
          // `from pkg import x`: x is a module of the package, or a name defined in it.
          let needsBase = false;
          for (const name of item.names) {
            const submodule = item.module === '' ? `${base}${name}` : `${base}.${name}`;
            if (name !== '*' && resolver.exact(relativePath, submodule) !== undefined) {
              add(submodule, item);
            } else {
              needsBase = true;
            }
          }
          if (needsBase) {
            add(base, item);
          }
        }
        return refs;
      },
      resolve: (fromPath, specifier) => resolver.resolve(fromPath, specifier),
    };
  },
};
