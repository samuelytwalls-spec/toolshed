// Builds dist/toolshed.html: the whole app (every tool, styles, icon, pdf-lib) in one file that works
// when opened straight from disk. Usage: node scripts/build-single.mjs [out.html]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { progress } from './progress.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || join(root, 'dist/toolshed.html'));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const bar = progress(5, 'build');

// 1. Bundle every module reachable from js/app.js into one script.
const res = await build({
  entryPoints: [join(root, 'js/app.js')], bundle: true, format: 'iife', minify: true, write: false,
  target: ['chrome110', 'firefox115', 'safari16'], legalComments: 'none', logLevel: 'error',
});
// A literal "</script" inside the code would end the inline <script> element early.
const js = res.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1');
bar.tick('bundled scripts');

// 2. Styles and icon inline.
const css = await readFile(join(root, 'css/style.css'), 'utf8');
const icon = 'data:image/svg+xml;base64,' + (await readFile(join(root, 'icon.svg'))).toString('base64');
bar.tick('styles and icon');

// 3. Rewrite the page: inline everything, and allow exactly this script by hash in the CSP.
let html = await readFile(join(root, 'index.html'), 'utf8');
const hash = createHash('sha256').update(js).digest('base64');
const swap = (from, to) => { if (!html.includes(from)) throw new Error('index.html changed: cannot find ' + from); html = html.replace(from, () => to); };
swap(`script-src 'self'`, `script-src 'sha256-${hash}'`);
swap('<link rel="icon" href="icon.svg" type="image/svg+xml">', `<link rel="icon" href="${icon}" type="image/svg+xml">`);
swap('<link rel="manifest" href="manifest.webmanifest">\n', '');
swap('<link rel="stylesheet" href="css/style.css">', `<style>\n${css}</style>`);
swap('<img src="icon.svg"', `<img src="${icon}"`);
swap('<html lang="en">', `<html lang="en" data-single-file="${pkg.version}">`);
swap('<script type="module" src="js/app.js"></script>', `<script>${js}</script>`);
bar.tick('inlined page');

// 4. Write it.
await mkdir(dirname(out), { recursive: true });
await writeFile(out, html);
bar.tick('written');

// 5. Sanity checks: nothing may still point at a separate file of the app.
const leftovers = [...html.matchAll(/(?:src|href)="(?!data:|#|https?:|mailto:)([^"]+\.(?:js|css|svg|webmanifest))"/g)].map(m => m[1]);
if (leftovers.length) throw new Error('external references left: ' + leftovers.join(', '));
bar.tick('checked');
bar.done();
console.log(`${out} — ${(html.length / 1024).toFixed(0)} KB, Toolshed ${pkg.version}`);
