import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import glass, { glass as named } from 'relative-glass';
import lite, { surface } from 'relative-glass/lite';
test('package imports are safe during server rendering', () => {
  assert.equal(glass, named);
  for (const fn of [glass, lite, surface]) assert.equal(typeof fn, 'function');
});
test('lite excludes WebGL and the full entry defers its renderer', () => {
  const read = (f) => readFileSync('dist/' + f, 'utf8');
  for (const file of ['lite.js', 'chunk.js', 'index.js'])
    assert.doesNotMatch(read(file), /#version 300 es/);
  assert.match(read('index.js'), /import\(["']\.\/glass\.js["']\)/);
  assert.doesNotMatch(read('lite.js'), /import\(/);
  const size = (...names) =>
    names.reduce((n, f) => n + gzipSync(read(f), { level: 9 }).length, 0);
  const shared = size('chunk.js', 'style.css');
  assert.ok(shared + size('lite.js') < 4200);
  assert.match(read('index.js'), /import\(["']\.\/live\.js["']\)/);
  const initial = shared + size('index.js');
  assert.ok(initial < 8300);
  assert.ok(initial + size('glass.js') < 18100);
  assert.ok(initial + size('live.js') < 11000);
  assert.ok(initial + size('glass.js', 'paint.js') < 20800);
  const offline = readFileSync('examples/playground.html', 'utf8');
  assert.doesNotMatch(offline, /\.\.\/dist\//);
  assert.doesNotMatch(offline,/data:text\/javascript|import\s*\(/);
  assert.match(offline,/#version 300 es/);
});
