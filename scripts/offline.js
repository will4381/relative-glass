// Inline the same built modules so the example can also open from file://.
import { readFileSync, writeFileSync } from 'node:fs';
const read = (p) => readFileSync(p, 'utf8');
const moduleURL = (name) =>
  'data:text/javascript;base64,' +
  Buffer.from(
    read('dist/' + name + '.js').replace(
      /\.\/(chunk|glass|live)\.js/g,
      (_, dep) => moduleURL(dep),
    ),
  ).toString('base64');
for (const [input, output] of [
  ['examples/index.html', 'examples/playground.html'],
  ['tests/browser.html', 'tests/local.html'],
]) {
  const page = read(input)
    .replace(
      '<link rel="stylesheet" href="../dist/style.css">',
      () => '<style>' + read('dist/style.css') + '</style>',
    )
    .replace(/\.\.\/dist\/(index|lite)\.js/g, (_, name) => moduleURL(name));
  writeFileSync(output, page);
}
