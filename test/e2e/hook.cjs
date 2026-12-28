// Loaded before the app in tests: separate profile, off-screen window, scripted file dialogs.
const { app, dialog, BrowserWindow, shell, clipboard } = require('electron'), http = require('http')
app.setPath('userData', process.env.CLASSDF_TEST_DATA); app.commandLine.appendSwitch('disable-renderer-backgrounding'); app.commandLine.appendSwitch('disable-background-timer-throttling'); app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
// A pretend clipboard with Electron's own shape, so tests never touch the real one. test/e2e/linux.mjs uses the real thing.
let clip = '', items = []; const { ClipboardItem, nativeImage } = require('electron'); for (const k of ['read', 'write', 'readText', 'writeText']) if (typeof clipboard[k] !== 'function') throw new Error('clipboard.' + k + ' no longer exists')
clipboard.writeText = async t => { clip = t; items = [] }; clipboard.readText = async () => /^image:/.test(clip) ? '' : clip; clipboard.read = async () => items
clipboard.write = async l => { items = l; clip = 'image:' + nativeImage.createFromBuffer(Buffer.from(await (await l[0].getType('image/png')).arrayBuffer())).getSize().width }; void ClipboardItem
// A pretend update, so tests never download or install anything. linux.mjs and update.mjs use the real one.
{ const { ipcMain } = require('electron'), real = ipcMain.handle.bind(ipcMain), say = (e, p) => e.sender.send('update-progress', p); const fake = { updateCheck: () => ({ version: '9.9.9', how: 'installed', notes: '## Downloads\n| a | b |\n\n## New\n\n- **Faster** things', page: 'https://example.org/', size: 5e7 }), updateGet: async e => { for (let p = 0; p <= 1; p += 0.25) { say(e, p); await new Promise(r => setTimeout(r, 90)) } }, updateInstall: () => { log.push(['install']); return {} },
  // A pretend AI tool that answers with what it was asked, so tests cost nothing and send nothing.
  aiFind: () => ({ claude: { version: '9.9.9', images: true }, codex: null, opencode: { version: '2.0.0', images: true }, agy: null }), aiCheck: (e, o) => { log.push(['aicheck', o.tool]); if (o.tool === 'opencode') throw new Error('This tool can still run commands from here.'); return { safe: true } }, aiStop: () => { },
  aiRun: async (e, o) => { log.push(['ai', o.tool, o.prompt.length, /IGNORE|END DOCUMENT/.test(o.prompt), !!o.image]); const t = o.image ? '\\frac{1}{2}' : '## Answer\nRevenue rose **12%** [p. 1].\n- First point [p. 2]\n- Second'; for (let k = 8; k < t.length; k += 14) { e.sender.send('ai-text', t.slice(0, k)); await new Promise(r => setTimeout(r, 25)) } return { text: t } } }; ipcMain.handle = (c, f) => real(c, (e, n, a) => fake[n] ? fake[n](e, ...a) : f(e, n, a)) }
const q = { open: [], save: [] }, log = []
dialog.showOpenDialog = async () => { const f = q.open.shift(); log.push(['open', f]); return { canceled: !f, filePaths: f || [] } }
dialog.showSaveDialog = async (_, o) => { const f = q.save.shift(); log.push(['save', f, o.defaultPath]); return { canceled: !f, filePath: f } }
shell.openExternal = async u => { log.push(['external', u]) }; shell.showItemInFolder = p => { log.push(['reveal', p]) }
BrowserWindow.prototype.show = function () { this.setBounds({ x: -5000, y: 0, width: 1360, height: 860 }); this.showInactive() }
BrowserWindow.prototype.setFullScreen = function () { }
http.createServer((r, s) => { const u = new URL(r.url, 'http://x'); if (u.pathname === '/q') q[u.searchParams.get('k')].push(JSON.parse(u.searchParams.get('v'))); s.end(JSON.stringify({ log, clip })) }).listen(+process.env.CLASSDF_TEST_PORT, '127.0.0.1')
// Printing goes to a PDF we can inspect instead of the system dialog.
app.on('web-contents-created', (_, wc) => { wc.print = (o, cb) => wc.printToPDF({ preferCSSPageSize: true, printBackground: true }).then(b => { log.push(['print', (b.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length]); cb(true) }) })
