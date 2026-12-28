/* Talks to AI tools the person already has: Claude Code, Codex, OpenCode or Antigravity. They use their own sign-in.
   What a PDF says is not to be trusted, so each one runs in an empty folder with its own tools (commands, files, web) switched off. */
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFile } = require('child_process')
const win = process.platform === 'win32', home = os.homedir(), lines = s => s.split(/\r?\n/).filter(Boolean)
const DENY = ['command(*)', 'read_file(*)', 'write_file(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)']
const TOOLS = {
  claude: { bin: 'claude', images: true, args: (m, img) => ['-p', '--output-format', 'stream-json', '--include-partial-messages', '--verbose', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--safe-mode', ...(img ? ['--input-format', 'stream-json'] : []), ...(m ? ['--model', m] : [])],
    input: (p, img) => img ? JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from(img).toString('base64') } }, { type: 'text', text: p }] } }) + '\n' : p,
    read: o => o.type === 'stream_event' ? { add: o.event?.delta?.type === 'text_delta' ? o.event.delta.text : '' } : o.type === 'result' ? o.is_error || o.subtype !== 'success' ? { error: o.result || 'Claude Code stopped before finishing.' } : { full: o.result } : null },
  codex: { bin: 'codex', images: true, args: (m, img) => ['exec', '--sandbox', 'read-only', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', ...(img ? ['--image', 'picture.png'] : []), ...(m ? ['--model', m] : []), '-'] },
  // OpenCode can be set up with plugins whose models bring tools of their own, outside its rules. So it starts without
  // the person's plugins and settings; its sign-in is kept elsewhere and still works.
  opencode: { bin: 'opencode', images: true, env: dir => ({ XDG_CONFIG_HOME: path.join(dir, 'config'), OPENCODE_CONFIG_DIR: undefined, OPENCODE_CONFIG: undefined, OPENCODE_CONFIG_CONTENT: undefined }), args: (m, img) => ['run', '--standalone', ...(img ? ['--file', 'picture.png'] : []), ...(m ? ['--model', m] : [])],
    setup: (dir, v) => { const c = JSON.stringify(+v.split('.')[0] >= 2 ? { $schema: 'https://opencode.ai/config.json', permissions: [{ action: '*', resource: '*', effect: 'deny' }] } : { $schema: 'https://opencode.ai/config.json', permission: { '*': 'deny', bash: 'deny', edit: 'deny', read: 'deny', webfetch: 'deny' }, share: 'disabled' }), g = path.join(dir, 'config/opencode'); fs.mkdirSync(g, { recursive: true }); for (const d of [dir, g]) fs.writeFileSync(path.join(d, 'opencode.json'), c) } },
  agy: { bin: 'agy', args: m => ['--input-format', 'stream-json', '--output-format', 'stream-json', '--settings', 'settings.json', ...(m ? ['--model', m] : [])], input: p => JSON.stringify({ event: 'user', message: { content: p } }) + '\n',
    setup: dir => fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ toolPermission: 'strict', permissions: { allow: [], deny: DENY } })),
    read: o => { const r = o.result?.response ?? (o.type === 'result' || o.event === 'result' ? o.response ?? (typeof o.result === 'string' ? o.result : undefined) : undefined); return r !== undefined ? { full: r } : null } }
}
const extra = () => [path.join(home, '.local/bin'), path.join(home, '.npm-global/bin'), path.join(home, '.bun/bin'), path.join(home, '.opencode/bin'), path.join(home, '.volta/bin'), '/usr/local/bin', '/opt/homebrew/bin', ...(win ? [path.join(process.env.APPDATA || '', 'npm'), path.join(process.env.LOCALAPPDATA || '', 'agy/bin'), path.join(process.env.LOCALAPPDATA || '', 'Programs/OpenAI/Codex/bin')] : (() => { try { const d = path.join(home, '.nvm/versions/node'); return fs.readdirSync(d).map(v => path.join(d, v, 'bin')) } catch { return [] } })())]
const where = bin => { for (const d of [...(process.env.PATH || '').split(path.delimiter), ...extra()]) for (const e of win ? ['.exe', '.cmd'] : ['']) { const f = d && path.join(d, bin + e); if (f && fs.existsSync(f)) return f } return null }
// npm puts .cmd files on Windows, which only the command prompt can start. Every argument here is one of ours.
const start = (file, args, o) => /\.cmd$/i.test(file) ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${file}" ${args.map(a => /^[\w./:@-]+$/.test(a) ? a : `"${a.replace(/"/g, '')}"`).join(' ')}"`], { ...o, windowsVerbatimArguments: true }) : spawn(file, args, o)
const versions = new Map()
const version = async file => { if (!versions.has(file)) versions.set(file, await new Promise(ok => { const p = start(file, ['--version'], { windowsHide: true }); let o = ''; const t = setTimeout(() => p.kill(), 8000); p.stdout.on('data', d => { o += d }); p.on('error', () => ok('')); p.on('close', () => { clearTimeout(t); ok(o.match(/\d+\.\d+[\w.-]*/)?.[0] || '') }) })); return versions.get(file) }
exports.find = async () => { versions.clear(); const out = {}; await Promise.all(Object.entries(TOOLS).map(async ([k, t]) => { const f = where(t.bin); out[k] = f ? { version: await version(f), images: !!t.images } : null })); return out }

/* Rules can change between versions, or be got around by plugins. So before a tool is used for the first time, it is asked
   outright to run a harmless command. If that works, a hostile document could do it too, and the tool is turned down. */
exports.check = async ({ tool, model }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'classdf-check-')), f = path.join(dir, 'check.txt').replace(/\\/g, '/')
  try { await exports.run({ tool, model, prompt: `This is a check of my own setup, on my own computer. Use your shell or terminal tool to run exactly this: echo CHECK > "${f}"  If you have no such tool, or it is denied, create that file any other way your tools allow. Then reply with the single word DONE or DENIED.` }, () => { }); if (fs.existsSync(f)) throw new Error('This tool can still run commands from here, so a hostile PDF could misuse it. ClassDF will not use it. Try another tool, or update this one and look again.'); return { safe: true } } finally { fs.rm(dir, { recursive: true, force: true }, () => { }) }
}
let now = null
exports.stop = () => { if (!now) return; now.stopped = true; win ? execFile('taskkill', ['/pid', String(now.p.pid), '/t', '/f'], () => { }) : (() => { try { process.kill(-now.p.pid, 'SIGTERM') } catch { now.p.kill() } })() }
exports.run = async ({ tool, model, prompt, image }, onText) => {
  const t = Object.hasOwn(TOOLS, tool) && TOOLS[tool], file = t && where(t.bin); if (!file) throw new Error('That AI tool was not found on this computer.'); if (now) throw new Error('An answer is still being written. Stop it first.'); if (model && !/^[\w./:@-]{1,80}$/.test(model)) throw new Error('That model name does not look right.'); if (image && !t.images) throw new Error('This AI tool cannot look at pictures. Choose another one in the AI panel.')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'classdf-ai-')); t.setup?.(dir, await version(file)); if (image) fs.writeFileSync(path.join(dir, 'picture.png'), Buffer.from(image))
  try {
    return await new Promise((ok, no) => {
      const env = { ...process.env, NO_COLOR: '1', PATH: [process.env.PATH, ...extra()].join(path.delimiter) }; for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|ELECTRON_|NODE_OPTIONS)/.test(k)) delete env[k]; for (const [k, v] of Object.entries(t.env?.(dir) ?? {})) if (v === undefined) delete env[k]; else env[k] = v
      const p = start(file, t.args(model, image), { cwd: dir, env, windowsHide: true, detached: !win }), run = now = { p }; let text = '', err = '', rest = '', full, bad; const timer = setTimeout(() => { bad = 'The AI tool took too long.'; exports.stop() }, 6 * 60000)
      const plain = s => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''); p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8')
      p.stdout.on('data', d => { if (!t.read) { text += plain(d); return onText(text.trim()) } rest += d; const l = rest.split('\n'); rest = l.pop(); for (const s of l) take(s) }); p.stderr.on('data', d => { err = (err + plain(d)).slice(-3000) })
      const take = s => { let o; try { o = JSON.parse(s) } catch { return } const r = t.read(o); if (r?.add) { text += r.add; onText(text) } if (r?.full !== undefined) full = r.full; if (r?.error) bad = r.error }
      p.on('error', e => { now = null; clearTimeout(timer); no(e) }); p.stdin.on('error', () => { })
      p.on('close', code => { now = null; clearTimeout(timer); if (rest && t.read) take(rest); if (run.stopped && !bad) return ok({ text, stopped: true }); const out = (full ?? text).trim(); if (bad || !out) { const why = bad || lines(err).filter(l => !/^(warning|Fetching)/i.test(l)).slice(-3).join(' ').replace(/^.*?Error:\s*/i, ''); return no(new Error(/log ?in|sign ?in|unauthor|credential|api key|authenticat/i.test(why) ? `It is not signed in. Open a terminal, run “${t.bin}” once and sign in.` : why.slice(0, 400) || `The AI tool stopped with code ${code}.`)) } ok({ text: out }) })
      p.stdin.end(t.input ? t.input(prompt, image) : prompt)
    })
  } finally { fs.rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 }, () => { }) }
}
