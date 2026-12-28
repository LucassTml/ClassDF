import { build } from 'esbuild'
import fs from 'node:fs'
const out = 'app', ui = out + '/ui', dev = process.argv.includes('--dev')
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(ui + '/tess/core', { recursive: true }); fs.mkdirSync(ui + '/tess/lang', { recursive: true })
// MathJax looks up its own version with eval, which the app's security policy forbids. The version is known here.
const noEval = { name: 'no-eval', setup(b) { b.onLoad({ filter: /mathjax-full[\\/]js[\\/]components[\\/]version\.js$/ }, () => ({ contents: 'exports.VERSION = "3.2.1"', loader: 'js' })) } }
const web = { bundle: true, format: 'esm', target: 'chrome130', minify: !dev, sourcemap: dev ? 'inline' : false, legalComments: 'none', logLevel: 'warning', define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' } }
await Promise.all([
  build({ ...web, entryPoints: ['src/ui/app.jsx'], outdir: ui, splitting: true, plugins: [noEval], chunkNames: 'part-[hash]', jsx: 'automatic', jsxImportSource: 'preact' }),
  build({ ...web, entryPoints: ['src/worker.js'], outfile: ui + '/worker.js', external: ['node:*', 'fs', 'module', 'path', 'url'] }),
  build({ ...web, entryPoints: ['src/ui/app.css'], outfile: ui + '/app.css', external: ['/fonts/*'] }),
  build({ bundle: true, platform: 'node', format: 'cjs', target: 'node22', minify: !dev, logLevel: 'warning', legalComments: 'none', external: ['electron'], entryPoints: ['electron/main.cjs', 'electron/preload.cjs'], outdir: out, outExtension: { '.js': '.cjs' } })
])
const cp = (a, b) => fs.copyFileSync(a, ui + '/' + b), T = 'node_modules/tesseract.js-core/'
cp('src/ui/index.html', 'index.html'); cp('node_modules/mupdf/dist/mupdf-wasm.wasm', 'mupdf-wasm.wasm'); cp('node_modules/tesseract.js/dist/worker.min.js', 'tess/worker.min.js')
for (const f of fs.readdirSync(T)) if (/lstm\.wasm\.js$/.test(f)) cp(T + f, 'tess/core/' + f)
for (const l of ['eng', 'spa', 'fra', 'deu', 'por', 'ita']) cp(`node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, `tess/lang/${l}.traineddata.gz`)
fs.mkdirSync(ui + '/fonts'); for (const [a, b] of [['dancing-script', 'dancing'], ['caveat', 'caveat'], ['sacramento', 'sacramento'], ['homemade-apple', 'homemade']]) cp(`node_modules/@fontsource/${a}/files/${a}-latin-400-normal.woff2`, `fonts/${b}.woff2`)
if (fs.existsSync('build/icon.png')) cp('build/icon.png', 'icon.png')
