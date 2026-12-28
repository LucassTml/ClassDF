// Runs every suite, three app instances at a time.
import { spawn } from 'node:child_process'; import fs from 'node:fs'
const only = process.argv.slice(2), list = only.length ? only : ['write', 'study', 'math', 'pens', 'files', 'held', 'keys', 'review', 'ink2', 'ink', 'convert2', 'convert', 'protect', 'markup', 'pages', 'edit', 'markup2', 'pages2', 'edit2', 'misc']; let bad = 0
const run = n => new Promise(r => { const p = spawn(process.execPath, [`${import.meta.dirname}/${n}.mjs`], { stdio: ['ignore', 'pipe', 'inherit'] }); let o = ''; p.stdout.on('data', d => o += d); p.on('close', c => { if (c) bad++; process.stdout.write(o); r() }) })
await Promise.all([0, 1, 2].map(async () => { while (list.length) await run(list.shift()) })); process.exit(bad ? 1 : 0); void fs
