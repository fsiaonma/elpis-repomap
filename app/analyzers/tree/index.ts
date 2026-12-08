import type { StructureData, TreeEntry } from '../../evidence/types';
import { languageOf } from '../languages';
import { AnalyzerInput, AnalyzerOutput, compareStrings } from '../types';

/**
 * The directory tree of the snapshot, with file and line counts per
 * directory. Everything here is read from the file list; a one-line purpose
 * for each directory would be a model's inference and is added elsewhere.
 */
export function analyzeTree({ snapshot }: AnalyzerInput): AnalyzerOutput<StructureData> {
  const root: TreeEntry = { name: '', path: '', type: 'directory', files: 0, lines: 0, children: [] };
  const directories = new Map<string, TreeEntry>([['', root]]);

  const directoryFor = (path: string): TreeEntry => {
    const known = directories.get(path);
    if (known) {
      return known;
    }
    const slash = path.lastIndexOf('/');
    const parent = directoryFor(slash === -1 ? '' : path.slice(0, slash));
    const entry: TreeEntry = {
      name: path.slice(slash + 1),
      path,
      type: 'directory',
      files: 0,
      lines: 0,
      children: [],
    };
    parent.children!.push(entry);
    directories.set(path, entry);
    return entry;
  };

  let totalLines = 0;
  for (const file of snapshot.manifest.files) {
    const slash = file.path.lastIndexOf('/');
    const directoryPath = slash === -1 ? '' : file.path.slice(0, slash);
    const lines = file.lines ?? 0;

    const entry: TreeEntry = { name: file.path.slice(slash + 1), path: file.path, type: 'file', lines };
    const language = languageOf(file.path);
    if (language) {
      entry.language = language.name;
    }
    if (file.kind !== 'text') {
      entry.kind = file.kind;
    }
    directoryFor(directoryPath).children!.push(entry);

    totalLines += lines;
    // Count the file in every directory above it.
    let path = directoryPath;
    for (;;) {
      const directory = directories.get(path)!;
      directory.files! += 1;
      directory.lines += lines;
      if (path === '') {
        break;
      }
      const up = path.lastIndexOf('/');
      path = up === -1 ? '' : path.slice(0, up);
    }
  }

  for (const directory of directories.values()) {
    directory.children!.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1;
      }
      return compareStrings(a.name, b.name);
    });
  }

  return {
    status: 'ready',
    data: {
      root,
      totals: {
        directories: directories.size - 1,
        files: snapshot.manifest.files.length,
        lines: totalLines,
      },
    },
    claims: [],
    graphs: [],
  };
}
