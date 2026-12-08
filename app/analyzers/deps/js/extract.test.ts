import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractJsImports } from './extract';

/** `specifier kind start-end` for each import found. */
function imports(file: string, text: string): string[] {
  return extractJsImports(file, text.split('\n')).map(
    (ref) => `${ref.specifier} ${ref.kind} ${ref.startLine}-${ref.endLine}`,
  );
}

test('finds every form of static import and export', () => {
  const text = [
    "import a from './a';", // 1
    "import * as b from './b';", // 2
    "import { c } from './c';", // 3
    "import './d';", // 4
    "export { e } from './e';", // 5
    "export * from './f';", // 6
    "export * as g from './g';", // 7
    "import h = require('./h');", // 8
    'export const local = 1;', // 9
    'export { local as alias };', // 10
  ].join('\n');
  assert.deepEqual(imports('m.ts', text), [
    './a import 1-1',
    './b import 2-2',
    './c import 3-3',
    './d import 4-4',
    './e export 5-5',
    './f export 6-6',
    './g export 7-7',
    './h require 8-8',
  ]);
});

test('tells type-only imports from the rest', () => {
  const text = [
    "import type { A } from './a';", // 1
    "import { type B, type C } from './b';", // 2
    "import { type D, e } from './c';", // 3
    "export type { F } from './d';", // 4
    "import type G = require('./e');", // 5
    "let h: import('./f').H;", // 6
    "import {} from './g';", // 7
  ].join('\n');
  assert.deepEqual(imports('m.ts', text), [
    './a type 1-1',
    './b type 2-2',
    './c import 3-3',
    './d type 4-4',
    './e type 5-5',
    './f type 6-6',
    './g import 7-7',
  ]);
});

test('finds require() and import() anywhere in the code', () => {
  const text = [
    "const a = require('./a');", // 1
    'function load() {', // 2
    "  if (flag) { return require('./b'); }", // 3
    "  return import('./c').then((m) => m.default);", // 4
    '}', // 5
    'const d = await import(`./d`);', // 6
    "const { e } = require('./e'), f = require('./f');", // 7
  ].join('\n');
  assert.deepEqual(imports('m.js', text), [
    './a require 1-1',
    './b require 3-3',
    './c dynamic 4-4',
    './d dynamic 6-6',
    './e require 7-7',
    './f require 7-7',
  ]);
});

test('is not fooled by text that only looks like an import', () => {
  const text = [
    "const s = \"import x from './string'\";", // 1
    "// import y from './comment';", // 2
    "/* require('./block-comment') */", // 3
    "const t = `require('./template')`;", // 4
    "const u = import.meta.url;", // 5
    "obj.require('./method');", // 6
    "require(name);", // 7
    "require('./two', 'arguments');", // 8
    'import(`./${name}`);', // 9
    "const re = /import('.\\/regex')/;", // 10
    "require('');", // 11
  ].join('\n');
  assert.deepEqual(imports('m.js', text), []);
});

test('cites the whole statement, or only the line of the module name when it is long', () => {
  const short = ['import {', '  a,', '  b,', "} from './short';"].join('\n');
  assert.deepEqual(imports('m.ts', short), ['./short import 1-4']);

  const tenLines = ['import {', ...Array.from({ length: 8 }, (_, i) => `  n${i},`), "} from './ten';"].join('\n');
  assert.deepEqual(imports('m.ts', tenLines), ['./ten import 1-10']);

  const elevenLines = ['import {', ...Array.from({ length: 9 }, (_, i) => `  n${i},`), "} from './eleven';"].join('\n');
  assert.deepEqual(imports('m.ts', elevenLines), ['./eleven import 11-11']);

  // A comment above the statement is not part of it.
  const commented = ['/**', ' * Docs.', ' */', "import a from './a';"].join('\n');
  assert.deepEqual(imports('m.ts', commented), ['./a import 4-4']);
});

test('parses each file as the language its extension says', () => {
  // A type assertion in .ts, JSX in .tsx and .jsx: each would be misread as the other.
  assert.deepEqual(imports('m.ts', "const x = <T>value;\nimport a from './a';"), ['./a import 2-2']);
  assert.deepEqual(imports('m.tsx', "const x = <div>{require('./a')}</div>;"), ['./a require 1-1']);
  assert.deepEqual(imports('m.jsx', "const x = <div>{require('./a')}</div>;"), ['./a require 1-1']);
  assert.deepEqual(imports('m.mts', "import type { A } from './a.mjs';"), ['./a.mjs type 1-1']);
  assert.deepEqual(imports('m.cjs', "module.exports = require('./a.cjs');"), ['./a.cjs require 1-1']);
});

test('counts lines by \\n alone, as the snapshot does', () => {
  // U+2028 and a lone \r are line breaks to the TypeScript parser, not to the snapshot.
  const text = ["const s = 'a\u2028b';", "const r = 1;\rconst q = 2;", "import a from './a';"].join('\n');
  assert.deepEqual(imports('m.js', text), ['./a import 3-3']);
});

test('reads the script blocks of a Vue file, with line numbers of the whole file', () => {
  const text = [
    '<template>', // 1
    '  <div>import x from "./template"</div>', // 2
    '</template>', // 3
    '', // 4
    '<script lang="ts">', // 5
    "import type { A } from './a';", // 6
    '</script>', // 7
    '', // 8
    '<script setup lang="ts" generic="T extends Record<string, unknown>">', // 9
    "import b from './b.vue';", // 10
    "const c = await import('./c');", // 11
    'const cast = <T>value;', // 12
    '</script>', // 13
    '', // 14
    '<style>', // 15
    "@import './style.css';", // 16
    '</style>', // 17
  ].join('\n');
  assert.deepEqual(imports('App.vue', text), ['./a type 6-6', './b.vue import 10-10', './c dynamic 11-11']);
});

test('reads plain and JSX script blocks of a Vue file, and scripts in another file', () => {
  assert.deepEqual(imports('A.vue', "<script>\nconst a = require('./a');\n</script>"), ['./a require 2-2']);
  assert.deepEqual(
    imports('B.vue', '<script lang="tsx">\nconst x = <div>{require(\'./a\')}</div>;\n</script>'),
    ['./a require 2-2'],
  );
  assert.deepEqual(imports('C.vue', '<template/>\n<script src="./logic.ts"></script>'), ['./logic.ts import 2-2']);
  assert.deepEqual(imports('D.vue', "<script>import a from './a';</script>"), ['./a import 1-1']);
  assert.deepEqual(imports('E.vue', '<template><p>no script</p></template>'), []);
});

test('a file with syntax errors yields what can be read, and never throws', () => {
  assert.deepEqual(imports('m.ts', "import a from './a';\nconst = ;\n}}}\nimport b from './b';"), [
    './a import 1-1',
    './b import 4-4',
  ]);
  assert.deepEqual(imports('m.js', ''), []);
  assert.deepEqual(imports('m.js', '\u0000\u0001 not code at all {{{'), []);
});
