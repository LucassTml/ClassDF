// Loaded before the app in tests: separate profile, off-screen window, scripted file dialogs.
const { app, dialog, BrowserWindow, shell, clipboard } = require('electron'), http = require('http')
app.setPath('userData', process.env.CLASSDF_TEST_DATA); app.commandLine.appendSwitch('disable-renderer-backgrounding'); app.commandLine.appendSwitch('disable-background-timer-throttling'); app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
// A pretend clipboard with Electron's own shape, so tests never touch the real one. test/e2e/linux.mjs uses the real thing.
let clip = '', items = []; const { ClipboardItem, nativeImage } = require('electron'); for (const k of ['read', 'write', 'readText', 'writeText']) if (typeof clipboard[k] !== 'function') throw new Error('clipboard.' + k + ' no longer exists')
clipboard.writeText = async t => { clip = t; items = [] }; clipboard.readText = async () => /^image:/.test(clip) ? '' : clip; clipboard.read = async () => items
clipboard.write = async l => { items = l; clip = 'image:' + nativeImage.createFromBuffer(Buffer.from(await (await l[0].getType('image/png')).arrayBuffer())).getSize().width }; void ClipboardItem
const q = { open: [], save: [] }, log = []
dialog.showOpenDialog = async () => { const f = q.open.shift(); log.push(['open', f]); return { canceled: !f, filePaths: f || [] } }
dialog.showSaveDialog = async (_, o) => { const f = q.save.shift(); log.push(['save', f, o.defaultPath]); return { canceled: !f, filePath: f } }
shell.openExternal = async u => { log.push(['external', u]) }; shell.showItemInFolder = p => { log.push(['reveal', p]) }
BrowserWindow.prototype.show = function () { this.setBounds({ x: -5000, y: 0, width: 1360, height: 860 }); this.showInactive() }
BrowserWindow.prototype.setFullScreen = function () { }
http.createServer((r, s) => { const u = new URL(r.url, 'http://x'); if (u.pathname === '/q') q[u.searchParams.get('k')].push(JSON.parse(u.searchParams.get('v'))); s.end(JSON.stringify({ log, clip })) }).listen(+process.env.CLASSDF_TEST_PORT, '127.0.0.1')
// Printing goes to a PDF we can inspect instead of the system dialog.
app.on('web-contents-created', (_, wc) => { wc.print = (o, cb) => wc.printToPDF({ preferCSSPageSize: true, printBackground: true }).then(b => { log.push(['print', (b.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length]); cb(true) }) })
