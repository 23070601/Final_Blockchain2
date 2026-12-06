// Offline-capable production build (no Vite needed): esbuild bundles the React app and the Tailwind v4
// compiler turns the classes used in src/ into one CSS file. Output goes to dist/ and is served by the backend (STATIC_DIR).
import { build } from 'esbuild';
import { compile } from 'tailwindcss';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/main.jsx')], bundle: true, minify: true, format: 'esm', target: 'es2020', jsx: 'automatic',
  outfile: path.join(dist, 'assets/app.js'), loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
  nodePaths: process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter) : []
});

const twPkg = path.dirname(require.resolve('tailwindcss/package.json'));
const input = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const compiler = await compile(input, {
  base: root,
  loadStylesheet: async (id, base) => {
    const file = id === 'tailwindcss' ? path.join(twPkg, 'index.css') : id.startsWith('tailwindcss/') ? path.join(twPkg, id.slice('tailwindcss/'.length) + (id.endsWith('.css') ? '' : '.css')) : path.resolve(base, id);
    return { path: file, base: path.dirname(file), content: fs.readFileSync(file, 'utf8') };
  }
});
const candidates = new Set();
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(jsx?|html)$/.test(e.name)) for (const t of fs.readFileSync(p, 'utf8').split(/[^A-Za-z0-9_\-:\/\.\[\]%#()!@,=&>*+~]+/)) if (t) candidates.add(t);
  }
};
walk(path.join(root, 'src'));
fs.writeFileSync(path.join(dist, 'assets/app.css'), compiler.build([...candidates]));

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace('<script type="module" src="/src/main.jsx"></script>', '<link rel="stylesheet" href="/assets/app.css" />\n    <script type="module" src="/assets/app.js"></script>');
fs.writeFileSync(path.join(dist, 'index.html'), html);
const kb = (f) => (fs.statSync(path.join(dist, f)).size / 1024).toFixed(0) + ' KB';
console.log(`Built dist/: app.js ${kb('assets/app.js')}, app.css ${kb('assets/app.css')}`);
