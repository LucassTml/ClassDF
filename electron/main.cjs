const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, nativeTheme, session, Menu, clipboard, ClipboardItem } = require('electron')
const fs = require('fs'), fsp = fs.promises, path = require('path'), os = require('os'), { pathToFileURL } = require('url'), { execFile } = require('child_process'), crypto = require('crypto')
const fonts = require('./fonts.cjs'), sig = new Proxy({}, { get: (_, k) => require('./sign.cjs')[k] }), updates = require('./update.cjs')

const UI = path.join(__dirname, 'ui'), ai = () => require('./ai.cjs')
app.on('will-quit', () => ai().stop())
protocol.registerSchemesAsPrivileged([{ scheme: 'classdf', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true, stream: true } }])
app.commandLine.appendSwitch('js-flags', '--expose-gc') // lets the interface return memory when it goes quiet
const tidy = (() => { let t = 0; require('v8').setFlagsFromString('--expose-gc'); const gc = require('vm').runInNewContext('gc'); return () => { clearTimeout(t); t = setTimeout(gc, 1500) } })()
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-speech-dispatcher') // system voices for Read aloud
if (!app.requestSingleInstanceLock()) app.quit()
const OPENABLE = /\.(pdf|classdf|png|jpe?g|webp|gif|bmp|tiff?|svg|epub|cbz|fb2|txt|md|html?|docx?|rtf|odt|xlsx?|ods|csv|pptx?|odp|xopp|xoj)$/i
let win, ready = false, pending = [], allowClose = false
const pdfArgs = argv => argv.slice(1).filter(a => !a.startsWith('-') && OPENABLE.test(a) && fs.existsSync(a) && fs.statSync(a).isFile())

// First start under the new name: bring over settings from when the app was called Folio. The old folder is left alone.
{ const now = app.getPath('userData'), was = path.join(path.dirname(now), 'Folio', 'settings.json'), to = path.join(now, 'settings.json'); if (!process.env.CLASSDF_TEST_DATA && path.basename(now) === 'ClassDF' && !fs.existsSync(to) && fs.existsSync(was)) try { fs.mkdirSync(now, { recursive: true }); fs.copyFileSync(was, to) } catch { } }
// Settings live in memory and reach the disk shortly after they change, so dragging a slider is not a hundred writes.
const store = { v: null, t: 0, file: () => path.join(app.getPath('userData'), 'settings.json'), get() { if (!this.v) try { this.v = JSON.parse(fs.readFileSync(this.file(), 'utf8')) } catch { this.v = {} } return this.v }, set(p) { this.v = { ...this.get(), ...p }; this.t ||= setTimeout(() => this.flush(), 300); return this.v }, flush() { if (!this.t) return; clearTimeout(this.t); this.t = 0; try { const f = this.file(), t = f + '.tmp'; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(t, JSON.stringify(this.v)); fs.renameSync(t, f) } catch { } } }
app.on('will-quit', () => store.flush())
const recoveryDir = () => path.join(app.getPath('userData'), 'recovery')
const tmp = async () => fsp.mkdtemp(path.join(os.tmpdir(), 'classdf-'))
const drop = d => fsp.rm(d, { recursive: true, force: true, maxRetries: 3 }).catch(() => { })

async function writeSafe(file, bytes) { // never leave a half-written document behind
  let mode; try { file = fs.realpathSync(file); mode = fs.statSync(file).mode & 0o777 } catch { } // write through links and keep permissions
  const t = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try { await fsp.writeFile(t, bytes, mode === undefined ? undefined : { mode }); await fsp.rename(t, file) } catch (e) {
    await fsp.rm(t, { force: true }).catch(() => { })
    if (/EPERM|EBUSY|EACCES/.test(e.code)) throw new Error(`“${path.basename(file)}” is open in another program or is read-only. Close it there or save a copy.`); throw e
  }
}
const unique = f => { if (!fs.existsSync(f)) return f; const e = path.extname(f), b = f.slice(0, -e.length || undefined); let k = 2; while (fs.existsSync(`${b} (${k})${e}`)) k++; return `${b} (${k})${e}` }

const soffice = () => process.platform !== 'win32' ? [...(process.env.PATH || '').split(':').flatMap(p => p ? [p + '/soffice', p + '/libreoffice'] : []), '/usr/lib/libreoffice/program/soffice', '/opt/libreoffice/program/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'].find(fs.existsSync) : [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], path.join(process.env.LOCALAPPDATA || '', 'Programs')].filter(Boolean).map(p => path.join(p, 'LibreOffice/program/soffice.exe')).find(fs.existsSync)
const OFFICE = /\.(docx?|dotx?|rtf|odt|xlsx?|xlsm|ods|csv|pptx?|ppsx?|odp|odg|vsdx?|pub|wps|wpd|pages|numbers|key)$/i

async function htmlToPdf({ html, url, file, landscape, size = 'A4', scripts }) {
  const w = new BrowserWindow({ show: false, width: 1100, height: 1400, webPreferences: { sandbox: true, contextIsolation: true, javascript: !!scripts, partition: 'convert-' + crypto.randomUUID() } }), dir = await tmp()
  try {
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    if (html != null) { file = path.join(dir, 'x.html'); await fsp.writeFile(file, html) }
    await Promise.race([url ? w.loadURL(url) : w.loadFile(file), new Promise((_, r) => setTimeout(() => r(new Error('The page took too long to load.')), 45000))])
    if (url) await new Promise(r => setTimeout(r, 1200))
    return await w.webContents.printToPDF({ printBackground: true, landscape, pageSize: size, preferCSSPageSize: true, generateTaggedPDF: true, generateDocumentOutline: true })
  } catch (e) { throw new Error(/ERR_/.test(e.message) ? 'That page could not be loaded. Check the address and your connection.' : e.message) } finally { w.destroy(); drop(dir) }
}
const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
const page = b => `<!doctype html><meta charset="utf-8"><style>@page{margin:20mm}body{font:11pt/1.5 Calibri,Carlito,'Segoe UI','Noto Sans',sans-serif;color:#111}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:3px 7px}img{max-width:100%}pre,code{font-family:Consolas,monospace;font-size:9.5pt}pre{white-space:pre-wrap}</style>${b}`
function mdToHtml(s) {
  const inl = t => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\W)[*_](.+?)[*_](?=\W|$)/g, '$1<i>$2</i>'), out = []; let list = null, para = []
  const flush = () => { if (para.length) out.push(`<p>${para.map(inl).join(' ')}</p>`); para = []; if (list) { out.push(`</${list}>`); list = null } }, L = s.split(/\r?\n/)
  for (let i = 0; i < L.length; i++) { const l = L[i]; let m; if (/^```/.test(l)) { flush(); const c = []; while (++i < L.length && !/^```/.test(L[i])) c.push(L[i]); out.push(`<pre>${esc(c.join('\n'))}</pre>`) } else if ((m = l.match(/^(#{1,6})\s+(.*)/))) { flush(); out.push(`<h${m[1].length}>${inl(m[2])}</h${m[1].length}>`) } else if ((m = l.match(/^\s*(?:([-*+])|\d+[.)])\s+(.*)/))) { const t = m[1] ? 'ul' : 'ol'; if (list !== t) { flush(); out.push(`<${t}>`); list = t } out.push(`<li>${inl(m[2])}</li>`) } else if (/^\s*\|.*\|\s*$/.test(l)) { flush(); const r = []; for (; i < L.length && /^\s*\|/.test(L[i]); i++) if (!/^[\s|:-]+$/.test(L[i])) r.push(L[i].trim().replace(/^\||\|$/g, '').split('|')); i--; out.push('<table>' + r.map((c, k) => '<tr>' + c.map(x => k ? `<td>${inl(x.trim())}</td>` : `<th>${inl(x.trim())}</th>`).join('') + '</tr>').join('') + '</table>') } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>') } else if (!l.trim()) flush(); else { if (list) flush(); para.push(l) } }
  flush(); return out.join('\n')
}

async function officeToPdf(name, bytes) {
  const ext = path.extname(name).toLowerCase(), dir = await tmp()
  try {
    if (/^\.(md|markdown)$/.test(ext)) return await htmlToPdf({ html: page(mdToHtml(Buffer.from(bytes).toString('utf8'))) })
    if (/^\.html?$/.test(ext)) { const f = path.join(dir, 'in.html'); await fsp.writeFile(f, Buffer.from(bytes)); return await htmlToPdf({ file: f }) }
    if (ext === '.svg') { // sized to the drawing itself; loaded as an image so it cannot run scripts
      const t = Buffer.from(bytes).toString('utf8'), tag = t.match(/<svg[^>]*>/i)?.[0] || '', at = k => parseFloat(tag.match(new RegExp(`\\s${k}\\s*=\\s*["']([\\d.]+)(?:px)?["']`, 'i'))?.[1]), vb = tag.match(/viewBox\s*=\s*["']([^"']+)/i)?.[1].trim().split(/[\s,]+/).map(Number) || [], w = at('width') || vb[2] || 600, h = at('height') || vb[3] || w
      const f = path.join(dir, 'in.html'); await fsp.writeFile(path.join(dir, 'in.svg'), Buffer.from(bytes)); await fsp.writeFile(f, `<!doctype html><style>@page{size:${w}px ${h}px;margin:0}*{margin:0}img{display:block;width:${w}px;height:${h - 0.5}px}</style><img src="in.svg">`); return await htmlToPdf({ file: f })
    }
    const so = soffice(), src = path.join(dir, 'in' + ext); await fsp.writeFile(src, Buffer.from(bytes))
    if (so) {
      await new Promise((ok, no) => execFile(so, ['--headless', '--norestore', `-env:UserInstallation=${pathToFileURL(path.join(app.getPath('userData'), 'libreoffice')).href}`, '--convert-to', 'pdf', '--outdir', dir, src], { timeout: 180000, windowsHide: true }, e => e ? no(new Error('LibreOffice could not convert this file.')) : ok()))
      const out = path.join(dir, 'in.pdf'); if (fs.existsSync(out)) return await fsp.readFile(out); throw new Error('LibreOffice could not convert this file.')
    }
    if (ext === '.docx') return await htmlToPdf({ html: page((await require('mammoth').convertToHtml({ buffer: Buffer.from(bytes) })).value) })
    if (ext === '.xlsx' || ext === '.csv') { const X = require('exceljs'), wb = new X.Workbook(); ext === '.csv' ? await wb.csv.readFile(src) : await wb.xlsx.load(Buffer.from(bytes)); let h = ''; wb.eachSheet(s => { h += `<h2>${esc(s.name)}</h2><table>`; s.eachRow(r => { h += '<tr>'; for (let c = 1; c <= s.columnCount; c++) h += `<td>${esc(r.getCell(c).text)}</td>`; h += '</tr>' }); h += '</table>' }); return await htmlToPdf({ html: page(h), landscape: true }) }
    throw new Error(`Converting ${ext} files needs LibreOffice, which is free. Install it and try again.`)
  } finally { drop(dir) }
}

const vaults = require('./vault.cjs'), NOTE_CSS = `body{font:11pt/1.5 Calibri,Carlito,"Segoe UI","Noto Sans",sans-serif;color:#1b1c1d;margin:0;overflow-wrap:anywhere}h1{font-size:19pt;margin:.7em 0 .35em}h2{font-size:15pt;margin:.9em 0 .3em}h3{font-size:12.5pt;margin:.9em 0 .3em}h1:first-child{margin-top:0}p{margin:0 0 .65em}p:empty::before{content:"\\00a0"}h1,h2,h3{break-after:avoid;line-height:1.25}img{max-width:100%;height:auto}table{border-collapse:collapse;width:calc(100% - 2px);margin:.5em 1px 1em}td,th{border:1px solid #b9bec5;padding:4px 8px;text-align:left;vertical-align:top}th{background:#eef1f5}td p,th p,li p{margin:0}tr,img{break-inside:avoid}blockquote{margin:.6em 0;padding-left:14px;border-left:3px solid #c9ced4;color:#444}pre{background:#f3f4f6;padding:10px 12px;border-radius:6px;white-space:pre-wrap;font:9.5pt/1.45 Consolas,"Liberation Mono",monospace}code{font-family:Consolas,"Liberation Mono",monospace;font-size:.92em;background:#eef0f2;padding:1px 4px;border-radius:3px}pre code{background:none;padding:0}hr{border:0;border-top:1px solid #b5bac0;margin:1.2em 0}mark{background:#fff3a3;color:inherit}div[data-tex]{text-align:center;margin:.8em 0}[data-tex] svg{max-width:100%}a{color:#1c5fd9}ul[data-type=taskList]{list-style:none;padding-left:4px}ul[data-type=taskList] li{display:flex;gap:8px}li.yes::before{content:"☑"}li.no::before{content:"☐"}`
const TYPE = { md: 'Markdown', docx: 'Word document', pdf: 'PDF', classdf: 'ClassDF file', xopp: 'Xournal++ notes' }
const filters = { pdf: [{ name: 'PDF', extensions: ['pdf', 'classdf'] }], open: [{ name: 'Documents and images', extensions: 'pdf classdf png jpg jpeg webp gif bmp tif tiff svg epub cbz fb2 txt md html htm docx doc rtf odt xlsx xls ods csv pptx ppt odp xopp xoj'.split(' ') }, { name: 'PDF', extensions: ['pdf'] }, { name: 'All files', extensions: ['*'] }], image: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff'] }], cert: [{ name: 'Certificates', extensions: ['p12', 'pfx'] }], data: [{ name: 'Form data', extensions: ['json', 'fdf', 'csv'] }], comments: [{ name: 'Comments', extensions: ['xfdf', 'xml'] }], any: [{ name: 'All files', extensions: ['*'] }] }
let marks = null
const readFile = async p => ({ path: p, name: path.basename(p), bytes: new Uint8Array(await fsp.readFile(p)), mtime: fs.statSync(p).mtimeMs })

const api = {
  ready() { ready = true; const p = pending; pending = []; return p },
  settings: p => p ? store.set(p) : store.get(),
  theme(dark) { nativeTheme.themeSource = dark == null ? 'system' : dark ? 'dark' : 'light' },
  overlay(o) { try { win.setTitleBarOverlay(o) } catch { } },
  async pick({ kind = 'open', multi = true } = {}) { const r = await dialog.showOpenDialog(win, { filters: filters[kind], properties: ['openFile', ...(multi ? ['multiSelections'] : [])] }); return r.canceled ? [] : Promise.all(r.filePaths.map(readFile)) },
  async pickPaths({ kind = 'open' } = {}) { const r = await dialog.showOpenDialog(win, { filters: filters[kind], properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths },
  async pickFolder() { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0] },
  read: readFile, exists: p => fs.existsSync(p),
  async saveAs({ name, bytes, dir }) { const ext = path.extname(name).slice(1) || 'pdf', r = await dialog.showSaveDialog(win, { defaultPath: dir ? path.join(dir, name) : name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] }); if (r.canceled) return null; await writeSafe(r.filePath, bytes); return r.filePath },
  async askPath({ name, dir }) { const ext = path.extname(name).slice(1) || 'pdf', r = await dialog.showSaveDialog(win, { defaultPath: dir ? path.join(dir, name) : name, filters: [{ name: TYPE[ext] || ext.toUpperCase(), extensions: [ext] }] }); if (r.canceled) return null; return path.extname(r.filePath).toLowerCase() === '.' + ext ? r.filePath : `${r.filePath}.${ext}` }, // Linux dialogs do not add the ending themselves
  write: ({ path: p, bytes }) => writeSafe(p, bytes),
  async writeMany({ dir, files }) { const out = []; for (const f of files) { const p = unique(path.join(dir, path.basename(f.name).replace(/[\\/:*?"<>|]/g, '_'))); await writeSafe(p, f.bytes); out.push(p) } return out },
  reveal: p => shell.showItemInFolder(p),
  external(u) { if (/^(https?|mailto):/i.test(u)) shell.openExternal(u) },
  office: ({ name, bytes }) => officeToPdf(name, bytes),
  mtime: p => { try { return fs.statSync(p).mtimeMs } catch { return 0 } },
  vault: dir => vaults.list(dir), vaultSearch: ({ dir, q }) => vaults.search(dir, q),
  async newNote({ dir, name }) { const safe = name.split('/').map(s => s.replace(/[\\:*?"<>|]/g, ' ').replace(/^\.+/, '').trim()).filter(Boolean).join('/') || 'Untitled', f = path.join(dir, safe + '.md'); if (!f.startsWith(path.resolve(dir) + path.sep)) throw new Error('That name cannot be used.'); await fsp.mkdir(path.dirname(f), { recursive: true }); if (!fs.existsSync(f)) await fsp.writeFile(f, ''); return f },
  async notePdf({ html, size, land, margin, numbers, md }) {
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, partition: 'note-' + crypto.randomUUID() } }), dir = await tmp(), m = (md ? 20 : margin) / 25.4
    try { const f = path.join(dir, 'x.html'); await fsp.writeFile(f, `<!doctype html><meta charset="utf-8"><style>${NOTE_CSS}</style>${html}`); await w.loadFile(f); return await w.webContents.printToPDF({ printBackground: true, landscape: !!land, pageSize: size || 'A4', margins: { top: m, bottom: m, left: m, right: m }, displayHeaderFooter: !!numbers, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;text-align:center;font:9pt Calibri,sans-serif;color:#555"><span class="pageNumber"></span></div>', generateTaggedPDF: true, generateDocumentOutline: true }) } finally { w.destroy(); drop(dir) }
  },
  web: ({ url, landscape, size }) => { if (!/^https?:\/\//i.test(url)) throw new Error('Enter a web address that starts with http:// or https://'); return htmlToPdf({ url, landscape, size, scripts: true }) },
  aiFind: () => ai().find(), aiCheck: o => ai().check(o), aiStop: () => ai().stop(), aiRun: o => { let t = 0, last = ''; const send = () => { t = 0; if (!win.isDestroyed()) win.webContents.send('ai-text', last) }; return ai().run(o, s => { last = s; t ||= setTimeout(send, 90) }).finally(() => clearTimeout(t)) },
  updateCheck: () => updates.check(),
  updateGet: () => updates.download(p => win.webContents.send('update-progress', p)),
  async updateInstall() { const r = await updates.install(); if (r.command) return r; allowClose = true; if (r.restart) app.relaunch({ execPath: r.restart, args: [] }); setTimeout(() => app.quit(), 150); return {} },
  caps: () => ({ libreoffice: !!soffice(), version: app.getVersion(), copy: updates.kind() }),
  families: () => fonts.families(),
  async printPages({ pages }) {
    const dir = await tmp(), w = new BrowserWindow({ show: false, parent: win, webPreferences: { sandbox: true, javascript: false } })
    try {
      let h = '<!doctype html><style>*{margin:0;padding:0}img{display:block}'; const css = [], body = []
      for (const [i, p] of pages.entries()) { await fsp.writeFile(path.join(dir, i + '.jpg'), p.bytes); css.push(`@page p${i}{size:${p.w}pt ${p.h}pt;margin:0}.p${i}{page:p${i};width:${p.w}pt;height:${p.h - 0.5}pt;break-after:page;overflow:hidden}`); body.push(`<div class="p${i}"><img src="${i}.jpg" style="width:${p.w}pt;height:${p.h - 0.5}pt"></div>`) }
      await fsp.writeFile(path.join(dir, 'x.html'), h + css.join('') + '</style>' + body.join('')); await w.loadFile(path.join(dir, 'x.html'))
      return await new Promise((ok, no) => w.webContents.print({ silent: false, printBackground: true, margins: { marginType: 'none' } }, (done, why) => done ? ok(true) : /cancel/i.test(why) ? ok(false) : no(new Error('Printing failed. ' + why))))
    } finally { w.destroy(); drop(dir) }
  },
  createIdentity: o => new Uint8Array(sig.createIdentity(o)), identity: ({ p12, password }) => sig.loadIdentity(p12, password), sign: ({ bytes, p12, password }) => new Uint8Array(sig.sign(bytes, p12, password)), verify: b => sig.verify(b),
  async copyText(t) { marks = null; await clipboard.writeText(String(t)) },
  // Copied marks stay in the PDF engine. Their text goes on the clipboard, and while it is still there, pasting means the marks.
  async copyMarks(t) { marks = String(t); await clipboard.writeText(marks) },
  async paste() {
    const text = await clipboard.readText().catch(() => ''); if (marks && text === marks) return { marks: true }
    for (const i of await clipboard.read().catch(() => [])) { const type = i.types.find(t => t === 'image/png') ?? i.types.find(t => /^image\/(jpeg|webp|bmp)$/.test(t)); if (type) return { image: new Uint8Array(await (await i.getType(type)).arrayBuffer()) } }
    return { text: text.trim() }
  },
  // The PDF a Xournal++ file was written on: where the file says, or beside it.
  async xoppPdf({ path: p, name, domain }) { const dir = p && path.dirname(p), tries = [domain === 'attach' && p && `${p}.${name}`, path.isAbsolute(name) && name, dir && path.resolve(dir, name), dir && path.join(dir, name.split(/[\\/]/).pop())]; for (const f of tries) if (f && /\.pdf$/i.test(f) && fs.existsSync(f)) return new Uint8Array(await fsp.readFile(f)); return null },
  async copyImage(png) { marks = null; await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]) },
  async recover(o) {
    const dir = recoveryDir(); await fsp.mkdir(dir, { recursive: true })
    if (o.save) { await writeSafe(path.join(dir, o.save.id + '.pdf'), o.save.bytes); await fsp.writeFile(path.join(dir, o.save.id + '.json'), JSON.stringify({ name: o.save.name, path: o.save.path, time: Date.now() })) }
    if (o.clear) for (const x of ['pdf', 'json']) await fsp.rm(path.join(dir, `${o.clear}.${x}`), { force: true })
    if (o.list) { const out = []; for (const f of await fsp.readdir(dir)) if (f.endsWith('.json')) try { const id = f.slice(0, -5); out.push({ id, ...JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8')), bytes: new Uint8Array(await fsp.readFile(path.join(dir, id + '.pdf'))) }) } catch { } return out }
  },
  fullscreen: on => win.setFullScreen(on), close() { allowClose = true; win.close() }, title: t => win.setTitle(t)
}
ipcMain.handle('classdf', async (e, n, a) => { try { if (e.sender !== win?.webContents || !Object.hasOwn(api, n)) throw new Error('Not allowed'); if (/^(read|write|pick|recover|saveAs|office|web|sign|printPages|paste)/.test(n)) tidy(); return await api[n](...a) } catch (x) { return { __error: x.message || String(x), code: x.code } } })

const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', gz: 'application/gzip', woff2: 'font/woff2' }
function serve(req) {
  const u = new URL(req.url)
  if (u.pathname === '/font') { const f = fonts.find(Object.fromEntries(u.searchParams)); return f ? net.fetch(pathToFileURL(f).href) : new Response(null, { status: 404 }) }
  const f = path.normalize(path.join(UI, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname))); if (!f.startsWith(UI + path.sep) || !fs.existsSync(f)) return new Response('Not found', { status: 404 })
  return new Response(fs.readFileSync(f), { headers: { 'content-type': MIME[path.extname(f).slice(1)] || 'application/octet-stream', 'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'" } })
}

function create() {
  const s = store.get(), dark = s.theme === 'dark' || (s.theme !== 'light' && nativeTheme.shouldUseDarkColors), b = s.bounds || {}
  win = new BrowserWindow({ width: 1320, height: 880, ...b, minWidth: 720, minHeight: 520, show: false, title: 'ClassDF', backgroundColor: dark ? '#161718' : '#f1f2f3', titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: dark ? '#e8e9ea' : '#1b1c1d', height: 44 }, icon: path.join(UI, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, spellcheck: false } })
  if (s.maximized) win.maximize()
  win.once('ready-to-show', () => { win.show() })
  win.webContents.setWindowOpenHandler(({ url }) => { api.external(url); return { action: 'deny' } }); win.webContents.on('will-navigate', e => e.preventDefault())
  win.on('close', e => { store.set({ bounds: win.getNormalBounds(), maximized: win.isMaximized() }); if (!allowClose && ready) { e.preventDefault(); win.webContents.send('close') } })
  win.on('leave-full-screen', () => win.webContents.send('fullscreen', false)); win.webContents.on('render-process-gone', () => { allowClose = true })
  win.loadURL('classdf://app/')
}
app.on('second-instance', (_, argv) => { if (win?.isMinimized()) win.restore(); win?.focus(); const f = pdfArgs(argv); if (f.length) ready ? win.webContents.send('open', f) : pending.push(...f) })
app.whenReady().then(() => {
  Menu.setApplicationMenu(null); protocol.handle('classdf', serve); session.defaultSession.setPermissionRequestHandler((_, p, cb) => cb(p === 'fullscreen'))
  pending = pdfArgs(process.argv); create()
})
app.on('window-all-closed', () => app.quit())
