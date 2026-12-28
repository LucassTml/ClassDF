// Updates from the project's GitHub releases. The interface can only say "check", "download" and "install";
// which file, from where, and whether it is genuine is decided here.
const { app, net } = require('electron'), fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn, execFileSync, execFile } = require('child_process')
const REPO = 'LucassTml/ClassDF', dir = () => path.join(app.getPath('userData'), 'updates')
let found = null, file = null

const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let k = 0; k < 3; k++) if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) > (y[k] || 0); return false }
// How this copy got here decides how it is replaced.
function kind() {
  if (!app.isPackaged) return 'source'; const home = path.dirname(process.execPath)
  if (process.platform === 'win32') return fs.existsSync(path.join(home, 'Uninstall ClassDF.exe')) ? 'installed' : 'portable'
  if (process.platform !== 'linux') return 'manual'
  try { execFileSync('pacman', ['-Qqo', process.execPath], { stdio: 'ignore' }); return 'pacman' } catch { }
  try { fs.accessSync(home, fs.constants.W_OK); fs.accessSync(process.execPath, fs.constants.W_OK); return 'folder' } catch { return 'manual' }
}
const WANT = { installed: /^ClassDF-Setup-[\d.]+\.exe$/, portable: /^ClassDF-Setup-[\d.]+\.exe$/, pacman: /^classdf-[\d.]+-\d+-x86_64\.pkg\.tar\.zst$/, folder: /^classdf-[\d.]+-linux-x64\.tar\.gz$/ }

async function check() {
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'ClassDF' }, cache: 'no-store' }).catch(() => { throw new Error('Could not reach GitHub. Check your connection and try again.') })
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub is limiting requests right now. Try again in an hour.' : `GitHub answered with an error (${r.status}).`)
  const j = await r.json(), version = String(j.tag_name || '').replace(/^v/, ''), how = kind(); found = file = null
  if (!/^\d+\.\d+\.\d+$/.test(version) || !newer(version, app.getVersion())) { fs.rm(dir(), { recursive: true, force: true }, () => { }); return null }
  const a = (j.assets || []).find(x => WANT[how]?.test(x.name)), sha = /^sha256:([0-9a-f]{64})$/.exec(a?.digest || '')?.[1], ok = a && sha && a.browser_download_url.startsWith(`https://github.com/${REPO}/releases/download/`)
  found = { version, how: ok ? how : 'manual', notes: String(j.body || '').slice(0, 6000), page: `https://github.com/${REPO}/releases/tag/v${version}`, size: a?.size || 0, name: a?.name, url: a?.browser_download_url, sha }
  return { version, how: found.how, notes: found.notes, page: found.page, size: found.size }
}

async function download(progress) {
  if (!found?.url || found.how === 'manual') throw new Error('Check for updates first.'); const to = path.join(dir(), path.basename(found.name)); await fs.promises.rm(dir(), { recursive: true, force: true }); await fs.promises.mkdir(dir(), { recursive: true })
  const r = await net.fetch(found.url).catch(() => { throw new Error('The download was interrupted. Try again.') }); if (!r.ok) throw new Error(`The download failed (${r.status}).`)
  const hash = crypto.createHash('sha256'), out = fs.createWriteStream(to); let got = 0, last = 0
  try { for await (const c of r.body) { hash.update(c); got += c.length; if (!out.write(c)) await new Promise(ok => out.once('drain', ok)); if (Date.now() - last > 100) { last = Date.now(); progress(got / (found.size || got)) } } } catch { out.destroy(); throw new Error('The download was interrupted. Try again.') }
  await new Promise((ok, no) => out.end(e => e ? no(e) : ok()))
  if (hash.digest('hex') !== found.sha) { await fs.promises.rm(to, { force: true }); throw new Error('The downloaded file does not match the published one, so it was deleted. Try again.') }
  file = to; return true
}

const run = (cmd, args) => new Promise(ok => execFile(cmd, args, { timeout: 600000 }, (e, so, se) => ok({ code: e ? e.code ?? 1 : 0, text: se })))
// Resolves to {quit}, {restart} or {command} when the person has to finish it in a terminal.
async function install() {
  if (!file || !fs.existsSync(file)) throw new Error('Download the update first.')
  if (process.platform === 'win32') {
    const silent = found.how === 'installed' && !/^[a-z]:\\program files/i.test(process.execPath) // a copy for all users needs to ask for permission
    await new Promise((ok, no) => { const p = spawn(file, found.how === 'installed' ? ['--updated', ...(silent ? ['/S'] : []), '--force-run'] : [], { detached: true, stdio: 'ignore' }); p.once('error', () => no(new Error('The installer could not be started.'))); p.once('spawn', () => { p.unref(); ok() }) }); return { quit: true }
  }
  if (found.how === 'pacman') {
    const command = `sudo pacman -U '${file.replace(/'/g, `'\\''`)}'`, r = await run('pkexec', ['pacman', '-U', '--noconfirm', file])
    if (r.code === 0) return { restart: '/usr/bin/classdf' }
    if (r.code === 126 || r.code === 127 || r.code === 'ENOENT') return { command } // no password window available, or it was dismissed
    throw new Error('pacman could not install the update. ' + String(r.text).trim().split('\n').slice(-2).join(' '))
  }
  const home = path.dirname(process.execPath), tmp = await fs.promises.mkdtemp(path.join(dir(), 'x-')), a = await run('tar', ['-xzf', file, '-C', tmp]), top = a.code === 0 && path.join(tmp, `classdf-${found.version}`)
  if (!top || !fs.existsSync(path.join(top, 'classdf'))) throw new Error('The update could not be unpacked.')
  const b = await run('cp', ['-a', '--remove-destination', top + '/.', home]); if (b.code !== 0) throw new Error('The update could not be copied into place. ' + String(b.text).trim().split('\n').pop()); return { restart: process.execPath }
}
module.exports = { check, download, install, kind }
