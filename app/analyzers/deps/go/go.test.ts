import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readGoMod } from './index';
import { parseGo } from './parse';

const parse = (source: string) => parseGo(source.split('\n'));

test('imports in their forms, with their aliases and lines', () => {
  const file = parse(['package main', '', 'import "fmt"', 'import (', '\tst "example.com/x/store"', '\t_ "example.com/x/reg"', '\t. "example.com/x/dot"', '\t// "commented/out"', ')'].join('\n'));
  assert.equal(file.pkg, 'main');
  assert.deepEqual(
    file.imports.map((item) => `${item.alias ?? ''} ${item.path} @${item.line}`),
    [' fmt @3', 'st example.com/x/store @5', '_ example.com/x/reg @6', '. example.com/x/dot @7'],
  );
});

test('top-level names: functions, types, variables and constants, single and grouped; not methods, not init', () => {
  const file = parse(
    [
      'package p',
      'func Open[T any](x T) {}',
      'func (s *S) Method() {}',
      'func init() {}',
      'type S struct {',
      '\tName string',
      '}',
      'type (',
      '\tA int',
      '\tB = A',
      ')',
      'var x, y = 1, 2',
      'const (',
      '\tC1 = iota',
      '\tC2',
      '\tlong = f(',
      '\t\tnotAName,',
      '\t)',
      ')',
    ].join('\n'),
  );
  assert.deepEqual([...file.decls.keys()].sort(), ['A', 'B', 'C1', 'C2', 'Open', 'S', 'long', 'x', 'y']);
  assert.equal(file.hasInit, true);
  assert.deepEqual([...(file.declaring.get(5) ?? [])], ['Name']);
});

test('names declared inside functions hide top-level names; comments and strings hold no names', () => {
  const file = parse(['package p', 'func f(ctx context.Context, a, b int) (n int, err error) {', '\tcount := 1', '\tvar total int', '\t// Hidden()', '\ts := "Hidden()"', '}'].join('\n'));
  for (const name of ['ctx', 'a', 'b', 'n', 'err', 'count', 'total', 's']) assert.ok(file.locals.has(name), name);
  assert.equal(file.bare.join('\n').includes('Hidden'), false);
});

test('go.mod: the module, what it requires, and modules replaced by local directories', () => {
  const read = readGoMod(
    ['module example.com/app // the app', '', 'require github.com/a/b v1.0.0', 'require (', '\tgolang.org/x/sync v0.7.0 // indirect', ')', 'replace example.com/lib => ../lib', 'replace (', '\texample.com/far v1.0.0 => ../../outside', ')'],
    'svc',
  );
  assert.deepEqual(read.modules, [
    { path: 'example.com/app', dir: 'svc' },
    { path: 'example.com/lib', dir: 'lib' },
  ]);
  assert.deepEqual(read.requires, ['github.com/a/b', 'golang.org/x/sync']);
});
