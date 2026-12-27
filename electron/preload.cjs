const { contextBridge, ipcRenderer, webUtils } = require('electron')
const call = async (n, ...a) => { const r = await ipcRenderer.invoke('classdf', n, a); if (r?.__error) throw Object.assign(new Error(r.__error), { code: r.code }); return r }
contextBridge.exposeInMainWorld('host', {
  call, pathOf: f => { try { return webUtils.getPathForFile(f) } catch { return '' } },
  on: (n, fn) => { const h = (_, ...a) => fn(...a); ipcRenderer.on(n, h); return () => ipcRenderer.off(n, h) }
})
