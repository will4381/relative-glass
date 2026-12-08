// Inline a single script in each offline file. Safari can then run the
// playground without resolving nested dynamic imports from data URLs.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

for (const [input, output] of [
  ['examples/index.html', 'examples/playground.html'],
  ['tests/browser.html', 'tests/local.html'],
]) {
  const page = readFileSync(input, 'utf8');
  const script = /<script type="module">([\s\S]*?)<\/script>/;
  const result = await build({
    stdin: {
      contents: page.match(script)[1],
      resolveDir: resolve(input, '..'),
    },
    bundle: true,
    format: 'esm',
    target: 'es2020',
    supported: { 'top-level-await': true },
    minify: true,
    write: false,
    legalComments: 'none',
  });
  writeFileSync(
    output,
    page
      .replace(
        '<link rel="stylesheet" href="../dist/style.css">',
        () => '<style>' + readFileSync('dist/style.css', 'utf8') + '</style>',
      )
      .replace(
        script,
        () =>
          '<script type="module">' + result.outputFiles[0].text + '</script>',
      ),
  );
}
