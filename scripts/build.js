import { build } from 'esbuild';
import { readFileSync, copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

mkdirSync('dist', { recursive: true });
const js = readFileSync('src/glass.js', 'utf8').replace(
  /\x60#version 300 es[\s\S]*?\x60/g,
  (source) => {
    // Keep the version directive on its own line. Preserve token boundaries.
    const body = source
      .slice(source.indexOf('\n') + 1, -1)
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\s+/g, ' ')
      .replace(/ *([{}(),=*;]) */g, '$1');
    return '`#version 300 es\n' + body + '`';
  },
);
await build({
  entryPoints: {
    index: 'src/index.js',
    lite: 'src/lite.js',
    style: 'src/glass.css',
  },
  outdir: 'dist',
  format: 'esm',
  target: 'es2020',
  bundle: true,
  splitting: true,
  minify: true,
  chunkNames: '[name]',
  legalComments: 'none',
  plugins: [
    {
      name: 'compact-shaders',
      setup(b) {
        b.onLoad({ filter: /[\\/]glass\.js$/ }, () => ({
          contents: js,
          loader: 'js',
        }));
      },
    },
  ],
});
for (const name of ['index', 'lite'])
  copyFileSync('src/' + name + '.d.ts', 'dist/' + name + '.d.ts');
for (const name of readdirSync('dist').filter((n) => /\.(css|js)$/.test(n))) {
  const bytes = readFileSync('dist/' + name);
  console.log(
    name,
    bytes.length,
    'bytes,',
    gzipSync(bytes, { level: 9 }).length,
    'gzip',
  );
}
