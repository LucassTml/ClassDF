// Builds the website into docs/, which GitHub Pages serves. The demos on it run the app's own code.
import { build } from 'esbuild'; import fs from 'node:fs'
const v = JSON.parse(fs.readFileSync('package.json')).version, F = 'node_modules/@fontsource'
await build({ entryPoints: ['site/main.js'], bundle: true, format: 'esm', minify: true, target: 'es2022', legalComments: 'none', outfile: 'docs/site.js', define: { VERSION: JSON.stringify(v) } })
await build({ entryPoints: ['site/site.css'], bundle: true, minify: true, outfile: 'docs/site.css', external: ['*.woff2'] })
fs.writeFileSync('docs/index.html', fs.readFileSync('site/index.html', 'utf8').replaceAll('{version}', v)); fs.copyFileSync('build/icon.svg', 'docs/icon.svg'); fs.copyFileSync(`${F}-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2`, 'docs/familjen.woff2'); fs.copyFileSync(`${F}/caveat/files/caveat-latin-500-normal.woff2`, 'docs/caveat.woff2'); fs.writeFileSync('docs/.nojekyll', '')
