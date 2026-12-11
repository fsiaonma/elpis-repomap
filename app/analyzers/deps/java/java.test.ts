import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseJava } from './index';

test('package, imports in their forms, and the types declared at the top level', () => {
  const file = parseJava(
    [
      'package com.example.shop;',
      '',
      'import java.util.List;',
      'import static com.example.shop.Prices.round;',
      'import com.example.shop.model.*;',
      '// import com.example.commented.Out;',
      '',
      '/** class InComment {} */',
      '@interface Marker {}',
      'public class Shop {',
      '    class Inner {}',
      '    String s = "class InString";',
      '}',
      'record Pair(int a, int b) {}',
      'enum Kind { A, B }',
    ],
  );
  assert.equal(file.pkg, 'com.example.shop');
  assert.deepEqual(
    file.imports.map((item) => `${item.isStatic ? 'static ' : ''}${item.name}${item.wildcard ? '.*' : ''} @${item.line}`),
    ['java.util.List @3', 'static com.example.shop.Prices.round @4', 'com.example.shop.model.* @5'],
  );
  assert.deepEqual([...file.types].sort(), ['Kind', 'Marker', 'Pair', 'Shop']);
});

test('text blocks and characters hold no names', () => {
  const file = parseJava(['class A {', '  String t = """', '    Hidden here', '    """;', "  char c = '\"';", '  Visible v;', '}']);
  const text = file.bare.join('\n');
  assert.equal(text.includes('Hidden'), false);
  assert.equal(text.includes('Visible'), true);
});
